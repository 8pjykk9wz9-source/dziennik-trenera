// Import i cofnięcie na dwóch urządzeniach. Chmura jest udawana, ale z tą samą zasadą wersji co prawdziwa. Dane są zmyślone.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { join } from '../src/baza'
import { analyzeNow, build, namesakes, readImport, revert, type Built } from '../src/importer'
import { addInjury, alive, canon, injuriesOf, removeSet, setComment } from '../src/logic'
import { Store } from '../src/store'
import { mergeClients, mergeDocs, mergeSessions, Sync } from '../src/sync'
import type { Client, Col, Doc, Session } from '../src/types'
import { ex } from './fixtures'

const NOW = new Date(2026, 11, 20, 12).getTime(), wait = () => new Promise((r) => setTimeout(r, 4))
type Merge = typeof mergeDocs
class Srv {
  seq = 0; m = new Map<string, { col: Col; seq: number; data: any }>(); session = { user: 'u' }; pushes = 0
  async pull(after: number, lim: number) { return structuredClone([...this.m.values()].filter((x) => x.seq > after).sort((a, b) => a.seq - b.seq).slice(0, lim)) }
  async push(docs: { col: Col; base: number; data: Doc }[]) { return docs.map((d) => { this.pushes++; const k = `${d.col}/${d.data.id}`, c = this.m.get(k); if (c && c.seq !== d.base) return structuredClone({ ok: false as const, ...c }); const n = { col: d.col, seq: ++this.seq, data: JSON.parse(JSON.stringify(d.data)) }; this.m.set(k, n); return { ok: true as const, col: d.col, seq: n.seq, id: d.data.id, at: d.data.updatedAt } }) }
}
/** Wersja 0.17.1: łączy po staremu i nie zna późniejszych zasad. */
const old: Merge = (c, a, b) => c === 'sessions' ? mergeSessions(a as Session, b as Session) : c === 'clients' ? mergeClients(a as Client, b as Client) : a.updatedAt >= b.updatedAt ? a : b
let n = 0
async function dev(srv: Srv, legacy = false) {
  const store = await Store.open(`imp-sync-${++n}`), sync = new Sync(store, srv as any); store.setOwner('u')
  const run = !legacy ? () => sync.run() : async () => {
    const l = await srv.pull(store.cursor, 999); if (l.length) store.receive(l, l.at(-1)!.seq, old)
    for (let i = 0; i < 9 && store.pending().length; i++) { const r = await srv.push(store.pending()); store.receive(r.filter((x) => !x.ok) as any, 0, old); store.confirm(r.filter((x) => x.ok) as any) }
  }
  return { store, run }
}
type Dev = Awaited<ReturnType<typeof dev>>
const file = (weight = 60, name = 'Bench press', no = '#1') => ({ app: 'dziennik-trenera-import', version: 1, exercises: [{ name, category: 'Hor push', measure: 'reps', weight: 'total' }], clients: [{ name: 'Ola', workouts: [{ name: no, date: '2026-05', exercises: [{ name, sets: [{ amount: 8, weight }] }] }] }] })
function load(s: Store, j: object): Built { const f = readImport(j, NOW).file!, a = analyzeNow(s.data, f), b = build(s.data, a, { answers: {}, people: f.people.map((p) => namesakes(s.data, p)[0]?.id ?? 'new'), twins: false }, NOW); s.saveAll(b.docs); return b }
const undo = (s: Store, b: Built) => s.saveAll(revert(s.data, b.undo, Date.now()).docs)
const setsOf = (s: Session) => s.blocks.flatMap((b) => b.items.flatMap((t) => t.sets.map((x) => `${x.weight}x${x.amount}`))).sort()
const plain = (x: unknown) => JSON.parse(JSON.stringify(x))
/** Wymiana, aż nikt nie ma nic do wysłania. Jeszcze dwie rundy nie mogą niczego zmienić. */
async function settle(srv: Srv, list: Dev[]) { for (let i = 0; i < 4; i++) for (const d of list) await d.run(); const was = srv.pushes; for (let i = 0; i < 2; i++) for (const d of list) await d.run(); expect(srv.pushes).toBe(was); for (const d of list) expect(d.store.pending()).toEqual([]) }

