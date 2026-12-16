import { COLS, type Col, type Data, type Doc } from './types'

const empty = (): Data => ({ clients: {}, exercises: {}, plans: {}, sessions: {} })
export interface Backup extends Partial<Record<Col, Doc[]>> { app: 'dziennik-trenera'; version: 1 }

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => COLS.forEach((c) => r.result.createObjectStore(c, { keyPath: 'id' }))
    r.onsuccess = () => ok(r.result)
    r.onerror = () => no(r.error)
    r.onblocked = () => no(new Error('blocked'))
  })
}

/** Dane w pamięci telefonu (IndexedDB). Każda zmiana zaczyna się zapisywać od razu, a nieudana jest ponawiana. */
export class Store {
  data = empty()
  failed = false
  private dirty = new Map<string, { col: Col; doc: Doc }>()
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
    s.watchDb()
    return s
  }
  private watchDb() { this.db.onversionchange = () => this.db.close() }

  subscribe(f: () => void) { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  private notify() { this.listeners.forEach((f) => f()) }
  get saved() { return this.dirty.size === 0 }

  put<C extends Col>(col: C, doc: Data[C][string]) { this.putMany([[col, doc]]) }
  remove(col: Col, id: string) {
    const d = this.data[col][id]
    if (d) this.putMany([[col, { ...d, deleted: true }]])
  }
  private putMany(list: [Col, Doc][], keepTime = false) {
    const batch = list.map(([col, d]) => {
      const old = this.data[col][d.id]
      const doc = keepTime ? d : { ...d, updatedAt: Math.max(Date.now(), (old?.updatedAt ?? 0) + 1) }
      ;(this.data[col] as Record<string, Doc>)[doc.id] = doc
      const entry = { col, doc }
      this.dirty.set(`${col}/${doc.id}`, entry)
      return entry
    })
    this.write(batch)
    this.notify()
  }
  private write(batch: { col: Col; doc: Doc }[]) {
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
