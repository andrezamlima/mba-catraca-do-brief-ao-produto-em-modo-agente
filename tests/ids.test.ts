import { describe, expect, it } from 'vitest';
import { newId, newTicketCode, TICKET_CODE_ALPHABET } from '../src/ids.js';

describe('ids', () => {
  it('gera ids com prefixo + 10 caracteres base36', () => {
    for (const prefix of ['usr', 'evt', 'tkt'] as const) {
      expect(newId(prefix)).toMatch(new RegExp(`^${prefix}_[0-9a-z]{10}$`));
    }
  });

  it('ids não se repetem em 10 mil gerações', () => {
    const set = new Set(Array.from({ length: 10_000 }, () => newId('tkt')));
    expect(set.size).toBe(10_000);
  });

  it('alfabeto do código exclui Z, 0, O, 1 e I', () => {
    expect(TICKET_CODE_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXY23456789');
    for (const ch of ['Z', '0', 'O', '1', 'I']) expect(TICKET_CODE_ALPHABET).not.toContain(ch);
  });

  it('código do ingresso tem 8 caracteres do alfabeto e nunca é ZZZZZZZZ', () => {
    for (let i = 0; i < 5_000; i++) {
      const code = newTicketCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXY2-9]{8}$/);
      expect(code).not.toBe('ZZZZZZZZ');
    }
  });
});
