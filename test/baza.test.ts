import { describe, expect, it } from 'vitest'
import { differ, family, findExercises, isDiffer, join, joined, lastByExercise, library, nearby, pairKey, separate, setBase, tidy, usage, useOf, visible } from '../src/baza'
import { canon, configOf, exOf, fromClient, lastSets, mainOf, nextLoad, painAt, progress, stale, startSession, summaryText } from '../src/logic'
import { mergeExercises } from '../src/sync'
import type { Data, Exercise, Session, SessionItem } from '../src/types'
import { data, ex } from './fixtures'

const DAY = 86400000
const base = (...list: Exercise[]): Data => ({ clients: { k: { id: 'k', updatedAt: 1, name: 'Test', hue: 0, note: '' } }, exercises: Object.fromEntries(list.map((e) => [e.id, e])), plans: {}, sessions: {} })
const put = (d: Data, docs: Exercise[], at = 5) => { for (const e of docs) d.exercises[e.id] = { ...e, updatedAt: at }; return docs }
const did = (d: Data, sid: string, at: number, exId: string, weight: number | null, amount: number, more: Partial<Session> = {}, client = 'k') => {
  const e = d.exercises[exId]!, t: SessionItem = { exId, id: `${sid}t`, amount: { min: amount, max: amount }, load: null, note: '', ex: configOf(e), sets: [{ id: `${sid}s`, amount, weight, at, by: 'x' }] }
  return d.sessions[sid] = { id: sid, updatedAt: 1, clientId: client, planId: null, name: 'T', title: '', startedAt: at, endedAt: at + 1, blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 60, items: [t] }], cur: null, rest: null, watch: null, ...more } as unknown as Session
}

describe('canon i mainOf', () => {
  it('idzie przez łańcuch, a brak, usunięcie i pętla nie chowają ćwiczenia', () => {
    const d = base(ex('a', { into: 'b' }), ex('b', { into: 'c' }), ex('c'), ex('x', { into: 'nie-ma' }), ex('u', { into: 'v' }), ex('v', { deleted: true }), ex('s', { into: 's' }))
    expect(['a', 'b', 'c', 'x', 'u', 's', 'obce'].map((i) => canon(d, i))).toEqual(['c', 'c', 'c', 'x', 'u', 's', 'obce'])
    expect(visible(d).map((e) => e.id).sort()).toEqual(['c', 's', 'u', 'x']); expect(joined(d, 'c').map((e) => e.id).sort()).toEqual(['a', 'b'])
  })
  it('pętla: zostaje dokładnie jedno i to samo z każdej strony', () => {
    for (const [p, q, r, want] of [[1, 2, 3, 'a'], [3, 1, 2, 'b'], [5, 5, 5, 'a']] as const) {
      const d = base(ex('a', { into: 'b', linkAt: p }), ex('b', { into: 'c', linkAt: q }), ex('c', { into: 'a', linkAt: r }), ex('z', { into: 'b', linkAt: 0 }))
      expect(['a', 'b', 'c', 'z'].map((i) => canon(d, i))).toEqual([want, want, want, want]); expect(visible(d).map((e) => e.id)).toEqual([want])
    }
  })
  it('wariant wariantu i wariant połączonego stoją pod właściwym głównym', () => {
    const d = base(ex('a'), ex('b', { base: 'a' }), ex('c', { base: 'b' }), ex('d', { base: 'e' }), ex('e', { into: 'a' }), ex('f', { base: 'g', linkAt: 1 }), ex('g', { base: 'f', linkAt: 2 }), ex('h', { base: 'brak' }))
    expect(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((i) => mainOf(d, i))).toEqual(['a', 'a', 'a', 'a', 'a', 'f', 'f', 'h'])
    expect(family(d, 'b').map((e) => e.id).sort()).toEqual(['a', 'c', 'd'])
  })
})

