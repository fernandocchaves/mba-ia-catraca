// R05: ocupadas = pending + confirmed; disponíveis = lotação − ocupadas; evento cancelado → 0.
import { beforeEach, describe, expect, it } from 'vitest';
import { withTransaction } from '../src/db/pool.js';
import { computeSeatCounts, getSeatCounts, getSeatCountsForEvents } from '../src/domain/seats.js';
import { createEvent, createTicket, resetDb, setEventStatus, testDb } from './helpers.js';

beforeEach(resetDb);

describe('getSeatCounts (R05)', () => {
  it('pending e confirmed ocupam vaga; declined, cancelled e refunded não', async () => {
    const ev = await createEvent({ capacity: 10 });
    await createTicket({ eventId: ev.id, status: 'pending' });
    await createTicket({ eventId: ev.id, status: 'pending' });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    await createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    await createTicket({ eventId: ev.id, status: 'declined' });
    await createTicket({ eventId: ev.id, status: 'cancelled' });
    await createTicket({ eventId: ev.id, status: 'refunded' });

    expect(await getSeatCounts(testDb(), ev.id)).toEqual({ capacity: 10, occupied: 4, available: 6 });
  });

  it('evento sem ingressos tem todas as vagas disponíveis', async () => {
    const ev = await createEvent({ capacity: 3, status: 'draft' });
    expect(await getSeatCounts(testDb(), ev.id)).toEqual({ capacity: 3, occupied: 0, available: 3 });
  });

  it('lotação cheia → 0 disponíveis (nunca negativo)', async () => {
    const ev = await createEvent({ capacity: 2 });
    await createTicket({ eventId: ev.id, status: 'pending' });
    await createTicket({ eventId: ev.id, status: 'confirmed' });
    expect(await getSeatCounts(testDb(), ev.id)).toEqual({ capacity: 2, occupied: 2, available: 0 });
    expect(computeSeatCounts(2, 5, 'published').available).toBe(0);
  });

  it('evento cancelado tem 0 disponíveis', async () => {
    const ev = await createEvent({ capacity: 5 });
    await createTicket({ eventId: ev.id, status: 'refunded' });
    await setEventStatus(ev.id, 'cancelled');
    expect(await getSeatCounts(testDb(), ev.id)).toEqual({ capacity: 5, occupied: 0, available: 0 });

    const ev2 = await createEvent({ capacity: 5, status: 'cancelled' });
    expect((await getSeatCounts(testDb(), ev2.id))?.available).toBe(0);
  });

  it('ingressos de outros eventos não contam', async () => {
    const a = await createEvent({ capacity: 2 });
    const b = await createEvent({ capacity: 2 });
    await createTicket({ eventId: b.id, status: 'confirmed' });
    expect((await getSeatCounts(testDb(), a.id))?.available).toBe(2);
  });

  it('evento inexistente → null', async () => {
    expect(await getSeatCounts(testDb(), 'evt_naoexiste')).toBeNull();
  });

  it('funciona dentro de transação com lock da linha do evento', async () => {
    const ev = await createEvent({ capacity: 1 });
    const counts = await withTransaction(testDb(), async (client) => {
      await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [ev.id]);
      await client.query(
        `INSERT INTO tickets (id, event_id, buyer_email, channel, code, price_cents, card_last4, gateway_outcome, gateway_respond_at)
         VALUES ('tkt_tx', $1, 'a@example.com', 'partner', 'TXTXTXTX', 100, '0001', 'approved', now())`,
        [ev.id],
      );
      return getSeatCounts(client, ev.id);
    });
    expect(counts).toEqual({ capacity: 1, occupied: 1, available: 0 });
  });
});

describe('getSeatCountsForEvents', () => {
  it('agrega vários eventos numa chamada, com as mesmas regras', async () => {
    const a = await createEvent({ capacity: 3 });
    const b = await createEvent({ capacity: 2, status: 'cancelled' });
    const c = await createEvent({ capacity: 4 });
    await createTicket({ eventId: a.id, status: 'pending' });
    await createTicket({ eventId: a.id, status: 'declined' });
    await createTicket({ eventId: c.id, status: 'confirmed' });
    await createTicket({ eventId: c.id, status: 'confirmed' });

    const map = await getSeatCountsForEvents(testDb(), [a.id, b.id, c.id, 'evt_naoexiste']);
    expect(map.get(a.id)).toEqual({ capacity: 3, occupied: 1, available: 2 });
    expect(map.get(b.id)).toEqual({ capacity: 2, occupied: 0, available: 0 });
    expect(map.get(c.id)).toEqual({ capacity: 4, occupied: 2, available: 2 });
    expect(map.has('evt_naoexiste')).toBe(false);
    expect((await getSeatCountsForEvents(testDb(), [])).size).toBe(0);
  });
});
