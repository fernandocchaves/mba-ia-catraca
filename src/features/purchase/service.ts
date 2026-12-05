// Serviço de compra (P-F03-1): a ÚNICA porta de compra. Vitrine (channel 'storefront') e API de
// parceiros (F04, channel 'partner') chamam `purchaseTicket`; a garantia de lotação (R07) mora aqui.
//
// Ordem: cartão (16 dígitos) → transação { SELECT evento FOR UPDATE → à venda? →
// getSeatCounts(client) depois do lock → gateway.decide → INSERT pending com preço congelado }.
// O FOR UPDATE serializa compras e edições de lotação (updateEvent de F02) do mesmo evento; a
// contagem feita depois do lock enxerga as compras já commitadas (READ COMMITTED), então duas
// compras nunca veem a mesma vaga livre.
import type pg from 'pg';
import { withTransaction, type Db } from '../../db/pool.js';
import { newId, newTicketCode } from '../../domain/ids.js';
import { getSeatCounts } from '../../domain/seats.js';
import { CARD_NUMBER_RE, decide } from './gateway.js';
import { TICKET_COLUMNS, type TicketChannel, type TicketRow } from './tickets.js';

/** Comprador: `userId` do participante na vitrine; `null` em compras da API de parceiros. */
export type Buyer = { userId: string | null; email: string };
export type PurchaseInput = { eventId: string; buyer: Buyer; cardNumber: string; channel: TicketChannel };
export type PurchaseError = 'invalid_card' | 'event_not_available' | 'sold_out';
export type PurchaseResult = { ok: true; ticket: TicketRow } | { ok: false; error: PurchaseError };

const MAX_CODE_ATTEMPTS = 5;

function isCodeCollision(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string };
  return e?.code === '23505' && e.constraint === 'tickets_code_key';
}

export type NewTicketValues = Omit<
  TicketRow,
  'id' | 'code' | 'status' | 'gatewayRespondedAt' | 'checkedInAt' | 'createdAt' | 'updatedAt'
>;

/**
 * INSERT do ingresso `pending` com código novo; colisão de código (UNIQUE) → outro código, até 5
 * vezes, cada tentativa num SAVEPOINT. Uso interno de `purchaseTicket` (exportado para teste).
 */
export async function insertTicket(
  client: pg.PoolClient,
  values: NewTicketValues,
  nextCode: () => string = newTicketCode,
): Promise<TicketRow> {
  const id = newId('tkt');
  for (let attempt = 1; ; attempt++) {
    await client.query('SAVEPOINT ticket_code');
    try {
      const { rows } = await client.query<TicketRow>(
        `INSERT INTO tickets AS t (id, event_id, user_id, buyer_email, channel, code, status, price_cents,
                                   card_last4, gateway_outcome, gateway_respond_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10)
         RETURNING ${TICKET_COLUMNS}`,
        [id, values.eventId, values.userId, values.buyerEmail, values.channel, nextCode(), values.priceCents,
         values.cardLast4, values.gatewayOutcome, values.gatewayRespondAt],
      );
      await client.query('RELEASE SAVEPOINT ticket_code');
      return rows[0]!;
    } catch (err) {
      await client.query('ROLLBACK TO SAVEPOINT ticket_code');
      if (!isCodeCollision(err) || attempt >= MAX_CODE_ATTEMPTS) throw err;
    }
  }
}

/**
 * Compra UM ingresso (R06/R07). Devolve o ingresso `pending` sem esperar o gateway, ou um erro:
 * `invalid_card` (cartão sem 16 dígitos; nada é criado), `event_not_available` (inexistente,
 * rascunho ou cancelado), `sold_out` (sem vaga). Validar o e-mail do comprador é do canal.
 * O preço do evento é copiado para o ingresso (R03) e a resposta do gateway fica agendada no banco.
 */
export async function purchaseTicket(db: Db, input: PurchaseInput, now: Date = new Date()): Promise<PurchaseResult> {
  const cardNumber = typeof input.cardNumber === 'string' ? input.cardNumber : '';
  if (!CARD_NUMBER_RE.test(cardNumber)) return { ok: false, error: 'invalid_card' };

  return withTransaction(db, async (client): Promise<PurchaseResult> => {
    const { rows } = await client.query<{ id: string; status: string; capacity: number; price_cents: number }>(
      'SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE',
      [input.eventId],
    );
    const event = rows[0];
    if (!event || event.status !== 'published') return { ok: false, error: 'event_not_available' };

    const seats = await getSeatCounts(client, event.id); // depois do lock, na mesma transação
    if (!seats || seats.available <= 0) return { ok: false, error: 'sold_out' };

    const gateway = decide(cardNumber, now);
    const ticket = await insertTicket(client, {
      eventId: event.id,
      userId: input.buyer.userId,
      buyerEmail: input.buyer.email,
      channel: input.channel,
      priceCents: event.price_cents,
      cardLast4: cardNumber.slice(-4),
      gatewayOutcome: gateway.outcome,
      gatewayRespondAt: gateway.respondAt,
    });
    return { ok: true, ticket };
  });
}
