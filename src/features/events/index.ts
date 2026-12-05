// F02 — Eventos do organizador: criação, edição, publicação e página de gestão (/org/events/:id).
// API pública para F03–F07:
//   - repositório (P-F02-1): createEvent, updateEvent, publishEvent, listOwnedEvents, getOwnedEvent,
//     listOnSaleEvents, getOnSaleEvent;
//   - seções da gestão (P-F02-2): registerManagementSection;
//   - guarda (P-F02-3): loadOwnedEvent (sempre depois de requireOrganizer).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireOrganizer } from '../../auth/guards.js';
import { setFlash } from '../../web/flash.js';
import { renderPage } from '../../web/layout.js';
import type { FeaturePlugin } from '../types.js';
import { eventNotFound, loadOwnedEvent } from './guard.js';
import { listManagementSections } from './management.js';
import { createEvent, getOwnedEvent, listOwnedEvents, publishEvent, updateEvent, type EventRow } from './repository.js';
import { validateEventInput, type EventFormInput } from './validation.js';
import { EMPTY_FORM, formValuesFromEvent, listPage, managementPage, newPage, type FormValues } from './views.js';

export * from './repository.js';
export { eventNotFound, loadOwnedEvent } from './guard.js';
export { registerManagementSection, listManagementSections } from './management.js';
export type { ManagementContext, ManagementSection } from './management.js';
export { validateEventInput } from './validation.js';
export type { EventFormInput, EventInput, ValidationResult } from './validation.js';

/** Lê os campos do formulário como strings (ignora o resto do corpo). */
function readForm(body: unknown): FormValues {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const s = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : v == null ? '' : String(v));
  return { name: s(b.name), startsAt: s(b.startsAt), venue: s(b.venue), capacity: s(b.capacity), price: s(b.price) };
}

/** Renderiza a página de gestão com as seções registradas (R04). */
async function renderManagement(
  request: FastifyRequest,
  reply: FastifyReply,
  event: EventRow,
  opts: { status?: number; values?: FormValues; errors?: readonly string[] } = {},
): Promise<FastifyReply> {
  const ctx = { event, user: request.user!, request };
  const sections = [];
  for (const section of listManagementSections()) sections.push({ section, body: await section.render(ctx) });
  return renderPage(request, reply, {
    status: opts.status ?? 200,
    title: event.name,
    body: managementPage({ event, values: opts.values ?? formValuesFromEvent(event), errors: opts.errors ?? [], sections }),
  });
}

export const eventsFeature: FeaturePlugin = async (app) => {
  const owned = { preHandler: [requireOrganizer, loadOwnedEvent] };

  app.get('/org/events', { preHandler: requireOrganizer }, async (request, reply) => {
    const events = await listOwnedEvents(app.db, request.user!.id);
    return renderPage(request, reply, { title: 'Meus eventos', body: listPage(events) });
  });

  app.get('/org/events/new', { preHandler: requireOrganizer }, async (request, reply) =>
    renderPage(request, reply, { title: 'Novo evento', body: newPage(EMPTY_FORM, []) }),
  );

  app.post('/org/events', { preHandler: requireOrganizer }, async (request, reply) => {
    const values = readForm(request.body);
    const result = validateEventInput(values satisfies EventFormInput, new Date());
    if (!result.ok) {
      return renderPage(request, reply, { status: 422, title: 'Novo evento', body: newPage(values, result.errors) });
    }
    const event = await createEvent(app.db, request.user!.id, result.value);
    setFlash(reply, 'Evento criado como rascunho');
    return reply.redirect(`/org/events/${event.id}`, 302);
  });

  app.get('/org/events/:id', owned, async (request, reply) => renderManagement(request, reply, request.ownedEvent!));

  app.post('/org/events/:id', owned, async (request, reply) => {
    const values = readForm(request.body);
    const event = request.ownedEvent!;
    const result = await updateEvent(app.db, request.user!.id, event.id, values, new Date());
    if (result.ok) {
      setFlash(reply, 'Evento atualizado');
      return reply.redirect(`/org/events/${event.id}`, 302);
    }
    if (result.reason === 'not_found') return eventNotFound(request, reply);
    // Recarrega o evento para o cabeçalho refletir o estado atual (inalterado).
    const fresh = (await getOwnedEvent(app.db, request.user!.id, event.id)) ?? event;
    if (result.reason === 'cancelled') return renderManagement(request, reply, fresh, { status: 409, errors: result.errors });
    return renderManagement(request, reply, fresh, { status: 422, values, errors: result.errors });
  });

  app.post('/org/events/:id/publish', owned, async (request, reply) => {
    const event = request.ownedEvent!;
    const result = await publishEvent(app.db, request.user!.id, event.id);
    if (result.ok) {
      setFlash(reply, result.alreadyPublished ? 'Evento já publicado' : 'Evento publicado');
      return reply.redirect(`/org/events/${event.id}`, 302);
    }
    if (result.reason === 'not_found') return eventNotFound(request, reply);
    return renderManagement(request, reply, event, { status: 409, errors: result.errors });
  });
};
