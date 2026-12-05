// Consulta do painel do evento (R12). Uma query agregada sobre os ingressos do evento, sem
// filtro de canal (vitrine e API contam igual). Vagas disponíveis vêm da fonte única
// `getSeatCounts` (F01, R05) — não são recalculadas aqui.
import type { Queryable } from '../../db/pool.js';
import { getSeatCounts } from '../../domain/seats.js';

export type Dashboard = {
  confirmed: number;
  pending: number;
  checkIns: number;
  availableSeats: number;
  revenueCents: number;
  refunded: number;
};

const DASHBOARD_SQL = `
  SELECT
    count(*) FILTER (WHERE status = 'confirmed')::int                               AS confirmed,
    count(*) FILTER (WHERE status = 'pending')::int                                 AS pending,
    count(*) FILTER (WHERE status = 'confirmed' AND checked_in_at IS NOT NULL)::int AS "checkIns",
    coalesce(sum(price_cents) FILTER (WHERE status = 'confirmed'), 0)::bigint       AS "revenueCents",
    count(*) FILTER (WHERE status = 'refunded')::int                                AS refunded
  FROM tickets WHERE event_id = $1`;

type DashboardRow = Omit<Dashboard, 'availableSeats' | 'revenueCents'> & { revenueCents: string };

/**
 * Números do painel (R12):
 *   - confirmed: confirmados, inclusive os que já passaram pelo check-in;
 *   - pending: pendentes;
 *   - checkIns: confirmados com check-in;
 *   - availableSeats: R05, via `getSeatCounts` (0 em evento cancelado ou inexistente);
 *   - revenueCents: soma do preço congelado (`tickets.price_cents`) dos confirmados;
 *   - refunded: estornados.
 */
export async function getDashboard(q: Queryable, eventId: string): Promise<Dashboard> {
  const { rows } = await q.query<DashboardRow>(DASHBOARD_SQL, [eventId]);
  const row = rows[0]!;
  const seats = await getSeatCounts(q, eventId);
  return {
    confirmed: row.confirmed,
    pending: row.pending,
    checkIns: row.checkIns,
    availableSeats: seats?.available ?? 0,
    revenueCents: Number(row.revenueCents),
    refunded: row.refunded,
  };
}
