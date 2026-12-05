# Plano F03 — Vitrine, compra e gateway

1. Branch `feat/f03-storefront`; esqueleto de `src/features/purchase/` e `src/features/storefront/`; commit e PR rascunho.
2. `gateway.ts` (`decide`, tabela de finais, `GATEWAY_DELAY_SCALE`) + testes. Commit.
3. `tickets.ts` (repositório) + `service.ts` (`purchaseTicket` com lock e congelamento de preço) + testes unitários/integração. Commit.
4. Teste de rajada R07 (5 rodadas × 30 compras simultâneas) e teste de corrida com edição de lotação. Commit.
5. `worker.ts` (`processDueResponses` + laço) registrado em `workers`; testes de transições e de evento cancelado. Commit.
6. Páginas: vitrine, detalhe/compra, `/me/tickets`, mensagens exatas (`Ingressos esgotados`). Testes HTTP. Commit.
7. Gates; subir com `GATEWAY_DELAY_SCALE` padrão; comprar com 0001 e 0002 pela interface (curl com cookie) e conferir os tempos; derrubar. PR pronto.
