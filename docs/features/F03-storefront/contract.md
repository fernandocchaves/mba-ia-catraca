# Contrato F03 — Vitrine, compra e gateway

## Pré-requisitos de ambiente

- Os de [F01](../F01-foundation/contract.md) e [F02](../F02-events/contract.md): produto no ar com `WEB_PORT=$P ./scripts/up.sh` **com `GATEWAY_DELAY_SCALE` padrão (1)**, jars `jarA`, `jarB`, `jarP`, `FUT`.
- Um participante novo criado por `POST /signup` (jar `jarN`).
- Criar eventos como A via `POST /org/events` e publicar via `POST /org/events/:id/publish` (F02).

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F03-01 | http | Criar `Rascunho F03` (lotação 2, R$ 100,00) sem publicar; `GET /` deslogado; `GET /events/<id>` | `/` não contém `Rascunho F03`; detalhe → 404 |
| C-F03-02 | http | Publicar o evento (agora `$E1`); `GET /` deslogado | `/` contém o nome, o preço `R$ 100,00` e `2` vagas disponíveis |
| C-F03-03 | http | Deslogado: `POST /events/$E1/purchase` com `cardNumber=4000000000000001` | 302 para `/login?next=...`; nenhum ingresso criado |
| C-F03-04 | http | jarN: `POST /events/$E1/purchase` com `cardNumber=4000000000000001`, medindo o tempo (`-w %{time_total}`); imediatamente `GET /me/tickets` | resposta em < 1 s (302); "Meus ingressos" mostra `Rascunho F03` (nome do evento), status `pendente` e um código de 8 caracteres |
| C-F03-05 | http | Repetir `GET /me/tickets` a cada 1 s por até 5 s | status passa a `confirmado` em ≤ 5 s |
| C-F03-06 | http | jarN: `POST /events/$E1/purchase` com `cardNumber=123` e com `4000 0000 0000 0001`; contar ingressos em `/me/tickets` | 422 com `Número do cartão deve ter 16 dígitos`; contagem de ingressos não muda |
| C-F03-07 | http | jarN: comprar `$E1` com `4000000000000002`; `GET /events/$E1` em seguida | logo após a compra: 0 vagas disponíveis e `Ingressos esgotados` (pendente ocupa a vaga) |
| C-F03-08 | http | Esperar 6 s; `GET /me/tickets` e `GET /events/$E1` | ingresso `recusado`; evento volta a 1 vaga e mostra o formulário de compra |
| C-F03-09 | http | Encher `$E1` (comprar com 0001 até 0 vagas); `GET /events/$E1`; `POST /events/$E1/purchase` com 0001 | GET mostra `Ingressos esgotados` sem formulário; POST → 409 com `Ingressos esgotados`; ocupadas no banco = lotação |
| C-F03-10 | teste | Teste automatizado de rajada: 5 eventos novos de lotação 5 × 30 compras simultâneas | cada rodada: 5 ok / 25 sold_out; passa nos gates |
| C-F03-11 | teste | Testes do gateway: tabela de finais e intervalos de atraso (rápidos 2–4 s, lentos 30–40 s, dentro dos intervalos do brief); worker aplica só a `pending` de evento não cancelado | existem e passam |
| C-F03-12 | comando | `grep -rn "GATEWAY_DELAY_SCALE" src compose.yaml` e `docker compose exec app printenv GATEWAY_DELAY_SCALE` | default 1 no modo padrão; nenhuma chave de pagamento exigida |
| C-F03-13 | sql | `SELECT code, count(*) FROM tickets GROUP BY code HAVING count(*) > 1`; `\d tickets` | nenhuma duplicata; restrição `UNIQUE` em `code`; todos com 8 caracteres |
| C-F03-14 | http | Evento `Preço F03` (lotação 3, R$ 100,00) publicado; jarN compra com 0001; A edita preço para R$ 150,00 (F02); jarN compra de novo; `SELECT price_cents FROM tickets WHERE event_id=...` | 10000 e 15000; página do evento mostra R$ 150,00 |
| C-F03-15 | http | No evento `Preço F03` com 2 ocupadas, A tenta lotação 1 (F02) | 422 com a mensagem de lotação; lotação não muda |
| C-F03-16 | http | jarP (participante da seed) abre `/me/tickets` | não vê ingressos do jarN (só os próprios) |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F03-AC01 | C-F03-01 |
| F03-AC02 | C-F03-04, C-F03-05, C-F03-16 |
| F03-AC03 | C-F03-06 |
| F03-AC04 | C-F03-07, C-F03-08 |
| F03-AC05 | C-F03-09 |
| F03-AC06 | C-F03-10 |
| F03-AC07 | C-F03-05, C-F03-08, C-F03-11, C-F03-12 |
| F03-AC08 | C-F03-13 |
| X-F01-F03-1 | C-F03-03 |
| X-F01-F03-2 | C-F03-02, C-F03-07 |
| X-F02-F03-1 | C-F03-01, C-F03-02 |
| X-F02-F03-2 | C-F03-14 |
| X-F02-F03-3 | C-F03-15 |
