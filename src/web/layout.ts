// Layout comum das páginas: <!doctype>, <title>, navegação por papel e mensagem flash.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { SessionUser } from '../auth/sessions.js';
import { readFlash } from './flash.js';
import { html, page, raw, type SafeHtml } from './html.js';

export type LayoutOptions = { user?: SessionUser | null; flash?: string | null };

function nav(user: SessionUser | null | undefined): SafeHtml {
  const logout = html`<form method="post" action="/logout" class="inline"><button type="submit">Sair</button></form>`;
  if (!user) {
    return html`<a href="/">Vitrine</a> · <a href="/login">Entrar</a> · <a href="/signup">Criar conta</a>`;
  }
  if (user.role === 'organizer') {
    return html`<a href="/org/events">Meus eventos</a> · <span class="who">${user.name}</span> ${logout}`;
  }
  return html`<a href="/">Vitrine</a> · <a href="/me/tickets">Meus ingressos</a> · <span class="who">${user.name}</span> ${logout}`;
}

// CSS constante do código (confiável, inserido com raw).
const STYLE = `body{font-family:system-ui,sans-serif;max-width:56rem;margin:1rem auto;padding:0 1rem;line-height:1.4}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #ccc;padding-bottom:.5rem}
form.inline{display:inline}.flash{background:#fff7d6;border:1px solid #e0c200;padding:.5rem}
.errors{color:#a00}table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:.25rem .5rem;text-align:left}
label{display:block;margin:.5rem 0}`;

export function layout(title: string, body: SafeHtml, opts: LayoutOptions = {}): SafeHtml {
  return html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Catraca</title>
<style>${raw(STYLE)}</style>
</head>
<body>
<header><strong><a href="/">Catraca</a></strong><nav>${nav(opts.user)}</nav></header>
${opts.flash ? html`<p class="flash" role="status">${opts.flash}</p>` : ''}
<main>
${body}
</main>
</body>
</html>`;
}

export type RenderOptions = { title: string; body: SafeHtml; status?: number; flash?: string | null };

/**
 * Atalho para rotas: monta o layout com `request.user` e o flash pendente (consumindo-o)
 * e envia. `flash` explícito tem prioridade (ex.: re-render 422 com mensagem).
 */
export function renderPage(request: FastifyRequest, reply: FastifyReply, opts: RenderOptions): FastifyReply {
  const pending = readFlash(request, reply);
  const doc = layout(opts.title, opts.body, { user: request.user, flash: opts.flash ?? pending });
  return page(reply, doc, opts.status ?? 200);
}
