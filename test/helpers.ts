// Helpers de teste compartilhados por todas as features.
//
// Uso típico:
//   beforeEach(resetDb);
//   const app = await buildTestApp();            // Fastify com inject(); feche com app.close()
//   const org = await createUser({ role: 'organizer' });
//   const cookie = await login(app, org.email);  // header Cookie pronto para inject()
//   const ev = await createEvent({ organizerId: org.id, status: 'published', capacity: 2 });
//   await createTicket({ eventId: ev.id, status: 'pending' });
//
// Os testes rodam contra um Postgres real (gates.sh); `fileParallelism: false` evita que
// arquivos diferentes disputem o mesmo banco.
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createPool, type Db } from '../src/db/pool.js';
import { newId, newTicketCode } from '../src/domain/ids.js';
import type { EventStatus, TicketStatus } from '../src/domain/status.js';

export const DEFAULT_PASSWORD = 'catraca123';

let pool: Db | null = null;

/** Pool do banco de teste (criado sob demanda a partir de DATABASE_URL). */
export function testDb(): Db {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL não definida: rode os testes via ./scripts/gates.sh');
    pool = createPool(url, 40);
  }
  return pool;
}

export async function closeTestDb(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    await p.end();
  }
}

/** Banco limpo: apaga todos os dados do domínio (mantém o schema). Use em beforeEach. */
export async function resetDb(): Promise<void> {
  await testDb().query('TRUNCATE users, sessions, events, tickets CASCADE');
}

/**
 * App completo (todas as features registradas) ligado ao banco de teste. Workers NÃO são
 * iniciados. Rotas auxiliares de teste podem ser adicionadas antes do primeiro `inject()`
 * (que faz o `ready()`). Feche com `app.close()` (o pool não é fechado).
 */
export async function buildTestApp(): Promise<FastifyInstance> {
  return buildApp({ db: testDb(), logger: false });
}

/** Extrai `nome=valor` de todos os Set-Cookie de uma resposta do inject(). */
export function cookieHeader(setCookie: string | string[] | undefined): string {
  const list = setCookie === undefined ? [] : Array.isArray(setCookie) ? setCookie : [setCookie];
  return list.map((c) => c.split(';')[0]).join('; ');
}

/** Corpo `application/x-www-form-urlencoded` para inject() (objeto vira JSON se passado direto). */
export function formBody(fields: Record<string, string>): { headers: Record<string, string>; payload: string } {
  return {
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(fields).toString(),
  };
}

/** Faz POST /login e devolve o header Cookie da sessão. Lança se o login falhar. */
export async function login(app: FastifyInstance, email: string, password = DEFAULT_PASSWORD): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/login', ...formBody({ email, password }) });
  const cookie = cookieHeader(res.headers['set-cookie']);
  if (res.statusCode !== 302 || !cookie.includes('catraca_session=')) {
    throw new Error(`login(${email}) falhou: ${res.statusCode}`);
  }
  return cookie;
}

// ---------- Fábricas ----------

export type TestUser = { id: string; name: string; email: string; role: 'organizer' | 'participant'; password: string };

export async function createUser(
  opts: Partial<Pick<TestUser, 'name' | 'email' | 'role' | 'password'>> = {},
): Promise<TestUser> {
  const id = newId('usr');
  const role = opts.role ?? 'participant';
  const user: TestUser = {
    id,
    role,
    name: opts.name ?? `Usuário ${id}`,
    email: (opts.email ?? `${id}@example.com`).toLowerCase(),
    password: opts.password ?? DEFAULT_PASSWORD,
  };
  await testDb().query(
    'INSERT INTO users (id, name, email, password_hash, role) VALUES ($1, $2, $3, $4, $5)',
    [user.id, user.name, user.email, await hashPassword(user.password), user.role],
  );
  return user;
}

export type TestEvent = {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
};

/** Cria evento direto no banco. Sem `organizerId`, cria um organizador novo. Padrão: publicado, lotação 10, R$ 100,00, daqui a 30 dias. */
export async function createEvent(opts: Partial<TestEvent> = {}): Promise<TestEvent> {
  const organizerId = opts.organizerId ?? (await createUser({ role: 'organizer' })).id;
  const id = opts.id ?? newId('evt');
  const ev: TestEvent = {
    id,
    organizerId,
    name: opts.name ?? `Evento ${id}`,
    startsAt: opts.startsAt ?? new Date(Date.now() + 30 * 24 * 3600_000),
    venue: opts.venue ?? 'Bar do Teste',
    capacity: opts.capacity ?? 10,
    priceCents: opts.priceCents ?? 10_000,
    status: opts.status ?? 'published',
  };
  await testDb().query(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status, published_at, cancelled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             CASE WHEN $8 IN ('published','cancelled') THEN now() END,
             CASE WHEN $8 = 'cancelled' THEN now() END)`,
    [ev.id, ev.organizerId, ev.name, ev.startsAt, ev.venue, ev.capacity, ev.priceCents, ev.status],
  );
  return ev;
}

/** Ajusta o status de um evento (ex.: simular cancelado sem depender de F06). */
export async function setEventStatus(eventId: string, status: EventStatus): Promise<void> {
  await testDb().query(
    `UPDATE events SET status = $2, updated_at = now(),
       cancelled_at = CASE WHEN $2 = 'cancelled' THEN now() ELSE cancelled_at END
     WHERE id = $1`,
    [eventId, status],
  );
}

export type TestTicket = {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  channel: 'storefront' | 'partner';
  code: string;
  status: TicketStatus;
  priceCents: number;
  gatewayOutcome: 'approved' | 'declined';
  gatewayRespondAt: Date;
  checkedInAt: Date | null;
};

/**
 * Cria ingresso direto no banco (sem passar pela compra). Padrão: `pending`, canal `partner`,
 * preço do evento, gateway aprovando daqui a 1 h. Use `checkedIn: true` para marcar check-in.
 */
export async function createTicket(
  opts: Partial<TestTicket> & { eventId: string; checkedIn?: boolean },
): Promise<TestTicket> {
  const id = opts.id ?? newId('tkt');
  let priceCents = opts.priceCents;
  if (priceCents === undefined) {
    const { rows } = await testDb().query<{ price_cents: number }>('SELECT price_cents FROM events WHERE id = $1', [opts.eventId]);
    if (!rows[0]) throw new Error(`createTicket: evento ${opts.eventId} não existe`);
    priceCents = rows[0].price_cents;
  }
  const t: TestTicket = {
    id,
    eventId: opts.eventId,
    userId: opts.userId ?? null,
    buyerEmail: opts.buyerEmail ?? `${id}@example.com`,
    channel: opts.channel ?? (opts.userId ? 'storefront' : 'partner'),
    code: opts.code ?? newTicketCode(),
    status: opts.status ?? 'pending',
    priceCents,
    gatewayOutcome: opts.gatewayOutcome ?? 'approved',
    gatewayRespondAt: opts.gatewayRespondAt ?? new Date(Date.now() + 3600_000),
    checkedInAt: opts.checkedInAt ?? (opts.checkedIn ? new Date() : null),
  };
  await testDb().query(
    `INSERT INTO tickets (id, event_id, user_id, buyer_email, channel, code, status, price_cents,
                          card_last4, gateway_outcome, gateway_respond_at, checked_in_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '0001', $9, $10, $11)`,
    [t.id, t.eventId, t.userId, t.buyerEmail, t.channel, t.code, t.status, t.priceCents,
     t.gatewayOutcome, t.gatewayRespondAt, t.checkedInAt],
  );
  return t;
}
