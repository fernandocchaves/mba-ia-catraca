// F07 via HTTP: seção "Painel" na gestão (C-F07-01..09 em escala de teste), R13 e integração
// com vitrine (F03), API (F04), check-in (F05) e cancelamento (F06).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { processDueResponses } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
const KEY = { 'x-api-key': config.partnerApiKey };
const db = () => f.testDb();
const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });
const post = (url: string, cookie: string | undefined, body: Record<string, string> = {}) => {
  const fb = f.formBody(body);
  return app.inject({ method: 'POST', url, payload: fb.payload, headers: { ...fb.headers, ...(cookie ? { cookie } : {}) } });
};
const apiBuy = (eventId: string, cardNumber: string) =>
  app.inject({ method: 'POST', url: `/api/partner/events/${eventId}/purchases`, headers: KEY, payload: { buyerEmail: 'parceiro@example.com', cardNumber } });
async function session(role: 'organizer' | 'participant') {
  const user = await f.createUser({ role });
  return { user, cookie: await f.login(app, user.email) };
}
/** Lê o painel pelos atributos data-metric. */
function metrics(body: string): Record<string, string> {
  return Object.fromEntries([...body.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)].map((m) => [m[1]!, m[2]!]));
}
async function panel(cookie: string, eventId: string) {
  const res = await get(`/org/events/${eventId}`, cookie);
  expect(res.statusCode).toBe(200);
  return metrics(res.body);
}
const settleGateway = () => processDueResponses(db(), new Date(Date.now() + 60_000));

describe('seção Painel na página de gestão (C-F07-01, X-F02-F07-1)', () => {
  it('rótulos exatos, data-metric e valores iniciais 0,0,0,2,R$ 0,00,0', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, capacity: 2, priceCents: 10_000, name: 'Painel F07' });
    const res = await get(`/org/events/${ev.id}`, a.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<section id="section-dashboard"><h2>Painel</h2>');
    for (const [label, metric] of [
      ['Confirmados', 'confirmed'], ['Pendentes', 'pending'], ['Check-ins', 'checkIns'],
      ['Vagas disponíveis', 'availableSeats'], ['Receita', 'revenue'], ['Estornados', 'refunded'],
    ]) {
      expect(res.body).toContain(`<dt>${label}</dt><dd data-metric="${metric}">`);
    }
    expect(metrics(res.body)).toEqual({
      confirmed: '0', pending: '0', checkIns: '0', availableSeats: '2', revenue: 'R$ 0,00', refunded: '0',
    });
    // order 10: o painel vem antes do check-in (20) e do cancelamento (90).
    const idx = (id: string) => res.body.indexOf(`<section id="section-${id}">`);
    expect(idx('dashboard')).toBeGreaterThan(-1);
    expect(idx('dashboard')).toBeLessThan(idx('checkin'));
    expect(idx('checkin')).toBeLessThan(idx('cancellation'));
  });

  it('aparece também em rascunho e em evento cancelado', async () => {
    const a = await session('organizer');
    const draft = await f.createEvent({ organizerId: a.user.id, status: 'draft', capacity: 3 });
    expect(await panel(a.cookie, draft.id)).toMatchObject({ availableSeats: '3', revenue: 'R$ 0,00' });
    const cancelled = await f.createEvent({ organizerId: a.user.id, status: 'cancelled', capacity: 3 });
    expect(await panel(a.cookie, cancelled.id)).toMatchObject({ availableSeats: '0' });
  });
});

