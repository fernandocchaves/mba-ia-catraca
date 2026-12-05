// HTML da vitrine, da página do evento (detalhe e compra) e de "Meus ingressos".
import type { SessionUser } from '../../auth/sessions.js';
import { formatDateTime } from '../../domain/dates.js';
import { formatCents } from '../../domain/money.js';
import type { SeatCounts } from '../../domain/seats.js';
import { ticketStatusLabel } from '../../domain/status.js';
import { html, type SafeHtml } from '../../web/html.js';
import type { EventRow } from '../events/index.js';
import type { UserTicketRow } from '../purchase/index.js';

export const MSG = {
  soldOut: 'Ingressos esgotados',
  invalidCard: 'Número do cartão deve ter 16 dígitos',
  eventNotAvailable: 'Evento não disponível',
  noTickets: 'Você ainda não tem ingressos',
  purchased: (code: string) => `Compra recebida: ingresso ${code} pendente`,
} as const;

const seatsText = (available: number) => html`Vagas disponíveis: <strong class="seats">${available}</strong>`;

export function storefrontPage(events: { event: EventRow; seats: SeatCounts | undefined }[]): SafeHtml {
  const items = events.map(({ event, seats }) => {
    const available = seats?.available ?? 0;
    return html`<li class="event">
<h2><a href="/events/${event.id}">${event.name}</a></h2>
<p>${formatDateTime(event.startsAt)} · ${event.venue}</p>
<p>${formatCents(event.priceCents)} · ${seatsText(available)}${available === 0 ? html` · <strong>${MSG.soldOut}</strong>` : ''}</p>
</li>`;
  });
  return html`<h1>Eventos à venda</h1>
${events.length === 0 ? html`<p>Nenhum evento à venda no momento.</p>` : html`<ul class="events">${items}</ul>`}`;
}

export function eventPage(
  event: EventRow,
  seats: SeatCounts,
  user: SessionUser | null | undefined,
  opts: { errors?: readonly string[]; cardNumber?: string } = {},
): SafeHtml {
  const errors = opts.errors ?? [];
  let purchase: SafeHtml;
  if (seats.available <= 0) {
    purchase = html`<p class="sold-out"><strong>${MSG.soldOut}</strong></p>`;
  } else if (!user) {
    purchase = html`<p><a href="/login?next=${encodeURIComponent(`/events/${event.id}`)}">Entrar para comprar</a></p>`;
  } else if (user.role !== 'participant') {
    purchase = html`<p>Apenas participantes compram ingressos.</p>`;
  } else {
    purchase = html`<form method="post" action="/events/${event.id}/purchase" id="purchase-form">
<label>Número do cartão (16 dígitos) <input name="cardNumber" inputmode="numeric" autocomplete="cc-number"
  maxlength="16" placeholder="4000000000000001" value="${opts.cardNumber ?? ''}" required></label>
<button type="submit">Comprar ingresso</button>
</form>`;
  }
  return html`<h1>${event.name}</h1>
<ul class="event-details">
<li>Data: ${formatDateTime(event.startsAt)}</li>
<li>Local: ${event.venue}</li>
<li>Preço: ${formatCents(event.priceCents)}</li>
<li>${seatsText(seats.available)}</li>
</ul>
${errors.length ? html`<ul class="errors" role="alert">${errors.map((e) => html`<li>${e}</li>`)}</ul>` : ''}
${purchase}
<p><a href="/">Voltar à vitrine</a></p>`;
}

export function notAvailablePage(): SafeHtml {
  return html`<h1>${MSG.eventNotAvailable}</h1><p><a href="/">Voltar à vitrine</a></p>`;
}

export function myTicketsPage(tickets: UserTicketRow[]): SafeHtml {
  if (tickets.length === 0) return html`<h1>Meus ingressos</h1><p>${MSG.noTickets}</p><p><a href="/">Ver eventos</a></p>`;
  return html`<h1>Meus ingressos</h1>
<table class="tickets">
<thead><tr><th>Evento</th><th>Data</th><th>Status</th><th>Código</th></tr></thead>
<tbody>${tickets.map(
    (t) => html`<tr data-ticket="${t.id}"><td>${t.eventName}</td><td>${formatDateTime(t.eventStartsAt)}</td><td class="status">${ticketStatusLabel(t.status)}</td><td><code>${t.code}</code></td></tr>`,
  )}</tbody>
</table>
<p>Recarregue a página para ver a resposta do pagamento.</p>`;
}
