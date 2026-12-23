import { CloudError, type PushResult, type Remote } from './cloud'
import { print, reopen, TOO_BIG, weigh } from './skrot'
import type { Store } from './store'
import { PROFILE, type Block, type Check, type Client, type Col, type Data, type Doc, type Exercise, type Injury, type Session, type SessionItem } from './types'

/** Łączy dwie wersje treningu. Seria zapisana na dowolnym urządzeniu zostaje, chyba że ktoś ją usunął. */
export function mergeSessions(a: Session, b: Session): Session {
  const [neu, old] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a]
  const ids = (s: Session) => new Set(s.blocks.flatMap((x) => x.items.flatMap((t) => t.sets.map((q) => q.id))))
  const has = { neu: ids(neu), old: ids(old) }
  // Przywrócenie usuniętej serii („Cofnij”) unieważnia wcześniejszy znacznik w tej samej wersji.
  const gone = new Set([...(neu.gone ?? []).filter((x) => !has.neu.has(x)), ...(old.gone ?? []).filter((x) => !has.old.has(x))])
  const oldItems = new Map(old.blocks.flatMap((x) => x.items.map((t) => [t.id, t] as const)))
  const join = (t: SessionItem): SessionItem => {
    const extra = (oldItems.get(t.id)?.sets ?? []).filter((x) => !t.sets.some((q) => q.id === x.id))
    const sets = [...t.sets, ...extra].filter((x) => !gone.has(x.id))
    return { ...t, sets: extra.length ? sets.sort((x, y) => x.at - y.at) : sets }
  }
  const blocks: Block<SessionItem>[] = neu.blocks.map((x) => ({ ...x, items: x.items.map(join) }))
  const known = new Set(blocks.flatMap((x) => x.items.map((t) => t.id))), endedAt = neu.endedAt || old.endedAt
  for (const x of old.blocks) {
    // W zakończonym treningu nie ma ćwiczeń bez serii, więc pustych nie przywracamy. Wyjątek: przepisane z notatek mają „Bez wyniku”.
    const items = x.items.filter((t) => !known.has(t.id)).map((t) => ({ ...t, sets: t.sets.filter((q) => !gone.has(q.id)) })).filter((t) => t.sets.length || !endedAt || t.id.startsWith('imp-s-'))
    if (!items.length) continue
    const home = blocks.find((y) => y.items.some((t) => x.items.some((q) => q.id === t.id)))
    if (home) home.items.push(...items); else blocks.push({ ...x, items })
  }
  const out: Session = { ...neu, blocks, endedAt }
  if (old.check) out.check = neu.check ? mergeCheck(neu.check, old.check) : old.check
  if (gone.size) out.gone = [...gone]; else delete out.gone
  // Obejrzany na jednym urządzeniu: obejrzany wszędzie. Nowsza wersja od podopiecznego znowu jest nowa.
  if (neu.clientV === old.clientV && (neu.seen || old.seen)) out.seen = Math.max(neu.seen ?? 0, old.seen ?? 0)
  return endedAt ? { ...out, cur: null, rest: null, watch: null } : out
}
/** Z dwóch ankiet zostaje późniejsza wersja każdej odpowiedzi z osobna. */
function mergeCheck(a: Check, b: Check): Check {
  const ok = b.at > a.at ? b : a, note = (b.noteAt ?? 0) > (a.noteAt ?? 0) ? b : a
  return { ...a, at: ok.at, ok: ok.ok, note: note.note, noteAt: note.noteAt, pains: [
    ...a.pains.map((x) => b.pains.find((q) => q.injury === x.injury && (q.at ?? 0) > (x.at ?? 0)) ?? x),
    ...b.pains.filter((x) => !a.pains.some((q) => q.injury === x.injury))] }
}
/** Status i opis kontuzji mają własny czas zmiany. Usunięcie jest ostateczne. */
function mergeInjury(x: Injury, y?: Injury): Injury {
  if (!y) return x
  const st = y.changed > x.changed ? y : x, nm = (y.named ?? 0) > (x.named ?? 0) ? y : x, at = Math.max(x.at, y.at), gone = x.gone || y.gone
  return st === x && nm === x && at === x.at && gone === x.gone ? x : { ...x, status: st.status, changed: st.changed, text: nm.text, ...(nm.named && { named: nm.named }), at, ...(gone && { gone }) }
}
/** Łączy dwie wersje profilu pole po polu: wygrywa późniejsza zmiana danego pola. */
export function mergeClients(a: Client, b: Client): Client {
  let [neu, old] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a]
  const late = PROFILE.filter((f) => (old.edited?.[f] ?? 0) > (neu.edited?.[f] ?? 0))
  const mine = neu.injuries ?? [], other = old.injuries ?? []
  const injuries: Injury[] = [...mine.map((x) => mergeInjury(x, other.find((q) => q.id === x.id))), ...other.filter((x) => !mine.some((q) => q.id === x.id))]
  if (injuries.length !== mine.length || injuries.some((x, i) => x !== mine[i])) neu = { ...neu, injuries }
  if ((old.link?.at ?? 0) > (neu.link?.at ?? 0)) neu = { ...neu, link: old.link }
  if (!late.length) return neu
  return { ...neu, ...Object.fromEntries(late.map((f) => [f, old[f]])), edited: { ...neu.edited, ...Object.fromEntries(late.map((f) => [f, old.edited![f]])) } }
}
/** Ćwiczenie: wygrywa nowsza wersja, ale połączenia i odpowiedzi „Różne” mają własny czas, więc zmiana kroku na jednym urządzeniu nie cofa porządków z drugiego. */
export function mergeExercises(a: Exercise, b: Exercise): Exercise {
  const [neu, old] = a.updatedAt >= b.updatedAt ? [a, b] : [b, a], diff = { ...neu.diff }
  for (const [k, t] of Object.entries(old.diff ?? {})) if (Math.abs(t) > Math.abs(diff[k] ?? 0)) diff[k] = t
  return { ...neu, ...((old.linkAt ?? 0) > (neu.linkAt ?? 0) && { into: old.into, base: old.base, took: old.took, linkAt: old.linkAt }), ...((neu.diff || old.diff) && { diff }) }
}
const mergeBoth = (col: Col, a: Doc, b: Doc): Doc =>
  col === 'sessions' ? mergeSessions(a as Session, b as Session) : col === 'clients' ? mergeClients(a as Client, b as Client) : col === 'exercises' ? mergeExercises(a as Exercise, b as Exercise) : a.updatedAt >= b.updatedAt ? a : b
