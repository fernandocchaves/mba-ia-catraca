// Registro central de features. Cada feature vive em src/features/<nome>/ e entra aqui:
//   1. exporte um FeaturePlugin (ex.: `export const eventsFeature: FeaturePlugin = async (app) => {...}`);
//   2. adicione-o em `features` (ordem de registro = ordem da lista);
//   3. se tiver processo de fundo, adicione um Worker em `workers` (iniciado por server.ts).
import { homeFeature } from './home.js';
import { orgPlaceholderFeature } from './org-placeholder.js';
import type { FeaturePlugin, Worker } from './types.js';

export type { FeatureOptions, FeaturePlugin, Worker } from './types.js';

export const features: FeaturePlugin[] = [
  homeFeature, // GET / (placeholder até F03) e GET /healthz
  orgPlaceholderFeature, // GET /org/events mínimo (F02 remove esta linha e registra o dela)
];

export const workers: Worker[] = [];
