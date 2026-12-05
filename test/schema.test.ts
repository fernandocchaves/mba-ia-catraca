// Restrições do banco (P-F01-2): status do brief, valores mínimos e unicidade.
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../src/db/migrate.js';
import { createEvent, createTicket, createUser, resetDb, testDb } from './helpers.js';

beforeEach(resetDb);

describe('schema', () => {
  it('migrar de novo não reaplica nada', async () => {
    expect(await migrate(testDb())).toEqual([]);
    const { rows } = await testDb().query('SELECT name FROM schema_migrations');
    expect(rows.map((r) => r.name)).toContain('001_init.sql');
  });

  it('status de ingresso fora do brief é rejeitado', async () => {
    const ev = await createEvent();
    await expect(createTicket({ eventId: ev.id, status: 'used' as never })).rejects.toThrow(/check constraint/);
  });

  it('status de evento, papel, lotação e preço têm CHECK', async () => {
    await expect(createEvent({ status: 'archived' as never })).rejects.toThrow(/check constraint/);
    await expect(createEvent({ capacity: 0 })).rejects.toThrow(/check constraint/);
    await expect(createEvent({ priceCents: 0 })).rejects.toThrow(/check constraint/);
    await expect(createUser({ role: 'admin' as never })).rejects.toThrow(/check constraint/);
  });

  it('código de ingresso e e-mail são únicos', async () => {
    const ev = await createEvent();
    await createTicket({ eventId: ev.id, code: 'ABCDEFGH' });
    await expect(createTicket({ eventId: ev.id, code: 'ABCDEFGH' })).rejects.toThrow(/duplicate key/);
    await createUser({ email: 'x@example.com' });
    await expect(createUser({ email: 'x@example.com' })).rejects.toThrow(/duplicate key/);
  });
});
