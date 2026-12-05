#!/usr/bin/env node
// Fluxo do avaliador (docs/evaluator-flow.md), passos de produto 2 a 16, contra o produto no ar.
//
//   node scripts/evaluator-flow.mjs
//   WEB=http://localhost:3107 API=http://localhost:3107 node scripts/evaluator-flow.mjs
//
// Variáveis: WEB e API (padrão http://localhost:3000; API herda WEB se só WEB for dado) e KEY
// (padrão catraca-partner-dev-key; também lê PARTNER_API_KEY). Node puro (fetch nativo), sem
// dependências. Faz o que um avaliador humano faria: rotas web com cookies (formulários
// urlencoded, seguindo redirects) e a API de parceiros, com os tempos REAIS do gateway
// (~2 min). Nomes e e-mails são únicos por execução: pode rodar várias vezes no mesmo banco.
// Imprime OK/FAIL por verificação (com o passo) e um resumo; sai com código 1 se algo falhar.

const WEB = (process.env.WEB || 'http://localhost:3000').replace(/\/+$/, '');
const API = (process.env.API || process.env.WEB || 'http://localhost:3000').replace(/\/+$/, '');
const KEY = process.env.KEY || process.env.PARTNER_API_KEY || 'catraca-partner-dev-key';
const PASSWORD = 'catraca123';
const SEED = { orgA: 'org.a@catraca.dev', orgB: 'org.b@catraca.dev', participant: 'participante@catraca.dev' };
const RUN = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const CARD = { approveFast: '4000000000000001', approveSlow: '4000000000000003', declineSlow: '4000000000000004' };

// ---------------------------------------------------------------- saída e verificações
const started = Date.now();
const results = [];
let currentStep = 0;

