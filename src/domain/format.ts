// Utilitários de conversão/formatação de preço e data (F02). Usados também por F04/F05/F06.
// Toda data "local" do produto é America/Sao_Paulo.

export const TIME_ZONE = 'America/Sao_Paulo';

/** Maior preço aceito (R$ 1.000.000,00), para caber com folga no int do banco. */
const MAX_PRICE_CENTS = 100_000_000;

/**
 * Converte um preço em reais digitado pelo organizador para centavos inteiros.
 * Aceita `100`, `100,00`, `100.00`, `1.234,56` e prefixo `R$` (milhar só com ponto, padrão pt-BR).
 * Retorna null se o formato for inválido ou o valor for ≤ 0 ou absurdo.
 */
export function parsePriceToCents(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const s = String(raw).trim().replace(/^R\$\s*/i, '');
  let reais: string;
  let cents: string;
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+)(?:[.,](\d{1,2}))?$/))) {
    reais = m[1]!;
    cents = m[2] ?? '';
  } else if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/))) {
    reais = m[1]!.replace(/\./g, '');
    cents = m[2] ?? '';
  } else {
    return null;
  }
  if (reais.length > 9) return null;
  const value = Number(reais) * 100 + Number(cents.padEnd(2, '0'));
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_PRICE_CENTS) return null;
  return value;
}

/** Centavos → "100,00" (sem símbolo; para preencher formulário). */
export function formatPriceInput(cents: number): string {
  const reais = Math.trunc(cents / 100);
  const c = String(Math.abs(cents % 100)).padStart(2, '0');
  return `${reais},${c}`;
}

/** Centavos → "R$ 1.234,56" (espaço comum, não NBSP). */
export function formatBRL(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const c = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${reais},${c}`;
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function zonedParts(date: Date): Parts {
  const parts = partsFormatter.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

/** Deslocamento (minutos) de America/Sao_Paulo em relação a UTC no instante dado (ex.: -180). */
function offsetMinutes(date: Date): number {
  const p = zonedParts(date);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/**
 * Interpreta o valor de um `<input type="datetime-local">` (`YYYY-MM-DDTHH:mm[:ss]`)
 * como horário de America/Sao_Paulo. Retorna null se inválido.
 */
export function parseLocalDateTime(raw: unknown): Date | null {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map((v) => Number(v ?? 0)) as [
    number, number, number, number, number, number,
  ];
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  const naive = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(naive);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  // Duas passadas resolvem a mudança de offset (horário de verão histórico).
  let ts = naive - offsetMinutes(new Date(naive)) * 60000;
  ts = naive - offsetMinutes(new Date(ts)) * 60000;
  return new Date(ts);
}

/** Date → `YYYY-MM-DDTHH:mm` em America/Sao_Paulo (valor de `datetime-local`). */
export function formatLocalDateTimeInput(date: Date): string {
  const p = zonedParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Date → `2026-12-05T21:00:00-03:00` (ISO 8601 com o offset de America/Sao_Paulo). */
export function formatStartsAtIso(date: Date): string {
  const p = zonedParts(date);
  const off = offsetMinutes(date);
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  return (
    `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` +
    `${sign}${pad(Math.trunc(abs / 60))}:${pad(abs % 60)}`
  );
}

/** Date → `05/12/2026 21:00` (pt-BR, America/Sao_Paulo). */
export function formatDateTimeBR(date: Date): string {
  const p = zonedParts(date);
  return `${pad(p.day)}/${pad(p.month)}/${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}
