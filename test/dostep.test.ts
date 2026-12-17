import { afterAll, beforeAll, expect, it } from 'vitest'
import { cloud } from './chmura.mjs'

let c: any
beforeAll(async () => { c = await cloud() }, 60000)
afterAll(() => c.close())
const T = 'trener@example.test', I = 'inny@example.test'
const sha = async (k: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const q = (who: string | null, sql: string, args: unknown[] = []) => c.as(who && c.users[who], (tx: any) => tx.query(sql, args))
const put = (who: string, col: string, data: object) => q(who, 'select public.push($1) r', [JSON.stringify([{ col, base: 0, data }])])
const see = async (k: string) => (await q(null, 'select public.podopieczny($1) r', [k])).rows[0].r
const give = async (who: string, client: string, k: string) => q(who, 'select public.dostep_daj($1, $2)', [client, await sha(k)])

const item = (exId: string) => ({ exId, amount: { min: 8, max: 10 }, load: { min: 40, max: 40 }, note: 'powoli' })
beforeAll(async () => {
  await put(T, 'clients', { id: 'ania', updatedAt: 1, name: 'Ania Nowak', hue: 0, note: 'kolano boli', phone: '600', injuries: [{ id: 'i', text: 'Kolano' }] })
  await put(T, 'clients', { id: 'bob', updatedAt: 1, name: 'Bob', hue: 0, note: '' })
  await put(T, 'exercises', { id: 'e1', updatedAt: 1, name: 'Seated DB press', shown: 'Wyciskanie hantli siedząc', how: 'Plecy oparte', aliases: [], cat: 'x', measure: 'reps', weight: 'perHand', unit: 'kg', step: 1, perSide: false, rir: false })
  await put(T, 'exercises', { id: 'e2', updatedAt: 1, name: 'Trap bar', aliases: [], cat: 'x', measure: 'reps', weight: 'total', unit: 'kg', step: 5, perSide: false, rir: false })
  await put(T, 'exercises', { id: 'e3', updatedAt: 1, name: 'Nieużywane', aliases: [], cat: 'x', measure: 'reps', weight: 'total', unit: 'kg', step: 5, perSide: false, rir: false })
  const plan = (id: string, clientId: string, extra = {}) => ({ id, updatedAt: 1, clientId, name: 'T1', title: 'Góra', order: 0, blocks: [{ section: 'main', sets: { min: 3, max: 3 }, rest: 90, items: [item('e1'), item('e2')] }], ...extra })
  await put(T, 'plans', plan('wyslany', 'ania', { sentAt: 100 }))
  await put(T, 'plans', plan('szkic', 'ania'))
  await put(T, 'plans', plan('bobowy', 'bob', { sentAt: 50 }))
  await put(T, 'sessions', { id: 's1', updatedAt: 1, clientId: 'ania', planId: 'wyslany', startedAt: 777, endedAt: 900, blocks: [] })
})

it('podopieczny widzi tylko wysłane mu treningi i nazwy dla siebie, bez danych prywatnych', async () => {
  await give(T, 'ania', 'klucz-ani-1')
  const r = await see('klucz-ani-1')
  expect(r.name).toBe('Ania')
  expect(r.plans.map((p: any) => p.id)).toEqual(['wyslany'])
  expect(r.plans[0].doneAt).toBe(777)
  expect(r.plans[0].blocks[0].items[0]).toMatchObject({ exId: 'e1', amount: { min: 8, max: 10 }, note: 'powoli' })
  expect(r.ex.e1).toMatchObject({ name: 'Wyciskanie hantli siedząc', how: 'Plecy oparte', weight: 'perHand' })
  expect(r.ex.e2.name).toBe('Trap bar')
  expect(Object.keys(r.ex).sort()).toEqual(['e1', 'e2'])
  const text = JSON.stringify(r)
  for (const secret of ['Nowak', 'kolano', 'Kolano', '600', 'Bob', 'Seated']) expect(text).not.toContain(secret)
})
it('zły, odebrany albo stary link nie działa', async () => {
  await expect(see('zgadywany')).rejects.toThrow(/link nie działa/)
  await give(T, 'ania', 'klucz-ani-2')
  await expect(see('klucz-ani-1')).rejects.toThrow(/link nie działa/)
  expect((await see('klucz-ani-2')).name).toBe('Ania')
  await q(T, 'select public.dostep_odbierz($1)', ['ania'])
  await expect(see('klucz-ani-2')).rejects.toThrow(/link nie działa/)
})
it('inny trener nie da dostępu do cudzego podopiecznego, a gość nie da dostępu wcale', async () => {
  await expect(give(I, 'ania', 'k3')).rejects.toThrow(/nie ma takiego/)
  await expect(q(null, 'select public.dostep_daj($1, $2)', ['ania', await sha('k4')])).rejects.toThrow()
  await expect(q(null, 'select * from public.dostepy')).rejects.toThrow()
  await expect(q(T, 'select * from public.dostepy')).rejects.toThrow()
})
it('usunięty podopieczny traci dostęp', async () => {
  await give(T, 'bob', 'klucz-boba')
  expect((await see('klucz-boba')).plans).toHaveLength(1)
  await q(T, `update public.docs set data = data || '{"deleted":true}' where col = 'clients' and id = 'bob'`)
  await expect(see('klucz-boba')).rejects.toThrow(/link nie działa/)
})

it('zepsuty dokument nie psuje widoku, a gość nie odbierze dostępu', async () => {
  await put(T, 'plans', { id: 'zly', updatedAt: 1, clientId: 'ania', name: 'X', title: '', order: 0, blocks: [], sentAt: 'wczoraj' })
  await give(T, 'ania', 'klucz-ani-5')
  expect((await see('klucz-ani-5')).plans.map((p: any) => p.id)).toEqual(['wyslany'])
  await expect(q(null, 'select public.dostep_odbierz($1)', ['ania'])).rejects.toThrow()
  expect((await see('klucz-ani-5')).name).toBe('Ania')
})

const save = async (k: string, w: object) => (await q(null, 'select public.podopieczny_zapisz($1, $2) r', [k, JSON.stringify(w)])).rows[0].r
const results = async (who: string, after = 0) => (await q(who, 'select public.wyniki_pobierz($1, 100) r', [after])).rows[0].r
it('podopieczny zapisuje wyniki wysłanego treningu, a trener je pobiera', async () => {
  await put(T, 'plans', { id: 'nowy', updatedAt: 1, clientId: 'ania', name: 'T2', title: 'Dół', order: 0, sentAt: 200, blocks: [{ section: 'main', sets: { min: 2, max: 2 }, rest: 60, items: [item('e2')] }] })
  await give(T, 'ania', 'klucz-ani-6')
  const w = { id: 'wynik-0001', planId: 'nowy', startedAt: 1000, endedAt: 0, blocks: [], sets: { '0.0': [{ amount: 8, weight: 40, at: 1100 }] } }
  const n1 = await save('klucz-ani-6', w)
  const n2 = await save('klucz-ani-6', { ...w, endedAt: 2000, clientId: 'bob' })
  expect(n2).toBeGreaterThan(n1)
  const got = await results(T)
  expect(got.map((r: any) => r.data.id)).toEqual(['wynik-0001'])
  expect(got[0].data).toMatchObject({ clientId: 'ania', endedAt: 2000 })
  expect(await results(T, n2)).toEqual([])
  expect(await results(I)).toEqual([])
  expect((await see('klucz-ani-6')).mine.map((m: any) => m.id)).toEqual(['wynik-0001'])
})
it('podopieczny nie zapisze do niewysłanego ani cudzego treningu, ani po usunięciu przez trenera', async () => {
  await give(T, 'bob', 'klucz-boba-2').catch(() => {}) // Bob jest usunięty: dostępu nie ma
  await expect(save('klucz-ani-6', { id: 'wynik-0002', planId: 'szkic', startedAt: 1, endedAt: 0, blocks: [], sets: {} })).rejects.toThrow(/cofnął/)
  await expect(save('klucz-ani-6', { id: 'wynik-0003', planId: 'bobowy', startedAt: 1, endedAt: 0, blocks: [], sets: {} })).rejects.toThrow(/cofnął/)
  await expect(save('klucz-ani-6', { id: 'zły id!', planId: 'nowy' })).rejects.toThrow(/zły zapis/)
  await expect(save('zgadywany', { id: 'wynik-0004', planId: 'nowy' })).rejects.toThrow(/link nie działa/)
  await put(T, 'sessions', { id: 'wynik-0005', updatedAt: 1, clientId: 'ania', planId: 'nowy', startedAt: 1, endedAt: 2, blocks: [], deleted: true })
  await expect(save('klucz-ani-6', { id: 'wynik-0005', planId: 'nowy', startedAt: 1, endedAt: 0, blocks: [], sets: {} })).rejects.toThrow(/usunął/)
  // zaczęty trening da się dokończyć po cofnięciu wysłania
  await put(T, 'plans', { id: 'nowy', updatedAt: 2, clientId: 'ania', name: 'T2', title: 'Dół', order: 0, blocks: [] })
  await expect(save('klucz-ani-6', { id: 'wynik-0001', planId: 'nowy', startedAt: 1000, endedAt: 3000, blocks: [], sets: {} })).resolves.toBeTruthy()
  await expect(q(null, 'select public.wyniki_pobierz(0, 10)')).rejects.toThrow()
  await expect(q(T, 'select * from public.wyniki')).rejects.toThrow()
})
it('zły kształt wyników i numer treningu trenera są odrzucane', async () => {
  await put(T, 'plans', { id: 'nowy', updatedAt: 3, clientId: 'ania', name: 'T2', title: 'Dół', order: 0, sentAt: 300, blocks: [] })
  const ok = { id: 'wynik-0010', planId: 'nowy', startedAt: 1, endedAt: 0, blocks: [], sets: {} }
  for (const bad of [{ ...ok, blocks: 'x' }, { ...ok, sets: [] }, { ...ok, startedAt: 'x' }, { ...ok, blocks: [{ items: 'x' }] }, { ...ok, blocks: [{ items: [{ exId: 5 }] }] }, { ...ok, pad: 'x'.repeat(60000) }])
    await expect(save('klucz-ani-6', bad)).rejects.toThrow(/zły zapis|check/)
  await put(T, 'sessions', { id: 'trenera-001', updatedAt: 1, clientId: 'ania', planId: 'nowy', startedAt: 1, endedAt: 2, blocks: [] })
  await expect(save('klucz-ani-6', { ...ok, id: 'trenera-001' })).rejects.toThrow(/zły zapis/)
  await expect(save('klucz-ani-6', ok)).resolves.toBeTruthy()
})
