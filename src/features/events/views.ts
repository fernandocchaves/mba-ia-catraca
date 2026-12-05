// HTML das páginas de eventos do organizador (lista, formulário e gestão).
import { formatDateTime, toDateTimeLocalValue } from '../../domain/dates.js';
import { centsToReaisInput, formatCents } from '../../domain/money.js';
import { eventStatusLabel } from '../../domain/status.js';
import { html, type SafeHtml } from '../../web/html.js';
import type { ManagementSection } from './management.js';
import type { EventRow } from './repository.js';
import type { EventFormInput } from './validation.js';

export type FormValues = Required<{ [K in keyof EventFormInput]: string }>;

export function formValuesFromEvent(ev: EventRow): FormValues {
  return {
    name: ev.name,
    startsAt: toDateTimeLocalValue(ev.startsAt),
    venue: ev.venue,
    capacity: String(ev.capacity),
    price: centsToReaisInput(ev.priceCents),
  };
}

export const EMPTY_FORM: FormValues = { name: '', startsAt: '', venue: '', capacity: '', price: '' };

export function errorList(errors: readonly string[]): SafeHtml {
  if (errors.length === 0) return html``;
  return html`<ul class="errors" role="alert">${errors.map((e) => html`<li>${e}</li>`)}</ul>`;
}

export function eventForm(action: string, values: FormValues, submitLabel: string): SafeHtml {
  return html`<form method="post" action="${action}" id="event-form">
<label>Nome <input name="name" value="${values.name}" required maxlength="200"></label>
<label>Data e hora de início <input type="datetime-local" name="startsAt" value="${values.startsAt}" required></label>
<label>Local <input name="venue" value="${values.venue}" required maxlength="200"></label>
<label>Lotação <input type="number" name="capacity" min="1" step="1" value="${values.capacity}" required></label>
<label>Preço (R$) <input name="price" inputmode="decimal" placeholder="100,00" value="${values.price}" required></label>
<button type="submit">${submitLabel}</button>
</form>`;
}

export function listPage(events: EventRow[]): SafeHtml {
  const rows = events.map(
    (e) => html`<tr><td><a href="/org/events/${e.id}">${e.name}</a></td><td>${formatDateTime(e.startsAt)}</td>
<td>${eventStatusLabel(e.status)}</td><td><a href="/org/events/${e.id}">Gerenciar</a></td></tr>`,
  );
  return html`<h1>Meus eventos</h1>
<p><a href="/org/events/new">Novo evento</a></p>
${events.length === 0
    ? html`<p>Nenhum evento</p>`
    : html`<table><thead><tr><th>Nome</th><th>Início</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`}`;
}

export function newPage(values: FormValues, errors: readonly string[]): SafeHtml {
  return html`<h1>Novo evento</h1>
${errorList(errors)}
${eventForm('/org/events', values, 'Criar evento')}
<p><a href="/org/events">Voltar para meus eventos</a></p>`;
}

export type ManagementView = {
  event: EventRow;
  values: FormValues;
  errors: readonly string[];
  sections: { section: ManagementSection; body: SafeHtml }[];
};

export function managementPage({ event, values, errors, sections }: ManagementView): SafeHtml {
  const cancelled = event.status === 'cancelled';
  return html`<h1>${event.name}</h1>
<dl class="event-summary">
<dt>Início</dt><dd>${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd>${event.venue}</dd>
<dt>Lotação</dt><dd data-field="capacity">${event.capacity}</dd>
<dt>Preço</dt><dd data-field="price">${formatCents(event.priceCents)}</dd>
<dt>Status</dt><dd data-field="status">${eventStatusLabel(event.status)}</dd>
</dl>
<p>Endereço desta página: <a href="/org/events/${event.id}">/org/events/${event.id}</a></p>
${errorList(errors)}
${event.status === 'draft'
    ? html`<form method="post" action="/org/events/${event.id}/publish" id="publish-form"><button type="submit">Publicar</button></form>`
    : ''}
<section id="edit"><h2>Editar evento</h2>
${cancelled ? html`<p class="cancelled-notice">Evento cancelado — não pode ser editado</p>` : eventForm(`/org/events/${event.id}`, values, 'Salvar alterações')}
</section>
${sections.map(({ section, body }) => html`<section id="section-${section.id}"><h2>${section.title}</h2>${body}</section>`)}
<p><a href="/org/events">Voltar para meus eventos</a></p>`;
}


