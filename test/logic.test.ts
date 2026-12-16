import { describe, expect, it } from 'vitest'
import { addExercise, editSet, finish, findExercises, fmtSets, hasTimer, lastSets, locate, logSet, removeSet, startSession, skipRest, suggest, swapExercise, toggleWatch, watchMs } from '../src/logic'
import type { Session } from '../src/types'
import { data, ex } from './fixtures'

const items = (s: Session) => s.blocks.flatMap((b) => b.items)
const log = (s: Session, id: string, weight: number | null, amount: number, at = 1000) => logSet(s, id, { weight, amount, secs: 5 }, at)

describe('zapis serii', () => {
  it('prowadzi przez superserię, włącza przerwę po rundzie i kończy', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0)
    const [a, b, c] = items(s).map((t) => t.id) as [string, string, string]
    expect(s.cur).toBe(a)
    s = log(s, a, 70, 8); expect(s.cur).toBe(b); expect(s.rest).toBeNull()
    s = log(s, b, 20, 6); expect(s.cur).toBe(a); expect(s.rest).toEqual({ end: 91000, len: 90 })
    s = log(s, a, 70, 8); s = log(s, b, 20, 6); expect(s.cur).toBe(c)
    s = log(s, c, null, 30); expect(s.cur).toBeNull()
    expect(items(s).map((t) => t.sets.length)).toEqual([2, 2, 1])
  })
  it('wraca do pominiętego ćwiczenia i pozwala zrobić serię ponad plan', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0)
    const [a, , c] = items(s).map((t) => t.id) as [string, string, string]
    s = log(s, c, null, 30); expect(s.cur).toBe(a)
    s = log(log(log(s, a, 70, 8), a, 70, 8), a, 70, 8)
    expect(locate(s, a)!.t.sets).toHaveLength(3)
  })
  it('poprawia i usuwa tylko wskazaną serię', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0)
    const a = items(s)[0]!.id
    s = log(log(s, a, 70, 8), a, 72.5, 7)
    const [x, y] = items(s)[0]!.sets
    s = editSet(s, a, x!.id, { weight: 60 })
    expect(items(s)[0]!.sets.map((q) => q.weight)).toEqual([60, 72.5])
    expect(removeSet(s, a, x!.id).blocks[0]!.items[0]!.sets).toEqual([y])
  })
  it('nie zmienia poprzedniej wersji treningu, więc cofnięcie jest pewne', () => {
    const s = startSession(data(), 'k', data().plans.p!, 0), before = structuredClone(s)
    log(s, items(s)[0]!.id, 70, 8)
    expect(s).toEqual(before)
  })
})

describe('podpowiedź', () => {
  const done = (weights: number[], at = 1) => {
    const d = data()
    let s = startSession(d, 'k', d.plans.p!, at)
    const b = items(s)[1]!.id
    weights.forEach((w) => { s = log(s, b, w, 6) })
    return { d, s: finish(s, at + 1) }
  }
  it('bierze dolną wartość celu z planu, a kolejne serie z dzisiejszej', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0)
    expect(suggest(items(s)[0]!, [])).toMatchObject({ weight: 70, amount: 8 })
    s = log(s, items(s)[0]!.id, 75, 5)
    expect(suggest(items(s)[0]!, [])).toMatchObject({ weight: 75, amount: 8 })
  })
  it('bez celu bierze ostatni zakończony trening tego podopiecznego', () => {
    const { d, s: old } = done([20, 22.5], 1), { s: newer } = done([25, 27.5], 100)
    d.sessions = { [old.id]: old, [newer.id]: newer, inny: { ...newer, id: 'inny', clientId: 'x', startedAt: 999 }, trwa: { ...newer, id: 'trwa', endedAt: 0, startedAt: 999 } }
    const last = lastSets(d, 'k', 'b', ex('b'))
    expect(last.map((x) => x.weight)).toEqual([25, 27.5])
    let s = startSession(d, 'k', d.plans.p!, 200)
    expect(suggest(items(s)[1]!, last).weight).toBe(25)
    s = log(s, items(s)[1]!.id, 25, 6)
    expect(suggest(items(s)[1]!, last).weight).toBe(27.5)
    s = { ...s, blocks: s.blocks }; s = editSet(s, items(s)[1]!.id, items(s)[1]!.sets[0]!.id, { weight: 30 })
    expect(suggest(items(s)[1]!, last).weight).toBe(30)
  })
  it('nie miesza kg z lbs i nie zgaduje nieznanego ciężaru', () => {
    const { d, s } = done([20]); d.sessions[s.id] = s
    expect(lastSets(d, 'k', 'b', ex('b', { unit: 'lbs' }))).toEqual([])
    expect(suggest(items(startSession(d, 'k', d.plans.p!, 5))[1]!, []).weight).toBeNull()
  })
})

