// Validação do formulário de evento (R01). Função pura: usada ao criar e ao editar.
import { parseLocalDateTime } from '../../domain/dates.js';
import { parseReais } from '../../domain/money.js';

/** Campos crus do formulário (strings como vieram do POST). */
export type EventFormInput = {
  name?: string;
  startsAt?: string; // datetime-local, horário de São Paulo
  venue?: string;
  capacity?: string;
  price?: string; // reais, ex.: "100,00"
};

/** Valores validados, prontos para gravar. */
export type EventInput = {
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
};

export type ValidationResult = { ok: true; value: EventInput } | { ok: false; errors: string[] };

export const MAX_TEXT_LENGTH = 200;
const MAX_INT = 2_147_483_647; // limite de `integer` no Postgres

export const MSG = {
  nameRequired: 'Informe o nome do evento',
  nameTooLong: `O nome deve ter no máximo ${MAX_TEXT_LENGTH} caracteres`,
  venueRequired: 'Informe o local do evento',
  venueTooLong: `O local deve ter no máximo ${MAX_TEXT_LENGTH} caracteres`,
  startsAtFuture: 'A data de início precisa estar no futuro',
  capacity: 'A lotação deve ser um número inteiro maior ou igual a 1',
  capacityTooLarge: 'A lotação informada é grande demais',
  price: 'O preço deve ser maior que zero',
  priceTooLarge: 'O preço informado é grande demais',
} as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));

/**
 * Valida o formulário de evento (R01). `startsAt` precisa ser estritamente posterior a `now`;
 * data vazia ou inválida também recebe a mensagem de data no futuro.
 */
export function validateEventInput(input: EventFormInput, now: Date): ValidationResult {
  const errors: string[] = [];

  const name = str(input.name).trim();
  if (!name) errors.push(MSG.nameRequired);
  else if (name.length > MAX_TEXT_LENGTH) errors.push(MSG.nameTooLong);

  const startsAt = parseLocalDateTime(str(input.startsAt));
  if (!startsAt || startsAt.getTime() <= now.getTime()) errors.push(MSG.startsAtFuture);

  const venue = str(input.venue).trim();
  if (!venue) errors.push(MSG.venueRequired);
  else if (venue.length > MAX_TEXT_LENGTH) errors.push(MSG.venueTooLong);

  const capacityText = str(input.capacity).trim();
  let capacity = 0;
  if (!/^\d+$/.test(capacityText) || Number(capacityText) < 1) errors.push(MSG.capacity);
  else if (Number(capacityText) > MAX_INT) errors.push(MSG.capacityTooLarge);
  else capacity = Number(capacityText);

  const priceCents = parseReais(str(input.price));
  if (priceCents === null || priceCents <= 0) errors.push(MSG.price);
  else if (priceCents > MAX_INT) errors.push(MSG.priceTooLarge);

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { name, startsAt: startsAt!, venue, capacity, priceCents: priceCents! } };
}
