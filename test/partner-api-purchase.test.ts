// F04 — POST /api/partner/events/:eventId/purchases (F04-AC03/AC04, X-F01-F04-1, X-F03-F04-1;
// C-F04-04..09, C-F04-15).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { getSeatCounts } from '../src/domain/seats.js';
import { parsePurchaseBody } from '../src/features/partner-api/validation.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const KEY = { 'x-api-key': config.partnerApiKey };
const VALID = { buyerEmail: 'T1@Example.com', cardNumber: '4000000000000004' };

function buy(eventId: string, payload?: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url: `/api/partner/events/${eventId}/purchases`,
    headers: { ...KEY, ...headers },
    ...(payload === undefined ? {} : { payload: payload as string }),
  });
}
const ticketCount = async (eventId?: string) =>
  (
    await f.testDb().query(
      eventId ? 'SELECT count(*)::int AS n FROM tickets WHERE event_id = $1' : 'SELECT count(*)::int AS n FROM tickets',
      eventId ? [eventId] : [],
    )
  ).rows[0].n as number;
const availableInList = async (eventId: string) => {
  const res = await app.inject({ url: '/api/partner/events', headers: KEY });
  return (res.json() as Array<{ id: string; availableSeats: number }>).find((e) => e.id === eventId)?.availableSeats;
};

describe('parsePurchaseBody', () => {
  it('aceita corpo válido e normaliza o e-mail', () => {
    expect(parsePurchaseBody({ buyerEmail: 'Ana@Example.COM', cardNumber: '4000000000000001', x: 1 })).toEqual({
      buyerEmail: 'ana@example.com',
      cardNumber: '4000000000000001',
    });
  });
  it.each([
    undefined,
    null,
    'texto',
    [],
    {},
    { buyerEmail: 'a@b.com' },
    { cardNumber: '4000000000000001' },
    { buyerEmail: 'x', cardNumber: '4000000000000001' },
    { buyerEmail: 'a@b', cardNumber: '4000000000000001' },
    { buyerEmail: ' a@b.com', cardNumber: '4000000000000001' },
    { buyerEmail: 42, cardNumber: '4000000000000001' },
    { buyerEmail: 'a@b.com', cardNumber: '123' },
    { buyerEmail: 'a@b.com', cardNumber: '40000000000000011' },
    { buyerEmail: 'a@b.com', cardNumber: '4000 0000 0000 0001' },
    { buyerEmail: 'a@b.com', cardNumber: 4000000000000001 },
  ])('rejeita %j', (body) => {
    expect(parsePurchaseBody(body)).toBeNull();
  });
});

describe('compra válida (C-F04-04, X-F01-F04-1)', () => {
  it('202 {ticketId, code, status:pending} sem esperar o gateway; ocupa vaga; canal partner sem conta', async () => {
    const ev = await f.createEvent({ capacity: 2, priceCents: 10000 });
    const started = Date.now();
    const res = await buy(ev.id, VALID);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(res.statusCode).toBe(202);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    const body = res.json() as { ticketId: string; code: string; status: string };
    expect(Object.keys(body).sort()).toEqual(['code', 'status', 'ticketId']);
    expect(body.status).toBe('pending');
    expect(body.ticketId).toMatch(/^tkt_/);
    expect(body.code).toMatch(/^[A-Z0-9]{8}$/);

    const { rows } = await f.testDb().query(
      'SELECT event_id, user_id, buyer_email, channel, status, price_cents, card_last4 FROM tickets WHERE id = $1',
      [body.ticketId],
    );
    expect(rows[0]).toEqual({
      event_id: ev.id,
      user_id: null,
      buyer_email: 't1@example.com',
      channel: 'partner',
      status: 'pending',
      price_cents: 10000,
      card_last4: '0004',
    });
    // C-F04-15: availableSeats = lotação − (pending + confirmed), igual a seats.
    expect(await availableInList(ev.id)).toBe(1);
    expect((await getSeatCounts(f.testDb(), ev.id))!.available).toBe(1);
  });
});

