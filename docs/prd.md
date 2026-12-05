# PRD — Catraca MVP

| Campo | Valor |
|---|---|
| Produto | Catraca — venda de ingressos para eventos pequenos |
| Fonte | [`docs/brief.md`](brief.md) (regras R01–R13, gateway, API de parceiros) |
| Fluxo de aceite final | [`docs/evaluator-flow.md`](evaluator-flow.md) |
| Estado | [`docs/state.json`](state.json) |

## 1. Problema e objetivo

A primeira tentativa de MVP entregou features que funcionavam sozinhas e quebravam juntas: evento cancelado deixava gente entrar, o painel somava estorno como receita e um show de 100 lugares vendeu 112 ingressos. Este PRD divide o produto em features com **interfaces explícitas** (o que cada uma provê e consome) e com **critérios cross-feature** que só passam quando a feature que provê e a que consome funcionam juntas.

Objetivo do MVP: as quatro personas do brief (visitante, participante, organizador, parceiro) conseguem executar o [fluxo do avaliador](evaluator-flow.md) do início ao fim, na `main`, subindo o produto com um único comando.

## 2. Personas e canais

| Persona | Canal | Autenticação |
|---|---|---|
| Visitante | Web (vitrine) | nenhuma |
| Participante | Web (vitrine, "Meus ingressos") | conta própria (nome, e-mail, senha), sessão por cookie |
| Organizador | Web (área `/org`) | conta da seed, sessão por cookie |
| Parceiro | API `/api/partner/*` | cabeçalho `X-Api-Key` |

## 3. Decisões de produto que atravessam features

- **Uma fonte para vagas (R05).** Vagas ocupadas e disponíveis são calculadas em um único módulo (`seats`, de F01). Vitrine, API, edição de lotação e painel usam esse módulo; ninguém recalcula por conta própria.
- **Uma porta de compra (R06/R07).** Vitrine e API chamam o mesmo serviço `purchaseTicket` (F03). A garantia de lotação sob concorrência mora nele, não nos canais.
- **Status como máquina de estados.** `pending → confirmed | declined` (gateway, F03) e `pending → cancelled`, `confirmed → refunded` (cancelamento, F06). Nenhuma transição sai de `declined`, `cancelled` ou `refunded`. A resposta do gateway só altera ingresso que ainda está `pending` em evento não cancelado.
- **Preço congelado na compra (R03/R12).** O ingresso guarda o preço vigente no momento da compra; a receita soma esse valor.
- **Página de gestão extensível (R04).** F02 entrega a página `/org/events/:id` com um registro de seções; check-in (F05), cancelamento (F06) e painel (F07) entram como seções, sem editar o corpo da página uns dos outros.

## 4. Features

Convenções: `P-Fxx-n` é algo que a feature **provê**; `Fxx-ACnn` é critério de aceite da própria feature; `X-Fa-Fb-n` é critério **cross-feature** da dependência "Fb consome Fa". Toda regra R01–R13 é citada em pelo menos um critério.

### F01 — Fundação: harness, dados e contas

Base técnica e de acesso de que todas as outras dependem.

**Provê**

- `P-F01-1` Harness: `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`, `compose.yaml`, migrações automáticas no boot e seed idempotente.
- `P-F01-2` Schema completo do domínio (`users`, `sessions`, `events`, `tickets`) com os status do brief como restrições do banco.
- `P-F01-3` Módulo `seats`: `getSeatCounts(eventId)` → `{ capacity, occupied, available }` conforme R05.
- `P-F01-4` Contas e sessão: cadastro de participante, login, logout; `currentUser`; guardas `requireOrganizer` e `requireParticipant`.
- `P-F01-5` Casca web: layout HTML, escape de HTML, mensagens flash, formatação de dinheiro/data, rótulos de status, registro de plugins de feature.
- `P-F01-6` Helpers de teste: banco de teste limpo por teste e fábricas (`createUser`, `createEvent`, `createTicket`).

**Consome**: nada.

**Critérios**

