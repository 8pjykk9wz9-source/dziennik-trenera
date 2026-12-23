import { afterAll, beforeAll, expect, it } from 'vitest'
import { cloud } from './chmura.mjs'

let c: any
beforeAll(async () => { c = await cloud() }, 60000)
afterAll(() => c.close())
const T = 'trener@example.test', I = 'inny@example.test'
const sha = async (k: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))].map((b) => b.toString(16).padStart(2, '0')).join('')
const q = (who: string | null, sql: string, args: unknown[] = []) => c.as(who && c.users[who], (tx: any) => tx.query(sql, args))
const put = (who: string, col: string, data: object) => q(who, 'select public.push($1) r', [JSON.stringify([{ col, base: 0, data }])])
const dev: Record<string, string> = {}
const raw = async (k: string, d: string | null = null) => (await q(null, 'select public.podopieczny($1, $2) r', [k, d])).rows[0].r
const start = async (k: string, pin = '1234', zgoda = 'v1') => (await q(null, 'select public.podopieczny_start($1, $2, $3) r', [k, pin, zgoda])).rows[0].r
const pin = async (k: string, p: string) => (await q(null, 'select public.podopieczny_pin($1, $2) r', [k, p])).rows[0].r
/** Podopieczny otwiera link na swoim telefonie: za pierwszym razem zgoda i PIN. */
const see = async (k: string) => {
  let r = await raw(k, dev[k] ?? null)
  if (r.stan === 'nowy') { dev[k] = await start(k); r = await raw(k, dev[k]) }
  return r
}
const give = async (who: string, client: string, k: string) => q(who, 'select public.dostep_daj($1, $2)', [client, await sha(k)])