describe('historia', () => {
  it('nie zmienia się po zmianie nazwy i ustawień ćwiczenia', () => {
    const d = data()
    let s = startSession(d, 'k', d.plans.p!, 0)
    s = finish(log(s, items(s)[0]!.id, 70, 8), 9)
    d.exercises.a = ex('a', { name: 'Nowa nazwa', unit: 'lbs', measure: 'time' })
    const t = items(s)[0]!
    expect(t.ex.name).toBe('a'); expect(fmtSets(t.sets, t.ex)).toBe('70 kg × 8 pow.')
  })
  it('zawiera tylko ćwiczenia z zapisaną serią', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0)
    s = finish(log(s, items(s)[0]!.id, 70, 8), 9)
    expect(items(s)).toHaveLength(1)
  })
})

describe('opis i wyszukiwanie', () => {
  it('opisuje różne sposoby zapisu', () => {
    const S = (weight: number | null, amount: number, secs?: number) => ({ id: '', at: 0, by: '', weight, amount, secs })
    expect(fmtSets([S(13.5, 12), S(13.5, 10), S(15, 8)], ex('x', { weight: 'perHand' }))).toBe('13,5 kg na rękę × 12, 10 pow. · 15 kg na rękę × 8 pow.')
    expect(fmtSets([S(6, 30)], ex('x', { weight: 'added', measure: 'time' }))).toBe('+6 kg × 30 s')
    expect(fmtSets([S(null, 4, 3)], ex('x', { weight: 'none', measure: 'repsTime' }))).toBe('4 × 3 s')
  })
  it('znajduje ćwiczenie po innej nazwie i bez polskich znaków', () => {
    const d = data(); d.exercises.z = ex('z', { name: 'SL chair iso', aliases: ['Single leg chair iso hold', 'Krzesełko łydka'] })
    expect(findExercises(d, 'single chair').map((e) => e.id)).toEqual(['z'])
    expect(findExercises(d, 'lydka').map((e) => e.id)).toEqual(['z'])
  })
  it('dodaje ćwiczenie w trakcie, osobno lub do superserii', () => {
    const s = startSession(data(), 'k', data().plans.p!, 0)
    expect(addExercise(s, ex('n'), true).blocks[0]!.items).toHaveLength(3)
    const own = addExercise(s, ex('n'), false)
    expect(own.blocks).toHaveLength(3); expect(locate(own, own.cur)!.t.exId).toBe('n')
  })
})
it('stoper: pauza nie liczy się do czasu, a ustawienie ćwiczenia go wyłącza', () => {
  let w = toggleWatch({ item: 'x', at: 1000 }, 11000)
  expect(watchMs(w, 99000)).toBe(10000)
  w = toggleWatch(w, 99000); expect(watchMs(w, 104000)).toBe(15000)
  expect([hasTimer(ex('a', { measure: 'time' })), hasTimer(ex('a', { measure: 'time', timer: false })), hasTimer(ex('a'))]).toEqual([true, false, false])
})
it('pomija resztę serii i przechodzi dalej, a zapisane zostają', () => {
  let s = startSession(data(), 'k', data().plans.p!, 0); const [a, b] = items(s).map((t) => t.id) as [string, string]
  s = skipRest(log(s, a, 70, 8), a); expect(s.cur).toBe(b); expect(items(s)[0]!.sets.length).toBe(1)
  s = log(s, b, 20, 6); expect(s.rest).not.toBeNull(); expect(s.cur).toBe(b)
  expect(items(finish(skipRest(startSession(data(), 'k', data().plans.p!, 0), a), 5))).toEqual([])
})
it('zamienia ćwiczenie: przed pierwszą serią w miejscu, potem zostawia zrobione serie', () => {
  const s = startSession(data(), 'k', data().plans.p!, 0), a = items(s)[0]!.id, e = ex('nowe')
  const clean = swapExercise(s, a, e); expect(items(clean).map((t) => t.exId)).toEqual(['nowe', 'b', 'c']); expect(items(clean)[0]!.load).toBeNull(); expect(items(clean)[0]!.amount).toEqual({ min: 8, max: 12 })
  const half = swapExercise(log(s, a, 70, 8), a, e); expect(items(half).map((t) => [t.exId, t.sets.length, t.goal])).toEqual([['a', 1, 1], ['nowe', 0, 1], ['b', 0, undefined], ['c', 0, undefined]])
  expect(half.cur).toBe(items(half)[1]!.id)
})
