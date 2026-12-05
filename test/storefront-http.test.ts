import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { getSeatCounts } from '../src/domain/seats.js';
import { processDueResponses } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });
const post = (url: string, cookie: string | undefined, body: Record<string, string> = {}) => {
  const fb = f.formBody(body);
  return app.inject({ method: 'POST', url, payload: fb.payload, headers: { ...fb.headers, ...(cookie ? { cookie } : {}) } });
};
async function follow(res: Res, cookie: string) {
  const flash = f.cookieHeader(res.headers['set-cookie']);
  return get(String(res.headers.location), [cookie, flash].filter(Boolean).join('; '));
}
/** Texto do <main> sem tags (para conferir números/rótulos sem pegar o layout). */
const main = (body: string) => (body.match(/<main>([\s\S]*)<\/main>/)?.[1] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const ticketRows = (body: string) => [...body.matchAll(/<tr data-ticket="[^"]+">([\s\S]*?)<\/tr>/g)].map((m) => main(`<main>${m[1]}</main>`).trim());
const ticketCount = async (eventId: string) =>
  (await f.testDb().query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [eventId])).rows[0].n as number;
const buy = (eventId: string, cookie: string | undefined, cardNumber = '4000000000000001') =>
  post(`/events/${eventId}/purchase`, cookie, { cardNumber });

async function participant(name?: string) {
  const user = await f.createUser({ name });
  return { user, cookie: await f.login(app, user.email) };
}
async function organizer() {
  const user = await f.createUser({ role: 'organizer' });
  return { user, cookie: await f.login(app, user.email) };
}

describe('vitrine (F03-AC01, X-F02-F03-1, X-F01-F03-2)', () => {
  it('C-F03-01/02: rascunho fora da vitrine e detalhe 404; publicado aparece com preço e vagas', async () => {
    const org = await organizer();
    const created = await post('/org/events', org.cookie, { name: 'Rascunho F03', startsAt: FUT, venue: 'Porão', capacity: '2', price: '100,00' });
    const id = String(created.headers.location).split('/').pop()!;
    const home1 = await get('/');
    expect(home1.statusCode).toBe(200);
    expect(home1.body).not.toContain('Rascunho F03');
    const detail = await get(`/events/${id}`);
    expect(detail.statusCode).toBe(404);
    expect(detail.body).not.toContain('Rascunho F03');

    expect((await post(`/org/events/${id}/publish`, org.cookie)).statusCode).toBe(302);
    const home2 = await get('/');
    expect(home2.body).toContain('Rascunho F03');
    expect(home2.body).toContain('R$ 100,00');
    expect(main(home2.body)).toContain('Vagas disponíveis: 2');
    expect(home2.body).toContain(`href="/events/${id}"`);
    const page = await get(`/events/${id}`);
    expect(page.statusCode).toBe(200);
    expect(main(page.body)).toContain('Vagas disponíveis: 2');
    expect(page.body).toContain('Entrar para comprar');
    expect(page.body).toContain(`/login?next=${encodeURIComponent(`/events/${id}`)}`);
  });

  it('vitrine conta pendentes nas vagas e mostra esgotado; cancelado não aparece', async () => {
    const ev = await f.createEvent({ name: 'Lotado', capacity: 1 });
    await f.createTicket({ eventId: ev.id, status: 'pending' });
    const gone = await f.createEvent({ name: 'Cancelado F03', status: 'cancelled' });
    const home = await get('/');
    expect(main(home.body)).toContain('Vagas disponíveis: 0');
    expect(home.body).toContain('Ingressos esgotados');
    expect(home.body).not.toContain('Cancelado F03');
    expect((await get(`/events/${gone.id}`)).statusCode).toBe(404);
  });

  it('sem eventos à venda mostra mensagem', async () => {
    expect((await get('/')).body).toContain('Nenhum evento à venda no momento.');
  });
});

describe('compra pela vitrine (F03-AC02..05)', () => {
  it('C-F03-03: visitante → 302 para login com next do evento; nada criado; GET da URL do POST volta ao evento', async () => {
    const ev = await f.createEvent();
    const res = await buy(ev.id, undefined);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/login?next=${encodeURIComponent(`/events/${ev.id}`)}`);
    expect(await ticketCount(ev.id)).toBe(0);
    const back = await get(`/events/${ev.id}/purchase`);
    expect(back.statusCode).toBe(302);
    expect(back.headers.location).toBe(`/events/${ev.id}`);
  });

  it('organizador não compra (403) e não vê formulário', async () => {
    const ev = await f.createEvent();
    const org = await organizer();
    expect((await buy(ev.id, org.cookie)).statusCode).toBe(403);
    expect((await get(`/events/${ev.id}`, org.cookie)).body).not.toContain('id="purchase-form"');
    expect(await ticketCount(ev.id)).toBe(0);
  });

  it('C-F03-04/05: participante compra → 302 com flash; Meus ingressos mostra evento, pendente e código; depois confirmado', async () => {
    const ev = await f.createEvent({ name: 'Jazz F03', capacity: 2 });
    const p = await participant();
    expect((await get(`/events/${ev.id}`, p.cookie)).body).toContain('id="purchase-form"');
    const res = await buy(ev.id, p.cookie);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/me/tickets');
    const page = await follow(res, p.cookie);
    const { rows } = await f.testDb().query('SELECT code, status, user_id, buyer_email, channel FROM tickets WHERE event_id = $1', [ev.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'pending', user_id: p.user.id, buyer_email: p.user.email, channel: 'storefront' });
    const code = rows[0].code as string;
    expect(code).toMatch(/^[A-Z2-9]{8}$/);
    expect(page.body).toContain(`Compra recebida: ingresso ${code} pendente`);
    expect(ticketRows(page.body)).toEqual([expect.stringMatching(new RegExp(`^Jazz F03 .* pendente ${code}$`))]);

    await processDueResponses(f.testDb(), new Date(Date.now() + 5_001));
    const later = await get('/me/tickets', p.cookie);
    expect(ticketRows(later.body)).toEqual([expect.stringMatching(new RegExp(`^Jazz F03 .* confirmado ${code}$`))]);
  });

  it('C-F03-06: cartão sem 16 dígitos → 422 com mensagem; nenhum ingresso criado', async () => {
    const ev = await f.createEvent();
    const p = await participant();
    for (const cardNumber of ['123', '4000 0000 0000 0001', '', '40000000000000011']) {
      const res = await buy(ev.id, p.cookie, cardNumber);
      expect(res.statusCode).toBe(422);
      expect(res.body).toContain('Número do cartão deve ter 16 dígitos');
      expect(res.body).toContain('id="purchase-form"');
    }
    expect(await ticketCount(ev.id)).toBe(0);
    expect((await get('/me/tickets', p.cookie)).body).toContain('Você ainda não tem ingressos');
  });

  it('C-F03-07/08: pendente ocupa a vaga (esgotado); 0002 recusa e a vaga volta com o formulário', async () => {
    const ev = await f.createEvent({ capacity: 1 });
    const p = await participant();
    expect((await buy(ev.id, p.cookie, '4000000000000002')).statusCode).toBe(302);
    const sold = await get(`/events/${ev.id}`, p.cookie);
    expect(main(sold.body)).toContain('Vagas disponíveis: 0');
    expect(sold.body).toContain('Ingressos esgotados');
    expect(sold.body).not.toContain('id="purchase-form"');

    await processDueResponses(f.testDb(), new Date(Date.now() + 5_001));
    expect(ticketRows((await get('/me/tickets', p.cookie)).body)[0]).toContain('recusado');
    const again = await get(`/events/${ev.id}`, p.cookie);
    expect(main(again.body)).toContain('Vagas disponíveis: 1');
    expect(again.body).not.toContain('Ingressos esgotados');
    expect(again.body).toContain('id="purchase-form"');
  });

  it('C-F03-09: sem vagas, GET mostra esgotado sem formulário e POST → 409 com Ingressos esgotados', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const p = await participant();
    expect((await buy(ev.id, p.cookie)).statusCode).toBe(302);
    expect((await buy(ev.id, p.cookie)).statusCode).toBe(302);
    const page = await get(`/events/${ev.id}`, p.cookie);
    expect(page.body).toContain('Ingressos esgotados');
    expect(page.body).not.toContain('<form method="post" action="/events/');
    const res = await buy(ev.id, p.cookie);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain('Ingressos esgotados');
    expect(res.body).not.toContain('id="purchase-form"');
    expect((await getSeatCounts(f.testDb(), ev.id))!.occupied).toBe(2);
    expect(await ticketCount(ev.id)).toBe(2);
  });

  it('compra em rascunho/cancelado/inexistente → 404, nada criado', async () => {
    const p = await participant();
    const draft = await f.createEvent({ status: 'draft' });
    const cancelled = await f.createEvent({ status: 'cancelled' });
    for (const id of [draft.id, cancelled.id, 'evt_naoexiste']) {
      const res = await buy(id, p.cookie);
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain('Evento não disponível');
    }
    expect(await ticketCount(draft.id)).toBe(0);
    expect(await ticketCount(cancelled.id)).toBe(0);
  });
});

describe('integração com F02 (X-F02-F03-2, X-F02-F03-3)', () => {
  it('C-F03-14/15: preço novo só nas compras seguintes; lotação abaixo das ocupadas rejeitada', async () => {
    const org = await organizer();
    const created = await post('/org/events', org.cookie, { name: 'Preço F03', startsAt: FUT, venue: 'Porão', capacity: '3', price: '100,00' });
    const id = String(created.headers.location).split('/').pop()!;
    await post(`/org/events/${id}/publish`, org.cookie);
    const p = await participant();
    expect((await buy(id, p.cookie)).statusCode).toBe(302);
    const edit = await post(`/org/events/${id}`, org.cookie, { name: 'Preço F03', startsAt: FUT, venue: 'Porão', capacity: '3', price: '150,00' });
    expect(edit.statusCode).toBe(302);
    expect((await buy(id, p.cookie)).statusCode).toBe(302);
    const { rows } = await f.testDb().query('SELECT price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at', [id]);
    expect(rows.map((r) => r.price_cents)).toEqual([10_000, 15_000]);
    expect((await get(`/events/${id}`)).body).toContain('R$ 150,00');

    const reduce = await post(`/org/events/${id}`, org.cookie, { name: 'Preço F03', startsAt: FUT, venue: 'Porão', capacity: '1', price: '150,00' });
    expect(reduce.statusCode).toBe(422);
    expect(reduce.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect((await f.testDb().query('SELECT capacity FROM events WHERE id = $1', [id])).rows[0].capacity).toBe(3);
  });
});

describe('Meus ingressos (R09, F03-AC02)', () => {
  it('C-F03-16: cada participante vê só os próprios ingressos', async () => {
    const ev = await f.createEvent({ name: 'Show Compartilhado' });
    const a = await participant();
    const b = await participant();
    await buy(ev.id, a.cookie);
    const bPage = await get('/me/tickets', b.cookie);
    expect(bPage.statusCode).toBe(200);
    expect(bPage.body).toContain('Você ainda não tem ingressos');
    expect(bPage.body).not.toContain('Show Compartilhado');
    expect(ticketRows((await get('/me/tickets', a.cookie)).body)).toHaveLength(1);
  });

  it('visitante → login; organizador → 403', async () => {
    const res = await get('/me/tickets');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/login?next=%2Fme%2Ftickets');
    expect((await get('/me/tickets', (await organizer()).cookie)).statusCode).toBe(403);
  });

  it('mostra rótulos pt-BR de todos os status, mais recentes primeiro', async () => {
    const p = await participant();
    const ev = await f.createEvent({ name: 'Rótulos' });
    for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'] as const) {
      await f.createTicket({ eventId: ev.id, userId: p.user.id, status });
      await new Promise((r) => setTimeout(r, 5));
    }
    const rows = ticketRows((await get('/me/tickets', p.cookie)).body);
    expect(rows.map((r) => r.split(' ').at(-2))).toEqual(['estornado', 'cancelado', 'recusado', 'confirmado', 'pendente']);
  });
});
