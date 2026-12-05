# Catraca — MVP construído em modo agente

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construída do zero com SDD: brief → PRD → spec/plano/contrato por feature → implementação por agentes → avaliação independente → fluxo do avaliador na `main`.

## Como rodar

Pré-requisitos no host: **Docker** (com Compose v2), **Git** e **Node.js 22 LTS** (só para o script opcional do fluxo). Nenhuma chave ou variável é obrigatória: o modo padrão usa o gateway de pagamento simulado.

| Ação | Comando | O que faz |
|---|---|---|
| Subir | `./scripts/up.sh` | `docker compose up -d --build --wait`: Postgres + app; o app aplica as migrações e a seed no boot e só fica "healthy" depois disso |
| Derrubar | `./scripts/down.sh` | `docker compose down --remove-orphans`: para e remove todos os containers e a rede da subida (o volume do banco fica, então a próxima subida reaproveita os dados e a seed roda de novo sem erro) |
| Gates | `./scripts/gates.sh` | `tsc --noEmit` + Vitest (testes de integração contra um Postgres descartável, num projeto Compose separado, sem porta no host; tudo é removido no fim) |
| Fluxo do avaliador (opcional) | `node scripts/evaluator-flow.mjs` | com o produto no ar, executa os passos 2–16 de [`docs/evaluator-flow.md`](docs/evaluator-flow.md) por HTTP, com os tempos reais do gateway (~2 min) |

Se a porta 3000 estiver ocupada, suba com `WEB_PORT=3300 ./scripts/up.sh` e use `WEB=http://localhost:3300 API=http://localhost:3300 node scripts/evaluator-flow.mjs`.

Variáveis opcionais: `WEB_PORT` (porta no host, padrão `3000`), `PARTNER_API_KEY` (padrão `catraca-partner-dev-key`), `GATEWAY_DELAY_SCALE` (padrão `1`; só os testes usam valores menores). Banco (sem porta no host): `docker compose exec -T db psql -U catraca -d catraca`.

## Endereços

| | URL |
|---|---|
| Produto (`$WEB`) | `http://localhost:3000` (ou `http://localhost:$WEB_PORT` se subir com outra porta) |
| API de parceiros (`$API`) | o mesmo endereço do produto, rotas em `/api/partner/...` |

Páginas: `/` vitrine · `/events/:id` evento e compra · `/signup`, `/login` · `/me/tickets` Meus ingressos · `/org/events` área do organizador · `/org/events/:id` página de gestão (edição, publicação, painel, check-in e cancelamento).

## Credenciais

Senha de todas as contas da seed: `catraca123`.

| Papel | E-mail |
|---|---|
| Organizador A | `org.a@catraca.dev` |
| Organizador B | `org.b@catraca.dev` |
| Participante | `participante@catraca.dev` |
| Chave de parceiro (`$KEY`, cabeçalho `X-Api-Key`) | `catraca-partner-dev-key` |

Participantes novos se cadastram em `/signup`. Cartões do gateway simulado: final `0001` aprova e `0002` recusa em 2–4 s; `0003` aprova e `0004` recusa em 30–40 s; qualquer outro final recusa em 2–4 s; o número precisa ter 16 dígitos.

## Mapa dos artefatos

| Artefato | Onde |
|---|---|
| Porta de entrada dos agentes | [`AGENTS.md`](AGENTS.md) (comandos, regras, mapa); [`CLAUDE.md`](CLAUDE.md) aponta para ele |
| Brief (R01–R13, gateway, API) | [`docs/brief.md`](docs/brief.md) |
| PRD (features, Provê/Consome, grafo, waves, critérios, rastreabilidade, fora de escopo) | [`docs/prd.md`](docs/prd.md) |
| Fluxo do avaliador | [`docs/evaluator-flow.md`](docs/evaluator-flow.md) · automação: [`scripts/evaluator-flow.mjs`](scripts/evaluator-flow.mjs) |
| Protocolos | [`docs/process/implementer.md`](docs/process/implementer.md), [`docs/process/evaluator.md`](docs/process/evaluator.md) (com o modelo de relatório) |
| Estado do projeto | [`docs/state.json`](docs/state.json) |

