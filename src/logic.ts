import { catName } from './cats'
import type { Block, Client, ClientResult, ClientSet, Data, Doc, Injury, InjuryStatus, Pain, ExConfig, Exercise, Plan, PlanItem, Range, Session, SessionItem, SetRec } from './types'

export const uid = () => crypto.randomUUID()
export const nf = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')
export const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
export const alive = <T extends Doc>(r: Record<string, T>): T[] => Object.values(r).filter((d) => !d.deleted)
export const range = (r: Range) => (r.min === r.max ? nf(r.min) : `${nf(r.min)}–${nf(r.max)}`)

/** Link do filmu jako pewny adres https albo null. Używać też przed wstawieniem do href, bo dane mogą być cudze. */
export function videoUrl(raw: string | undefined | null): string | null {
  const s = typeof raw === 'string' ? raw.trim() : ''
  if (!s || s.length > 500 || /\s/.test(s)) return null
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(s) ? s : `https://${s}`)
    if (u.protocol === 'http:') u.protocol = 'https:'
    // Prawdziwa domena z końcówką: bez localhost, adresów IP i loginu w adresie.
    const ok = u.protocol === 'https:' && !u.username && !u.password && /^([a-z\d_-]+\.)+([a-z]{2,}|xn--[a-z\d-]+)$/.test(u.hostname)
    return ok && u.href.length <= 500 ? u.href : null
  } catch { return null }
}
export const configOf = (e: ExConfig): ExConfig => ({
  name: e.name, cat: e.cat, measure: e.measure, weight: e.weight, unit: e.unit, step: e.step, perSide: e.perSide, rir: e.rir, timer: e.timer,
  ...(e.shown?.trim() && { shown: e.shown.trim() }), ...(e.how?.trim() && { how: e.how.trim() }),
  ...(videoUrl(e.video) && { video: videoUrl(e.video)! }),
})
/** Nazwa, którą widzi podopieczny. */
export const shownName = (e: ExConfig) => e.shown?.trim() || e.name

/* ---- połączone ćwiczenia ---- */
/** Gdy dwa urządzenia połączyły w przeciwne strony, powstaje pętla. Wygrywa późniejsza decyzja, więc zostaje ćwiczenie z najstarszym powiązaniem. */
const breaks = (loop: Exercise[]) => loop.reduce((a, b) => ((b.linkAt ?? 0) - (a.linkAt ?? 0) || (b.id < a.id ? -1 : 1)) < 0 ? b : a)
/** Id ćwiczenia, które reprezentuje podane: idzie za połączeniami. Pętla, brak albo usunięcie celu nigdy nie chowa ćwiczenia. */
export function canon(data: Data, id: string): string {
  const all = data.exercises, path: Exercise[] = []
  let e: Exercise | undefined = all[id]
  if (!e?.into) return id
  for (; e; e = e.into ? all[e.into] : undefined) {
    const at = path.indexOf(e)
    if (at >= 0) return breaks(path.slice(at)).id
    path.push(e)
  }
  return path.findLast((x) => !x.deleted)?.id ?? id
}
/** Ćwiczenie główne: dla wariantu to, pod którym stoi na liście, dla reszty ono samo. */
export function mainOf(data: Data, id: string): string {
  const path: Exercise[] = []
  let e = data.exercises[canon(data, id)]
  if (!e) return id
  for (;;) {
    path.push(e)
    const next: Exercise | undefined = e.base ? data.exercises[canon(data, e.base)] : undefined
    if (!next || next.deleted || next === e) return e.id
    const at = path.indexOf(next)
    if (at >= 0) return breaks(path.slice(at)).id
    e = next
  }
}
/** Czy wyniki zapisane w ten sposób wolno ze sobą porównywać. */
export const comparable = (a: ExConfig, b: ExConfig) => a.measure === b.measure && a.weight === b.weight && a.unit === b.unit && a.perSide === b.perSide
/** Ćwiczenie do użycia tam, gdzie zapisane jest stare id (plan, wyniki podopiecznego). Przy innym zapisie wyniku zostaje dawne: cel „8–12” nie może nagle znaczyć sekund. */
export function exOf(data: Data, id: string): Exercise | undefined {
  const e = data.exercises[id], c = data.exercises[canon(data, id)]
  return e && c && comparable(e, c) ? c : e
}
/** Sprawdza, czy pozycja treningu to to ćwiczenie i ten sam zapis wyniku. Między połączonymi ćwiczeniami także „na stronę” musi się zgadzać. */
const matcher = (data: Data, exId: string, ex: ExConfig) => {
  const own = canon(data, exId)
  return (t: SessionItem) => (t.exId === exId || (canon(data, t.exId) === own && t.ex.perSide === ex.perSide)) && t.ex.measure === ex.measure && t.ex.weight === ex.weight && t.ex.unit === ex.unit
}

/* ---- opis wyników ---- */
export const unitOf = (e: ExConfig) => (e.measure === 'time' ? 's' : e.measure === 'distance' ? 'm' : 'pow.')
export const side = (e: ExConfig) => (e.perSide ? ' / str.' : '')
export const fmtWeight = (v: string, e: ExConfig) =>
  `${e.weight === 'added' ? '+' : ''}${v} ${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`
export function fmtSets(sets: SetRec[], e: ExConfig): string {
  const groups: { w: number | null; a: string[] }[] = []
  for (const s of sets) {
    const a = e.measure === 'repsTime' ? `${nf(s.amount)} × ${nf(s.secs ?? 0)} s` : nf(s.amount)
    const last = groups.at(-1)
    if (last && last.w === s.weight) last.a.push(a)
    else groups.push({ w: s.weight, a: [a] })
  }
  return groups.map((g) => {
    const amount = g.a.join(', ') + (e.measure === 'repsTime' ? '' : ` ${unitOf(e)}`)
    return e.weight === 'none' || g.w === null ? amount : `${fmtWeight(nf(g.w), e)} × ${amount}`
  }).join(' · ')
}
export function fmtGoal(t: PlanItem, e: ExConfig): string {
  const p: string[] = []
  if (t.amount) p.push(e.measure === 'repsTime' ? `${range(t.amount)} × ${nf(t.secs ?? 0)} s` : `${range(t.amount)} ${unitOf(e)}`)
  if (t.load && e.weight !== 'none') p.push(fmtWeight(range(t.load), e))
  if (p.length) p[0] += side(e)
  return p.join(' · ')
}

