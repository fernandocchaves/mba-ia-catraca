// F05 — Check-in (R10) na página de gestão do evento. API pública:
//   - checkIn(db, eventId, code) → chave de CHECKIN_MESSAGES (serviço atômico, FOR UPDATE no ingresso);
//   - seção "Check-in" (order 20) e POST /org/events/:id/checkin (requireOrganizer + loadOwnedEvent).
import type { FeaturePlugin } from '../types.js';
import { checkinRoutes } from './routes.js';
import { registerCheckinSection } from './section.js';

export { CHECKIN_MESSAGES, checkIn } from './service.js';
export type { CheckInResult } from './service.js';

export const checkinFeature: FeaturePlugin = async (app, opts) => {
  registerCheckinSection();
  await checkinRoutes(app, opts);
};
