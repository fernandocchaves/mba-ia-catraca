# syntax=docker/dockerfile:1
# Multi-stage: deps → dev (tsc/vitest, usado por scripts/gates.sh) → build → runtime (app).

FROM node:22-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS dev
COPY . .
ENV CI=true
CMD ["npm", "run", "check"]

FROM dev AS build
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 3000
# Migrações e seed (idempotentes) a cada boot; depois o servidor (exec para receber SIGTERM).
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/seed.js && exec node dist/server.js"]