- `F01-AC01` Em um clone limpo, `./scripts/up.sh` deixa o produto respondendo em `http://localhost:3000` com a seed carregada, sem outro passo.
- `F01-AC02` `./scripts/down.sh` encerra tudo que a subida iniciou (nenhuma porta do produto responde, nenhum container do projeto rodando); subir de novo funciona, inclusive a seed.
- `F01-AC03` `./scripts/gates.sh` roda checagem de tipos e testes automatizados e sai com código 0.
- `F01-AC04` A seed cria o organizador A, o organizador B e um participante; as credenciais do README funcionam; rodar a seed de novo não falha nem duplica contas.
- `F01-AC05` Participante cria conta com nome, e-mail e senha, fica logado, sai e entra de novo. E-mail repetido, e-mail inválido ou campo vazio são rejeitados com mensagem.
- `F01-AC06` (R13) Visitante que abre `/org/...` é levado ao login; participante logado recebe 403 sem dados de evento.
- `F01-AC07` (R05) `getSeatCounts` devolve ocupadas = pendentes + confirmados e disponíveis = lotação − ocupadas; em evento cancelado, disponíveis = 0 (testes automatizados).
- `F01-AC08` `AGENTS.md` na raiz traz os comandos de subir, derrubar e gates, as regras do projeto e o mapa de artefatos; `CLAUDE.md` aponta para ele.

### F02 — Eventos do organizador

Criação, edição e publicação de eventos e a página de gestão.

**Provê**

- `P-F02-1` Repositório de eventos: `createEvent`, `updateEvent`, `publishEvent`, `listOwnedEvents`, `getOwnedEvent`, `listOnSaleEvents`, `getOnSaleEvent` (à venda = publicado e não cancelado).
- `P-F02-2` Página de gestão `/org/events/:id` com registro de seções (`registerManagementSection`) para outras features.
- `P-F02-3` Guarda `loadOwnedEvent`: evento de outro organizador ou inexistente → 404 sem dados.

**Consome**: `P-F01-2`, `P-F01-3`, `P-F01-4`, `P-F01-5`, `P-F01-6`.

**Critérios**

- `F02-AC01` (R01, R02) O organizador cria evento com nome, data/hora de início, local, lotação e preço em reais; o evento nasce como rascunho. Lotação não inteira ou menor que 1, preço ≤ 0 ou campo vazio são rejeitados com mensagem.
- `F02-AC02` (R01) Data de início no passado é rejeitada ao criar e ao editar.
- `F02-AC03` (R02) Publicar muda o evento para publicado; `listOnSaleEvents` traz só eventos publicados e não cancelados.
- `F02-AC04` (R03) Aumentar a lotação é aceito; reduzir para menos que as vagas ocupadas é rejeitado; mudar o preço é aceito e não altera o preço gravado em ingressos existentes.
- `F02-AC05` (R04) Cada evento tem página de gestão em endereço próprio (`/org/events/:id`) com edição e publicação.
- `F02-AC06` (R13) A lista `/org/events` mostra só os eventos do organizador logado; abrir ou enviar formulário para o endereço de evento de outro organizador responde 404 sem nome, números ou ingressos do evento, e nada muda.
- `F02-AC07` (R11) Evento cancelado não pode ser editado nem republicado (o formulário de edição não aparece e o envio direto é rejeitado).

**Cross-feature**

- `X-F01-F02-1` (R13) Organizador da seed (F01) entra e cria evento (F02); participante logado recebe 403 em `/org/events/new` e no envio do formulário.
- `X-F01-F02-2` (R03, R05) A redução de lotação usa `seats` de F01: com 2 ingressos pendentes no evento, lotação 1 é rejeitada.

### F03 — Vitrine, compra e gateway

Vitrine pública, compra do participante, gateway simulado e "Meus ingressos".

**Provê**

- `P-F03-1` Serviço `purchaseTicket({ eventId, buyer, cardNumber, channel })` → ingresso `pending` ou erro `invalid_card` / `event_not_available` / `sold_out`. Atômico sob concorrência, congela o preço, gera código único e agenda a resposta do gateway.
- `P-F03-2` Gateway simulado e worker de respostas: aplica `confirmed`/`declined` apenas a ingresso ainda `pending` de evento não cancelado.
- `P-F03-3` Repositório de ingressos: `getTicketById`, `findTicketByCode`, `listTicketsByUser`.
- `P-F03-4` Páginas `/` (vitrine), `/events/:id` (detalhe e compra) e `/me/tickets`.

**Consome**: `P-F01-2`, `P-F01-3`, `P-F01-4`, `P-F01-5`, `P-F01-6`, `P-F02-1`.

**Critérios**

