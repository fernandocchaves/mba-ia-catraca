// F07 — Painel do evento (R12) na página de gestão. API pública:
//   - getDashboard(q, eventId) → { confirmed, pending, checkIns, availableSeats, revenueCents, refunded };
//   - seção "Painel" (order 10), com rótulos exatos e atributos data-metric.
import type { FeaturePlugin } from '../types.js';
import { registerDashboardSection } from './section.js';

export { getDashboard, type Dashboard } from './service.js';
export { DASHBOARD_LABELS, renderDashboard } from './section.js';

export const dashboardFeature: FeaturePlugin = async () => {
  registerDashboardSection();
};
