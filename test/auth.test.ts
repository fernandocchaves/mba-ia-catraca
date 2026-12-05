// Contas (F01-AC05) e guardas (F01-AC06 / R13).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { requireParticipant } from '../src/auth/guards.js';
import { createSession, loadUser } from '../src/auth/sessions.js';
import { buildTestApp, cookieHeader, formBody, createEvent, createUser, login, resetDb, testDb } from './helpers.js';


let app: FastifyInstance;
beforeAll(async () => {
  app = await buildTestApp();
  app.get('/__only-participants', { preHandler: requireParticipant }, async () => 'ok');
});
afterAll(() => app.close());
beforeEach(resetDb);

async function signup(payload: Record<string, string>) {
  return app.inject({ method: 'POST', url: '/signup', ...formBody(payload) });
}
async function countUsers(email?: string): Promise<number> {
  const { rows } = email
    ? await testDb().query('SELECT count(*)::int AS n FROM users WHERE email = $1', [email])
    : await testDb().query('SELECT count(*)::int AS n FROM users');
  return rows[0].n;
}

describe('cadastro de participante', () => {
  it('cria conta, já entra e vai para /; logout sai; login entra de novo', async () => {
    const res = await signup({ name: 'Ana', email: 'Ana.F01@Example.com', password: 'segredo1' });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/');
    const cookie = cookieHeader(res.headers['set-cookie']);
    expect(cookie).toContain('catraca_session=');

    const { rows } = await testDb().query('SELECT name, email, role, password_hash FROM users');
    expect(rows).toEqual([expect.objectContaining({ name: 'Ana', email: 'ana.f01@example.com', role: 'participant' })]);
    expect(rows[0].password_hash).toMatch(/^scrypt\$/);
    expect(rows[0].password_hash).not.toContain('segredo1');

    const home = await app.inject({ url: '/', headers: { cookie } });
    expect(home.body).toContain('Ana');
    expect(home.body).toContain('Sair');

    const out = await app.inject({ method: 'POST', url: '/logout', headers: { cookie } });
    expect(out.statusCode).toBe(302);
    expect(String(out.headers['set-cookie'])).toMatch(/catraca_session=;/);
    const after = await app.inject({ url: '/', headers: { cookie } }); // cookie antigo não vale mais
    expect(after.body).toContain('Entrar');
    expect(after.body).not.toContain('Sair');
    expect((await testDb().query('SELECT count(*)::int AS n FROM sessions')).rows[0].n).toBe(0);

    const again = await app.inject({
      method: 'POST', url: '/login', ...formBody({ email: 'ana.f01@example.com', password: 'segredo1' }),
    });
    expect(again.statusCode).toBe(302);
    expect(again.headers.location).toBe('/');
  });

  it('e-mail repetido (qualquer caixa) é rejeitado com mensagem', async () => {
    await createUser({ email: 'ana@example.com' });
    const res = await signup({ name: 'Outra', email: 'ANA@example.com', password: 'segredo1' });
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain('E-mail já cadastrado');
    expect(res.headers['set-cookie'] ?? '').not.toContain('catraca_session=');
    expect(await countUsers('ana@example.com')).toBe(1);
  });

  it.each([
    [{ name: 'Ana', email: 'invalido', password: 'segredo1' }, 'E-mail inválido'],
    [{ name: '', email: 'a@example.com', password: 'segredo1' }, 'Nome é obrigatório'],
    [{ name: '   ', email: 'a@example.com', password: 'segredo1' }, 'Nome é obrigatório'],
    [{ name: 'Ana', email: '', password: 'segredo1' }, 'E-mail é obrigatório'],
    [{ name: 'Ana', email: 'a@example.com', password: '' }, 'Senha é obrigatória'],
    [{ name: 'Ana', email: 'a@example.com', password: '12345' }, 'A senha deve ter pelo menos 6 caracteres'],
  ])('rejeita %o com "%s" e não cria conta', async (payload, message) => {
    const res = await signup(payload);
    expect(res.statusCode).toBe(422);
    expect(res.body).toContain(message);
    expect(await countUsers()).toBe(0);
  });

  it('re-render mantém valores digitados com escape', async () => {
    const res = await signup({ name: '<b>Ana</b>', email: 'invalido', password: 'segredo1' });
    expect(res.body).toContain('value="&lt;b&gt;Ana&lt;/b&gt;"');
    expect(res.body).not.toContain('<b>Ana</b>');
  });
});

