# Contrato F06 — Cancelamento de evento

## Pré-requisitos de ambiente

- Os de F01–F03: produto no ar (`WEB_PORT=$P ./scripts/up.sh`, **gateway padrão**), jars `jarA`, `jarB`, `jarP`, participante novo `jarN`, `FUT`.
- Compras pela vitrine (F03) com jarN; status lidos em `/me/tickets` ou via `docker compose exec -T db psql -U catraca -d catraca -c "SELECT id, code, status FROM tickets WHERE event_id='...'"`.
- A API de parceiros (F04) não existe neste commit; vendas e verificações usam a vitrine e o banco.

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F06-01 | http | A cria `Rascunho F06` sem publicar; `POST /org/events/$D/cancel` | evento continua rascunho; flash `Só eventos publicados podem ser cancelados` |
| C-F06-02 | http | A cria e publica `Show F06` (lotação 5, R$ 50,00) = `$E3`; jarN compra com 4000000000000003 (T5) e logo depois com 4000000000000001 (T6); esperar T6 `confirmed` (≤ 6 s) | T5 pendente, T6 confirmado |
| C-F06-03 | http | Antes de 30 s da compra de T5: `POST /org/events/$E3/cancel` (jarA); em até 10 s ler status de T5 e T6 | 302; T6 `refunded`, T5 `cancelled`; `events.status = 'cancelled'` |
| C-F06-04 | http | `GET /` e `GET /events/$E3` deslogado; jarN `POST /events/$E3/purchase` com 0001 | vitrine sem `Show F06`; detalhe 404; compra 404 sem ingresso novo |
| C-F06-05 | http | `GET /org/events/$E3` (jarA); `POST /org/events/$E3` (editar nome); `POST /org/events/$E3/publish` | gestão sem formulário de edição e sem botão de cancelar, com `Evento cancelado`; edição e republicação rejeitadas; evento inalterado |
| C-F06-06 | http | `POST /org/events/$E3/cancel` de novo | nada muda (status e ingressos iguais); flash `Evento já cancelado` |
| C-F06-07 | sql | 45 s depois da compra de T5: status de T5 e T6 | T5 continua `cancelled`, T6 continua `refunded` (resposta tardia do gateway ignorada) |
| C-F06-08 | teste | Teste automatizado de `seats` em evento cancelado (0 disponíveis) e de resposta tardia/corrida com `processDueResponses` | existem e passam nos gates |
| C-F06-09 | http | A cria e publica `Outro F06`; jarB `POST /org/events/<id>/cancel` | 404 sem dados; evento continua publicado |
| C-F06-10 | http | jarP e deslogado: `POST /org/events/<id Outro F06>/cancel` | 403 e 302 para login; evento continua publicado |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F06-AC01 | C-F06-01, C-F06-05, C-F06-06 |
| F06-AC02 | C-F06-02, C-F06-03 |
| F06-AC03 | C-F06-07, C-F06-08 |
| F06-AC04 | C-F06-08 |
| F06-AC05 | C-F06-09 |
| X-F01-F06-1 | C-F06-10 |
| X-F02-F06-1 | C-F06-04, C-F06-05 |
| X-F03-F06-1 | C-F06-04 |
| X-F03-F06-2 | C-F06-07, C-F06-08 |
