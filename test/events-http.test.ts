import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { seed } from '../src/seed.js';
import { registerManagementSection } from '../src/features/events/index.js';
import { html } from '../src/web/html.js';
import * as f from './helpers.js';

const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
const PAST = toDateTimeLocalValue(new Date(Date.now() - 86400_000));
const fields = (over: Record<string, string> = {}) => ({ name: 'Jazz F02', startsAt: FUT, venue: 'Porão', capacity: '2', price: '100,00', ...over });

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

async function orgSession(email?: string) {
  const user = await f.createUser({ role: 'organizer', email });
  return { user, cookie: await f.login(app, user.email) };
}
const get = (url: string, cookie?: string) => app.inject({ url, headers: cookie ? { cookie } : {} });
const post = (url: string, cookie: string | undefined, body: Record<string, string> = {}) => {
  const fb = f.formBody(body);
  return app.inject({ method: 'POST', url, payload: fb.payload, headers: { ...fb.headers, ...(cookie ? { cookie } : {}) } });
};
/** Segue o redirect levando o cookie de flash. */
async function follow(res: Awaited<ReturnType<typeof get>>, cookie: string) {
  const flash = f.cookieHeader(res.headers['set-cookie']);
  return get(String(res.headers.location), [cookie, flash].filter(Boolean).join('; '));
}
const eventsCount = async () => (await f.testDb().query('SELECT count(*)::int AS n FROM events')).rows[0].n as number;

describe('criação (F02-AC01, F02-AC02)', () => {
  it('C-F02-01: cria rascunho, 302 para a gestão com flash, preço R$ 100,00', async () => {
    const { cookie } = await orgSession();
    const res = await post('/org/events', cookie, fields());
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toMatch(/^\/org\/events\/evt_[a-z2-7]{10}$/);
    const page = await follow(res, cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Evento criado como rascunho');
    expect(page.body).toContain('Jazz F02');
    expect(page.body).toContain('rascunho');
    expect(page.body).toContain('R$ 100,00');
  });

  it('C-F02-02: data no passado → 422 com mensagem e valores digitados; nada criado', async () => {
    const { cookie } = await orgSession();
    const res = await post('/org/events', cookie, fields({ startsAt: PAST }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A data de início precisa estar no futuro');
    expect(res.body).toContain('value="Jazz F02"');
    expect(res.body).toContain('<form');
    expect(await eventsCount()).toBe(0);
    expect((await get('/org/events', cookie)).body).not.toContain('Jazz F02');
  });

  it('C-F02-03: lotação 0 / 1.5 e preço 0 → 422 com mensagens', async () => {
    const { cookie } = await orgSession();
    for (const capacity of ['0', '1.5']) {
      const res = await post('/org/events', cookie, fields({ capacity }));
      expect(res.statusCode).toBe(422);
      expect(res.body).toContain('A lotação deve ser um número inteiro maior ou igual a 1');
    }
    const res = await post('/org/events', cookie, fields({ price: '0' }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('O preço deve ser maior que zero');
    const empty = await post('/org/events', cookie, fields({ name: '', venue: '' }));
    expect(empty.statusCode).toBe(422);
    expect(empty.body).toContain('Informe o nome do evento');
    expect(await eventsCount()).toBe(0);
  });

  it('GET /org/events/new mostra o formulário', async () => {
    const { cookie } = await orgSession();
    const res = await get('/org/events/new', cookie);
    expect(res.statusCode).toBe(200);
    for (const n of ['name', 'startsAt', 'venue', 'capacity', 'price']) expect(res.body).toContain(`name="${n}"`);
    expect(res.body).toContain('type="datetime-local"');
  });
});

describe('gestão, edição e publicação (F02-AC02..AC05)', () => {
  it('C-F02-10: gestão em endereço próprio com edição e Publicar (rascunho)', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, status: 'draft', name: 'Meu Evento' });
    const res = await get(`/org/events/${ev.id}`, cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(`action="/org/events/${ev.id}"`);
    expect(res.body).toContain(`action="/org/events/${ev.id}/publish"`);
    expect(res.body).toContain(`/org/events/${ev.id}`);
    expect(res.body).toContain('Meu Evento');
  });

  it('C-F02-04: editar com data passada → 422; data não muda', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, status: 'draft' });
    const res = await post(`/org/events/${ev.id}`, cookie, fields({ startsAt: PAST }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A data de início precisa estar no futuro');
    expect(res.body).toContain(`value="${PAST}"`);
    const { rows } = await f.testDb().query('SELECT starts_at, name FROM events WHERE id = $1', [ev.id]);
    expect(rows[0].starts_at.getTime()).toBe(ev.startsAt.getTime());
    expect(rows[0].name).toBe(ev.name);
  });

  it('C-F02-05: publicar → 302; página mostra publicado sem botão Publicar; de novo → Evento já publicado', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, status: 'draft' });
    const res = await post(`/org/events/${ev.id}/publish`, cookie);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`/org/events/${ev.id}`);
    const page = await follow(res, cookie);
    expect(page.body).toContain('Evento publicado');
    expect(page.body).toContain('publicado');
    expect(page.body).not.toContain('/publish"');
    const again = await follow(await post(`/org/events/${ev.id}/publish`, cookie), cookie);
    expect(again.body).toContain('Evento já publicado');
  });

  it('C-F02-07: editar lotação 5 e preço 150,00 → 302; gestão mostra os novos valores', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, capacity: 2 });
    const res = await post(`/org/events/${ev.id}`, cookie, fields({ capacity: '5', price: '150,00' }));
    expect(res.statusCode).toBe(302);
    const page = await follow(res, cookie);
    expect(page.body).toContain('Evento atualizado');
    expect(page.body).toContain('<dd data-field="capacity">5</dd>');
    expect(page.body).toContain('R$ 150,00');
  });

  it('C-F02-09 (via HTTP): 2 pendentes → lotação 1 rejeitada com 422 e lotação mantida', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, capacity: 5 });
    await f.createTicket({ eventId: ev.id });
    await f.createTicket({ eventId: ev.id });
    const res = await post(`/org/events/${ev.id}`, cookie, fields({ capacity: '1' }));
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('A lotação não pode ser menor que as vagas ocupadas (2)');
    expect(res.body).toContain('<dd data-field="capacity">5</dd>');
    expect((await f.testDb().query('SELECT capacity FROM events WHERE id = $1', [ev.id])).rows[0].capacity).toBe(5);
  });
});

