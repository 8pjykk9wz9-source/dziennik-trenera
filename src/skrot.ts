import type { Doc } from './types'

/** Stały skrót 64-bitowy. */
export function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677) }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0')
}
/** Skrót treści dokumentu: po nim poznajemy, czy ktoś go zmienił po imporcie. Bez kolejności pól, bo chmura układa je po swojemu,
 *  bez czasu zapisu i znaczników usunięcia, i bez odpowiedzi „Różne”: ta mówi o parze, a nie o samym ćwiczeniu. */
export function print(d: Doc): string {
  const flat = (v: unknown): unknown => (Array.isArray(v) ? v.map(flat) : v && typeof v === 'object' ? Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([k, x]) => (x === undefined ? [] : [k, flat(x)])) : v)
  return hash(JSON.stringify(flat({ ...d, updatedAt: 0, deleted: undefined, undo: undefined, diff: undefined })))
}
/** Dokument z powrotem na liście. */
export function reopen<T extends Doc>(d: T): T { const { deleted: _, undo: __, ...x } = d; return x as T }

/** Tekst bez znaków, których baza w chmurze nie przyjmuje: jeden taki znak zatrzymałby wysyłanie wszystkiego. Zostają nowe linie i tabulatory. */
export const plainText = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\p{Surrogate}/gu, '')
/** Ile miejsca dokument zajmie w bazie: ona dopisuje spację po każdym przecinku i dwukropku. */
export const weigh = (d: unknown) => { const s = JSON.stringify(d); let n = s.length; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 44 || c === 58) n++ } return n }
/** Baza przyjmuje mniej niż milion znaków na dokument. */
export const TOO_BIG = 990000
