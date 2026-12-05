// Sessões por cookie `catraca_session` (token opaco guardado na tabela sessions).
// Um hook onRequest (installSessions) carrega `request.user` em toda requisição.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { config } from '../config.js';
import type { Db, Queryable } from '../db/pool.js';
import { newSessionToken } from '../domain/ids.js';

export const SESSION_COOKIE = 'catraca_session';

export type Role = 'organizer' | 'participant';
export type SessionUser = { id: string; name: string; email: string; role: Role };

declare module 'fastify' {
  interface FastifyInstance {
    /** Pool do Postgres da aplicação (decorado por buildApp). */
    db: Db;
  }
  interface FastifyRequest {
    /** Usuário logado ou `null` (visitante). Carregado pelo hook de sessão. */
    user: SessionUser | null;
  }
}

export async function createSession(
  q: Queryable,
  userId: string,
  ttlHours = config.sessionTtlHours,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000);
  await q.query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [token, userId, expiresAt]);
  return { token, expiresAt };
}

export async function destroySession(q: Queryable, token: string): Promise<void> {
  await q.query('DELETE FROM sessions WHERE id = $1', [token]);
}

/** Usuário dono de uma sessão válida (não expirada), ou `null`. */
export async function loadUser(q: Queryable, token: string): Promise<SessionUser | null> {
  const { rows } = await q.query<SessionUser>(
    `SELECT u.id, u.name, u.email, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = $1 AND s.expires_at > now()`,
    [token],
  );
  return rows[0] ?? null;
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date): void {
  reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', expires: expiresAt });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Registra `request.user` e o hook que o carrega. Chamado por buildApp na instância raiz. */
export function installSessions(app: FastifyInstance): void {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (request) => {
    request.user = null;
    const token = request.cookies?.[SESSION_COOKIE];
    if (token) request.user = await loadUser(app.db, token);
  });
}