describe('ordem de erros (C-F04-05..08)', () => {
  it('C-F04-05: corpo inválido → 422 invalid_request e nenhum ingresso', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const cases: Array<[unknown, Record<string, string>?]> = [
      [{}],
      [{ buyerEmail: 'x', cardNumber: '4000000000000001' }],
      [{ buyerEmail: 'a@b.com', cardNumber: '123' }],
      [{ buyerEmail: 'a@b.com' }],
      [{ cardNumber: '4000000000000001' }],
      [{ buyerEmail: 'a@b.com', cardNumber: 4000000000000001 }],
      ['not json', { 'content-type': 'application/json' }],
      ['{"buyerEmail":', { 'content-type': 'application/json' }],
      ['', { 'content-type': 'application/json' }],
      ['null', { 'content-type': 'application/json' }],
      ['[]', { 'content-type': 'application/json' }],
      ['"texto"', { 'content-type': 'application/json' }],
      ['not json', { 'content-type': 'text/plain' }],
      ['not json', { 'content-type': 'application/x-www-form-urlencoded' }],
      [undefined],
    ];
    for (const [payload, headers] of cases) {
      const res = await buy(ev.id, payload, headers);
      expect(res.statusCode, JSON.stringify(payload)).toBe(422);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
    expect(await ticketCount()).toBe(0);
  });

  it('C-F04-06: corpo inválido em evento inexistente → 422 (corpo antes do evento)', async () => {
    for (const payload of [{}, { buyerEmail: 'x', cardNumber: '1' }]) {
      const res = await buy('evt_inexistente', payload);
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    }
    const malformed = await buy('evt_inexistente', 'not json', { 'content-type': 'application/json' });
    expect(malformed.statusCode).toBe(422);
    expect(malformed.json()).toEqual({ error: 'invalid_request' });
  });

  it('corpo inválido em evento esgotado → 422 (corpo antes da vaga)', async () => {
    const ev = await f.createEvent({ capacity: 1 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const res = await buy(ev.id, { buyerEmail: 'a@b.com', cardNumber: '1' });
    expect(res.statusCode).toBe(422);
  });

  it('C-F04-07: corpo válido em inexistente, rascunho ou cancelado → 404 event_not_available', async () => {
    const draft = await f.createEvent({ status: 'draft' });
    const cancelled = await f.createEvent({ status: 'published' });
    await f.setEventStatus(cancelled.id, 'cancelled');
    for (const id of ['evt_inexistente', draft.id, cancelled.id]) {
      const res = await buy(id, VALID);
      expect(res.statusCode, id).toBe(404);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.json()).toEqual({ error: 'event_not_available' });
    }
    expect(await ticketCount()).toBe(0);
  });

  it('evento rascunho e lotado → 404 (evento antes da vaga)', async () => {
    const ev = await f.createEvent({ status: 'draft', capacity: 1 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect((await buy(ev.id, VALID)).statusCode).toBe(404);
  });

  it('C-F04-08: última vaga → 202; seguinte → 409 sold_out sem criar ingresso', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    expect((await buy(ev.id, VALID)).statusCode).toBe(202);
    expect((await buy(ev.id, { buyerEmail: 'b@example.com', cardNumber: '4000000000000001' })).statusCode).toBe(202);
    const res = await buy(ev.id, { buyerEmail: 'c@example.com', cardNumber: '4000000000000001' });
    expect(res.statusCode).toBe(409);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual({ error: 'sold_out' });
    expect(await ticketCount(ev.id)).toBe(2);
    expect(await availableInList(ev.id)).toBe(0);
  });
});

describe('X-F03-F04-1 (C-F04-09)', () => {
  it('vagas ocupadas pela API esgotam a vitrine', async () => {
    const ev = await f.createEvent({ capacity: 1 });
    const before = await app.inject({ url: `/events/${ev.id}` });
    expect(before.body).not.toContain('Ingressos esgotados');
    expect((await buy(ev.id, VALID)).statusCode).toBe(202);

    const u = await f.createUser();
    const cookie = await f.login(app, u.email);
    const page = await app.inject({ url: `/events/${ev.id}`, headers: { cookie } });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Ingressos esgotados');
  });
});
