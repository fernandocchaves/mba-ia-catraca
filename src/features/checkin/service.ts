// Serviço de check-in (R10). A primeira situação verdadeira, na ordem do brief, decide a mensagem.
import { withTransaction, type Db } from '../../db/pool.js';
import { normalizeTicketCode } from '../purchase/index.js';

export const CHECKIN_MESSAGES = {
  invalid: 'Ingresso inválido para este evento',
  cancelled: 'Evento cancelado',
  notConfirmed: 'Ingresso não confirmado',
  alreadyUsed: 'Ingresso já utilizado',
  ok: 'Entrada liberada',
} as const;

export type CheckInResult = keyof typeof CHECKIN_MESSAGES;

/**
 * Valida o código no evento e, se liberado, marca `checked_in_at` (o `status` não muda).
 * O `FOR UPDATE` na linha do ingresso serializa check-ins simultâneos do mesmo código:
 * o segundo espera o primeiro e enxerga `checked_in_at` preenchido.
 */
export async function checkIn(db: Db, eventId: string, rawCode: string): Promise<CheckInResult> {
  const code = normalizeTicketCode(rawCode);
  if (!code) return 'invalid';
  return withTransaction(db, async (client) => {
    const { rows: tickets } = await client.query<{ id: string; eventId: string; status: string; checkedInAt: Date | null }>(
      `SELECT id, event_id AS "eventId", status, checked_in_at AS "checkedInAt"
         FROM tickets WHERE code = $1 FOR UPDATE`,
      [code],
    );
    const ticket = tickets[0];
    // 1. Código inexistente ou de outro evento.
    if (!ticket || ticket.eventId !== eventId) return 'invalid';
    // 2. Evento cancelado (lido depois do lock do ingresso: vê um cancelamento já confirmado).
    const { rows: events } = await client.query<{ status: string }>('SELECT status FROM events WHERE id = $1', [eventId]);
    if (!events[0]) return 'invalid';
    if (events[0].status === 'cancelled') return 'cancelled';
    // 3. Não confirmado.
    if (ticket.status !== 'confirmed') return 'notConfirmed';
    // 4. Já passou pelo check-in.
    if (ticket.checkedInAt !== null) return 'alreadyUsed';
    // 5. Liberada: marca o check-in (condicional, por segurança extra).
    const { rowCount } = await client.query(
      'UPDATE tickets SET checked_in_at = now(), updated_at = now() WHERE id = $1 AND checked_in_at IS NULL',
      [ticket.id],
    );
    return rowCount === 1 ? 'ok' : 'alreadyUsed';
  });
}
