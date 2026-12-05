// Seção "Cancelamento" da página de gestão (P-F02-2, order 90). Sem confirmação por JavaScript:
// o botão envia o formulário direto para POST /org/events/:id/cancel.
import type { EventRow, ManagementSection } from '../events/index.js';
import { html, type SafeHtml } from '../../web/html.js';

export const SECTION_MSG = {
  cancelled: 'Evento cancelado',
  irreversible: 'Esta ação é irreversível',
  publishFirst: 'Publique o evento para poder cancelá-lo',
  button: 'Cancelar evento',
} as const;

export function renderCancellationSection(event: EventRow): SafeHtml {
  if (event.status === 'cancelled') return html`<p class="cancelled-notice" data-field="cancellation">${SECTION_MSG.cancelled}</p>`;
  if (event.status === 'draft') return html`<p>${SECTION_MSG.publishFirst}</p>`;
  return html`<p><strong>${SECTION_MSG.irreversible}</strong>: os ingressos confirmados passam a estornados e os pendentes a cancelados.</p>
<form method="post" action="/org/events/${event.id}/cancel" id="cancel-form"><button type="submit">${SECTION_MSG.button}</button></form>`;
}

export const cancellationSection: ManagementSection = {
  id: 'cancellation',
  order: 90,
  title: 'Cancelamento',
  render: ({ event }) => renderCancellationSection(event),
};
