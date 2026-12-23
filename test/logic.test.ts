import { describe, expect, it } from 'vitest'
import { findExercises } from '../src/baza'
import { addInjury, askPains, closeCheck, painsOf, painText, setPain, addExercises, summaryText, setComment, segment, segments, usedWeights, addToPlan, dropItem, editItem, newTemplate, removeItem, strayPlan, joinPrev, moveItem, newPlan, setSection, stale, whyText, sessionText, addExercise, editSet, finish, fmtSets, hasTimer, lastSets, locate, logSet, progress, removeSet, startSession, skipRest, suggest, swapExercise, toggleWatch, trendOf, watchMs } from '../src/logic'
import type { Client, Session } from '../src/types'
import { catList, catName, hue, moveCat, toCat } from '../src/cats'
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
    const many = addExercises(s, [ex('n'), ex('m')], false); expect(many.blocks).toHaveLength(s.blocks.length + 2); expect(locate(many, many.cur)!.t.exId).toBe('n')
    const inSup = addExercises(s, [ex('n'), ex('m')], true); expect(inSup.blocks[0]!.items).toHaveLength(4); expect(inSup.cur).toBe(s.cur)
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
describe('partie', () => {
  it('przyjmuje własną nazwę, a istniejącej nie dubluje', () => {
    const all = [ex('a'), ex('b', { cat: 'Przedramiona' })]
    expect(toCat(all, '  przedramiona ')).toBe('Przedramiona'); expect(toCat(all, 'BICEPS')).toBe('bi')
    const hip = toCat(all, 'hip'); expect(catName(hip)).toBe('Hip'); expect(hue(hip)).toBeGreaterThanOrEqual(0)
    expect(catList(all)).toContain('Przedramiona'); expect(catList(all)).toContain('calf')
  })
  it('zmienia nazwę i łączy partie', () => {
    const moved = moveCat([ex('a'), ex('b', { cat: 'bi' })], 'hpush', 'Klatka')
    expect(moved.map((e) => [e.id, e.cat])).toEqual([['a', 'Klatka']])
    const all = [...moved, ex('b', { cat: 'bi' })]; expect(catList(all)).toContain('Klatka'); expect(catList(all)).not.toContain('hpush')
    expect(catList(moveCat(all, 'Klatka', 'hpush'))).toContain('hpush')
  })
})
describe('progres', () => {
  const set = (weight: number | null, amount: number) => ({ id: 'x', at: 0, by: 't', weight, amount })
  it('ocenia zmianę i nie zgaduje, gdy ciężar i powtórzenia idą w przeciwne strony', () => {
    expect([[70, 8, 75, 8], [70, 8, 70, 9], [70, 8, 70, 8], [70, 8, 65, 8], [70, 8, 80, 5], [70, 8, 60, 12]].map(([a, b, c, d]) => trendOf(set(a!, b!), set(c!, d!)))).toEqual(['up', 'up', 'same', 'down', 'mixed', 'mixed'])
    expect(trendOf(set(null, 30), set(null, 40))).toBe('up'); expect(trendOf(set(null, 8), set(60, 8))).toBe('mixed')
  })
  it('porównuje pierwszy i ostatni trening w okresie, a inne jednostki pomija', () => {
    const at = (t: number, w: number, unit: 'kg' | 'lbs' = 'kg') => {
      const d = data(); d.exercises.a = ex('a', { unit }); let s = startSession(d, 'k', d.plans.p!, t); const id = items(s)[0]!.id
      s = log(log(s, id, w, 8), id, w - 10, 12); return finish(s, t + 5)
    }
    const list = [at(300, 75), at(100, 90), at(200, 70)]
    const p = progress(list, 150); expect(p.length).toBe(1); expect([p[0]!.first.best.weight, p[0]!.last.best.weight, p[0]!.trend]).toEqual([70, 75, 'up'])
    expect(progress(list, 0)[0]!.trend).toBe('down'); expect(progress([at(1, 100, 'lbs'), at(2, 50)], 0)[0]!.trend).toBe('new'); expect(progress(list, 999)).toEqual([])
  })
})