describe('painel integrado: vitrine, API, edição, check-in e cancelamento (C-F07-02..06, C-F07-08)', () => {
  it('fluxo do E1: pendente → confirmado, recusado libera vaga, preço congelado 350, check-in', async () => {
    const a = await session('organizer');
    const p = await session('participant');
    const created = await post('/org/events', a.cookie, { name: 'Painel F07', startsAt: FUT, venue: 'Bar', capacity: '2', price: '100,00' });
    expect(created.statusCode).toBe(302);
    const id = String(created.headers.location).split('/').pop()!;
    expect((await post(`/org/events/${id}/publish`, a.cookie)).statusCode).toBe(302);

    // C-F07-02: compra na vitrine (F03) entra como pendente.
    expect((await post(`/events/${id}/purchase`, p.cookie, { cardNumber: '4000000000000001' })).statusCode).toBe(302);
    expect(await panel(a.cookie, id)).toEqual({
      confirmed: '0', pending: '1', checkIns: '0', availableSeats: '1', revenue: 'R$ 0,00', refunded: '0',
    });
    // C-F07-03: gateway aprova.
    await settleGateway();
    expect(await panel(a.cookie, id)).toMatchObject({ confirmed: '1', pending: '0', revenue: 'R$ 100,00' });

    // C-F07-04: venda pela API (F04) com 0004 entra como pendente e, recusada, libera a vaga.
    const t2 = await apiBuy(id, '4000000000000004');
    expect(t2.statusCode).toBe(202);
    expect(await panel(a.cookie, id)).toMatchObject({ pending: '1', availableSeats: '0' });
    await settleGateway();
    expect(await panel(a.cookie, id)).toMatchObject({ confirmed: '1', pending: '0', availableSeats: '1', revenue: 'R$ 100,00' });

    // C-F07-05: T3 a 100; edição (F02) para R$ 150,00 e lotação 3; T4 a 150 → 350.
    expect((await apiBuy(id, '4000000000000001')).statusCode).toBe(202);
    expect((await post(`/org/events/${id}`, a.cookie, { name: 'Painel F07', startsAt: FUT, venue: 'Bar', capacity: '1', price: '100,00' })).statusCode).toBe(422);
    expect((await post(`/org/events/${id}`, a.cookie, { name: 'Painel F07', startsAt: FUT, venue: 'Bar', capacity: '3', price: '150,00' })).statusCode).toBe(302);
    expect((await apiBuy(id, '4000000000000001')).statusCode).toBe(202);
    await settleGateway();
    expect(await panel(a.cookie, id)).toEqual({
      confirmed: '3', pending: '0', checkIns: '0', availableSeats: '0', revenue: 'R$ 350,00', refunded: '0',
    });

    // C-F07-06: check-in (F05) do ingresso da vitrine soma em Check-ins e continua confirmado.
    const c1 = (await db().query("SELECT code FROM tickets WHERE event_id = $1 AND channel = 'storefront'", [id])).rows[0].code;
    expect((await post(`/org/events/${id}/checkin`, a.cookie, { code: c1 })).statusCode).toBe(302);
    expect(await panel(a.cookie, id)).toMatchObject({ confirmed: '3', checkIns: '1', revenue: 'R$ 350,00' });
  });

  it('C-F07-08: cancelamento (F06) → 0,0,0,0,R$ 0,00 e Estornados 1; gateway atrasado não muda', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, capacity: 5, priceCents: 5_000, name: 'Cancel F07' });
    // Gates rodam com GATEWAY_DELAY_SCALE=0: o pendente lento (0003, aprova em 30–40 s) é
    // criado pela fábrica com a resposta adiada; o 0001 passa pela API de verdade.
    await f.createTicket({ eventId: ev.id, status: 'pending', channel: 'partner', gatewayOutcome: 'approved',
      gatewayRespondAt: new Date(Date.now() + 35_000) });
    expect((await apiBuy(ev.id, '4000000000000001')).statusCode).toBe(202);
    await processDueResponses(db(), new Date(Date.now() + 5_000)); // só o 0001 responde
    expect(await panel(a.cookie, ev.id)).toMatchObject({ confirmed: '1', pending: '1', revenue: 'R$ 50,00' });
    expect((await post(`/org/events/${ev.id}/cancel`, a.cookie)).statusCode).toBe(302);
    const expected = { confirmed: '0', pending: '0', checkIns: '0', availableSeats: '0', revenue: 'R$ 0,00', refunded: '1' };
    expect(await panel(a.cookie, ev.id)).toEqual(expected);
    await processDueResponses(db(), new Date(Date.now() + 3600_000));
    expect(await panel(a.cookie, ev.id)).toEqual(expected);
  });

  it('C-F07-09: rajada de 30 compras simultâneas pela API (lotação 5) → 5×202, 25×409; painel 5 e 0', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, capacity: 5, priceCents: 1_000 });
    const res = await Promise.all(Array.from({ length: 30 }, () => apiBuy(ev.id, '4000000000000001')));
    const codes = res.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 202)).toHaveLength(5);
    expect(codes.filter((c) => c === 409)).toHaveLength(25);
    await settleGateway();
    expect(await panel(a.cookie, ev.id)).toMatchObject({ confirmed: '5', availableSeats: '0', revenue: 'R$ 50,00' });
  });
});

describe('acesso ao painel (C-F07-07, F07-AC03, R13)', () => {
  it('organizador B → 404 sem data-metric, nome nem números', async () => {
    const a = await session('organizer');
    const b = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Painel F07 secreto', priceCents: 12_345 });
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const res = await get(`/org/events/${ev.id}`, b.cookie);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Evento não encontrado');
    expect(res.body).not.toContain('data-metric');
    expect(res.body).not.toContain('Painel F07 secreto');
    expect(res.body).not.toContain('123,45');
    expect(res.body).not.toContain(t.code);
    expect(res.body).not.toContain('section-dashboard');
  });

  it('participante → 403 e visitante → login, sem painel', async () => {
    const ev = await f.createEvent({ name: 'Painel F07 oculto' });
    const p = await session('participant');
    const pRes = await get(`/org/events/${ev.id}`, p.cookie);
    expect(pRes.statusCode).toBe(403);
    expect(pRes.body).not.toContain('data-metric');
    expect(pRes.body).not.toContain('Painel F07 oculto');
    const vRes = await get(`/org/events/${ev.id}`);
    expect(vRes.statusCode).toBe(302);
    expect(String(vRes.headers.location)).toMatch(/^\/login\?next=/);
    expect(vRes.body).not.toContain('data-metric');
  });
});
