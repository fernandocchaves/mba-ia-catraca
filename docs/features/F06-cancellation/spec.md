# Spec F06 — Cancelamento de evento

PRD: [`F06`](../../prd.md#f06--cancelamento-de-evento). Herda F01; consome a página de gestão e a guarda de F02 e o worker do gateway de F03.


> **Interfaces reais entregues por F01–F03 (use-as, não reimplemente).**
> - Compra/ingressos: `import { purchaseTicket, getTicketById, findTicketByCode, listTicketsByUser, processDueResponses, type TicketRow } from '../purchase/index.js'`. `purchaseTicket(db, { eventId, buyer: { userId, email }, cardNumber, channel }, now?)` → `{ ok: true, ticket } | { ok: false, error: 'invalid_card' | 'event_not_available' | 'sold_out' }`; abre a própria transação com `FOR UPDATE` no evento e não valida e-mail. `findTicketByCode` normaliza (trim + maiúsculas) e **não** filtra por evento. `TicketRow.checkedInAt: Date | null`. `processDueResponses(db, now?)` aplica respostas do gateway (só `pending` de evento não cancelado).
> - Eventos: `import { listOnSaleEvents, getOnSaleEvent, registerManagementSection, loadOwnedEvent, type EventRow } from '../events/index.js'`; seções devolvem `SafeHtml` (`html```); `request.ownedEvent` depois de `requireOrganizer` + `loadOwnedEvent`.
> - Comuns: `getSeatCounts`/`getSeatCountsForEvents` (`src/domain/seats.ts`), `toIsoWithOffset`/`formatCents` (`src/domain/`), `withTransaction(db, fn)` (`src/db/pool.ts`), `setFlash` (`src/web/flash.ts`), `renderPage` (`src/web/layout.ts`), fábricas em `test/helpers.ts` (`createUser`, `createEvent`, `createTicket`, `setEventStatus`, `login`, `formBody`).
> - **Wave paralela:** F04, F05 e F06 são implementadas ao mesmo tempo em branches separadas. Cada uma só adiciona o próprio diretório em `src/features/<nome>/`, os próprios testes e **uma linha** de registro em `src/features/index.ts`. Não refatore arquivos compartilhados.

## 1. Módulo

`src/features/cancellation/`: `service.ts` (`cancelEvent`), `routes.ts` (POST), `section.ts` (seção da página de gestão, `order: 90`, título "Cancelamento").

## 2. Regra (R11)

```ts
export type CancelResult =
  | { ok: true; refunded: number; cancelled: number }
  | { ok: false; error: 'not_found' | 'not_published' };
export async function cancelEvent(db: Pool, organizerId: string, eventId: string): Promise<CancelResult>;
```

Em **uma** transação:

1. `SELECT ... FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE` → inexistente/de outro → `not_found`.
2. `status <> 'published'` → `not_published` (rascunho não se cancela; cancelado é irreversível — cancelar de novo não faz nada e informa `Evento já cancelado`).
3. `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now()`.
4. Uma única instrução para os ingressos (sem janela entre dois UPDATEs):

```sql
UPDATE tickets
   SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
       updated_at = now()
 WHERE event_id = $1 AND status IN ('pending','confirmed')
RETURNING status;
```

Assim a transição acontece no commit do cancelamento (bem abaixo dos 10 s de R11).

**Corrida com o gateway.** O worker de F03 só altera `status = 'pending'` de evento `<> 'cancelled'`. Se o worker confirmar um ingresso concorrentemente, o `UPDATE` do cancelamento espera o lock da linha, reavalia a linha nova (READ COMMITTED) e a transforma em `refunded`. Se o cancelamento commitar primeiro, o worker não encontra mais `pending` nem evento ativo. Em nenhuma ordem um ingresso de evento cancelado fica `confirmed`/`pending`, e resposta tardia do gateway não muda `cancelled`/`refunded`.

Depois do cancelamento: `seats` (F01) devolve 0 disponíveis; `getOnSaleEvent`/`listOnSaleEvents` (F02) o excluem, logo vitrine, compra e API de parceiros deixam de vendê-lo; a edição e a republicação de F02 já rejeitam evento cancelado (F02-AC07).

## 3. HTTP

- `POST /org/events/:id/cancel` — `requireOrganizer` + `loadOwnedEvent` (outro organizador → 404, nada muda). Sucesso → 302 para a gestão com flash `Evento cancelado. N ingressos estornados e M cancelados.`; `not_published` → 302 com flash `Só eventos publicados podem ser cancelados` (ou `Evento já cancelado`).
- Seção: em evento publicado, formulário com botão "Cancelar evento" e aviso "Esta ação é irreversível". Em evento cancelado, o texto `Evento cancelado` (sem botão). Em rascunho, "Publique o evento para poder cancelá-lo".

Não há confirmação por JavaScript: o botão envia direto (o avaliador usa formulário/curl).

## 4. Testes

- Publicado com 1 confirmado e 1 pendente → 1 refunded, 1 cancelled; evento cancelled; `getSeatCounts().available = 0`.
- Rascunho → `not_published`; cancelar duas vezes não muda nada.
- Resposta tardia: ingresso pendente com `gateway_respond_at` no passado depois do cancelamento → `processDueResponses` (F03) não muda (`cancelled` permanece); idem `refunded` com outcome declined.
- Corrida: cancelamento e `processDueResponses` em paralelo, repetido N vezes → nenhum ingresso termina `pending`/`confirmed` em evento cancelado.
- HTTP: B não cancela evento de A (404); participante → 403; visitante → 302; após cancelar, `GET /events/:id` (vitrine) → 404 e edição de F02 → rejeitada; seção mostra `Evento cancelado`.
