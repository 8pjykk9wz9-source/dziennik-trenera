/* Porządek w bazie ćwiczeń: łączenie, warianty, wyszukiwanie i propozycje. Czyste funkcje: zwracają dokumenty do zapisania, niczego nie zapisują.
 * Łączenie nie zmienia treningów ani planów. Dopisuje tylko, że jedno ćwiczenie to to samo co drugie (into), a czytają to canon i mainOf z logic.ts. */
import { Matcher, parse, queryWords, searchText, type Match, type Named } from './dopasuj'
import { alive, canon, comparable, mainOf, norm } from './logic'
import type { Data, Exercise, SessionItem, SetRec } from './types'

const DAY = 86400000
/** Ćwiczenia, które widać: bez usuniętych i bez połączonych z innym. */
export const visible = (data: Data) => alive(data.exercises).filter((e) => !e.into || canon(data, e.id) === e.id)
/** Ćwiczenia połączone z podanym. */
export const joined = (data: Data, id: string) => alive(data.exercises).filter((e) => e.into && e.id !== id && canon(data, e.id) === id)
/** Pozostałe ćwiczenia z tej samej rodziny: główne i jego warianty. */
export const family = (data: Data, id: string) => { const own = canon(data, id), main = mainOf(data, id); return visible(data).filter((e) => e.id !== own && mainOf(data, e.id) === main) }

/* ---- łączenie i warianty ---- */
const FIELDS = ['shown', 'how', 'video'] as const
const later = (now: number, ...list: Exercise[]) => Math.max(now, ...list.map((e) => (e.linkAt ?? 0) + 1))
/** Resztka po połączeniu w przeciwne strony na dwóch urządzeniach: ćwiczenie jest widoczne, a wciąż wskazuje na inne. */
const loops = (data: Data, e: Exercise) => !!e.into && canon(data, e.id) === e.id && !!data.exercises[e.into] && !data.exercises[e.into]!.deleted
/** from staje się tym samym co to. Zostaje nazwa i ustawienia to. Dostaje ono dawne nazwy oraz to, czego samo nie ma dla podopiecznego: nazwę, opis i film. */
export function join(data: Data, from: string, to: string, now: number): Exercise[] {
  const a = data.exercises[canon(data, from)], b = data.exercises[canon(data, to)]
  if (!a || !b || a === b) return []
  const have = new Set([b.name, ...b.aliases].map(norm)), at = later(now, a, b)
  const aliases = [a.name, ...a.aliases].filter((n) => { const k = norm(n); if (have.has(k)) return false; have.add(k); return true })
  const fields = Object.fromEntries(FIELDS.filter((f) => !b[f]?.trim() && a[f]?.trim()).map((f) => [f, a[f]]))
  return [{ ...a, into: b.id, linkAt: at, took: { aliases, fields } }, { ...b, ...fields, aliases: [...b.aliases, ...aliases], ...(loops(data, b) && { into: undefined, linkAt: at }) }]
}
/** Cofa połączenie. Z ćwiczenia docelowego (i dalszych, jeśli samo też jest połączone) znika tylko to, co wtedy dostało i czego trener od tamtej pory nie zmienił. */
export function separate(data: Data, id: string, now: number): Exercise[] {
  const a = data.exercises[id]
  if (!a?.into) return []
  const at = later(now, a), out: Exercise[] = [{ ...a, into: undefined, took: undefined, linkAt: at }], seen = new Set([a.id])
  let names = a.took?.aliases ?? [], fields = { ...a.took?.fields }
  for (let t: Exercise | undefined = data.exercises[a.into]; t && !seen.has(t.id); t = t.into ? data.exercises[t.into] : undefined) {
    seen.add(t.id)
    const doc: Exercise = { ...t, aliases: t.aliases.filter((n) => !names.includes(n)) }
    for (const f of FIELDS) if (fields[f] !== undefined && t[f] === fields[f]) doc[f] = undefined
    if (t.took) {
      const { took } = t, kept = { ...took.fields }
      names = names.filter((n) => took.aliases.includes(n))
      for (const f of FIELDS) if (fields[f] !== undefined && kept[f] === fields[f]) delete kept[f]; else delete fields[f]
      doc.took = { aliases: took.aliases.filter((n) => !names.includes(n)), fields: kept }
    } else { names = []; fields = {} }
    if (loops(data, t)) { doc.into = undefined; doc.took = undefined; doc.linkAt = later(at, t) }
    out.push(doc)
  }
  return out
}
/** Ustawia id jako wariant ćwiczenia to, a z null odłącza. Gdy to było dotąd wariantem id, zamieniają się rolami. */
export function setBase(data: Data, id: string, to: string | null, now: number): Exercise[] {
  const v = data.exercises[canon(data, id)], b = to === null ? null : data.exercises[canon(data, to)]
  if (!v || b === undefined || b === v) return []
  if (!b) return [{ ...v, base: undefined, linkAt: later(now, v) }]
  const at = later(now, v, b)
  return mainOf(data, b.id) === v.id ? [{ ...b, base: undefined, linkAt: at }, { ...v, base: b.id, linkAt: at }] : [{ ...v, base: mainOf(data, b.id), linkAt: at }]
}
/** Zapamiętuje odpowiedź „Różne”, żeby nie pytać o tę parę drugi raz. */
export function differ(data: Data, a: string, b: string, now: number, undo = false): Exercise[] {
  const [x, y] = a < b ? [a, b] : [b, a], e = data.exercises[x]
  return e ? [{ ...e, diff: { ...e.diff, [y]: (undo ? -1 : 1) * Math.max(now, Math.abs(e.diff?.[y] ?? 0) + 1) } }] : []
}
export const isDiffer = (data: Data, a: string, b: string) => ((a < b ? data.exercises[a]?.diff?.[b] : data.exercises[b]?.diff?.[a]) ?? 0) > 0

