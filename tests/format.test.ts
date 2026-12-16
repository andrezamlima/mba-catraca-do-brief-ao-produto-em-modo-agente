import { describe, expect, it } from 'vitest';
import {
  formatBRL,
  formatDateTimeBR,
  formatLocalDateTimeInput,
  formatPriceInput,
  formatStartsAtIso,
  parseLocalDateTime,
  parsePriceToCents,
} from '../src/domain/format.js';

describe('parsePriceToCents', () => {
  it.each([
    ['100', 10000],
    ['100,00', 10000],
    ['100.00', 10000],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['0,5', 50],
    ['0,01', 1],
    [' R$ 150,00 ', 15000],
    ['999.999,99', 99999999],
    ['12.345.678,90', null],
  ])('%s → %s', (raw, cents) => {
    expect(parsePriceToCents(raw)).toBe(cents);
  });

  it.each(['', '0', '0,00', '-10', 'abc', '10,999', '1,234.56', '1.23.4', '1,2,3', '10 reais', '1e3'])('rejeita %j', (raw) => {
    expect(parsePriceToCents(raw)).toBeNull();
  });

  it('rejeita tipos não-string', () => {
    expect(parsePriceToCents(undefined)).toBeNull();
    expect(parsePriceToCents(null)).toBeNull();
    expect(parsePriceToCents(['100'])).toBeNull();
  });
});

describe('formatBRL / formatPriceInput', () => {
  it.each([
    [10000, 'R$ 100,00'],
    [15000, 'R$ 150,00'],
    [123456, 'R$ 1.234,56'],
    [5, 'R$ 0,05'],
    [0, 'R$ 0,00'],
    [123456789, 'R$ 1.234.567,89'],
  ])('%d → %s (espaço comum)', (cents, text) => {
    expect(formatBRL(cents)).toBe(text);
  });

  it('formatPriceInput gera valor aceito de volta pelo parser', () => {
    expect(formatPriceInput(123456)).toBe('1234,56');
    expect(parsePriceToCents(formatPriceInput(123456))).toBe(123456);
  });
});

describe('datas em America/Sao_Paulo', () => {
  it('parseLocalDateTime interpreta como -03:00', () => {
    expect(parseLocalDateTime('2026-12-05T21:00')?.toISOString()).toBe('2026-12-06T00:00:00.000Z');
    expect(parseLocalDateTime('2027-07-01T08:30:15')?.toISOString()).toBe('2027-07-01T11:30:15.000Z');
  });

  it('respeita o horário de verão histórico (jan/2018 era -02:00)', () => {
    expect(parseLocalDateTime('2018-01-15T12:00')?.toISOString()).toBe('2018-01-15T14:00:00.000Z');
  });

  it.each(['', 'amanhã', '2026-13-01T10:00', '2026-02-30T10:00', '2026-12-05T24:00', '2026-12-05', 42])(
    'rejeita %j',
    (raw) => {
      expect(parseLocalDateTime(raw)).toBeNull();
    },
  );

  it('formatStartsAtIso → ISO com offset', () => {
    expect(formatStartsAtIso(new Date('2026-12-06T00:00:00Z'))).toBe('2026-12-05T21:00:00-03:00');
    expect(formatStartsAtIso(new Date('2018-01-15T14:00:00Z'))).toBe('2018-01-15T12:00:00-02:00');
  });

  it('formatLocalDateTimeInput e formatDateTimeBR', () => {
    const d = new Date('2026-12-06T00:00:00Z');
    expect(formatLocalDateTimeInput(d)).toBe('2026-12-05T21:00');
    expect(formatDateTimeBR(d)).toBe('05/12/2026 21:00');
    expect(parseLocalDateTime(formatLocalDateTimeInput(d))?.getTime()).toBe(d.getTime());
  });
});
