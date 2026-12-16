// Configuração lida do ambiente. Defaults servem ao desenvolvimento local;
// nenhuma chave real de pagamento é necessária (o gateway é simulado).
function num(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`Valor numérico inválido: ${value}`);
  return n;
}

export const config = {
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://catraca:catraca@localhost:5432/catraca',
  COOKIE_SECRET: process.env.COOKIE_SECRET ?? 'catraca-dev-cookie-secret-change-me',
  PARTNER_API_KEY: process.env.PARTNER_API_KEY ?? 'catraca-partner-key',
  GATEWAY_DELAY_SCALE: num(process.env.GATEWAY_DELAY_SCALE, 1),
  PORT: num(process.env.PORT, 3000),
  HOST: process.env.HOST ?? '0.0.0.0',
} as const;

export type Config = typeof config;
