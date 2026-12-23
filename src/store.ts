import type { PushResult, Remote } from './cloud'
import { COLS, type Col, type Data, type Doc, type Exercise } from './types'

/** Co chmura wie o dokumencie: numer wersji w chmurze i chwila zmiany, którą tam wysłaliśmy. */
interface Mark { id: string; seq: number; at: number }
type Entry = { col: Col; doc: Doc } | { col: 'sync'; doc: Mark | { id: '~owner'; user: string } }
const STORES = [...COLS, 'sync'] as const

const empty = (): Data => ({ clients: {}, exercises: {}, plans: {}, sessions: {} })
export interface Backup extends Partial<Record<Col, Doc[]>> { app: 'dziennik-trenera'; version: 1 }

/** Porównuje treść bez względu na kolejność pól, bo baza w chmurze zapisuje je po swojemu. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]))
}
function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, 2)
    r.onupgradeneeded = () => STORES.forEach((c) => { if (!r.result.objectStoreNames.contains(c)) r.result.createObjectStore(c, { keyPath: 'id' }) })
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
    r.onblocked = () => no(new Error('blocked'))
  })
}

/** Dane w pamięci telefonu (IndexedDB). Każda zmiana zaczyna się zapisywać od razu, a nieudana jest ponawiana. */
export class Store {
  data = empty()
  failed = false
  owner: string | null = null
  cursor = 0
  /** Rośnie przy każdej zmianie kolekcji: po nim poznaje się, czy wyliczenia z danych są jeszcze aktualne. */
  rev: Record<Col, number> = { clients: 0, exercises: 0, plans: 0, sessions: 0 }
  private marks = new Map<string, Mark>()
  private dirty = new Map<string, Entry>()
  private listeners = new Set<() => void>()
  private retry: ReturnType<typeof setTimeout> | undefined
  private constructor(private name: string, private db: IDBDatabase) {}

  static async open(name = 'dziennik-trenera'): Promise<Store> {
    const s = new Store(name, await openDb(name))
    await Promise.all(COLS.map((c) => new Promise<void>((ok, no) => {
      const r = s.db.transaction(c).objectStore(c).getAll()
      r.onsuccess = () => { for (const d of r.result as Doc[]) (s.data[c] as Record<string, Doc>)[d.id] = d; ok() }
      r.onerror = () => no(r.error)
    })))
    await new Promise<void>((ok, no) => {
      const r = s.db.transaction('sync').objectStore('sync').getAll()
      r.onsuccess = () => {
        for (const m of r.result as (Mark & { user?: string })[]) {
          if (m.id === '~owner') s.owner = m.user!
          else if (m.id === '~cursor') s.cursor = m.seq
          else s.marks.set(m.id, m)
        }
        ok()
      }
      r.onerror = () => no(r.error)
    })
    s.watchDb()
    return s
  }
  private watchDb() { this.db.onversionchange = () => this.db.close() }

  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  private notify() { this.listeners.forEach((f) => f()) }
  get saved() { return this.dirty.size === 0 }

  put<C extends Col>(col: C, doc: Data[C][string]) { this.putMany([[col, doc]]) }
  /** Kilka dokumentów razem albo wcale, np. oba ćwiczenia przy łączeniu. */
  putAll<C extends Col>(col: C, docs: Data[C][string][]) { if (docs.length) this.putMany(docs.map((d) => [col, d])) }
  /** Dokumenty z różnych kolekcji razem albo wcale, np. cały import. */
  saveAll(list: [Col, Doc][], keepTime = false) { if (list.length) this.putMany(list, keepTime) }
  remove(col: Col, id: string) {
    const d = this.data[col][id]
    if (d) this.putMany([[col, { ...d, deleted: true }]])
  }
  private putMany(list: [Col, Doc][], keepTime = false, sync: Extract<Entry, { col: 'sync' }>[] = []) {
    const batch: Entry[] = list.map(([col, d]) => {
      const old = this.data[col][d.id]
      const doc = keepTime ? d : { ...d, updatedAt: Math.max(Date.now(), (old?.updatedAt ?? 0) + 1) }
      ;(this.data[col] as Record<string, Doc>)[doc.id] = doc
      return { col, doc }
    })
    for (const [col] of list) this.rev[col]++
    batch.push(...sync)
    for (const b of batch) this.dirty.set(`${b.col}/${b.doc.id}`, b)
    this.write(batch)
    this.notify()
  }
  private write(batch: Entry[]) {
    const fail = () => {
      this.failed = true
      clearTimeout(this.retry)
      this.retry = setTimeout(() => void this.recover(), 1500)
      this.notify()
    }
    try {
      const tx = this.db.transaction([...new Set(batch.map((b) => b.col))], 'readwrite', { durability: 'strict' })
      for (const b of batch) tx.objectStore(b.col).put(b.doc)
      tx.oncomplete = () => {
        for (const b of batch) { const k = `${b.col}/${b.doc.id}`; if (this.dirty.get(k) === b) this.dirty.delete(k) }
        if (!this.dirty.size) this.failed = false
        this.notify()
      }
      tx.onabort = fail
    } catch { fail() }
  }
  /** iPhone potrafi zerwać połączenie z pamięcią po uśpieniu aplikacji: otwieramy je ponownie i dopisujemy zaległe zmiany. */
  async recover() {
    if (!this.dirty.size) return
    try { this.db.close() } catch { /* połączenie już zamknięte */ }
    try { this.db = await openDb(this.name); this.watchDb() } catch { /* spróbujemy znowu przy kolejnym zapisie */ }
    this.write([...this.dirty.values()])
  }
  close() { this.db.close() }