const item = (exId: string) => ({ exId, amount: { min: 8, max: 10 }, load: { min: 40, max: 40 }, note: 'powoli' })
beforeAll(async () => {
  await put(T, 'clients', { id: 'ania', updatedAt: 1, name: 'Ania Nowak', hue: 0, note: 'kolano boli', phone: '600', injuries: [{ id: 'i', text: 'Bark', status: 'done' }, { id: 'r1', text: 'Lewe kolano', status: 'active', since: 5 }, { id: 'r2', text: 'ACL', status: 'active', gone: true }] })
  await put(T, 'clients', { id: 'bob', updatedAt: 1, name: 'Bob', hue: 0, note: '' })
  await put(T, 'exercises', { id: 'e1', updatedAt: 1, name: 'Seated DB press', shown: 'Wyciskanie hantli siedząc', how: 'Plecy oparte', video: 'https://youtu.be/abc', aliases: [], cat: 'x', measure: 'reps', weight: 'perHand', unit: 'kg', step: 1, perSide: false, rir: false })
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
  expect(r.ex.e1).toMatchObject({ name: 'Wyciskanie hantli siedząc', how: 'Plecy oparte', video: 'https://youtu.be/abc', weight: 'perHand' })
  expect(r.ex.e2.video).toBeNull()
  expect(r.ex.e2.name).toBe('Trap bar')
  expect(Object.keys(r.ex).sort()).toEqual(['e1', 'e2'])
  const text = JSON.stringify(r)
  for (const secret of ['Nowak', 'kolano boli', 'Bark', 'ACL', '600', 'Bob', 'Seated']) expect(text).not.toContain(secret)
})
it('migracja z filmem zostawia funkcji podopieczny te same zabezpieczenia', async () => {
  const f = (await c.db.query(`select p.prosecdef, p.provolatile::text v, p.proconfig, pg_get_function_arguments(p.oid) args,
    has_function_privilege('anon', p.oid, 'execute') anon, has_function_privilege('authenticated', p.oid, 'execute') auth, coalesce(p.proacl::text, '{=X/}') acl
    from pg_proc p where p.proname = 'podopieczny'`)).rows
  expect(f).toHaveLength(1)
  expect(f[0]).toMatchObject({ prosecdef: true, v: 's', proconfig: ['search_path=""'], args: 'k text, d text DEFAULT NULL::text', anon: true, auth: true })
  expect(f[0].acl).not.toMatch(/[{,]=X/) // nie dla wszystkich ról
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

const save = async (k: string, w: object) => { if (!dev[k]) await see(k).catch(() => {}); return (await q(null, 'select public.podopieczny_zapisz($1, $2, $3) r', [k, JSON.stringify(w), dev[k] ?? null])).rows[0].r }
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

it('pierwsze otwarcie: zgoda i PIN; nowy telefon: PIN; 5 błędów blokuje link', async () => {
  await give(T, 'ania', 'klucz-pin-1')
  expect(await raw('klucz-pin-1')).toEqual({ stan: 'nowy', name: 'Ania' })
  await expect(start('klucz-pin-1', '12', 'v1')).rejects.toThrow(/PIN/)
  await expect(start('klucz-pin-1', '1234', '')).rejects.toThrow(/zgody/)
  const d1 = await start('klucz-pin-1', '4321')
  await expect(start('klucz-pin-1', '0000')).rejects.toThrow(/już ustawiony/)
  const ok = await raw('klucz-pin-1', d1)
  expect(ok.stan).toBe('ok'); expect(ok.zgoda).toBeGreaterThan(0)
  expect(ok.rany).toEqual([{ id: 'r1', text: 'Lewe kolano' }])
  expect(JSON.stringify(ok)).not.toMatch(/Bark|ACL|kolano boli/)
  // inny telefon: bez PIN-u nic poza imieniem
  expect(await raw('klucz-pin-1', 'zgadywany')).toEqual({ stan: 'pin', name: 'Ania' })
  await expect(q(null, 'select public.podopieczny_zapisz($1, $2, $3)', ['klucz-pin-1', JSON.stringify({ id: 'wynik-pin-1', planId: 'nowy', startedAt: 1, endedAt: 0, blocks: [], sets: {} }), 'zgadywany'])).rejects.toThrow(/PIN/)
  expect(await pin('klucz-pin-1', '0000')).toEqual({ zostalo: 4 })
  const d2 = (await pin('klucz-pin-1', '4321')).d
  expect((await raw('klucz-pin-1', d2)).stan).toBe('ok')
  // licznik nie zeruje się po dobrym PIN-ie: razem 5 błędów
  for (let i = 3; i >= 0; i--) expect(await pin('klucz-pin-1', '9999')).toEqual({ zostalo: i })
  await expect(pin('klucz-pin-1', '4321')).rejects.toThrow(/link nie działa/)
  await expect(raw('klucz-pin-1', d1)).rejects.toThrow(/link nie działa/)
  const st = (await q(T, 'select public.dostep_stan($1) r', ['ania'])).rows[0].r
  expect(st).toMatchObject({ pin: true, zablokowany: true }); expect(st.odebrany).toBeGreaterThan(0)
  expect((await q(I, 'select public.dostep_stan($1) r', ['ania'])).rows[0].r).toBeNull()
})
it('wycofanie zgody wyłącza link', async () => {
  await give(T, 'ania', 'klucz-wyc-1')
  const d = await start('klucz-wyc-1')
  await expect(q(null, 'select public.podopieczny_wycofaj($1, $2)', ['klucz-wyc-1', 'obcy'])).rejects.toThrow(/PIN/)
  await q(null, 'select public.podopieczny_wycofaj($1, $2)', ['klucz-wyc-1', d])
  await expect(raw('klucz-wyc-1', d)).rejects.toThrow(/link nie działa/)
  expect((await q(T, 'select public.dostep_stan($1) r', ['ania'])).rows[0].r.wycofana).toBeGreaterThan(0)
})

it('wewnętrzne funkcje są niedostępne dla gościa', async () => {
  for (const fn of ['skrot(text)', 'losowy()', 'nowe_urzadzenie(text)', 'dostep_urzadzenie(text, text)', 'dostep_z_klucza(text)', 'dostep_stan(text)', 'wyniki_pobierz(bigint, integer)']) {
    expect((await q(null, `select has_function_privilege('anon', 'public.${fn}', 'execute') r`)).rows[0].r, fn).toBe(false)
  }
  for (const fn of ['podopieczny(text, text)', 'podopieczny_start(text, text, text)', 'podopieczny_pin(text, text)', 'podopieczny_wycofaj(text, text)', 'podopieczny_zapisz(text, jsonb, text)'])
    expect((await q(null, `select has_function_privilege('anon', 'public.${fn}', 'execute') r`)).rows[0].r, fn).toBe(true)
})
