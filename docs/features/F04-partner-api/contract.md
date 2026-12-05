# Contrato F04 — API de parceiros

## Pré-requisitos de ambiente

- Os de F01–F03: produto no ar com `WEB_PORT=$P ./scripts/up.sh` (gateway padrão), `$API=$WEB`, `KEY=catraca-partner-dev-key`, jars `jarA`, `jarN` (participante novo), `FUT`.
- `jq` (ou `node -e`) para ler JSON.
- Eventos criados/publicados como A pelas rotas de F02.

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F04-01 | http | Para cada rota (`GET /api/partner/events`, `POST /api/partner/events/evt_x/purchases` com corpo válido, `GET /api/partner/tickets/tkt_x`): sem header e com `X-Api-Key: errada` | 6 × `401 {"error":"unauthorized"}` |
| C-F04-02 | http | A cria `Draft F04` (lotação 2, R$ 100,00) sem publicar; `GET /api/partner/events` | 200; `Draft F04` ausente |
| C-F04-03 | http | Publicar (`$E1`); `GET /api/partner/events` | item de `$E1` com exatamente as chaves `id,name,startsAt,priceCents,availableSeats`; `priceCents` 10000; `availableSeats` 2; `startsAt` ISO com `-03:00` |
| C-F04-04 | http | `POST /api/partner/events/$E1/purchases` `{"buyerEmail":"t1@example.com","cardNumber":"4000000000000004"}` com tempo | `202 {"ticketId":"tkt_...","code":"<8>","status":"pending"}` em < 1 s; listagem mostra `availableSeats` 1 |
| C-F04-05 | http | Corpo inválido em `$E1`: `{}`; `{"buyerEmail":"x","cardNumber":"4000000000000001"}`; `{"buyerEmail":"a@b.com","cardNumber":"123"}`; corpo `not json` | 4 × `422 {"error":"invalid_request"}` |
| C-F04-06 | http | Corpo inválido em `evt_inexistente` | 422 (corpo é verificado antes do evento) |
| C-F04-07 | http | Corpo válido em `evt_inexistente` e no evento rascunho | 2 × `404 {"error":"event_not_available"}` |
| C-F04-08 | http | Comprar `$E1` com 0001 (ocupa a última vaga); nova compra com 0001 | segunda → `409 {"error":"sold_out"}` |
| C-F04-09 | http | jarN `GET /events/$E1` (vitrine, F03) | HTML com `Ingressos esgotados` (vagas ocupadas pela API) |
| C-F04-10 | http | `GET /api/partner/tickets/<ticketId de C-F04-04>` logo e depois de 40 s | primeiro `pending`; depois `declined` com `checkedIn:false`; listagem volta a `availableSeats` 1 |
| C-F04-11 | http | jarN compra um evento publicado na vitrine com 0001; obter o `id` do ingresso no banco (`SELECT id FROM tickets WHERE buyer_email=...`); `GET /api/partner/tickets/<id>` após 6 s | `200` com `status:"confirmed"`, `eventId` correto, `checkedIn:false` |
| C-F04-12 | http | `GET /api/partner/tickets/tkt_naoexiste` | `404 {"error":"ticket_not_found"}` |
| C-F04-13 | comando | Dois eventos novos de lotação 5 publicados; para cada um: `seq 30 \| xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/api/partner/events/$E/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' \| sort \| uniq -c` | nas duas rodadas: exatamente `5 202` e `25 409` |
| C-F04-14 | teste | Testes automatizados (401, formato, ordem de erros, rajada HTTP) | existem e passam nos gates |
| C-F04-15 | sql | Para um evento com compras da API: `SELECT count(*) FROM tickets WHERE event_id=$E AND status IN ('pending','confirmed')` vs `availableSeats` | `availableSeats = capacity − count` |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F04-AC01 | C-F04-01 |
| F04-AC02 | C-F04-02, C-F04-03 |
| F04-AC03 | C-F04-04 |
| F04-AC04 | C-F04-05, C-F04-06, C-F04-07, C-F04-08 |
| F04-AC05 | C-F04-10, C-F04-11, C-F04-12 |
| F04-AC06 | C-F04-13, C-F04-14 |
| X-F01-F04-1 | C-F04-04, C-F04-15 |
| X-F02-F04-1 | C-F04-02, C-F04-03 |
| X-F03-F04-1 | C-F04-09 |
| X-F03-F04-2 | C-F04-10, C-F04-11 |