/** Inne nazwy z pola tekstowego, po przecinku. Nazwa, która sama ma przecinek („DB press, seated”), zostaje w całości. */
export function readAliases(old: string[], text: string): string[] {
  if (text === old.join(', ')) return old
  const parts = (s: string) => s.split(',').map((a) => a.trim()).filter(Boolean), all = parts(text), out: string[] = []
  const whole = old.filter((a) => a.includes(',')).map((a) => ({ a, p: parts(a) })).sort((x, y) => y.p.length - x.p.length)
  for (let i = 0; i < all.length;) { const hit = whole.find((w) => w.p.length && w.p.every((x, k) => all[i + k] === x)); out.push(hit?.a ?? all[i]!); i += hit?.p.length ?? 1 }
  return out
}

/* ---- użycie ---- */
/** n: w ilu treningach, mine: w ilu treningach tej osoby, last: kiedy ostatnio, planned: jest w jakimś planie. */
export interface Use { n: number; mine: number; last: number; planned: boolean }
export type Uses = Map<string, Use>
const NONE: Use = { n: 0, mine: 0, last: 0, planned: false }
export function usage(data: Data, clientId = ''): Uses {
  const out: Uses = new Map(), get = (exId: string) => { const id = canon(data, exId); let u = out.get(id); if (!u) out.set(id, u = { ...NONE }); return u }
  for (const s of alive(data.sessions)) for (const id of new Set(s.blocks.flatMap((b) => b.items.map((t) => canon(data, t.exId))))) {
    const u = get(id); u.n++; u.last = Math.max(u.last, s.startedAt); if (s.clientId === clientId) u.mine++
  }
  for (const p of alive(data.plans)) for (const b of p.blocks) for (const t of b.items) get(t.exId).planned = true
  return out
}
export const useOf = (uses: Uses, id: string): Use => uses.get(id) ?? NONE
/** Ostatnie serie każdego ćwiczenia u tej osoby, zebrane jednym przejściem: lista ćwiczeń nie szuka ich osobno w każdym wierszu. Zasady jak w lastSets. */
export function lastByExercise(data: Data, clientId: string): (e: Exercise) => SetRec[] {
  const by = new Map<string, SessionItem[]>()
  for (const s of alive(data.sessions).filter((x) => x.clientId === clientId && x.endedAt).sort((a, b) => b.startedAt - a.startedAt)) for (const b of s.blocks) for (const t of b.items) {
    if (!t.sets.length) continue
    const id = canon(data, t.exId), list = by.get(id)
    if (!list) by.set(id, [t]); else if (!list.some((x) => x.exId === t.exId && comparable(x.ex, t.ex))) list.push(t)
  }
  return (e) => by.get(e.id)?.find((t) => (t.exId === e.id || t.ex.perSide === e.perSide) && t.ex.measure === e.measure && t.ex.weight === e.weight && t.ex.unit === e.unit)?.sets ?? []
}

