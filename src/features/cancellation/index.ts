// F06 — Cancelamento de evento (R11). API pública:
//   - P-F06-1 cancelEvent(db, organizerId, eventId) → { ok: true, refunded, cancelled }
//       | { ok: false, error: 'not_found' | 'not_published' }. Uma transação: lock do evento,
//       evento → cancelled e UM UPDATE dos ingressos (confirmed → refunded, pending → cancelled).
//   - P-F06-2 POST /org/events/:id/cancel e seção "Cancelamento" (order 90) da página de gestão.
import { registerManagementSection } from '../events/index.js';
import type { FeaturePlugin } from '../types.js';
import { cancellationRoutes } from './routes.js';
import { cancellationSection } from './section.js';

export { cancelEvent, type CancelResult } from './service.js';
export { CANCEL_MSG } from './routes.js';
export { SECTION_MSG } from './section.js';

registerManagementSection(cancellationSection);

export const cancellationFeature: FeaturePlugin = async (app, opts) => {
  await cancellationRoutes(app, opts);
};
