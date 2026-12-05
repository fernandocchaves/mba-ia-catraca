// F04 — GET /api/partner/events (F04-AC02, X-F01-F04-1, X-F02-F04-1; C-F04-02/03/15).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { parseLocalDateTime, toDateTimeLocalValue } from '../src/domain/dates.js';
import { getSeatCounts } from '../src/domain/seats.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const KEY = { 'x-api-key': config.partnerApiKey };
const list = async () => {
  const res = await app.inject({ url: '/api/partner/events', headers: KEY });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
  return res.json() as Array<Record<string, unknown>>;
};

describe('GET /api/partner/events', () => {
  it('lista vazia → []', async () => {
    expect(await list()).toEqual([]);
  });

  it('C-F04-02/03: rascunho ausente; publicado pela gestão (F02) aparece com o formato exato', async () => {
    const org = await f.createUser({ role: 'organizer' });
    const cookie = await f.login(app, org.email);
    const fut = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
    const created = await app.inject({
      method: 'POST',
      url: '/org/events',
      ...f.formBody({ name: 'Draft F04', startsAt: fut, venue: 'Porão', capacity: '2', price: '100,00' }),
      headers: { ...f.formBody({}).headers, cookie },
    });
    expect(created.statusCode).toBe(302);
    const id = String(created.headers.location).split('/').pop()!;

    expect((await list()).map((e) => e.id)).not.toContain(id);

    const pub = await app.inject({ method: 'POST', url: `/org/events/${id}/publish`, headers: { cookie } });
    expect(pub.statusCode).toBe(302);

    const items = await list();
    const item = items.find((e) => e.id === id)!;
    expect(Object.keys(item).sort()).toEqual(['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
    expect(item).toEqual({
      id,
      name: 'Draft F04',
      startsAt: `${fut}:00-03:00`,
      priceCents: 10000,
      availableSeats: 2,
    });
    expect(typeof item.id).toBe('string');
    expect(String(item.startsAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
    expect(new Date(String(item.startsAt)).getTime()).toBe(parseLocalDateTime(fut)!.getTime());
  });

  it('só publicados e não cancelados; availableSeats = seats (pendentes ocupam vaga)', async () => {
    const pub = await f.createEvent({ capacity: 5, priceCents: 4550 });
    const draft = await f.createEvent({ status: 'draft' });
    const cancelled = await f.createEvent({ status: 'published' });
    await f.setEventStatus(cancelled.id, 'cancelled');
    await f.createTicket({ eventId: pub.id, status: 'pending' });
    await f.createTicket({ eventId: pub.id, status: 'confirmed' });
    await f.createTicket({ eventId: pub.id, status: 'declined' });
    await f.createTicket({ eventId: pub.id, status: 'confirmed', checkedIn: true });

    const items = await list();
    expect(items.map((e) => e.id)).toEqual([pub.id]);
    expect(items.map((e) => e.id)).not.toContain(draft.id);
    expect(items.map((e) => e.id)).not.toContain(cancelled.id);
    const seats = await getSeatCounts(f.testDb(), pub.id);
    expect(items[0]!.availableSeats).toBe(seats!.available);
    expect(items[0]!.availableSeats).toBe(2);
    expect(items[0]!.priceCents).toBe(4550);
  });

  it('evento lotado aparece com availableSeats 0', async () => {
    const ev = await f.createEvent({ capacity: 1 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect((await list())[0]).toMatchObject({ id: ev.id, availableSeats: 0 });
  });
});
