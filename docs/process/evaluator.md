# Protocolo do avaliador

O avaliador é um agente **com contexto separado do implementador** (sessão nova ou subagente novo, sem o histórico da implementação). Ele recebe só o commit a avaliar e o contrato da feature, exercita cada item e escreve um relatório novo. Ele não corrige código.

## Entrada

- Commit (SHA) e branch a avaliar.
- [`AGENTS.md`](../../AGENTS.md), [`docs/brief.md`](../brief.md) e `docs/features/<Fxx>-*/contract.md`.
- Uma porta livre para subir o produto (`WEB_PORT`).

O avaliador **não** lê o corpo do PR, mensagens do implementador nem relatórios anteriores antes de terminar a própria verificação: o veredito sai do que ele observa.

## Passos

1. Em uma worktree limpa no commit indicado (`git worktree add <dir> <sha>`), confira `git status` limpo.
2. Rode `./scripts/gates.sh` e guarde a saída final.
3. Suba o produto: `WEB_PORT=<porta> ./scripts/up.sh`.
4. Para cada item do contrato, execute exatamente o "Como verificar" e compare com o "Esperado". Evidência é saída de comando, resposta HTTP (status + corpo) ou trecho de HTML. Um item sem evidência é `FAIL`.
5. Derrube (`./scripts/down.sh`) e confirme com `docker ps` que nada do projeto ficou rodando.
6. Escreva o relatório em `docs/features/<Fxx>-*/evaluations/<AAAA-MM-DD>-eval-<NNN>.md`, com `NNN` = próximo número livre. Nunca edite um relatório existente.
7. Veredito final: `APROVADO` só se todos os itens forem `PASS`.

## Modelo de relatório

````markdown
# Avaliação <Fxx> — eval-<NNN>

| Campo | Valor |
|---|---|
| Data | AAAA-MM-DD HH:MM (fuso) |
| Feature | Fxx — <nome> |
| Branch | feat/... |
| Commit avaliado | <sha completo> |
| Ferramenta | Claude Code — subagente avaliador (contexto novo, sem histórico do implementador) |
| Modelo | <id do modelo> |
| Contrato | docs/features/<Fxx>-*/contract.md (no commit avaliado) |
| Veredito | APROVADO / REPROVADO (n/m itens PASS) |

## Ambiente

- gates: `<última linha relevante da saída>`
- subida: `<comando e porta>`

## Itens

### C-Fxx-01 — <título> — PASS|FAIL

Comando:

```bash
...
```

Evidência:

```text
...
```

(... um bloco por item ...)

## Resumo

| Item | Veredito |
|---|---|
| C-Fxx-01 | PASS |

## Reprovações e observações

- <item>: <o que falhou, o que era esperado, como reproduzir>
````