describe('łączenie i cofanie', () => {
  const two = () => base(ex('a', { name: 'Single leg RDL', aliases: ['Martwy na jednej'], how: 'Plecy proste', video: 'https://x.test/f', shown: 'Martwy ciąg' }), ex('b', { name: 'SL RDL', how: 'Własny opis' }))
  it('nazwa i pola przechodzą, ale nie nadpisują własnych, a cofnięcie oddaje stan sprzed', () => {
    const d = two(), was = structuredClone(d); put(d, join(d, 'a', 'b', 10))
    expect(d.exercises.b).toMatchObject({ name: 'SL RDL', how: 'Własny opis', shown: 'Martwy ciąg', video: 'https://x.test/f', aliases: ['Single leg RDL', 'Martwy na jednej'] }); expect(canon(d, 'a')).toBe('b')
    expect(findExercises(d, 'martwy na').map((e) => e.id)).toEqual(['b'])
    put(d, separate(d, 'a', 20)); for (const id of ['a', 'b']) { const { linkAt: _, ...e } = JSON.parse(JSON.stringify(d.exercises[id])); expect(e).toEqual({ ...was.exercises[id], updatedAt: 5 }) }
  })
  it('cofnięcie zostawia to, co trener potem zmienił sam', () => {
    const d = two(); put(d, join(d, 'a', 'b', 10)); d.exercises.b = { ...d.exercises.b!, shown: 'Moja nazwa' }; put(d, separate(d, 'a', 20))
    expect(d.exercises.b!.shown).toBe('Moja nazwa'); expect(d.exercises.b!.video).toBe(undefined)
  })
  it('łańcuch: rozdzielenie środka i końca niczego nie gubi', () => {
    const d = base(ex('a', { video: 'v' }), ex('b'), ex('c')); put(d, join(d, 'a', 'b', 1)); put(d, join(d, 'b', 'c', 2))
    expect(d.exercises.c).toMatchObject({ aliases: ['b', 'a'], video: 'v' })
    put(d, separate(d, 'a', 3)); expect(d.exercises.c).toMatchObject({ aliases: ['b'], video: undefined }); expect(['a', 'b'].map((i) => canon(d, i))).toEqual(['a', 'c'])
    put(d, separate(d, 'b', 4)); expect(visible(d)).toHaveLength(3); expect(d.exercises.c!.aliases).toEqual([]); expect(d.exercises.b!.aliases).toEqual([])
  })
  it('łączy to, co widać: samo ze sobą i brakujące nie robi nic', () => { const d = two(); put(d, join(d, 'a', 'b', 1)); for (const [x, y] of [['a', 'b'], ['b', 'a'], ['b', 'b'], ['a', 'brak'], ['brak', 'a']] as const) expect(join(d, x, y, 2)).toEqual([]); expect(separate(d, 'b', 2)).toEqual([]) })
  it('wariant: przypięcie, zamiana ról i odłączenie', () => {
    const d = base(ex('a'), ex('b'), ex('c')); put(d, setBase(d, 'b', 'a', 1)); put(d, setBase(d, 'c', 'b', 2)); expect(d.exercises.c!.base).toBe('a')
    put(d, setBase(d, 'a', 'b', 3)); expect(['a', 'b', 'c'].map((i) => mainOf(d, i))).toEqual(['b', 'b', 'b'])
    put(d, setBase(d, 'a', null, 4)); expect(mainOf(d, 'a')).toBe('a'); expect(setBase(d, 'a', 'a', 5)).toEqual([])
  })
  it('połączenie głównego z jego wariantem w obie strony nikogo nie chowa', () => { for (const [x, y] of [['a', 'b'], ['b', 'a']] as const) { const d = base(ex('a'), ex('b', { base: 'a' }), ex('c', { base: 'a' })); put(d, join(d, x, y, 1)); expect(visible(d).map((e) => e.id).sort()).toEqual([y, 'c']); expect(mainOf(d, 'c')).toBe(y); expect(mainOf(d, y)).toBe(y) } })
})

