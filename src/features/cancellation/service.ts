// Serviço de cancelamento de evento (R11). Tudo numa única transação:
//   1. trava a linha do evento do organizador (`FOR UPDATE`, o mesmo lock da compra e da edição);
//   2. só `published` cancela (rascunho → not_published; cancelado é irreversível → not_published);
//   3. evento → `cancelled`;
//   4. UM único UPDATE nos ingressos: confirmed → refunded, pending → cancelled (sem janela
//      entre duas instruções).
//
// Corrida com o worker do gateway (F03, `processDueResponses`): o worker só altera ingresso
// `pending` de evento `<> 'cancelled'`. Se o worker confirmar antes, o UPDATE abaixo espera o
// lock da linha, reavalia a versão nova (READ COMMITTED) e a transforma em `refunded`. Se o
// cancelamento commitar antes, o worker reavalia a linha (agora `cancelled`) e a ignora.
import { withTransaction, type Db } from '../../db/pool.js';

export type CancelResult =
  | { ok: true; refunded: number; cancelled: number }
  | { ok: false; error: 'not_found' | 'not_published'; status?: 'draft' | 'cancelled' };

export async function cancelEvent(db: Db, organizerId: string, eventId: string): Promise<CancelResult> {
  return withTransaction(db, async (client) => {
    const { rows } = await client.query<{ status: 'draft' | 'published' | 'cancelled' }>(
      'SELECT status FROM events WHERE id = $1 AND organizer_id = $2 FOR UPDATE',
      [eventId, organizerId],
    );
    const current = rows[0];
    if (!current) return { ok: false, error: 'not_found' };
    if (current.status !== 'published') return { ok: false, error: 'not_published', status: current.status };

    await client.query(
      `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1`,
      [eventId],
    );
    const tickets = await client.query<{ status: 'refunded' | 'cancelled' }>(
      `UPDATE tickets
          SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END,
              updated_at = now()
        WHERE event_id = $1 AND status IN ('pending','confirmed')
       RETURNING status`,
      [eventId],
    );
    const refunded = tickets.rows.filter((t) => t.status === 'refunded').length;
    return { ok: true, refunded, cancelled: tickets.rows.length - refunded };
  });
}
