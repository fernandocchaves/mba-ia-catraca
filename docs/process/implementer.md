# Protocolo do implementador

O implementador é um agente de código que recebe **uma** feature. Ele trabalha numa branch própria (ou worktree) e entrega um PR. Ele não avalia o próprio trabalho: a aprovação vem de um avaliador com contexto separado (ver [`evaluator.md`](evaluator.md)).

## Entrada

1. [`AGENTS.md`](../../AGENTS.md) (regras e comandos).
2. [`docs/brief.md`](../brief.md) e a seção da feature em [`docs/prd.md`](../prd.md), incluindo o que ela consome.
3. `docs/features/<Fxx>-*/spec.md`, `plan.md` e `contract.md`.
4. O código já mergeado das features de que ela depende.

## Passos

1. Crie a branch `feat/<fxx>-<slug>` a partir da `main` atualizada (ou use a worktree recebida).
2. Faça um primeiro commit cedo (esqueleto do módulo) e abra o PR como rascunho: `gh pr create --draft --base main`.
3. Siga o plano etapa por etapa. Cada etapa termina com testes e um commit.
4. Escreva testes automatizados para todo item do contrato marcado como `teste`.
5. Rode `./scripts/gates.sh` até passar. Suba o produto (`WEB_PORT=<porta livre> ./scripts/up.sh`), exercite manualmente os itens do contrato que dependem de HTTP/UI e derrube (`./scripts/down.sh`).
6. Faça push, marque o PR como pronto (`gh pr ready`) e descreva no corpo: o que foi feito, como testar, desvios da spec (se houver) e a saída final dos gates.

## Não faça

- Não edite relatórios em `evaluations/` nem `docs/state.json`.
- Não mude o contrato para caber no código. Se um item do contrato estiver errado, registre no PR.
- Não altere comportamento de outra feature; não duplique regras que outra feature provê.
- Não faça merge do próprio PR.
- Não adicione linha `Co-Authored-By` nos commits.

## Correção após reprovação

Quando um relatório reprova itens, a correção é feita na mesma branch (ou numa branch `fix/<fxx>-<slug>` se a feature já estiver na `main`), com commits que citam o item (`fix(F03): C-F03-05 ...`). Depois disso, um **novo** avaliador gera um **novo** relatório.
