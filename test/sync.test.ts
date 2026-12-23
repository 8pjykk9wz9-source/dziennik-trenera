import 'fake-indexeddb/auto'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { join, separate, visible } from '../src/baza'
import { Cloud } from '../src/cloud'
import { addInjury, closeCheck, injuriesOf, setPain, addExercise, finish, logSet, removeSet, startSession } from '../src/logic'
import { Store } from '../src/store'
import { mergeClients, mergeSessions, Sync } from '../src/sync'
import type { Client, Session } from '../src/types'
import { PASS, cloud } from './chmura.mjs'
import { data, ex } from './fixtures'

let c: any, n = 0
beforeAll(async () => { c = await cloud() }, 60000)
afterAll(() => c.close())
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } }
async function phone(email: string, name = `tel-${++n}`) {
  const store = await Store.open(name), api = new Cloud(c.url, 'klucz', memory()), sync = new Sync(store, api)
  const s = await api.signIn(email, PASS); api.accept(s); if (!store.owner) store.setOwner(s.user)
  return { store, api, sync, name }
}
const fresh = async () => { const email = `t${++n}@example.test`; c.users[email] = crypto.randomUUID(); await c.db.query('insert into auth.users values ($1,$2)', [c.users[email], email]); return email }
const fill = (s: Store) => { const d = data(); for (const k of ['clients', 'exercises', 'plans'] as const) for (const x of Object.values(d[k])) s.put(k, x as never); const t = startSession(d, 'k', d.plans.p!, 0); s.put('sessions', t); return t.id }
const add = (s: Store, id: string, weight: number, at = Date.now(), k = 0) => { const x = s.data.sessions[id]!; s.put('sessions', logSet(x, x.blocks[0]!.items[k]!.id, { weight, amount: 8, secs: 5 }, at)) }
const weights = (s?: Session) => s!.blocks.flatMap((b) => b.items.flatMap((t) => t.sets.map((q) => q.weight))).sort()

