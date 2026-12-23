import type { Undo } from './importer'

/* Ostatnie importy na tym urządzeniu: same id i skróty treści, bez imion. Dzięki nim można cofnąć import także później.
 * Każdy należy do konta, na którym powstał. Bez konta: do danych z tego urządzenia, które przejmie pierwsze zalogowane konto. */
const KEY = 'importy', MAX = 10
type KV = Pick<Storage, 'getItem' | 'setItem'>
type Saved = Undo & { owner?: string }
const read = (kv: KV): Saved[] => { try { const v = JSON.parse(kv.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const write = (kv: KV, list: Saved[]) => { for (let l = list.slice(-MAX); ; l = l.slice(1)) try { kv.setItem(KEY, JSON.stringify(l)); return } catch { if (!l.length) return /* bez miejsca zostaje cofnięcie zaraz po imporcie */ } }
export const past = (kv: KV, owner: string | null): Undo[] => read(kv).filter((x) => !x.owner || x.owner === owner)
export const remember = (kv: KV, u: Undo, owner: string | null) => write(kv, [...read(kv), { ...u, ...(owner && { owner }) }])
export const forget = (kv: KV, at: number) => write(kv, read(kv).filter((x) => x.at !== at))
/** Przed wylogowaniem: importy zrobione jeszcze bez konta zostają przy tym koncie i nie trafią do następnego. */
export const claim = (kv: KV, owner: string) => write(kv, read(kv).map((x) => (x.owner ? x : { ...x, owner })))