describe('dwa urządzenia', () => {
  const sync = (x: Data, y: Data) => { for (const id of Object.keys(x.exercises)) { const m = mergeExercises(x.exercises[id]!, y.exercises[id]!); expect(mergeExercises(y.exercises[id]!, x.exercises[id]!)).toEqual(m); x.exercises[id] = m; y.exercises[id] = m } }
  it('połączenie w przeciwne strony: jedno zostaje, wygrywa późniejsza decyzja, a cofnięcie działa', () => {
    const x = base(ex('a'), ex('b')), y = structuredClone(x); put(x, join(x, 'a', 'b', 10), 10); put(y, join(y, 'b', 'a', 20), 20); sync(x, y)
    expect(visible(x).map((e) => e.id)).toEqual(['a']); expect(canon(x, 'b')).toBe('a')
    put(x, separate(x, 'b', 30), 30); expect(visible(x).map((e) => e.id).sort()).toEqual(['a', 'b'])
  })
  it('zmiana kroku na drugim urządzeniu nie cofa połączenia', () => { const x = base(ex('a'), ex('b')), y = structuredClone(x); put(x, join(x, 'a', 'b', 10), 10); put(y, [{ ...y.exercises.a!, step: 5 }], 99); sync(x, y); expect(x.exercises.a).toMatchObject({ into: 'b', step: 5 }) })
  it('trzy połączenia w kółko z trzech urządzeń nie znikają', () => { const x = base(ex('a'), ex('b'), ex('c')), y = structuredClone(x), z = structuredClone(x); put(x, join(x, 'a', 'b', 1), 1); put(y, join(y, 'b', 'c', 2), 2); put(z, join(z, 'c', 'a', 3), 3); sync(x, y); sync(y, z); expect(visible(y)).toHaveLength(1) })
  it('odpowiedzi „Różne” z obu urządzeń się sumują, a cofnięta nie wraca', () => {
    const x = base(ex('a'), ex('b'), ex('c')), y = structuredClone(x); put(x, differ(x, 'b', 'a', 10), 10); put(y, differ(y, 'a', 'c', 11), 11); sync(x, y); expect([isDiffer(x, 'a', 'b'), isDiffer(x, 'c', 'a'), isDiffer(x, 'b', 'c')]).toEqual([true, true, false])
    const old = structuredClone(x); put(x, differ(x, 'a', 'b', 20, true), 20); sync(x, old); expect(isDiffer(old, 'a', 'b')).toBe(false)
  })
  it('aplikacja 0.17.1 zna tylko cały dokument: najgorzej ginie połączenie, nigdy wynik', () => {
    const d = base(ex('a'), ex('b')); did(d, 's1', 1, 'a', 50, 8); did(d, 's2', 2, 'b', 60, 8); const was = JSON.stringify(d.sessions), stare = structuredClone(d); put(d, join(d, 'a', 'b', 10), 10)
    // Stara wersja zmienia ćwiczenie pobrane po połączeniu: nieznane pola przechodzą dalej.
    expect(mergeExercises(d.exercises.a!, { ...d.exercises.a!, step: 1, updatedAt: 50 })).toMatchObject({ into: 'b', step: 1 })
    // Stara wersja zmienia ćwiczenie sprzed połączenia i wygrywa całym dokumentem.
    d.exercises.a = { ...stare.exercises.a!, step: 1, updatedAt: 50 }
    expect(JSON.stringify(d.sessions)).toBe(was); expect(visible(d)).toHaveLength(2); expect(progress(Object.values(d.sessions), 0, d).map((p) => p.last.best.weight).sort()).toEqual([50, 60])
  })
})

