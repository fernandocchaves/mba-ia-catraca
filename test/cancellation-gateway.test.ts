// F06 × worker do gateway (F03): resposta tardia e corrida (F06-AC03, X-F03-F06-2, C-F06-08).
import { beforeEach, describe, expect, it } from 'vitest';
import { getSeatCounts } from '../src/domain/seats.js';
import { cancelEvent } from '../src/features/cancellation/service.js';
import { getTicketById, processDueResponses, purchaseTicket } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const db = () => f.testDb();
const past = () => new Date(Date.now() - 1000);
const status = async (id: string) => (await getTicketById(db(), id))!.status;
const statusesOf = async (eventId: string) =>
  (await db().query<{ status: string }>('SELECT status FROM tickets WHERE event_id = $1', [eventId])).rows.map((r) => r.status);

/** Espera até `n` backends estarem bloqueados esperando lock (pg_stat_activity). */
async function waitForLockWaiters(n: number, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  for (;;) {
    const { rows } = await db().query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );
    if (rows[0]!.n >= n) return;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout esperando ${n} backend(s) em lock`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe('resposta tardia do gateway (F06-AC03, X-F03-F06-2)', () => {
  it('pendente aprovado com resposta vencida depois do cancelamento continua cancelled', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'approved', gatewayRespondAt: new Date(Date.now() + 60_000) });
    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: true, refunded: 0, cancelled: 1 });
    // A resposta "chega" depois: vencida agora e muito depois.
    await db().query(`UPDATE tickets SET gateway_respond_at = now() - interval '1 second' WHERE id = $1`, [t.id]);
    expect(await processDueResponses(db())).toBe(0);
    expect(await processDueResponses(db(), new Date(Date.now() + 3600_000))).toBe(0);
    expect(await status(t.id)).toBe('cancelled');
    expect((await getSeatCounts(db(), ev.id))!.available).toBe(0);
  });

  it('pendente recusado com resposta tardia continua cancelled', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'declined', gatewayRespondAt: past() });
    await cancelEvent(db(), ev.organizerId, ev.id);
    expect(await processDueResponses(db())).toBe(0);
    expect(await status(t.id)).toBe('cancelled');
  });

  it('refunded com outcome declined (resposta tardia) continua refunded', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', gatewayOutcome: 'declined', gatewayRespondAt: past() });
    await cancelEvent(db(), ev.organizerId, ev.id);
    expect(await status(t.id)).toBe('refunded');
    expect(await processDueResponses(db(), new Date(Date.now() + 3600_000))).toBe(0);
    expect(await status(t.id)).toBe('refunded');
  });

  it('compra real com cartão 0003 (aprova em 30–40 s): cancelado e, 45 s depois, continua cancelled', async () => {
    const ev = await f.createEvent({ capacity: 5 });
    const buyer = await f.createUser();
    const fast = await purchaseTicket(db(), { eventId: ev.id, buyer: { userId: buyer.id, email: buyer.email }, cardNumber: '4000000000000001', channel: 'storefront' });
    const slow = await purchaseTicket(db(), { eventId: ev.id, buyer: { userId: buyer.id, email: buyer.email }, cardNumber: '4000000000000003', channel: 'storefront' });
    if (!fast.ok || !slow.ok) throw new Error('compra falhou');
    // Os gates rodam com GATEWAY_DELAY_SCALE=0; fixa os tempos do modo padrão (escala 1):
    // T6 (0001) já respondeu; T5 (0003) responde em 35 s (faixa 30–40 s).
    await db().query(`UPDATE tickets SET gateway_respond_at = now() - interval '1 second' WHERE id = $1`, [fast.ticket.id]);
    await db().query(`UPDATE tickets SET gateway_respond_at = now() + interval '35 seconds' WHERE id = $1`, [slow.ticket.id]);
    expect((await getTicketById(db(), slow.ticket.id))!.gatewayOutcome).toBe('approved');
    await processDueResponses(db());
    expect(await status(fast.ticket.id)).toBe('confirmed');
    expect(await status(slow.ticket.id)).toBe('pending');

    expect(await cancelEvent(db(), ev.organizerId, ev.id)).toEqual({ ok: true, refunded: 1, cancelled: 1 });
    // 45 s depois da compra: a resposta (aprovada) de 0003 já venceu e é ignorada.
    expect(await processDueResponses(db(), new Date(Date.now() + 45_000))).toBe(0);
    expect(await status(slow.ticket.id)).toBe('cancelled');
    expect(await status(fast.ticket.id)).toBe('refunded');
  });
});

describe('corrida cancelamento × processDueResponses (F06-AC03, X-F03-F06-2)', () => {
  it('em paralelo, repetido 25 vezes: nenhum ingresso termina pending/confirmed em evento cancelado', async () => {
    for (let round = 0; round < 25; round++) {
      const ev = await f.createEvent({ capacity: 20 });
      for (let i = 0; i < 12; i++) {
        await f.createTicket({
          eventId: ev.id,
          status: i % 4 === 0 ? 'confirmed' : 'pending',
          gatewayOutcome: i % 3 === 0 ? 'declined' : 'approved',
          gatewayRespondAt: past(),
        });
      }
      const [result] = await Promise.all([
        cancelEvent(db(), ev.organizerId, ev.id),
        processDueResponses(db()),
        processDueResponses(db()),
      ]);
      // Respostas "tardias" depois do cancelamento também não mudam nada.
      await processDueResponses(db(), new Date(Date.now() + 3600_000));
      expect(result.ok).toBe(true);
      const statuses = await statusesOf(ev.id);
      expect(statuses).toHaveLength(12);
      expect(statuses.filter((s) => s === 'pending' || s === 'confirmed')).toEqual([]);
      if (result.ok) {
        expect(statuses.filter((s) => s === 'refunded')).toHaveLength(result.refunded);
        expect(statuses.filter((s) => s === 'cancelled')).toHaveLength(result.cancelled);
      }
      expect((await getSeatCounts(db(), ev.id))!.available).toBe(0);
    }
  });

  it('worker confirma primeiro (transação aberta): cancelamento espera e estorna o recém-confirmado', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'approved', gatewayRespondAt: past() });
    const worker = await db().connect();
    try {
      await worker.query('BEGIN');
      expect(await processDueResponses(worker)).toBe(1); // confirmado, ainda sem commit
      const cancelling = cancelEvent(db(), ev.organizerId, ev.id);
      await waitForLockWaiters(1); // o UPDATE de tickets do cancelamento espera a linha
      await worker.query('COMMIT');
      expect(await cancelling).toEqual({ ok: true, refunded: 1, cancelled: 0 });
    } finally {
      worker.release();
    }
    expect(await status(t.id)).toBe('refunded');
  });

  it('worker com snapshot de evento publicado que espera o cancelamento: não sobrescreve cancelled', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'approved', gatewayRespondAt: past() });
    const holder = await db().connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT id FROM tickets WHERE id = $1 FOR UPDATE', [t.id]);
      const cancelling = cancelEvent(db(), ev.organizerId, ev.id); // evento já atualizado, espera o ticket
      await waitForLockWaiters(1);
      const working = processDueResponses(db()); // vê o evento ainda publicado; espera o ticket
      await waitForLockWaiters(2);
      await holder.query('COMMIT');
      const [cancelResult, changed] = await Promise.all([cancelling, working]);
      expect(cancelResult.ok).toBe(true);
      expect(changed).toBe(0);
    } finally {
      holder.release();
    }
    expect(await status(t.id)).toBe('cancelled');
    expect(await processDueResponses(db())).toBe(0);
    expect(await status(t.id)).toBe('cancelled');
  });
});
