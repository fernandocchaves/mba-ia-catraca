// F06 via HTTP: POST /org/events/:id/cancel, seção da gestão, R13 e efeitos em F02/F03.
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
const db = () => f.testDb();
const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });
const post = (url: string, cookie: string | undefined, body: Record<string, string> = {}) => {
  const fb = f.formBody(body);
  return app.inject({ method: 'POST', url, payload: fb.payload, headers: { ...fb.headers, ...(cookie ? { cookie } : {}) } });
};
async function follow(res: Awaited<ReturnType<typeof get>>, cookie: string) {
  const flash = f.cookieHeader(res.headers['set-cookie']);
  return get(String(res.headers.location), [cookie, flash].filter(Boolean).join('; '));
}
async function session(role: 'organizer' | 'participant') {
  const user = await f.createUser({ role });
  return { user, cookie: await f.login(app, user.email) };
}
const snapshot = async (eventId: string) => ({
  event: (await db().query('SELECT * FROM events WHERE id = $1', [eventId])).rows[0],
  tickets: (await db().query('SELECT id, status, updated_at FROM tickets WHERE event_id = $1 ORDER BY id', [eventId])).rows,
});

describe('POST /org/events/:id/cancel (F06-AC01, F06-AC02)', () => {
  it('C-F06-01: rascunho continua rascunho; flash "Só eventos publicados podem ser cancelados"', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, status: 'draft', name: 'Rascunho F06' });
    const before = await snapshot(ev.id);
    const res = await post(`/org/events/${ev.id}/cancel`, a.cookie);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/org/events/${ev.id}`);
    const page = await follow(res, a.cookie);
    expect(page.body).toContain('Só eventos publicados podem ser cancelados');
    expect(page.body).toContain('Publique o evento para poder cancelá-lo');
    expect(await snapshot(ev.id)).toEqual(before);
  });

  it('C-F06-03: publicado → 302, flash com contagem; confirmado → refunded, pendente → cancelled', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Show F06' });
    const t6 = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const t5 = await f.createTicket({ eventId: ev.id, status: 'pending' });

    const mgmt = await get(`/org/events/${ev.id}`, a.cookie);
    expect(mgmt.body).toContain('Esta ação é irreversível');
    expect(mgmt.body).toContain(`action="/org/events/${ev.id}/cancel"`);
    expect(mgmt.body).toContain('Cancelar evento');

    const res = await post(`/org/events/${ev.id}/cancel`, a.cookie);
    expect(res.statusCode).toBe(302);
    const page = await follow(res, a.cookie);
    expect(page.body).toContain('Evento cancelado. 1 ingressos estornados e 1 cancelados.');
    const statuses = Object.fromEntries((await snapshot(ev.id)).tickets.map((t) => [t.id, t.status]));
    expect(statuses).toEqual({ [t6.id]: 'refunded', [t5.id]: 'cancelled' });
    expect((await snapshot(ev.id)).event.status).toBe('cancelled');
  });

  it('C-F06-05/06: gestão do cancelado mostra "Evento cancelado" sem botão; cancelar de novo não muda nada', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Show F06' });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    await post(`/org/events/${ev.id}/cancel`, a.cookie);

    const mgmt = await get(`/org/events/${ev.id}`, a.cookie);
    expect(mgmt.statusCode).toBe(200);
    expect(mgmt.body).toContain('Evento cancelado');
    expect(mgmt.body).not.toContain('Cancelar evento');
    expect(mgmt.body).not.toContain(`/org/events/${ev.id}/cancel`);
    expect(mgmt.body).not.toContain('Salvar alterações'); // formulário de edição de F02 some
    expect(mgmt.body).not.toContain('id="publish-form"');

    const before = await snapshot(ev.id);
    const again = await post(`/org/events/${ev.id}/cancel`, a.cookie);
    expect(again.statusCode).toBe(302);
    expect((await follow(again, a.cookie)).body).toContain('Evento já cancelado');
    expect(await snapshot(ev.id)).toEqual(before);
  });
});

describe('efeitos do cancelamento em F02 e F03 (X-F02-F06-1, X-F03-F06-1)', () => {
  it('C-F06-04: sai da vitrine, detalhe 404 e compra 404 sem ingresso novo', async () => {
    const a = await session('organizer');
    const n = await session('participant');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Show F06 Vitrine' });
    expect((await get('/')).body).toContain('Show F06 Vitrine');
    await post(`/org/events/${ev.id}/cancel`, a.cookie);

    expect((await get('/')).body).not.toContain('Show F06 Vitrine');
    expect((await get(`/events/${ev.id}`)).statusCode).toBe(404);
    const buy = await post(`/events/${ev.id}/purchase`, n.cookie, { cardNumber: '4000000000000001' });
    expect(buy.statusCode).toBe(404);
    expect((await snapshot(ev.id)).tickets).toHaveLength(0);
  });

  it('C-F06-05: edição e republicação de F02 rejeitadas; evento inalterado', async () => {
    const a = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Show F06' });
    await post(`/org/events/${ev.id}/cancel`, a.cookie);
    const before = await snapshot(ev.id);

    const edit = await post(`/org/events/${ev.id}`, a.cookie, { name: 'Outro nome', startsAt: FUT, venue: 'X', capacity: '9', price: '10,00' });
    expect(edit.statusCode).toBe(409);
    const pub = await post(`/org/events/${ev.id}/publish`, a.cookie);
    expect(pub.statusCode).toBe(409);
    expect(await snapshot(ev.id)).toEqual(before);
  });
});

describe('acesso (F06-AC05, X-F01-F06-1, R13)', () => {
  it('C-F06-09: organizador B → 404 sem dados; evento de A continua publicado', async () => {
    const a = await session('organizer');
    const b = await session('organizer');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Outro F06', capacity: 7 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const before = await snapshot(ev.id);
    const res = await post(`/org/events/${ev.id}/cancel`, b.cookie);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('Outro F06');
    expect(res.body).not.toContain(ev.id);
    expect(await snapshot(ev.id)).toEqual(before);
    expect(before.event.status).toBe('published');
  });

  it('C-F06-10: participante → 403; visitante → 302 para login; nada muda', async () => {
    const a = await session('organizer');
    const p = await session('participant');
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Outro F06' });
    const before = await snapshot(ev.id);

    const asParticipant = await post(`/org/events/${ev.id}/cancel`, p.cookie);
    expect(asParticipant.statusCode).toBe(403);
    expect(asParticipant.body).not.toContain('Outro F06');

    const asVisitor = await post(`/org/events/${ev.id}/cancel`, undefined);
    expect(asVisitor.statusCode).toBe(302);
    expect(String(asVisitor.headers.location)).toMatch(/^\/login/);

    expect(await snapshot(ev.id)).toEqual(before);
  });

  it('evento inexistente → 404', async () => {
    const a = await session('organizer');
    expect((await post('/org/events/evt_naoexiste/cancel', a.cookie)).statusCode).toBe(404);
  });
});
