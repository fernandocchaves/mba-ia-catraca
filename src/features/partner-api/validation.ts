// Validação do corpo de POST /api/partner/events/:eventId/purchases (passo 1 da ordem de erros).
import { EMAIL_RE } from '../../auth/routes.js';
import { CARD_NUMBER_RE } from '../purchase/index.js';

export type PurchaseBody = { buyerEmail: string; cardNumber: string };

/**
 * Corpo precisa ser objeto JSON com `buyerEmail` (string, e-mail válido pela regra de F01) e
 * `cardNumber` (string com exatamente 16 dígitos). Campos extras são ignorados.
 * Devolve o corpo normalizado (e-mail em minúsculas) ou `null` (→ 422 invalid_request).
 */
export function parsePurchaseBody(body: unknown): PurchaseBody | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const { buyerEmail, cardNumber } = body as Record<string, unknown>;
  if (typeof buyerEmail !== 'string' || !EMAIL_RE.test(buyerEmail)) return null;
  if (typeof cardNumber !== 'string' || !CARD_NUMBER_RE.test(cardNumber)) return null;
  return { buyerEmail: buyerEmail.toLowerCase(), cardNumber };
}
