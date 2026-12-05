// F03 — Compra, gateway simulado e ingressos. API pública para F04–F07 (importe deste arquivo):
//
//   import { purchaseTicket, getTicketById, findTicketByCode, listTicketsByUser,
//            processDueResponses, type TicketRow } from '../purchase/index.js';
//
// - P-F03-3 repositório de ingressos: getTicketById, findTicketByCode, listTicketsByUser.
export * from './tickets.js';