/* ---- stoper ---- */
type Watch = NonNullable<Session['watch']>
export const hasTimer = (e: ExConfig) => e.measure === 'time' && e.timer !== false
export const watchMs = (w: Watch, now: number) => Math.max(0, (w.stop ?? now) - w.at)
export const toggleWatch = (w: Watch, now: number): Watch =>
  w.stop === undefined ? { ...w, stop: now } : { item: w.item, at: w.at + now - w.stop }

/* ---- przebieg treningu ---- */
export const goalOf = (b: Block<SessionItem>, t: SessionItem) => t.goal ?? b.sets.max
export function locate(s: Session, itemId: string | null) {
  for (const [i, b] of s.blocks.entries()) {
    const j = b.items.findIndex((t) => t.id === itemId)
    if (j >= 0) return { i, j, b, t: b.items[j]! }
  }
  return null
}

/** Ostatnie serie tego ćwiczenia. Pomija trwające treningi i wyniki zapisane w innych jednostkach. */
export function lastSets(data: Data, clientId: string, exId: string, ex: ExConfig, exceptId = ''): SetRec[] {
  const is = matcher(data, exId, ex), past = alive(data.sessions)
    .filter((s) => s.clientId === clientId && s.endedAt && s.id !== exceptId)
    .sort((a, b) => b.startedAt - a.startedAt)
  for (const s of past) for (const b of s.blocks) for (const t of b.items) if (t.sets.length && is(t)) return t.sets
  return []
}

/** Ciężary, których ta osoba używała w tym ćwiczeniu, od najdawniejszego. */
export function usedWeights(data: Data, clientId: string, exId: string, ex: ExConfig, max = 5): number[] {
  const out: number[] = [], own = canon(data, exId)
  for (const s of alive(data.sessions).filter((x) => x.clientId === clientId).sort((a, b) => b.startedAt - a.startedAt)) for (const t of s.blocks.flatMap((b) => b.items)) {
    if ((t.exId !== exId && (canon(data, t.exId) !== own || !comparable(t.ex, ex))) || t.ex.weight !== ex.weight || t.ex.unit !== ex.unit) continue
    for (const x of [...t.sets].reverse()) if (x.weight !== null && x.amount > 0 && !out.includes(x.weight)) out.push(x.weight)
    if (out.length >= max) break
  }
  return out.slice(0, max).reverse()
}
/** Zakresy kafelków. Ciężar: okrągłe progi od zera (np. 60–77,5 co 2,5). Reszta: po 15 wartości, żeby „8–12” było na jednym ekranie. */
const span = (step: number, weight: boolean) => (!weight ? 15 : step !== 5 && Number.isInteger(step / 1.25) ? 8 : 10)
export const segment = (v: number, step: number, weight: boolean) => Math.max(0, Math.floor((v - (weight ? 0 : step)) / (step * span(step, weight)) + 1e-9))
export const segments = (k: number, step: number, weight: boolean) =>
  Array.from({ length: span(step, weight) }, (_, i) => Math.round((k * span(step, weight) + i + (weight ? 0 : 1)) * step * 100) / 100)

export interface Draft { amount: number; secs: number; weight: number | null; rir?: number }
/** Podpowiedź, nie wynik: najpierw dzisiejsza seria, potem cel z planu, na końcu ostatni trening. Z zakresu bierze dolną wartość. */
export function suggest(t: SessionItem, last: SetRec[]): Draft {
  const n = t.sets.length, prev = t.sets[n - 1]
  // Seria niewykonana (0) nie jest wzorem dla następnej.
  const real = t.sets.findLast((s) => s.amount > 0), past = last.find((s) => s.amount > 0)
  const followsLast = !t.load && prev && last[n] && t.sets.every((s, i) => last[i]?.weight === s.weight)
  let weight: number | null = null
  if (t.ex.weight !== 'none') {
    weight = followsLast ? last[n]!.weight : prev ? prev.weight : t.load ? t.load.min : last[0]?.weight ?? (t.ex.weight === 'added' ? 0 : null)
  }
  const fallback = t.ex.measure === 'time' ? 30 : t.ex.measure === 'distance' ? 5 : 8
  return {
    weight,
    amount: t.amount?.min ?? real?.amount ?? past?.amount ?? fallback,
    secs: t.secs ?? prev?.secs ?? last[0]?.secs ?? 5,
  }
}

function nextItem(s: Session, i: number, j: number): string | null {
  const open = (b: Block<SessionItem>, t: SessionItem) => t.sets.length < goalOf(b, t)
  const b = s.blocks[i]!
  for (let q = 1; q <= b.items.length; q++) {
    const t = b.items[(j + q) % b.items.length]!
    if (open(b, t)) return t.id
  }
  for (const z of [...s.blocks.slice(i + 1), ...s.blocks.slice(0, i)]) {
    const t = z.items.find((x) => open(z, x))
    if (t) return t.id
  }
  return null
}

const mapItem = (s: Session, id: string, f: (t: SessionItem) => SessionItem): Session => ({
  ...s, blocks: s.blocks.map((b) => ({ ...b, items: b.items.map((t) => (t.id === id ? f(t) : t)) })),
})

export function logSet(s: Session, itemId: string, d: Draft, now: number, by = 'trener'): Session {
  const at = locate(s, itemId)
  if (!at) return s
  const set: SetRec = { id: uid(), amount: d.amount, weight: at.t.ex.weight === 'none' ? null : d.weight, at: now, by }
  if (at.t.ex.measure === 'repsTime') set.secs = d.secs
  if (d.rir !== undefined) set.rir = d.rir
  const next = mapItem(s, itemId, (t) => ({ ...t, sets: [...t.sets, set] }))
  const b = next.blocks[at.i]!, n = at.t.sets.length + 1
  const roundDone = b.items.every((t) => t.sets.length >= Math.min(n, goalOf(b, t)))
  const cur = nextItem(next, at.i, at.j)
  return { ...next, cur, watch: null, rest: cur && roundDone && b.rest ? { end: now + b.rest * 1000, len: b.rest } : s.rest }
}
/** Poprawiona seria jest już potwierdzona przez trenera, a nie wzięta z planu. */
export const editSet = (s: Session, itemId: string, setId: string, patch: Partial<SetRec>) =>
  mapItem(s, itemId, (t) => ({ ...t, sets: t.sets.map((x) => { if (x.id !== setId) return x; const { est: _, ...own } = x; return { ...own, ...patch } }) }))
