// Registro central de features. Cada feature vive em src/features/<nome>/ e entra aqui:
//   1. exporte um FeaturePlugin (ex.: `export const eventsFeature: FeaturePlugin = async (app) => {...}`);
//   2. adicione-o em `features` (ordem de registro = ordem da lista);
//   3. se tiver processo de fundo, adicione um Worker em `workers` (iniciado por server.ts).
import { healthzFeature } from './home.js';
import { checkinFeature } from './checkin/index.js';
import { eventsFeature } from './events/index.js';
import { gatewayWorker } from './purchase/index.js';
import { storefrontFeature } from './storefront/index.js';
import { partnerApiFeature } from './partner-api/index.js';
import { cancellationFeature } from './cancellation/index.js';
import { dashboardFeature } from './dashboard/index.js';
import type { FeaturePlugin, Worker } from './types.js';

export type { FeatureOptions, FeaturePlugin, Worker } from './types.js';

export const features: FeaturePlugin[] = [
  healthzFeature, // GET /healthz
  storefrontFeature, // F03: GET / (vitrine), /events/:id (detalhe e compra), /me/tickets
  eventsFeature, // F02: /org/events (lista, criação, gestão, edição, publicação)
  partnerApiFeature, // F04: /api/partner (API de parceiros: eventos, compra e consulta de ingresso)
  checkinFeature, // F05: POST /org/events/:id/checkin (check-in na página de gestão)
  cancellationFeature, // F06: POST /org/events/:id/cancel e seção de cancelamento na gestão
  dashboardFeature, // F07: seção "Painel" (order 10) na página de gestão
];

export const workers: Worker[] = [
  gatewayWorker, // F03: aplica as respostas do gateway simulado (pending → confirmed/declined)
];