- `F03-AC01` (R02) A vitrine lista só eventos publicados e não cancelados; detalhe de rascunho responde 404.
- `F03-AC02` (R06, R08, R09) Participante compra com o cartão final 0001: o ingresso nasce pendente, a resposta não espera o gateway, e em até 5 s fica confirmado. "Meus ingressos" mostra evento, status (rótulo) e código.
- `F03-AC03` (R06) Cartão sem 16 dígitos é rejeitado e nenhum ingresso é criado.
- `F03-AC04` (R05, R06, R08) Ingresso pendente ocupa vaga; com o cartão final 0002 o ingresso fica recusado e a vaga volta.
- `F03-AC05` (R07) Sem vagas, a página do evento exibe `Ingressos esgotados` no lugar da compra, e uma tentativa de compra responde com `Ingressos esgotados`.
- `F03-AC06` (R07) Teste automatizado: 30 compras simultâneas em evento de lotação 5 resultam em exatamente 5 ingressos, repetido em 5 eventos novos.
- `F03-AC07` (R08) O gateway segue a tabela de finais e tempos do brief; o modo padrão é o simulado e não exige nenhuma chave. O fator de atraso só muda por variável de ambiente usada em testes.
- `F03-AC08` (R09) Códigos de ingresso são únicos (restrição no banco) e têm 8 caracteres.

**Cross-feature**

- `X-F01-F03-1` (R06, R13) Comprar exige sessão de participante (F01): visitante é levado ao login e volta ao evento.
- `X-F01-F03-2` (R05) A vitrine mostra as vagas disponíveis calculadas por `seats` de F01, contando os pendentes.
- `X-F02-F03-1` (R02) Evento publicado em F02 aparece na vitrine; rascunho não.
- `X-F02-F03-2` (R03) Após mudar o preço em F02, só as compras seguintes usam o novo preço (ingresso antigo mantém o preço anterior).
- `X-F02-F03-3` (R03, R05) Com ingressos comprados pela vitrine, reduzir a lotação em F02 abaixo das ocupadas é rejeitado.

### F04 — API de parceiros

As três rotas do contrato fixo.

**Provê**: `GET /api/partner/events`, `POST /api/partner/events/:eventId/purchases`, `GET /api/partner/tickets/:ticketId`, com autenticação por `X-Api-Key`.

**Consome**: `P-F01-3`, `P-F01-5`, `P-F01-6`, `P-F02-1`, `P-F03-1`, `P-F03-3`.

**Critérios**

- `F04-AC01` Sem `X-Api-Key` ou com chave inválida, as três rotas respondem `401 {"error":"unauthorized"}`.
- `F04-AC02` (R02, R05) `GET /api/partner/events` traz só publicados e não cancelados, com exatamente `id`, `name`, `startsAt` (ISO 8601 com offset), `priceCents` e `availableSeats`.
- `F04-AC03` (R06) Compra válida responde `202 {"ticketId","code","status":"pending"}` sem esperar o gateway.
- `F04-AC04` Erros na ordem do contrato: `422 invalid_request` (campo faltando, e-mail mal formado, cartão sem 16 dígitos) antes de `404 event_not_available` (inexistente, rascunho ou cancelado) antes de `409 sold_out`.
- `F04-AC05` `GET /api/partner/tickets/:id` responde `200` com `ticketId`, `code`, `eventId`, `status`, `checkedIn`; inexistente → `404 {"error":"ticket_not_found"}`.
- `F04-AC06` (R07) 30 requisições HTTP simultâneas em evento de lotação 5 → exatamente 5 × 202 e 25 × 409, em duas rodadas com eventos novos.

**Cross-feature**

- `X-F01-F04-1` (R05) `availableSeats` é o mesmo valor de `seats` de F01 (pendentes ocupam vaga).
- `X-F02-F04-1` (R02) Rascunho criado em F02 não aparece na listagem; depois de publicado, aparece.
- `X-F03-F04-1` (R07) Vagas ocupadas pela API esgotam a vitrine: a página do evento passa a exibir `Ingressos esgotados`.
- `X-F03-F04-2` (R08, R09) Ingresso comprado na vitrine é consultável pela API e reflete a resposta do gateway; ingresso comprado pela API com final 0004 fica `declined` e libera a vaga.

### F05 — Check-in

**Provê**: seção de check-in na página de gestão e `POST /org/events/:id/checkin`; serviço `checkIn(eventId, code)` → mensagem do R10; marca `checked_in` no ingresso.

**Consome**: `P-F01-4`, `P-F01-5`, `P-F01-6`, `P-F02-2`, `P-F02-3`, `P-F03-3`.

**Critérios**

- `F05-AC01` (R10) Cada situação produz a mensagem exata, na ordem de precedência: `Ingresso inválido para este evento`, `Evento cancelado`, `Ingresso não confirmado`, `Ingresso já utilizado`, `Entrada liberada`.
- `F05-AC02` (R10) Check-in é atômico: dois check-ins simultâneos do mesmo código resultam em um `Entrada liberada` e um `Ingresso já utilizado`.
- `F05-AC03` (R13) Organizador B não faz check-in em evento de A (404, ingresso não muda).

**Cross-feature**