export const removeSet = (s: Session, itemId: string, setId: string) =>
  mapItem({ ...s, gone: [...(s.gone ?? []), setId] }, itemId, (t) => ({ ...t, sets: t.sets.filter((x) => x.id !== setId) }))

/** Kończy ćwiczenie na zapisanych dotąd seriach. Dopisanie kolejnej nadal jest możliwe. */
export function skipRest(s: Session, itemId: string): Session {
  const at = locate(s, itemId)
  if (!at) return s
  const next = mapItem(s, itemId, (t) => ({ ...t, goal: t.sets.length }))
  return { ...next, cur: s.cur === itemId ? nextItem(next, at.i, at.j) : s.cur, watch: s.watch?.item === itemId ? null : s.watch }
}
/** Zamiana w trakcie: zapisane serie zostają przy starym ćwiczeniu, a nowe przejmuje resztę. Ciężaru nie przenosimy. */
export function swapExercise(s: Session, itemId: string, e: Exercise): Session {
  const at = locate(s, itemId)
  if (!at) return s
  const { t, b } = at, same = t.ex.measure === e.measure
  const fields = { exId: e.id, ex: configOf(e), amount: same ? t.amount : null, secs: same ? t.secs : undefined, load: null, note: '' }
  if (!t.sets.length) return { ...mapItem(s, itemId, (x) => ({ ...x, ...fields })), cur: itemId, watch: null }
  const item: SessionItem = { ...fields, id: uid(), sets: [], goal: Math.max(1, goalOf(b, t) - t.sets.length) }
  const items = b.items.flatMap((x) => (x.id === itemId ? [{ ...x, goal: x.sets.length }, item] : [x]))
  return { ...s, blocks: s.blocks.map((x, i) => (i === at.i ? { ...x, items } : x)), cur: item.id, watch: null }
}
export const whyText = (t: SessionItem) => [...new Set(t.sets.flatMap((s) => (s.amount === 0 && s.why?.trim() ? [s.why.trim()] : [])))].join('; ')
export const setComment = (s: Session, itemId: string, comment: string) => mapItem(s, itemId, (t) => ({ ...t, comment }))

export function startSession(data: Data, clientId: string, plan: Plan | null, now: number): Session {
  const blocks = (plan?.blocks ?? []).map((b) => ({
    ...b, items: b.items.flatMap((p): SessionItem[] => {
      const e = exOf(data, p.exId)
      return e ? [{ ...structuredClone(p), exId: e.id, id: uid(), ex: configOf(e), sets: [] }] : []
    }),
  })).filter((b) => b.items.length)
  const count = alive(data.sessions).filter((s) => s.clientId === clientId).length
  return {
    id: uid(), updatedAt: 0, clientId, planId: plan?.id ?? '', name: plan?.name ?? `Trening ${count + 1}`, title: plan?.title ?? '',
    startedAt: now, endedAt: 0, blocks, cur: blocks[0]?.items[0]?.id ?? null, rest: null, watch: null,
  }
}
export function addExercise(s: Session, e: Exercise, superset: boolean): Session {
  const item: SessionItem = { id: uid(), exId: e.id, ex: configOf(e), amount: null, load: null, note: '', sets: [] }
  const at = superset ? locate(s, s.cur) : null
  const blocks = at
    ? s.blocks.map((b, i) => (i === at.i ? { ...b, items: [...b.items, item] } : b))
    : [...s.blocks, { section: 'main', sets: { min: 3, max: 3 }, rest: 120, items: [item] }]
  return { ...s, blocks, cur: at ? s.cur : item.id }
}
/** Kilka ćwiczeń naraz. Bieżące zostaje pierwsze z dodanych. */
export function addExercises(s: Session, list: Exercise[], superset: boolean): Session {
  const next = list.reduce((a, e) => addExercise(a, e, superset), s), first = next.blocks[s.blocks.length]
  return first ? { ...next, cur: first.items[0]!.id } : next
}
export const finish = (s: Session, now: number): Session => ({
  ...s, endedAt: now, cur: null, rest: null, watch: null,
  blocks: s.blocks.map((b) => ({ ...b, items: b.items.filter((t) => t.sets.length) })).filter((b) => b.items.length),
})
export const setCount = (s: Session) => s.blocks.reduce((a, b) => a + b.items.reduce((q, t) => q + t.sets.length, 0), 0)

/** Zakończone treningi podopiecznego, od najnowszego. */
export const history = (data: Data, clientId: string) =>
  alive(data.sessions).filter((s) => s.clientId === clientId && s.endedAt).sort((a, b) => b.startedAt - a.startedAt)