function elapsed() {
  return `${((Date.now() - started) / 1000).toFixed(1).padStart(6)}s`;
}
function step(n, title) {
  currentStep = n;
  console.log(`\n[${elapsed()}] Passo ${n} — ${title}`);
}
function check(ok, label, detail) {
  results.push({ step: currentStep, ok: Boolean(ok), label });
  const extra = !ok && detail !== undefined ? ` — obtido: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : '';
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} [passo ${currentStep}] ${label}${extra}`);
  return Boolean(ok);
}
function info(msg) {
  console.log(`  ..   ${msg}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
/** Espera até `deadline` (epoch ms). */
async function waitUntil(deadline, why) {
  const ms = deadline - Date.now();
  if (ms > 0) {
    info(`aguardando ${(ms / 1000).toFixed(1)} s (${why})`);
    await sleep(ms);
  }
}
/** Repete `fn` a cada 250 ms até devolver algo truthy ou passar `deadline`; devolve o último valor. */
async function poll(fn, deadline) {
  let last;
  for (;;) {
    last = await fn();
    if (last.done || Date.now() >= deadline) return last;
    await sleep(250);
  }
}

// ---------------------------------------------------------------- datas (São Paulo, −03:00)
const pad = (n) => String(n).padStart(2, '0');
/** Valor de datetime-local no horário de São Paulo para o instante dado. */
function localValue(date) {
  const l = new Date(date.getTime() - 3 * 3600_000);
  return `${l.getUTCFullYear()}-${pad(l.getUTCMonth() + 1)}-${pad(l.getUTCDate())}T${pad(l.getUTCHours())}:${pad(l.getUTCMinutes())}`;
}
/** Mês seguinte, dia 15, 20:00 (São Paulo): sempre com folga de vários dias. */
function nextMonthValue() {
  const l = new Date(Date.now() - 3 * 3600_000);
  const y = l.getUTCMonth() === 11 ? l.getUTCFullYear() + 1 : l.getUTCFullYear();
  const m = (l.getUTCMonth() + 1) % 12;
  return `${y}-${pad(m + 1)}-15T20:00`;
}
const FUTURE = nextMonthValue();
const YESTERDAY = localValue(new Date(Date.now() - 24 * 3600_000));

// ---------------------------------------------------------------- HTML
function decode(s) {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
}
function flashOf(body) {
  const m = body.match(/<p class="flash" role="status">([\s\S]*?)<\/p>/);
  return m ? decode(m[1].trim()) : null;
}
function metricsOf(body) {
  const out = {};
  for (const m of body.matchAll(/data-metric="([a-zA-Z]+)">([^<]*)</g)) out[m[1]] = decode(m[2].trim());
  return out;
}
function fieldOf(body, name) {
  const m = body.match(new RegExp(`data-field="${name}">([^<]*)<`));
  return m ? decode(m[1].trim()) : null;
}
/** Linhas de "Meus ingressos": { eventName, status (rótulo), code }. */
function myTickets(body) {
  const rows = [];
  for (const m of body.matchAll(/<tr data-ticket="[^"]*">([\s\S]*?)<\/tr>/g)) {
    const cells = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => decode(c[1].replace(/<[^>]+>/g, '').trim()));
    rows.push({ eventName: cells[0], status: cells[2], code: cells[3] });
  }
  return rows;
}
const DASH_LABELS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];
const DASH_KEYS = ['confirmed', 'pending', 'checkIns', 'availableSeats', 'revenue', 'refunded'];
function dashboardText(m) {
  return DASH_KEYS.map((k, i) => `${DASH_LABELS[i]} ${m[k] ?? '?'}`).join(', ');
}

// ---------------------------------------------------------------- cliente web (cookies manuais)
class WebClient {
  constructor(name) {
    this.name = name;
    this.jar = new Map();
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  storeCookies(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const sc of list) {
      const [pair, ...attrs] = sc.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const expired = attrs.some((a) => {
        const [k, v = ''] = a.trim().split('=');
        if (k.toLowerCase() === 'max-age') return Number(v) <= 0;
        if (k.toLowerCase() === 'expires') return new Date(v).getTime() <= Date.now();
        return false;
      });
      if (expired || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  /** Requisição com cookies; segue redirects (302/303 → GET). Devolve { status, body, path, redirects }. */
  async request(method, path, { form, follow = true } = {}) {
    let url = new URL(path, WEB).toString();
    let init = { method, body: undefined, headers: {} };
    if (form) {
      init.body = new URLSearchParams(form).toString();
      init.headers['content-type'] = 'application/x-www-form-urlencoded';
    }
    const redirects = [];
    for (let hop = 0; hop < 10; hop++) {
      const headers = { ...init.headers };
      const cookie = this.cookieHeader();
      if (cookie) headers.cookie = cookie;
      const res = await fetch(url, { method: init.method, body: init.body, headers, redirect: 'manual' });
      this.storeCookies(res);
      const body = await res.text();
      const location = res.headers.get('location');
      if (follow && location && [301, 302, 303, 307, 308].includes(res.status)) {
        redirects.push({ status: res.status, location });
        url = new URL(location, url).toString();
        if (![307, 308].includes(res.status)) init = { method: 'GET', body: undefined, headers: {} };
        continue;
      }
      return { status: res.status, body, path: new URL(url).pathname + new URL(url).search, redirects, location };
    }
    throw new Error(`redirects demais em ${path}`);
  }
  get(path, opts) {
    return this.request('GET', path, opts);
  }
  post(path, form = {}, opts = {}) {
    return this.request('POST', path, { ...opts, form });
  }
  async login(email) {
    await this.get('/login'); // como no navegador: abre a página de login
    const res = await this.post('/login', { email, password: PASSWORD });
    const ok = res.redirects.length > 0 && res.redirects[0].status === 302 && this.jar.has('catraca_session');
    return { ok, res };
  }
}

// ---------------------------------------------------------------- API de parceiros
async function api(method, path, { json, key = KEY, rawBody } = {}) {
  const headers = {};
  if (key !== null) headers['x-api-key'] = key;
  let body;
  if (json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(json);
  } else if (rawBody !== undefined) {
    headers['content-type'] = 'application/json';
    body = rawBody;
  }
  const res = await fetch(`${API}/api/partner${path}`, { method, headers, body });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}
const listEvents = async () => {
  const r = await api('GET', '/events');
  return Array.isArray(r.data) ? r.data : [];
};
const findListed = async (id) => (await listEvents()).find((e) => e.id === id);
const buy = (eventId, cardNumber, buyerEmail = `parceiro.${RUN}@example.com`) =>
  api('POST', `/events/${encodeURIComponent(eventId)}/purchases`, { json: { buyerEmail, cardNumber } });
const getTicket = (id) => api('GET', `/tickets/${encodeURIComponent(id)}`);
async function waitTicketStatus(id, status, deadline) {
  return poll(async () => {
    const r = await getTicket(id);
    return { done: r.status === 200 && r.data?.status === status, value: r };
  }, deadline);
}

// ---------------------------------------------------------------- ações do organizador
const eventIdFromPath = (p) => (p.match(/^\/org\/events\/([^/?#]+)$/) || [])[1] ?? null;

async function createEvent(client, { name, capacity, price, startsAt = FUTURE, venue = 'Bar do Fluxo' }) {
  const res = await client.post('/org/events', { name, startsAt, venue, capacity: String(capacity), price });
  return { res, id: eventIdFromPath(res.path) };
}
async function publish(client, id) {
  return client.post(`/org/events/${id}/publish`);
}
async function dashboard(client, id) {
  const res = await client.get(`/org/events/${id}`);
  return { res, m: metricsOf(res.body) };
}
async function checkin(client, id, code) {
  const res = await client.post(`/org/events/${id}/checkin`, { code });
  return { res, flash: flashOf(res.body) };
}
function expectDashboard(label, m, expected) {
  const ok = DASH_KEYS.every((k) => m[k] === expected[k]);
  return check(ok, `${label}: ${dashboardText(expected)}`, dashboardText(m));
}

// ================================================================ fluxo
async function main() {
  console.log(`Fluxo do avaliador — WEB=${WEB} API=${API} execução ${RUN}`);
  console.log(`Data dos eventos: ${FUTURE} (São Paulo); ontem: ${YESTERDAY}`);
  const health = await fetch(`${WEB}/healthz`).catch((e) => ({ ok: false, status: String(e.cause?.code || e.message) }));
  if (!health.ok) {
    console.error(`Produto não responde em ${WEB}/healthz (${health.status}). Suba com ./scripts/up.sh.`);
    process.exit(2);
  }

  const names = {
    e1: `E1 Jazz ${RUN}`,
    bad: `Ontem ${RUN}`,
    e2: `E2 B ${RUN}`,
    e3: `E3 Cancelado ${RUN}`,
    e4: `E4 Rajada ${RUN}`,
    e5: `E5 Rajada ${RUN}`,
  };
  const A = new WebClient('organizador A');
  const B = new WebClient('organizador B');
  const P = new WebClient('participante novo');
  const S = new WebClient('participante da seed');
  const V = new WebClient('visitante');

  // ------------------------------------------------------------ passo 2
  step(2, 'A cria E1 (lotação 2, R$ 100,00, mês seguinte) sem publicar; não aparece na vitrine nem na API');
  check((await A.login(SEED.orgA)).ok, `login do organizador A (${SEED.orgA})`);
  const e1 = await createEvent(A, { name: names.e1, capacity: 2, price: '100,00' });
  const E1 = e1.id;
  check(e1.res.status === 200 && E1, `E1 criado e redirecionado para a página de gestão (${e1.res.path})`, `${e1.res.status} ${e1.res.path}`);
  if (!E1) throw new Error('sem E1 não há como seguir');
  check(fieldOf(e1.res.body, 'status') === 'rascunho', 'E1 nasce como rascunho', fieldOf(e1.res.body, 'status'));
  const vit2 = await V.get('/');
  check(vit2.status === 200 && !vit2.body.includes(names.e1) && !vit2.body.includes(E1), 'deslogado: a vitrine não mostra E1');
  const list2 = await api('GET', '/events');
  check(list2.status === 200 && Array.isArray(list2.data) && !list2.data.some((e) => e.id === E1),
    'listagem da API não mostra E1', list2.status);

  // ------------------------------------------------------------ passo 3
  step(3, 'A tenta criar evento com a data de ontem: rejeitado');
  const bad = await createEvent(A, { name: names.bad, capacity: 2, price: '100,00', startsAt: YESTERDAY });
  check(bad.res.status === 422 && bad.res.redirects.length === 0, 'criação com data de ontem rejeitada (422, sem redirect)', bad.res.status);
  check(bad.res.body.includes('A data de início precisa estar no futuro'), 'mensagem "A data de início precisa estar no futuro"');
  const listA3 = await A.get('/org/events');
  check(!listA3.body.includes(names.bad), 'nenhum evento criado com a data de ontem');

  // ------------------------------------------------------------ passo 4
  step(4, 'A publica E1: vitrine e API (availableSeats 2, priceCents 10000)');
  const pub1 = await publish(A, E1);
  check(pub1.status === 200 && flashOf(pub1.body) === 'Evento publicado' && fieldOf(pub1.body, 'status') === 'publicado',
    'E1 publicado', `${pub1.status} ${flashOf(pub1.body)}`);
  const vit4 = await V.get('/');
  check(vit4.body.includes(names.e1) && vit4.body.includes(`/events/${E1}`), 'E1 aparece na vitrine (deslogado)');
  const l4 = await findListed(E1);
  check(l4 && l4.availableSeats === 2 && l4.priceCents === 10000 && l4.name === names.e1,
    `E1 na listagem da API com availableSeats 2 e priceCents 10000 ($E1=${E1})`, l4);

  // ------------------------------------------------------------ passo 5
  step(5, 'Participante novo (pela interface) compra E1 na vitrine com 4000000000000001');
  const pEmail = `participante.${RUN}@example.com`;
  await P.get('/signup');
  const signup = await P.post('/signup', { name: `Participante ${RUN}`, email: pEmail, password: PASSWORD });
  check(signup.status === 200 && signup.redirects[0]?.status === 302 && P.jar.has('catraca_session') && signup.body.includes('Meus ingressos'),
    `conta criada e logada (${pEmail})`, `${signup.status} ${flashOf(signup.body)}`);
  const evPage = await P.get(`/events/${E1}`);
  check(evPage.status === 200 && evPage.body.includes('id="purchase-form"'), 'página de E1 oferece a compra');
  const t5time = Date.now(); // relógio começa ANTES do clique em comprar
  const buy5 = await P.post(`/events/${E1}/purchase`, { cardNumber: CARD.approveFast });
  const mine = myTickets(buy5.body).filter((t) => t.eventName === names.e1);
  check(buy5.status === 200 && buy5.path === '/me/tickets' && mine.length === 1 && mine[0].status === 'pendente',
    'em "Meus ingressos" o ingresso aparece pendente', { status: buy5.status, path: buy5.path, mine });
  const C1 = mine[0]?.code;
  const conf5 = await poll(async () => {
    const r = await P.get('/me/tickets');
    const row = myTickets(r.body).find((t) => t.eventName === names.e1);
    return { done: row?.status === 'confirmado', value: row };
  }, t5time + 5000);
  const conf5At = ((Date.now() - t5time) / 1000).toFixed(1);
  check(conf5.done && Date.now() - t5time <= 5000, `recarregando, confirmado em até 5 s (${conf5At} s); C1=${C1}`, conf5.value);

  // ------------------------------------------------------------ passo 6
  step(6, 'Compra de E1 pela API com 4000000000000004 → 202 pending; availableSeats 0');
  const t6start = Date.now();
  const b6 = await buy(E1, CARD.declineSlow);
  const t6time = Date.now();
  const T2 = b6.data?.ticketId;
  const C2 = b6.data?.code;
  check(b6.status === 202 && b6.data?.status === 'pending' && typeof T2 === 'string' && typeof C2 === 'string',
    `202 com pending ($T2=${T2}, C2=${C2})`, b6);
  const l6 = await findListed(E1);
  check(l6?.availableSeats === 0, 'listagem mostra E1 com availableSeats 0', l6);

  // ------------------------------------------------------------ passo 7
  step(7, 'Antes de 30 s do passo 6: API 0001 → 409 sold_out; vitrine mostra "Ingressos esgotados"');
  const b7 = await buy(E1, CARD.approveFast);
  check(b7.status === 409 && b7.data?.error === 'sold_out', '409 {"error":"sold_out"}', b7);
  const p7 = await P.get(`/events/${E1}`);
  check(p7.body.includes('Ingressos esgotados') && !p7.body.includes('id="purchase-form"'),
    'vitrine exibe "Ingressos esgotados" para o participante do passo 5 (sem formulário de compra)');
  const p7b = await P.post(`/events/${E1}/purchase`, { cardNumber: CARD.approveFast });
  check(p7b.status === 409 && p7b.body.includes('Ingressos esgotados'), 'tentativa de compra na vitrine responde "Ingressos esgotados"', p7b.status);
  check(Date.now() - t6start < 30_000, `verificações feitas antes de 30 s do passo 6 (${((Date.now() - t6start) / 1000).toFixed(1)} s)`);

  // ------------------------------------------------------------ passo 8
  step(8, 'Passados 45 s do passo 6: T2 declined, availableSeats 1; T3 (0001) confirmed em até 5 s');
  await waitUntil(t6time + 45_000, '45 s da compra de T2');
  const g8 = await getTicket(T2);
  check(g8.status === 200 && g8.data?.status === 'declined', '$T2 está declined', g8);
  const l8 = await findListed(E1);
  check(l8?.availableSeats === 1, 'E1 volta a ter availableSeats 1', l8);
  const t8time = Date.now();
  const b8 = await buy(E1, CARD.approveFast);
  const T3 = b8.data?.ticketId;
  check(b8.status === 202 && b8.data?.status === 'pending', `T3 comprado (202 pending, ${T3})`, b8);
  const w8 = await waitTicketStatus(T3, 'confirmed', t8time + 5000);
  check(w8.done && Date.now() - t8time <= 5000, `T3 confirmed em até 5 s (${((Date.now() - t8time) / 1000).toFixed(1)} s)`, w8.value?.data);

  // ------------------------------------------------------------ passo 9
  step(9, 'A: lotação 1 rejeitada; preço R$ 150,00 e lotação 3 aceitos; T4; painel 3/0/0/0/R$ 350,00/0');
  const edit = (capacity, price) => A.post(`/org/events/${E1}`, { name: names.e1, startsAt: FUTURE, venue: 'Bar do Fluxo', capacity, price });
  const r9a = await edit('1', '100,00');
  check(r9a.status === 422 && r9a.redirects.length === 0 && r9a.body.includes('A lotação não pode ser menor que as vagas ocupadas'),
    'reduzir a lotação para 1 é rejeitado', `${r9a.status}`);
  const a9 = await A.get(`/org/events/${E1}`);
  check(fieldOf(a9.body, 'capacity') === '2', 'lotação de E1 continua 2', fieldOf(a9.body, 'capacity'));
  const r9b = await edit('3', '150,00');
  check(r9b.status === 200 && r9b.redirects[0]?.status === 302 && flashOf(r9b.body) === 'Evento atualizado'
    && fieldOf(r9b.body, 'capacity') === '3' && fieldOf(r9b.body, 'price') === 'R$ 150,00',
    'preço R$ 150,00 e lotação 3 aceitos', { status: r9b.status, flash: flashOf(r9b.body), cap: fieldOf(r9b.body, 'capacity'), price: fieldOf(r9b.body, 'price') });
  const l9 = await findListed(E1);
  check(l9?.priceCents === 15000 && l9?.availableSeats === 1, 'API mostra priceCents 15000 e availableSeats 1', l9);
  const t9time = Date.now();
  const b9 = await buy(E1, CARD.approveFast);
  const T4 = b9.data?.ticketId;
  check(b9.status === 202 && b9.data?.status === 'pending', `T4 comprado (202 pending, ${T4})`, b9);
  const w9 = await waitTicketStatus(T4, 'confirmed', t9time + 6000);
  check(w9.done, 'T4 confirmed', w9.value?.data);
  const d9 = await dashboard(A, E1);
  check(DASH_LABELS.every((l) => d9.res.body.includes(`<dt>${l}</dt>`)), `painel com os rótulos ${DASH_LABELS.join(', ')}`);
  expectDashboard('painel de E1', d9.m, { confirmed: '3', pending: '0', checkIns: '0', availableSeats: '0', revenue: 'R$ 350,00', refunded: '0' });

  // ------------------------------------------------------------ passo 10
  step(10, 'Check-in de E1: C1, C1 de novo, C2, ZZZZZZZZ; painel Check-ins 1');
  check((await checkin(A, E1, C1)).flash === 'Entrada liberada', 'C1 → Entrada liberada');
  check((await checkin(A, E1, C1)).flash === 'Ingresso já utilizado', 'C1 de novo → Ingresso já utilizado');
  const c2 = await checkin(A, E1, C2);
  check(c2.flash === 'Ingresso não confirmado', 'C2 → Ingresso não confirmado', c2.flash);
  const zz = await checkin(A, E1, 'ZZZZZZZZ');
  check(zz.flash === 'Ingresso inválido para este evento', 'ZZZZZZZZ → Ingresso inválido para este evento', zz.flash);
  const d10 = await dashboard(A, E1);
  expectDashboard('painel de E1', d10.m, { confirmed: '3', pending: '0', checkIns: '1', availableSeats: '0', revenue: 'R$ 350,00', refunded: '0' });
  const E1_URL = `/org/events/${E1}`;
  check(d10.res.body.includes(`href="${E1_URL}"`), `endereço da página de gestão copiado (${E1_URL})`);
  // Dados de E1 que não podem vazar para quem não é o dono.
  const e1Secrets = [names.e1, C1, C2, 'R$ 350,00', 'R$ 150,00', 'data-metric', 'Bar do Fluxo', T2, T3, T4].filter(Boolean);
  const leaks = (body) => e1Secrets.filter((s) => body.includes(s));

  // ------------------------------------------------------------ passo 11
  step(11, 'Organizador B, participante da seed e visitante não veem E1; E2 de B; C3 inválido em E1');
  check((await B.login(SEED.orgB)).ok, `login do organizador B (${SEED.orgB})`);
  const bList = await B.get('/org/events');
  check(bList.status === 200 && !bList.body.includes(E1) && !bList.body.includes(names.e1), 'lista de eventos de B não mostra E1');
  const bE1 = await B.get(E1_URL);
  check(bE1.status === 404 && leaks(bE1.body).length === 0, `B abre ${E1_URL}: ${bE1.status}, sem nome, números nem ingressos de E1`, { status: bE1.status, vaza: leaks(bE1.body) });
  const bTry = await B.post(`${E1_URL}/checkin`, { code: C1 });
  check(bTry.status === 404 && leaks(bTry.body).length === 0, 'B também não opera E1 (check-in → 404 sem dados)', { status: bTry.status, vaza: leaks(bTry.body) });
  const e2 = await createEvent(B, { name: names.e2, capacity: 1, price: '20,00' });
  check(e2.id && (await publish(B, e2.id)).status === 200, 'B cria e publica E2 (lotação 1, R$ 20,00)');
  const e2Listed = (await listEvents()).find((e) => e.name === names.e2);
  const E2 = e2Listed?.id;
  check(E2 && E2 === e2.id && e2Listed.priceCents === 2000 && e2Listed.availableSeats === 1, `id de E2 pego na listagem da API (${E2})`, e2Listed);
  const b11 = await buy(E2, CARD.approveFast);
  const C3 = b11.data?.code;
  check(b11.status === 202 && b11.data?.status === 'pending' && C3, `E2 comprado pela API (C3=${C3})`, b11);
  check((await S.login(SEED.participant)).ok, `login do participante da seed (${SEED.participant})`);
  const sE1 = await S.get(E1_URL);
  check(sE1.status === 403 && leaks(sE1.body).length === 0, `participante da seed abre ${E1_URL}: ${sE1.status}, sem dados de E1`, { status: sE1.status, vaza: leaks(sE1.body) });
  const vE1 = await V.get(E1_URL);
  check(vE1.redirects[0]?.status === 302 && vE1.path.startsWith('/login') && leaks(vE1.body).length === 0,
    `deslogado abre ${E1_URL}: vai para o login, sem dados de E1`, { status: vE1.status, path: vE1.path, vaza: leaks(vE1.body) });
  const c3 = await checkin(A, E1, C3);
  check(c3.flash === 'Ingresso inválido para este evento', 'de volta como A: C3 no check-in de E1 → Ingresso inválido para este evento', c3.flash);

  // ------------------------------------------------------------ passo 12
  step(12, 'A cria e publica E3 (lotação 5, R$ 50,00); T5 (0003) e T6 (0001); T6 confirmed; cancela E3 antes de 30 s de T5');
  const e3 = await createEvent(A, { name: names.e3, capacity: 5, price: '50,00' });
  const E3 = e3.id;
  check(E3 && (await publish(A, E3)).status === 200, `E3 criado e publicado ($E3=${E3})`);
  const mgmt3 = await A.get(`/org/events/${E3}`);
  check(mgmt3.status === 200 && mgmt3.body.includes('id="cancel-form"'), 'página de gestão de E3 aberta (com o botão de cancelar)');
  const t12start = Date.now(); // para "antes de 30 s" (conta a partir do envio)
  const b12a = await buy(E3, CARD.approveSlow);
  const t12time = Date.now(); // para "passados 45 s" (conta a partir da resposta)
  const T5 = b12a.data?.ticketId;
  const b12b = await buy(E3, CARD.approveFast);
  const T6 = b12b.data?.ticketId;
  const C6 = b12b.data?.code;
  check(b12a.status === 202 && b12a.data?.status === 'pending', `T5 (0003) 202 pending ($T5=${T5})`, b12a);
  check(b12b.status === 202 && b12b.data?.status === 'pending', `T6 (0001) 202 pending ($T6=${T6}, C6=${C6})`, b12b);
  const w12 = await waitTicketStatus(T6, 'confirmed', t12time + 6000);
  check(w12.done, 'T6 confirmed', w12.value?.data);
  const t5Before = await getTicket(T5);
  check(t5Before.data?.status === 'pending', 'T5 ainda pending antes do cancelamento', t5Before.data);
  const cancel = await A.post(`/org/events/${E3}/cancel`);
  const cancelTime = Date.now();
  check(cancelTime - t12start < 30_000, `cancelado antes de 30 s da compra de T5 (${((cancelTime - t12start) / 1000).toFixed(1)} s)`);
  check(cancel.status === 200 && fieldOf(cancel.body, 'status') === 'cancelado', 'E3 cancelado', { status: cancel.status, flash: flashOf(cancel.body) });

  // ------------------------------------------------------------ passo 13
  step(13, 'E3 sai da vitrine e da API; compra → 404; em até 10 s T6 refunded e T5 cancelled; gestão sem edição');
  const vit13 = await V.get('/');
  check(!vit13.body.includes(names.e3) && !vit13.body.includes(E3), 'E3 saiu da vitrine');
  check(!(await listEvents()).some((e) => e.id === E3), 'E3 saiu da listagem da API');
  const b13 = await buy(E3, CARD.approveFast);
  check(b13.status === 404 && b13.data?.error === 'event_not_available', '404 {"error":"event_not_available"}', b13);
  const w13 = await poll(async () => {
    const [t6, t5] = await Promise.all([getTicket(T6), getTicket(T5)]);
    return { done: t6.data?.status === 'refunded' && t5.data?.status === 'cancelled', value: { T6: t6.data?.status, T5: t5.data?.status } };
  }, cancelTime + 10_000);
  check(w13.done && Date.now() - cancelTime <= 10_000, `em até 10 s: T6 refunded e T5 cancelled (${((Date.now() - cancelTime) / 1000).toFixed(1)} s)`, w13.value);
  const g13 = await A.get(`/org/events/${E3}`);
  check(g13.status === 200 && !g13.body.includes('id="event-form"') && !g13.body.includes('Salvar alterações'),
    'página de gestão de E3 não oferece o formulário de edição');
  const e13 = await A.post(`/org/events/${E3}`, { name: `${names.e3} editado`, startsAt: FUTURE, venue: 'Outro', capacity: '9', price: '1,00' });
  const g13b = await A.get(`/org/events/${E3}`);
  check(e13.status >= 400 && !g13b.body.includes(`${names.e3} editado`) && fieldOf(g13b.body, 'capacity') === '5',
    'tentativa de edição de E3 é rejeitada e nada muda', e13.status);
  const r13 = await A.post(`/org/events/${E3}/publish`);
  check(fieldOf(r13.body, 'status') === 'cancelado' && !(await listEvents()).some((e) => e.id === E3), 'E3 não pode ser republicado');

  // ------------------------------------------------------------ passo 14
  step(14, 'Passados 45 s de T5: T5 continua cancelled; C6 → Evento cancelado; painel de E3 0/0/0/0/R$ 0,00/1');
  await waitUntil(t12time + 45_000, '45 s da compra de T5');
  const g14 = await getTicket(T5);
  check(g14.data?.status === 'cancelled', '$T5 continua cancelled', g14.data);
  const g14b = await getTicket(T6);
  check(g14b.data?.status === 'refunded', '$T6 continua refunded', g14b.data);
  const page14 = await A.get(`/org/events/${E3}`);
  const hasField = page14.body.includes(`action="/org/events/${E3}/checkin"`);
  if (hasField) {
    const c6 = await checkin(A, E3, C6);
    check(c6.flash === 'Evento cancelado', 'C6 no check-in de E3 → Evento cancelado', c6.flash);
  } else {
    check(page14.body.includes('Evento cancelado'), 'check-in de E3: "Evento cancelado" no lugar do campo');
  }
  const d14 = await dashboard(A, E3);
  expectDashboard('painel de E3', d14.m, { confirmed: '0', pending: '0', checkIns: '0', availableSeats: '0', revenue: 'R$ 0,00', refunded: '1' });

  // ------------------------------------------------------------ passo 15
  step(15, '30 compras simultâneas pela API em E4 e E5 (lotação 5, R$ 10,00): 5×202, 25×409; painel 5 e 0');
  for (const key of ['e4', 'e5']) {
    const label = key.toUpperCase();
    const ev = await createEvent(A, { name: names[key], capacity: 5, price: '10,00' });
    check(ev.id && (await publish(A, ev.id)).status === 200, `${label} criado e publicado (${ev.id})`);
    // Todas as 30 requisições são disparadas antes de qualquer resposta (como xargs -P 30).
    const burstTime = Date.now();
    const burst = await Promise.all(
      Array.from({ length: 30 }, (_, i) => buy(ev.id, CARD.approveFast, `rajada.${RUN}.${key}.${i}@example.com`)),
    );
    const n202 = burst.filter((r) => r.status === 202 && r.data?.status === 'pending').length;
    const n409 = burst.filter((r) => r.status === 409 && r.data?.error === 'sold_out').length;
    check(n202 === 5 && n409 === 25, `${label}: exatamente 5 respostas 202 e 25 409 (obtido ${n202}/${n409})`,
      burst.map((r) => r.status).join(','));
    const w15 = await poll(async () => {
      const d = await dashboard(A, ev.id);
      return { done: d.m.confirmed === '5' && d.m.availableSeats === '0', value: d.m };
    }, burstTime + 10_000);
    check(w15.done && Date.now() - burstTime <= 10_000,
      `${label}: em até 10 s o painel mostra Confirmados 5 e Vagas disponíveis 0 (${((Date.now() - burstTime) / 1000).toFixed(1)} s)`,
      dashboardText(w15.value));
  }

  // ------------------------------------------------------------ passo 16
  step(16, 'API: 401 sem chave e com chave errada nas três rotas; 422 com cartão "123"; 404 ticket_not_found');
  const routes = [
    ['GET', '/events', undefined],
    ['POST', `/events/${E1}/purchases`, { buyerEmail: `x.${RUN}@example.com`, cardNumber: CARD.approveFast }],
    ['GET', `/tickets/${T3}`, undefined],
  ];
  for (const [method, path, json] of routes) {
    for (const [desc, key] of [['sem o cabeçalho', null], ['com chave errada', 'chave-errada']]) {
      const r = await api(method, path, { key, json });
      check(r.status === 401 && r.data?.error === 'unauthorized' && Object.keys(r.data).length === 1,
        `${method} /api/partner${path.replace(/\/(evt|tkt)_[^/]+/g, '/$1_…')} ${desc} → 401 {"error":"unauthorized"}`, r);
    }
  }
  const r422 = await api('POST', `/events/${E1}/purchases`, { json: { buyerEmail: `x.${RUN}@example.com`, cardNumber: '123' } });
  check(r422.status === 422 && r422.data?.error === 'invalid_request', 'compra com "cardNumber":"123" → 422 {"error":"invalid_request"}', r422);
  const r404 = await getTicket(`tkt_inexistente_${RUN}`);
  check(r404.status === 404 && r404.data?.error === 'ticket_not_found', 'ticketId inexistente → 404 {"error":"ticket_not_found"}', r404);
}

main()
  .catch((err) => {
    results.push({ step: currentStep, ok: false, label: `erro inesperado: ${err.message}` });
    console.log(`  FAIL [passo ${currentStep}] erro inesperado: ${err.stack || err.message}`);
  })
  .finally(() => {
    const failed = results.filter((r) => !r.ok);
    const byStep = new Map();
    for (const r of results) {
      const s = byStep.get(r.step) ?? { ok: 0, fail: 0 };
      if (r.ok) s.ok++;
      else s.fail++;
      byStep.set(r.step, s);
    }
    console.log('\nResumo por passo:');
    for (const [s, c] of [...byStep].sort((a, b) => a[0] - b[0])) {
      console.log(`  passo ${String(s).padStart(2)}: ${c.fail === 0 ? 'OK  ' : 'FAIL'} (${c.ok} OK, ${c.fail} FAIL)`);
    }
    console.log(`\n${results.length - failed.length}/${results.length} verificações OK em ${((Date.now() - started) / 1000).toFixed(1)} s (execução ${RUN}).`);
    if (failed.length) {
      console.log(`FALHOU: ${failed.length} verificação(ões):`);
      for (const r of failed) console.log(`  - [passo ${r.step}] ${r.label}`);
      process.exitCode = 1;
    } else {
      console.log('FLUXO OK');
    }
  });
