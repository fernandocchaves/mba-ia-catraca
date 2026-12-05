# Plano F07 — Painel do evento

1. Branch `feat/f07-dashboard` a partir da `main` com W4 mergeada; esqueleto de `src/features/dashboard/`; commit e PR rascunho.
2. `service.ts` (`getDashboard`) + testes com todos os status, canais e check-in. Commit.
3. `section.ts` (`order: 10`, rótulos exatos, `data-metric`) + testes HTTP (R13). Commit.
4. Testes cross-feature: venda pela API (F04) e pela vitrine (F03), check-in (F05) e cancelamento (F06) refletidos no painel. Commit.
5. `scripts/evaluator-flow.mjs` (passos 2–16). Commit.
6. Gates; subir; rodar o script do fluxo duas vezes; derrubar. PR pronto com a saída.
