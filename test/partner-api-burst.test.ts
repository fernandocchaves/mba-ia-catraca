// F04 — rajada HTTP (F04-AC06, R07; C-F04-13/14): 30 POSTs simultâneos em evento de lotação 5
// → exatamente 5 × 202 e 25 × 409, sem 500, em rodadas com eventos novos.
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { config } from '../src/config.js';
import { createPool } from '../src/db/pool.js';
import { getSeatCounts } from '../src/domain/seats.js';
import * as f from './helpers.js';

let app: FastifyInstance;
beforeAll(async () => {
  app = await f.buildTestApp();
});
afterAll(() => app.close());
beforeEach(f.resetDb);

const KEY = { 'x-api-key': config.partnerApiKey };

describe('rajada de compras pela API', () => {
  for (const round of [1, 2, 3]) {
    it(`rodada ${round}: 30 simultâneas em lotação 5 → 5 × 202 e 25 × 409`, async () => {
      const ev = await f.createEvent({ capacity: 5 });
      const responses = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          app.inject({
            method: 'POST',
            url: `/api/partner/events/${ev.id}/purchases`,
            headers: KEY,
            payload: { buyerEmail: `carga${i}@example.com`, cardNumber: '4000000000000001' },
          }),
        ),
      );
      const codes = responses.map((r) => r.statusCode);
      expect(codes.filter((c) => c === 202)).toHaveLength(5);
      expect(codes.filter((c) => c === 409)).toHaveLength(25);
      for (const r of responses.filter((x) => x.statusCode === 409)) expect(r.json()).toEqual({ error: 'sold_out' });

      const ids = responses.filter((r) => r.statusCode === 202).map((r) => (r.json() as { ticketId: string }).ticketId);
      expect(new Set(ids).size).toBe(5);
      const { rows } = await f.testDb().query(
        "SELECT count(*)::int AS n FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')",
        [ev.id],
      );
      expect(rows[0].n).toBe(5);
      expect((await getSeatCounts(f.testDb(), ev.id))!.available).toBe(0);
    });
  }

  it('rajada com pool de 20 conexões (o do produto) não gera 500', async () => {
    const db = createPool(process.env.DATABASE_URL!, 20);
    const prodLike = await buildApp({ db });
    try {
      const ev = await f.createEvent({ capacity: 5 });
      const responses = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          prodLike.inject({
            method: 'POST',
            url: `/api/partner/events/${ev.id}/purchases`,
            headers: KEY,
            payload: { buyerEmail: `pool${i}@example.com`, cardNumber: '4000000000000001' },
          }),
        ),
      );
      const codes = responses.map((r) => r.statusCode);
      expect(codes.filter((c) => c === 202)).toHaveLength(5);
      expect(codes.filter((c) => c === 409)).toHaveLength(25);
    } finally {
      await prodLike.close();
      await db.end();
    }
  });
});