  /* ---- chmura ---- */
  setOwner(user: string) { this.owner = user; this.putMany([], false, [{ col: 'sync', doc: { id: '~owner', user } }]) }
  /** Dokumenty, których chmura jeszcze nie ma w tej wersji. */
  pending(): { col: Col; base: number; data: Doc }[] {
    const list = COLS.flatMap((col) => Object.values(this.data[col] as Record<string, Doc>).flatMap((data) => {
      const m = this.marks.get(`${col}/${data.id}`)
      return m?.at === data.updatedAt ? [] : [{ col, base: m?.seq ?? 0, data }]
    }))
    // Usunięte osoby i ćwiczenia na końcu: inne urządzenie najpierw dowie się, że zniknęły ich treningi.
    const last = (p: { col: Col; data: Doc }) => !!p.data.deleted && (p.col === 'clients' || p.col === 'exercises')
    return [...list.filter((p) => !last(p)), ...list.filter(last)]
  }
  private mark(col: Col, id: string, seq: number, at: number): Extract<Entry, { col: 'sync' }> {
    const doc = { id: `${col}/${id}`, seq, at }
    this.marks.set(doc.id, doc)
    return { col: 'sync', doc }
  }
  /** Przyjmuje wersje z chmury. Dane, znaczniki i miejsce odczytu trafiają do pamięci razem albo wcale. */
  receive(list: Remote[], cursor: number, merge: (col: Col, a: Doc, b: Doc) => Doc) {
    const docs: [Col, Doc][] = [], sync: Extract<Entry, { col: 'sync' }>[] = []
    for (const r of list) {
      const key = `${r.col}/${r.data.id}`, own = this.data[r.col][r.data.id] as Doc | undefined, m = this.marks.get(key)
      if (m && m.seq >= r.seq) continue
      // Nowsza wersja bez późniejszego połączenia ćwiczeń przyszła z aplikacji 0.17.1 lub starszej, która go nie zna: połączenie wraca.
      const lost = r.col === 'exercises' && !!own && !own.deleted && !r.data.deleted && ((own as Exercise).linkAt ?? 0) > ((r.data as Exercise).linkAt ?? 0)
      if (!own || (m?.at === own.updatedAt && !lost)) docs.push([r.col, r.data])
      else {
        const both = merge(r.col, own, r.data)
        docs.push([r.col, same(both, r.data) ? r.data : { ...both, updatedAt: Math.max(own.updatedAt, r.data.updatedAt) + 1 }])
      }
      sync.push(this.mark(r.col, r.data.id, r.seq, r.data.updatedAt))
    }
    if (cursor > this.cursor) { this.cursor = cursor; sync.push({ col: 'sync', doc: { id: '~cursor', seq: cursor, at: 0 } }) }
    if (sync.length) this.putMany(docs, true, sync)
  }
  confirm(list: Extract<PushResult, { ok: true }>[]) {
    if (list.length) this.putMany([], true, list.map((r) => this.mark(r.col, r.id, r.seq, r.at)))
  }
  /** Czyści telefon po wylogowaniu. Wywoływać tylko, gdy wszystko jest już w chmurze. */
  async wipe() {
    await new Promise<void>((ok, no) => {
      const tx = this.db.transaction([...STORES], 'readwrite', { durability: 'strict' })
      STORES.forEach((c) => tx.objectStore(c).clear())
      tx.oncomplete = () => ok(); tx.onabort = () => no(tx.error)
    })
    for (const c of COLS) this.rev[c]++
    this.data = empty(); this.marks.clear(); this.dirty.clear(); this.owner = null; this.cursor = 0
    this.notify()
  }

  backup(): Backup {
    const out: Backup = { app: 'dziennik-trenera', version: 1 }
    for (const c of COLS) out[c] = Object.values(this.data[c])
    return out
  }
  /** Dokłada dane z pliku. Nowsza wersja na telefonie zawsze wygrywa. */
  restore(json: unknown): number {
    const b = json as Backup
    if (!b || b.app !== 'dziennik-trenera' || b.version !== 1) throw new Error('To nie jest plik z tej aplikacji.')
    const list: [Col, Doc][] = []
    for (const c of COLS) {
      const docs = b[c] ?? []
      if (!Array.isArray(docs)) throw new Error('Plik jest uszkodzony.')
      for (const d of docs) {
        if (!d || typeof d.id !== 'string' || typeof d.updatedAt !== 'number') throw new Error('Plik jest uszkodzony.')
        const own = this.data[c][d.id]
        if (!own || own.updatedAt < d.updatedAt) list.push([c, d])
      }
    }
    if (list.length) this.putMany(list, true)
    return list.length
  }
}
