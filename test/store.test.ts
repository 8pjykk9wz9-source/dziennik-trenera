import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { logSet, startSession } from '../src/logic'
import { Store } from '../src/store'
import { data } from './fixtures'

let n = 0
const fresh = () => `test-${++n}`
const saved = (s: Store) => vi.waitFor(() => expect(s.saved).toBe(true), { timeout: 4000 })

it('po zamknięciu w połowie treningu wraca ze wszystkimi seriami, miejscem i przerwą', async () => {
  const name = fresh(), a = await Store.open(name), d = data()
  let s = startSession(d, 'k', d.plans.p!, 0)
  for (const w of [70, 20, 72.5]) { s = logSet(s, s.cur!, { weight: w, amount: 8, secs: 5 }, 1000); a.put('sessions', s) }
  await saved(a); a.close()
  const b = await Store.open(name), back = b.data.sessions[s.id]!
  expect(back.blocks).toEqual(s.blocks); expect(back.cur).toBe(s.cur); expect(back.rest).toEqual({ end: 91000, len: 90 })
})
it('po zerwaniu połączenia z pamięcią ostrzega, a potem sam dopisuje serię', async () => {
  const name = fresh(), a = await Store.open(name)
  a.close()
  a.put('clients', data().clients.k!)
  expect(a.failed).toBe(true); expect(a.saved).toBe(false)
  await saved(a); expect(a.failed).toBe(false); a.close()
  expect((await Store.open(name)).data.clients.k!.name).toBe('Test')
})
it('odtwarza dane z pliku, ale nie nadpisuje nowszych na telefonie', async () => {
  const a = await Store.open(fresh())
  a.put('clients', data().clients.k!); const file = JSON.parse(JSON.stringify(a.backup()))
  a.put('clients', { ...a.data.clients.k!, name: 'Nowsze' })
  expect(a.restore(file)).toBe(0); expect(a.data.clients.k!.name).toBe('Nowsze')
  const b = await Store.open(fresh()); expect(b.restore(file)).toBe(1); expect(b.data.clients.k!.name).toBe('Test')
})
it('odrzuca obcy lub uszkodzony plik bez zmiany danych', async () => {
  const a = await Store.open(fresh())
  expect(() => a.restore({ foo: 1 })).toThrow()
  expect(() => a.restore({ app: 'dziennik-trenera', version: 1, clients: [{ id: 'ok', updatedAt: 1 }, { zle: 1 }] })).toThrow()
  expect(a.data.clients).toEqual({})
})
