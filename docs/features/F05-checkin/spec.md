# Spec F05 — Check-in

PRD: [`F05`](../../prd.md#f05--check-in). Herda F01; consome a página de gestão e a guarda de F02 e o repositório de ingressos de F03.

## 1. Módulo

`src/features/checkin/`: `service.ts` (`checkIn`), `routes.ts` (POST), `section.ts` (seção da página de gestão, `order: 20`, título "Check-in").

## 2. Regra (R10)

```ts
export const CHECKIN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;
export async function checkIn(db: Pool, eventId: string, rawCode: string): Promise<keyof typeof CHECKIN_MESSAGES>;
```

Em `withTransaction`:

1. Normaliza o código (`trim().toUpperCase()`); vazio → `invalid`.
2. `SELECT ... FROM tickets WHERE code = $1 FOR UPDATE`; inexistente **ou** `event_id <> eventId` → `invalid`.
3. Lê o evento (`status`); `cancelled` → `cancelled`.
4. `ticket.status <> 'confirmed'` → `notConfirmed`.
5. `checked_in_at IS NOT NULL` → `alreadyUsed`.
6. `UPDATE tickets SET checked_in_at = now(), updated_at = now() WHERE id = $1 AND checked_in_at IS NULL` → `ok`.

A ordem do código é a ordem do brief: a primeira condição verdadeira decide. O `FOR UPDATE` no ingresso torna dois check-ins simultâneos do mesmo código serializados (um `ok`, outro `alreadyUsed`). O check-in **não** muda `status`.

Decisão para evento cancelado: o campo continua disponível e vale a lista (um código de outro evento ainda recebe `Ingresso inválido para este evento`; um código do evento recebe `Evento cancelado`).

## 3. HTTP

- `POST /org/events/:id/checkin` com `code` — `requireOrganizer` + `loadOwnedEvent` (F02; evento de outro organizador → 404, nada muda). Chama `checkIn` e redireciona (302) para `/org/events/:id` com a mensagem como flash (F01).
- Seção (render): formulário com campo `code` e botão "Validar"; a mensagem do último check-in aparece no flash da página de gestão em `<p class="flash" role="status">`.

## 4. Testes

- Cada uma das 5 mensagens, inclusive precedência: código de outro evento em evento cancelado → `Ingresso inválido para este evento`; ingresso pendente em evento cancelado → `Evento cancelado`; ingresso não confirmado que já teria check-in não existe, mas confirmado com check-in → `Ingresso já utilizado`; código em minúsculas funciona.
- Concorrência: 2 `checkIn` simultâneos do mesmo código → `{ok, alreadyUsed}`.
- HTTP: seção aparece na gestão; POST de B no evento de A → 404 sem alterar `checked_in_at`; participante → 403; visitante → 302.
- Ingressos de qualquer canal (`storefront` e `partner`) passam pelo mesmo fluxo.

Fixtures usam as fábricas de F01 e/ou `purchaseTicket` + `processDueResponses` de F03; evento cancelado é obtido ajustando o status pela fábrica (F06 não é dependência).