- `X-F01-F05-1` (R13) Participante e visitante não conseguem enviar check-in (403 / login).
- `X-F02-F05-1` (R04) O campo de check-in aparece na página de gestão de F02.
- `X-F03-F05-1` (R09, R10) Código de ingresso confirmado comprado na vitrine → `Entrada liberada`; ingresso pendente → `Ingresso não confirmado`; código de outro evento → `Ingresso inválido para este evento`.

### F06 — Cancelamento de evento

**Provê**: seção de cancelamento na página de gestão e `POST /org/events/:id/cancel`; serviço `cancelEvent(organizerId, eventId)`.

**Consome**: `P-F01-4`, `P-F01-5`, `P-F01-6`, `P-F02-2`, `P-F02-3`, `P-F03-2`.

**Critérios**

- `F06-AC01` (R11) Só evento publicado pode ser cancelado; o cancelamento é irreversível (não há ação de desfazer; republicar e editar são rejeitados).
- `F06-AC02` (R11) No cancelamento, confirmados passam a estornados e pendentes a cancelados em até 10 s (na prática, na mesma transação).
- `F06-AC03` (R11) Resposta do gateway que chega depois do cancelamento não muda o status (pendente com cartão 0003 continua `cancelled` depois de 45 s).
- `F06-AC04` (R05) Evento cancelado tem 0 vagas disponíveis.
- `F06-AC05` (R13) Organizador B não cancela evento de A (404, nada muda).

**Cross-feature**

- `X-F01-F06-1` (R13) Participante e visitante não conseguem cancelar (403 / login).
- `X-F02-F06-1` (R02, R11) Evento cancelado sai de `listOnSaleEvents` e a edição de F02 passa a ser rejeitada.
- `X-F03-F06-1` (R11) Evento cancelado não vende na vitrine: a página do evento responde 404.
- `X-F03-F06-2` (R08, R11) O worker do gateway de F03 não sobrescreve `cancelled` nem `refunded`.

### F07 — Painel do evento

**Provê**: seção de painel na página de gestão com Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados; consulta `getDashboard(eventId)`. Também provê o script `scripts/evaluator-flow.mjs`, que automatiza os passos de produto do fluxo do avaliador.

**Consome**: `P-F01-3`, `P-F01-5`, `P-F01-6`, `P-F02-2`, `P-F02-3`, `P-F03-3`, F04 (vendas pela API), F05 (`checked_in`), F06 (status `refunded`).

**Critérios**

- `F07-AC01` (R12) Cada número segue a definição do brief: Confirmados inclui os que já fizeram check-in; Check-ins conta confirmados com check-in; Vagas disponíveis segue R05; Receita soma o preço congelado dos confirmados; Estornados conta `refunded`.
- `F07-AC02` (R03, R12) Dois ingressos a R$ 100,00 e um a R$ 150,00 confirmados → Receita R$ 350,00; recusados, cancelados e estornados não somam.
- `F07-AC03` (R13) Só o dono do evento vê o painel.
- `F07-AC04` O fluxo do avaliador (passos 2–16) roda de ponta a ponta contra o produto integrado.

**Cross-feature**

- `X-F01-F07-1` (R05) Vagas disponíveis do painel = `seats` de F01.
- `X-F02-F07-1` (R04, R12) O painel aparece na página de gestão de F02.
- `X-F03-F07-1` (R12) Vendas da vitrine entram no painel (pendente em Pendentes, confirmada em Confirmados e Receita).
- `X-F04-F07-1` (R12) Vendas da API entram no painel exatamente como as da vitrine.
- `X-F05-F07-1` (R10, R12) Check-in feito em F05 soma em Check-ins e o ingresso continua em Confirmados.
- `X-F06-F07-1` (R11, R12) Depois do cancelamento em F06: Confirmados 0, Pendentes 0, Vagas 0, Receita R$ 0,00 e Estornados = confirmados que havia.

## 5. Grafo de dependências

Aresta `A → B` = B consome algo que A provê.

```mermaid
graph LR
  F01 --> F02
  F01 --> F03
  F02 --> F03
  F01 --> F04
  F02 --> F04
  F03 --> F04
  F01 --> F05
  F02 --> F05
  F03 --> F05
  F01 --> F06
  F02 --> F06
  F03 --> F06
  F01 --> F07
  F02 --> F07
  F03 --> F07
  F04 --> F07
  F05 --> F07
  F06 --> F07
```

