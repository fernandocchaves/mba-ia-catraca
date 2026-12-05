# Catraca — MVP construído em modo agente

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups), construída do zero com SDD: brief → PRD → spec/plano/contrato por feature → implementação por agentes → avaliação independente.

> Em construção: este README é completado ao final das waves (mapa de artefatos, PRs da wave paralela e decisões).

## Como rodar

Pré-requisitos no host: Docker (com Compose v2), Git e Node.js 22 LTS. Nenhuma chave ou variável é obrigatória.

| Ação | Comando |
|---|---|
| Subir (Postgres + app; migrações e seed no boot) | `./scripts/up.sh` |
| Derrubar (remove containers e rede; o volume do banco fica) | `./scripts/down.sh` |
| Gates (tsc + testes contra Postgres descartável) | `./scripts/gates.sh` |

- Produto: `http://localhost:3000` (outra porta: `WEB_PORT=3101 ./scripts/up.sh`).
- Banco (sem porta no host): `docker compose exec -T db psql -U catraca -d catraca`.
- Variáveis opcionais: `WEB_PORT` (padrão `3000`), `PARTNER_API_KEY` (padrão `catraca-partner-dev-key`), `GATEWAY_DELAY_SCALE` (padrão `1`; só testes usam valores menores).

## Credenciais da seed

Senha de todas as contas: `catraca123`.

| Papel | E-mail |
|---|---|
| Organizador A | `org.a@catraca.dev` |
| Organizador B | `org.b@catraca.dev` |
| Participante | `participante@catraca.dev` |

Participantes novos se cadastram em `/signup`. Chave da API de parceiros (cabeçalho `X-Api-Key`): `catraca-partner-dev-key`.

## Documentação

- Agentes: comece por [`AGENTS.md`](AGENTS.md).
- Brief: [`docs/brief.md`](docs/brief.md) · PRD: [`docs/prd.md`](docs/prd.md) · Estado: [`docs/state.json`](docs/state.json)
- Specs, planos e contratos: `docs/features/<Fxx>-*/`.
