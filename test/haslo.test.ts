import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'
import { Cloud, passwordProblem } from '../src/cloud'
import { Store } from '../src/store'
import { Sync } from '../src/sync'
import { PASS, cloud } from './chmura.mjs'
import { ex } from './fixtures'

const NEW = 'zielony rower 58'
let c: any, n = 0, mail = ''
beforeAll(async () => { c = await cloud() }, 60000)
afterAll(() => c.close())
beforeEach(async () => { mail = `h${++n}@example.test`; c.users[mail] = crypto.randomUUID(); c.state.traps = []; await c.db.query('insert into auth.users values ($1,$2)', [c.users[mail], mail]) })
const phone = async (pass = PASS) => {
  const m = new Map<string, string>(), kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
  const api = new Cloud(c.url, 'klucz', kv), s = await api.signIn(mail, pass); api.accept(s)
  const store = await Store.open(`haslo-${n}-${Math.random()}`); store.setOwner(s.user)
  return { api, store, sync: new Sync(store, api), kv: m }
}
const quiet = () => new Promise((r) => setTimeout(r, 60)) // stara sesja kończy się w tle

it('odrzuca słabe hasła i przyjmuje dobre', () => {
  const bad = (p: string) => passwordProblem(p, PASS, 'jan.nowak@example.test')
  for (const p of ['krotkie12', 'aaaaaaaaaaaa', '1234567890', '0987654321', '12345678901234', 'qwertyuiop', 'QwertyUiop', 'qwerty12345', 'abcdefghijkl', '1qaz2wsx3edc', PASS, 'jan.nowak@example.test', 'jan.nowak1', 'Jan.Nowak2026', ' zielony rower', 'ż'.repeat(20) + 'ółw'.repeat(10)]) expect(bad(p), p).toBeTruthy()
  for (const p of [NEW, 'Kx7#pLq92vTz', 'stoper halowy', 'żółwie lubią deszcz', '19840312775', 'nowakowie jada nad morze']) expect(bad(p), p).toBeNull()
})
it('zmienia hasło: stare nie działa, nowe działa, inne urządzenie traci sesję, ale nie dane', async () => {
  const a = await phone(), b = await phone(); await b.sync.run(); b.store.put('exercises', ex('niewyslane'))
  expect(await a.api.changePassword(PASS, NEW)).toBe(true); await quiet()
  expect(c.sessions(mail)).toBe(1)
  await expect(a.api.signIn(mail, PASS)).rejects.toThrow('Błędny adres lub hasło.')
  c.expire(); await a.sync.run(); expect(a.sync.status).toBe('ok')
  await b.sync.run(); expect(b.sync.status).toBe('login'); expect(b.store.pending()).toHaveLength(1)
  b.api.accept(await b.api.signIn(mail, NEW)); await b.sync.run(); expect(b.sync.status).toBe('ok'); expect(b.store.pending()).toHaveLength(0)
  expect([...a.kv.values()].join()).not.toContain(NEW)
})
it('złe obecne hasło niczego nie zmienia i nie rusza sesji', async () => {
  const a = await phone(), was = a.api.session
  await expect(a.api.changePassword('nie to haslo', NEW)).rejects.toMatchObject({ code: 'current_password_invalid' })
  expect(a.api.session).toEqual(was); expect(c.passwords[mail]).toBeUndefined(); expect(c.sessions(mail)).toBe(1)
})
it('odmowy serwera: jasny komunikat, urządzenie dalej zalogowane, bez zbędnych sesji', async () => {
  const a = await phone()
  for (const [code, error_code, text] of [[422, 'weak_password', /za słabe/], [422, 'same_password', /inne niż obecne/], [400, 'reauthentication_needed', /dodatkowego potwierdzenia/], [429, 'over_request_rate_limit', /Za dużo prób.*nie zmieniło/], [403, 'session_not_found', /nie zmieniło/]] as const) {
    c.state.traps = [['/auth/v1/user', [code, { code, error_code, msg: 'x' }]]]
    await expect(a.api.changePassword(PASS, NEW)).rejects.toThrow(text); await quiet()
    expect(c.sessions(mail)).toBe(1); await a.sync.run(); expect(a.sync.status).toBe('ok')
  }
  c.state.traps = [['grant_type=password', [429, { code: 429, error_code: 'over_request_rate_limit' }]]]
  await expect(a.api.changePassword(PASS, NEW)).rejects.toThrow(/Za dużo prób/)
  expect(c.passwords[mail]).toBeUndefined()
})
it('bez internetu przed zmianą: hasło na pewno stare', async () => {
  const a = await phone(), was = a.api.session
  c.state.traps = [['grant_type=password', 'cut']]
  await expect(a.api.changePassword(PASS, NEW)).rejects.toThrow(/Hasło się nie zmieniło/)
  expect(a.api.session).toEqual(was)
})
it.each(['lose', 'cut'])('urwane połączenie przy samej zmianie (%s): nie wiadomo, a urządzenie zostaje zalogowane', async (how) => {
  const a = await phone(); a.store.put('exercises', ex('niewyslane'))
  c.state.traps = [['/auth/v1/user', how]]
  await expect(a.api.changePassword(PASS, NEW)).rejects.toMatchObject({ code: 'unknown', message: expect.stringMatching(/nie wiadomo.*nowego hasła/) }); await quiet()
  expect(c.passwords[mail]).toBe(how === 'lose' ? NEW : undefined)
  c.expire(); await a.sync.run(); expect(a.sync.status).toBe('ok'); expect(a.store.pending()).toHaveLength(0)
})
it('nieudane wylogowanie innych nie udaje błędu zmiany hasła', async () => {
  const a = await phone(); c.state.traps = [['scope=others', 'cut']]
  expect(await a.api.changePassword(PASS, NEW)).toBe(false); expect(c.passwords[mail]).toBe(NEW)
})
it('działa z wygasłym kluczem, w trakcie synchronizacji i gdy serwer wymaga obecnego hasła', async () => {
  const a = await phone(), s = a.api.session!; a.api.accept({ ...s, exp: 0 }); c.state.needCurrent = true
  for (let i = 0; i < 300; i++) a.store.put('exercises', ex(`x${i}`))
  try { const [ok] = await Promise.all([a.api.changePassword(PASS, NEW), a.sync.run()]); expect(ok).toBe(true) } finally { c.state.needCurrent = false }
  await quiet(); expect(a.sync.status).toBe('ok'); expect(a.store.pending()).toHaveLength(0); expect(c.sessions(mail)).toBe(1)
})
it('wylogowanie w innym oknie w trakcie: sesja ze sprawdzenia nie wraca na urządzenie', async () => {
  const a = await phone(), p = a.api.changePassword(PASS, NEW); a.kv.delete('konto')
  await expect(p).rejects.toMatchObject({ kind: 'login' }); expect(a.api.session).toBeNull()
  // to samo, ale już po wysłaniu zapytania ze sprawdzeniem
  const b = await phone()
  const slow = new Cloud(c.url, 'klucz', { getItem: (k) => b.kv.get(k) ?? null, setItem: (k, v) => void b.kv.set(k, v), removeItem: (k) => void b.kv.delete(k) }, async (...x) => { const r = await fetch(...x); if (String(x[0]).endsWith('=password')) b.kv.delete('konto'); return r })
  const q = slow.changePassword(PASS, NEW).catch((e) => e)
  expect(await q).toMatchObject({ kind: 'login' }); expect(b.api.session).toBeNull(); expect(c.passwords[mail]).toBeUndefined()
  expect(c.sessions(mail)).toBe(2) // tylko dwie sesje z logowań, żadnej ze sprawdzenia
})
