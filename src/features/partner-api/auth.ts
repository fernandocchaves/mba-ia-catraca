// Autenticação da API de parceiros: cabeçalho `X-Api-Key` comparado com `config.partnerApiKey`
// em tempo constante. Roda como onRequest (antes do parser de corpo e das rotas), então o 401
// vence qualquer outra validação.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../../config.js';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** `true` se a chave recebida é a chave de parceiro configurada. */
export function isValidPartnerKey(received: unknown, expected: string = config.partnerApiKey): boolean {
  if (typeof received !== 'string' || received === '') return false;
  // Digests têm o mesmo tamanho: timingSafeEqual não vaza o tamanho nem o prefixo da chave.
  return timingSafeEqual(digest(received), digest(expected));
}

export async function requirePartnerKey(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!isValidPartnerKey(request.headers['x-api-key'])) {
    await reply.code(401).send({ error: 'unauthorized' });
  }
}
