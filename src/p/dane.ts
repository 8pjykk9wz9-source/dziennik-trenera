// Widok podopiecznego: dane z osobistego linku. Trzymamy ostatnią wersję na telefonie, żeby działało bez internetu.
import type { Measure, Range, WeightKind } from '../types'

export interface PEx { name: string; how?: string | null; video?: string | null; measure: Measure; weight: WeightKind; unit: 'kg' | 'lbs'; perSide: boolean; step?: number }
export interface PItem { exId: string; amount: Range | null; secs?: number | null; load: Range | null; note?: string | null }
export interface PBlock { section: string; sets: Range; rest: number; items: PItem[] }
export interface PPlan { id: string; name: string; title: string; sentAt: number; doneAt: number | null; blocks: PBlock[] }
export interface PData { name: string; plans: PPlan[]; ex: Record<string, PEx>; mine?: Omit<import('../types').ClientResult, 'clientId'>[]; rany?: { id: string; text: string }[]; zgoda?: number }
export type Got = { ok: true; data: PData; at: number; fresh: boolean } | { ok: false; why: 'nokey' | 'dead' | 'offline' } | { ok: false; why: 'nowy' | 'pin'; name: string }

const KEY = 'podopieczny-klucz', CACHE = 'podopieczny-dane', DEV = 'podopieczny-urzadzenia'
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* tryb prywatny */ } }

/** Klucz z adresu (pierwsze otwarcie linku) albo zapamiętany. Nowy klucz z adresu wygrywa. */
export function key(hash = location.hash): string | null {
  const k = hash.replace(/^#\/?/, '').trim()
  if (/^[\w-]{20,}$/.test(k)) { if (read(KEY) !== k) { write(KEY, k); write(CACHE, null) } return k }
  return read(KEY)
}
/** Klucz tego telefonu dla danego linku: dostaje się go po zgodzie i PIN-ie albo po wpisaniu PIN-u. */
const devices = (): Record<string, string> => { try { return JSON.parse(read(DEV) ?? '{}') ?? {} } catch { return {} } }
export const device = (k: string): string | null => devices()[k] ?? null
const setDevice = (k: string, d: string) => write(DEV, JSON.stringify({ ...devices(), [k]: d }))
export function cached(): { data: PData; at: number } | null { try { return JSON.parse(read(CACHE) ?? 'null') } catch { return null } }

export async function load(url: string, apikey: string, get: typeof fetch = (...a) => fetch(...a)): Promise<Got> {
  const k = key()
  if (!k) return { ok: false, why: 'nokey' }
  let r: Response
  try {
    r = await get(`${url}/rest/v1/rpc/podopieczny`, { method: 'POST', body: JSON.stringify({ k, d: device(k) }), signal: AbortSignal.timeout(15000), headers: { apikey, 'content-type': 'application/json' } })
  } catch { const c = cached(); return c ? { ok: true, ...c, fresh: false } : { ok: false, why: 'offline' } }
  const json = await r.json().catch(() => null)
  // Pierwsze otwarcie albo nowy telefon: najpierw zgoda i PIN. Zapisanych danych tu nie pokazujemy.
  if (r.ok && (json?.stan === 'nowy' || json?.stan === 'pin')) { write(CACHE, null); return { ok: false, why: json.stan, name: String(json.name ?? '') } }
  if (r.ok && json?.plans) { const at = Date.now(); write(CACHE, JSON.stringify({ data: json, at })); return { ok: true, data: json, at, fresh: true } }
  // Link unieważniony: nie pokazujemy już zapisanych treningów.
  if (r.status >= 400 && r.status < 500 && (json?.code === '28000' || /link nie działa/.test(String(json?.message)))) { write(CACHE, null); return { ok: false, why: 'dead' } }
  const c = cached(); return c ? { ok: true, ...c, fresh: false } : { ok: false, why: 'offline' }
}

type Rpc = { ok: boolean; json: any; offline?: boolean }
async function rpc(url: string, apikey: string, fn: string, body: object): Promise<Rpc> {
  try {
    const r = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15000), headers: { apikey, 'content-type': 'application/json' } })
    return { ok: r.ok, json: await r.json().catch(() => null) }
  } catch { return { ok: false, json: null, offline: true } }
}
const fail = (x: Rpc) => (x.offline ? 'Brak internetu. Spróbuj ponownie.' : /link nie działa/.test(String(x.json?.message)) ? 'Ten link już nie działa. Poproś trenera o nowy.' : String(x.json?.message ?? 'Coś poszło nie tak. Spróbuj ponownie.'))
/** Wersja tekstu zgody. Zmiana tekstu = nowa wersja. */
export const ZGODA = 'v1'
/** Pierwsze otwarcie: zgoda i PIN. Zwraca błąd do pokazania albo null. */
export async function begin(url: string, apikey: string, pin: string): Promise<string | null> {
  const k = key(); if (!k) return 'Otwórz link od trenera.'
  const x = await rpc(url, apikey, 'podopieczny_start', { k, pin, zgoda: ZGODA })
  if (x.ok && typeof x.json === 'string') { setDevice(k, x.json); return null }
  return /już ustawiony/.test(String(x.json?.message)) ? 'Ktoś już ustawił PIN do tego linku. Wpisz PIN albo poproś trenera o nowy link.' : fail(x)
}
/** Nowy telefon: PIN. */
export async function unlock(url: string, apikey: string, pin: string): Promise<string | null> {
  const k = key(); if (!k) return 'Otwórz link od trenera.'
  const x = await rpc(url, apikey, 'podopieczny_pin', { k, pin })
  if (x.ok && typeof x.json?.d === 'string') { setDevice(k, x.json.d); return null }
  if (x.ok && typeof x.json?.zostalo === 'number') return x.json.zostalo ? `Zły PIN. Zostało prób: ${x.json.zostalo}.` : 'Zły PIN. Link został zablokowany. Poproś trenera o nowy.'
  return fail(x)
}
/** Wycofanie zgody: link przestaje działać, dane z telefonu znikają. */
export async function withdraw(url: string, apikey: string): Promise<string | null> {
  const k = key(); if (!k) return null
  const x = await rpc(url, apikey, 'podopieczny_wycofaj', { k, d: device(k) })
  if (!x.ok) return fail(x)
  const all = devices(); delete all[k]; write(DEV, JSON.stringify(all))
  write(CACHE, null)
  return null
}
