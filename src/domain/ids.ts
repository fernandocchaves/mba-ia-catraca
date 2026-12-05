// Geração de identificadores e códigos aleatórios (crypto).
import { randomBytes, randomInt } from 'node:crypto';

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567'; // base32 minúsculo
/** Alfabeto do código de ingresso: sem 0/O/1/I/L para evitar confusão na leitura. */
export const TICKET_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const TICKET_CODE_LENGTH = 8;

export type IdPrefix = 'evt' | 'tkt' | 'usr';

function randomString(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** `newId('evt')` → `evt_k3j9x2m4qa` (prefixo + 10 caracteres base32). */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomString(ID_ALPHABET, 10)}`;
}

/** Código de ingresso de 8 caracteres (R09). A unicidade é garantida pelo banco (UNIQUE). */
export function newTicketCode(): string {
  return randomString(TICKET_CODE_ALPHABET, TICKET_CODE_LENGTH);
}

/** Token de sessão: 32 bytes aleatórios em base64url. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}
