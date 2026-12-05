# Spec F01 — Fundação: harness, dados e contas

PRD: [`F01`](../../prd.md#f01--fundação-harness-dados-e-contas). Esta spec também fixa as **convenções técnicas de todo o projeto**: as features seguintes as herdam.

## 1. Stack e por quê

| Camada | Escolha | Motivo |
|---|---|---|
| Runtime | Node.js 22 LTS + TypeScript (strict) | o avaliador já tem Node; um só runtime para app, testes e script do fluxo |
| HTTP | Fastify 5 + `@fastify/formbody` + `@fastify/cookie` | leve, `inject()` para testes HTTP sem porta |
| UI | HTML renderizado no servidor (template literals com escape) | nenhum critério avalia design; zero build de front |
| Banco | PostgreSQL 16 (driver `pg`) | transações e `SELECT ... FOR UPDATE` para R07 |
| Testes | Vitest contra Postgres real | concorrência só se prova no banco de verdade |
| Ambiente | Docker Compose | um comando sobe tudo; nada além de Docker no host |

Sem ORM: SQL explícito em repositórios por feature, para que locks e `WHERE status = ...` fiquem visíveis.

## 2. Estrutura de pastas

```
compose.yaml            # db + app (porta ${WEB_PORT:-3000}:3000)
compose.gates.yaml      # serviço "gates" (target dev) para scripts/gates.sh
Dockerfile              # multi-stage: deps → dev (tsx/vitest) → build → runtime
package.json            # scripts: dev, build, start, migrate, seed, typecheck, test, check
tsconfig.json
vitest.config.ts        # fileParallelism: false; setup em test/setup.ts
scripts/up.sh, down.sh, gates.sh
src/
  config.ts             # lê env: DATABASE_URL, PORT, PARTNER_API_KEY, GATEWAY_DELAY_SCALE, SESSION_TTL_HOURS
  server.ts             # entrypoint: buildApp() + listen + start de workers registrados
  app.ts                # buildApp({ db }): registra plugins core e features (lista em src/features/index.ts)
  db/pool.ts            # Pool pg; helper withTransaction(fn)
  db/migrate.ts         # aplica src/db/migrations/*.sql em ordem, tabela schema_migrations, lock advisory
  db/migrations/001_init.sql
  seed.ts               # seed idempotente
  domain/seats.ts       # getSeatCounts (R05)
  domain/ids.ts         # newId('evt'|'tkt'|'usr'), newTicketCode()
  domain/money.ts       # parseReais('150,00') → 15000; formatCents(35000) → 'R$ 350,00'
  domain/dates.ts       # parseLocalDateTime('2027-01-10T21:00') → Date (−03:00); formatDateTime; toIsoWithOffset
  domain/status.ts      # TICKET_STATUS, rótulos pt-BR, EVENT_STATUS
  web/html.ts           # html`` com escape automático, raw(), page()
  web/layout.ts         # layout(title, body, { user, flash }) com navegação por papel
  web/flash.ts          # setFlash(reply, msg) / readFlash(request) via cookie
  auth/passwords.ts     # scrypt + salt
  auth/sessions.ts      # createSession, destroySession, loadUser (decorator request.user)
  auth/guards.ts        # requireOrganizer, requireParticipant (preHandlers)
  auth/routes.ts        # GET/POST /signup, GET/POST /login, POST /logout
  features/index.ts     # lista de plugins de feature registrados por buildApp
  features/home.ts      # GET / placeholder (substituído pela vitrine em F03), GET /healthz
test/
  setup.ts              # migra o banco de teste uma vez
  helpers.ts            # resetDb(), buildTestApp(), login(app, email) → cookie, factories
  *.test.ts
```

Features novas vivem em `src/features/<nome>/` (ex.: `src/features/events/`) e se registram em `src/features/index.ts`. Workers (ex.: gateway) se registram em uma lista `workers` exportada do mesmo arquivo, iniciada por `server.ts` e **não** por `buildApp` (testes iniciam o worker explicitamente).

## 3. Schema (`001_init.sql`)

```sql
CREATE TABLE users (
  id text PRIMARY KEY,                       -- usr_xxxxxxxx
  name text NOT NULL,
  email text NOT NULL UNIQUE,                -- sempre minúsculo
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('organizer','participant')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  id text PRIMARY KEY,                       -- token aleatório 32 bytes base64url
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE events (
  id text PRIMARY KEY,                       -- evt_xxxxxxxx
  organizer_id text NOT NULL REFERENCES users(id),
  name text NOT NULL,
  starts_at timestamptz NOT NULL,
  venue text NOT NULL,
  capacity integer NOT NULL CHECK (capacity >= 1),
  price_cents integer NOT NULL CHECK (price_cents > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','cancelled')),
  published_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_organizer_idx ON events (organizer_id);
CREATE TABLE tickets (
  id text PRIMARY KEY,                       -- tkt_xxxxxxxx
  event_id text NOT NULL REFERENCES events(id),
  user_id text REFERENCES users(id),         -- null em compras da API de parceiros
  buyer_email text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('storefront','partner')),
  code text NOT NULL UNIQUE,                 -- 8 caracteres
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','declined','cancelled','refunded')),
  price_cents integer NOT NULL CHECK (price_cents > 0),  -- preço congelado na compra (R03)
  card_last4 text NOT NULL,
  gateway_outcome text NOT NULL CHECK (gateway_outcome IN ('approved','declined')),
  gateway_respond_at timestamptz NOT NULL,   -- quando o gateway simulado "responde"
  gateway_responded_at timestamptz,
  checked_in_at timestamptz,                 -- check-in não é status (R10)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_pending_due_idx ON tickets (gateway_respond_at) WHERE status = 'pending';
CREATE INDEX tickets_user_idx ON tickets (user_id);
```

F01 cria todas as tabelas para que nenhuma feature paralela precise de migração concorrente. Features podem acrescentar migrações `0NN_<feature>.sql` se realmente precisarem; o número é o próximo livre na `main`.

## 4. Módulo `seats` (R05)

```ts
export type SeatCounts = { capacity: number; occupied: number; available: number };
export async function getSeatCounts(q: Queryable, eventId: string): Promise<SeatCounts | null>;
```

- `occupied = count(tickets WHERE status IN ('pending','confirmed'))`.
- `available = status === 'cancelled' ? 0 : max(capacity − occupied, 0)`.
- `Queryable` aceita o pool ou um client dentro de transação (para uso com lock).
- Também exporta `getSeatCountsForEvents(q, ids[])` (uma query agregada) para listagens.

## 5. Contas, sessões e guardas

- Senha: `crypto.scrypt` com salt de 16 bytes, formato `scrypt$<salt>$<hash>`; comparação com `timingSafeEqual`.
- Cadastro (`/signup`): nome, e-mail, senha (mínimo 6 caracteres). E-mail normalizado para minúsculo e validado por regex simples. E-mail já existente → mensagem `E-mail já cadastrado`. Sempre cria `role = 'participant'`. Ao cadastrar, já entra (sessão) e vai para `/`.
- Login (`/login?next=...`): credencial inválida → `E-mail ou senha inválidos` (mesma mensagem para os dois casos). Sucesso: organizador vai para `/org/events`, participante para `next` ou `/`. `next` só aceita caminho relativo começando com `/`.
- Logout: `POST /logout` apaga a sessão e o cookie.
- Cookie `catraca_session`: `HttpOnly`, `SameSite=Lax`, `Path=/`; validade 12 h (`SESSION_TTL_HOURS`).
- `request.user` = `{ id, name, email, role } | null`, carregado por hook `onRequest`.
- `requireOrganizer`: sem usuário → `302 /login?next=<url>`; usuário não organizador → `403` com página "Acesso restrito à área de organizador" (sem dado de evento).
- `requireParticipant`: sem usuário → `302 /login?next=<url>`; organizador → `403` "Apenas participantes compram ingressos".
- Rotas `/org/*` **sempre** usam `requireOrganizer`. F01 registra um `GET /org/events` mínimo protegido (lista vazia "Nenhum evento") para que a guarda seja testável; F02 o substitui.

## 6. Casca web

- `html` tagged template: interpolação escapa `& < > " '`; `raw(str)` marca HTML confiável; arrays são concatenados.
- `layout()` renderiza `<!doctype html>`, `<title>`, navegação: visitante → Vitrine, Entrar, Criar conta; participante → Vitrine, Meus ingressos, Sair; organizador → Meus eventos, Sair. Mensagem flash (se houver) em `<p class="flash" role="status">`.
- Formulários usam `application/x-www-form-urlencoded`; não há JavaScript obrigatório.
- Datas: entrada `datetime-local` interpretada como `America/Sao_Paulo` (offset fixo −03:00); exibição `dd/mm/aaaa HH:mm`; API em ISO 8601 com `-03:00` (`2026-12-05T21:00:00-03:00`).
- Dinheiro: entrada em reais aceita `150`, `150,00`, `150.00`, `1.500,00`; armazenado em centavos inteiros; exibição `R$ 1.500,00`.
- Rótulos de status (`domain/status.ts`): pending→pendente, confirmed→confirmado, declined→recusado, cancelled→cancelado, refunded→estornado.
- IDs: prefixo + 10 caracteres base32 minúsculos aleatórios (`evt_`, `tkt_`, `usr_`). Código de ingresso: 8 caracteres de `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (sem 0/O/1/I/L), gerado com `crypto.randomInt`.

## 7. Harness

- `compose.yaml`: serviço `db` (`postgres:16-alpine`, `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` = `catraca`, healthcheck `pg_isready`, volume nomeado `catraca-db`, **sem** porta no host — avaliadores usam `docker compose exec -T db psql -U catraca -d catraca`); serviço `app` (build `target: runtime`, `ports: ["${WEB_PORT:-3000}:3000"]`, env com defaults, `depends_on: db: condition: service_healthy`, healthcheck via `node -e "fetch('http://127.0.0.1:3000/healthz')..."`). O comando do app é `node dist/db/migrate.js && node dist/seed.js && node dist/server.js` (ou equivalente em um único entrypoint).
- `scripts/up.sh`: `docker compose up -d --build --wait` e imprime URL e credenciais. Idempotente.
- `scripts/down.sh`: `docker compose down --remove-orphans`.
- `scripts/gates.sh`: projeto Compose próprio `catraca-gates-<hash do diretório>` com `compose.yaml` + `compose.gates.yaml`; `docker compose run --rm --build gates` (roda `npm run check`) e sempre `down -v --remove-orphans` ao final (trap); sai com o código dos testes. Não abre porta no host, então roda em paralelo com o produto no ar.
- `npm run check` = `tsc --noEmit && vitest run`.
- Testes usam o banco `DATABASE_URL` do serviço gates; `test/setup.ts` migra; `resetDb()` faz `TRUNCATE users, sessions, events, tickets CASCADE`.
- Seed: upsert por e-mail (`ON CONFLICT (email) DO UPDATE SET name, password_hash, role`). Contas: `Organizadora A <org.a@catraca.dev>`, `Organizador B <org.b@catraca.dev>`, `Participante Seed <participante@catraca.dev>`, senha `catraca123`. A seed não cria eventos.
- Scripts com `set -euo pipefail` e `cd "$(dirname "$0")/.."` para funcionar de qualquer pasta.

## 8. Fora do escopo de F01

Eventos, vitrine, compra, gateway, API de parceiros, check-in, cancelamento e painel (F02–F07).
