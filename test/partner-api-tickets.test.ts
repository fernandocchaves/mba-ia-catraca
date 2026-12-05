// F04 — GET /api/partner/tickets/:ticketId (F04-AC05, X-F03-F04-2; C-F04-10/11/12).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { processDueResponses } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const KEY = { 'x-api-key': config.partnerApiKey };
const getTicket = (id: string) => app.inject({ url: `/api/partner/tickets/${id}`, headers: KEY });
const buy = (eventId: string, cardNumber: string) =>
  app.inject({
    method: 'POST',
    url: `/api/partner/events/${eventId}/purchases`,
    headers: KEY,
    payload: { buyerEmail: 'parceiro@example.com', cardNumber },
  });
const availableInList = async (eventId: string) => {
  const res = await app.inject({ url: '/api/partner/events', headers: KEY });
  return (res.json() as Array<{ id: string; availableSeats: number }>).find((e) => e.id === eventId)?.availableSeats;
};
/** Antecipa a resposta agendada do gateway e a aplica (sem esperar o tempo real). */
async function settle(ticketId: string) {
  await f.testDb().query("UPDATE tickets SET gateway_respond_at = now() - interval '1 second' WHERE id = $1", [ticketId]);
  await processDueResponses(f.testDb());
}

describe('GET /api/partner/tickets/:ticketId', () => {
  it('C-F04-12: inexistente → 404 ticket_not_found', async () => {
    const res = await getTicket('tkt_naoexiste');
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.json()).toEqual({ error: 'ticket_not_found' });
  });

  it('formato exato, com checkedIn refletindo checked_in_at', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    const res = await getTicket(t.id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ticketId: t.id, code: t.code, eventId: ev.id, status: 'confirmed', checkedIn: true });
    const t2 = await f.createTicket({ eventId: ev.id, status: 'refunded' });
    expect((await getTicket(t2.id)).json()).toEqual({
      ticketId: t2.id,
      code: t2.code,
      eventId: ev.id,
      status: 'refunded',
      checkedIn: false,
    });
  });

  it('C-F04-10: compra da API com 0004 → pending, depois declined e a vaga volta', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const res = await buy(ev.id, '4000000000000004');
    expect(res.statusCode).toBe(202);
    const { ticketId, code } = res.json() as { ticketId: string; code: string };
    expect(await availableInList(ev.id)).toBe(1);

    expect((await getTicket(ticketId)).json()).toEqual({ ticketId, code, eventId: ev.id, status: 'pending', checkedIn: false });
    await settle(ticketId);
    expect((await getTicket(ticketId)).json()).toEqual({ ticketId, code, eventId: ev.id, status: 'declined', checkedIn: false });
    expect(await availableInList(ev.id)).toBe(2);
  });

  it('compra da API com 0001 → confirmed', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const { ticketId } = (await buy(ev.id, '4000000000000001')).json() as { ticketId: string };
    await settle(ticketId);
    expect((await getTicket(ticketId)).json()).toMatchObject({ status: 'confirmed', checkedIn: false });
    expect(await availableInList(ev.id)).toBe(1);
  });

  it('C-F04-11: ingresso comprado na vitrine é consultável e reflete o gateway', async () => {
    const ev = await f.createEvent({ capacity: 3 });
    const u = await f.createUser();
    const cookie = await f.login(app, u.email);
    const fb = f.formBody({ cardNumber: '4000000000000001' });
    const res = await app.inject({
      method: 'POST',
      url: `/events/${ev.id}/purchase`,
      payload: fb.payload,
      headers: { ...fb.headers, cookie },
    });
    expect(res.statusCode).toBeLessThan(400);
    const { rows } = await f.testDb().query<{ id: string; code: string }>(
      "SELECT id, code FROM tickets WHERE buyer_email = $1 AND channel = 'storefront'",
      [u.email],
    );
    expect(rows).toHaveLength(1);
    const { id, code } = rows[0]!;
    expect((await getTicket(id)).json()).toEqual({ ticketId: id, code, eventId: ev.id, status: 'pending', checkedIn: false });
    await settle(id);
    expect((await getTicket(id)).json()).toEqual({ ticketId: id, code, eventId: ev.id, status: 'confirmed', checkedIn: false });
  });
});
