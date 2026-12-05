// Seção "Check-in" da página de gestão (P-F02-2, order 20). A mensagem do último check-in
// aparece no flash da página (<p class="flash" role="status">) depois do POST.
import { html } from '../../web/html.js';
import { registerManagementSection, type ManagementSection } from '../events/index.js';

export const checkinSection: ManagementSection = {
  id: 'checkin',
  order: 20,
  title: 'Check-in',
  render: ({ event }) => html`<form method="post" action="/org/events/${event.id}/checkin">
<label>Código do ingresso <input name="code" required autocomplete="off" autocapitalize="characters" spellcheck="false"></label>
<button type="submit">Validar</button>
</form>`,
};

export function registerCheckinSection(): void {
  registerManagementSection(checkinSection);
}
