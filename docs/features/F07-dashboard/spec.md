# Spec F07 — Painel do evento

PRD: [`F07`](../../prd.md#f07--painel-do-evento). Herda F01; consome F02 (gestão), F03 (ingressos e preço congelado), F04 (vendas da API), F05 (`checked_in_at`) e F06 (`refunded`).

## 1. Consulta (`src/features/dashboard/service.ts`)

```ts
export type Dashboard = {
  confirmed: number; pending: number; checkIns: number;
  availableSeats: number; revenueCents: number; refunded: number;
};
export async function getDashboard(q: Queryable, eventId: string): Promise<Dashboard>;
```

Uma query agregada sobre `tickets` do evento, **sem filtro de canal** (vitrine e API contam igual):

```sql
SELECT
  count(*) FILTER (WHERE status = 'confirmed')                               AS confirmed,
  count(*) FILTER (WHERE status = 'pending')                                 AS pending,
  count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL) AS check_ins,
  coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)          AS revenue_cents,
  count(*) FILTER (WHERE status = 'refunded')                                AS refunded
FROM tickets WHERE event_id = $1
```

`availableSeats` vem de `getSeatCounts` (F01) — não é recalculado aqui. Receita soma o `price_cents` congelado de cada ingresso confirmado (R03/R12); `declined`, `cancelled` e `refunded` não somam.

## 2. Seção da página de gestão

`registerManagementSection({ id: 'dashboard', order: 10, title: 'Painel' })` renderiza uma lista de definição com rótulos **exatos** e valores com atributo `data-metric` para leitura automática:

```html
<dl class="dashboard">
  <dt>Confirmados</dt><dd data-metric="confirmed">3</dd>
  <dt>Pendentes</dt><dd data-metric="pending">0</dd>
  <dt>Check-ins</dt><dd data-metric="checkIns">1</dd>
  <dt>Vagas disponíveis</dt><dd data-metric="availableSeats">0</dd>
  <dt>Receita</dt><dd data-metric="revenue">R$ 350,00</dd>
  <dt>Estornados</dt><dd data-metric="refunded">0</dd>
</dl>
```

A seção é renderizada pela página de gestão de F02, então herda `requireOrganizer` + `loadOwnedEvent` (R13). Sem atualização em tempo real: recarregar a página atualiza os números.

## 3. Script do fluxo do avaliador (`scripts/evaluator-flow.mjs`)

Script Node (sem dependências, `fetch` nativo, cookies manuais) que executa os passos de produto 2–16 de [`docs/evaluator-flow.md`](../../evaluator-flow.md) contra `WEB`/`API` (padrão `http://localhost:3000`) e `KEY`, com os tempos reais do gateway. Cada verificação imprime `OK`/`FAIL` com o passo; sai com código ≠ 0 se algo falhar. Lê o painel pelos atributos `data-metric`, o flash do check-in pelo `role="status"`, e cria a conta de participante nova com e-mail único por execução (pode rodar várias vezes no mesmo banco). Duração esperada: ~3 min (esperas de 45 s do gateway lento).

## 4. Testes

- `getDashboard` com ingressos em todos os status, canais misturados e check-in → números exatos; receita com dois preços (100 + 100 + 150 = 350,00).
- Após `cancelEvent` (F06): confirmados 0, pendentes 0, vagas 0, receita 0, estornados = confirmados anteriores.
- HTTP: seção na página de gestão com os rótulos exatos; B → 404 sem números.
