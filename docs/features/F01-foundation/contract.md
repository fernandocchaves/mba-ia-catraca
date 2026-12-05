# Contrato F01 — Fundação

O avaliador exercita estes itens no commit avaliado. `$WEB` = `http://localhost:$WEB_PORT`.

## Pré-requisitos de ambiente

- Docker com Compose v2, Git, Node.js 22 LTS, `curl`.
- Worktree limpa no commit avaliado; nenhuma outra instância usando `$WEB_PORT`.
- Helper de login por curl (cookie jar):

```bash
login() { # $1 email, $2 jar
  curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" -c "$2" -b "$2" \
    -X POST "$WEB/login" --data-urlencode "email=$1" --data-urlencode "password=catraca123"
}
```

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F01-01 | comando | Em clone/worktree limpa: `WEB_PORT=$P ./scripts/up.sh`; depois `curl -s -o /dev/null -w "%{http_code}" $WEB/` e `curl -s $WEB/healthz` | up sai com 0; `/` → 200; `/healthz` → 200 |
| C-F01-02 | comando | Logo após a subida, `login org.a@catraca.dev jarA`, `login org.b@catraca.dev jarB`, `login participante@catraca.dev jarP` | os três respondem 302 (A e B para `/org/events`, participante para `/`) — seed carregada sem passo extra |
| C-F01-03 | comando | `./scripts/down.sh`; `curl -s -m 3 $WEB/healthz`; `docker ps --filter "label=com.docker.compose.project=$(basename $PWD)"` | curl falha (conexão recusada); `docker ps` sem containers do projeto |
| C-F01-04 | comando | `WEB_PORT=$P ./scripts/up.sh` de novo; repetir login de C-F01-02; `docker compose logs app \| grep -i error` | sobe sem erro; logins funcionam (seed reexecutada sem erro nem duplicação) |
| C-F01-05 | comando | `./scripts/gates.sh; echo exit=$?` | roda `tsc` e `vitest` (mostra contagem de testes) e termina com `exit=0` |
| C-F01-06 | http | `POST /signup` com `name=Ana&email=ana.f01@example.com&password=segredo1` (jar novo); depois `GET /` com o jar; `POST /logout`; `GET /` | signup → 302; página logada mostra "Sair"/nome; após logout mostra "Entrar" |
| C-F01-07 | http | `POST /login` com `ana.f01@example.com` / `segredo1` | 302 (login com a conta criada) |
| C-F01-08 | http | `POST /signup` repetindo `ana.f01@example.com`; outro com `email=invalido`; outro com `name=` vazio | nenhum cria conta; HTML com `E-mail já cadastrado`, mensagem de e-mail inválido e de campo obrigatório |
| C-F01-09 | http | Sem cookie: `curl -s -o /dev/null -w "%{http_code} %{redirect_url}" $WEB/org/events` | 302 para `/login?next=...` |
| C-F01-10 | http | Com jar do participante: `GET /org/events` | 403, sem lista de eventos |
| C-F01-11 | teste | Teste automatizado de `getSeatCounts` (listado na saída de gates) cobrindo pending+confirmed ocupando, declined/cancelled/refunded não ocupando e evento cancelado com 0 disponíveis | testes existem e passam em C-F01-05 |
| C-F01-12 | teste | Teste automatizado que roda a seed duas vezes e confere 3 contas | existe e passa |
| C-F01-13 | arquivo | Ler `AGENTS.md` e `CLAUDE.md` | AGENTS.md tem subir/derrubar/gates, regras e mapa de artefatos; CLAUDE.md aponta para AGENTS.md |
| C-F01-14 | comando | `grep -rniE "stripe\|pagar\.me\|api[_-]?key.*sk_" src compose.yaml` e conferir que `up.sh` não pede variável obrigatória | nenhum segredo de pagamento; sobe só com defaults |

## Mapeamento critério → itens

| Critério (PRD) | Itens |
|---|---|
| F01-AC01 | C-F01-01, C-F01-02 |
| F01-AC02 | C-F01-03, C-F01-04 |
| F01-AC03 | C-F01-05 |
| F01-AC04 | C-F01-02, C-F01-04, C-F01-12 |
| F01-AC05 | C-F01-06, C-F01-07, C-F01-08 |
| F01-AC06 | C-F01-09, C-F01-10 |
| F01-AC07 | C-F01-11 |
| F01-AC08 | C-F01-13 |
| (harness: modo simulado sem chave) | C-F01-14 |

F01 não consome nenhuma feature; os critérios cross-feature das arestas `F01 → Fxx` estão nos contratos das features consumidoras.