/* ---- lista i wyszukiwanie ---- */
const hays = new WeakMap<Exercise, string>()
const hay = (e: Exercise) => { let h = hays.get(e); if (h === undefined) hays.set(e, h = ` ${[e.name, e.shown ?? '', ...e.aliases].filter(Boolean).map(searchText).join(' ')} `); return h }
/** Nazwy ćwiczeń połączonych, wg ćwiczenia, które zostało. Liczone z powiązań, więc działają też, gdy dopisana nazwa zginęła przy synchronizacji. */
function former(data: Data): Map<string, Exercise[]> {
  const out = new Map<string, Exercise[]>()
  for (const e of alive(data.exercises)) if (e.into) { const id = canon(data, e.id); if (id !== e.id) out.set(id, [...(out.get(id) ?? []), e]) }
  return out
}
/** Szuka po nazwie, dawnych nazwach i innych zapisach („single leg” znajdzie SL). Najtrafniejsze i najczęściej używane na górze. */
export function findExercises(data: Data, q: string, cat = '', uses?: Uses): Exercise[] {
  const words = queryWords(q), old = former(data), rank = new Map<Exercise, number>(), text = norm(q).trim()
  const list = visible(data).filter((e) => {
    if (cat && e.cat !== cat) return false
    if (!words.length) return true
    const h = hay(e) + (old.get(e.id)?.map(hay).join('') ?? '')
    if (!words.every((w) => w.some((x) => h.includes(x)))) return false
    rank.set(e, norm(e.name).startsWith(text) ? 3 : words.every((w) => w.some((x) => h.includes(` ${x} `))) ? 2 : 1)
    return true
  })
  const use = (e: Exercise) => useOf(uses ?? new Map(), e.id)
  return list.sort((a, b) => (rank.get(b) ?? 0) - (rank.get(a) ?? 0) || use(b).mine - use(a).mine || use(b).n - use(a).n || a.name.localeCompare(b.name, 'pl'))
}
/** Główne ćwiczenie z wariantami, które mieszczą się w wybranej partii. */
export interface Group { e: Exercise; variants: Exercise[] }
/** Rzadkie: najwyżej raz, dawno i nieruszane. Dopiero co dodane przez trenera nigdy. */
const isRare = (e: Exercise, u: Use, now: number) => u.n <= 1 && !u.planned && u.last < now - 60 * DAY && (e.touched ?? 0) < now - 30 * DAY
/** Lista bez wyszukiwania. rare jest puste, gdy nie ma sensu nic chować: mała baza albo prawie nic jeszcze nie używane. */
export function library(data: Data, uses: Uses, cat: string, now: number): { main: Group[]; rare: Group[] } {
  const by = new Map<string, Group>(), list = findExercises(data, '', cat, uses)
  for (const e of list) { const id = mainOf(data, e.id), g = by.get(id); if (!g) by.set(id, { e, variants: [] }); else if (e.id === id) { g.variants.unshift(g.e); g.e = e } else g.variants.push(e) }
  // Kolejność z findExercises: rodzina stoi tam, gdzie jej najczęściej używane ćwiczenie.
  const all = [...by.values()], rare = all.filter((g) => [g.e, ...g.variants].every((e) => isRare(e, useOf(uses, e.id), now)))
  if (rare.length < 5 || all.length - rare.length < 5) return { main: all, rare: [] }
  const hidden = new Set(rare)
  return { main: all.filter((g) => !hidden.has(g)), rare }
}
/** Zamiana ćwiczenia: najpierw jego rodzina, potem ta sama partia, którą trener stosuje, potem reszta. */
export function nearby(data: Data, uses: Uses, id: string): { kin: Exercise[]; cat: Exercise[] } {
  const kin = family(data, id), own = canon(data, id), cat = data.exercises[own]?.cat, skip = new Set([own, ...kin.map((e) => e.id)])
  const by = (a: Exercise, b: Exercise) => useOf(uses, b.id).mine - useOf(uses, a.id).mine || useOf(uses, b.id).n - useOf(uses, a.id).n || a.name.localeCompare(b.name, 'pl')
  return { kin: kin.sort(by), cat: visible(data).filter((e) => e.cat === cat && !skip.has(e.id) && useOf(uses, e.id).n > 0).sort(by).slice(0, 12) }
}