describe('wyniki po połączeniu', () => {
  const hist = () => { const d = base(ex('a', { name: 'Single leg RDL' }), ex('b', { name: 'SL RDL' })); did(d, 's1', 1 * DAY, 'a', 50, 8); did(d, 's2', 2 * DAY, 'b', 60, 8); return d }
  const next = (d: Data, e: string) => nextLoad(d, 'k', { exId: e, amount: { min: 6, max: 8 }, load: { min: 0, max: 0 }, note: '' }, d.exercises[e]!)
  it('historia i plany zostają co do bajtu, a szereg jest jeden', () => {
    const d = hist(); d.plans.p = { ...data().plans.p!, blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 0, items: [{ exId: 'a', amount: null, load: null, note: '' }] }] }
    const was = JSON.stringify([d.sessions, d.plans]); expect(progress(Object.values(d.sessions), 0, d)).toHaveLength(2); put(d, join(d, 'a', 'b', 10)); expect(JSON.stringify([d.sessions, d.plans])).toBe(was)
    const p = progress(Object.values(d.sessions), 0, d); expect(p).toHaveLength(1); expect(p[0]).toMatchObject({ exId: 'b', trend: 'up', first: { best: { weight: 50 } }, last: { best: { weight: 60 } } })
    expect(startSession(d, 'k', d.plans.p!, 9 * DAY).blocks[0]!.items[0]).toMatchObject({ exId: 'b', ex: { name: 'SL RDL' } })
    put(d, separate(d, 'a', 11)); expect(progress(Object.values(d.sessions), 0, d)).toHaveLength(2)
  })
  it('ostatni wynik, podpowiedź i ból idą za połączeniem', () => {
    const d = hist(); delete d.sessions.s2; expect(lastSets(d, 'k', 'b', d.exercises.b!)).toEqual([]); const own = next(d, 'a')
    d.sessions.s1!.check = { at: 1, pains: [{ injury: 'i', text: 'kolano', pain: true, level: 6, exId: 'a', at: 1 }] }; d.clients.k!.injuries = [{ id: 'i', text: 'kolano', since: 0, status: 'active', changed: 0, at: 0 }]
    put(d, join(d, 'a', 'b', 10)); expect(lastSets(d, 'k', 'b', d.exercises.b!)[0]!.weight).toBe(50); expect(lastByExercise(d, 'k')(d.exercises.b!)[0]!.weight).toBe(50); expect(next(d, 'b')).toEqual(own)
    expect(painAt(d, 'k', 'b', d.exercises.b!)).toMatchObject({ level: 6 })
  })
  it('inny zapis wyniku nigdy nie wchodzi do wspólnego szeregu, ale nie znika', () => {
    for (const p of [{ measure: 'time' }, { weight: 'perHand' }, { unit: 'lb' }, { perSide: true }] as Partial<Exercise>[]) {
      const d = base(ex('a', p), ex('b')); did(d, 's1', DAY, 'a', 50, 8); did(d, 's2', 2 * DAY, 'b', 60, 8); put(d, join(d, 'a', 'b', 10))
      const out = progress(Object.values(d.sessions), 0, d); expect(out.map((x) => [x.exId, x.results.length, !!x.apart])).toEqual([['b', 1, false], ['a', 1, true]])
      expect(lastSets(d, 'k', 'b', d.exercises.b!)[0]!.weight).toBe(60); delete d.sessions.s2; expect(lastSets(d, 'k', 'b', d.exercises.b!)).toEqual([]); expect(lastByExercise(d, 'k')(d.exercises.b!)).toEqual([]); expect(next(d, 'b')).toBe(null); expect(exOf(d, 'a')!.id).toBe('a')
    }
  })
  it('„dawno nierobione” liczy połączone jako jedno', () => { const d = hist(); d.sessions.s2!.startedAt = 95 * DAY; put(d, join(d, 'a', 'b', 10)); expect(stale(d, 'k', 100 * DAY, [])).toEqual([]); expect(stale(d, 'k', 200 * DAY, []).map((x) => x.e.id)).toEqual(['b']); expect(stale(d, 'k', 200 * DAY, ['a'])).toEqual([]) })
  it('podsumowanie podaje obie nazwy', () => { const d = hist(); put(d, join(d, 'a', 'b', 10)); const t = summaryText(d, 'k', 0, 9 * DAY); expect(t).toContain('SL RDL'); expect(t).toContain('Single leg RDL') })
  it('wynik podopiecznego wysłany na stare ćwiczenie trafia do połączonego', () => {
    const d = hist(); put(d, join(d, 'a', 'b', 10)); const w = { id: 'w', clientId: 'k', planId: 'p', name: 'T', title: '', startedAt: 5 * DAY, endedAt: 5 * DAY + 9, blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 0, items: [{ exId: 'a', amount: null, load: null, note: '' }] }], sets: { '0.0': [{ amount: 8, weight: 65, at: 5 * DAY }] } }
    const s = fromClient(d, w as never, 6 * DAY)!; expect(s.blocks[0]!.items[0]).toMatchObject({ exId: 'b', sets: [{ weight: 65, amount: 8 }] })
  })
})