describe('isolamento entre organizadores (F02-AC06, R13)', () => {
  it('C-F02-11: a lista mostra só os eventos do organizador logado', async () => {
    const a = await orgSession();
    const b = await orgSession();
    await f.createEvent({ organizerId: a.user.id, name: 'Jazz F02' });
    await f.createEvent({ organizerId: b.user.id, name: 'Show de B' });
    const res = await get('/org/events', b.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Show de B');
    expect(res.body).not.toContain('Jazz F02');
    expect(res.body).toContain('href="/org/events/new"');
  });

  it('C-F02-12: GET e POSTs no evento de outro organizador → 404 sem dados e sem mudança', async () => {
    const a = await orgSession();
    const b = await orgSession();
    const ev = await f.createEvent({ organizerId: a.user.id, name: 'Jazz F02', status: 'draft', capacity: 37, priceCents: 12_345 });
    await f.createTicket({ eventId: ev.id });
    const responses = [
      await get(`/org/events/${ev.id}`, b.cookie),
      await post(`/org/events/${ev.id}`, b.cookie, fields({ name: 'Hack' })),
      await post(`/org/events/${ev.id}/publish`, b.cookie),
      await get('/org/events/evt_inexistente', b.cookie),
    ];
    for (const res of responses) {
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain('Evento não encontrado');
      expect(res.body).not.toContain('Jazz F02');
      expect(res.body).not.toContain('Porão');
      expect(res.body).not.toContain('123,45');
      expect(res.body).not.toContain(ev.id);
      // o conteúdo principal não traz nenhum número do evento (lotação 37, vagas, preço)
      const mainText = res.body.slice(res.body.indexOf('<main>')).replace(/<[^>]*>/g, '');
      expect(mainText).not.toMatch(/\d/);
    }
    const { rows } = await f.testDb().query('SELECT name, status, capacity FROM events WHERE id = $1', [ev.id]);
    expect(rows[0]).toEqual({ name: 'Jazz F02', status: 'draft', capacity: 37 });
    expect((await get(`/org/events/${ev.id}`, a.cookie)).body).toContain('Jazz F02');
  });

  it('C-F02-14: participante → 403 em /org/events/new e no POST, sem criar', async () => {
    const p = await f.createUser({ role: 'participant' });
    const cookie = await f.login(app, p.email);
    const a = await get('/org/events/new', cookie);
    const b = await post('/org/events', cookie, fields());
    for (const res of [a, b]) {
      expect(res.statusCode).toBe(403);
      expect(res.body).not.toContain('name="capacity"');
    }
    const ev = await f.createEvent({ name: 'Secreto' });
    const c = await get(`/org/events/${ev.id}`, cookie);
    expect(c.statusCode).toBe(403);
    expect(c.body).not.toContain('Secreto');
    expect(await eventsCount()).toBe(1);
  });

  it('visitante → 302 para o login em todas as rotas', async () => {
    const ev = await f.createEvent();
    for (const res of [
      await get('/org/events'),
      await get('/org/events/new'),
      await get(`/org/events/${ev.id}`),
      await post('/org/events', undefined, fields()),
      await post(`/org/events/${ev.id}`, undefined, fields({ name: 'Hack' })),
      await post(`/org/events/${ev.id}/publish`, undefined),
    ]) {
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toMatch(/^\/login\?next=/);
    }
    expect(await eventsCount()).toBe(1);
  });
});

describe('evento cancelado (F02-AC07, R11)', () => {
  it('C-F02-13: sem formulário de edição; POSTs rejeitados (409) sem mudar o evento', async () => {
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id, status: 'published', name: 'Vai cancelar' });
    await f.setEventStatus(ev.id, 'cancelled');
    const page = await get(`/org/events/${ev.id}`, cookie);
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('cancelado');
    expect(page.body).toContain('Evento cancelado — não pode ser editado');
    expect(page.body).not.toContain('id="event-form"');
    expect(page.body).not.toContain('/publish"');

    const edit = await post(`/org/events/${ev.id}`, cookie, fields({ name: 'Novo nome' }));
    expect(edit.statusCode).toBe(409);
    expect(edit.body).toContain('Evento cancelado não pode ser editado');
    const pub = await post(`/org/events/${ev.id}/publish`, cookie);
    expect(pub.statusCode).toBe(409);
    expect(pub.body).toContain('Evento cancelado não pode ser republicado');
    const { rows } = await f.testDb().query('SELECT name, status FROM events WHERE id = $1', [ev.id]);
    expect(rows[0]).toEqual({ name: 'Vai cancelar', status: 'cancelled' });
  });
});

