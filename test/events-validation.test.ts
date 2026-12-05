import { describe, expect, it } from 'vitest';
import { toDateTimeLocalValue } from '../src/domain/dates.js';
import { MSG, validateEventInput } from '../src/features/events/validation.js';

const now = new Date('2026-12-05T15:00:00-03:00');
const valid = { name: ' Jazz ', startsAt: '2027-01-10T21:00', venue: ' Porão ', capacity: '2', price: '100,00' };

describe('validateEventInput (R01)', () => {
  it('aceita entrada válida e normaliza', () => {
    const r = validateEventInput(valid, now);
    expect(r).toEqual({
      ok: true,
      value: { name: 'Jazz', startsAt: new Date('2027-01-10T21:00:00-03:00'), venue: 'Porão', capacity: 2, priceCents: 10_000 },
    });
  });

  it('nome e local obrigatórios e até 200 caracteres', () => {
    const r = validateEventInput({ ...valid, name: '   ', venue: '' }, now);
    expect(r).toEqual({ ok: false, errors: [MSG.nameRequired, MSG.venueRequired] });
    const long = 'x'.repeat(201);
    expect(validateEventInput({ ...valid, name: long, venue: long }, now)).toEqual({
      ok: false,
      errors: [MSG.nameTooLong, MSG.venueTooLong],
    });
    expect(validateEventInput({ ...valid, name: 'x'.repeat(200) }, now).ok).toBe(true);
  });

  it('data: borda agora / ±1 min, vazia e inválida', () => {
    const at = (ms: number) => toDateTimeLocalValue(new Date(now.getTime() + ms));
    const msg = 'A data de início precisa estar no futuro';
    expect(MSG.startsAtFuture).toBe(msg);
    expect(validateEventInput({ ...valid, startsAt: at(0) }, now)).toEqual({ ok: false, errors: [msg] });
    expect(validateEventInput({ ...valid, startsAt: at(-60_000) }, now)).toEqual({ ok: false, errors: [msg] });
    expect(validateEventInput({ ...valid, startsAt: at(60_000) }, now).ok).toBe(true);
    expect(validateEventInput({ ...valid, startsAt: '' }, now)).toEqual({ ok: false, errors: [msg] });
    expect(validateEventInput({ ...valid, startsAt: '2027-02-31T10:00' }, now)).toEqual({ ok: false, errors: [msg] });
  });

  it('lotação: inteiro >= 1', () => {
    const msg = 'A lotação deve ser um número inteiro maior ou igual a 1';
    expect(MSG.capacity).toBe(msg);
    for (const capacity of ['0', '1.5', '-1', '', 'abc', '1,5']) {
      expect(validateEventInput({ ...valid, capacity }, now)).toEqual({ ok: false, errors: [msg] });
    }
    expect(validateEventInput({ ...valid, capacity: '1' }, now).ok).toBe(true);
    expect(validateEventInput({ ...valid, capacity: '99999999999' }, now)).toEqual({ ok: false, errors: [MSG.capacityTooLarge] });
  });

  it('preço: reais > 0', () => {
    const msg = 'O preço deve ser maior que zero';
    expect(MSG.price).toBe(msg);
    for (const price of ['0', '0,00', '', '-5', 'abc']) {
      expect(validateEventInput({ ...valid, price }, now)).toEqual({ ok: false, errors: [msg] });
    }
    const r = validateEventInput({ ...valid, price: '0,01' }, now);
    expect(r.ok && r.value.priceCents).toBe(1);
  });

  it('acumula todas as mensagens', () => {
    const r = validateEventInput({}, now);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(5);
  });
});
