// Contas: GET/POST /signup (participante), GET/POST /login, POST /logout.
import type { FastifyInstance } from 'fastify';
import { newId } from '../domain/ids.js';
import { setFlash } from '../web/flash.js';
import { html, type SafeHtml } from '../web/html.js';
import { renderPage } from '../web/layout.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { clearSessionCookie, createSession, destroySession, SESSION_COOKIE, setSessionCookie } from './sessions.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MIN_PASSWORD_LENGTH = 6;

type Body = Record<string, string | undefined>;

const field = (body: unknown, name: string): string => {
  const v = (body as Body | undefined)?.[name];
  return typeof v === 'string' ? v : '';
};

/** Só aceita caminho relativo do próprio site (`/algo`), nunca `//host` ou URL absoluta. */
export function safeNext(next: unknown): string | null {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  return next;
}

function errorList(errors: string[]): SafeHtml {
  return errors.length ? html`<ul class="errors">${errors.map((e) => html`<li>${e}</li>`)}</ul>` : html``;
}

function signupForm(values: { name: string; email: string }, errors: string[] = []): SafeHtml {
  return html`<h1>Criar conta</h1>
${errorList(errors)}
<form method="post" action="/signup">
  <label>Nome <input name="name" value="${values.name}" required></label>
  <label>E-mail <input name="email" type="email" value="${values.email}" required></label>
  <label>Senha <input name="password" type="password" minlength="${MIN_PASSWORD_LENGTH}" required></label>
  <button type="submit">Criar conta</button>
</form>
<p>Já tem conta? <a href="/login">Entrar</a></p>`;
}

function loginForm(values: { email: string; next: string }, errors: string[] = []): SafeHtml {
  return html`<h1>Entrar</h1>
${errorList(errors)}
<form method="post" action="/login">
  <input type="hidden" name="next" value="${values.next}">
  <label>E-mail <input name="email" type="email" value="${values.email}" required></label>
  <label>Senha <input name="password" type="password" required></label>
  <button type="submit">Entrar</button>
</form>
<p>Participante novo? <a href="/signup">Criar conta</a></p>`;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/signup', async (request, reply) =>
    renderPage(request, reply, { title: 'Criar conta', body: signupForm({ name: '', email: '' }) }),
  );

  app.post('/signup', async (request, reply) => {
    const name = field(request.body, 'name').trim();
    const email = field(request.body, 'email').trim().toLowerCase();
    const password = field(request.body, 'password');
    const errors: string[] = [];
    if (!name) errors.push('Nome é obrigatório');
    if (!email) errors.push('E-mail é obrigatório');
    else if (!EMAIL_RE.test(email)) errors.push('E-mail inválido');
    if (!password) errors.push('Senha é obrigatória');
    else if (password.length < MIN_PASSWORD_LENGTH) errors.push(`A senha deve ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres`);

    let userId: string | null = null;
    if (errors.length === 0) {
      // ON CONFLICT cobre também cadastros simultâneos com o mesmo e-mail.
      const { rows } = await app.db.query<{ id: string }>(
        `INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, 'participant')
         ON CONFLICT (email) DO NOTHING RETURNING id`,
        [newId('usr'), name, email, await hashPassword(password)],
      );
      if (rows[0]) userId = rows[0].id;
      else errors.push('E-mail já cadastrado');
    }
    if (!userId) {
      return renderPage(request, reply, { status: 422, title: 'Criar conta', body: signupForm({ name, email }, errors) });
    }
    const session = await createSession(app.db, userId);
    setSessionCookie(reply, session.token, session.expiresAt);
    setFlash(reply, `Conta criada. Bem-vindo(a), ${name}!`);
    return reply.redirect('/', 302);
  });

  app.get('/login', async (request, reply) => {
    const next = safeNext((request.query as Body).next) ?? '';
    return renderPage(request, reply, { title: 'Entrar', body: loginForm({ email: '', next }) });
  });

  app.post('/login', async (request, reply) => {
    const email = field(request.body, 'email').trim().toLowerCase();
    const password = field(request.body, 'password');
    const next = safeNext(field(request.body, 'next') || (request.query as Body).next);
    const { rows } = await app.db.query<{ id: string; role: string; password_hash: string }>(
      'SELECT id, role, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = rows[0];
    if (!user || !password || !(await verifyPassword(password, user.password_hash))) {
      return renderPage(request, reply, {
        status: 401,
        title: 'Entrar',
        body: loginForm({ email, next: next ?? '' }, ['E-mail ou senha inválidos']),
      });
    }
    const session = await createSession(app.db, user.id);
    setSessionCookie(reply, session.token, session.expiresAt);
    // Organizador vai para a área dele (ou para a página /org/… que pediu); participante volta a `next`.
    const target =
      user.role === 'organizer'
        ? next && next.startsWith('/org/') ? next : '/org/events'
        : next ?? '/';
    return reply.redirect(target, 302);
  });

  app.post('/logout', async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE];
    if (token) await destroySession(app.db, token);
    clearSessionCookie(reply);
    setFlash(reply, 'Você saiu da sua conta.');
    return reply.redirect('/', 302);
  });
}