describe('lista, zamiana i porządek', () => {
  const now = 1000 * DAY
  const big = () => { const d = base(...Array.from({ length: 8 }, (_, i) => ex(`c${i}`)), ...Array.from({ length: 6 }, (_, i) => ex(`r${i}`)), ex('nowe', { touched: now - DAY }), ex('wplanie'), ex('w', { base: 'c0' })); for (let i = 0; i < 8; i++) for (let j = 0; j <= i + 1; j++) did(d, `s${i}-${j}`, now - (j + 1) * DAY, `c${i}`, 10, 5); did(d, 'dawno', now - 400 * DAY, 'r0', 1, 1)
    d.plans.p = { ...data().plans.p!, blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 0, items: [{ exId: 'wplanie', amount: null, load: null, note: '' }] }] }; return d }
  it('częste na górze, warianty pod głównym, rzadkie osobno, a nowe i zaplanowane nie znikają', () => {
    const d = big(), l = library(d, usage(d), '', now); expect(l.main[0]!.e.id).toBe('c7'); expect(l.main.find((g) => g.e.id === 'c0')!.variants.map((e) => e.id)).toEqual(['w'])
    expect(l.rare.map((g) => g.e.id).sort()).toEqual(['r0', 'r1', 'r2', 'r3', 'r4', 'r5']); expect(l.main.map((g) => g.e.id)).toEqual(expect.arrayContaining(['nowe', 'wplanie']))
    expect(findExercises(d, 'r3').map((e) => e.id)).toEqual(['r3'])
  })
  it('najpierw ćwiczenia tej osoby', () => { const d = big(); did(d, 'x', now, 'c1', 1, 1, {}, 'inna'); expect(library(d, usage(d, 'inna'), '', now).main[0]!.e.id).toBe('c1') })
  it('mała lub nieużywana baza nic nie chowa', () => { const d = base(ex('a'), ex('b'), ...Array.from({ length: 9 }, (_, i) => ex(`r${i}`))); expect(library(d, usage(d), '', now)).toMatchObject({ rare: [] }); expect(library(d, usage(d), '', now).main).toHaveLength(11) })
  it('wyszukuje po skrócie, rozwinięciu i po polsku', () => { const d = base(ex('1', { name: 'SL DB RDL' }), ex('2', { name: 'BB RDL' })); for (const q of ['single leg', 'SL', 'dumbbell', 'hantle', 'single leg rdl']) expect(findExercises(d, q).map((e) => e.id), q).toEqual(['1']) })
  it('zamiana: rodzina, potem ta sama partia w użyciu', () => { const d = big(), n = nearby(d, usage(d), 'c0'); expect(n.kin.map((e) => e.id)).toEqual(['w']); expect(n.cat[0]!.id).toBe('c7'); expect(n.cat.map((e) => e.id)).not.toContain('c0') })
  it('porządek: najpierw to samo i częste, bez powtórek i bez rozstrzygniętych', () => {
    const d = base(ex('1', { name: 'SL RDL' }), ex('2', { name: 'Single leg RDL' }), ex('3', { name: 'DB bench press' }), ex('4', { name: 'BB bench press' }), ex('5', { name: 'Plank' })); did(d, 's', 1, '2', 10, 5)
    const t = tidy(d, usage(d)); expect(t.pairs.map((p) => [p.keep.id, p.other.id, p.match.verdict])).toEqual([['2', '1', 'same'], ['3', '4', 'variant']]); expect(tidy(d, usage(d), 5, new Set(t.pairs.map(pairKey))).total).toBe(0)
    put(d, differ(d, '1', '2', 1)); put(d, setBase(d, '3', '4', 1)); expect(tidy(d, usage(d))).toEqual({ pairs: [], total: 0 })
  })
  it('„Różne” wobec jednego wariantu wystarcza dla całej rodziny i przetrwa późniejsze połączenie', () => {
    const d = base(ex('1', { name: 'DB bench press' }), ex('2', { name: 'BB bench press' }), ex('3', { name: 'Incline DB bench press' })); put(d, setBase(d, '2', '1', 1)); put(d, differ(d, '3', '1', 1)); expect(tidy(d, usage(d)).total).toBe(0)
    put(d, setBase(d, '2', null, 2)); put(d, join(d, '1', '2', 3)); expect(tidy(d, usage(d)).total).toBe(0)
  })
  it('użycie połączonych się sumuje, a jeden trening to jeden trening', () => { const d = base(ex('a'), ex('b')); did(d, '1', 1, 'a', 1, 1); did(d, '2', 2, 'b', 1, 1); put(d, join(d, 'a', 'b', 1)); expect(useOf(usage(d, 'k'), 'b')).toMatchObject({ n: 2, mine: 2, last: 2 }); expect(useOf(usage(d), 'a').n).toBe(0) })
})
