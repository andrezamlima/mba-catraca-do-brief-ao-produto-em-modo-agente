// F03 — gateway de pagamento simulado (esqueleto; implementação a seguir).
export type GatewayOutcome = 'approved' | 'declined';
export type GatewayDecision = { outcome: GatewayOutcome; delayMs: number };

export function simulateGateway(_cardNumber: string): GatewayDecision {
  throw new Error('F03: não implementado');
}
