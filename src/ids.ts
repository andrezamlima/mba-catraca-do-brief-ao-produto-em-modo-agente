import { randomInt } from 'node:crypto';

const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
/** Alfabeto do código do ingresso: sem Z, 0, O, 1, I (ZZZZZZZZ nunca existe). */
export const TICKET_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXY23456789';
export const TICKET_CODE_LENGTH = 8;

export type IdPrefix = 'usr' | 'evt' | 'tkt';

function randomString(alphabet: string, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

/** `usr_`/`evt_`/`tkt_` + 10 caracteres base36 aleatórios. */
export function newId(prefix: IdPrefix): string {
  return `${prefix}_${randomString(BASE36, 10)}`;
}

/** 8 caracteres de TICKET_CODE_ALPHABET. Unicidade garantida pelo UNIQUE do banco (quem insere repete em 23505). */
export function newTicketCode(): string {
  return randomString(TICKET_CODE_ALPHABET, TICKET_CODE_LENGTH);
}
