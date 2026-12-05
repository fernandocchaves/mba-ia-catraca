// Mensagens flash: texto curto guardado num cookie e exibido uma vez na próxima página.
// Padrão POST → setFlash → 302 → GET renderPage (que lê e apaga o flash).
import type { FastifyReply, FastifyRequest } from 'fastify';

export const FLASH_COOKIE = 'catraca_flash';

export function setFlash(reply: FastifyReply, message: string): void {
  reply.setCookie(FLASH_COOKIE, message, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 });
}

/** Lê o flash da requisição. Com `reply`, também apaga o cookie (consome a mensagem). */
export function readFlash(request: FastifyRequest, reply?: FastifyReply): string | null {
  const message = request.cookies?.[FLASH_COOKIE];
  if (!message) return null;
  if (reply) reply.clearCookie(FLASH_COOKIE, { path: '/' });
  return message;
}
