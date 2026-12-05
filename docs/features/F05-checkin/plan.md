# Plano F05 — Check-in

1. Branch `feat/f05-checkin` (worktree própria, wave paralela W4); esqueleto de `src/features/checkin/` registrado; **primeiro commit e push imediatos**; PR rascunho.
2. `service.ts` com `checkIn` e as mensagens exatas + testes de cada situação e da precedência. Commit.
3. Teste de concorrência (dois check-ins simultâneos). Commit.
4. `routes.ts` + `section.ts` (registro na página de gestão, `order: 20`) + testes HTTP (R13, flash com a mensagem). Commit.
5. Gates; subir em porta própria (`WEB_PORT=3105`); exercitar o contrato; derrubar. PR pronto.
