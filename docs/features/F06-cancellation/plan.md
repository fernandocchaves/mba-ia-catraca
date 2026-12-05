# Plano F06 — Cancelamento de evento

1. Branch `feat/f06-cancellation` (worktree própria, wave paralela W4); esqueleto de `src/features/cancellation/` registrado; **primeiro commit e push imediatos**; PR rascunho.
2. `service.ts` (`cancelEvent` transacional com UPDATE único) + testes de transição e de irreversibilidade. Commit.
3. Testes de resposta tardia e de corrida com `processDueResponses` (F03). Commit.
4. `routes.ts` + `section.ts` (`order: 90`) + testes HTTP (R13, vitrine 404, edição rejeitada). Commit.
5. Gates; subir em porta própria (`WEB_PORT=3106`); exercitar o contrato (inclusive a espera de 45 s com cartão 0003); derrubar. PR pronto.
