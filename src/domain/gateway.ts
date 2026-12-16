// F03 — gateway de pagamento simulado. Decide o resultado pelo final do cartão
// e o atraso da resposta; quem aplica a resposta é o worker (gatewayWorker.ts).
import { randomInt } from 'node:crypto';
import { config } from '../config.js';

export type GatewayOutcome = 'approved' | 'declined';
export type GatewayDecision = { outcome: GatewayOutcome; delayMs: number };

type Rule = { outcome: GatewayOutcome; minMs: number; maxMs: number };

const FAST = { minMs: 2000, maxMs: 4000 } as const; // brief: 2–5 s (folga para o polling)
const SLOW = { minMs: 30000, maxMs: 37000 } as const; // brief: 30–40 s

/** Regras por final do cartão (spec F03). Qualquer outro final → recusado rápido. */
export const GATEWAY_RULES: Record<string, Rule> = {
  '0001': { outcome: 'approved', ...FAST },
  '0002': { outcome: 'declined', ...FAST },
  '0003': { outcome: 'approved', ...SLOW },
  '0004': { outcome: 'declined', ...SLOW },
};
export const DEFAULT_RULE: Rule = { outcome: 'declined', ...FAST };

export function gatewayRule(cardNumber: string): Rule {
  return GATEWAY_RULES[cardNumber.slice(-4)] ?? DEFAULT_RULE;
}

/**
 * Resultado e atraso da resposta do gateway para o cartão. O atraso é sorteado na faixa
 * da regra e multiplicado por `scale` (GATEWAY_DELAY_SCALE; os testes usam 0.01).
 */
export function simulateGateway(cardNumber: string, scale: number = config.GATEWAY_DELAY_SCALE): GatewayDecision {
  const rule = gatewayRule(cardNumber);
  const base = randomInt(rule.minMs, rule.maxMs + 1);
  return { outcome: rule.outcome, delayMs: Math.round(base * scale) };
}
