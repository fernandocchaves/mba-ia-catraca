// HTML renderizado no servidor com escape automático.
//
//   html`<p>${user.name}</p>`        → escapa & < > " ' em toda interpolação
//   html`<ul>${items.map((i) => html`<li>${i}</li>`)}</ul>`  → arrays são concatenados
//   html`<div>${raw(trustedHtml)}</div>`  → raw() marca HTML confiável (use com cuidado)
//   null, undefined e false viram string vazia (útil para `${cond && html`...`}`).
//
// `html` devolve SafeHtml (não string) para que o tipo diferencie HTML pronto de texto cru.
// Use `String(x)` ou `x.toString()` para obter a string final.
import type { FastifyReply } from 'fastify';

export class SafeHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Marca uma string como HTML confiável (não será escapada). */
export function raw(trusted: string): SafeHtml {
  return new SafeHtml(trusted);
}

function render(value: unknown): string {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(render).join('');
  return escapeHtml(String(value));
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): SafeHtml {
  let out = strings[0] ?? '';
  for (let i = 0; i < values.length; i++) out += render(values[i]) + (strings[i + 1] ?? '');
  return new SafeHtml(out);
}

/** Envia um documento HTML completo (geralmente o resultado de `layout()`). */
export function page(reply: FastifyReply, doc: SafeHtml, status = 200): FastifyReply {
  return reply.code(status).type('text/html; charset=utf-8').send(doc.value);
}
