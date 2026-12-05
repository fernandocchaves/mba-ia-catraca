// F04 — autenticação da API de parceiros (F04-AC01, C-F04-01).
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { isValidPartnerKey } from '../src/features/partner-api/auth.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const VALID = { buyerEmail: 'ana@example.com', cardNumber: '4000000000000001' };

describe('isValidPartnerKey', () => {
  it('aceita só a chave configurada', () => {
    expect(isValidPartnerKey(config.partnerApiKey)).toBe(true);
    expect(isValidPartnerKey('errada')).toBe(false);
    expect(isValidPartnerKey(`${config.partnerApiKey}x`)).toBe(false);
    expect(isValidPartnerKey('')).toBe(false);
    expect(isValidPartnerKey(undefined)).toBe(false);
    expect(isValidPartnerKey([config.partnerApiKey])).toBe(false);
  });
});

describe('401 antes de tudo (C-F04-01)', () => {
  const variants: Array<[string, Record<string, string>]> = [
    ['sem header', {}],
    ['chave errada', { 'x-api-key': 'errada' }],
    ['chave vazia', { 'x-api-key': '' }],
  ];

  for (const [label, headers] of variants) {
    it(`${label}: as três rotas respondem 401 {"error":"unauthorized"}`, async () => {
      const ev = await f.createEvent({ capacity: 2 });
      const t = await f.createTicket({ eventId: ev.id });
      const requests = [
        { method: 'GET' as const, url: '/api/partner/events' },
        { method: 'POST' as const, url: '/api/partner/events/evt_x/purchases', payload: VALID },
        { method: 'POST' as const, url: `/api/partner/events/${ev.id}/purchases`, payload: VALID },
        // corpo inválido, JSON malformado e sem corpo: 401 vence o 422
        { method: 'POST' as const, url: `/api/partner/events/${ev.id}/purchases`, payload: {} },
        {
          method: 'POST' as const,
          url: '/api/partner/events/evt_x/purchases',
          payload: 'not json',
          headers: { 'content-type': 'application/json' },
        },
        { method: 'POST' as const, url: '/api/partner/events/evt_x/purchases' },
        { method: 'GET' as const, url: '/api/partner/tickets/tkt_x' },
        { method: 'GET' as const, url: `/api/partner/tickets/${t.id}` },
        { method: 'GET' as const, url: '/api/partner/rota-inexistente' },
      ];
      for (const r of requests) {
        const res = await app.inject({ ...r, headers: { ...(r.headers ?? {}), ...headers } });
        expect(res.statusCode, `${r.method} ${r.url}`).toBe(401);
        expect(res.headers['content-type']).toContain('application/json');
        expect(res.json()).toEqual({ error: 'unauthorized' });
      }
      // Nada foi comprado.
      const { rows } = await f.testDb().query('SELECT count(*)::int AS n FROM tickets WHERE event_id = $1', [ev.id]);
      expect(rows[0].n).toBe(1);
    });
  }

  it('a chave certa passa pela autenticação', async () => {
    const res = await app.inject({ url: '/api/partner/events', headers: { 'x-api-key': config.partnerApiKey } });
    expect(res.statusCode).not.toBe(401);
  });

  it('a API não depende de sessão web: cookie de participante sem chave → 401', async () => {
    const u = await f.createUser();
    const cookie = await f.login(app, u.email);
    const res = await app.inject({ url: '/api/partner/events', headers: { cookie } });
    expect(res.statusCode).toBe(401);
  });
});
