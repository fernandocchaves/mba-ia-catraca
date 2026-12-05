import { describe, expect, it } from 'vitest';
import { config } from '../src/config.js';
import { CARD_NUMBER_RE, decide, FAST_RESPONSE_VISIBLE_WITHIN_MS, gatewayRuleFor } from '../src/features/purchase/gateway.js';
import { GATEWAY_WORKER_INTERVAL_MS } from '../src/features/purchase/worker.js';

const NOW = new Date('2027-01-01T12:00:00Z');
const card = (last4: string) => `400000000000${last4}`;

describe('gateway simulado (C-F03-11, F03-AC07)', () => {
  it('tabela de finais do brief: 0001/0003 aprovam; 0002/0004 e outros recusam', () => {
    expect(gatewayRuleFor(card('0001'))).toMatchObject({ outcome: 'approved', minMs: 2000, maxMs: 4000 });
    expect(gatewayRuleFor(card('0002'))).toMatchObject({ outcome: 'declined', minMs: 2000, maxMs: 4000 });
    expect(gatewayRuleFor(card('0003'))).toMatchObject({ outcome: 'approved', minMs: 30000, maxMs: 40000 });
    expect(gatewayRuleFor(card('0004'))).toMatchObject({ outcome: 'declined', minMs: 30000, maxMs: 40000 });
    for (const other of ['0000', '0005', '1234', '9999', '0010']) {
      expect(gatewayRuleFor(card(other))).toMatchObject({ outcome: 'declined', minMs: 2000, maxMs: 4000 });
    }
  });

  it('com scale 1 o atraso fica dentro do intervalo (extremos e amostras aleatórias)', () => {
    const cases: [string, number, number][] = [['0001', 2000, 4000], ['0002', 2000, 4000], ['0003', 30000, 40000], ['0004', 30000, 40000], ['7777', 2000, 4000]];
    for (const [last4, min, max] of cases) {
      expect(decide(card(last4), NOW, 1, () => 0).delayMs).toBe(min);
      expect(decide(card(last4), NOW, 1, () => 0.999999).delayMs).toBeLessThanOrEqual(max);
      for (let i = 0; i < 200; i++) {
        const d = decide(card(last4), NOW, 1);
        expect(d.delayMs).toBeGreaterThanOrEqual(min);
        expect(d.delayMs).toBeLessThanOrEqual(max);
        expect(d.respondAt.getTime() - NOW.getTime()).toBe(d.delayMs);
      }
    }
  });

  it('GATEWAY_DELAY_SCALE multiplica o atraso; padrão vem do config', () => {
    expect(decide(card('0003'), NOW, 0.01, () => 0).delayMs).toBe(300);
    expect(decide(card('0001'), NOW, 0, () => 0.5).delayMs).toBe(0);
    const d = decide(card('0001'), NOW, undefined, () => 0);
    expect(d.delayMs).toBe(Math.round(2000 * config.gatewayDelayScale));
  });

  it('regressão (fluxo do avaliador, passos 5 e 8): resposta rápida fica visível em até 5 s', () => {
    // pior caso: maior atraso sorteado + um laço inteiro do worker + 1 s para a leitura
    for (const last4 of ['0001', '0002', '7777']) {
      const worst = decide(card(last4), NOW, 1, () => 0.999999).delayMs;
      expect(worst).toBeGreaterThanOrEqual(2000);
      expect(worst + GATEWAY_WORKER_INTERVAL_MS + 750).toBeLessThanOrEqual(FAST_RESPONSE_VISIBLE_WITHIN_MS);
    }
  });

  it('cartão válido = exatamente 16 dígitos', () => {
    expect(CARD_NUMBER_RE.test('4000000000000001')).toBe(true);
    for (const bad of ['123', '4000 0000 0000 0001', '40000000000000011', '400000000000000a', '', ' 4000000000000001']) {
      expect(CARD_NUMBER_RE.test(bad)).toBe(false);
    }
  });
});
