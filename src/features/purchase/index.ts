// F03 — Compra, gateway simulado e ingressos. API pública para F04–F07 (importe deste arquivo):
//
//   import { purchaseTicket, getTicketById, findTicketByCode, listTicketsByUser,
//            processDueResponses, type TicketRow } from '../purchase/index.js';
//
// - P-F03-1 purchaseTicket(db, { eventId, buyer: { userId, email }, cardNumber, channel }, now?)
//     → { ok: true, ticket } | { ok: false, error: 'invalid_card' | 'event_not_available' | 'sold_out' }.
//     Única porta de compra (vitrine e API de parceiros). Abre a própria transação com lock do evento.
// - P-F03-2 processDueResponses(db, now?) → nº de ingressos que mudaram (pending → confirmed/declined,
//     só de evento não cancelado); gatewayWorker é o laço registrado em `workers`.
// - P-F03-3 getTicketById(q, id), findTicketByCode(q, code), listTicketsByUser(q, userId).
export { purchaseTicket } from './service.js';
export type { Buyer, PurchaseError, PurchaseInput, PurchaseResult } from './service.js';
export { processDueResponses, gatewayWorker } from './worker.js';
export { decide, gatewayRuleFor, CARD_NUMBER_RE } from './gateway.js';
export type { GatewayDecision, GatewayRule } from './gateway.js';
export * from './tickets.js';
