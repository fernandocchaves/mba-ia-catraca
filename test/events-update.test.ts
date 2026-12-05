import { beforeEach, describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { publishEvent, updateEvent } from '../src/features/events/repository.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const FUT = toDateTimeLocalValue(new Date(Date.now() + 30 * 86400_000));
const PAST = toDateTimeLocalValue(new Date(Date.now() - 86400_000));
const form = (over: Record<string, string> = {}) => ({ name: 'Jazz', startsAt: FUT, venue: 'Porão', capacity: '2', price: '100,00', ...over });

async function eventRow(id: string) {
  const { rows } = await f.testDb().query('SELECT name, capacity, price_cents, status, starts_at FROM events WHERE id = $1', [id]);
  return rows[0];
}

describe('updateEvent (R01, R03, R11)', () => {
  it('C-F02-08: com 2 tickets pending, lotação 1 é rejeitada e 3 aceita; preço novo não altera tickets existentes', async () => {
    const ev = await f.createEvent({ capacity: 2, priceCents: 10_000 });
    const t1 = await f.createTicket({ eventId: ev.id, status: 'pending' });
    const t2 = await f.createTicket({ eventId: ev.id, status: 'pending' });
    await f.createTicket({ eventId: ev.id, status: 'declined' }); // não ocupa vaga

    const rejected = await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ capacity: '1' }));
    expect(rejected).toEqual({
      ok: false,
      reason: 'capacity_below_occupied',
      errors: ['A lotação não pode ser menor que as vagas ocupadas (2)'],
    });
    expect((await eventRow(ev.id)).capacity).toBe(2);

    const ok = await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ capacity: '3', price: '150,00' }));
    expect(ok.ok && ok.event).toMatchObject({ capacity: 3, priceCents: 15_000 });
    const { rows } = await f.testDb().query('SELECT id, price_cents FROM tickets WHERE id = ANY($1) ORDER BY id', [[t1.id, t2.id]]);
    expect(rows.map((r) => r.price_cents)).toEqual([10_000, 10_000]);
    // lotação igual às ocupadas é aceita
    expect((await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ capacity: '2' }))).ok).toBe(true);
  });

  it('confirmados também contam como ocupados (seats de F01)', async () => {
    const ev = await f.createEvent({ capacity: 5 });
    for (const status of ['confirmed', 'confirmed', 'pending', 'refunded', 'cancelled'] as const) {
      await f.createTicket({ eventId: ev.id, status });
    }
    const r = await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ capacity: '2' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toEqual(['A lotação não pode ser menor que as vagas ocupadas (3)']);
  });

  it('a contagem de vagas é feita depois do lock da linha do evento (serializa com a compra)', async () => {
    const ev = await f.createEvent({ capacity: 2 });
    await f.createTicket({ eventId: ev.id, status: 'pending' });
    // Simula uma compra concorrente: trava o evento, insere um ingresso e só então confirma.
    const buyer = await f.testDb().connect();
    try {
      await buyer.query('BEGIN');
      await buyer.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [ev.id]);
      await buyer.query(
        `INSERT INTO tickets (id, event_id, buyer_email, channel, code, status, price_cents, card_last4, gateway_outcome, gateway_respond_at)
         VALUES ('tkt_concorrente', $1, 'x@example.com', 'partner', 'CONCORR1', 'pending', 10000, '0001', 'approved', now())`,
        [ev.id],
      );
      const pending = updateEvent(f.testDb(), ev.organizerId, ev.id, form({ capacity: '1' }));
      await new Promise((r) => setTimeout(r, 150));
      await buyer.query('COMMIT');
      const r = await pending;
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors).toEqual(['A lotação não pode ser menor que as vagas ocupadas (2)']);
    } finally {
      buyer.release();
    }
  });

  it('data no passado rejeitada ao editar; nada muda', async () => {
    const ev = await f.createEvent();
    const r = await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ startsAt: PAST, name: 'Outro' }));
    expect(r).toEqual({ ok: false, reason: 'invalid', errors: ['A data de início precisa estar no futuro'] });
    expect((await eventRow(ev.id)).name).toBe(ev.name);
  });

  it('evento de outro organizador ou inexistente → not_found sem alteração', async () => {
    const ev = await f.createEvent();
    const other = await f.createUser({ role: 'organizer' });
    expect(await updateEvent(f.testDb(), other.id, ev.id, form({ name: 'Hack' }))).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await publishEvent(f.testDb(), other.id, ev.id)).toMatchObject({ ok: false, reason: 'not_found' });
    expect(await updateEvent(f.testDb(), other.id, 'evt_nada', form())).toMatchObject({ ok: false, reason: 'not_found' });
    expect((await eventRow(ev.id)).name).toBe(ev.name);
  });

  it('evento cancelado: edição e republicação rejeitadas', async () => {
    const ev = await f.createEvent({ status: 'cancelled' });
    expect(await updateEvent(f.testDb(), ev.organizerId, ev.id, form({ name: 'Novo' }))).toEqual({
      ok: false,
      reason: 'cancelled',
      errors: ['Evento cancelado não pode ser editado'],
    });
    expect(await publishEvent(f.testDb(), ev.organizerId, ev.id)).toEqual({
      ok: false,
      reason: 'cancelled',
      errors: ['Evento cancelado não pode ser republicado'],
    });
    expect(await eventRow(ev.id)).toMatchObject({ name: ev.name, status: 'cancelled' });
  });
});

describe('publishEvent (R02)', () => {
  it('rascunho → publicado com published_at; segunda vez é idempotente', async () => {
    const ev = await f.createEvent({ status: 'draft' });
    const first = await publishEvent(f.testDb(), ev.organizerId, ev.id);
    expect(first.ok && first.alreadyPublished).toBe(false);
    expect(first.ok && first.event.status).toBe('published');
    expect(first.ok && first.event.publishedAt).toBeInstanceOf(Date);
    const second = await publishEvent(f.testDb(), ev.organizerId, ev.id);
    expect(second.ok && second.alreadyPublished).toBe(true);
  });
});
