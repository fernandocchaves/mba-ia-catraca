# Spec F03 — Vitrine, compra e gateway

PRD: [`F03`](../../prd.md#f03--vitrine-compra-e-gateway). Herda as convenções de [`F01/spec.md`](../F01-foundation/spec.md); consome o repositório de eventos de [`F02`](../F02-events/spec.md).

> Interfaces reais entregues por F01/F02 (use-as): eventos em `src/features/events/index.js` (`listOnSaleEvents(q)`, `getOnSaleEvent(q, id)`, `EventRow`; `updateEvent(db, organizerId, eventId, input)` já trava a linha do evento com `FOR UPDATE`, o mesmo lock que a compra usa); vagas em `src/domain/seats.ts` (`getSeatCounts`, `getSeatCountsForEvents`); páginas com `renderPage(request, reply, { title, body, status })` e `html```/`SafeHtml`; guardas em `src/auth/guards.ts`; transação com `withTransaction(db, fn)`; fábricas em `test/helpers.ts`. Workers entram na lista `workers` de `src/features/index.ts` (tipo `Worker` em `src/features/types.ts`).

## 1. Serviço de compra — `P-F03-1` (`src/features/purchase/service.ts`)

```ts
type Buyer = { userId: string | null; email: string };
type PurchaseInput = { eventId: string; buyer: Buyer; cardNumber: string; channel: 'storefront' | 'partner' };
type PurchaseResult =
  | { ok: true; ticket: TicketRow }
  | { ok: false; error: 'invalid_card' | 'event_not_available' | 'sold_out' };
export async function purchaseTicket(db: Pool, input: PurchaseInput, now = new Date()): Promise<PurchaseResult>;
```

Ordem (igual à da API de parceiros, depois da validação do corpo):

1. `cardNumber` precisa casar `/^\d{16}$/` → senão `invalid_card` (nada é criado). Validação de e-mail é do canal.
2. `withTransaction`:
   1. `SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE`.
   2. Inexistente ou `status <> 'published'` → `event_not_available`.
   3. `getSeatCounts(client, id)` (F01) — **dentro da transação, depois do lock**. `available = 0` → `sold_out`.
   4. `gateway.decide(cardNumber, now)` → `{ outcome, respondAt }`.
   5. `INSERT INTO tickets (... status 'pending', price_cents = event.price_cents, code, card_last4, gateway_outcome, gateway_respond_at ...)`. Colisão de `code` (unique) → gerar outro e repetir (até 5 vezes, dentro de um SAVEPOINT).
3. Retorna o ingresso `pending` sem esperar o gateway (R06).

**Por que isso garante R07:** o `FOR UPDATE` na linha do evento serializa todas as compras (e edições de lotação de F02) do mesmo evento. A contagem de ocupadas é feita depois de obter o lock e enxerga os ingressos commitados pelas transações anteriores (READ COMMITTED lê o snapshot novo a cada comando). Logo, nunca duas compras veem a mesma vaga livre. A prova é o teste de rajada (§5).

O preço é copiado do evento **no momento da compra** (R03): mudar o preço depois não altera ingressos existentes.

## 2. Gateway simulado e worker — `P-F03-2` (`src/features/purchase/gateway.ts`, `worker.ts`)

Tabela do brief (por final do cartão):

| Final | outcome | atraso base |
|---|---|---|
| 0001 | approved | 2–4 s |
| 0002 | declined | 2–4 s |
| 0003 | approved | 30–40 s |
| 0004 | declined | 30–40 s |
| outro | declined | 2–4 s |

> **Revisão (descoberta na integração, F07, commit `6054cf9`).** O brief fixa "entre 2 e 5 segundos" para as respostas rápidas e o fluxo do avaliador exige o status novo visível "em até 5 segundos". Sorteando em 2–5 s, o laço do worker (250 ms) mais a leitura faziam ~5% das compras passarem de 5 s. O intervalo rápido passou a ser **2–4 s**, que continua dentro do intervalo do brief e deixa folga para o worker. Os lentos (0003/0004) seguem em 30–40 s.

`decide(card, now)` sorteia o atraso uniforme no intervalo, multiplica por `GATEWAY_DELAY_SCALE` (padrão `1`; testes usam `0.01` ou `0`) e devolve `respondAt = now + atraso`. O cartão completo **não** é guardado (só `card_last4`). Não há chave nem chamada externa: o "gateway" é este módulo.

O worker é um laço (`setInterval` de 250 ms, sem sobreposição) iniciado por `server.ts` via lista `workers` de `features/index.ts`, e exporta `processDueResponses(db, now)` para os testes chamarem direto:

```sql
UPDATE tickets t
   SET status = CASE t.gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END,
       gateway_responded_at = now(), updated_at = now()
  FROM events e
 WHERE t.event_id = e.id
   AND t.status = 'pending'
   AND e.status <> 'cancelled'
   AND t.gateway_respond_at <= $1
```

Garantias: só sai de `pending`; nunca toca ingresso de evento cancelado (base de R11, que F06 completa); respostas são persistidas no banco, então sobrevivem a restart do app (no boot, as vencidas são aplicadas no primeiro ciclo). Recusa libera a vaga automaticamente porque `declined` não conta em `seats` (R08).

## 3. Repositório de ingressos — `P-F03-3` (`src/features/purchase/tickets.ts`)

```ts
getTicketById(q, ticketId): Promise<TicketRow | null>
findTicketByCode(q, code): Promise<TicketRow | null>       // código normalizado para maiúsculas/trim
listTicketsByUser(q, userId): Promise<(TicketRow & { eventName, eventStartsAt })[]>  // mais recentes primeiro
```

`TicketRow` = `{ id, eventId, userId, buyerEmail, channel, code, status, priceCents, checkedInAt, createdAt, ... }`.

## 4. Páginas — `P-F03-4` (`src/features/storefront/`)

| Rota | Acesso | Comportamento |
|---|---|---|
| `GET /` | todos | Vitrine: `listOnSaleEvents` (F02) com nome, data, local, preço vigente, vagas disponíveis (`getSeatCountsForEvents`, F01) e link para `/events/:id`. Evento com 0 vagas mostra `Ingressos esgotados`. Substitui o placeholder de F01. |
| `GET /events/:id` | todos | `getOnSaleEvent`; `null` → 404 "Evento não disponível". Mostra dados e vagas disponíveis. Com vaga: formulário de compra (campo `cardNumber`, 16 dígitos) — visitante vê o botão "Entrar para comprar" (link para `/login?next=/events/:id`). Sem vaga: `Ingressos esgotados` **no lugar** do formulário. |
| `POST /events/:id/purchase` | `requireParticipant` (visitante → login com `next`) | `purchaseTicket` com `buyer = { userId, email do usuário }`, `channel 'storefront'`. `ok` → 302 para `/me/tickets` com flash `Compra recebida: ingresso <CODE> pendente`. `sold_out` → 409 re-renderizando a página do evento com `Ingressos esgotados`. `invalid_card` → 422 com `Número do cartão deve ter 16 dígitos`. `event_not_available` → 404. |
| `GET /me/tickets` | `requireParticipant` | "Meus ingressos": tabela com evento (nome e data), status (rótulo pt-BR) e código de cada ingresso do usuário. Sem ingressos → "Você ainda não tem ingressos". |

## 5. Testes

- `purchaseTicket`: invalid_card não cria ticket; draft/cancelled → event_not_available; preço congelado após mudar preço do evento.
- **Rajada R07**: para 5 eventos novos de lotação 5, `Promise.all` de 30 `purchaseTicket` (pool com `max >= 20`) → exatamente 5 `ok` e 25 `sold_out`, e `count(*)` de ocupadas = 5 no banco.
- Corrida entre edição de lotação (F02) e compras: reduzir lotação concorrendo com compras nunca deixa ocupadas > lotação.
- Gateway: `decide` respeita a tabela (atraso dentro do intervalo com scale 1; outcome por final). Worker: approved → confirmed, declined → declined e libera vaga; ingresso de evento cancelado continua pending (F06 o cancela); ingresso já `cancelled`/`refunded` não muda.
- HTTP: vitrine não lista rascunho; visitante → login; participante compra → 302 e aparece em `/me/tickets` como pendente e depois (worker) confirmado; esgotado mostra `Ingressos esgotados` no GET e no POST.
