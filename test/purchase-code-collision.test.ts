// Força colisão de código para provar o retry dentro de SAVEPOINT (C-F03-13).
import { beforeEach, describe, expect, it } from 'vitest';
import { withTransaction } from '../src/db/pool.js';
import { insertTicket, type NewTicketValues } from '../src/features/purchase/service.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const values = (eventId: string): NewTicketValues => ({
  eventId, userId: null, buyerEmail: 'a@example.com', channel: 'partner', priceCents: 10_000,
  cardLast4: '0001', gatewayOutcome: 'approved', gatewayRespondAt: new Date(),
});
const seq = (...codes: string[]) => () => codes.shift()!;
const count = async () => (await f.testDb().query('SELECT count(*)::int AS n FROM tickets')).rows[0].n as number;

describe('código único (C-F03-13)', () => {
  it('colisão de código → gera outro na mesma transação', async () => {
    const ev = await f.createEvent();
    await f.createTicket({ eventId: ev.id, code: 'AAAAAAAA' });
    const t = await withTransaction(f.testDb(), (c) => insertTicket(c, values(ev.id), seq('AAAAAAAA', 'AAAAAAAA', 'BBBBBBBB')));
    expect(t.code).toBe('BBBBBBBB');
    expect(await count()).toBe(2);
  });

  it('5 colisões seguidas → erro e nada criado', async () => {
    const ev = await f.createEvent();
    await f.createTicket({ eventId: ev.id, code: 'CCCCCCCC' });
    const gen = seq(...Array<string>(5).fill('CCCCCCCC'), 'DDDDDDDD');
    await expect(withTransaction(f.testDb(), (c) => insertTicket(c, values(ev.id), gen))).rejects.toThrow(/tickets_code_key/);
    expect(await count()).toBe(1);
  });
});
