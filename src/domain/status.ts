// Status do brief. A interface mostra o rótulo; a API e o banco usam o valor.

export const TICKET_STATUS = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded'] as const;
export type TicketStatus = (typeof TICKET_STATUS)[number];

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};

/** Status que ocupam vaga (R05). Use `seats`, não esta lista, para contar vagas. */
export const OCCUPYING_TICKET_STATUSES: readonly TicketStatus[] = ['pending', 'confirmed'];

export const EVENT_STATUS = ['draft', 'published', 'cancelled'] as const;
export type EventStatus = (typeof EVENT_STATUS)[number];

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  draft: 'rascunho',
  published: 'publicado',
  cancelled: 'cancelado',
};

export function ticketStatusLabel(status: string): string {
  return TICKET_STATUS_LABEL[status as TicketStatus] ?? status;
}

export function eventStatusLabel(status: string): string {
  return EVENT_STATUS_LABEL[status as EventStatus] ?? status;
}
