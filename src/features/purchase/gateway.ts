// Gateway de pagamento simulado (P-F03-2). Não há chave nem chamada externa: a "resposta" é
// decidida na compra (outcome + instante) e aplicada mais tarde pelo worker (worker.ts).
//
// Tabela do brief, pelo final do cartão:
//   0001 aprovado 2–5 s · 0002 recusado 2–5 s · 0003 aprovado 30–40 s · 0004 recusado 30–40 s
//   outro final: recusado 2–5 s
// O atraso é multiplicado por GATEWAY_DELAY_SCALE (padrão 1; só testes usam valores menores).
import { config } from '../../config.js';
import type { GatewayOutcome } from './tickets.js';

export type GatewayRule = { outcome: GatewayOutcome; minMs: number; maxMs: number };
export type GatewayDecision = { outcome: GatewayOutcome; respondAt: Date; delayMs: number };

const FAST = { minMs: 2_000, maxMs: 5_000 };
const SLOW = { minMs: 30_000, maxMs: 40_000 };

export const GATEWAY_RULES: Record<string, GatewayRule> = {
  '0001': { outcome: 'approved', ...FAST },
  '0002': { outcome: 'declined', ...FAST },
  '0003': { outcome: 'approved', ...SLOW },
  '0004': { outcome: 'declined', ...SLOW },
};
export const DEFAULT_GATEWAY_RULE: GatewayRule = { outcome: 'declined', ...FAST };

/** Cartão aceito: exatamente 16 dígitos (sem espaços). */
export const CARD_NUMBER_RE = /^\d{16}$/;

export function gatewayRuleFor(cardNumber: string): GatewayRule {
  return GATEWAY_RULES[cardNumber.slice(-4)] ?? DEFAULT_GATEWAY_RULE;
}

/**
 * Decide a resposta do gateway para o cartão: outcome pela tabela e `respondAt = now + atraso`,
 * com atraso uniforme no intervalo × `scale` (padrão: GATEWAY_DELAY_SCALE).
 */
export function decide(
  cardNumber: string,
  now: Date = new Date(),
  scale: number = config.gatewayDelayScale,
  random: () => number = Math.random,
): GatewayDecision {
  const rule = gatewayRuleFor(cardNumber);
  const base = rule.minMs + random() * (rule.maxMs - rule.minMs);
  const delayMs = Math.max(0, Math.round(base * scale));
  return { outcome: rule.outcome, respondAt: new Date(now.getTime() + delayMs), delayMs };
}