describe('seções da gestão (P-F02-2)', () => {
  it('renderiza seções registradas em ordem crescente com o contexto do evento', async () => {
    registerManagementSection({ id: 'test-b', order: 90, title: 'Seção B', render: ({ event }) => html`<p>B:${event.id}</p>` });
    registerManagementSection({ id: 'test-a', order: 10, title: 'Seção A', render: async ({ user }) => html`<p>A:${user.role}</p>` });
    const { user, cookie } = await orgSession();
    const ev = await f.createEvent({ organizerId: user.id });
    const res = await get(`/org/events/${ev.id}`, cookie);
    const ia = res.body.indexOf('Seção A');
    const ib = res.body.indexOf('Seção B');
    expect(ia).toBeGreaterThan(-1);
    expect(ib).toBeGreaterThan(ia);
    expect(res.body).toContain('<p>A:organizer</p>');
    expect(res.body).toContain(`<p>B:${ev.id}</p>`);
    // re-registrar o mesmo id substitui
    registerManagementSection({ id: 'test-a', order: 10, title: 'Seção A2', render: () => html`` });
    const again = await get(`/org/events/${ev.id}`, cookie);
    expect(again.body).toContain('Seção A2');
    expect(again.body).not.toContain('<p>A:organizer</p>');
  });
});

describe('seed (X-F01-F02-1)', () => {
  it('C-F02-15: organizador da seed entra e cria evento', async () => {
    await seed(f.testDb());
    const cookie = await f.login(app, 'org.a@catraca.dev');
    const res = await post('/org/events', cookie, fields());
    expect(res.statusCode).toBe(302);
    expect((await get('/org/events', cookie)).body).toContain('Jazz F02');
  });
});
