// Treningi podopiecznego zapisane na jego telefonie. Każda zmiana trafia najpierw do pamięci telefonu,
// dopiero potem do trenera. v: numer zmiany, sent: numer zmiany, którą serwer już przyjął.
// k: link, z którego zaczęto trening (na jednym telefonie mogą być linki dwóch osób).
import type { ClientResult, ClientSet, Pain } from '../types'
import { device, type PPlan } from './dane'

export interface Mine extends Omit<ClientResult, 'clientId'> { v: number; sent: number; k: string; error?: string }
export type SendState = 'ok' | 'offline' | 'dead' | 'stuck'
const KEY = 'podopieczny-wyniki'
const read = (): Record<string, Mine> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {} } catch { return {} } }
let all = read()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((f) => f())
export const onChange = (f: () => void) => { listeners.add(f); return () => void listeners.delete(f) }
// Ten sam link otwarty w dwóch kartach: każda widzi zapisy drugiej.
addEventListener('storage', (e) => { if (e.key === KEY) { all = read(); tell() } })

/** Zapis do pamięci telefonu. Zwraca false, gdy telefon nie pozwala zapisać: wtedy nie udajemy, że seria jest zapisana. */
function keep(): boolean {
  try { localStorage.setItem(KEY, JSON.stringify(all)); return true } catch { return false }
}
let current = ''
/** Link otwarty teraz. Pokazujemy tylko treningi z tego linku i te, które serwer zna jako treningi tej osoby. */
export const use = (k: string) => { current = k }
const known = new Set<string>()
export const mine = (): Mine[] => Object.values(all).filter((m) => m.k === current || known.has(m.id))
export const forPlan = (planId: string) => mine().filter((m) => m.planId === planId).sort((a, b) => b.startedAt - a.startedAt)[0]
export const pending = () => Object.values(all).filter((m) => m.v > m.sent && !m.error)
export const pendingMine = () => mine().filter((m) => m.v > m.sent && !m.error)

/** Każda zmiana: najpierw świeży odczyt (inna karta mogła coś dopisać), potem zapis. */
function change(id: string, f: (m: Mine) => Mine): boolean {
  all = read()
  const before = all[id]
  if (!before) return false
  all[id] = { ...f(before), v: before.v + 1 }
  if (!keep()) { all[id] = before; return false }
  tell()
  return true
}
export function start(p: PPlan): Mine | null {
  all = read()
  const m: Mine = { id: crypto.randomUUID(), k: current, planId: p.id, name: p.name, title: p.title, startedAt: Date.now(), endedAt: 0, blocks: structuredClone(p.blocks) as Mine['blocks'], sets: {}, v: 1, sent: 0 }
  all[m.id] = m
  if (!keep()) { delete all[m.id]; return null }
  tell()
  return m
}
export const addSet = (id: string, key: string, s: ClientSet) => change(id, (m) => ({ ...m, sets: { ...m.sets, [key]: [...(m.sets[key] ?? []), s] } }))
export const dropSet = (id: string, key: string, k: number) => change(id, (m) => ({ ...m, sets: { ...m.sets, [key]: (m.sets[key] ?? []).filter((_, i) => i !== k) } }))
export const finish = (id: string, ok: boolean, note: string, pains: Pain[] = []) => {
  const now = Date.now()
  return change(id, (m) => ({ ...m, endedAt: now, check: { ok, ...(note.trim() && { note: note.trim() }), ...(pains.length && { pains: pains.map((p) => ({ ...p, at: now })) }), at: now } }))
}

/** Wyniki z serwera (np. po zmianie telefonu) uzupełniają te z pamięci, ale ich nie nadpisują. */
export function merge(list: Omit<ClientResult, 'clientId'>[]) {
  all = read()
  let any = false
  for (const r of list) { known.add(r.id); if (!all[r.id]) { all[r.id] = { ...r, k: current, v: 1, sent: 1 }; any = true } }
  if (any) keep()
  tell()
}

let sending = false, again = false
type Try = { r: Response | null; json: { code?: string; message?: string } | null }
async function post(url: string, apikey: string, k: string, w: object): Promise<Try> {
  try {
    const r = await fetch(`${url}/rest/v1/rpc/podopieczny_zapisz`, { method: 'POST', body: JSON.stringify({ k, w, d: device(k) }), signal: AbortSignal.timeout(15000), headers: { apikey, 'content-type': 'application/json' } })
    return { r, json: await r.json().catch(() => null) }
  } catch { return { r: null, json: null } }
}
const dead = (t: Try) => t.json?.code === '28000' || /link nie działa/.test(String(t.json?.message ?? ''))
/** Wysyła zmiany do trenera. Bez internetu nic się nie traci: spróbujemy przy następnej okazji. */
export async function send(url: string, apikey: string): Promise<SendState> {
  if (sending) { again = true; return 'ok' }
  sending = true
  let state: SendState = 'ok'
  try {
    do {
      again = false
      for (const m of pending()) {
        const { v, sent: _s, error: _e, k: mk, ...w } = m
        let t = await post(url, apikey, mk, w)
        // Stary link już nie działa: próbujemy linkiem otwartym teraz (serwer przyjmie tylko, jeśli to ta sama osoba).
        if (t.r && dead(t) && current && current !== mk) t = await post(url, apikey, current, w)
        if (!t.r || t.r.status >= 500 || t.r.status === 429) return 'offline'
        all = read()
        const now = all[m.id]
        if (!now) continue
        if (t.r.ok) { all[m.id] = { ...now, sent: Math.max(now.sent, v) }; keep(); tell(); continue }
        const msg = String(t.json?.message ?? '')
        if (t.json?.code === 'P0001' && /cofnął|usunął/.test(msg)) {
          // Trener cofnął lub usunął trening: wynik zostaje na telefonie, ale już go nie wysyłamy.
          all[m.id] = { ...now, error: /usunął/.test(msg) ? 'Trener usunął ten trening.' : 'Trener cofnął ten trening. Wyniki zostały tylko na tym telefonie.' }
          keep(); tell(); continue
        }
        // Inny błąd (np. link nie działa albo chwilowy problem): zostaje do wysłania, spróbujemy przy następnym otwarciu.
        if (mk === current || known.has(m.id)) state = dead(t) ? 'dead' : 'stuck'
      }
    } while (again)
    return state
  } finally { sending = false }
}
/** Po wycofaniu zgody: usuwamy z telefonu treningi z tego linku. */
export function forget(k: string) {
  all = read()
  for (const m of Object.values(all)) if (m.k === k) delete all[m.id]
  keep(); tell()
}
