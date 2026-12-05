import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { processDueResponses } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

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
const flashOf = (body: string) => body.match(/<p class="flash" role="status">([^<]*)<\/p>/)?.[1] ?? null;

async function organizer() {
  const user = await f.createUser({ role: 'organizer' });
  return { user, cookie: await f.login(app, user.email) };
}
/** POST de check-in, conferindo 302 para a gestão, e devolve o texto do flash exibido. */
async function checkin(cookie: string, eventId: string, code: string): Promise<string | null> {
  const res = await post(`/org/events/${eventId}/checkin`, cookie, { code });
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe(`/org/events/${eventId}`);
  const page = await follow(res, cookie);
  expect(page.statusCode).toBe(200);
  return flashOf(page.body);
}
const checkedInAt = async (code: string) =>
  (await f.testDb().query('SELECT checked_in_at FROM tickets WHERE code = $1', [code])).rows[0].checked_in_at as Date | null;

describe('seção de check-in na gestão (C-F05-01, X-F02-F05-1)', () => {
  it('página de gestão contém o formulário de check-in com campo code e botão Validar', async () => {
    const a = await organizer();
    const ev = await f.createEvent({ organizerId: a.user.id });
    const res = await get(`/org/events/${ev.id}`, a.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<section id="section-checkin"><h2>Check-in</h2>');
    expect(res.body).toContain(`action="/org/events/${ev.id}/checkin"`);
    expect(res.body).toMatch(/<input name="code"/);
    expect(res.body).toContain('Validar');
  });

  it('o campo continua disponível em evento cancelado', async () => {
    const a = await organizer();
    const ev = await f.createEvent({ organizerId: a.user.id, status: 'cancelled' });
    const res = await get(`/org/events/${ev.id}`, a.cookie);
    expect(res.body).toContain(`action="/org/events/${ev.id}/checkin"`);
  });
});

describe('POST /org/events/:id/checkin — mensagens no flash (C-F05-02..08, F05-AC01)', () => {
  it('fluxo completo: liberada, já utilizado, não confirmado, inválido, outro evento, minúsculas, cancelado', async () => {
    const a = await organizer();
    const participant = await f.createUser();
    const pCookie = await f.login(app, participant.email);
    const ev = await f.createEvent({ organizerId: a.user.id, capacity: 3 });
    const other = await f.createEvent({ organizerId: a.user.id });

    // Compras reais pela vitrine (F03): 0001 aprova logo; 0003 demora 30–40 s.
    // As respostas são aplicadas antes da compra 0003, que fica pendente.
    expect((await post(`/events/${ev.id}/purchase`, pCookie, { cardNumber: '4000000000000001' })).statusCode).toBe(302);
    expect((await post(`/events/${other.id}/purchase`, pCookie, { cardNumber: '4000000000000001' })).statusCode).toBe(302);
    await processDueResponses(f.testDb(), new Date(Date.now() + 10_000));
    expect((await post(`/events/${ev.id}/purchase`, pCookie, { cardNumber: '4000000000000003' })).statusCode).toBe(302);
    const codes = async (eventId: string) =>
      (await f.testDb().query('SELECT code, status FROM tickets WHERE event_id = $1 ORDER BY created_at', [eventId])).rows as { code: string; status: string }[];
    const [c1, c2] = await codes(ev.id);
    const [c3] = await codes(other.id);
    expect([c1!.status, c2!.status, c3!.status]).toEqual(['confirmed', 'pending', 'confirmed']);

    expect(await checkin(a.cookie, ev.id, c1!.code)).toBe('Entrada liberada');
    expect(await checkin(a.cookie, ev.id, c1!.code)).toBe('Ingresso já utilizado');
    expect(await checkin(a.cookie, ev.id, c2!.code)).toBe('Ingresso não confirmado');
    expect(await checkin(a.cookie, ev.id, 'ZZZZZZZZ')).toBe('Ingresso inválido para este evento');
    expect(await checkin(a.cookie, ev.id, '')).toBe('Ingresso inválido para este evento');
    expect(await checkin(a.cookie, ev.id, c3!.code)).toBe('Ingresso inválido para este evento');
    expect(await checkin(a.cookie, ev.id, `  ${c1!.code.toLowerCase()}  `)).toBe('Ingresso já utilizado');
    expect(await checkedInAt(c3!.code)).toBeNull();

    // C-F05-09: check-in não é status.
    const row = (await f.testDb().query('SELECT status, checked_in_at FROM tickets WHERE code = $1', [c1!.code])).rows[0];
    expect(row.status).toBe('confirmed');
    expect(row.checked_in_at).not.toBeNull();

    // C-F05-08: evento cancelado (F06 não existe aqui; status ajustado pela fábrica).
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await checkin(a.cookie, ev.id, c1!.code)).toBe('Evento cancelado');
    expect(await checkin(a.cookie, ev.id, c2!.code)).toBe('Evento cancelado');
    expect(await checkin(a.cookie, ev.id, c3!.code)).toBe('Ingresso inválido para este evento');
  });

  it('flash aparece uma vez só (some no próximo GET)', async () => {
    const a = await organizer();
    const ev = await f.createEvent({ organizerId: a.user.id });
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const res = await post(`/org/events/${ev.id}/checkin`, a.cookie, { code: t.code });
    expect(flashOf((await follow(res, a.cookie)).body)).toBe('Entrada liberada');
    expect(flashOf((await get(`/org/events/${ev.id}`, a.cookie)).body)).toBeNull();
  });

  it('ingresso do canal parceiro passa pelo mesmo fluxo', async () => {
    const a = await organizer();
    const ev = await f.createEvent({ organizerId: a.user.id });
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', channel: 'partner' });
    expect(await checkin(a.cookie, ev.id, t.code)).toBe('Entrada liberada');
  });
});

describe('acesso ao check-in (C-F05-10, C-F05-11, F05-AC03, X-F01-F05-1, R13)', () => {
  it('organizador B no evento de A → 404 sem dados do evento; checked_in_at continua nulo', async () => {
    const a = await organizer();
    const b = await organizer();
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Outro F05 secreto' });
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const res = await post(`/org/events/${ev.id}/checkin`, b.cookie, { code: t.code });
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Evento não encontrado');
    expect(res.body).not.toContain('Outro F05 secreto');
    expect(res.body).not.toContain(t.code);
    expect(res.headers['set-cookie'] ?? '').not.toContain('catraca_flash=');
    expect(await checkedInAt(t.code)).toBeNull();
    // B também não faz check-in do código de A pelo próprio evento.
    const bEv = await f.createEvent({ organizerId: b.user.id });
    expect(await checkin(b.cookie, bEv.id, t.code)).toBe('Ingresso inválido para este evento');
    expect(await checkedInAt(t.code)).toBeNull();
  });

  it('evento inexistente → 404', async () => {
    const a = await organizer();
    expect((await post('/org/events/evt_inexistente/checkin', a.cookie, { code: 'ZZZZZZZZ' })).statusCode).toBe(404);
  });

  it('participante → 403; visitante → 302 para login; nada muda', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    const p = await f.createUser();
    const pRes = await post(`/org/events/${ev.id}/checkin`, await f.login(app, p.email), { code: t.code });
    expect(pRes.statusCode).toBe(403);
    expect(pRes.body).not.toContain(ev.name);
    const vRes = await post(`/org/events/${ev.id}/checkin`, undefined, { code: t.code });
    expect(vRes.statusCode).toBe(302);
    expect(String(vRes.headers.location)).toMatch(/^\/login\?next=/);
    expect(await checkedInAt(t.code)).toBeNull();
  });
});
