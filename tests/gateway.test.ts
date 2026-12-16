import { describe, expect, it } from 'vitest';
import { simulateGateway } from '../src/domain/gateway.js';

const card = (end: string) => `400000000000${end}`;

describe('gateway simulado (faixas do brief, escala 1)', () => {
  const cases: [string, 'approved' | 'declined', number, number][] = [
    ['0001', 'approved', 2000, 5000],
    ['0002', 'declined', 2000, 5000],
    ['0003', 'approved', 30000, 40000],
    ['0004', 'declined', 30000, 40000],
    ['0005', 'declined', 2000, 5000],
    ['9999', 'declined', 2000, 5000],
  ];
  for (const [end, outcome, min, max] of cases) {
    it(`final ${end} → ${outcome} em ${min / 1000}–${max / 1000} s`, () => {
      for (let i = 0; i < 200; i++) {
        const d = simulateGateway(card(end), 1);
        expect(d.outcome).toBe(outcome);
        expect(d.delayMs).toBeGreaterThanOrEqual(min);
        expect(d.delayMs).toBeLessThanOrEqual(max);
      }
    });
  }

  it('atrasos ficam dentro da folga da spec (2–4 s e 30–37 s) para o polling do worker', () => {
    for (let i = 0; i < 200; i++) {
      expect(simulateGateway(card('0001'), 1).delayMs).toBeLessThanOrEqual(4000);
      expect(simulateGateway(card('0004'), 1).delayMs).toBeLessThanOrEqual(37000);
    }
  });

  it('o atraso é multiplicado pela escala', () => {
    const d = simulateGateway(card('0003'), 0.01);
    expect(d.delayMs).toBeGreaterThanOrEqual(300);
    expect(d.delayMs).toBeLessThanOrEqual(370);
  });
});
