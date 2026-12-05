// Repositório de eventos (P-F02-1). Único lugar com SQL da tabela `events` para F02–F07.
//   - Leituras recebem `q` (pool ou client de transação).
//   - `updateEvent`/`publishEvent` abrem a própria transação com lock da linha do evento
//     (`SELECT ... FOR UPDATE`), o mesmo lock que a compra (F03) usa.
// "À venda" = status 'published' (cancelado é outro status, então nunca está à venda).
import type pg from 'pg';
import { withTransaction, type Db, type Queryable } from '../../db/pool.js';
import { newId } from '../../domain/ids.js';
import { getSeatCounts } from '../../domain/seats.js';
import type { EventStatus } from '../../domain/status.js';
import { validateEventInput, type EventFormInput, type EventInput } from './validation.js';

export type EventRow = {
  id: string;
  organizerId: string;
  name: string;
  startsAt: Date;
  venue: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  publishedAt: Date | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const COLUMNS = `id, organizer_id AS "organizerId", name, starts_at AS "startsAt", venue, capacity,
  price_cents AS "priceCents", status, published_at AS "publishedAt", cancelled_at AS "cancelledAt",
  created_at AS "createdAt", updated_at AS "updatedAt"`;

export const UPDATE_MSG = {
  cancelledEdit: 'Evento cancelado não pode ser editado',
  cancelledPublish: 'Evento cancelado não pode ser republicado',
  capacityBelowOccupied: (occupied: number) => `A lotação não pode ser menor que as vagas ocupadas (${occupied})`,
} as const;

/** Resultado de `updateEvent`. Em falha, `errors` traz as mensagens para exibir. */
export type UpdateResult =
  | { ok: true; event: EventRow }
  | { ok: false; reason: 'not_found' | 'cancelled' | 'invalid' | 'capacity_below_occupied'; errors: string[] };

/** Resultado de `publishEvent`. `alreadyPublished` = já estava publicado (idempotente). */
export type PublishResult =
  | { ok: true; event: EventRow; alreadyPublished: boolean }
  | { ok: false; reason: 'not_found' | 'cancelled'; errors: string[] };

/** Cria o evento como rascunho (R02). `input` já validado por `validateEventInput`. */
export async function createEvent(q: Queryable, organizerId: string, input: EventInput): Promise<EventRow> {
  const { rows } = await q.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, venue, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft') RETURNING ${COLUMNS}`,
    [newId('evt'), organizerId, input.name, input.startsAt, input.venue, input.capacity, input.priceCents],
  );
  return rows[0]!;
}

/** Eventos do organizador (qualquer status), por data de início. */
export async function listOwnedEvents(q: Queryable, organizerId: string): Promise<EventRow[]> {
  const { rows } = await q.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY starts_at, created_at`,
    [organizerId],
  );
  return rows;
}

/** Evento do organizador, ou `null` se não existe OU é de outro organizador (R13). */
export async function getOwnedEvent(q: Queryable, organizerId: string, eventId: string): Promise<EventRow | null> {
  const { rows } = await q.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2`, [
    eventId,
    organizerId,
  ]);
  return rows[0] ?? null;
}

/** Eventos à venda (publicados e não cancelados), por data de início. Vitrine (F03) e API (F04). */
export async function listOnSaleEvents(q: Queryable): Promise<EventRow[]> {
  const { rows } = await q.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE status = 'published' ORDER BY starts_at, created_at`,
  );
  return rows;
}

/** Evento à venda, ou `null` se inexistente, rascunho ou cancelado. */
export async function getOnSaleEvent(q: Queryable, eventId: string): Promise<EventRow | null> {
  const { rows } = await q.query<EventRow>(`SELECT ${COLUMNS} FROM events WHERE id = $1 AND status = 'published'`, [
    eventId,
  ]);
  return rows[0] ?? null;
}

/** Trava a linha do evento do organizador dentro da transação (null se não existe/é de outro). */
async function lockOwnedEvent(client: pg.PoolClient, organizerId: string, eventId: string): Promise<EventRow | null> {
  const { rows } = await client.query<EventRow>(
    `SELECT ${COLUMNS} FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE`,
    [eventId, organizerId],
  );
  return rows[0] ?? null;
}

/**
 * Edita o evento (R01, R03, R11) numa transação com lock da linha do evento:
 * dono? → não cancelado? → `validateEventInput` (data futura) → lotação ≥ ocupadas
 * (`getSeatCounts` de F01, dentro da transação) → UPDATE. O preço novo vale só para compras
 * futuras: cada ingresso guarda o próprio `price_cents`.
 */
export async function updateEvent(
  db: Db,
  organizerId: string,
  eventId: string,
  input: EventFormInput,
  now: Date = new Date(),
): Promise<UpdateResult> {
  return withTransaction(db, async (client) => {
    const current = await lockOwnedEvent(client, organizerId, eventId);
    if (!current) return { ok: false, reason: 'not_found', errors: [] };
    if (current.status === 'cancelled') return { ok: false, reason: 'cancelled', errors: [UPDATE_MSG.cancelledEdit] };

    const validation = validateEventInput(input, now);
    if (!validation.ok) return { ok: false, reason: 'invalid', errors: validation.errors };
    const value = validation.value;

    const seats = await getSeatCounts(client, eventId);
    const occupied = seats?.occupied ?? 0;
    if (value.capacity < occupied) {
      return { ok: false, reason: 'capacity_below_occupied', errors: [UPDATE_MSG.capacityBelowOccupied(occupied)] };
    }

    const { rows } = await client.query<EventRow>(
      `UPDATE events SET name = $2, starts_at = $3, venue = $4, capacity = $5, price_cents = $6, updated_at = now()
        WHERE id = $1 RETURNING ${COLUMNS}`,
      [eventId, value.name, value.startsAt, value.venue, value.capacity, value.priceCents],
    );
    return { ok: true, event: rows[0]! };
  });
}

/** Publica (R02): rascunho → publicado; já publicado → idempotente; cancelado → rejeitado (R11). */
export async function publishEvent(db: Db, organizerId: string, eventId: string): Promise<PublishResult> {
  return withTransaction(db, async (client) => {
    const current = await lockOwnedEvent(client, organizerId, eventId);
    if (!current) return { ok: false, reason: 'not_found', errors: [] };
    if (current.status === 'cancelled') return { ok: false, reason: 'cancelled', errors: [UPDATE_MSG.cancelledPublish] };
    if (current.status === 'published') return { ok: true, event: current, alreadyPublished: true };
    const { rows } = await client.query<EventRow>(
      `UPDATE events SET status = 'published', published_at = now(), updated_at = now()
        WHERE id = $1 AND status = 'draft' RETURNING ${COLUMNS}`,
      [eventId],
    );
    return { ok: true, event: rows[0]!, alreadyPublished: false };
  });
}
