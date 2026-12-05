// Seed idempotente: upsert das contas por e-mail. Roda a cada boot do container.
// Não cria eventos. Senha de todas as contas: catraca123.
import { pathToFileURL } from 'node:url';
import { hashPassword } from './auth/passwords.js';
import { config } from './config.js';
import { createPool, type Queryable } from './db/pool.js';
import { newId } from './domain/ids.js';

export const SEED_PASSWORD = 'catraca123';

export const SEED_USERS = [
  { name: 'Organizadora A', email: 'org.a@catraca.dev', role: 'organizer' },
  { name: 'Organizador B', email: 'org.b@catraca.dev', role: 'organizer' },
  { name: 'Participante Seed', email: 'participante@catraca.dev', role: 'participant' },
] as const;

export async function seed(q: Queryable): Promise<void> {
  for (const u of SEED_USERS) {
    await q.query(
      `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role`,
      [newId('usr'), u.name, u.email, await hashPassword(SEED_PASSWORD), u.role],
    );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const db = createPool(config.databaseUrl, 2);
  seed(db)
    .then(() => console.log(`seed: ${SEED_USERS.length} contas prontas (${SEED_USERS.map((u) => u.email).join(', ')})`))
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    })
    .finally(() => db.end());
}