/* ---- podobne ---- */
export interface Entry extends Named { id: string; e: Exercise }
/** Indeks całej bazy dla dopasuj.ts, razem z dawnymi nazwami. Trafienie zawsze wskazuje ćwiczenie, które widać. */
export function matcher(data: Data): Matcher<Entry> {
  const old = former(data)
  return new Matcher(visible(data).map((e): Entry => ({ id: e.id, e, name: e.name, aliases: [...new Set([...e.aliases, ...(old.get(e.id) ?? []).flatMap((x) => [x.name, ...x.aliases])])], measure: e.measure, weight: e.weight, unit: e.weight === 'none' ? undefined : e.unit, perSide: e.perSide })))
}
/** Klucz pary do listy pomijanych. */
export const pairKey = (p: Pair) => [p.keep.id, p.other.id].sort().join(' ')
/** keep: propozycja, które zostaje (częściej używane). main: propozycja głównego, gdy to warianty. */
export interface Pair { keep: Exercise; other: Exercise; main: string; match: Match }
/** Pary do rozstrzygnięcia: najpierw prawie pewne, potem najczęściej używane. Bez par rozstrzygniętych i bez tej samej rodziny. */
export function tidy(data: Data, uses: Uses, max = 5, skip: ReadonlySet<string> = new Set()): { pairs: Pair[]; total: number } {
  const m = matcher(data), n = (e: Exercise) => useOf(uses, e.id).n, order = { same: 0, likely: 1, variant: 2, different: 3 }, all: Pair[] = []
  const kids = new Set(visible(data).filter((e) => e.base).map((e) => mainOf(data, e.id)))
  // „Różne” obowiązuje też po późniejszym połączeniu, a przy wariantach dla całej rodziny: nie pytamy o to samo z każdym wariantem osobno.
  const apart = new Set<string>(), pair = (a: string, b: string) => [a, b].sort().join(' ')
  for (const e of alive(data.exercises)) for (const [id, t] of Object.entries(e.diff ?? {})) if (t > 0) apart.add(pair(canon(data, e.id), canon(data, id))).add(`~${pair(mainOf(data, e.id), mainOf(data, id))}`)
  for (const x of m.entries.values()) for (const h of m.find(x, 12, 'variant', x.id)) {
    const a = x.e, b = h.entry.e
    if (a.id > b.id || skip.has(`${a.id} ${b.id}`) || apart.has(pair(a.id, b.id)) || mainOf(data, a.id) === mainOf(data, b.id) || (h.verdict === 'variant' && (a.cat !== b.cat || apart.has(`~${pair(mainOf(data, a.id), mainOf(data, b.id))}`)))) continue
    const [keep, other] = n(b) > n(a) || (n(b) === n(a) && b.name.length < a.name.length) ? [b, a] : [a, b], size = (e: Exercise) => parse(e.name).seq.length
    const main = kids.has(keep.id) !== kids.has(other.id) ? (kids.has(keep.id) ? keep : other) : size(other) < size(keep) ? other : keep
    all.push({ keep, other, main: main.id, match: h })
  }
  all.sort((a, b) => order[a.match.verdict] - order[b.match.verdict] || n(b.keep) + n(b.other) - n(a.keep) - n(a.other) || b.match.score - a.match.score || a.keep.name.localeCompare(b.keep.name, 'pl'))
  // Każde ćwiczenie najwyżej raz w porcji: odpowiedź o jednej parze nie zmienia pozostałych na ekranie.
  const used = new Set<string>(), pairs: Pair[] = []
  for (const p of all) { if (pairs.length >= max) break; if (used.has(p.keep.id) || used.has(p.other.id)) continue; used.add(p.keep.id).add(p.other.id); pairs.push(p) }
  return { pairs, total: all.length }
}
