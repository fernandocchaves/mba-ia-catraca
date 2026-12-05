# Plano F02 — Eventos do organizador

1. Branch `feat/f02-events`; esqueleto `src/features/events/` registrado em `features/index.ts`; commit e PR rascunho.
2. `validation.ts` + testes unitários das mensagens de R01. Commit.
3. `repository.ts` (create, listOwned, getOwned, listOnSale, getOnSale) + testes de integração. Commit.
4. `guard.ts` (`loadOwnedEvent`) e `management.ts` (registro de seções). Commit.
5. Rotas: lista, novo, criar, página de gestão, editar, publicar, com flash e re-render 422. Commit.
6. `updateEvent`/`publishEvent` transacionais (lock, R03 via `seats`, cancelado bloqueado) + testes R03, R11, R13. Commit.
7. Gates verdes; subir e exercitar o contrato por curl; derrubar. PR pronto com saída dos gates.
