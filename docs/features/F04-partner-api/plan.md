# Plano F04 — API de parceiros

1. Branch `feat/f04-partner-api` (worktree própria, wave paralela W4); esqueleto do plugin registrado em `features/index.ts`; **primeiro commit e push imediatos**; PR rascunho.
2. Hook de autenticação + testes de 401. Commit.
3. `GET /events` com formato exato + testes. Commit.
4. `POST /events/:id/purchases` com validação de corpo (422, inclusive JSON malformado), mapeamento de erros e 202 + testes da ordem de erros. Commit.
5. `GET /tickets/:id` + testes (inclui ingresso da vitrine). Commit.
6. Teste de rajada HTTP (2 rodadas). Commit.
7. Gates; subir em porta própria (`WEB_PORT=3104`); exercitar o contrato com curl, inclusive a rajada com `xargs -P 30` duas vezes; derrubar. PR pronto.
