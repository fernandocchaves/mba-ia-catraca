import { describe, expect, it } from 'vitest';
import { formatDateTime, parseLocalDateTime, toDateTimeLocalValue, toIsoWithOffset } from '../src/domain/dates.js';
import { newId, newSessionToken, newTicketCode, TICKET_CODE_ALPHABET } from '../src/domain/ids.js';
import { centsToReaisInput, formatCents, parseReais } from '../src/domain/money.js';
import { eventStatusLabel, TICKET_STATUS, ticketStatusLabel } from '../src/domain/status.js';

describe('ids', () => {
  it('newId usa prefixo + 10 caracteres base32 minúsculos', () => {
    for (const p of ['evt', 'tkt', 'usr'] as const) expect(newId(p)).toMatch(new RegExp(`^${p}_[a-z2-7]{10}$`));
    expect(newId('evt')).not.toBe(newId('evt'));
  });

  it('newTicketCode tem 8 caracteres do alfabeto sem 0/O/1/I/L', () => {
    for (let i = 0; i < 200; i++) {
      const code = newTicketCode();
      expect(code).toHaveLength(8);
      for (const ch of code) expect(TICKET_CODE_ALPHABET).toContain(ch);
      expect(code).not.toMatch(/[0O1IL]/);
    }
  });

  it('newSessionToken tem 32 bytes em base64url', () => {
    expect(Buffer.from(newSessionToken(), 'base64url')).toHaveLength(32);
  });
});

describe('money', () => {
  it.each([
    ['150', 15000],
    ['150,00', 15000],
    ['150.00', 15000],
    ['1.500,00', 150000],
    ['1.500', 150000],
    ['R$ 99,9', 9990],
    ['0,01', 1],
    ['0', 0],
  ])('parseReais(%s) = %i', (input, cents) => {
    expect(parseReais(input)).toBe(cents);
  });

  it.each(['', 'abc', '-10', '10,999', '1,500.00', '1.50.0', null, undefined])('parseReais(%s) = null', (input) => {
    expect(parseReais(input as string)).toBeNull();
  });

  it('formatCents usa R$, milhar com ponto e centavos com vírgula', () => {
    expect(formatCents(35000)).toBe('R$ 350,00');
    expect(formatCents(150000)).toBe('R$ 1.500,00');
    expect(formatCents(0)).toBe('R$ 0,00');
    expect(formatCents(5)).toBe('R$ 0,05');
    expect(formatCents(123456789)).toBe('R$ 1.234.567,89');
    expect(centsToReaisInput(15000)).toBe('150,00');
  });
});

describe('dates (America/Sao_Paulo, −03:00)', () => {
  it('parseLocalDateTime interpreta datetime-local como −03:00', () => {
    expect(parseLocalDateTime('2027-01-10T21:00')?.toISOString()).toBe('2027-01-11T00:00:00.000Z');
    expect(parseLocalDateTime('2027-01-10T21:00:30')?.toISOString()).toBe('2027-01-11T00:00:30.000Z');
  });

  it.each(['', 'amanhã', '2027-02-30T10:00', '2027-13-01T10:00', '2027-01-10T25:00', '10/01/2027 21:00'])(
    'parseLocalDateTime(%s) = null',
    (input) => {
      expect(parseLocalDateTime(input)).toBeNull();
    },
  );

  it('formata para exibição, API e formulário', () => {
    const d = new Date('2026-12-06T00:00:00Z');
    expect(formatDateTime(d)).toBe('05/12/2026 21:00');
    expect(toIsoWithOffset(d)).toBe('2026-12-05T21:00:00-03:00');
    expect(toDateTimeLocalValue(d)).toBe('2026-12-05T21:00');
    expect(parseLocalDateTime(toDateTimeLocalValue(d))?.getTime()).toBe(d.getTime());
  });
});

describe('status', () => {
  it('rótulos pt-BR do brief', () => {
    expect(TICKET_STATUS.map(ticketStatusLabel)).toEqual(['pendente', 'confirmado', 'recusado', 'cancelado', 'estornado']);
    expect(['draft', 'published', 'cancelled'].map(eventStatusLabel)).toEqual(['rascunho', 'publicado', 'cancelado']);
  });
});
