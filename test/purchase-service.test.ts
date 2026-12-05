import { beforeEach, describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { createPool } from '../src/db/pool.js';
import { getSeatCounts } from '../src/domain/seats.js';
import { updateEvent } from '../src/features/events/index.js';
import { findTicketByCode, getTicketById, listTicketsByUser, purchaseTicket, type PurchaseInput } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const CARD = '4000000000000001';
const buy = (eventId: string, over: Partial<PurchaseInput> = {}) =>
  purchaseTicket(f.testDb(), { eventId, buyer: { userId: null, email: 'ana@example.com' }, cardNumber: CARD, channel: 'partner', ...over });
const ticketCount = async (eventId?: string) =>
  (await f.testDb().query('SELECT count(*)::int AS n FROM tickets WHERE $1::text IS NULL OR event_id = $1', [eventId ?? null])).rows[0].n as number;
const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));

describe('purchaseTicket (P-F03-1)', () => {
  it('cria ingresso pending com preço do evento, código de 8 caracteres, card_last4 e resposta agendada', async () => {
    const user = await f.createUser();
    const ev = await f.createEvent({ priceCents: 12_345 });
    const now = new Date();
    const r = await buy(ev.id, { buyer: { userId: user.id, email: user.email }, channel: 'storefront' }, );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.ticket).toMatchObject({
      eventId: ev.id, userId: user.id, buyerEmail: user.email, channel: 'storefront', status: 'pending',
      priceCents: 12_345, cardLast4: '0001', gatewayOutcome: 'approved', checkedInAt: null, gatewayRespondedAt: null,
    });
    expect(r.ticket.id).toMatch(/^tkt_[a-z2-7]{10}$/);
    expect(r.ticket.code).toMatch(/^[A-Z2-9]{8}$/);
    expect(r.ticket.gatewayRespondAt.getTime()).toBeGreaterThanOrEqual(now.getTime() - 1000);
    expect(r.ticket.gatewayRespondAt.getTime()).toBeLessThanOrEqual(now.getTime() + 5_000);
    // o número completo do cartão não é guardado
    const { rows } = await f.testDb().query('SELECT row_to_json(t)::text AS j FROM tickets t');
    expect(rows[0].j).not.toContain(CARD);
  });

  it('outcome por final: 0002 → declined agendado, 0003 → approved em 30–40 s × scale', async () => {
    const ev = await f.createEvent();
    const now = new Date();
    const d = await purchaseTicket(f.testDb(), { eventId: ev.id, buyer: { userId: null, email: 'a@b.co' }, cardNumber: '4000000000000002', channel: 'partner' }, now);
    expect(d.ok && d.ticket.gatewayOutcome).toBe('declined');
    const s = await purchaseTicket(f.testDb(), { eventId: ev.id, buyer: { userId: null, email: 'a@b.co' }, cardNumber: '4000000000000003', channel: 'partner' }, now);
    expect(s.ok && s.ticket.gatewayOutcome).toBe('approved');
  });

  it('C-F03-06: invalid_card não cria ingresso (nem consulta o evento)', async () => {
    const ev = await f.createEvent();
    for (const cardNumber of ['123', '4000 0000 0000 0001', '40000000000000011', '', 'abcdabcdabcdabcd']) {
      expect(await buy(ev.id, { cardNumber })).toEqual({ ok: false, error: 'invalid_card' });
    }
    expect(await buy('evt_inexistente', { cardNumber: '1' })).toEqual({ ok: false, error: 'invalid_card' });
    expect(await ticketCount()).toBe(0);
  });

  it('rascunho, cancelado ou inexistente → event_not_available, nada criado', async () => {
    const draft = await f.createEvent({ status: 'draft' });
    const cancelled = await f.createEvent({ status: 'cancelled' });
    expect(await buy(draft.id)).toEqual({ ok: false, error: 'event_not_available' });
    expect(await buy(cancelled.id)).toEqual({ ok: false, error: 'event_not_available' });
    expect(await buy('evt_naoexiste')).toEqual({ ok: false, error: 'event_not_available' });
    expect(await ticketCount()).toBe(0);
  });

  it('sem vaga → sold_out; pendentes e confirmados ocupam, recusados não', async () => {
    const ev = await f.createEvent({ capacity: 3 });
    await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    await f.createTicket({ eventId: ev.id, status: 'declined' });
    expect((await buy(ev.id)).ok).toBe(true);
    expect((await buy(ev.id)).ok).toBe(true);
    expect(await buy(ev.id)).toEqual({ ok: false, error: 'sold_out' });
    expect((await getSeatCounts(f.testDb(), ev.id))!.occupied).toBe(3);
  });

  it('C-F03-14: preço congelado na compra; mudança de preço (F02) vale só para as seguintes', async () => {
    const ev = await f.createEvent({ capacity: 3, priceCents: 10_000 });
    const first = await buy(ev.id);
    const upd = await updateEvent(f.testDb(), ev.organizerId, ev.id, { name: ev.name, startsAt: FUT, venue: ev.venue, capacity: '3', price: '150,00' });
    expect(upd.ok).toBe(true);
    const second = await buy(ev.id);
    const { rows } = await f.testDb().query('SELECT price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at', [ev.id]);
    expect(rows.map((r) => r.price_cents)).toEqual([10_000, 15_000]);
    expect(first.ok && first.ticket.priceCents).toBe(10_000);
    expect(second.ok && second.ticket.priceCents).toBe(15_000);
  });

  it('C-F03-13: código repetido gera outro (UNIQUE em code, retry em SAVEPOINT)', async () => {
    const ev = await f.createEvent({ capacity: 50 });
    const codes = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const r = await buy(ev.id);
      expect(r.ok).toBe(true);
      if (r.ok) codes.add(r.ticket.code);
    }
    expect(codes.size).toBe(30);
    const { rows } = await f.testDb().query(
      `SELECT pg_get_constraintdef(c.oid) AS def FROM pg_constraint c WHERE c.conrelid = 'tickets'::regclass AND c.contype = 'u'`,
    );
    expect(rows.map((r) => r.def)).toContain('UNIQUE (code)');
  });
});

