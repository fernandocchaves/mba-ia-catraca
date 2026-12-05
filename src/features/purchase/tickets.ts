// Repositório de ingressos (P-F03-3). Leituras recebem `q` (pool ou client de transação).
import type { Queryable } from '../../db/pool.js';
import type { TicketStatus } from '../../domain/status.js';

export type TicketChannel = 'storefront' | 'partner';
export type GatewayOutcome = 'approved' | 'declined';

/** Ingresso como as features o enxergam (camelCase). `checkedInAt !== null` = passou pelo check-in. */
export type TicketRow = {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  channel: TicketChannel;
  code: string;
  status: TicketStatus;
  priceCents: number;
  cardLast4: string;
  gatewayOutcome: GatewayOutcome;
  gatewayRespondAt: Date;
  gatewayRespondedAt: Date | null;
  checkedInAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Ingresso com nome e data do evento (para "Meus ingressos"). */
export type UserTicketRow = TicketRow & { eventName: string; eventStartsAt: Date };

/** Colunas de `tickets` (alias `t`) mapeadas para `TicketRow`. */
export const TICKET_COLUMNS = `t.id, t.event_id AS "eventId", t.user_id AS "userId", t.buyer_email AS "buyerEmail",
  t.channel, t.code, t.status, t.price_cents AS "priceCents", t.card_last4 AS "cardLast4",
  t.gateway_outcome AS "gatewayOutcome", t.gateway_respond_at AS "gatewayRespondAt",
  t.gateway_responded_at AS "gatewayRespondedAt", t.checked_in_at AS "checkedInAt",
  t.created_at AS "createdAt", t.updated_at AS "updatedAt"`;

/** Normaliza um código digitado: sem espaços nas pontas, maiúsculo. */
export function normalizeTicketCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

/** Ingresso pelo id (`tkt_...`), ou `null`. */
export async function getTicketById(q: Queryable, ticketId: string): Promise<TicketRow | null> {
  const { rows } = await q.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.id = $1`, [ticketId]);
  return rows[0] ?? null;
}

/** Ingresso pelo código (normalizado com trim + maiúsculas), de qualquer evento, ou `null`. */
export async function findTicketByCode(q: Queryable, code: string): Promise<TicketRow | null> {
  const normalized = normalizeTicketCode(code);
  if (!normalized) return null;
  const { rows } = await q.query<TicketRow>(`SELECT ${TICKET_COLUMNS} FROM tickets t WHERE t.code = $1`, [normalized]);
  return rows[0] ?? null;
}

/** Ingressos comprados pelo usuário na vitrine, mais recentes primeiro, com nome e data do evento. */
export async function listTicketsByUser(q: Queryable, userId: string): Promise<UserTicketRow[]> {
  const { rows } = await q.query<UserTicketRow>(
    `SELECT ${TICKET_COLUMNS}, e.name AS "eventName", e.starts_at AS "eventStartsAt"
       FROM tickets t JOIN events e ON e.id = t.event_id
      WHERE t.user_id = $1
      ORDER BY t.created_at DESC, t.id DESC`,
    [userId],
  );
  return rows;
}
