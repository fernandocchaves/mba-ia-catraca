// Configuração lida do ambiente. Todos os valores têm default para que
// `./scripts/up.sh` funcione sem nenhuma variável obrigatória.
function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Variável ${name} inválida: ${raw}`);
  return n;
}

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca',
  port: num('PORT', 3000),
  host: process.env.HOST ?? '0.0.0.0',
  /** Chave única da API de parceiros (F04). */
  partnerApiKey: process.env.PARTNER_API_KEY || 'catraca-partner-dev-key',
  /** Multiplicador dos atrasos do gateway simulado (F03). Só testes usam valores < 1. */
  gatewayDelayScale: num('GATEWAY_DELAY_SCALE', 1),
  sessionTtlHours: num('SESSION_TTL_HOURS', 12),
};

export type Config = typeof config;