describe('repositório de ingressos (P-F03-3)', () => {
  it('getTicketById, findTicketByCode (normaliza) e listTicketsByUser (mais recentes primeiro, só do usuário)', async () => {
    const u = await f.createUser();
    const other = await f.createUser();
    const ev1 = await f.createEvent({ name: 'Primeiro' });
    const ev2 = await f.createEvent({ name: 'Segundo' });
    const a = await buy(ev1.id, { buyer: { userId: u.id, email: u.email }, channel: 'storefront' });
    const b = await buy(ev2.id, { buyer: { userId: u.id, email: u.email }, channel: 'storefront' });
    await buy(ev1.id, { buyer: { userId: other.id, email: other.email }, channel: 'storefront' });
    await buy(ev1.id); // parceiro
    if (!a.ok || !b.ok) throw new Error('compra falhou');

    expect(await getTicketById(f.testDb(), a.ticket.id)).toEqual(a.ticket);
    expect(await getTicketById(f.testDb(), 'tkt_nada')).toBeNull();
    expect((await findTicketByCode(f.testDb(), `  ${a.ticket.code.toLowerCase()} `))?.id).toBe(a.ticket.id);
    expect(await findTicketByCode(f.testDb(), 'ZZZZZZZZ')).toBeNull();
    expect(await findTicketByCode(f.testDb(), '   ')).toBeNull();

    const mine = await listTicketsByUser(f.testDb(), u.id);
    expect(mine.map((t) => t.id)).toEqual([b.ticket.id, a.ticket.id]);
    expect(mine[0]).toMatchObject({ eventName: 'Segundo', status: 'pending' });
    expect(mine[0]!.eventStartsAt).toBeInstanceOf(Date);
  });
});

describe('concorrência (R07, F03-AC06)', () => {
  it('C-F03-10: rajada — 5 eventos novos de lotação 5 × 30 compras simultâneas → exatamente 5 ok / 25 sold_out', async () => {
    // Pool com o tamanho de produção (createPool padrão, max 20): as 30 compras esperam na fila do
    // pool/lock sem erro de conexão.
    const prodPool = createPool(process.env.DATABASE_URL!);
    try {
    for (let round = 1; round <= 5; round++) {
      const ev = await f.createEvent({ capacity: 5, name: `Rajada ${round}` });
      const results = await Promise.all(
        Array.from({ length: 30 }, (_, i) =>
          purchaseTicket(prodPool, {
            eventId: ev.id, channel: 'partner', buyer: { userId: null, email: `r${round}-${i}@example.com` },
            cardNumber: `40000000000000${String((i % 4) + 1).padStart(2, '0')}`,
          }),
        ),
      );
      const ok = results.filter((r) => r.ok).length;
      const soldOut = results.filter((r) => !r.ok && r.error === 'sold_out').length;
      expect({ round, ok, soldOut }).toEqual({ round, ok: 5, soldOut: 25 });
      expect(await ticketCount(ev.id)).toBe(5);
      expect(await getSeatCounts(f.testDb(), ev.id)).toEqual({ capacity: 5, occupied: 5, available: 0 });
    }
    } finally {
      await prodPool.end();
    }
  });

  it('corrida entre redução de lotação (updateEvent, F02) e compras nunca deixa ocupadas > lotação', async () => {
    for (let round = 0; round < 5; round++) {
      const ev = await f.createEvent({ capacity: 6 });
      const form = (capacity: string) => ({ name: ev.name, startsAt: FUT, venue: ev.venue, capacity, price: '100,00' });
      const ops: Promise<unknown>[] = [];
      for (let i = 0; i < 20; i++) {
        ops.push(buy(ev.id, { buyer: { userId: null, email: `c${i}@example.com` } }));
        if (i === 2 || i === 7) ops.push(updateEvent(f.testDb(), ev.organizerId, ev.id, form(i === 2 ? '3' : '2')));
      }
      await Promise.all(ops);
      const seats = (await getSeatCounts(f.testDb(), ev.id))!;
      expect(seats.occupied).toBeLessThanOrEqual(seats.capacity);
      expect(seats.occupied).toBeGreaterThan(0);
    }
  });
});