/** Łączy dwie wersje dokumentu. Cofnięcie importu to nie zwykłe usunięcie: zabiera tylko to, czego nikt nie ruszał.
 *  - druga wersja zmieniona po imporcie: zostaje, jakby cofnięcia nie było, bez względu na to, co było później,
 *  - druga wersja usunięta przez trenera: usunięcie jest ostateczne,
 *  - druga wersja bez zmian: jak zawsze wygrywa późniejsza. */
export function mergeDocs(col: Col, a: Doc, b: Doc): Doc {
  if (!!(a.deleted && a.undo) === !!(b.deleted && b.undo)) return mergeBoth(col, a, b)
  const [out, other] = a.deleted && a.undo ? [a, b] : [b, a]
  if (other.deleted) return mergeBoth(col, { ...reopen(out), deleted: true }, other)
  return print(other) !== out.undo ? mergeBoth(col, { ...reopen(out), updatedAt: 0 }, other) : mergeBoth(col, a, b)
}
/** Co ma wrócić po cofnięciu importu, gdy są już dane ze wszystkich urządzeń: rzeczy zmienione po imporcie (starsza aplikacja łączy je z usunięciem)
 *  oraz osoby i ćwiczenia, na które wskazuje istniejący trening lub plan. Nic poza cofnięciem importu nie usuwa osób ani ćwiczeń.
 *  Każde urządzenie wylicza dokładnie to samo, a nic automatycznie nie usuwa z powrotem, więc wymiana się kończy. */