/* ---- układanie treningu ---- */
/** Same ćwiczenia i cele, bez wyników. Z wykonanego treningu bierze ciężar, który był ostatnio największy. */
const outline = (from: Plan | Session | null): Plan['blocks'] => (from?.blocks ?? []).map((b: Block<PlanItem | SessionItem>) => ({
  section: b.section, sets: { ...b.sets }, rest: b.rest, items: b.items.map((t): PlanItem => {
    if (!('sets' in t)) return structuredClone(t)
    const done = t.sets.filter((x) => x.amount > 0), n = done.map((x) => x.amount), w = done.flatMap((x) => x.weight ?? [])
    const out: PlanItem = { exId: t.exId, amount: t.amount ?? (n.length ? { min: Math.min(...n), max: Math.max(...n) } : null), load: w.length && t.ex.weight !== 'none' ? { min: Math.max(...w), max: Math.max(...w) } : t.load, note: t.note }
    const secs = t.secs ?? done[0]?.secs
    if (secs !== undefined) out.secs = secs
    return out
  }),
}))
const mapItems = (blocks: Plan['blocks'], f: (t: PlanItem) => PlanItem) => blocks.map((b) => ({ ...b, items: b.items.map(f) }))
/** Trening dla jednej osoby: pusty, z planu albo z jej poprzedniego treningu. Plan nie ma ciężarów: podpowie je historia tej osoby. */
export function newPlan(data: Data, clientId: string, from: Plan | Session | null): Plan {
  const names = [...alive(data.sessions), ...alive(data.plans)].filter((x) => x.clientId === clientId).map((x) => x.name)
  const top = Math.max(0, ...names.map((n) => Number(/^#(\d+)$/.exec(n)?.[1] ?? 0)))
  const now = (list: Plan['blocks']) => mapItems(list, (t) => ({ ...t, exId: exOf(data, t.exId)?.id ?? t.exId }))
  const blocks = from && !from.clientId ? mapItems(outline(from), (t) => ({ ...t, load: null })) : outline(from)
  return { id: uid(), updatedAt: 0, clientId, name: top ? `#${top + 1}` : `Trening ${names.length + 1}`, title: from?.title ?? '', order: top + 1, blocks: now(blocks) }
}
/** Plan do użycia u każdego. Ciężary i uwagi jednej osoby do niego nie przechodzą. */
export const newTemplate = (title: string, from: Plan | Session | null): Plan => ({
  id: uid(), updatedAt: 0, name: '', title, order: 0, blocks: mapItems(outline(from), ({ goal: _, ...t }) => ({ ...t, load: null, note: '' })),
})
export const templates = (data: Data) => alive(data.plans).filter((p) => !p.clientId).sort((a, b) => a.title.localeCompare(b.title, 'pl'))
/** Do wersji 0.8 trening jednej osoby mógł być planem wspólnym. Poznajemy go po ciężarach i oddajemy tej osobie. Gdy nie wiadomo komu, zostaje planem. */
export function strayPlan(data: Data): Plan | null {
  for (const p of alive(data.plans)) {
    if (p.clientId || !p.blocks.some((b) => b.items.some((t) => t.load))) continue
    const people = alive(data.clients).map((c) => c.id), did = new Set(alive(data.sessions).filter((s) => s.planId === p.id).map((s) => s.clientId))
    const who = did.size ? [...did] : people
    if (who.length === 1 && people.includes(who[0]!)) return { ...p, clientId: who[0]! }
  }
  return null
}
const withBlocks = (p: Plan, blocks: Plan['blocks']): Plan => ({ ...p, blocks: blocks.filter((b) => b.items.length) })
export const editBlock = (p: Plan, i: number, x: Partial<Pick<Block<PlanItem>, 'sets' | 'rest'>>) =>
  withBlocks(p, p.blocks.map((b, q) => (q !== i ? b : { ...b, ...x, items: x.sets ? b.items.map(({ goal: _, ...t }) => t) : b.items })))
export const editItem = (p: Plan, i: number, j: number, x: Partial<PlanItem>) =>
  withBlocks(p, p.blocks.map((b, q) => (q !== i ? b : { ...b, items: b.items.map((t, r) => (r === j ? { ...t, ...x } : t)) })))
export const removeItem = (p: Plan, i: number, j: number) =>
  withBlocks(p, p.blocks.map((b, q) => (q !== i ? b : { ...b, items: b.items.filter((_, r) => r !== j) })))
export const addToPlan = (p: Plan, e: Exercise): Plan =>
  withBlocks(p, [...p.blocks, { section: p.blocks.at(-1)?.section ?? 'main', sets: { min: 3, max: 3 }, rest: 120, items: [{ exId: e.id, amount: null, load: null, note: '' }] }])
/** Na granicy części treningu blok najpierw przechodzi do sąsiedniej części. */
export function moveBlock(p: Plan, i: number, dir: -1 | 1): Plan {
  const a = p.blocks[i], b = p.blocks[i + dir]
  if (!a || !b) return p
  const blocks = [...p.blocks]
  if (a.section !== b.section) blocks[i] = { ...a, section: b.section }
  else { blocks[i] = b; blocks[i + dir] = a }
  return { ...p, blocks }
}
export function splitItem(p: Plan, i: number, j: number, dir: -1 | 1 = 1): Plan {
  const b = p.blocks[i]!, rest = { ...b, items: b.items.filter((_, q) => q !== j) }, own = { ...b, items: [b.items[j]!] }
  return withBlocks(p, p.blocks.flatMap((x, q) => (q !== i ? [x] : dir < 0 ? [own, rest] : [rest, own])))
}
/** W superserii zmienia kolejność, a z jej brzegu wychodzi jako osobne ćwiczenie. */
export function moveItem(p: Plan, i: number, j: number, dir: -1 | 1): Plan {
  const b = p.blocks[i]!
  if (b.items.length === 1) return moveBlock(p, i, dir)
  if (!b.items[j + dir]) return splitItem(p, i, j, dir)
  const items = [...b.items];[items[j], items[j + dir]] = [items[j + dir]!, items[j]!]
  return withBlocks(p, p.blocks.map((x, q) => (q === i ? { ...x, items } : x)))
}
/** Cel przeciągania: j to miejsce w superserii i, a bez j osobny blok przed blokiem i. Numery sprzed przesunięcia. */
export type Drop = { i: number; j: number } | { i: number; j: null; section: string }
export function dropItem(p: Plan, i: number, j: number | null, to: Drop): Plan {
  const src = p.blocks[i]
  if (!src) return p
  const moved = j === null ? src.items : src.items.slice(j, j + 1)
  // Puste miejsce po przesuwanym ćwiczeniu trzyma numerację aż do wstawienia.
  const blocks: Block<PlanItem | null>[] = p.blocks.map((b, q) => ({ ...b, items: b.items.map((t, r) => (q === i && (j === null || r === j) ? null : t)) }))
  if (to.j === null) blocks.splice(to.i, 0, { ...src, section: to.section, items: moved })
  else blocks[to.i]!.items.splice(to.j, 0, ...(to.i === i ? moved : moved.map(({ goal: _, ...t }) => t)))
  return withBlocks(p, blocks.map((b) => ({ ...b, items: b.items.filter((t) => t !== null) })))
}
export const joinPrev = (p: Plan, i: number): Plan =>
  withBlocks(p, p.blocks.flatMap((b, q) => (q === i - 1 ? [{ ...b, items: [...b.items, ...p.blocks[i]!.items] }] : q === i ? [] : [b])))
export function setSection(p: Plan, i: number, section: string): Plan {
  const all = p.blocks.map((b, q) => (q === i ? { ...b, section } : b)), pre = (b: Block<PlanItem>) => b.section === 'pre'
  return { ...p, blocks: [...all.filter(pre), ...all.filter((b) => !pre(b))] }
}
/** Ćwiczenia, których ta osoba nie robiła od co najmniej trzech tygodni. Najpierw te, które robiła najczęściej. */
export function stale(data: Data, clientId: string, now: number, skip: string[], days = 21, max = 5) {
  const seen = new Map<string, { at: number; n: number; sets: SetRec[]; ex: ExConfig }>()
  for (const s of history(data, clientId)) for (const t of s.blocks.flatMap((b) => b.items)) {
    const id = canon(data, t.exId), x = seen.get(id)
    // Samo wykonanie wystarcza: w notatkach nie każde ćwiczenie ma wynik.
    if (!x) seen.set(id, { at: s.startedAt, n: 1, sets: t.sets, ex: t.ex })
    else { x.n++; if (!x.sets.length) { x.sets = t.sets; x.ex = t.ex } }
  }
  const used = new Set(skip.map((id) => canon(data, id)))
  return [...seen].flatMap(([id, x]) => {
    const e = data.exercises[id], d = Math.floor((now - x.at) / 86400000)
    return e && !e.deleted && d >= days && !used.has(id) ? [{ e, days: d, ...x }] : []
  }).sort((a, b) => b.n - a.n || a.at - b.at).slice(0, max)
}

/* ---- progres ---- */
export type Trend = 'up' | 'same' | 'down' | 'mixed' | 'new'
export interface Result { sid: string; at: number; approx?: boolean; ex: ExConfig; sets: SetRec[]; best: SetRec }
/** apart: dawne wyniki połączonego ćwiczenia, zapisywane inaczej niż dziś, więc pokazane osobno. */
export interface ExProgress { apart?: boolean; exId: string; name: string; results: Result[]; first: Result; last: Result; trend: Trend }
const volume = (s: SetRec) => s.amount * (s.secs ?? 1)
const bestSet = (sets: SetRec[]) => sets.reduce((a, b) => (((b.weight ?? -1) - (a.weight ?? -1) || volume(b) - volume(a)) > 0 ? b : a))
/** Gdy ciężar i powtórzenia idą w przeciwne strony, nie zgadujemy, co jest lepsze. */
export function trendOf(a: SetRec, b: SetRec): Trend {
  if ((a.weight === null) !== (b.weight === null)) return 'mixed'
  const w = Math.sign((b.weight ?? 0) - (a.weight ?? 0)), v = Math.sign(volume(b) - volume(a))
  return w * v < 0 ? 'mixed' : w + v > 0 ? 'up' : w + v < 0 ? 'down' : 'same'
}
/** Porównuje pierwszy i ostatni wynik każdego ćwiczenia od podanej chwili. Wyniki w innych jednostkach niż ostatni pomija.
 *  Z data połączone ćwiczenia mają jeden szereg. Wyniki zapisane w inny sposób nigdy do niego nie wchodzą, ale też nie znikają: mają własny. */
export function progress(sessions: Session[], since: number, data?: Data): ExProgress[] {
  const by = new Map<string, (Result & { from: string })[]>()
  for (const s of sessions.filter((x) => x.endedAt && x.startedAt >= since).sort((a, b) => a.startedAt - b.startedAt)) {
    for (const t of s.blocks.flatMap((b) => b.items)) {
      const sets = t.sets.filter((x) => x.amount > 0)
      if (!sets.length) continue
      const id = data ? canon(data, t.exId) : t.exId, list = by.get(id) ?? [], prev = list.at(-1)
      by.set(id, list)
      if (prev?.sid === s.id && comparable(prev.ex, t.ex)) { prev.sets = [...prev.sets, ...sets]; prev.best = bestSet(prev.sets) }
      else list.push({ from: t.exId, sid: s.id, at: s.startedAt, approx: s.approx, ex: t.ex, sets, best: bestSet(sets) })
    }
  }
  const series = (exId: string, list: Result[], apart?: boolean): ExProgress => {
    const last = list.at(-1)!, results = list.filter((r) => comparable(r.ex, last.ex)), first = results[0]!
    return { exId, name: last.ex.name, results, first, last, trend: results.length < 2 ? 'new' : trendOf(first.best, last.best), ...(apart && { apart }) }
  }
  return [...by].flatMap(([exId, list]) => {
    const out = [series(exId, list)]
    // Każde z połączonych ćwiczeń, którego ostatni zapis nie pasuje do wspólnego szeregu, dostaje własny.
    for (const from of new Set(list.map((r) => r.from))) {
      const own = list.filter((r) => r.from === from), last = own.at(-1)!
      if (!out.some((p) => comparable(p.last.ex, last.ex))) out.push(series(from === exId ? `${exId}~` : from, list.filter((r) => comparable(r.ex, last.ex)), true))
    }
    return out
  })
}

export const STATUS: Record<InjuryStatus, string> = { active: 'Aktywna', watch: 'Obserwowana', done: 'Zakończona' }
const VS = { better: 'lepiej', same: 'tak samo', worse: 'gorzej' }
export const painText = (p: Pain) => p.pain === undefined ? 'brak odpowiedzi' : !p.pain ? 'bez bólu'
  : [`ból${p.level ? ` ${p.level}/10` : ''}`, p.vs && VS[p.vs], p.ex && `przy: ${p.ex}`].filter(Boolean).join(', ')
export const injuriesOf = (c?: Client): Injury[] => {
  const order = Object.keys(STATUS)
  return (c?.injuries ?? []).filter((x) => !x.gone).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.since - a.since)
}
export const addInjury = (c: Client, x: Injury): Client => ({ ...c, injuries: [...(c.injuries ?? []).filter((q) => q.id !== x.id), x] })
/** O co pytać przy tym treningu: aktywne kontuzje, które już wtedy były, potem inne z zapisaną odpowiedzią. Odpowiedź nie zmienia kolejności, bo następne stuknięcie trafiłoby w inną kontuzję. */
export function askPains(data: Data, s: Session): Pain[] {
  const own = s.check?.pains ?? [], end = s.endedAt || Infinity
  const now = injuriesOf(data.clients[s.clientId]).filter((x) => x.status === 'active' && (x.since <= end || own.some((p) => p.injury === x.id)))
  return [...now.map((x) => own.find((p) => p.injury === x.id) ?? { injury: x.id, text: x.text }), ...own.filter((p) => !now.some((x) => x.id === p.injury))]
}
export function setPain(s: Session, answer: Pain, at: number): Session {
  const pains = s.check?.pains ?? [], p = { ...answer, at }
  return { ...s, check: { at: 0, ...s.check, pains: pains.some((x) => x.injury === p.injury) ? pains.map((x) => (x.injury === p.injury ? p : x)) : [...pains, p] } }
}
/** Na koniec treningu zapisuje też pytania bez odpowiedzi, żeby było widać, że ktoś ich nie udzielił. Bez czasu, więc nie wygrają z prawdziwą odpowiedzią z innego urządzenia. */
export function closeCheck(data: Data, s: Session): Session {
  const pains = askPains(data, s)
  return s.check || pains.length ? { ...s, check: { at: 0, ...s.check, pains } } : s
}
/** Wszystkie odpowiedzi o jednej kontuzji, od najnowszej. */
export const painsOf = (data: Data, clientId: string, injury: string) =>
  history(data, clientId).flatMap((s) => (s.check?.pains ?? []).filter((p) => p.injury === injury).map((p) => ({ s, p })))

/** Litery bloków liczone osobno w każdej części treningu, jak w notatkach. */
export function letters(s: { blocks: { section: string }[] }): string[] {
  const n: Record<string, number> = {}
  return s.blocks.map((b) => String.fromCharCode(65 + (n[b.section] = (n[b.section] ?? -1) + 1) % 26))
}
/** Trening jako tekst, w układzie podobnym do notatek trenera. */
export function sessionText(s: Session, full = false): string {
  const lt = letters(s), out = [`${s.name} ${s.title}`.trim(), s.approx ? `ok. ${new Date(s.startedAt).toLocaleDateString('pl-PL')}, z notatek` : `${new Date(s.startedAt).toLocaleDateString('pl-PL')}${s.endedAt - s.startedAt > 1 ? ` · ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min` : ', z notatek'}`]
  s.blocks.forEach((b, i) => {
    out.push('')
    if (b.section && b.section !== s.blocks[i - 1]?.section) out.push(b.section, '')
    b.items.forEach((t, j) => {
      const rir = t.sets.some((x) => x.rir !== undefined) ? ` (RIR ${t.sets.map((x) => x.rir ?? '–').join(', ')})` : ''
      out.push(`${lt[i]}${j + 1} ${t.ex.name}: ${t.sets.length ? `${fmtSets(t.sets, t.ex)}${t.ex.perSide ? ' na stronę' : ''}` : `bez wyniku${full && (t.amount || t.load) ? `, cel ${fmtGoal(t, t.ex)}` : ''}`}${rir}`)
      if (full && t.note.trim()) out.push(`   z planu: ${t.note.trim()}`)
      if (whyText(t)) out.push(`   0 ${unitOf(t.ex)}: ${whyText(t)}`)
      if (t.comment?.trim()) out.push(`   ${t.comment.trim()}`)
    })
  })
  const c = s.check, after = [c?.ok !== undefined && (c.ok ? 'wszystko OK' : `nie wszystko OK${c.note?.trim() ? `: ${c.note.trim()}` : ''}`), ...(c?.pains ?? []).map((p) => `${p.text}: ${painText(p)}`)].filter(Boolean)
  if (after.length) out.push('', `Po treningu: ${after.join('; ')}`)
  return out.join('\n')
}
export const TRENDS: Record<Trend, [string, string]> = {
  up: ['↑', 'Progres'], same: ['=', 'Bez zmian'], down: ['↓', 'Słabiej'], mixed: ['≈', 'Inny zakres'], new: ['·', 'Za mało danych'],
}
/** Wszystko o jednej osobie jako zwykły tekst dla agenta AI. Bez imienia, bo tekst może trafić poza aplikację. */
export function summaryText(data: Data, clientId: string, since: number, now: number): string {
  const day = (t: number, approx?: boolean) => `${approx ? 'ok. ' : ''}${new Date(t).toLocaleDateString('pl-PL')}`
  const all = history(data, clientId), list = all.filter((s) => s.startedAt >= since), c = data.clients[clientId]
  const out = ['# Podsumowanie treningów podopiecznego', '', `Stan na ${day(now)}. Zakończone treningi: ${all.length}.`]
  if (list.length < all.length) out.push(`Ten tekst obejmuje tylko okres od ${day(since)}: ${list.length} z ${all.length} treningów.`)
  if (alive(data.sessions).some((s) => s.clientId === clientId && !s.endedAt)) out.push('Jeden trening jeszcze trwa i nie jest tu uwzględniony.')
  out.push('', '## Jak czytać', '', '- „80 kg × 5, 4 pow.” to dwie serie z ciężarem 80 kg: 5 i 4 powtórzenia.', '- „+” przed ciężarem znaczy ciężar dodany, np. do masy ciała lub sztangi.', '- „/ str.” i „na stronę” znaczą wynik na każdą stronę ciała.',
    '- RIR to liczba powtórzeń, które zostały w zapasie.', '- 0 powtórzeń to seria niewykonana. Powód jest podany, jeśli trener go zapisał.', '- Ból jest w skali 1–10. „Brak odpowiedzi” nie znaczy, że nie bolało.', '- „bez wyniku” znaczy, że wyniku nie zanotowano. Cel z planu nie jest wynikiem.', '- „ok.” przy dacie znaczy datę przybliżoną, z notatek.')
  if (c?.goal?.trim()) out.push('', '## Cel', '', c.goal.trim())
  if (c?.note.trim()) out.push('', '## Notatka o podopiecznym', '', c.note.trim())
  const hurt = injuriesOf(c)
  if (hurt.length) out.push('', '## Kontuzje', '', ...hurt.flatMap((x) => [`- ${x.text} [${STATUS[x.status].toLowerCase()}, zgłoszona ${day(x.since)}]`,
    ...painsOf(data, clientId, x.id).filter(({ s }) => s.startedAt >= since).map(({ s, p }) => `  - ${day(s.startedAt, s.approx)}, ${s.name}: ${painText(p)}`)]))
  const notes = list.flatMap((s) => s.blocks.flatMap((b) => b.items).flatMap((t) => [t.comment?.trim(), whyText(t) && `0 ${unitOf(t.ex)}: ${whyText(t)}`].filter(Boolean).map((x) => `- ${day(s.startedAt, s.approx)}, ${s.name}, ${t.ex.name}: ${x}`)))
  out.push('', '## Uwagi trenera i powody niewykonanych serii', '', ...(notes.length ? notes : ['Brak.']))
  out.push('', '## Progres na ćwiczeniach', '', 'Najlepsza seria z pierwszego i ostatniego treningu w tym okresie.', '')
  const best = (r: Result) => `${fmtSets([r.best], r.ex)}${side(r.ex)} (${day(r.at, r.approx)})`
  // Historia niżej ma nazwy z dnia treningu, więc przy połączonych ćwiczeniach mówimy, jak się wtedy nazywały.
  const also = (x: ExProgress) => { const own = data.exercises[x.exId]?.name ?? x.name, old = [...new Set(x.results.map((r) => r.ex.name))].filter((n) => n !== own); return old.length ? `. W historii też jako: ${old.join(', ')}` : '' }
  const p = progress(list, 0, data).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  out.push(...(p.length ? p.map((x) => `- ${data.exercises[x.exId]?.name ?? x.name} [${catName(data.exercises[x.exId]?.cat ?? x.last.ex.cat)}]: ${x.trend === 'new' ? best(x.last) : `${best(x.first)} → ${best(x.last)}`}. ${TRENDS[x.trend][1]}, treningi z wynikiem: ${x.results.length}${also(x)}`) : ['Brak wyników.']))
  out.push('', '## Historia treningów, od najnowszego', '', ...(list.length ? list.map((s) => `### ${sessionText(s, true)}\n`) : ['Brak treningów.']))
  return `${out.join('\n').trim()}\n`
}

/* ---- wyniki od podopiecznego ---- */
/** Zamienia wyniki od podopiecznego w zwykły trening. Null: nic nowego albo trener usunął ten trening.
 *  Niezakończony trening czeka, chyba że od ostatniej serii minęło 12 godzin. */
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const rng = (r: unknown): Range | null => { const x = r as Range | null; return x && num(x.min) && num(x.max) ? { min: x.min, max: x.max } : null }
/** Wyniki przychodzą z telefonu podopiecznego: bierzemy tylko to, co ma właściwy kształt. Null: nie da się ich użyć. */
export function cleanResult(raw: unknown): ClientResult | null {
  const w = raw as Record<string, unknown> | null
  if (!w || typeof w !== 'object' || typeof w.id !== 'string' || typeof w.clientId !== 'string' || typeof w.planId !== 'string' || !num(w.startedAt) || !Array.isArray(w.blocks)) return null
  const blocks = (w.blocks as unknown[]).slice(0, 40).map((b) => {
    const x = b as Record<string, unknown> | null
    if (!x || !Array.isArray(x.items)) return null
    const items = (x.items as unknown[]).slice(0, 20).map((i) => {
      const t = i as Record<string, unknown> | null
      return t && typeof t.exId === 'string' ? { exId: t.exId, amount: rng(t.amount), load: rng(t.load), note: str(t.note, 200), ...(num(t.secs) && { secs: t.secs }), ...(num(t.goal) && { goal: t.goal }) } : null
    })
    return { section: str(x.section, 20) || 'main', sets: rng(x.sets) ?? { min: 1, max: 1 }, rest: num(x.rest) ? x.rest : 0, items: items as (PlanItem | null)[] }
  })
  const sets: Record<string, ClientSet[]> = {}
  for (const [k, v] of Object.entries((w.sets && typeof w.sets === 'object' ? w.sets : {}) as Record<string, unknown>)) {
    if (!/^\d{1,2}\.\d{1,2}$/.test(k) || !Array.isArray(v)) continue
    sets[k] = v.slice(0, 50).flatMap((q): ClientSet[] => { const x = q as Record<string, unknown> | null; return x && num(x.amount) && num(x.at) ? [{ amount: x.amount, weight: num(x.weight) ? x.weight : null, at: x.at, ...(num(x.secs) && { secs: x.secs }) }] : [] })
  }
  const c = w.check as Record<string, unknown> | undefined
  return { id: w.id, clientId: w.clientId, planId: w.planId, name: str(w.name, 12), title: str(w.title, 60), startedAt: w.startedAt, endedAt: num(w.endedAt) ? w.endedAt : 0,
    blocks: blocks as Block<PlanItem>[], sets, ...(c && typeof c === 'object' && num(c.at) && { check: { at: c.at, ...(typeof c.ok === 'boolean' && { ok: c.ok }), ...(str(c.note, 1000) && { note: str(c.note, 1000) }), ...(Array.isArray(c.pains) && { pains: cleanPains(c.pains, c.at) }) } }) }
}
const VSES = ['better', 'same', 'worse']
/** Odpowiedzi podopiecznego o ból. Opis kontuzji bierzemy potem od trenera, nie z telefonu. */
function cleanPains(list: unknown[], at: number): Pain[] {
  return list.slice(0, 20).flatMap((q): Pain[] => {
    const x = q as Record<string, unknown> | null
    if (!x || typeof x.injury !== 'string' || typeof x.pain !== 'boolean') return []
    const level = num(x.level) && Number.isInteger(x.level) && x.level >= 1 && x.level <= 10 ? x.level : undefined
    return [{ injury: x.injury.slice(0, 64), text: '', pain: x.pain, ...(x.pain && level && { level }), ...(typeof x.vs === 'string' && VSES.includes(x.vs) && { vs: x.vs as Pain['vs'] }),
      ...(x.pain && typeof x.exId === 'string' && { exId: x.exId.slice(0, 64) }), at: num(x.at) ? Math.min(x.at, at) : at }]
  })
}
const hashOf = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }
/** Czy na tym urządzeniu brakuje ćwiczeń z wyników (np. jeszcze nie pobrane z chmury). Wtedy czekamy, zamiast zgubić serie. */
export const missingExercises = (data: Data, w: ClientResult) => w.blocks.some((b) => b?.items.some((t) => t && !data.exercises[t.exId]))
export function fromClient(data: Data, raw: ClientResult, now: number): Session | null {
  const w = cleanResult(raw)
  if (!w) return null
  const old = data.sessions[w.id], v = hashOf(JSON.stringify(w))
  if (old?.deleted || !data.clients[w.clientId] || data.clients[w.clientId]!.deleted) return null
  // Tylko trening od tego samego podopiecznego i tylko nowa wersja: poprawki trenera zostają.
  if (old && (old.from !== 'client' || old.clientId !== w.clientId || old.clientV === v)) return null
  const all = Object.values(w.sets ?? {}).flat(), last = Math.max(w.startedAt, ...all.map((x) => x.at))
  const endedAt = w.endedAt || (now - last > 12 * 3600e3 ? last : 0)
  if (!endedAt) return null
  const blocks: Block<SessionItem>[] = []
  w.blocks.forEach((b, i) => {
    if (!b) return
    const items = b.items.flatMap((p, j): SessionItem[] => {
      const e = p && exOf(data, p.exId)
      if (!p || !e) return []
      const sets = (w.sets?.[`${i}.${j}`] ?? []).map((x, k): SetRec => ({ id: `${w.id}-${i}-${j}-${k}`, amount: x.amount, weight: e.weight === 'none' ? null : x.weight, ...(e.measure === 'repsTime' && { secs: x.secs ?? 0 }), at: x.at, by: 'podopieczny' }))
      return [{ exId: e.id, amount: p.amount, ...(p.secs !== undefined && { secs: p.secs }), load: p.load, ...(p.goal !== undefined && { goal: p.goal }), note: p.note ?? '', id: `${w.id}-${i}-${j}`, ex: configOf(e), sets }]
    })
    if (items.length) blocks.push({ section: b.section, sets: b.sets, rest: b.rest, items })
  })
  // Odpowiedzi o ból tylko o kontuzje tej osoby; opis z profilu u trenera.
  const known = new Map(injuriesOf(data.clients[w.clientId]).map((x) => [x.id, x.text]))
  const told = (w.check?.pains ?? []).flatMap((p) => (known.has(p.injury) ? [(({ exId, ex: _, ...q }) => ({ ...q, text: known.get(p.injury)!, ...(exId && data.exercises[exId] && { exId: exOf(data, exId)!.id, ex: exOf(data, exId)!.name }) }))(p)] : []))
  const check = w.check ? { at: w.check.at, ...(w.check.ok !== undefined && { ok: w.check.ok }), ...(w.check.note && { note: w.check.note, noteAt: w.check.at }), pains: told } : undefined
  let s: Session = { id: w.id, updatedAt: old?.updatedAt ?? 0, clientId: w.clientId, planId: w.planId, name: w.name || 'Trening', title: w.title ?? '',
    startedAt: w.startedAt, endedAt, blocks, from: 'client', clientV: v, ...(check && { check }), cur: null, rest: null, watch: null }
  s = closeCheck(data, s)
  // Odpowiedź trenera zmieniona po odpowiedzi podopiecznego (późniejsza) zostaje.
  if (old?.check && s.check) s = { ...s, check: { ...s.check, pains: [
    ...s.check.pains.map((p) => { const o = old.check!.pains.find((q) => q.injury === p.injury && q.pain !== undefined); return o && (o.at ?? 0) > (p.at ?? 0) ? o : p }),
    ...old.check.pains.filter((o) => o.pain !== undefined && !s.check!.pains.some((p) => p.injury === o.injury))] } }
  if (old && JSON.stringify({ ...old, updatedAt: 0, seen: 0 }) === JSON.stringify({ ...s, updatedAt: 0, seen: 0 })) return null
  return s
}

/** Treningi wpisane przez podopiecznych, których trener jeszcze nie obejrzał. */
export const unseen = (data: Data, now = Date.now()) => alive(data.sessions).filter((s) => s.from === 'client' && s.endedAt > now - 14 * 86400000 && !s.seen && data.clients[s.clientId] && !data.clients[s.clientId]!.deleted).sort((a, b) => b.startedAt - a.startedAt)

/** Ostatnie wykonanie ćwiczenia przez tę osobę, razem z celem, jaki wtedy był. */
function lastItem(data: Data, clientId: string, exId: string, ex: ExConfig): { s: Session; t: SessionItem; b: Block<SessionItem>; twice: boolean } | null {
  const past = history(data, clientId), is = matcher(data, exId, ex), own = canon(data, exId)
  for (const s of past) for (const b of s.blocks) for (const t of b.items) {
    if (t.sets.length && is(t)) return { s, t, b, twice: s.blocks.flatMap((x) => x.items).filter((x) => canon(data, x.exId) === own).length > 1 }
  }
  return null
}
/** Ból zgłoszony przy tym ćwiczeniu od ostatniego razu, gdy było robione (albo ból bez wskazanego ćwiczenia w tamtym treningu).
 *  Wtedy nie podpowiadamy większego ciężaru: decyzja należy do trenera. */
export function painAt(data: Data, clientId: string, exId: string, ex: ExConfig): Pain | null {
  const lastDone = lastItem(data, clientId, exId, ex)?.s
  if (!lastDone) return null
  const own = canon(data, exId)
  for (const s of history(data, clientId)) {
    const p = s.check?.pains?.find((x) => x.pain && ((x.exId && canon(data, x.exId) === own) || (s === lastDone && !x.exId)))
    if (p) return p
    if (s === lastDone) break
  }
  return null
}
/** Podpowiedź progresji: ostatnio każda seria dobiła do górnej granicy celu przy tym samym ciężarze, więc ciężar o krok wyżej.
 *  Tylko podpowiedź: trener ją przyjmuje albo nie. Null, gdy nie ma czego podpowiedzieć albo plan już ma ten ciężar. */
export function nextLoad(data: Data, clientId: string, t: PlanItem, e: ExConfig): { from: number; to: number; amount: number } | null {
  return painAt(data, clientId, t.exId, e) ? null : loadHint(data, clientId, t, e)
}
/** Podpowiedź bez sprawdzania bólu: do pokazania trenerowi, którą podpowiedź wstrzymał ból. */
export function loadHint(data: Data, clientId: string, t: PlanItem, e: ExConfig): { from: number; to: number; amount: number } | null {
  if (!clientId || e.weight === 'none' || !e.step) return null
  const found = lastItem(data, clientId, t.exId, e)
  // To samo ćwiczenie dwa razy (np. rozgrzewka i seria główna): nie wiadomo, które porównać.
  if (!found || found.twice) return null
  const last = found.t, goal = last.amount?.max
  if (!goal || (t.amount && t.amount.max > goal)) return null // trener już podniósł cel powtórzeń
  const sets = last.sets, w = sets.map((x) => x.weight)
  if (sets.length < found.b.sets.min || sets.some((x) => x.amount <= 0 || x.weight === null || x.est) || new Set(w).size !== 1) return null
  if (!sets.every((x) => x.amount >= goal)) return null
  const from = w[0]!, to = Math.round((from + e.step) * 100) / 100
  if (t.load && t.load.max !== from) return null // inny ciężar w planie, np. celowo lżej
  return { from, to, amount: goal }
}
