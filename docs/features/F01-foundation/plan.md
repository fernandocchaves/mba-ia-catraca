# Plano F01 — Fundação

1. **Projeto Node/TS.** `package.json` (Fastify 5, `@fastify/formbody`, `@fastify/cookie`, `pg`; dev: `typescript`, `tsx`, `vitest`, `@types/node`, `@types/pg`), `tsconfig.json` (strict, `module`/`moduleResolution` NodeNext, `outDir dist`), `vitest.config.ts`. Gere o `package-lock.json`. Commit.
2. **Docker e Compose.** `Dockerfile` multi-stage (`deps`, `dev`, `build`, `runtime` com `node:22-slim`), `compose.yaml`, `compose.gates.yaml`, `.dockerignore`. Commit.
3. **Banco.** `db/pool.ts` com `withTransaction`, `db/migrate.ts` (advisory lock, `schema_migrations`), `001_init.sql`. Commit.
4. **Domínio comum.** `ids.ts`, `money.ts`, `dates.ts`, `status.ts`, `seats.ts` + testes unitários/integração (`seats` com tickets em vários status e evento cancelado). Commit.
5. **Casca web.** `html.ts`, `layout.ts`, `flash.ts`, `app.ts`, `server.ts`, `features/index.ts`, `features/home.ts` (`GET /` placeholder e `GET /healthz`). Commit.
6. **Contas.** `passwords.ts`, `sessions.ts`, `guards.ts`, `auth/routes.ts`, `GET /org/events` mínimo protegido. Testes HTTP com `inject` para cadastro, login, logout, erros de validação e guardas (visitante → 302, participante → 403). Commit.
7. **Seed.** `seed.ts` idempotente + teste que roda a seed duas vezes. Commit.
8. **Harness.** `scripts/up.sh`, `down.sh`, `gates.sh` (executáveis). Rodar: gates; up; `curl /healthz`; login da seed; down; `docker ps`; up de novo; down. Commit.
9. **Docs.** Conferir `AGENTS.md` (comandos batem com os scripts) e criar `README.md` mínimo com como rodar e credenciais. Commit, push, PR pronto.