describe.each([['oba nowe', false], ['drugie urządzenie ma 0.17.1', true]])('cofnięcie importu, gdy drugie urządzenie pracowało bez internetu: %s', (_, legacy) => {
  it.each([[true], [false]])('nic, co ktoś dopisał, nie ginie (najpierw wysyła ten, kto cofa: %s)', async (first) => {
    const srv = new Srv(), a = await dev(srv), b = await dev(srv, legacy), im = load(a.store, file()); await a.run(); await b.run()
    const s = alive(b.store.data.sessions)[0]!, cid = s.clientId, t = s.blocks[0]!.items[0]!, exId = t.exId
    b.store.put('sessions', { ...plain(s), id: 'real', approx: undefined, startedAt: NOW, blocks: [{ ...s.blocks[0]!, items: [{ ...t, id: 'ri', sets: [{ id: 'rs', amount: 5, weight: 100, at: 1, by: 'trener' }] }] }] })
    const more = plain(s) as Session; more.blocks[0]!.items[0]!.sets.push({ id: 'extra', amount: 9, weight: 61, at: 2, by: 'trener' }); b.store.put('sessions', more)
    b.store.put('clients', addInjury(b.store.data.clients[cid]!, { id: 'i', text: 'kolano', since: 1, status: 'active', changed: 1, at: 1 })); await wait()
    undo(a.store, im); expect(alive(a.store.data.sessions)).toHaveLength(0)
    await settle(srv, first ? [a, b] : [b, a])
    for (const { store: { data: d } } of [a, b]) {
      expect(d.clients[cid]!.deleted, 'osoba').toBeFalsy(); expect(injuriesOf(d.clients[cid]).map((x) => x.text)).toEqual(['kolano']); expect(d.exercises[exId]!.deleted, 'ćwiczenie').toBeFalsy()
      expect(d.sessions[s.id]!.deleted, 'trening z importu').toBeFalsy(); expect(setsOf(d.sessions[s.id]!)).toEqual(['60x8', '61x9']); expect(setsOf(d.sessions.real!)).toEqual(['100x5'])
    }
    expect(plain(a.store.data)).toEqual(plain(b.store.data))
  })
  it('gdy nikt nic nie zmienił, import znika wszędzie i nie wraca', async () => {
    const srv = new Srv(), a = await dev(srv), b = await dev(srv, legacy), im = load(a.store, file()); await a.run(); await b.run(); undo(a.store, im); await settle(srv, [a, b])
    for (const d of [a, b]) for (const c of ['clients', 'exercises', 'sessions'] as const) expect(alive(d.store.data[c] as Record<string, Doc>), c).toEqual([])
    load(a.store, file()); await settle(srv, [a, b]); for (const d of [a, b]) { expect(alive(d.store.data.clients)).toHaveLength(1); expect(setsOf(alive(d.store.data.sessions)[0]!)).toEqual(['60x8']) }
  })
})
it('sam komentarz albo poprawiona seria na drugim urządzeniu też ratuje trening', async () => {
  for (const change of [(s: Session) => setComment(s, s.blocks[0]!.items[0]!.id, 'technika'), (s: Session) => { const x = plain(s) as Session; x.blocks[0]!.items[0]!.sets[0]!.amount = 7; return x }, (s: Session) => removeSet(s, s.blocks[0]!.items[0]!.id, s.blocks[0]!.items[0]!.sets[0]!.id)]) {
    const srv = new Srv(), a = await dev(srv), b = await dev(srv), im = load(a.store, file()); await a.run(); await b.run(); const s = change(alive(b.store.data.sessions)[0]!), was = plain(s.blocks); b.store.put('sessions', s); await wait(); undo(a.store, im); await settle(srv, [a, b])
    for (const d of [a, b]) { expect(alive(d.store.data.sessions)).toHaveLength(1); expect(plain(d.store.data.sessions[s.id]!.blocks)).toEqual(was); expect(alive(d.store.data.clients)).toHaveLength(1) }
  }
})
it('zwykłe usunięcie treningu działa jak dawniej, także gdy drugie urządzenie dopisało serię albo cofnęło import', async () => {
  for (const [undone, late] of [[false, false], [true, false], [true, true]]) {
    const srv = new Srv(), a = await dev(srv), b = await dev(srv), im = load(a.store, file()); await a.run(); await b.run(); const s = plain(alive(b.store.data.sessions)[0]!) as Session; s.blocks[0]!.items[0]!.sets.push({ id: 'extra', amount: 9, weight: 61, at: 2, by: 'trener' })
    const drop = () => b.store.remove('sessions', s.id)
    if (undone) { b.store.put('sessions', s); await wait(); if (late) { undo(a.store, im); await wait(); drop() } else { drop(); await wait(); undo(a.store, im) } } else { b.store.put('sessions', s); await wait(); a.store.remove('sessions', s.id) }
    await settle(srv, [a, b]); for (const d of [a, b]) expect(d.store.data.sessions[s.id]!.deleted, `${undone} ${late}`).toBe(true)
  }
})
it('cofnięcie w trakcie wysyłania: drugie urządzenie nie wskrzesza osoby, która zaraz straci treningi', async () => {
  const srv = new Srv(), a = await dev(srv), b = await dev(srv), j = file(); j.clients = Array.from({ length: 60 }, (_, i) => ({ ...j.clients[0]!, name: `Osoba ${i}` })); const im = load(a.store, j); await a.run(); await b.run(); undo(a.store, im)
  while (a.store.pending().length) { const r = await srv.push(a.store.pending().slice(0, 50)); a.store.confirm(r.filter((x) => x.ok) as any); await b.run() }
  await settle(srv, [a, b]); for (const d of [a, b]) expect([alive(d.store.data.clients).length, alive(d.store.data.sessions).length, alive(d.store.data.exercises).length]).toEqual([0, 0, 0])
})
it('dwie różne osoby o tym samym imieniu, wczytane bez internetu na dwóch urządzeniach: żadna seria nie ginie', async () => {
  for (const [x, y] of [[file(60), file(20, 'Squat')], [file(60), file(65)]]) {
    const srv = new Srv(), a = await dev(srv), b = await dev(srv); load(a.store, x!); await wait(); load(b.store, y!); await settle(srv, [a, b])
    for (const d of [a, b]) expect(alive(d.store.data.sessions).flatMap(setsOf).sort()).toEqual([...new Set([`60x8`, `${y!.clients[0]!.workouts[0]!.exercises[0]!.sets[0]!.weight}x8`])].sort())
    expect(load(a.store, x!).docs).toEqual([]); expect(load(b.store, y!).docs).toEqual([])
  }
})
it('urządzenie z 0.17.1 zmienia krok połączonego ćwiczenia: połączenie wraca', async () => {
  const srv = new Srv(), a = await dev(srv), c = await dev(srv), b = await dev(srv, true); a.store.put('exercises', ex('x', { name: 'X' })); a.store.put('exercises', ex('t', { name: 'T' })); await a.run(); await b.run(); await c.run()
  a.store.putAll('exercises', join(a.store.data, 'x', 't', Date.now())); await a.run(); await wait(); b.store.put('exercises', { ...b.store.data.exercises.x!, step: 5 }); await settle(srv, [b, a, c])
  for (const d of [a, b, c]) { expect(canon(d.store.data, 'x')).toBe('t'); expect(d.store.data.exercises.x!.step).toBe(5) }
})
it('dokument, którego chmura nie przyjmie, nie blokuje reszty', async () => {
  const srv = new Srv(), a = await dev(srv); a.store.put('clients', { id: 'big', updatedAt: 0, name: 'x', hue: 0, note: 'x'.repeat(1.1e6) }); a.store.put('clients', { id: 'ok', updatedAt: 0, name: 'y', hue: 0, note: '' }); await a.run()
  expect([...srv.m.keys()]).toEqual(['clients/ok']); expect(a.store.pending().map((p) => p.data.id)).toEqual(['big'])
})
