# Spec F04 — API de parceiros

PRD: [`F04`](../../prd.md#f04--api-de-parceiros). Contrato HTTP fixo do [brief](../../brief.md#api-de-parceiros-contrato-fixo). Herda as convenções de F01 e consome F02 (eventos à venda) e F03 (`purchaseTicket`, repositório de ingressos).


> **Interfaces reais entregues por F01–F03 (use-as, não reimplemente).**
> - Compra/ingressos: `import { purchaseTicket, getTicketById, findTicketByCode, listTicketsByUser, processDueResponses, type TicketRow } from '../purchase/index.js'`. `purchaseTicket(db, { eventId, buyer: { userId, email }, cardNumber, channel }, now?)` → `{ ok: true, ticket } | { ok: false, error: 'invalid_card' | 'event_not_available' | 'sold_out' }`; abre a própria transação com `FOR UPDATE` no evento e não valida e-mail. `findTicketByCode` normaliza (trim + maiúsculas) e **não** filtra por evento. `TicketRow.checkedInAt: Date | null`. `processDueResponses(db, now?)` aplica respostas do gateway (só `pending` de evento não cancelado).
> - Eventos: `import { listOnSaleEvents, getOnSaleEvent, registerManagementSection, loadOwnedEvent, type EventRow } from '../events/index.js'`; seções devolvem `SafeHtml` (`html```); `request.ownedEvent` depois de `requireOrganizer` + `loadOwnedEvent`.
> - Comuns: `getSeatCounts`/`getSeatCountsForEvents` (`src/domain/seats.ts`), `toIsoWithOffset`/`formatCents` (`src/domain/`), `withTransaction(db, fn)` (`src/db/pool.ts`), `setFlash` (`src/web/flash.ts`), `renderPage` (`src/web/layout.ts`), fábricas em `test/helpers.ts` (`createUser`, `createEvent`, `createTicket`, `setEventStatus`, `login`, `formBody`).
> - **Wave paralela:** F04, F05 e F06 são implementadas ao mesmo tempo em branches separadas. Cada uma só adiciona o próprio diretório em `src/features/<nome>/`, os próprios testes e **uma linha** de registro em `src/features/index.ts`. Não refatore arquivos compartilhados.

## 1. Módulo

`src/features/partner-api/` — plugin Fastify registrado com prefixo `/api/partner`, sem cookies/sessão (a API é independente da autenticação web).

## 2. Autenticação

Hook `onRequest` do plugin: `request.headers['x-api-key']` comparado com `config.partnerApiKey` (env `PARTNER_API_KEY`, padrão `catraca-partner-dev-key`) via `timingSafeEqual` sobre buffers de mesmo tamanho. Ausente ou diferente → `401 {"error":"unauthorized"}`, **antes** de qualquer outra validação (inclusive antes de 404 de rota com id). Todas as respostas são `application/json; charset=utf-8`.

## 3. Rotas

### `GET /api/partner/events` → 200

`listOnSaleEvents` (F02) + `getSeatCountsForEvents` (F01). Cada item com **exatamente** estes campos, nesta forma:

```json
{ "id": "evt_...", "name": "...", "startsAt": "2027-01-10T21:00:00-03:00", "priceCents": 10000, "availableSeats": 2 }
```

`startsAt` via `toIsoWithOffset` (F01, offset `-03:00`). `priceCents` = preço vigente. Lista vazia → `[]`.

### `POST /api/partner/events/:eventId/purchases` → 202

Ordem de verificação (após a chave):

1. Corpo: precisa ser objeto JSON com `buyerEmail` (string, e-mail válido pela mesma regra de F01) e `cardNumber` (string com exatamente 16 dígitos). Qualquer falha — corpo ausente, JSON inválido, campo faltando, tipo errado, e-mail mal formado, cartão sem 16 dígitos → `422 {"error":"invalid_request"}`. O parser de JSON do Fastify deve ser configurado para que JSON malformado também vire 422 (não 400).
2. `purchaseTicket({ eventId, buyer: { userId: null, email: buyerEmail.toLowerCase() }, cardNumber, channel: 'partner' })` (F03):
   - `event_not_available` → `404 {"error":"event_not_available"}`
   - `sold_out` → `409 {"error":"sold_out"}`
   - (`invalid_card` não ocorre porque o passo 1 já validou; se ocorrer, 422.)
   - `ok` → `202 {"ticketId": t.id, "code": t.code, "status": "pending"}`.

### `GET /api/partner/tickets/:ticketId` → 200

`getTicketById` (F03), qualquer canal. Resposta `{ "ticketId", "code", "eventId", "status", "checkedIn" }` com `checkedIn = checked_in_at IS NOT NULL`. Inexistente → `404 {"error":"ticket_not_found"}`.

## 4. Concorrência

A API não tem lógica própria de vagas: tudo passa por `purchaseTicket`, cujo lock por evento garante R07. O pool do Postgres (`max` configurável, padrão 20) precisa aguentar 30 conexões HTTP simultâneas sem erro 500 — requisições esperam conexão livre.

## 5. Testes

- 401 nas três rotas (sem header e com chave errada), inclusive com corpo inválido e id inexistente (401 vence).
- Formato exato da listagem (chaves e tipos), rascunho/cancelado ausentes, `availableSeats` = `getSeatCounts`.
- Ordem de erros: corpo inválido em evento inexistente → 422; corpo válido em rascunho → 404; esgotado → 409.
- 202 com status pending e ticket consultável; após `processDueResponses`, `confirmed`/`declined`.
- Rajada HTTP: 30 `app.inject` simultâneos em evento de lotação 5 → 5 × 202, 25 × 409 (2 rodadas).
- Compra da API esgota a vitrine (`GET /events/:id` mostra `Ingressos esgotados`); ingresso da vitrine aparece em `GET /tickets/:id`.