export function revive(data: Data): [Col, Doc][] {
  const out: [Col, Doc][] = [], back = <T extends Doc>(col: Col, d: T): T => { const x = { ...reopen(d), updatedAt: d.updatedAt + 1 }; out.push([col, x]); return x }
  const changed = (d: Doc) => !!d.deleted && !!d.undo && print(d) !== d.undo
  const live = [...Object.values(data.sessions).map((s) => (changed(s) ? back('sessions', s) : s)), ...Object.values(data.plans)].filter((x) => !x.deleted)
  const people = new Set(live.map((x) => x.clientId)), used = new Set(live.flatMap((x) => (x.blocks as Block<{ exId: string }>[]).flatMap((b) => b.items.map((t) => t.exId))))
  for (const c of Object.values(data.clients)) if (c.deleted && (people.has(c.id) || changed(c))) back('clients', c)
  for (const e of Object.values(data.exercises)) if (e.deleted && (used.has(e.id) || changed(e))) back('exercises', e)
  return out
}

export interface Api {
  readonly session: { user: string } | null
  pull(after: number, lim: number): Promise<Remote[]>
  push(docs: { col: Col; base: number; data: Doc }[]): Promise<PushResult[]>
}
export type Status = 'off' | 'busy' | 'ok' | 'offline' | 'login' | 'error'
const PAGE = 200

/** Wymiana z chmurą w tle. Nigdy nie wstrzymuje zapisu na telefonie. */
export class Sync {
  status: Status = 'off'
  private running: Promise<void> | null = null
  private again = false
  private healed = ''
  private timer: ReturnType<typeof setTimeout> | undefined
  constructor(private store: Store, private api: Api, private changed: () => void = () => {}) {}

  later(ms = 1500) { clearTimeout(this.timer); this.timer = setTimeout(() => void this.run(), ms) }
  run(): Promise<void> {
    if (this.running) { this.again = true; return this.running }
    return this.running = this.loop().finally(() => { this.running = null; this.changed() })
  }
  private set(s: Status) { this.status = s; this.changed() }
  private async loop() {
    const user = this.api.session?.user, store = this.store
    if (!user) return this.set(store.owner ? 'login' : 'off')
    if (store.owner !== user) return this.set('login')
    this.set('busy')
    try {
      do {
        this.again = false
        for (;;) {
          const list = await this.api.pull(store.cursor, PAGE)
          if (store.owner !== user) return
          if (list.length) store.receive(list, list.at(-1)!.seq, mergeDocs)
          if (list.length < PAGE) break
        }
        // Dopiero po pobraniu wszystkiego: w połowie mogłoby jeszcze brakować usunięcia treningu.
        const rev = () => JSON.stringify(store.rev)
        if (this.healed !== rev()) { store.saveAll(revive(store.data), true); this.healed = rev() }
        for (let tries = 0; tries < 50; tries++) {
          // Dokument, którego baza nie przyjmie, nie może zatrzymać pozostałych.
          const part: ReturnType<Store['pending']> = []
          for (const p of store.pending()) { if (part.length === 50) break; if (weigh(p.data) < TOO_BIG) part.push(p) }
          if (!part.length) break
          const res = await this.api.push(part)
          if (store.owner !== user) return
          store.receive(res.filter((r): r is Remote & { ok: false } => !r.ok), 0, mergeDocs)
          store.confirm(res.filter((r) => r.ok) as Extract<PushResult, { ok: true }>[])
          if (res.some((r) => !r.ok)) this.again = true // inne urządzenie właśnie coś wysłało: pobieramy resztę
        }
      } while (this.again)
      this.set(store.pending().some((p) => weigh(p.data) >= TOO_BIG) ? 'error' : 'ok')
    } catch (e) {
      const kind = e instanceof CloudError ? e.kind : 'other'
      this.set(kind === 'other' ? 'error' : kind)
      if (kind !== 'login') this.later(kind === 'offline' ? 30000 : 120000)
    }
  }
}
