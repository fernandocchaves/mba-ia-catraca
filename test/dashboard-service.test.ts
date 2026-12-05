// F07 — getDashboard (C-F07-10; F07-AC01, F07-AC02, X-F01-F07-1, X-F06-F07-1).
import { beforeEach, describe, expect, it } from 'vitest';
import { getSeatCounts } from '../src/domain/seats.js';
import { cancelEvent } from '../src/features/cancellation/index.js';
import { getDashboard } from '../src/features/dashboard/index.js';
import { updateEvent } from '../src/features/events/index.js';
import { processDueResponses, purchaseTicket } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);
const db = () => f.testDb();

describe('getDashboard — definições do R12 (F07-AC01)', () => {
  it('todos os status, canais misturados e check-in → números exatos', async () => {
    const ev = await f.createEvent({ capacity: 10, priceCents: 10_000 });
    const buyer = await f.createUser();
    // confirmados: 2 vitrine (1 com check-in) + 1 API (com check-in)
    await f.createTicket({ eventId: ev.id, status: 'confirmed', userId: buyer.id, checkedIn: true });
    await f.createTicket({ eventId: ev.id, status: 'confirmed', userId: buyer.id });
    await f.createTicket({ eventId: ev.id, status: 'confirmed', channel: 'partner', checkedIn: true });
    // pendentes: 1 vitrine + 1 API
    await f.createTicket({ eventId: ev.id, status: 'pending', userId: buyer.id });
    await f.createTicket({ eventId: ev.id, status: 'pending', channel: 'partner' });
    // não somam em confirmados/pendentes/receita
    await f.createTicket({ eventId: ev.id, status: 'declined', channel: 'partner' });
    await f.createTicket({ eventId: ev.id, status: 'cancelled', userId: buyer.id });
    await f.createTicket({ eventId: ev.id, status: 'refunded', channel: 'partner' });
    await f.createTicket({ eventId: ev.id, status: 'refunded', userId: buyer.id, checkedIn: true });
    // outro evento não entra
    const other = await f.createEvent({ organizerId: ev.organizerId });
    await f.createTicket({ eventId: other.id, status: 'confirmed', checkedIn: true });

    expect(await getDashboard(db(), ev.id)).toEqual({
      confirmed: 3,
      pending: 2,
      checkIns: 2,
      availableSeats: 5, // 10 − (3 confirmados + 2 pendentes)
      revenueCents: 30_000,
      refunded: 2,
    });
  });

  it('evento sem ingressos → zeros e vagas = lotação', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    expect(await getDashboard(db(), ev.id)).toEqual({
      confirmed: 0, pending: 0, checkIns: 0, availableSeats: 2, revenueCents: 0, refunded: 0,
    });
  });

  it('vagas disponíveis = getSeatCounts (X-F01-F07-1), inclusive lotado e cancelado', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    await f.createTicket({ eventId: ev.id, status: 'pending' });
    expect((await getDashboard(db(), ev.id)).availableSeats).toBe((await getSeatCounts(db(), ev.id))!.available);
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect((await getDashboard(db(), ev.id)).availableSeats).toBe(0);
    const ev2 = await f.createEvent({ capacity: 4, status: 'cancelled' });
    expect((await getDashboard(db(), ev2.id)).availableSeats).toBe(0);
  });

  it('check-in em ingresso não confirmado não conta em Check-ins', async () => {
    const ev = await f.createEvent();
    await f.createTicket({ eventId: ev.id, status: 'refunded', checkedIn: true });
    const d = await getDashboard(db(), ev.id);
    expect(d.checkIns).toBe(0);
    expect(d.refunded).toBe(1);
  });
});

describe('getDashboard — receita com preço congelado (F07-AC02)', () => {
  it('100 + 100 (vitrine e API) e 150 depois da mudança de preço → R$ 350,00; recusado não soma', async () => {
    const org = await f.createUser({ role: 'organizer' });
    const ev = await f.createEvent({ organizerId: org.id, capacity: 3, priceCents: 10_000 });
    const participant = await f.createUser();
    const buy = (cardNumber: string, storefront = false) =>
      purchaseTicket(db(), {
        eventId: ev.id,
        buyer: storefront ? { userId: participant.id, email: participant.email } : { userId: null, email: 'api@example.com' },
        cardNumber,
        channel: storefront ? 'storefront' : 'partner',
      });
    expect((await buy('4000000000000001', true)).ok).toBe(true);
    expect((await buy('4000000000000001')).ok).toBe(true);
    expect((await buy('4000000000000002')).ok).toBe(true); // vai recusar
    await processDueResponses(db(), new Date(Date.now() + 60_000));

    const updated = await updateEvent(db(), org.id, ev.id, {
      name: ev.name, startsAt: '2099-01-10T21:00', venue: ev.venue, capacity: '3', price: '150,00',
    }, new Date());
    expect(updated.ok).toBe(true);
    expect((await buy('4000000000000001')).ok).toBe(true);
    expect(await getDashboard(db(), ev.id)).toMatchObject({ confirmed: 2, pending: 1, revenueCents: 20_000, availableSeats: 0 });
    await processDueResponses(db(), new Date(Date.now() + 60_000));

    expect(await getDashboard(db(), ev.id)).toEqual({
      confirmed: 3, pending: 0, checkIns: 0, availableSeats: 0, revenueCents: 35_000, refunded: 0,
    });
  });

  it('recusados, cancelados e estornados não somam na receita', async () => {
    const ev = await f.createEvent({ priceCents: 10_000 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed', priceCents: 15_000 });
    await f.createTicket({ eventId: ev.id, status: 'declined', priceCents: 10_000 });
    await f.createTicket({ eventId: ev.id, status: 'cancelled', priceCents: 10_000 });
    await f.createTicket({ eventId: ev.id, status: 'refunded', priceCents: 10_000 });
    await f.createTicket({ eventId: ev.id, status: 'pending', priceCents: 10_000 });
    expect((await getDashboard(db(), ev.id)).revenueCents).toBe(15_000);
  });
});

describe('getDashboard depois do cancelamento (X-F06-F07-1)', () => {
  it('confirmados 0, pendentes 0, vagas 0, receita 0, estornados = confirmados anteriores', async () => {
    const ev = await f.createEvent({ capacity: 5, priceCents: 5_000 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    await f.createTicket({ eventId: ev.id, status: 'confirmed', channel: 'storefront', userId: (await f.createUser()).id });
    await f.createTicket({ eventId: ev.id, status: 'pending' });
    await f.createTicket({ eventId: ev.id, status: 'declined' });
    const before = await getDashboard(db(), ev.id);
    expect(before).toMatchObject({ confirmed: 2, pending: 1, checkIns: 1, availableSeats: 2, revenueCents: 10_000 });

    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: true, refunded: 2, cancelled: 1 });
    expect(await getDashboard(db(), ev.id)).toEqual({
      confirmed: 0, pending: 0, checkIns: 0, availableSeats: 0, revenueCents: 0, refunded: before.confirmed,
    });
    // Resposta do gateway que chega depois não muda nada.
    await processDueResponses(db(), new Date(Date.now() + 2 * 3600_000));
    expect((await getDashboard(db(), ev.id)).refunded).toBe(2);
    expect((await getDashboard(db(), ev.id)).confirmed).toBe(0);
  });
});