describe('seria na 0', () => {
  it('nie psuje podpowiedzi ani progresu, a powód trafia do tekstu', () => {
    let s = startSession(data(), 'k', data().plans.p!, 0); const id = items(s)[0]!.id
    s = log(log(s, id, 70, 8), id, 80, 0); s = editSet(s, id, items(s)[0]!.sets[1]!.id, { why: 'Ból lub kontuzja' })
    expect(whyText(items(s)[0]!)).toBe('Ból lub kontuzja'); expect(suggest({ ...items(s)[0]!, amount: null }, []).amount).toBe(8)
    const end = finish(s, 5); expect(items(end)[0]!.sets.length).toBe(2); expect(sessionText(end)).toContain('0 pow.: Ból lub kontuzja')
    expect(progress([end], 0)[0]!.last.best.weight).toBe(70)
    expect(progress([finish(log(startSession(data(), 'k', data().plans.p!, 0), 'brak', 1, 0), 5)], 0)).toEqual([])
  })
})
describe('układanie treningu', () => {
  const ids = (p: { blocks: { section: string; items: { exId: string }[] }[] }) => p.blocks.map((b) => `${b.section}:${b.items.map((t) => t.exId).join('+')}`)
  const past = (t: number) => { const d = data(); let s = startSession(d, 'k', d.plans.p!, t); const [a, b] = items(s).map((x) => x.id) as [string, string]; s = log(log(log(s, a, 70, 8), a, 72.5, 7), b, 20, 6); return { d, s: { ...finish(s, t + 5), name: '#7' } } }
  it('bierze ćwiczenia z ostatniego treningu, a nie rusza jego wyników', () => {
    const { d, s } = past(0); d.sessions[s.id] = s; const copy = JSON.stringify(s), p = newPlan(d, 'k', s)
    expect(p.name).toBe('#8'); expect(p.clientId).toBe('k'); expect(ids(p)).toEqual(['main:a+b']); expect(p.blocks[0]!.items[0]).toEqual({ exId: 'a', amount: { min: 8, max: 12 }, load: { min: 72.5, max: 72.5 }, note: '' })
    expect(items(startSession(d, 'k', p, 9)).every((t) => !t.sets.length)).toBe(true); expect(JSON.stringify(s)).toBe(copy)
    expect(newPlan(d, 'k', null).blocks).toEqual([])
  })
  it('zmienia kolejność, superserie i części, nie gubiąc ćwiczeń', () => {
    let p = addToPlan(data().plans.p!, ex('d')); expect(ids(p)).toEqual(['main:a+b', 'main:c', 'main:d'])
    expect(ids(moveItem(p, 0, 0, 1))).toEqual(['main:b+a', 'main:c', 'main:d']); expect(ids(moveItem(p, 0, 1, 1))).toEqual(['main:a', 'main:b', 'main:c', 'main:d'])
    expect(ids(moveItem(p, 2, 0, -1))).toEqual(['main:a+b', 'main:d', 'main:c']); expect(ids(joinPrev(p, 2))).toEqual(['main:a+b', 'main:c+d'])
    p = setSection(p, 1, 'pre'); expect(ids(p)).toEqual(['pre:c', 'main:a+b', 'main:d']); expect(ids(moveItem(p, 0, 0, 1))).toEqual(['main:c', 'main:a+b', 'main:d']); expect(moveItem(p, 0, 0, -1)).toEqual(p)
  })
  it('nie podpowiada ćwiczenia robionego niedawno bez zanotowanego wyniku', () => {
    const { d, s } = past(0), day = 86400000; d.sessions[s.id] = s
    const note: Session = { ...s, id: 'n', startedAt: 25 * day, endedAt: 25 * day + 1, approx: true, blocks: s.blocks.map((b) => ({ ...b, items: b.items.slice(0, 1).map((t) => ({ ...t, sets: [] })) })) }
    d.sessions.n = note; expect(stale(d, 'k', 30 * day, []).map((x) => x.e.id)).toEqual(['b']); expect(sessionText(note)).toContain('bez wyniku'); expect(progress([note], 0)).toEqual([])
  })
  it('przeciąganie: między bloki, do superserii, z niej i do innej części', () => {
    const p = setSection(addToPlan(data().plans.p!, ex('d')), 1, 'pre'); expect(ids(p)).toEqual(['pre:c', 'main:a+b', 'main:d'])
    const to = (i: number, j: number | null, at: Parameters<typeof dropItem>[3]) => ids(dropItem(p, i, j, at))
    expect(to(2, 0, { i: 1, j: 1 })).toEqual(['pre:c', 'main:a+d+b']); expect(to(1, 0, { i: 1, j: 2 })).toEqual(['pre:c', 'main:b+a', 'main:d'])
    expect(to(1, 0, { i: 3, j: null, section: 'main' })).toEqual(['pre:c', 'main:b', 'main:d', 'main:a']); expect(to(1, null, { i: 0, j: null, section: 'pre' })).toEqual(['pre:a+b', 'pre:c', 'main:d'])
    expect(to(0, 0, { i: 1, j: null, section: 'main' })).toEqual(['main:c', 'main:a+b', 'main:d']); expect(dropItem(p, 2, 0, { i: 3, j: null, section: 'main' })).toEqual(p); expect(dropItem(p, 1, 0, { i: 1, j: 0 })).toEqual(p)
  })
  it('plan z treningu nie niesie ciężarów ani uwag, a trening z planu nie zmienia planu', () => {
    const { d, s } = past(0); s.blocks[0]!.items[0]!.note = 'boli bark'; s.blocks[0]!.items[1]!.comment = 'kolano'; d.sessions[s.id] = s
    const t = newTemplate('Klatka', s), text = JSON.stringify(t); expect(ids(t)).toEqual(['main:a+b']); expect(t.clientId).toBeUndefined()
    expect(text.replace(t.id, '')).not.toMatch(/boli|kolano|72|"k"/); expect(t.blocks[0]!.items.map((x) => [x.amount, x.load, x.note])).toEqual([[{ min: 8, max: 12 }, null, ''], [{ min: 6, max: 6 }, null, '']])
    d.plans = { [t.id]: t }; const p = newPlan(d, 'k', t); expect([p.name, p.title, p.clientId]).toEqual(['#8', 'Klatka', 'k'])
    const mine = editItem(removeItem(p, 0, 1), 0, 0, { amount: { min: 3, max: 3 } }); expect(ids(mine)).toEqual(['main:a']); expect(JSON.stringify(t)).toBe(text)
    const run = startSession(d, 'k', p, 9), a = items(run)[0]!; expect(suggest(a, lastSets(d, 'k', 'a', a.ex)).weight).toBe(70); expect(suggest(a, lastSets(d, 'nowa', 'a', a.ex)).weight).toBeNull()
  })
  it('stary plan wspólny z ciężarami wraca do osoby, która go robiła', () => {
    const { d, s } = past(0), other = { id: 'x', updatedAt: 1, name: 'X', hue: 0, note: '' }
    expect(strayPlan(d)).toEqual({ ...d.plans.p, clientId: 'k' }); d.clients.x = other; expect(strayPlan(d)).toBeNull()
    d.sessions[s.id] = s; expect(strayPlan(d)?.clientId).toBe('k'); d.sessions.x = { ...s, id: 'x', clientId: 'x' }; expect(strayPlan(d)).toBeNull()
    delete d.sessions.x; d.plans.p = strayPlan(d)!; expect(strayPlan(d)).toBeNull(); d.plans = { t: newTemplate('T', s) }; expect(strayPlan(d)).toBeNull()
  })
  it('kafelki: najwyżej 15 naraz, a właściwy zakres zawiera każdą wartość z kroku', () => {
    expect(segments(segment(72.5, 2.5, true), 2.5, true)).toEqual([60, 62.5, 65, 67.5, 70, 72.5, 75, 77.5]); expect(segments(segment(12, 1, false), 1, false).slice(7, 12)).toEqual([8, 9, 10, 11, 12])
    for (const step of [0.5, 1, 1.25, 2, 2.5, 5]) for (const w of [true, false]) for (let i = w ? 0 : 1; i < 200; i++) { const v = Math.round(i * step * 100) / 100, s = segments(segment(v, step, w), step, w); expect(s).toContain(v); expect(s.length).toBeLessThanOrEqual(15) }
    const { d, s } = past(0); d.sessions[s.id] = s; expect(usedWeights(d, 'k', 'a', d.exercises.a!)).toEqual([70, 72.5]); expect(usedWeights(d, 'inny', 'a', d.exercises.a!)).toEqual([]); expect(usedWeights(d, 'k', 'a', { ...d.exercises.a!, unit: 'lbs' })).toEqual([])
  })
  it('podsumowanie dla AI: bez imienia, z uwagami i tylko z wybranego okresu', () => {
    const { d, s } = past(0); d.clients.k = { id: 'k', updatedAt: 1, name: 'Zenobia', hue: 1, note: 'uraz kolana', goal: 'setka', phone: '600100200', email: 'zen@example.com' }
    d.sessions[s.id] = setComment(s, items(s)[0]!.id, 'kłuje bark'); d.sessions.x = { ...structuredClone(s), id: 'x', name: '#8', startedAt: 9e9, endedAt: 9e9 + 5 }
    d.sessions.cudzy = { ...structuredClone(s), id: 'cudzy', clientId: 'inny', name: '#99' }; d.sessions.trwa = { ...structuredClone(s), id: 'trwa', name: '#77', endedAt: 0 }
    const all = summaryText(d, 'k', 0, 1e10); expect(all).toContain('Zakończone treningi: 2.'); expect(all).toContain('kłuje bark'); expect(all).toContain('uraz kolana'); expect(all).toContain('setka'); expect(all).toContain('### #7'); expect(all.indexOf('### #8')).toBeLessThan(all.indexOf('### #7'))
    expect(all).toContain('trening jeszcze trwa'); expect(all).not.toMatch(/Zenobia|600100200|example|#99|#77|undefined|NaN/)
    const part = summaryText(d, 'k', 5, 1e10); expect(part).toContain('1 z 2 treningów'); expect(part).not.toContain('kłuje bark')
  })
  it('ankieta pyta o aktywne kontuzje, a brak odpowiedzi nie znaczy „bez bólu”', () => {
    const { d, s } = past(100), inj = (id: string, status: 'active' | 'watch' | 'done', since = 0) => ({ id, text: id, since, status, changed: 0, at: 0 })
    d.clients.k = [inj('kolano', 'active'), inj('bark', 'watch'), inj('łokieć', 'done'), inj('nowa', 'active', 1e6), { ...inj('usunięta', 'active'), gone: true }].reduce(addInjury, { id: 'k', updatedAt: 1, name: 'X', hue: 1, note: '' } as Client)
    expect(askPains(d, s).map((p) => p.injury)).toEqual(['kolano'])
    d.sessions[s.id] = closeCheck(d, s); expect(painText(painsOf(d, 'k', 'kolano')[0]!.p)).toBe('brak odpowiedzi')
    d.sessions[s.id] = setPain(d.sessions[s.id]!, { injury: 'kolano', text: 'kolano', pain: true, level: 4, vs: 'better', ex: 'A' }, 5)
    d.clients.k = addInjury(d.clients.k!, { ...inj('kolano', 'done'), text: 'inny opis' })
    expect(askPains(d, d.sessions[s.id]!).map(painText)).toEqual(['ból 4/10, lepiej, przy: A']); expect(d.sessions[s.id]!.check!.pains[0]!.text).toBe('kolano')
    const text = summaryText(d, 'k', 0, 1e7); expect(text).toContain('inny opis [zakończona'); expect(text).toContain('ból 4/10, lepiej'); expect(text).not.toContain('usunięta')
  })
  it('podpowiada tylko ćwiczenia nierobione od trzech tygodni', () => {
    const { d, s } = past(0); d.sessions[s.id] = s; const day = 86400000
    expect(stale(d, 'k', 20 * day, [])).toEqual([]); expect(stale(d, 'k', 30 * day, ['a']).map((x) => [x.e.id, x.days])).toEqual([['b', 30]]); expect(stale(d, 'inny', 30 * day, [])).toEqual([])
  })
})

describe('nazwa dla podopiecznego', () => {
  it('trafia do kopii w treningu, a puste pola nie', async () => {
    const { configOf, shownName } = await import('../src/logic')
    const base = { name: 'Seated DB press', cat: 'vpush', measure: 'reps' as const, weight: 'perHand' as const, unit: 'kg' as const, step: 1, perSide: false, rir: false }
    expect(configOf({ ...base, shown: ' Wyciskanie hantli siedząc ', how: 'Plecy oparte' })).toMatchObject({ shown: 'Wyciskanie hantli siedząc', how: 'Plecy oparte' })
    expect('shown' in configOf({ ...base, shown: '  ' })).toBe(false)
    expect(shownName(base)).toBe('Seated DB press')
  })
})

describe('film do ćwiczenia', () => {
  it('przyjmuje tylko prawdziwe adresy i zapisuje je jako https', async () => {
    const { videoUrl } = await import('../src/logic')
    const ok: [string, string][] = [['  https://youtu.be/abc?t=5 ', 'https://youtu.be/abc?t=5'], ['youtube.com/watch?v=a', 'https://youtube.com/watch?v=a'], ['http://www.youtube.com/@trener', 'https://www.youtube.com/@trener'],
      ['HTTPS://Vimeo.com/1', 'https://vimeo.com/1'], ['żółw.pl/film', 'https://xn--w-uga1v8h.pl/film']]
    for (const [a, b] of ok) { expect(videoUrl(a)).toBe(b); expect(videoUrl(b)).toBe(b) }
    for (const x of [undefined, null, '', '  ', 'javascript:alert(1)', 'javascript://youtube.com/%0aalert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'ftp://a.pl/x', 'mailto:a@b.pl', 'film', 'https://', 'localhost:3000', 'http://127.0.0.1/x',
      'https://youtube.com@zly.pl/x', 'https://a:b@youtube.com', 'zobacz https://youtu.be/abc', 'https://youtu.be/' + 'a'.repeat(500), 'https://a.pl/' + 'ż'.repeat(200)]) expect(videoUrl(x), String(x)).toBeNull()
    expect(videoUrl(5 as unknown as string)).toBeNull()
  })
  it('trafia do kopii w treningu, a zmiana w bazie nie rusza historii', async () => {
    const { configOf } = await import('../src/logic'), d = data(), id = d.plans.p!.blocks[0]!.items[0]!.exId, e = d.exercises[id]!
    expect('video' in configOf(e)).toBe(false); expect('video' in configOf({ ...e, video: 'javascript:alert(1)' })).toBe(false)
    e.video = 'youtu.be/abc'
    const s = startSession(d, 'k', d.plans.p!, 0), before = structuredClone(s)
    expect(items(s)[0]!.ex.video).toBe('https://youtu.be/abc')
    d.exercises[id] = { ...e, video: undefined, name: 'Inna' }; expect(s).toEqual(before)
  })
})

describe('wyniki od podopiecznego', () => {
  it('stają się treningiem w historii z oznaczeniem, tylko po zakończeniu albo 12 godzinach', async () => {
    const { fromClient } = await import('../src/logic')
    const { data, plan } = await import('./fixtures')
    const d = data(), p = plan()
    const w = { id: 'w-12345678', clientId: 'k', planId: 'p', name: '#1', title: 'Góra', startedAt: 1000, endedAt: 0, blocks: p.blocks,
      sets: { '0.0': [{ amount: 8, weight: 70, at: 2000 }, { amount: 7, weight: 70, at: 3000 }], '1.0': [{ amount: 30, weight: 5, at: 4000 }] } }
    expect(fromClient(d, w, 5000)).toBeNull()
    const s = fromClient(d, { ...w, endedAt: 6000, check: { ok: false, note: 'Bolał łokieć', at: 6000 } }, 7000)!
    expect(s).toMatchObject({ id: 'w-12345678', from: 'client', endedAt: 6000, check: { ok: false, note: 'Bolał łokieć' } })
    expect(s.blocks[0]!.items[0]!.sets.map((x) => [x.amount, x.weight, x.by])).toEqual([[8, 70, 'podopieczny'], [7, 70, 'podopieczny']])
    expect(s.blocks[1]!.items[0]!.sets[0]!.weight).toBeNull()
    expect(fromClient(d, w, 4000 + 13 * 3600e3)!.endedAt).toBe(4000)
    d.sessions[s.id] = s
    expect(fromClient(d, { ...w, endedAt: 6000, check: { ok: false, note: 'Bolał łokieć', at: 6000 } }, 8000)).toBeNull()
    d.sessions[s.id] = { ...s, deleted: true }
    expect(fromClient(d, { ...w, endedAt: 9000 }, 9000)).toBeNull()
  })
})

describe('wyniki od podopiecznego: ochrona', () => {
  it('zepsute dane nie wywracają aplikacji, a poprawki trenera zostają', async () => {
    const { fromClient } = await import('../src/logic')
    const { data, plan } = await import('./fixtures')
    const d = data(), p = plan(), base = { id: 'w-abcdefgh', clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: 1, endedAt: 9, blocks: p.blocks, sets: {} }
    for (const bad of [{ ...base, blocks: 'x' }, { ...base, blocks: [null, { items: null }] }, { ...base, sets: { '0.0': [null, { amount: 'x' }] } }, { ...base, name: 5 }, null])
      expect(() => fromClient(d, bad as never, 10)).not.toThrow()
    const s = fromClient(d, { ...base, sets: { '0.0': [{ amount: 5, weight: 70, at: 5 }] } }, 10)!
    d.sessions[s.id] = { ...s, blocks: s.blocks.map((b) => ({ ...b, items: b.items.map((t) => ({ ...t, sets: t.sets.map((x) => ({ ...x, amount: 6 })) })) })) }
    expect(fromClient(d, { ...base, sets: { '0.0': [{ amount: 5, weight: 70, at: 5 }] } }, 20)).toBeNull()
    d.sessions['w-trener1'] = { ...s, id: 'w-trener1', from: undefined }
    expect(fromClient(d, { ...base, id: 'w-trener1' }, 20)).toBeNull()
  })
})

describe('podpowiedź progresji', () => {
  it('ciężar o krok wyżej tylko, gdy wszystkie serie dobiły do górnej granicy przy tym samym ciężarze', async () => {
    const { nextLoad, unseen } = await import('../src/logic')
    const { data, ex } = await import('./fixtures')
    const d = data(), e = ex('a')
    const sess = (sets: [number, number | null][], id = 's1', at = 10) => ({ id, updatedAt: 1, clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: at, endedAt: at + 1, cur: null, rest: null, watch: null,
      blocks: [{ section: 'main', sets: { min: 2, max: 2 }, rest: 90, items: [{ id: 'i', exId: 'a', ex: e, amount: { min: 8, max: 12 }, load: null, note: '', sets: sets.map(([amount, weight], n) => ({ id: `x${n}`, amount, weight, at, by: 't' })) }] }] })
    const item = { exId: 'a', amount: { min: 8, max: 12 }, load: { min: 70, max: 70 }, note: '' }
    d.sessions.s1 = sess([[12, 70], [12, 70]]) as never
    expect(nextLoad(d, 'k', item, e)).toEqual({ from: 70, to: 72.5, amount: 12 })
    expect(nextLoad(d, 'k', { ...item, load: { min: 72.5, max: 72.5 } }, e)).toBeNull()
    d.sessions.s1 = sess([[12, 70], [11, 70]]) as never
    expect(nextLoad(d, 'k', item, e)).toBeNull()
    d.sessions.s1 = sess([[12, 70], [12, 67.5]]) as never
    expect(nextLoad(d, 'k', item, e)).toBeNull()
    expect(nextLoad(d, 'k', item, { ...e, weight: 'none' })).toBeNull()
    d.sessions.s2 = { ...sess([[12, 70], [12, 70]], 's2', 20), from: 'client' } as never
    expect(unseen(d, 100).map((s) => s.id)).toEqual(['s2'])
    d.sessions.s2 = { ...d.sessions.s2!, seen: 30 }
    expect(unseen(d, 100)).toEqual([])
  })
})

describe('podpowiedź progresji: ostrożnie', () => {
  it('bez podpowiedzi przy niepełnym treningu, wyższym celu, lżejszym planie i ćwiczeniu dwa razy', async () => {
    const { nextLoad } = await import('../src/logic')
    const { data, ex } = await import('./fixtures')
    const d = data(), e = ex('a')
    const it_ = (sets: number, id: string) => ({ id, exId: 'a', ex: e, amount: { min: 8, max: 12 }, load: null, note: '', sets: Array.from({ length: sets }, (_, n) => ({ id: `${id}${n}`, amount: 12, weight: 70, at: 1, by: 't' })) })
    const sess = (blocks: object[]) => ({ id: 's', updatedAt: 1, clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: 1, endedAt: 2, cur: null, rest: null, watch: null, blocks })
    const item = { exId: 'a', amount: { min: 8, max: 12 }, load: null, note: '' }
    d.sessions.s = sess([{ section: 'main', sets: { min: 3, max: 3 }, rest: 90, items: [it_(1, 'x')] }]) as never
    expect(nextLoad(d, 'k', item, e)).toBeNull()
    d.sessions.s = sess([{ section: 'main', sets: { min: 2, max: 2 }, rest: 90, items: [it_(2, 'x')] }]) as never
    expect(nextLoad(d, 'k', item, e)?.to).toBe(72.5)
    expect(nextLoad(d, 'k', { ...item, amount: { min: 12, max: 15 } }, e)).toBeNull()
    expect(nextLoad(d, 'k', { ...item, load: { min: 60, max: 60 } }, e)).toBeNull()
    d.sessions.s = sess([{ section: 'pre', sets: { min: 2, max: 2 }, rest: 90, items: [it_(2, 'x')] }, { section: 'main', sets: { min: 2, max: 2 }, rest: 90, items: [it_(2, 'y')] }]) as never
    expect(nextLoad(d, 'k', item, e)).toBeNull()
  })
  it('bez podpowiedzi, gdy przy ćwiczeniu bolało', async () => {
    const { nextLoad, painAt } = await import('../src/logic')
    const { data, ex } = await import('./fixtures')
    const d = data(), e = ex('a')
    const items = (exId: string) => ({ id: exId, exId, ex: e, amount: { min: 8, max: 12 }, load: null, note: '', sets: [1, 2].map((n) => ({ id: `${exId}${n}`, amount: 12, weight: 70, at: 1, by: 't' })) })
    const sess = (id: string, at: number, exIds: string[], pains: object[]) => ({ id, updatedAt: 1, clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: at, endedAt: at + 1, cur: null, rest: null, watch: null,
      check: { at, pains }, blocks: [{ section: 'main', sets: { min: 2, max: 2 }, rest: 90, items: exIds.map(items) }] })
    const item = { exId: 'a', amount: { min: 8, max: 12 }, load: null, note: '' }
    const knee = { injury: 'r', text: 'Kolano', pain: true, level: 6 }
    d.sessions.s = sess('s', 1, ['a', 'b'], [{ ...knee, exId: 'a' }]) as never
    expect(nextLoad(d, 'k', item, e)).toBeNull()
    expect(painAt(d, 'k', 'a', e)?.text).toBe('Kolano')
    expect(painAt(d, 'k', 'zz', e)).toBeNull() // nigdy nierobione: bez starego bólu
    expect(nextLoad(d, 'k', { ...item, exId: 'b' }, e)?.to).toBe(72.5) // ból wskazany przy innym ćwiczeniu
    d.sessions.s = sess('s', 1, ['a'], [knee]) as never // ból bez wskazanego ćwiczenia w tamtym treningu
    expect(nextLoad(d, 'k', item, e)).toBeNull()
    d.sessions.s = sess('s', 1, ['a'], [{ ...knee, pain: false }]) as never
    expect(nextLoad(d, 'k', item, e)?.to).toBe(72.5)
    d.sessions.t = sess('t', 5, ['b'], [{ ...knee, exId: 'a' }]) as never // później bolało przy tym ćwiczeniu, choć go nie zrobiono
    expect(nextLoad(d, 'k', item, e)).toBeNull()
  })
  it('obejrzany trening zostaje obejrzany po synchronizacji, nowsza wersja od podopiecznego znów jest nowa', async () => {
    const { mergeSessions } = await import('../src/sync')
    const base = { id: 's', updatedAt: 1, clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: 1, endedAt: 2, cur: null, rest: null, watch: null, blocks: [], from: 'client' as const, clientV: 'a' }
    expect(mergeSessions({ ...base, updatedAt: 5 }, { ...base, updatedAt: 3, seen: 3 }).seen).toBe(3)
    expect(mergeSessions({ ...base, updatedAt: 5, clientV: 'b' }, { ...base, updatedAt: 3, seen: 3 }).seen).toBeUndefined()
  })
})

describe('ból od podopiecznego', () => {
  it('odpowiedzi o kontuzje trafiają do ankiety, opis z profilu, obce kontuzje odrzucone', async () => {
    const { fromClient } = await import('../src/logic')
    const { data, plan } = await import('./fixtures')
    const d = data(), p = plan()
    d.clients.k!.injuries = [{ id: 'r1', text: 'Prawe kolano', since: 1, status: 'active', changed: 1, at: 1 }]
    const w = { id: 'w-bol-0001', clientId: 'k', planId: 'p', name: '#1', title: '', startedAt: 10, endedAt: 20, blocks: p.blocks, sets: { '0.0': [{ amount: 8, weight: 70, at: 15 }] },
      check: { ok: true, at: 20, pains: [{ injury: 'r1', text: 'zmyślone', pain: true, level: 4, vs: 'better', exId: 'a', ex: 'a' }, { injury: 'obca', text: 'X', pain: true }, { injury: 'r1', pain: 'tak' }] } }
    const s = fromClient(d, w as never, 30)!
    expect(s.check!.pains).toEqual([{ injury: 'r1', text: 'Prawe kolano', pain: true, level: 4, vs: 'better', exId: 'a', ex: 'a', at: 20 }])
    const corrected = { ...s, check: { ...s.check!, pains: [{ ...s.check!.pains[0]!, level: 6, at: 40 }] } }
    d.sessions[s.id] = corrected
    const again = fromClient(d, { ...w, check: { ...w.check, note: 'x' } } as never, 50)!
    expect(again.check!.pains[0]!.level).toBe(6)
  })
})
