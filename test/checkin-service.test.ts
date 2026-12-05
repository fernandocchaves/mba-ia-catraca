import { beforeEach, describe, expect, it } from 'vitest';
import { CHECKIN_MESSAGES, checkIn } from '../src/features/checkin/service.js';
import { processDueResponses, purchaseTicket } from '../src/features/purchase/index.js';
import * as f from './helpers.js';

beforeEach(f.resetDb);

const db = () => f.testDb();
const ticketState = async (code: string) =>
  (await f.testDb().query('SELECT status, checked_in_at FROM tickets WHERE code = $1', [code])).rows[0] as {
    status: string;
    checked_in_at: Date | null;
  };

describe('CHECKIN_MESSAGES (R10)', () => {
  it('mensagens exatas do brief', () => {
    expect(CHECKIN_MESSAGES).toEqual({
      invalid: 'Ingresso inválido para este evento',
      cancelled: 'Evento cancelado',
      notConfirmed: 'Ingresso não confirmado',
      alreadyUsed: 'Ingresso já utilizado',
      ok: 'Entrada liberada',
    });
  });
});

describe('checkIn — as 5 situações (C-F05-12, F05-AC01)', () => {
  it('confirmado sem check-in → Entrada liberada; marca checked_in_at sem mudar o status', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect(await checkIn(db(), ev.id, t.code)).toBe('ok');
    const s = await ticketState(t.code);
    expect(s.status).toBe('confirmed');
    expect(s.checked_in_at).toBeInstanceOf(Date);
  });

  it('segundo check-in do mesmo código → Ingresso já utilizado', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect(await checkIn(db(), ev.id, t.code)).toBe('ok');
    const first = (await ticketState(t.code)).checked_in_at;
    expect(await checkIn(db(), ev.id, t.code)).toBe('alreadyUsed');
    expect((await ticketState(t.code)).checked_in_at).toEqual(first);
  });

  it('confirmado com check-in prévio → Ingresso já utilizado', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    expect(await checkIn(db(), ev.id, t.code)).toBe('alreadyUsed');
  });

  it.each(['pending', 'declined', 'cancelled', 'refunded'] as const)('ingresso %s → Ingresso não confirmado, nada muda', async (status) => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status });
    expect(await checkIn(db(), ev.id, t.code)).toBe('notConfirmed');
    expect(await ticketState(t.code)).toEqual({ status, checked_in_at: null });
  });

  it('código inexistente, vazio ou só espaços → Ingresso inválido para este evento', async () => {
    const ev = await f.createEvent();
    await f.createTicket({ eventId: ev.id, status: 'confirmed', code: 'ABCDEFGH' });
    for (const code of ['ZZZZZZZZ', '', '   ', 'ABCDEFG']) expect(await checkIn(db(), ev.id, code)).toBe('invalid');
  });

  it('código de outro evento → Ingresso inválido para este evento, ingresso não muda', async () => {
    const ev = await f.createEvent();
    const other = await f.createEvent();
    const t = await f.createTicket({ eventId: other.id, status: 'confirmed' });
    expect(await checkIn(db(), ev.id, t.code)).toBe('invalid');
    expect((await ticketState(t.code)).checked_in_at).toBeNull();
  });

  it('código em minúsculas e com espaços nas pontas é normalizado', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    expect(await checkIn(db(), ev.id, `  ${t.code.toLowerCase()}  `)).toBe('ok');
    expect(await checkIn(db(), ev.id, ` ${t.code.toLowerCase()}`)).toBe('alreadyUsed');
  });
});

describe('checkIn — precedência (primeira situação verdadeira vence)', () => {
  it('evento cancelado + código de outro evento → inválido (1 vence 2)', async () => {
    const ev = await f.createEvent();
    const other = await f.createEvent();
    const t = await f.createTicket({ eventId: other.id, status: 'confirmed' });
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await checkIn(db(), ev.id, t.code)).toBe('invalid');
    expect(await checkIn(db(), ev.id, 'ZZZZZZZZ')).toBe('invalid');
  });

  it('evento cancelado + ingresso pendente → Evento cancelado (2 vence 3)', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'pending' });
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await checkIn(db(), ev.id, t.code)).toBe('cancelled');
  });

  it('evento cancelado + ingresso confirmado já usado → Evento cancelado (2 vence 4)', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed', checkedIn: true });
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await checkIn(db(), ev.id, t.code)).toBe('cancelled');
  });

  it('evento cancelado + ingresso confirmado sem check-in → Evento cancelado e nada muda', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'confirmed' });
    await f.setEventStatus(ev.id, 'cancelled');
    expect(await checkIn(db(), ev.id, t.code)).toBe('cancelled');
    expect((await ticketState(t.code)).checked_in_at).toBeNull();
  });

  it('não confirmado com check-in (estado artificial) → Ingresso não confirmado (3 vence 4)', async () => {
    const ev = await f.createEvent();
    const t = await f.createTicket({ eventId: ev.id, status: 'refunded', checkedIn: true });
    expect(await checkIn(db(), ev.id, t.code)).toBe('notConfirmed');
  });
});

describe('checkIn — ingressos de qualquer canal (X-F03-F05-1)', () => {
  it('compra real (vitrine e parceiro) via purchaseTicket + gateway: pendente → não confirmado; confirmado → liberada', async () => {
    const user = await f.createUser();
    const ev = await f.createEvent();
    const store = await purchaseTicket(db(), { eventId: ev.id, buyer: { userId: user.id, email: user.email }, cardNumber: '4000000000000001', channel: 'storefront' });
    const partner = await purchaseTicket(db(), { eventId: ev.id, buyer: { userId: null, email: 'ana@example.com' }, cardNumber: '4000000000000001', channel: 'partner' });
    if (!store.ok || !partner.ok) throw new Error('compra falhou');
    expect(await checkIn(db(), ev.id, store.ticket.code)).toBe('notConfirmed');
    expect(await checkIn(db(), ev.id, partner.ticket.code)).toBe('notConfirmed');
    await processDueResponses(db(), new Date(Date.now() + 3600_000));
    expect(await checkIn(db(), ev.id, store.ticket.code)).toBe('ok');
    expect(await checkIn(db(), ev.id, partner.ticket.code)).toBe('ok');
    expect(await checkIn(db(), ev.id, partner.ticket.code)).toBe('alreadyUsed');
  });
});
