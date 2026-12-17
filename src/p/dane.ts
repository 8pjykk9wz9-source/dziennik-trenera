// Widok podopiecznego: dane z osobistego linku. Trzymamy ostatnią wersję na telefonie, żeby działało bez internetu.
import type { Measure, Range, WeightKind } from '../types'

export interface PEx { name: string; how?: string | null; measure: Measure; weight: WeightKind; unit: 'kg' | 'lbs'; perSide: boolean; step?: number }
export interface PItem { exId: string; amount: Range | null; secs?: number | null; load: Range | null; note?: string | null }
export interface PBlock { section: string; sets: Range; rest: number; items: PItem[] }
export interface PPlan { id: string; name: string; title: string; sentAt: number; doneAt: number | null; blocks: PBlock[] }
export interface PData { name: string; plans: PPlan[]; ex: Record<string, PEx>; mine?: Omit<import('../types').ClientResult, 'clientId'>[] }
export type Got = { ok: true; data: PData; at: number; fresh: boolean } | { ok: false; why: 'nokey' | 'dead' | 'offline' }

const KEY = 'podopieczny-klucz', CACHE = 'podopieczny-dane'
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* tryb prywatny */ } }

/** Klucz z adresu (pierwsze otwarcie linku) albo zapamiętany. Nowy klucz z adresu wygrywa. */
export function key(hash = location.hash): string | null {
  const k = hash.replace(/^#\/?/, '').trim()
  if (/^[\w-]{20,}$/.test(k)) { if (read(KEY) !== k) { write(KEY, k); write(CACHE, null) } return k }
  return read(KEY)
}
export function cached(): { data: PData; at: number } | null { try { return JSON.parse(read(CACHE) ?? 'null') } catch { return null } }

export async function load(url: string, apikey: string, get: typeof fetch = (...a) => fetch(...a)): Promise<Got> {
  const k = key()
  if (!k) return { ok: false, why: 'nokey' }
  let r: Response
  try {
    r = await get(`${url}/rest/v1/rpc/podopieczny`, { method: 'POST', body: JSON.stringify({ k }), signal: AbortSignal.timeout(15000), headers: { apikey, 'content-type': 'application/json' } })
  } catch { const c = cached(); return c ? { ok: true, ...c, fresh: false } : { ok: false, why: 'offline' } }
  const json = await r.json().catch(() => null)
  if (r.ok && json?.plans) { const at = Date.now(); write(CACHE, JSON.stringify({ data: json, at })); return { ok: true, data: json, at, fresh: true } }
  // Link unieważniony: nie pokazujemy już zapisanych treningów.
  if (r.status >= 400 && r.status < 500 && (json?.code === '28000' || /link nie działa/.test(String(json?.message)))) { write(CACHE, null); return { ok: false, why: 'dead' } }
  const c = cached(); return c ? { ok: true, ...c, fresh: false } : { ok: false, why: 'offline' }
}
