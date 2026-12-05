import { beforeEach, describe, expect, it } from 'vitest';
import { verifyPassword } from '../src/auth/passwords.js';
import { seed, SEED_PASSWORD, SEED_USERS } from '../src/seed.js';
import { resetDb, testDb } from './helpers.js';

beforeEach(resetDb);

describe('seed', () => {
  it('roda duas vezes sem falhar nem duplicar: 3 contas com a senha do README', async () => {
    await seed(testDb());
    const first = await testDb().query('SELECT id, email FROM users ORDER BY email');
    await seed(testDb());
    const { rows } = await testDb().query<{ id: string; name: string; email: string; role: string; password_hash: string }>(
      'SELECT id, name, email, role, password_hash FROM users ORDER BY email',
    );

    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.id)).toEqual(first.rows.map((r) => r.id)); // mesmas contas, não recriadas
    expect(rows.map((r) => [r.email, r.role, r.name])).toEqual([
      ['org.a@catraca.dev', 'organizer', 'Organizadora A'],
      ['org.b@catraca.dev', 'organizer', 'Organizador B'],
      ['participante@catraca.dev', 'participant', 'Participante Seed'],
    ]);
    for (const r of rows) expect(await verifyPassword(SEED_PASSWORD, r.password_hash)).toBe(true);
    expect(SEED_USERS).toHaveLength(3);
  });

  it('não cria eventos', async () => {
    await seed(testDb());
    const { rows } = await testDb().query('SELECT count(*)::int AS n FROM events');
    expect(rows[0].n).toBe(0);
  });
});
