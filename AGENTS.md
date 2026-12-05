# AGENTS.md — porta de entrada dos agentes

Você está no repositório da **Catraca**, um MVP de venda de ingressos construído em modo agente com SDD (Spec-Driven Development). Leia este arquivo inteiro antes de qualquer ação.

## Comandos

Todos rodam da raiz do repositório e só precisam de Docker, Git e Node.js LTS no host.

| Ação | Comando | O que faz |
|---|---|---|
| Subir | `./scripts/up.sh` | `docker compose up -d --build --wait`: Postgres + app; o app aplica migrações e a seed no boot. Produto em `http://localhost:${WEB_PORT:-3000}`. |
| Derrubar | `./scripts/down.sh` | `docker compose down --remove-orphans`: para e remove todos os containers e a rede da subida (o volume do banco fica). |
| Gates | `./scripts/gates.sh` | Sobe um Postgres descartável num projeto Compose próprio, roda `npm run check` (tsc + vitest) num container e remove tudo ao final. Precisa passar antes de qualquer PR. |
| Fluxo do avaliador | `node scripts/evaluator-flow.mjs` | Roda os passos de produto do [fluxo do avaliador](docs/evaluator-flow.md) contra o produto no ar (disponível a partir de F07). |

Variáveis úteis: `WEB_PORT` (porta no host, padrão 3000 — use outra se rodar em paralelo com outra worktree), `PARTNER_API_KEY` (padrão `catraca-partner-dev-key`), `GATEWAY_DELAY_SCALE` (padrão `1`; só testes usam valores menores).

Credenciais da seed (senha `catraca123` para todas): organizador A `org.a@catraca.dev`, organizador B `org.b@catraca.dev`, participante `participante@catraca.dev`.

## Regras do projeto

1. **O brief manda.** Comportamento vem de [`docs/brief.md`](docs/brief.md) (R01–R13). Se a spec contradiz o brief, pare e registre a dúvida no PR; não invente regra.
2. **Trabalhe só na sua feature.** Leia a spec, o plano e o contrato em `docs/features/<Fxx>-*/`. Não mude comportamento de outra feature; se precisar de algo que ela não provê, registre no PR.
3. **Interfaces do PRD são contrato.** Use os módulos que o PRD lista em "Provê" (ex.: `seats` para vagas, `purchaseTicket` para comprar). Não recalcule vagas, não crie outra porta de compra, não escreva SQL de outra feature.
4. **Concorrência é do banco.** Toda mudança que depende de contagem de vagas ou de status roda em transação com lock da linha do evento (`SELECT ... FOR UPDATE`) ou em `UPDATE ... WHERE status = ...` condicional.
5. **Gates verdes antes do PR.** `./scripts/gates.sh` precisa sair com 0. Teste novo para cada critério testável da sua feature.
6. **Quem implementa não avalia.** Implementador nunca escreve relatório de avaliação. Relatórios em `docs/features/<Fxx>-*/evaluations/` são criados por um avaliador de contexto separado e **nunca são editados depois do commit** — uma reavaliação cria um arquivo novo.
7. **Branch por feature, PR para a `main`.** Branch `feat/<fxx>-<slug>`; commits pequenos em português; sem linha `Co-Authored-By`. Merge só depois do relatório aprovado.
8. **Estado do projeto.** [`docs/state.json`](docs/state.json) é atualizado pelo orquestrador depois de cada avaliação e merge. Leia-o para saber onde o projeto está.
9. **Sem segredos reais.** O gateway é simulado; nenhuma chave de pagamento existe ou é necessária.

## Mapa de artefatos

| Artefato | Caminho |
|---|---|
| Brief (regras R01–R13) | [`docs/brief.md`](docs/brief.md) |
| PRD (features, Provê/Consome, grafo, waves, critérios) | [`docs/prd.md`](docs/prd.md) |
| Fluxo do avaliador | [`docs/evaluator-flow.md`](docs/evaluator-flow.md) |
| Spec, plano, contrato e relatórios de cada feature | `docs/features/<Fxx>-<slug>/{spec.md,plan.md,contract.md,evaluations/}` |
| Protocolo do implementador | [`docs/process/implementer.md`](docs/process/implementer.md) |
| Protocolo do avaliador e modelo de relatório | [`docs/process/evaluator.md`](docs/process/evaluator.md) |
| Estado do projeto | [`docs/state.json`](docs/state.json) |
| Código | `src/` (app), `test/` (testes), `scripts/` (harness), `compose*.yaml`, `Dockerfile` |

Features: `F01-foundation`, `F02-events`, `F03-storefront`, `F04-partner-api`, `F05-checkin`, `F06-cancellation`, `F07-dashboard`.
