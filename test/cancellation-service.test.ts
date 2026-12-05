import { beforeEach, describe, expect, it } from 'vitest';
import { getSeatCounts } from '../src/domain/seats.js';
import { cancelEvent } from '../src/features/cancellation/service.js';
import { getOnSaleEvent, listOnSaleEvents } from '../src/features/events/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const db = () => f.testDb();
const eventStatus = async (id: string) =>
  (await db().query<{ status: string; cancelled_at: Date | null }>('SELECT status, cancelled_at FROM events WHERE id = $1', [id])).rows[0]!;
const ticketStatus = async (id: string) =>
  (await db().query<{ status: string }>('SELECT status FROM tickets WHERE id = $1', [id])).rows[0]!.status;

describe('cancelEvent — transições (F06-AC01, F06-AC02, F06-AC04)', () => {
  it('publicado com 1 confirmado e 1 pendente → 1 refunded, 1 cancelled; evento cancelado; 0 vagas', async () => {
    const ev = await f.createEvent({ capacity: 5 });
    const conf = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const pend = await f.createTicket({ eventId: ev.id, status: 'pending' });
    const declined = await f.createTicket({ eventId: ev.id, status: 'declined' });

    const result = await cancelEvent(db(), ev.organizerId, ev.id);
    expect(result).toEqual({ ok: true, refunded: 1, cancelled: 1 });

    const row = await eventStatus(ev.id);
    expect(row.status).toBe('cancelled');
    expect(row.cancelled_at).toBeInstanceOf(Date);
    expect(await ticketStatus(conf.id)).toBe('refunded');
    expect(await ticketStatus(pend.id)).toBe('cancelled');
    expect(await ticketStatus(declined.id)).toBe('declined'); // declined não muda
    expect(await getSeatCounts(db(), ev.id)).toEqual({ capacity: 5, occupied: 0, available: 0 });
  });

  it('evento cancelado sem ingressos tem 0 vagas disponíveis (R05)', async () => {
    const ev = await f.createEvent({ capacity: 3 });
    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: true, refunded: 0, cancelled: 0 });
    expect((await getSeatCounts(db(), ev.id))!.available).toBe(0);
  });

  it('check-in feito não impede o estorno; ingresso com check-in vira refunded', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: true, refunded: 1, cancelled: 0 });
    expect(await ticketStatus(t.id)).toBe('refunded');
  });

  it('não toca ingressos de outros eventos', async () => {
    const ev = await f.createEvent();
    const other = await f.createEvent({ organizerId: ev.organizerId });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const o1 = await f.createTicket({ eventId: other.id, status: 'confirmed' });
    const o2 = await f.createTicket({ eventId: other.id, status: 'pending' });
    await cancelEvent(db(), ev.organizerId, ev.id);
    expect(await ticketStatus(o1.id)).toBe('confirmed');
    expect(await ticketStatus(o2.id)).toBe('pending');
    expect((await eventStatus(other.id)).status).toBe('published');
  });

  it('evento cancelado sai de listOnSaleEvents/getOnSaleEvent (X-F02-F06-1)', async () => {
    const ev = await f.createEvent();
    expect(await getOnSaleEvent(db(), ev.id)).not.toBeNull();
    await cancelEvent(db(), ev.organizerId, ev.id);
    expect(await getOnSaleEvent(db(), ev.id)).toBeNull();
    expect((await listOnSaleEvents(db())).map((e) => e.id)).not.toContain(ev.id);
  });
});

describe('cancelEvent — só publicado, irreversível, dono (F06-AC01, F06-AC05)', () => {
  it('rascunho → not_published; nada muda', async () => {
    const ev = await f.createEvent({ status: 'draft' });
    const t = await f.createTicket({ eventId: ev.id, status: 'pending' });
    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: false, error: 'not_published', status: 'draft' });
    expect((await eventStatus(ev.id)).status).toBe('draft');
    expect(await ticketStatus(t.id)).toBe('pending');
  });

  it('cancelar duas vezes: a segunda devolve not_published (cancelled) e não muda nada', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect((await cancelEvent(db(), ev.organizerId, ev.id)).ok).toBe(true);
    const before = await eventStatus(ev.id);
    const tBefore = (await db().query('SELECT status, updated_at FROM tickets WHERE id = $1', [t.id])).rows[0];
    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: false, error: 'not_published', status: 'cancelled' });
    expect(await eventStatus(ev.id)).toEqual(before);
    expect((await db().query('SELECT status, updated_at FROM tickets WHERE id = $1', [t.id])).rows[0]).toEqual(tBefore);
  });

  it('organizador de outro evento → not_found; nada muda', async () => {
    const ev = await f.createEvent();
    const b = await f.createUser({ role: 'organizer' });
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect(await cancelEvent(db(), b.id, ev.id)).toEqual({ ok: false, error: 'not_found' });
    expect((await eventStatus(ev.id)).status).toBe('published');
    expect(await ticketStatus(t.id)).toBe('confirmed');
  });

  it('evento inexistente → not_found', async () => {
    const org = await f.createUser({ role: 'organizer' });
    expect(await cancelEvent(db(), org.id, 'evt_inexistente')).toEqual({ ok: false, error: 'not_found' });
  });

  it('cancelamentos simultâneos do mesmo evento: exatamente um vence', async () => {
    const ev = await f.createEvent();
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    await f.createTicket({ eventId: ev.id, status: 'pending' });
    const results = await Promise.all(Array.from({ length: 8 }, () => cancelEvent(db(), ev.organizerId, ev.id)));
    const wins = results.filter((r) => r.ok);
    expect(wins).toEqual([{ ok: true, refunded: 1, cancelled: 1 }]);
    expect(results.filter((r) => !r.ok)).toHaveLength(7);
  });
});
