import { beforeEach, describe, expect, it } from 'vitest';
import { checkIn } from '../src/features/checkin/service.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

describe('checkIn — atomicidade (C-F05-12, F05-AC02)', () => {
  it('2 check-ins simultâneos do mesmo código → 1 Entrada liberada e 1 Ingresso já utilizado (20 rodadas)', async () => {
    const ev = await f.createEvent();
    for (let round = 0; round < 20; round++) {
      const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
      const results = await Promise.all([checkIn(f.testDb(), ev.id, t.code), checkIn(f.testDb(), ev.id, t.code.toLowerCase())]);
      expect(results.sort()).toEqual(['alreadyUsed', 'ok']);
      const { rows } = await f.testDb().query('SELECT status, checked_in_at FROM tickets WHERE id = $1', [t.id]);
      expect(rows[0].status).toBe('confirmed');
      expect(rows[0].checked_in_at).not.toBeNull();
    }
  });

  it('rajada de 15 check-ins simultâneos do mesmo código → exatamente 1 Entrada liberada', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const results = await Promise.all(Array.from({ length: 15 }, () => checkIn(f.testDb(), ev.id, t.code)));
    expect(results.filter((r) => r === 'ok')).toHaveLength(1);
    expect(results.filter((r) => r === 'alreadyUsed')).toHaveLength(14);
  });

  it('o lock do ingresso serializa: check-in espera transação que segura a linha e então vê o check-in feito', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const holder = await f.testDb().connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM tickets WHERE id = $1 FOR UPDATE', [t.id]);
      let settled = false;
      const pending = checkIn(f.testDb(), ev.id, t.code).then((r) => ((settled = true), r));
      await new Promise((r) => setTimeout(r, 200));
      expect(settled).toBe(false); // bloqueado pelo lock
      await holder.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [t.id]);
      await holder.query('COMMIT');
      expect(await pending).toBe('alreadyUsed');
    } finally {
      holder.release();
    }
  });
});
