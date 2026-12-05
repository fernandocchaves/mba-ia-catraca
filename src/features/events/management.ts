// Página de gestão extensível (P-F02-2, R04). Outras features acrescentam seções à página
// /org/events/:id sem editar o corpo dela:
//   registerManagementSection({ id: 'checkin', order: 20, title: 'Check-in',
//     render: ({ event }) => html`<form method="post" action="/org/events/${event.id}/checkin">...</form>` });
// Ordens reservadas: painel (F07) = 10, check-in (F05) = 20, cancelamento (F06) = 90.
// Registre no módulo da feature (ou no plugin dela); registrar de novo o mesmo `id` substitui.
import type { FastifyRequest } from 'fastify';
import type { SessionUser } from '../../auth/sessions.js';
import type { SafeHtml } from '../../web/html.js';
import type { EventRow } from './repository.js';

export type ManagementContext = { event: EventRow; user: SessionUser; request: FastifyRequest };

export type ManagementSection = {
  id: string;
  order: number;
  title: string;
  /** Conteúdo da seção (use html`` de src/web/html.ts). O título vira <h2> automaticamente. */
  render: (ctx: ManagementContext) => Promise<SafeHtml> | SafeHtml;
};

const sections = new Map<string, ManagementSection>();

/** Registra (ou substitui, pelo `id`) uma seção da página de gestão. */
export function registerManagementSection(section: ManagementSection): void {
  sections.set(section.id, section);
}

/** Seções registradas em ordem crescente de `order` (empate: `id`). */
export function listManagementSections(): ManagementSection[] {
  return [...sections.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
