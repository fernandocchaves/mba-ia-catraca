import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setFlash } from '../src/web/flash.js';
import { escapeHtml, html, raw } from '../src/web/html.js';
import { layout, renderPage } from '../src/web/layout.js';
import { buildTestApp, cookieHeader, createUser, login, resetDb } from './helpers.js';

describe('html``', () => {
  it('escapa & < > " \' nas interpolações', () => {
    expect(String(html`<p title="${'"x"'}">${`<script>alert('a&b')</script>`}</p>`)).toBe(
      '<p title="&quot;x&quot;">&lt;script&gt;alert(&#39;a&amp;b&#39;)&lt;/script&gt;</p>',
    );
    expect(escapeHtml('a<b')).toBe('a&lt;b');
  });

  it('não reescapa html`` aninhado nem raw(); concatena arrays; ignora null/undefined/false', () => {
    const items = ['<a>', 'b'];
    expect(String(html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`)).toBe('<ul><li>&lt;a&gt;</li><li>b</li></ul>');
    expect(String(html`${raw('<b>ok</b>')}${null}${undefined}${false}${0}`)).toBe('<b>ok</b>0');
  });
});

describe('layout', () => {
  it('navegação por papel e flash', () => {
    const visitor = String(layout('T', html`<p>x</p>`));
    expect(visitor).toMatch(/^<!doctype html>/);
    expect(visitor).toContain('<title>T · Catraca</title>');
    expect(visitor).toContain('Entrar');
    expect(visitor).toContain('Criar conta');
    expect(visitor).not.toContain('Sair');

    const participant = String(
      layout('T', html``, { user: { id: 'u', name: 'Ana <3', email: 'a@x.com', role: 'participant' }, flash: 'Oi & tchau' }),
    );
    expect(participant).toContain('Meus ingressos');
    expect(participant).toContain('Sair');
    expect(participant).toContain('Ana &lt;3');
    expect(participant).not.toContain('Entrar');
    expect(participant).toContain('<p class="flash" role="status">Oi &amp; tchau</p>');

    const organizer = String(layout('T', html``, { user: { id: 'o', name: 'Org', email: 'o@x.com', role: 'organizer' } }));
    expect(organizer).toContain('Meus eventos');
    expect(organizer).toContain('Sair');
    expect(organizer).not.toContain('Meus ingressos');
  });
});

describe('app shell', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildTestApp();
    // Rotas auxiliares só deste teste para exercitar o flash.
    app.post('/__flash', async (_req, reply) => {
      setFlash(reply, 'Salvo com sucesso');
      return reply.redirect('/__show', 302);
    });
    app.get('/__show', async (req, reply) => renderPage(req, reply, { title: 'x', body: html`<p>x</p>` }));
  });
  afterAll(() => app.close());
  beforeEach(resetDb);

  it('GET /healthz → 200', async () => {
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('GET / → 200 HTML', async () => {
    const res = await app.inject('/');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.body).toContain('Catraca');
  });

  it('rota inexistente → 404 HTML', async () => {
    const res = await app.inject('/nada-aqui');
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('Página não encontrada');
  });

  it('flash aparece uma vez na página seguinte', async () => {
    const post = await app.inject({ method: 'POST', url: '/__flash' });
    const cookie = cookieHeader(post.headers['set-cookie']);
    const first = await app.inject({ url: '/__show', headers: { cookie } });
    expect(first.body).toContain('Salvo com sucesso');
    // o cookie de flash é apagado na resposta
    expect(String(first.headers['set-cookie'])).toMatch(/catraca_flash=;/);
    const second = await app.inject('/__show');
    expect(second.body).not.toContain('Salvo com sucesso');
  });

  it('página logada mostra o nome do usuário', async () => {
    const u = await createUser({ name: 'Bia Teste' });
    const cookie = await login(app, u.email);
    const res = await app.inject({ url: '/', headers: { cookie } });
    expect(res.body).toContain('Bia Teste');
  });
});
