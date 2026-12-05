# Contrato F02 — Eventos do organizador

## Pré-requisitos de ambiente

- Os de [F01](../F01-foundation/contract.md) (Docker, Node 22, curl, helper `login`), produto no ar com `WEB_PORT=$P ./scripts/up.sh`, `$WEB=http://localhost:$P`.
- Jars: `jarA` (org.a), `jarB` (org.b), `jarP` (participante).
- `FUT` = data/hora daqui a 30 dias no formato `AAAA-MM-DDTHH:MM`; `PAST` = ontem no mesmo formato.
- Para R03 com vagas ocupadas, a F03 (compra) ainda não existe neste commit: o item C-F02-08 usa teste automatizado com fábrica de ingressos, e C-F02-09 insere ingressos direto no banco: `docker compose exec -T db psql -U catraca -d catraca -c "<SQL>"`.

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F02-01 | http | `POST /org/events` (jarA) com `name=Jazz F02&startsAt=$FUT&venue=Porão&capacity=2&price=100,00` | 302 para `/org/events/evt_...`; página de gestão mostra o evento com status rascunho e preço R$ 100,00 |
| C-F02-02 | http | `POST /org/events` (jarA) com `startsAt=$PAST` (demais válidos) | 422 com `A data de início precisa estar no futuro`; nenhum evento novo em `/org/events` |
| C-F02-03 | http | `POST /org/events` com `capacity=0`, depois `capacity=1.5`, depois `price=0` | 422 com as mensagens de lotação e preço |
| C-F02-04 | http | `POST /org/events/$E` (editar E de C-F02-01) com `startsAt=$PAST` | 422 com `A data de início precisa estar no futuro`; data não muda |
| C-F02-05 | http | `POST /org/events/$E/publish`; depois `GET /org/events/$E` | 302; página mostra status publicado e não mostra botão Publicar |
| C-F02-06 | teste | Teste automatizado: `listOnSaleEvents`/`getOnSaleEvent` retornam publicado e ignoram rascunho e cancelado | existe e passa nos gates |
| C-F02-07 | http | Editar E com `capacity=5` e `price=150,00` | 302; gestão mostra lotação 5 e R$ 150,00 |
| C-F02-08 | teste | Teste automatizado: evento com 2 tickets pending → lotação 1 rejeitada com `A lotação não pode ser menor que as vagas ocupadas`, lotação 3 aceita; mudar preço não altera `price_cents` dos tickets existentes | existe e passa |
| C-F02-09 | http+sql | Inserir 2 tickets `pending` em E via psql (colunas obrigatórias de `001_init.sql`); editar E com `capacity=1` | 422 com a mensagem de lotação; lotação continua 5 |
| C-F02-10 | http | `GET /org/events/$E` | página tem formulário de edição, ação de publicar (se rascunho) e endereço próprio `/org/events/<id>` |
| C-F02-11 | http | `GET /org/events` com jarB | 200 e o HTML não contém `Jazz F02` |
| C-F02-12 | http | `GET /org/events/$E` com jarB; `POST /org/events/$E` com jarB (`name=Hack`); `POST /org/events/$E/publish` com jarB | todos 404; HTML sem `Jazz F02`, sem lotação/preço; depois, com jarA, nome continua `Jazz F02` |
| C-F02-13 | sql+http | `UPDATE events SET status='cancelled', cancelled_at=now() WHERE id='$E'` via psql; `GET /org/events/$E` (jarA); `POST /org/events/$E` (editar nome); `POST /org/events/$E/publish` | página sem formulário de edição e com aviso de cancelado; POSTs rejeitados (4xx) sem mudar o evento |
| C-F02-14 | http | `GET /org/events/new` e `POST /org/events` com jarP | 403 nos dois, sem formulário/dados |
| C-F02-15 | http | Login de org.a pela seed e criação de evento (C-F01-02 + C-F02-01) | funciona sem passo manual extra |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F02-AC01 | C-F02-01, C-F02-03 |
| F02-AC02 | C-F02-02, C-F02-04 |
| F02-AC03 | C-F02-05, C-F02-06 |
| F02-AC04 | C-F02-07, C-F02-08 |
| F02-AC05 | C-F02-10 |
| F02-AC06 | C-F02-11, C-F02-12 |
| F02-AC07 | C-F02-13 |
| X-F01-F02-1 | C-F02-14, C-F02-15 |
| X-F01-F02-2 | C-F02-08, C-F02-09 |
