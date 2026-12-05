// Seção "Painel" da página de gestão (P-F02-2, order 10). Rótulos exatos do brief (R12) e
// valores com `data-metric` para leitura automática. Renderizada pela página de F02, herda
// requireOrganizer + loadOwnedEvent (R13). Sem tempo real: recarregar atualiza os números.
import { formatCents } from '../../domain/money.js';
import { html, type SafeHtml } from '../../web/html.js';
import { registerManagementSection, type ManagementSection } from '../events/index.js';
import { getDashboard, type Dashboard } from './service.js';

export const DASHBOARD_LABELS = {
  confirmed: 'Confirmados',
  pending: 'Pendentes',
  checkIns: 'Check-ins',
  availableSeats: 'Vagas disponíveis',
  revenue: 'Receita',
  refunded: 'Estornados',
} as const;

export function renderDashboard(d: Dashboard): SafeHtml {
  return html`<dl class="dashboard">
<dt>${DASHBOARD_LABELS.confirmed}</dt><dd data-metric="confirmed">${d.confirmed}</dd>
<dt>${DASHBOARD_LABELS.pending}</dt><dd data-metric="pending">${d.pending}</dd>
<dt>${DASHBOARD_LABELS.checkIns}</dt><dd data-metric="checkIns">${d.checkIns}</dd>
<dt>${DASHBOARD_LABELS.availableSeats}</dt><dd data-metric="availableSeats">${d.availableSeats}</dd>
<dt>${DASHBOARD_LABELS.revenue}</dt><dd data-metric="revenue">${formatCents(d.revenueCents)}</dd>
<dt>${DASHBOARD_LABELS.refunded}</dt><dd data-metric="refunded">${d.refunded}</dd>
</dl>
<p>Recarregue a página para atualizar os números.</p>`;
}

export const dashboardSection: ManagementSection = {
  id: 'dashboard',
  order: 10,
  title: 'Painel',
  render: async ({ event, request }) => renderDashboard(await getDashboard(request.server.db, event.id)),
};

export function registerDashboardSection(): void {
  registerManagementSection(dashboardSection);
}