| Aresta | Critério(s) cross-feature |
|---|---|
| F01 → F02 | `X-F01-F02-1`, `X-F01-F02-2` |
| F01 → F03 | `X-F01-F03-1`, `X-F01-F03-2` |
| F02 → F03 | `X-F02-F03-1`, `X-F02-F03-2`, `X-F02-F03-3` |
| F01 → F04 | `X-F01-F04-1` |
| F02 → F04 | `X-F02-F04-1` |
| F03 → F04 | `X-F03-F04-1`, `X-F03-F04-2` |
| F01 → F05 | `X-F01-F05-1` |
| F02 → F05 | `X-F02-F05-1` |
| F03 → F05 | `X-F03-F05-1` |
| F01 → F06 | `X-F01-F06-1` |
| F02 → F06 | `X-F02-F06-1` |
| F03 → F06 | `X-F03-F06-1`, `X-F03-F06-2` |
| F01 → F07 | `X-F01-F07-1` |
| F02 → F07 | `X-F02-F07-1` |
| F03 → F07 | `X-F03-F07-1` |
| F04 → F07 | `X-F04-F07-1` |
| F05 → F07 | `X-F05-F07-1` |
| F06 → F07 | `X-F06-F07-1` |

## 6. Waves

| Wave | Features | Execução | Por quê |
|---|---|---|---|
| W1 | F01 | sequencial | base de tudo |
| W2 | F02 | sequencial | eventos são pré-requisito da compra |
| W3 | F03 | sequencial | a compra é a porta única de F04, F05 e F06 |
| **W4** | **F04, F05, F06** | **paralela** (3 branches/worktrees, 3 PRs) | consomem só F01–F03 e não dependem entre si |
| W5 | F07 | sequencial | o painel cruza vendas da API, check-in e estorno |

Regra de handoff: uma wave só começa depois que todas as features da wave anterior estão mergeadas na `main` com relatório de avaliação aprovado.

## 7. Rastreabilidade das regras

| Regra | Critérios |
|---|---|
| R01 | `F02-AC01`, `F02-AC02` |
| R02 | `F02-AC01`, `F02-AC03`, `F03-AC01`, `F04-AC02`, `X-F02-F03-1`, `X-F02-F04-1`, `X-F02-F06-1` |
| R03 | `F02-AC04`, `X-F01-F02-2`, `X-F02-F03-2`, `X-F02-F03-3`, `F07-AC02` |
| R04 | `F02-AC05`, `X-F02-F05-1`, `X-F02-F07-1` |
| R05 | `F01-AC07`, `X-F01-F02-2`, `F03-AC04`, `X-F01-F03-2`, `X-F02-F03-3`, `F04-AC02`, `X-F01-F04-1`, `F06-AC04`, `X-F01-F07-1` |
| R06 | `F03-AC02`, `F03-AC03`, `F03-AC04`, `X-F01-F03-1`, `F04-AC03` |
| R07 | `F03-AC05`, `F03-AC06`, `F04-AC06`, `X-F03-F04-1` |
| R08 | `F03-AC02`, `F03-AC04`, `F03-AC07`, `X-F03-F04-2`, `X-F03-F06-2` |
| R09 | `F03-AC02`, `F03-AC08`, `X-F03-F04-2`, `X-F03-F05-1` |
| R10 | `F05-AC01`, `F05-AC02`, `X-F03-F05-1`, `X-F05-F07-1` |
| R11 | `F02-AC07`, `F06-AC01`, `F06-AC02`, `F06-AC03`, `X-F02-F06-1`, `X-F03-F06-1`, `X-F03-F06-2`, `X-F06-F07-1` |
| R12 | `F07-AC01`, `F07-AC02`, `X-F02-F07-1`, `X-F03-F07-1`, `X-F04-F07-1`, `X-F05-F07-1`, `X-F06-F07-1` |
| R13 | `F01-AC06`, `F02-AC06`, `X-F01-F02-1`, `X-F01-F03-1`, `F05-AC03`, `X-F01-F05-1`, `F06-AC05`, `X-F01-F06-1`, `F07-AC03` |

## 8. Fora de escopo

- Deploy e qualquer ambiente além do local (Docker Compose na máquina do avaliador).
- Gateway de pagamento real, e-mail e notificações; o único gateway é o simulado.
- App mobile e qualidade visual: HTML simples renderizado no servidor, sem design system.
- Cadastro de organizador pelo produto (só seed) e recuperação de senha.
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Exclusão de eventos e despublicação (um evento publicado só sai da vitrine por cancelamento).
- Atualização em tempo real: recarregar a página mostra o status novo.
- Fuso horário configurável: o produto usa `America/Sao_Paulo` (UTC−03:00) para entrada e exibição.
- Paginação, busca e filtros na vitrine e na API.
- Rate limiting e rotação da chave de parceiro (uma única chave, por variável de ambiente).
