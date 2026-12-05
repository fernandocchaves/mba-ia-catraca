# Contrato F05 — Check-in

## Pré-requisitos de ambiente

- Os de F01–F03: produto no ar (`WEB_PORT=$P ./scripts/up.sh`, gateway padrão), jars `jarA`, `jarB`, `jarP`, participante novo `jarN`, `FUT`.
- Helper: `checkin() { curl -s -L -b "$1" -c "$1" -X POST "$WEB/org/events/$2/checkin" --data-urlencode "code=$3" | grep -o 'class="flash"[^<]*<\?[^<]*' ; }` — ou extrair o texto do flash do HTML seguido o redirect.
- Os códigos de ingresso aparecem em `/me/tickets` (vitrine) ou podem ser lidos via `docker compose exec -T db psql -U catraca -d catraca -c "SELECT code, status FROM tickets WHERE event_id='...'"`.
- Evento cancelado: F06 não existe neste commit; o item usa `UPDATE events SET status='cancelled' ...` via psql.

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F05-01 | http | A cria e publica `Show F05` (lotação 3); `GET /org/events/$E` | página de gestão contém o formulário de check-in (campo `code`) |
| C-F05-02 | http | jarN compra `Show F05` na vitrine com 0001; esperar 6 s (confirmado); check-in do código C1 | `Entrada liberada` |
| C-F05-03 | http | Check-in de C1 de novo | `Ingresso já utilizado` |
| C-F05-04 | http | jarN compra com 4000000000000003 (fica pendente ~30 s); check-in desse código (C2) | `Ingresso não confirmado` |
| C-F05-05 | http | Check-in de `ZZZZZZZZ` | `Ingresso inválido para este evento` |
| C-F05-06 | http | A cria e publica `Outro F05`; jarN compra com 0001; check-in desse código em `Show F05` | `Ingresso inválido para este evento` |
| C-F05-07 | http | Check-in de C1 digitado em minúsculas, com espaços nas pontas | `Ingresso já utilizado` (normalização) |
| C-F05-08 | sql+http | `UPDATE events SET status='cancelled' WHERE id='$E'`; check-in de C1, de C2 e do código de `Outro F05` | C1 e C2 → `Evento cancelado`; código de outro evento → `Ingresso inválido para este evento` |
| C-F05-09 | sql | `SELECT status, checked_in_at FROM tickets WHERE code='C1'` | `confirmed` com `checked_in_at` preenchido (check-in não é status) |
| C-F05-10 | http | jarB `POST /org/events/<id Outro F05>/checkin` com o código válido dele | 404, sem nome/dados; `checked_in_at` continua nulo |
| C-F05-11 | http | jarP e deslogado: `POST /org/events/$E/checkin` | 403 e 302 para login, respectivamente |
| C-F05-12 | teste | Testes automatizados das 5 mensagens, precedência e concorrência (2 check-ins simultâneos → 1 liberada, 1 já utilizado) | existem e passam nos gates |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F05-AC01 | C-F05-02, C-F05-03, C-F05-04, C-F05-05, C-F05-07, C-F05-08, C-F05-12 |
| F05-AC02 | C-F05-12 |
| F05-AC03 | C-F05-10 |
| X-F01-F05-1 | C-F05-11 |
| X-F02-F05-1 | C-F05-01 |
| X-F03-F05-1 | C-F05-02, C-F05-04, C-F05-06, C-F05-09 |