describe('login', () => {
  it('organizador vai para /org/events; participante para / ou next', async () => {
    const org = await createUser({ role: 'organizer' });
    const p = await createUser({ role: 'participant' });
    const a = await app.inject({ method: 'POST', url: '/login', ...formBody({ email: org.email, password: 'catraca123' }) });
    expect(a.statusCode).toBe(302);
    expect(a.headers.location).toBe('/org/events');
    const b = await app.inject({ method: 'POST', url: '/login', ...formBody({ email: p.email, password: 'catraca123' }) });
    expect(b.headers.location).toBe('/');
    const c = await app.inject({
      method: 'POST', url: '/login', ...formBody({ email: p.email, password: 'catraca123', next: '/events/evt_1' }),
    });
    expect(c.headers.location).toBe('/events/evt_1');
    const d = await app.inject({
      method: 'POST', url: '/login?next=%2Fme%2Ftickets', ...formBody({ email: p.email, password: 'catraca123' }),
    });
    expect(d.headers.location).toBe('/me/tickets');
  });

  it('next externo é ignorado', async () => {
    const p = await createUser();
    for (const next of ['//evil.example', 'https://evil.example', '/\\evil.example']) {
      const res = await app.inject({ method: 'POST', url: '/login', ...formBody({ email: p.email, password: 'catraca123', next }) });
      expect(res.headers.location).toBe('/');
    }
  });

  it('GET /login?next= preserva next no formulário', async () => {
    const res = await app.inject('/login?next=%2Forg%2Fevents');
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('name="next" value="/org/events"');
  });

  it('senha errada e e-mail inexistente dão a mesma mensagem, sem sessão', async () => {
    const p = await createUser();
    for (const payload of [{ email: p.email, password: 'errada!' }, { email: 'ninguem@example.com', password: 'catraca123' }]) {
      const res = await app.inject({ method: 'POST', url: '/login', ...formBody(payload) });
      expect(res.statusCode).toBe(401);
      expect(res.body).toContain('E-mail ou senha inválidos');
      expect(res.headers['set-cookie'] ?? '').not.toContain('catraca_session=');
    }
  });

  it('cookie de sessão é HttpOnly, SameSite=Lax, Path=/', async () => {
    const p = await createUser();
    const res = await app.inject({ method: 'POST', url: '/login', ...formBody({ email: p.email, password: 'catraca123' }) });
    const set = String(res.headers['set-cookie']);
    expect(set).toMatch(/catraca_session=[^;]+/);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('SameSite=Lax');
    expect(set).toContain('Path=/');
  });

  it('sessão expirada não autentica', async () => {
    const p = await createUser();
    const { token } = await createSession(testDb(), p.id, -1);
    expect(await loadUser(testDb(), token)).toBeNull();
    const res = await app.inject({ url: '/org/events', headers: { cookie: `catraca_session=${token}` } });
    expect(res.statusCode).toBe(302);
  });
});

describe('guardas (R13)', () => {
  it('visitante em /org/... → 302 para /login?next=...', async () => {
    const res = await app.inject('/org/events');
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/login?next=%2Forg%2Fevents');
  });

  it('participante em /org/events → 403 sem dados de evento', async () => {
    const org = await createUser({ role: 'organizer' });
    await createEvent({ organizerId: org.id, name: 'Show Secreto' });
    const p = await createUser();
    const cookie = await login(app, p.email);
    const res = await app.inject({ url: '/org/events', headers: { cookie } });
    expect(res.statusCode).toBe(403);
    expect(res.body).toContain('Acesso restrito à área de organizador');
    expect(res.body).not.toContain('Show Secreto');
    expect(res.body).not.toContain('Nenhum evento');
  });

  it('organizador acessa /org/events', async () => {
    const org = await createUser({ role: 'organizer' });
    const cookie = await login(app, org.email);
    const res = await app.inject({ url: '/org/events', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('Meus eventos');
  });

  it('requireParticipant: visitante → login com next; organizador → 403; participante passa', async () => {
    const visitor = await app.inject('/__only-participants');
    expect(visitor.statusCode).toBe(302);
    expect(visitor.headers.location).toBe('/login?next=%2F__only-participants');

    const org = await createUser({ role: 'organizer' });
    const orgRes = await app.inject({ url: '/__only-participants', headers: { cookie: await login(app, org.email) } });
    expect(orgRes.statusCode).toBe(403);
    expect(orgRes.body).toContain('Apenas participantes compram ingressos');

    const p = await createUser();
    const pRes = await app.inject({ url: '/__only-participants', headers: { cookie: await login(app, p.email) } });
    expect(pRes.statusCode).toBe(200);
  });
});
