# Spec F02 — Eventos do organizador

PRD: [`F02`](../../prd.md#f02--eventos-do-organizador). Herda as convenções de [`F01/spec.md`](../F01-foundation/spec.md).

## 1. Rotas (todas com `requireOrganizer`)

| Método | Rota | Ação |
|---|---|---|
| GET | `/org/events` | lista os eventos do organizador logado (nome, data, status, link para gestão, botão "Novo evento"). Substitui o placeholder de F01. |
| GET | `/org/events/new` | formulário de criação |
| POST | `/org/events` | cria (rascunho) → 302 para `/org/events/:id` com flash `Evento criado como rascunho` |
| GET | `/org/events/:id` | **página de gestão** (R04): dados do evento, status, formulário de edição (se não cancelado), botão Publicar (se rascunho) e as seções registradas |
| POST | `/org/events/:id` | edita → 302 para a gestão com flash `Evento atualizado` |
| POST | `/org/events/:id/publish` | publica → 302 com flash `Evento publicado` |

Formulário de criação/edição: `name`, `startsAt` (`datetime-local`), `venue`, `capacity`, `price` (reais). Erros re-renderizam o formulário com status **422**, os valores digitados e a lista de mensagens.

## 2. Validação (R01)

Em `src/features/events/validation.ts`, função pura `validateEventInput(input, now)` → `{ ok, value } | { ok: false, errors }`:

- `name`, `venue`: obrigatórios (trim), até 200 caracteres.
- `startsAt`: obrigatório, formato válido, **estritamente no futuro** em relação a `now` → senão `A data de início precisa estar no futuro`.
- `capacity`: inteiro (`/^\d+$/`) ≥ 1 → senão `A lotação deve ser um número inteiro maior ou igual a 1`.
- `price`: `parseReais` > 0 → senão `O preço deve ser maior que zero`.

Mensagens exatas acima; a de data é usada ao criar **e** ao editar.

## 3. Repositório (`src/features/events/repository.ts`) — `P-F02-1`

```ts
createEvent(q, organizerId, input): Promise<EventRow>          // status 'draft'
updateEvent(organizerId, eventId, input): Promise<Result>       // ver §4
publishEvent(organizerId, eventId): Promise<Result>
listOwnedEvents(q, organizerId): Promise<EventRow[]>           // ordem: starts_at
getOwnedEvent(q, organizerId, eventId): Promise<EventRow|null> // null se não existe OU é de outro organizador
listOnSaleEvents(q): Promise<EventRow[]>                       // status='published'; ordem starts_at
getOnSaleEvent(q, eventId): Promise<EventRow|null>             // null se inexistente, draft ou cancelled
```

`EventRow` = `{ id, organizerId, name, startsAt: Date, venue, capacity, priceCents, status, createdAt, ... }` (camelCase).

## 4. Edição, publicação e lotação (R01, R03, R11)

`updateEvent` roda em `withTransaction`:

1. `SELECT ... FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE` → inexistente/de outro → `not_found`.
2. `status = 'cancelled'` → `cancelled` (mensagem `Evento cancelado não pode ser editado`).
3. Valida input (R01, data futura).
4. `getSeatCounts(client, id)` (de F01, dentro da transação com o lock) → se `capacity < occupied` → `capacity_below_occupied` com mensagem `A lotação não pode ser menor que as vagas ocupadas (N)`.
5. `UPDATE events SET ... , updated_at = now()`. O preço novo só afeta compras futuras porque cada ingresso guarda o próprio `price_cents` (F03).

O lock na linha do evento é o mesmo que a compra (F03) usa, então edição de lotação e compra são serializadas.

`publishEvent`: só `draft → published` (`published_at = now()`); `published` → idempotente (flash `Evento já publicado`); `cancelled` → rejeitado `Evento cancelado não pode ser republicado`.

## 5. Página de gestão extensível — `P-F02-2`

```ts
// src/features/events/management.ts
export type ManagementContext = { event: EventRow; user: SessionUser; request: FastifyRequest };
export function registerManagementSection(section: {
  id: string; order: number; title: string;
  render: (ctx: ManagementContext) => Promise<SafeHtml> | SafeHtml; // SafeHtml de src/web/html.ts (F01): use html``
}): void;
```

> Ajuste pós-F01: a casca web entregue por F01 trabalha com `SafeHtml` (`html```, `raw()`, `layout()`, `renderPage()`), então as seções devolvem `SafeHtml`, não `string`. Use `renderPage(request, reply, { title, body, status })` para responder páginas e `test/helpers.ts` (`createUser`, `createEvent`, `createTicket`, `setEventStatus`, `login`, `formBody`) nos testes.

A página renderiza: cabeçalho (nome, data, local, lotação, preço vigente, status com rótulo `rascunho`/`publicado`/`cancelado`), flash, formulário de edição (oculto e substituído por "Evento cancelado — não pode ser editado" quando cancelado), botão Publicar (só rascunho), depois as seções em ordem crescente de `order`. Ordens reservadas: painel (F07) = 10, check-in (F05) = 20, cancelamento (F06) = 90.

## 6. Isolamento entre organizadores (R13) — `P-F02-3`

`loadOwnedEvent` (preHandler em `src/features/events/guard.ts`) chama `getOwnedEvent(user.id, params.id)`; se `null` → **404** com página "Evento não encontrado" sem nenhum dado do evento; caso contrário coloca `request.ownedEvent`. Toda rota `/org/events/:id*` (desta e de outras features) usa `requireOrganizer` + `loadOwnedEvent`.

## 7. Testes

- Unitários de `validateEventInput` (cada mensagem, borda de data agora/±1 min).
- HTTP (`inject`): criar como A, listar só os de A, B recebe 404 no GET e nos POSTs de A sem mudança no banco; participante → 403; visitante → 302.
- R03: evento com 2 tickets `pending` (fábrica de F01) → lotação 1 rejeitada, 3 aceita; preço muda e `price_cents` dos tickets existentes não.
- Cancelado (status ajustado via fábrica) → edição e publicação rejeitadas; formulário ausente.
- `listOnSaleEvents`/`getOnSaleEvent` ignoram draft e cancelled.
