// Roda antes de cada arquivo de teste: garante o schema migrado no banco de teste
// (DATABASE_URL do serviço `gates`) e fecha o pool compartilhado ao final do arquivo.
import { afterAll, beforeAll } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { closeTestDb, testDb } from './helpers.js';

beforeAll(async () => {
  await migrate(testDb());
});

afterAll(async () => {
  await closeTestDb();
});
