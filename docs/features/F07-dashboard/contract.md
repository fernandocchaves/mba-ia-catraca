# Contrato F07 — Painel do evento

## Pré-requisitos de ambiente

- Produto integrado (F01–F06 na base) no ar com `WEB_PORT=$P ./scripts/up.sh` e **gateway padrão**; `$API=$WEB`; `KEY=catraca-partner-dev-key`; jars `jarA`, `jarB`, `jarP`, participante novo `jarN`; `FUT`.
- Leitura do painel: `curl -s -b jarA $WEB/org/events/$E | grep -o 'data-metric="[a-zA-Z]*">[^<]*'`.

## Itens

| ID | Tipo | Como verificar | Esperado |
|---|---|---|---|
| C-F07-01 | http | A cria e publica `Painel F07` (lotação 2, R$ 100,00); `GET /org/events/$E` | seção com os rótulos exatos `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`; valores 0,0,0,2,`R$ 0,00`,0 |
| C-F07-02 | http | jarN compra na vitrine com 0001; ler o painel imediatamente | Pendentes 1, Vagas disponíveis 1, Confirmados 0, Receita `R$ 0,00` |
| C-F07-03 | http | Após 6 s, ler o painel | Confirmados 1, Pendentes 0, Receita `R$ 100,00` |
| C-F07-04 | http | Compra pela API com 0004 (`202 pending`); ler o painel; após 45 s ler de novo | primeiro Pendentes 1 e Vagas 0; depois Pendentes 0, Vagas 1, Confirmados 1 (recusado não soma) |
| C-F07-05 | http | Compra pela API com 0001 (T3); A muda preço para R$ 150,00 e lotação para 3 (F02); compra pela API com 0001 (T4); após 6 s ler o painel | Confirmados 3, Pendentes 0, Check-ins 0, Vagas 0, Receita `R$ 350,00`, Estornados 0 |
| C-F07-06 | http | Check-in (F05) do código da compra da vitrine; ler o painel | Check-ins 1 e Confirmados continua 3 |
| C-F07-07 | http | jarB `GET /org/events/$E` | 404 sem `data-metric` nem `Painel F07` |
| C-F07-08 | http | A cria e publica `Cancel F07` (lotação 5, R$ 50,00); API compra com 0003 e com 0001; após 6 s cancela (F06); ler o painel em ≤ 10 s e de novo após 45 s | nas duas leituras: Confirmados 0, Pendentes 0, Check-ins 0, Vagas 0, Receita `R$ 0,00`, Estornados 1 |
| C-F07-09 | http | A cria e publica evento de lotação 5 (R$ 10,00); rajada de 30 compras pela API (`xargs -P 30`); em ≤ 10 s ler o painel | `5 202` / `25 409`; painel Confirmados 5 e Vagas 0 |
| C-F07-10 | teste | Testes automatizados de `getDashboard` (todos os status, canais, preço congelado, pós-cancelamento) | existem e passam nos gates |
| C-F07-11 | comando | `node scripts/evaluator-flow.mjs` (com o produto no ar) | todos os passos `OK`; exit 0 |

## Mapeamento critério → itens

| Critério | Itens |
|---|---|
| F07-AC01 | C-F07-01, C-F07-02, C-F07-03, C-F07-06, C-F07-10 |
| F07-AC02 | C-F07-05, C-F07-10 |
| F07-AC03 | C-F07-07 |
| F07-AC04 | C-F07-11 |
| X-F01-F07-1 | C-F07-02, C-F07-04 |
| X-F02-F07-1 | C-F07-01 |
| X-F03-F07-1 | C-F07-02, C-F07-03 |
| X-F04-F07-1 | C-F07-04, C-F07-05, C-F07-09 |
| X-F05-F07-1 | C-F07-06 |
| X-F06-F07-1 | C-F07-08 |