it('wysyła wszystko, a nowy telefon pobiera to samo', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); add(a.store, id, 70)
  for (let i = 0; i < 430; i++) a.store.put('exercises', ex(`x${i}`))
  await a.sync.run(); expect(a.sync.status).toBe('ok'); expect(a.store.pending()).toEqual([])
  const b = await phone(e); await b.sync.run()
  expect(b.store.data).toEqual(JSON.parse(JSON.stringify(a.store.data))); expect(b.store.pending()).toEqual([])
})
it('profil: dopiski z dwóch urządzeń zostają, a celowo wyczyszczone pole nie wraca', async () => {
  const e = await fresh(), a = await phone(e); fill(a.store); await a.sync.run(); const b = await phone(e); await b.sync.run()
  const edit = (s: Store, f: 'note' | 'phone', v: string, at: number) => { const x = s.data.clients.k!; s.put('clients', { ...x, [f]: v, edited: { ...x.edited, [f]: at } }) }
  edit(a.store, 'note', 'uraz kolana', 10); edit(b.store, 'phone', '600', 20); await b.sync.run(); await a.sync.run(); await b.sync.run()
  for (const s of [a.store, b.store]) { expect(s.data.clients.k!.note).toBe('uraz kolana'); expect(s.data.clients.k!.phone).toBe('600'); expect(s.pending()).toEqual([]) }
  edit(a.store, 'note', '', 30); edit(b.store, 'phone', '700', 40); await b.sync.run(); await a.sync.run(); await b.sync.run()
  for (const s of [a.store, b.store]) { expect(s.data.clients.k!.note).toBe(''); expect(s.data.clients.k!.phone).toBe('700') }
  const x = a.store.data.clients.k!; expect(mergeClients({ ...x, updatedAt: 5 }, { ...x, updatedAt: 9, deleted: true }).deleted).toBe(true)
})
it('kontuzje i odpowiedzi z dwóch urządzeń się nie kasują', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); await a.sync.run(); const b = await phone(e); await b.sync.run()
  const inj = (s: Store, x: string, at: number, gone?: boolean) => s.put('clients', addInjury(s.data.clients.k!, { id: x, text: x, since: 0, status: 'active', changed: 0, at, ...(gone && { gone }) }))
  inj(a.store, 'kolano', 1); inj(b.store, 'bark', 2); await b.sync.run(); await a.sync.run(); await b.sync.run()
  for (const s of [a.store, b.store]) expect(injuriesOf(s.data.clients.k).map((x) => x.id).sort()).toEqual(['bark', 'kolano'])
  inj(a.store, 'kolano', 9, true); inj(b.store, 'bark', 8); await b.sync.run(); await a.sync.run(); await b.sync.run()
  for (const s of [a.store, b.store]) expect(injuriesOf(s.data.clients.k).map((x) => x.id)).toEqual(['bark'])
  // prawdziwa odpowiedź wygrywa z późniejszym „brak odpowiedzi”
  a.store.put('sessions', setPain(a.store.data.sessions[id]!, { injury: 'bark', text: 'bark', pain: true, level: 3 }, 50)); await new Promise((r) => setTimeout(r, 5))
  b.store.put('sessions', finish(closeCheck(b.store.data, b.store.data.sessions[id]!), Date.now())); await a.sync.run(); await b.sync.run(); await a.sync.run()
  for (const s of [a.store, b.store]) expect(s.data.sessions[id]!.check!.pains[0]!.level).toBe(3)
})
it('ankieta wypełniona po trochu na dwóch urządzeniach łączy się po odpowiedzi', () => {
  const base = { id: 's', updatedAt: 1, clientId: 'k', blocks: [], startedAt: 1, endedAt: 0 } as unknown as Session
  const a = { ...setPain(base, { injury: 'kolano', text: 'kolano', pain: true, level: 7 }, 10), updatedAt: 10 }
  const b0 = setPain(base, { injury: 'bark', text: 'bark', pain: false }, 20), b = { ...b0, updatedAt: 30, endedAt: 30, check: { ...b0.check!, at: 25, ok: true, pains: [...b0.check!.pains, { injury: 'kolano', text: 'kolano' }] } }
  for (const m of [mergeSessions(a, b), mergeSessions(b, a)]) { expect(m.check!.ok).toBe(true); expect(Object.fromEntries(m.check!.pains.map((p) => [p.injury, p.pain]))).toEqual({ bark: false, kolano: true }) }
  // odznaczenie omyłki jest późniejsze, więc wygrywa
  expect(mergeSessions({ ...setPain(a, { injury: 'kolano', text: 'kolano' }, 40), updatedAt: 40 }, b).check!.pains.find((p) => p.injury === 'kolano')!.pain).toBe(undefined)
  const inj = { id: 'x', text: 'bark', since: 0, status: 'active' as const, changed: 0, at: 0 }, c = (x: object, updatedAt: number) => ({ id: 'k', updatedAt, name: 'X', hue: 1, note: '', injuries: [{ ...inj, ...x }] }) as Client
  const done = c({ status: 'done', changed: 5, at: 5 }, 5), named = c({ text: 'lewy bark', named: 9, at: 9 }, 9)
  for (const m of [mergeClients(done, named), mergeClients(named, done)]) expect(m.injuries![0]).toMatchObject({ status: 'done', text: 'lewy bark' })
})
it('bez internetu zapisuje dalej, a po powrocie dosyła, także po zamknięciu aplikacji', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); await a.sync.run()
  c.state.down = true; add(a.store, id, 70); add(a.store, id, 20, Date.now(), 1)
  await a.sync.run(); expect(a.sync.status).toBe('offline'); expect(a.store.pending().length).toBe(1)
  await vi.waitFor(() => expect(a.store.saved).toBe(true)); a.store.close(); c.state.down = false
  const b = await Store.open(a.name), s = new Sync(b, a.api); expect(b.pending().length).toBe(1)
  await s.run(); expect(s.status).toBe('ok'); expect(b.pending()).toEqual([])
  expect(weights((await c.docs(e)).find((d: any) => d.col === 'sessions').data)).toEqual([20, 70])
})
it('dwa urządzenia zapisują ten sam trening: żadna seria nie ginie, a usunięta nie wraca', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); add(a.store, id, 70); await a.sync.run()
  const b = await phone(e); await b.sync.run()
  add(a.store, id, 71); add(b.store, id, 20, Date.now(), 1)
  const x = b.store.data.sessions[id]!, t = x.blocks[0]!.items[0]!; b.store.put('sessions', removeSet(x, t.id, t.sets[0]!.id))
  for (const p of [a, b, a, b]) await p.sync.run()
  expect(weights(a.store.data.sessions[id])).toEqual([20, 71]); expect(b.store.data.sessions[id]).toEqual(a.store.data.sessions[id])
  expect([a.store.pending(), b.store.pending()]).toEqual([[], []])
})
it('zgubiona odpowiedź serwera nie dubluje i nie gubi serii', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); await a.sync.run()
  add(a.store, id, 70); c.state.loseReply = 1; await a.sync.run(); expect(a.sync.status).toBe('offline')
  add(a.store, id, 71); await a.sync.run()
  expect(weights(a.store.data.sessions[id])).toEqual([70, 71]); expect(a.store.pending()).toEqual([])
  expect(weights((await c.docs(e)).find((d: any) => d.col === 'sessions').data)).toEqual([70, 71])
})
it('seria zapisana w trakcie wysyłania też trafia do chmury', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store), run = a.sync.run()
  add(a.store, id, 70); void a.sync.run(); await run; expect(a.store.pending()).toEqual([])
  expect(weights((await c.docs(e)).find((d: any) => d.col === 'sessions').data)).toEqual([70])
})
it('wygasła sesja odnawia się sama, a unieważniona prosi o logowanie i nie kasuje danych', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); await a.sync.run()
  c.expire(); add(a.store, id, 70); await a.sync.run(); expect(a.sync.status).toBe('ok')
  c.revoke(); add(a.store, id, 71); await a.sync.run(); expect(a.sync.status).toBe('login')
  expect(weights(a.store.data.sessions[id])).toEqual([70, 71]); expect(a.store.pending().length).toBe(1)
  a.api.accept(await a.api.signIn(e, PASS)); await a.sync.run(); expect(a.store.pending()).toEqual([])
})
it('nie miesza danych dwóch kont i czyści telefon dopiero po wylogowaniu', async () => {
  const a = await phone(await fresh()), other = await fresh(); fill(a.store); await a.sync.run()
  a.api.accept(await a.api.signIn(other, PASS)); a.store.put('clients', { id: 'q', updatedAt: 0, name: 'Q', hue: 0, note: '' })
  await a.sync.run(); expect(a.sync.status).toBe('login'); expect(await c.docs(other)).toEqual([])
  await a.store.wipe(); a.store.close(); const b = await Store.open(a.name)
  expect(b.data).toEqual({ clients: {}, exercises: {}, plans: {}, sessions: {} }); expect([b.owner, b.cursor]).toEqual([null, 0])
})
it('baza nie pokazuje cudzych danych ani niezalogowanym', async () => {
  const mine = await fresh(), alien = await fresh(), a = await phone(mine); fill(a.store); await a.sync.run()
  const sub = c.users[alien], q = (s: string | null, sql: string, args: unknown[] = []) => c.as(s, (tx: any) => tx.query(sql, args))
  expect((await q(sub, 'select * from public.docs')).rows).toEqual([]); expect((await q(sub, 'select public.pull(0, 500) r')).rows[0].r).toEqual([])
  expect((await q(sub, `update public.docs set data = '{}'`)).affectedRows).toBe(0)
  await expect(q(sub, `insert into public.docs (user_id, col, id, data, seq) values ($1, 'clients', 'z', '{}', 1)`, [c.users[mine]])).rejects.toThrow(/row-level security/)
  await expect(q(sub, 'delete from public.docs')).rejects.toThrow(/permission denied/)
  for (const s of ['select * from public.docs', 'select public.pull(0, 1)', `select public.push('[]')`]) await expect(q(null, s)).rejects.toThrow(/permission denied/)
})
it('łączy treningi: cofnięte usunięcie zostaje, ćwiczenie z drugiego urządzenia dochodzi, zakończenie się utrzymuje', () => {
  const d = data(), s = { ...startSession(d, 'k', d.plans.p!, 0), updatedAt: 1 }, t = s.blocks[0]!.items[0]!.id
  const one = { ...logSet(s, t, { weight: 70, amount: 8, secs: 5 }, 1), updatedAt: 2 }, set = one.blocks[0]!.items[0]!.sets[0]!.id
  const undone = { ...removeSet(one, t, set), blocks: one.blocks, updatedAt: 4 }
  expect(weights(mergeSessions(undone, one))).toEqual([70])
  const more = addExercise(one, ex('nowe'), false), item = more.blocks.at(-1)!.items[0]!.id
  const late = { ...logSet(more, item, { weight: 5, amount: 3, secs: 5 }, 2), updatedAt: 3 }
  for (const m of [mergeSessions({ ...finish(one, 99), updatedAt: 9 }, late), mergeSessions({ ...finish(one, 99), updatedAt: 2 }, late)]) {
    expect(weights(m)).toEqual([5, 70]); expect([m.endedAt, m.cur]).toEqual([99, null])
  }
})
it('połączenie ćwiczeń w przeciwne strony na dwóch telefonach: jedno zostaje, wyniki nietknięte, a cofnięcie dociera wszędzie', async () => {
  const e = await fresh(), a = await phone(e), id = fill(a.store); add(a.store, id, 70); await a.sync.run(); const b = await phone(e); await b.sync.run()
  // Baza układa klucze po swojemu, więc porównujemy treść, a nie napis: każde pole i każda seria muszą być identyczne.
  const plain = (s: Store) => JSON.parse(JSON.stringify(s.data.sessions[id]!.blocks)), was = plain(a.store), trade = async () => { for (const p of [b, a, b, a]) await p.sync.run() }
  a.store.putAll('exercises', join(a.store.data, 'a', 'b', Date.now())); await new Promise((r) => setTimeout(r, 5)); b.store.putAll('exercises', join(b.store.data, 'b', 'a', Date.now())); await trade()
  for (const s of [a.store, b.store]) { expect(visible(s.data).map((x) => x.id).filter((x) => x !== 'c')).toEqual(['a']); expect(plain(s)).toStrictEqual(was); expect(s.pending()).toEqual([]) }
  expect(a.store.data.exercises).toEqual(b.store.data.exercises)
  a.store.putAll('exercises', separate(a.store.data, 'b', Date.now())); await trade()
  for (const s of [a.store, b.store]) { expect(visible(s.data)).toHaveLength(3); expect(plain(s)).toStrictEqual(was) }
})
it('znak zerowy, ucięta emotka i bardzo duży dokument nie zatrzymują wysyłania reszty', async () => {
  const e = await fresh(), a = await phone(e), c1 = (id: string, note: string) => a.store.put('clients', { id, updatedAt: 0, name: id, hue: 0, note })
  c1('zero', 'ból\u0000 kolana'); c1('emotka', '💪'.slice(0, 1) + 'ok 💪'); c1('pelny', 'a,"'.repeat(240000)); c1('za-duzy', 'x'.repeat(1e6)); c1('zwykly', 'ok')
  await a.sync.run(); const docs = Object.fromEntries((await c.docs(e)).map((d: any) => [d.data.id, d.data.note])); expect(docs).toMatchObject({ zero: 'ból kolana', emotka: 'ok 💪', zwykly: 'ok' }); expect(docs['za-duzy']).toBe(undefined)
  expect(a.store.pending().map((p) => p.data.id).filter((x) => x !== 'pelny')).toEqual(['za-duzy']); expect(a.sync.status).toBe('error'); a.store.put('clients', { id: 'za-duzy', updatedAt: 0, name: 'x', hue: 0, note: 'krócej' }); a.store.put('clients', { id: 'pelny', updatedAt: 0, name: 'x', hue: 0, note: 'a'.repeat(980000) }); await a.sync.run(); expect(a.sync.status).toBe('ok'); expect(a.store.pending()).toEqual([])
})