Cada feature tem `spec.md`, `plan.md`, `contract.md` e `evaluations/` (relatórios):

| Feature | Wave | Pasta | PR | Relatório mais recente |
|---|---|---|---|---|
| F01 — Fundação: harness, dados e contas | W1 | [`docs/features/F01-foundation/`](docs/features/F01-foundation/) | [#1](https://github.com/fernandocchaves/mba-ia-catraca/pull/1) | [eval-001](docs/features/F01-foundation/evaluations/2026-12-05-eval-001.md) |
| F02 — Eventos do organizador | W2 | [`docs/features/F02-events/`](docs/features/F02-events/) | [#2](https://github.com/fernandocchaves/mba-ia-catraca/pull/2) | [eval-001](docs/features/F02-events/evaluations/2026-12-05-eval-001.md) |
| F03 — Vitrine, compra e gateway | W3 | [`docs/features/F03-storefront/`](docs/features/F03-storefront/) | [#3](https://github.com/fernandocchaves/mba-ia-catraca/pull/3) | [eval-002](docs/features/F03-storefront/evaluations/2026-12-05-eval-002.md) |
| F04 — API de parceiros | **W4 (paralela)** | [`docs/features/F04-partner-api/`](docs/features/F04-partner-api/) | [#4](https://github.com/fernandocchaves/mba-ia-catraca/pull/4) | [eval-001](docs/features/F04-partner-api/evaluations/2026-12-05-eval-001.md) |
| F05 — Check-in | **W4 (paralela)** | [`docs/features/F05-checkin/`](docs/features/F05-checkin/) | [#6](https://github.com/fernandocchaves/mba-ia-catraca/pull/6) | [eval-001](docs/features/F05-checkin/evaluations/2026-12-05-eval-001.md) |
| F06 — Cancelamento de evento | **W4 (paralela)** | [`docs/features/F06-cancellation/`](docs/features/F06-cancellation/) | [#5](https://github.com/fernandocchaves/mba-ia-catraca/pull/5) | [eval-001](docs/features/F06-cancellation/evaluations/2026-12-05-eval-001.md) |
| F07 — Painel do evento + fluxo do avaliador | W5 | [`docs/features/F07-dashboard/`](docs/features/F07-dashboard/) | [#7](https://github.com/fernandocchaves/mba-ia-catraca/pull/7) | [eval-001](docs/features/F07-dashboard/evaluations/2026-12-05-eval-001.md) |

### Wave paralela (W4)

F04, F05 e F06 foram implementadas ao mesmo tempo por três agentes, cada um na sua branch e worktree (`feat/f04-partner-api`, `feat/f05-checkin`, `feat/f06-cancellation`), e integradas por PR:

- [PR #4 — F04 — API de parceiros](https://github.com/fernandocchaves/mba-ia-catraca/pull/4)
- [PR #5 — F06 — Cancelamento de evento](https://github.com/fernandocchaves/mba-ia-catraca/pull/5)
- [PR #6 — F05 — Check-in](https://github.com/fernandocchaves/mba-ia-catraca/pull/6)

| PR | Primeiro commit (UTC) | Último commit de implementação (UTC) |
|---|---|---|
| #4 | 2026-12-05 22:59:10 | 2026-12-05 23:02:57 |
| #5 | 2026-12-05 22:59:17 | 2026-12-05 23:02:30 |
| #6 | 2026-12-05 22:59:17 | 2026-12-05 23:03:02 |

O primeiro commit de cada PR é anterior ao último dos outros dois (confira em "Commits" de cada PR). Os três PRs adicionaram uma linha no mesmo ponto de `src/features/index.ts`; o segundo e o terceiro merge tiveram conflito, resolvido mantendo os três registros, com os gates rodados na integração antes de cada merge (commits `Merge remote-tracking branch 'origin/main' into feat/...`).

## Decisões

### Stack e por quê

Node.js 22 + TypeScript, Fastify 5, HTML renderizado no servidor (sem SPA), PostgreSQL 16 com SQL explícito (sem ORM), Vitest contra Postgres real e Docker Compose.

- **Um runtime só.** A máquina do avaliador já tem Node; app, testes e o script do fluxo usam o mesmo runtime, e todo o resto (Postgres, build) roda em container.
- **Postgres** porque a regra mais difícil (R07) é de concorrência, e ela se resolve com transações e locks de linha do banco, não com código de aplicação.
- **SQL explícito** para que cada `FOR UPDATE` e cada `UPDATE ... WHERE status = ...` fique visível na revisão e na avaliação.
- **HTML do servidor** porque nenhum critério avalia design: formulários simples são fáceis de exercitar por curl e pelo script do fluxo.
- **Testes contra o banco real** (`fastify.inject` + Postgres do `gates.sh`), porque concorrência só se prova no banco de verdade.

### Como R07 foi garantida sob concorrência

Vitrine e API chamam a mesma função, `purchaseTicket` ([`src/features/purchase/service.ts`](src/features/purchase/service.ts)). Dentro de uma transação ela:

1. trava a linha do evento com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`;
2. só depois do lock conta as vagas ocupadas (`pending` + `confirmed`) com o módulo único `getSeatCounts` (R05);
3. sem vaga → `sold_out`; com vaga → insere o ingresso `pending` com o preço vigente congelado.

O lock serializa todas as compras do mesmo evento (e a edição de lotação de F02, que usa o mesmo lock), e em READ COMMITTED cada comando depois do lock enxerga os ingressos commitados pelas transações anteriores. Logo, duas compras nunca enxergam a mesma vaga livre. A prova:

- teste automatizado: 5 rodadas × 30 compras simultâneas em eventos novos de lotação 5 → exatamente 5 ok em cada; corrida entre compras e redução de lotação; rajada HTTP via `inject`;
- avaliadores rodaram a rajada do passo 15 por `xargs -P 30` em eventos novos (F04: 3 rodadas; F03: rajada pela vitrine com 30 participantes; F07 e fluxo final: mais rodadas) — sempre `5 202` / `25 409`;
- o fluxo final na `main` (abaixo) repete a rajada em E4 e E5.

### Como a resposta assíncrona do gateway foi implementada

- Na compra, o gateway simulado ([`src/features/purchase/gateway.ts`](src/features/purchase/gateway.ts)) decide o resultado pelo final do cartão e sorteia o atraso; o ingresso é gravado `pending` com `gateway_outcome` e `gateway_respond_at` (só os 4 últimos dígitos do cartão ficam guardados). A compra responde na hora (302 na vitrine, 202 na API), sem esperar o gateway (R06).
- Um worker no processo do app ([`src/features/purchase/worker.ts`](src/features/purchase/worker.ts)) roda a cada 250 ms um único `UPDATE` que aplica as respostas vencidas, **só** em ingressos ainda `pending` de eventos não cancelados. Como o "agendamento" está no banco, respostas pendentes sobrevivem a restart do app.
- O cancelamento ([`src/features/cancellation/service.ts`](src/features/cancellation/service.ts)) roda numa transação com lock no evento e um único `UPDATE ... CASE` (confirmados → estornados, pendentes → cancelados), sem janela entre dois comandos. Se o worker confirmar um ingresso ao mesmo tempo, o `UPDATE` do cancelamento espera o lock da linha e reavalia a versão nova (vira estornado); se o cancelamento vier antes, o worker não encontra mais `pending` nem evento ativo. Resposta que chega depois não muda nada (R11).
- Intervalos: o brief pede 2–5 s para os cartões rápidos e o fluxo exige o status novo em até 5 s. Durante a integração (F07) vimos que sortear até 5 s, somado ao ciclo do worker e à leitura, estourava 5 s em ~5% das compras; o intervalo rápido passou a 2–4 s (dentro do brief). Os lentos seguem em 30–40 s. `GATEWAY_DELAY_SCALE` existe só para os testes automatizados; o modo padrão segue a tabela.

### Como a avaliação foi isolada do implementador

- Orquestração por um agente principal (Claude Code) que escreveu brief, PRD, specs, planos e contratos e **não** escreveu código de produto.
- Cada feature foi implementada por um **subagente novo** (contexto vazio) numa worktree própria, seguindo [`docs/process/implementer.md`](docs/process/implementer.md): branch, PR, gates verdes, sem merge e sem tocar em relatórios.
- Cada avaliação foi feita por **outro subagente novo**, que recebeu só o SHA, uma worktree *detached* nesse commit, uma porta livre e o contrato, seguindo [`docs/process/evaluator.md`](docs/process/evaluator.md). O avaliador não lê o corpo do PR nem as mensagens do implementador antes de concluir; cada item do contrato recebe PASS/FAIL com a evidência (comando, resposta HTTP, SQL).
- O relatório é escrito pelo avaliador, commitado pelo orquestrador na branch da feature num commit próprio (`eval(Fxx): ...`) e nunca mais editado; reavaliação gera arquivo novo (ex.: F03 `eval-002`, depois da correção do gateway descoberta pela F07). Confira: `git log --format="%h %ad" --date=iso -- docs/features/*/evaluations/*.md`.
- Merge só com o relatório mais recente aprovando todos os itens; o `docs/state.json` é atualizado em seguida.
- Ferramenta e modelo de todos os agentes: Claude Code, `claude-opus-5-5`.

## Verificação final na `main`

Executada depois do último merge, a partir de um clone limpo do GitHub numa pasta vazia, seguindo [`docs/evaluator-flow.md`](docs/evaluator-flow.md). Na máquina usada, a porta 3000 já estava ocupada por outro projeto, então a verificação rodou com `WEB_PORT=3300` (é o único ajuste; com a porta livre, o padrão 3000 vale).

| Passo | Como | Resultado |
|---|---|---|
| 1 | `git clone` + `./scripts/up.sh` | no ar em 13 s, seed carregada (logins de A, B e participante → 302) |
| 2–16 | `node scripts/evaluator-flow.mjs` | **83/83 OK** em 106 s; repetido no mesmo banco após derrubar e subir: **83/83 OK** em 109 s |
| 15 (literal) | `seq 30 \| xargs -P 30 ... curl` em dois eventos novos | `5 202` / `25 409` nas duas rodadas; painel com Confirmados 5 e Vagas 0 |
| 17 | `./scripts/gates.sh` | `Test Files 28 passed`, 249 testes, `gates: OK` |
| 17 | `./scripts/down.sh` | porta não responde (`curl` exit 7); `docker ps` sem containers do projeto nem dos gates |
| 17 | `./scripts/up.sh` de novo | sobe sem erro; credenciais da seed funcionam; nenhum `error` no log do app |
| 18 | `git log -- docs/features/*/evaluations/*.md` | cada um dos 8 relatórios aparece em um único commit; todos os caminhos do `state.json` existem |

Achado da integração: o fluxo pegou que o intervalo rápido do gateway (2–5 s) às vezes estourava os 5 s exigidos para o status confirmado. A correção entrou na F07 como `fix(F03)` com teste de regressão, a spec e o contrato da F03 foram revisados e a F03 foi **reavaliada** (`eval-002`, 16/16, 20 compras medidas entre 2,56 s e 4,60 s).

## Estrutura do código

```
src/
  app.ts, server.ts, config.ts, seed.ts
  db/            pool, withTransaction, migrações (SQL)
  domain/        seats (R05), dinheiro, datas, ids, status
  auth/          contas, sessões, guardas (R13)
  web/           html com escape, layout, flash
  features/      events (F02), storefront + purchase (F03), partner-api (F04),
                 checkin (F05), cancellation (F06), dashboard (F07)
test/            testes de integração (Vitest + Postgres)
scripts/         up.sh, down.sh, gates.sh, evaluator-flow.mjs
```
