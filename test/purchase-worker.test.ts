import { beforeEach, describe, expect, it } from 'vitest';
import { getSeatCounts } from '../src/domain/seats.js';
import { workers } from '../src/features/index.js';
import { gatewayWorker, getTicketById, processDueResponses, purchaseTicket } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const past = () => new Date(Date.now() - 1000);
const status = async (id: string) => (await getTicketById(f.testDb(), id))!.status;

describe('worker do gateway (P-F03-2, C-F03-11)', () => {
  it('approved → confirmed; declined → declined e libera a vaga (R08)', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const ok = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'approved', gatewayRespondAt: past() });
    const no = await f.createTicket({ eventId: ev.id, gatewayOutcome: 'declined', gatewayRespondAt: past() });
    expect((await getSeatCounts(f.testDb(), ev.id))!.available).toBe(0);
    expect(await processDueResponses(f.testDb())).toBe(2);
    expect(await status(ok.id)).toBe('confirmed');
    expect(await status(no.id)).toBe('declined');
    expect((await getTicketById(f.testDb(), ok.id))!.gatewayRespondedAt).toBeInstanceOf(Date);
    expect((await getSeatCounts(f.testDb(), ev.id))!.available).toBe(1);
    expect(await processDueResponses(f.testDb())).toBe(0); // idempotente
  });

  it('só aplica respostas vencidas (gateway_respond_at <= now)', async () => {
    const ev = await f.createEvent();
    const later = await f.createTicket({ eventId: ev.id, gatewayRespondAt: new Date(Date.now() + 60_000) });
    expect(await processDueResponses(f.testDb())).toBe(0);
    expect(await status(later.id)).toBe('pending');
    expect(await processDueResponses(f.testDb(), new Date(Date.now() + 61_000))).toBe(1);
    expect(await status(later.id)).toBe('confirmed');
  });

  it('ingresso pending de evento cancelado continua pending (F06 o cancela)', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayRespondAt: past() });
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await processDueResponses(f.testDb())).toBe(0);
    expect(await status(t.id)).toBe('pending');
  });

  it('nunca sai de declined/cancelled/refunded/confirmed', async () => {
    const ev = await f.createEvent();
    const ids = [];
    for (const s of ['cancelled', 'refunded', 'declined', 'confirmed'] as const) {
      const outcome = s === 'confirmed' || s === 'declined' ? (s === 'confirmed' ? 'declined' : 'approved') : 'approved';
      ids.push([s, (await f.createTicket({ eventId: ev.id, status: s, gatewayOutcome: outcome, gatewayRespondAt: past() })).id] as const);
    }
    expect(await processDueResponses(f.testDb())).toBe(0);
    for (const [s, id] of ids) expect(await status(id)).toBe(s);
  });

  it('compra real: 0001 confirma e 0002 recusa quando a resposta vence (≤ 5 s com scale ≤ 1)', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    const buyer = { userId: null, email: 'a@example.com' };
    const a = await purchaseTicket(f.testDb(), { eventId: ev.id, buyer, cardNumber: '4000000000000001', channel: 'partner' });
    const d = await purchaseTicket(f.testDb(), { eventId: ev.id, buyer, cardNumber: '4000000000000002', channel: 'partner' });
    if (!a.ok || !d.ok) throw new Error('compra falhou');
    await processDueResponses(f.testDb(), new Date(Date.now() + 5_001));
    expect(await status(a.ticket.id)).toBe('confirmed');
    expect(await status(d.ticket.id)).toBe('declined');
    expect((await getSeatCounts(f.testDb(), ev.id))!.available).toBe(1);
  });

  it('está registrado em `workers` e o laço aplica as respostas sozinho; stop encerra o laço', async () => {
    expect(workers).toContain(gatewayWorker);
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, gatewayRespondAt: past() });
    const log = { info: () => {}, warn: () => {} } as unknown as Parameters<typeof gatewayWorker.start>[0]['log'];
    const stop = gatewayWorker.start({ db: f.testDb(), log });
    try {
      for (let i = 0; i < 40 && (await status(t.id)) === 'pending'; i++) await new Promise((r) => setTimeout(r, 50));
      expect(await status(t.id)).toBe('confirmed');
    } finally {
      await stop();
    }
  });
});
