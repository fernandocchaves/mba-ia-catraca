// Contratos de extensão para as features (F02–F07).
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import type { Db } from '../db/pool.js';

export type FeatureOptions = { db: Db };

/**
 * Plugin de feature: registra rotas (e hooks encapsulados) na instância recebida.
 * O pool também fica em `app.db`; usuário logado em `request.user`.
 */
export type FeaturePlugin = (app: FastifyInstance, opts: FeatureOptions) => Promise<void>;

/**
 * Processo de fundo (ex.: worker do gateway em F03). Iniciado só por `server.ts`,
 * nunca por `buildApp` (testes chamam a lógica do worker explicitamente).
 * `start` devolve a função que o para no desligamento.
 */
export type Worker = {
  name: string;
  start: (ctx: { db: Db; log: FastifyBaseLogger }) => () => void | Promise<void>;
};
