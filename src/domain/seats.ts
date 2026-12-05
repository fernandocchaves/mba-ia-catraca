// Fonte única de vagas (R05). Vitrine, API, edição de lotação e painel usam este módulo;
// ninguém recalcula vagas por conta própria.
//   ocupadas    = ingressos pending + confirmed
//   disponíveis = lotação − ocupadas (nunca negativo); em evento cancelado, 0.
// Para decisões sob concorrência (compra, redução de lotação), chame dentro de
// `withTransaction` passando o client, depois de `SELECT ... FROM events ... FOR UPDATE`.
import type { Queryable } from '../db/pool.js';

export type SeatCounts = { capacity: number; occupied: number; available: number };

export function computeSeatCounts(capacity: number, occupied: number, eventStatus: string): SeatCounts {
  const available = eventStatus === 'cancelled' ? 0 : Math.max(capacity - occupied, 0);
  return { capacity, occupied, available };
}

const SEATS_SQL = `
  SELECT e.id, e.capacity, e.status,
         (SELECT count(*)::int FROM tickets t
           WHERE t.event_id = e.id AND t.status IN ('pending','confirmed')) AS occupied
    FROM events e`;

type SeatRow = { id: string; capacity: number; status: string; occupied: number };

/** Vagas de um evento; `null` se o evento não existe. */
export async function getSeatCounts(q: Queryable, eventId: string): Promise<SeatCounts | null> {
  const { rows } = await q.query<SeatRow>(`${SEATS_SQL} WHERE e.id = $1`, [eventId]);
  const row = rows[0];
  return row ? computeSeatCounts(row.capacity, row.occupied, row.status) : null;
}

/** Vagas de vários eventos numa única query (listagens). Ids inexistentes ficam fora do Map. */
export async function getSeatCountsForEvents(q: Queryable, eventIds: readonly string[]): Promise<Map<string, SeatCounts>> {
  const result = new Map<string, SeatCounts>();
  if (eventIds.length === 0) return result;
  const { rows } = await q.query<SeatRow>(`${SEATS_SQL} WHERE e.id = ANY($1::text[])`, [eventIds]);
  for (const row of rows) result.set(row.id, computeSeatCounts(row.capacity, row.occupied, row.status));
  return result;
}
