import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import sample from '../docs/import/przyklad.json'
import prompt from '../docs/import/POLECENIE-DLA-CLAUDE.md?raw'
import notes from './import/notatki-zmyslone.json'
import { join, separate, tidy, usage, visible } from '../src/baza'
import { analyzeNow, build, fates, isImport, namesakes, readImport, revert, times, type Built, type Choices, type FileWorkout, type ImportFile } from '../src/importer'
import { canon, fmtSets, lastSets, mainOf, progress, sessionText } from '../src/logic'
import { mergeDocs } from '../src/sync'
import { Store } from '../src/store'
import type { Col, Data, Doc, Exercise } from '../src/types'
import { ex } from './fixtures'

const NOW = new Date(2026, 11, 20, 12).getTime(), DAY = 86400000
const base = (...list: Exercise[]): Data => ({ clients: {}, exercises: Object.fromEntries(list.map((e) => [e.id, e])), plans: {}, sessions: {} })
const E = (name: string, p: object = {}) => ({ name, category: 'Hor push', measure: 'reps', weight: 'total', ...p })
const T = (name: string, p: object = {}) => ({ name, ...p })
const W = (name: string, exercises: object[], p: object = {}) => ({ name, date: '2026-05', exercises, ...p })
const F = (exercises: object[], clients: object[] = []) => ({ app: 'dziennik-trenera-import', version: 1, exercises, clients })
const read = (json: unknown): ImportFile => { const r = readImport(JSON.parse(JSON.stringify(json)), NOW); expect(r.errors).toEqual([]); return r.file! }
const errs = (json: unknown) => readImport(json, NOW).errors.map((e) => `${e.where}: ${e.text}`)
const apply = (d: Data, docs: [Col, Doc][], at = NOW) => { for (const [c, x] of docs) (d[c] as Record<string, Doc>)[x.id] = { ...x, updatedAt: at } }
const load = (d: Data, json: unknown, c: Partial<Choices> = {}, now = NOW): Built => { const a = analyzeNow(d, read(json)), b = build(d, a, { answers: {}, people: a.file.people.map((p) => namesakes(d, p)[0]?.id ?? 'new'), twins: false, ...c }, now); apply(d, b.docs, now); return b }
const undo = (d: Data, b: Built) => { const r = revert(d, b.undo, NOW + 1); apply(d, r.docs, NOW + 1); return r.kept }
const live = (d: Data) => Object.fromEntries((['clients', 'exercises', 'sessions'] as const).map((c) => [c, Object.values(d[c]).filter((x) => !x.deleted).length]))
const clean = (x: unknown) => JSON.parse(JSON.stringify(x), (k, v) => (k === 'updatedAt' || k === 'linkAt' ? undefined : v))
const one = (name: string, p: object, item: object = {}) => F([E(name, p)], [{ name: 'Ada', workouts: [W('#1', [T(name, { sets: [{ amount: 8 }], ...item })])] }])
const items = (d: Data) => Object.values(d.sessions).flatMap((s) => s.blocks.flatMap((b) => b.items))
const example = () => structuredClone(sample) as any

describe('sprawdzenie pliku', () => {
  it('przykład i plik z polecenia przechodzą bez błędów i ostrzeżeń', () => {
    const block = /```json\n([\s\S]*?)```/.exec(prompt)![1]!
    for (const j of [example(), JSON.parse(block)]) { const r = readImport(j, NOW); expect(r.errors).toEqual([]); expect(r.warns).toEqual([]) }
    const d = base(), b = load(d, example()); expect(live(d)).toEqual({ clients: 2, exercises: 6, sessions: 3 }); expect(b.sets).toBe(9)
  })
  it('błąd mówi, gdzie jest: osoba, trening, ćwiczenie i seria', () => {
    const f = (item: object) => errs(F([E('Squat'), E('Plank', { measure: 'time', weight: 'none' }), E('Hold', { measure: 'repsTime' })], [{ name: 'Ada', workouts: [W('#3', [item])] }]))
    expect(f({ name: 'Squad' })[0]).toMatch(/^Ada › #3 › Squad: Tego ćwiczenia nie ma na liście/)
    expect(f({ name: 'Squat', sets: [{ reps: 8 }] })).toEqual([expect.stringMatching(/^Ada › #3 › Squat › seria 1: Nieznane pole „reps”/), expect.stringMatching(/nie ma ani liczby, ani ciężaru/)])
    expect(f({ name: 'Plank', sets: [{ amount: 30, weight: 5 }] })[0]).toMatch(/seria 1: Jest ciężar/); expect(f({ name: 'Plank', planned: { weight: 5 } })[0]).toMatch(/planned: Jest ciężar/)
    expect(f({ name: 'Squat', sets: [{ amount: '8' }] })[0]).toMatch(/nie liczba/); expect(f({ name: 'Squat', sets: [{ amount: 0 }] })[0]).toMatch(/Zero powtórzeń/); expect(f({ name: 'Squat', sets: [{ amount: 5, seconds: 3 }] })[0]).toMatch(/seconds/)
    expect(f({ name: 'Hold', sets: [{ amount: 5 }] })[0]).toMatch(/Brakuje „seconds”/); expect(f({ name: 'Squat', planned: { amount: '12-8' } })[0]).toMatch(/nie liczba ani zakres/); expect(f({ name: 'Squat', planned: { sets: 0 } })[0]).toMatch(/serii/)
  })
  it('ogólne błędy: wersja, brakujące pola, powtórzone nazwy, daty, kontuzje', () => {
    expect(errs({ app: 'x' })[0]).toMatch(/nie jest plik/); expect(errs({ app: 'dziennik-trenera-import', version: 2 })[0]).toMatch(/wersji 1/); expect(errs(F([]))[0]).toMatch(/pusty/)
    expect(errs(F([{ name: 'A' }]))).toEqual([expect.stringMatching(/„weight”/), expect.stringMatching(/„measure”/)])
    expect(errs(F([E('Squat'), E('  squat ')]))[0]).toMatch(/jest już przy ćwiczeniu/); expect(errs(F([E('A', { measure: 'kg' })]))[0]).toMatch(/Możliwe: reps, time/)
    for (const [date, m] of [['2026-13', /niepoprawna/], ['2026-02-30', /niepoprawna/], ['07.06', /niepoprawna/], ['2027-05-01', /przyszłości/]] as const) expect(errs(F([E('A')], [{ name: 'Ada', workouts: [W('#1', [T('A')], { date })] }]))[0], date).toMatch(m)
    expect(errs(F([], [{ name: 'Ada', workouts: [] }, { name: 'ada', workouts: [] }]))[0]).toMatch(/dwa razy/); expect(errs(F([], [{ name: 'Ada', workouts: [], injuries: ['kolano'] }]))[0]).toMatch(/nie przyjmuje informacji o zdrowiu/)
    for (const j of [null, [], 'x', 5, { app: 'dziennik-trenera-import', version: 1, exercises: [null, 3], clients: [7] }, F([], [{ name: 'A', workouts: [null, { name: '#1', exercises: 'x' }] }])]) expect(errs(j).length).toBeGreaterThan(0)
  })
  it('zdrowie, telefon i zły link to ostrzeżenia, nie błędy, a import nie tworzy kontuzji', () => {
    const j = F([E('A', { video: 'javascript:alert(1)' })], [{ name: 'Ada', workouts: [W('#1', [T('A', { remark: 'boli kolano' }), T('A', { remark: 'tel. 600 100 200' })])] }]), r = readImport(j, NOW)
    expect(r.errors).toEqual([]); expect(r.warns.map((w) => w.text).join()).toMatch(/Link.*zdrowiu.*telefon/s); const d = base(); load(d, j); expect(Object.values(d.clients)[0]).not.toHaveProperty('injuries'); expect(Object.values(d.exercises)[0]!.video).toBe(undefined)
  })
})

describe('wyniki', () => {
  it('brak wyniku zostaje bez wyniku, a sam ciężar bierze liczbę z planu i mówi o tym', () => {
    const d = base(); load(d, F([E('A'), E('H', { measure: 'repsTime' })], [{ name: 'Ada', workouts: [W('#1', [T('A', { planned: { amount: '8-12', weight: 50 } }), T('A', { planned: { amount: '8-12' }, sets: [{ weight: 60 }] }), T('A', { sets: [{ weight: 60 }], remark: 'ok' }), T('H', { planned: { amount: 4, seconds: 5 }, sets: [{ weight: 20 }] })])] }]))
    const [a, b, c, h] = items(d); expect(a!.sets).toEqual([]); expect(a!.load).toEqual({ min: 50, max: 50 })
    expect(b).toMatchObject({ comment: 'powtórzenia z planu', sets: [{ amount: 8, weight: 60, by: 'notatki' }] }); expect(c).toMatchObject({ comment: 'ok; zanotowany sam ciężar: 60 kg', sets: [] }); expect(h!.sets[0]).toMatchObject({ amount: 4, secs: 5, weight: 20 })
  })
  it('same powtórzenia biorą ciężar z planu tylko wtedy, gdy jest jeden konkretny i żadna seria nie ma własnego', () => {
    const d = base(), reps = [{ amount: 5 }, { amount: 4 }]
    load(d, F([E('A'), E('N', { weight: 'none' })], [{ name: 'Ada', workouts: [W('#1', [T('A', { planned: { amount: 5, weight: 42.5 }, sets: reps, remark: 'ok' }), T('A', { planned: { weight: '45-50' }, sets: reps }), T('A', { planned: { weight: 40 }, sets: [{ amount: 5, weight: 45 }, { amount: 4 }] }), T('A', { planned: { weight: 40 }, sets: [{ amount: 5, weight: 0 }] }), T('A', { sets: reps })])] }]))
    const [a, b, c, z, n] = items(d), w = (t: typeof a) => t!.sets.map((s) => s.weight)
    expect(w(a)).toEqual([42.5, 42.5]); expect(a!.comment).toBe('ok; ciężar z planu')
    expect(w(b)).toEqual([null, null]); expect(w(c)).toEqual([45, null]); expect(w(z)).toEqual([null]); expect(w(n)).toEqual([null, null])
    for (const t of [b, c, z, n]) expect(t!.comment ?? '').not.toContain('ciężar z planu')
  })
  it('części, superserie, serie i przerwy jak w notatkach', () => {
    const d = base(); load(d, F([E('A'), E('B')], [{ name: 'Ada', workouts: [W('#1', [T('A', { section: 'pre', group: 'A', planned: { sets: 2 } }), T('A', { section: 'main', group: 'A', planned: { sets: '2-3', rest: 120 } }), T('B', { section: 'main', group: 'A', planned: { sets: 2 } }), T('A'), T('B')])] }]))
    const s = Object.values(d.sessions)[0]!; expect(s.blocks.map((b) => [b.section, b.sets.max, b.rest, b.items.length])).toEqual([['pre', 2, 0, 1], ['main', 3, 120, 2], ['main', 1, 0, 1], ['main', 1, 0, 1]]); expect(s.blocks[1]!.items[1]!.goal).toBe(2)
  })
  it('daty: dokładna zostaje, miesiąc i brak są przybliżone i po kolei', () => {
    const w = (date: string): FileWorkout => ({ name: '#1', title: '', date, approx: false, items: [] }), day = (t: number) => new Date(t).toLocaleDateString('sv'), run = (...x: string[]) => times(x.map(w), [], NOW)
    expect(run('2026-05-14').map(day)).toEqual(['2026-05-14']); const m = run('2026-05', '2026-05', '2026-06-02', '', '', '2026-07-01', ''); expect([...m].sort((a, b) => a - b)).toEqual(m); expect(m.map(day).slice(0, 3).map((x) => x.slice(0, 7))).toEqual(['2026-05', '2026-05', '2026-06'])
    const none = run('', '', ''); expect(none.map(day)).toEqual(['2026-11-29', '2026-12-06', '2026-12-13']); const same = run('2026-05-14', '2026-05-14'); expect(same[1]! - same[0]!).toBe(60000); expect(Math.max(...run('2026-12', '2026-12', '2026-12'))).toBeLessThanOrEqual(NOW)
    const d = base(); load(d, F([E('A')], [{ name: 'Ada', workouts: [W('#1', [T('A')], { date: '2026-05-14' }), W('#2', [T('A')], { date: '2026-05-20', approx: true }), W('#3', [T('A')], { date: undefined })] }])); const s = Object.values(d.sessions)
    expect(s.map((x) => !!x.approx)).toEqual([false, true, true]); expect(sessionText(s[0]!)).toContain('14.05.2026, z notatek'); expect(sessionText(s[0]!)).not.toContain('min')
  })
  it('druga część bez dat staje po pierwszej', () => {
    const d = base(), part = (a: number, b: number) => F([E('A')], [{ name: 'Ada', workouts: Array.from({ length: b - a + 1 }, (_, i) => W(`#${a + i}`, [T('A')], { date: undefined })) }]); load(d, part(1, 4)); load(d, part(5, 8))
    expect(Object.values(d.sessions).sort((a, b) => a.startedAt - b.startedAt).map((s) => s.name)).toEqual(['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8']); expect(Math.max(...Object.values(d.sessions).map((s) => s.startedAt))).toBeLessThanOrEqual(NOW)
  })
})

describe('rozpoznawanie', () => {
  it('pewne łączy się samo i nie zmienia ćwiczenia trenera poza pustymi polami', () => {
    const mine = ex('m', { name: 'SL RDL', how: 'Mój opis' }), d = base(mine), b = load(d, one('Single leg rdl', { clientDescription: 'Z pliku', clientName: 'Martwy ciąg', video: 'example.com/film' }))
    expect(b.exercises).toBe(0); expect(items(d)[0]).toMatchObject({ exId: 'm', ex: { name: 'SL RDL' } }); expect(d.exercises.m).toMatchObject({ how: 'Mój opis', shown: 'Martwy ciąg', video: 'https://example.com/film' }); expect(d.exercises.m).not.toHaveProperty('touched')
    undo(d, b); expect(clean(d.exercises.m)).toEqual(clean(mine))
  })
  it.each([['SL RDL', 'SA RDL'], ['DB row', 'BB row'], ['Left side plank', 'Right side plank'], ['Pull up ecc', 'Pull up iso'], ['Leaps in place 3 low 1 medium', 'Leaps in place 1 low 3 medium'], ['Split squat tempo 3131', 'Split squat tempo 4141'], ['Side bend', 'Side bend 2'], ['Hip adduction', 'Hip abduction']])('nigdy nie łączy samo: %s i %s', (a, b) => {
    const d = base(ex('m', { name: a })); load(d, one(b, {})); expect(items(d)[0]!.exId).not.toBe('m'); expect(canon(d, items(d)[0]!.exId)).not.toBe('m')
    const e = base(); load(e, F([E(a), E(b)], [{ name: 'Ada', workouts: [W('#1', [T(a), T(b)])] }])); expect(new Set(items(e).map((t) => canon(e, t.exId))).size).toBe(2)
  })
  it('literówka: pytanie, a trzy odpowiedzi dają trzy różne skutki', () => {
    const j = one('Pendley row', { category: 'Hor pull' }), mk = () => base(ex('m', { name: 'Pendlay row', cat: 'hpull' })), ask = analyzeNow(mk(), read(j)).asks; expect(ask.map((u) => [u.name, u.ask!.to])).toEqual([['Pendley row', 'm']]); const k = ask[0]!.key
    const skip = mk(); load(skip, j); expect(visible(skip)).toHaveLength(2); expect(tidy(skip, usage(skip)).pairs).toHaveLength(1)
    const same = mk(), b = load(same, j, { answers: { [k]: 'same' } }), id = items(same)[0]!.exId; expect(canon(same, id)).toBe('m'); expect(same.exercises.m!.aliases).toEqual(['Pendley row']); undo(same, b); expect(clean(same.exercises.m)).toEqual(clean(mk().exercises.m)); expect(live(same).exercises).toBe(1)
    const diff = mk(); load(diff, j, { answers: { [k]: 'diff' } }); expect(visible(diff)).toHaveLength(2); expect(tidy(diff, usage(diff)).total).toBe(0)
    // Pomyłkę w odpowiedzi da się naprawić także po imporcie.
    const later = mk(); load(later, j, { answers: { [k]: 'same' } }); for (const e of separate(later, id, NOW + 5)) later.exercises[e.id] = e; expect(visible(later)).toHaveLength(2)
  })
  it('alias z pliku to propozycja AI, nie pewnik', () => {
    const j = F([E('BB bench press', { aliases: ['bench press', 'barbell bench press', 'DB bench press'] })], [{ name: 'Ada', workouts: [W('#1', [T('barbell bench press'), T('bench press'), T('DB bench press')])] }]), a = analyzeNow(base(), read(j))
    expect(a.asks.map((u) => [u.name, u.ask!.name])).toEqual([['bench press', 'BB bench press'], ['DB bench press', 'BB bench press']]); const d = base(); load(d, j); expect(new Set(items(d).map((t) => t.exId)).size).toBe(3)
    // Gdy trener ma już takie ćwiczenie, jego baza wygrywa z propozycją z pliku.
    expect(analyzeNow(base(ex('db', { name: 'DB bench press' })), read(j)).asks.map((u) => u.name)).toEqual(['bench press'])
  })
  it.each([[{ measure: 'time' }], [{ weight: 'perHand' }], [{ unit: 'lbs' }], [{ perSide: true }]])('ta sama nazwa, inny zapis wyniku %j: jedno na liście, wyniki osobno', (p) => {
    const d = base(ex('m', { name: 'Hollow body' })), j = one('Hollow body', p, { sets: [{ amount: 30, weight: 20 }] }); load(d, one('Hollow body', {}, { sets: [{ amount: 10, weight: 50 }] })); const b = load(d, F(j.exercises, [{ name: 'Ada', workouts: [W('#2', [T('Hollow body', { sets: [{ amount: 30, weight: 20 }] })], { date: '2026-06' })] }]))
    expect(visible(d)).toHaveLength(1); const [x, y] = items(d), cid = Object.keys(d.clients)[0]!; expect([x!.exId, canon(d, y!.exId)]).toEqual(['m', 'm']); expect(y!.exId).not.toBe('m'); expect(y!.ex).toMatchObject(p); expect(fmtSets(y!.sets, y!.ex)).toContain('30')
    expect(lastSets(d, cid, 'm', d.exercises.m!)[0]!.amount).toBe(10); expect(progress(Object.values(d.sessions), 0, d).map((q) => q.results.length)).toEqual([1, 1])
    undo(d, b); expect(clean(d.exercises.m)).toEqual(clean(ex('m', { name: 'Hollow body' })))
    // Kolejny plik z tym zapisem trafia do tego samego, osobnego szeregu.
    const e = base(ex('m', { name: 'Hollow body' })); load(e, j); load(e, F([E('hollow  BODY', p)], [{ name: 'Bartek', workouts: [W('#1', [T('hollow body')])] }])); expect(new Set(items(e).map((t) => t.exId)).size).toBe(1)
  })
  it('zapis wyniku zmieniony tylko w jednym treningu', () => { const d = base(); load(d, F([E('Hollow body', { weight: 'none' })], [{ name: 'Ada', workouts: [W('#1', [T('Hollow body', { sets: [{ amount: 8 }] }), T('Hollow body', { measure: 'time', sets: [{ amount: 30 }] })])] }])); expect(items(d).map((t) => fmtSets(t.sets, t.ex))).toEqual(['8 pow.', '30 s']); expect(visible(d)).toHaveLength(1) })
  it('bez ciężaru jednostka nie ma znaczenia', () => { const d = base(ex('m', { name: 'Push up', weight: 'none', unit: 'lbs' })); load(d, one('push ups', { weight: 'none' })); expect(items(d)[0]).toMatchObject({ exId: 'm', ex: { unit: 'lbs' } }); expect(live(d).exercises).toBe(1) })
  it('wariant staje pod głównym, ale wyniki ma osobne', () => { const d = base(ex('m', { name: 'DB bench press' })); load(d, one('Incline DB bench press', {})); const id = items(d)[0]!.exId; expect(mainOf(d, id)).toBe('m'); expect(canon(d, id)).toBe(id); expect(d.exercises.m).toEqual(ex('m', { name: 'DB bench press' }))
    for (const [n, p] of [['BB bench press', {}], ['Incline DB bench press', { category: 'Core' }]] as const) { const e = base(ex('m', { name: 'DB bench press' })); load(e, one(n, p)); expect(mainOf(e, items(e)[0]!.exId), n).not.toBe('m') } })
  it('idzie za połączeniem zrobionym w Porządku', () => { const d = base(ex('a', { name: 'Trap bar deadlift', aliases: [] }), ex('b', { name: 'Ciąg na sześciokącie' })); for (const e of join(d, 'a', 'b', 1)) d.exercises[e.id] = e; load(d, one('trapbar deadlift', {})); expect(items(d)[0]!.exId).toBe('b') })
})

describe('ponowne wczytanie i osoby', () => {
  const j = example()
  it('ten sam plik drugi raz nic nie zmienia', () => { const d = base(); load(d, j); const was = structuredClone(d), b = load(d, j, {}, NOW + 9 * DAY); expect(b.docs).toEqual([]); expect(b.skipped.present).toBe(3); expect(d).toEqual(was) })
  it('także po zmianie nazwy ćwiczenia, z odpowiedziami i po połączeniu', () => {
    const d = base(ex('m', { name: 'Holow body', weight: 'none', measure: 'time' })), k = analyzeNow(d, read(j)).asks[0]!.key; load(d, j, { answers: { [k]: 'same' } }); const rdl = Object.values(d.exercises).find((e) => e.name === 'SL RDL')!; d.exercises[rdl.id] = { ...rdl, name: 'Martwy ciąg na jednej', touched: 1 }; const n = live(d)
    expect(load(d, j).docs).toEqual([]); const more = F(j.exercises, [{ name: 'Ada', workouts: [W('#3', [T('SL RDL'), T('Hollow body')])] }]); expect(load(d, more).exercises).toBe(0); expect(live(d)).toEqual({ ...n, sessions: n.sessions! + 1 })
  })
  it('następna część dopisuje tylko nowe treningi', () => { const d = base(); load(d, j); const two = structuredClone(j); two.clients[0].workouts.push(W('#3', [T('Pull ups')])); two.clients.pop(); const b = load(d, two); expect([b.sessions, b.exercises, b.docs.length]).toEqual([1, 0, 1]); expect(live(d)).toMatchObject({ clients: 2, sessions: 4 }) })
  it('to samo imię: dodanie do osoby albo nowa, i nigdy cudze treningi', () => {
    const d = base(); d.clients.k = { id: 'k', updatedAt: 1, name: 'ADA ', hue: 1, note: 'moja' }; const a = analyzeNow(d, read(j)); expect(namesakes(d, a.file.people[0]!).map((c) => c.id)).toEqual(['k']); const own = d.clients.k
    const x = structuredClone(d); load(x, j, { people: ['k', 'new'] }); expect(x.clients.k).toBe(x.clients.k); expect(x.clients.k).toEqual(own); expect(Object.values(x.sessions).filter((s) => s.clientId === 'k')).toHaveLength(2); expect(load(x, j, { people: ['k', namesakes(x, a.file.people[1]!)[0]!.id] }).docs).toEqual([])
    load(d, j, { people: ['new', 'new'] }); expect(live(d).clients).toBe(3); expect(Object.values(d.sessions).some((s) => s.clientId === 'k')).toBe(false); load(d, j, { people: ['new', 'new'] }); expect(live(d)).toMatchObject({ clients: 5, sessions: 6 })
  })
  it('wynik poprawiony w aplikacji zostaje', () => { const d = base(); load(d, j); const s = Object.values(d.sessions)[0]!; s.blocks[0]!.items[1]!.sets[0]!.amount = 99; const was = structuredClone(s), b = load(d, j); expect(b.skipped).toEqual({ present: 2, changed: 1, twin: 0 }); expect(d.sessions[s.id]).toEqual(was) })
  it('trening wpisany już wcześniej pod innym tytułem jest pomijany, chyba że trener chce inaczej', () => {
    const d = base(); load(d, j); const re = structuredClone(j); re.clients[0].workouts[0].title = 'Całe ciało'; re.clients.pop(); const a = analyzeNow(d, read(re)), cid = namesakes(d, a.file.people[0]!)[0]!.id; expect(fates(d, a, a.file.people[0]!, cid).fate).toEqual(['twin', 'present']); expect(load(d, re).sessions).toBe(0); expect(load(d, re, { twins: true }).sessions).toBe(1)
    const other = F(j.exercises, [{ name: 'Ada', workouts: [W('#1', [T('Seated cable row'), T('Pull ups')], { date: '2026-09' })] }]); expect(load(d, other).sessions).toBe(1)
  })
})

describe('cofnięcie', () => {
  const j = example()
  it('oddaje stan sprzed importu, a potem plik można wczytać znowu', () => { const d = base(ex('m', { name: 'Pull up', weight: 'added' })), was = clean(d.exercises.m), b = load(d, j); expect(undo(d, b)).toEqual({ clients: 0, sessions: 0, exercises: 0 }); expect(live(d)).toEqual({ clients: 0, exercises: 1, sessions: 0 }); expect(clean(d.exercises.m)).toEqual(was); expect(undo(d, b)).toEqual({ clients: 0, sessions: 0, exercises: 0 }); load(d, j); expect(live(d)).toEqual({ clients: 2, exercises: 6, sessions: 3 }) })
  it('zostawia to, co trener zmienił lub czego użył', () => {
    const d = base(), b = load(d, j), ada = Object.values(d.clients).find((c) => c.name === 'Ada')!, s = Object.values(d.sessions).find((x) => x.clientId === ada.id && x.name === '#2')!, hollow = Object.values(d.exercises).find((e) => e.name === 'Hollow body')!, db = Object.values(d.exercises).find((e) => e.name === 'DB bench press')!
    d.sessions[s.id] = { ...s, title: 'Moje' }; d.exercises[db.id] = { ...db, step: 5 }; d.clients.k = { id: 'k', updatedAt: 1, name: 'Ola', hue: 0, note: '' }; d.sessions.x = { ...s, id: 'x', clientId: 'k', blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 0, items: [{ ...s.blocks[0]!.items[0]!, exId: hollow.id }] }] }
    expect(undo(d, b)).toEqual({ clients: 1, sessions: 1, exercises: 4 }); expect(Object.values(d.exercises).filter((e) => !e.deleted).map((e) => e.name).sort()).toEqual(['DB bench press', 'Hollow body', 'Pull ups', 'Seated cable row']); expect(live(d)).toMatchObject({ clients: 2, sessions: 2 })
  })
  it('pole z pliku zmienione potem przez trenera zostaje', () => { const d = base(ex('m', { name: 'DB bench press', weight: 'perHand' })), b = load(d, j); expect(d.exercises.m!.video).toBeTruthy(); d.exercises.m = { ...d.exercises.m!, how: 'Moje' }; undo(d, b); expect(d.exercises.m).toMatchObject({ how: 'Moje' }); expect(d.exercises.m!.video).toBe(undefined) })
  it('cofnięcie pierwszej części nie psuje drugiej', () => { const d = base(), a = load(d, j), two = F(j.exercises, [{ name: 'Ada', workouts: [W('#9', [T('Pull ups')])] }]), b = load(d, two); undo(d, a); expect(live(d)).toEqual({ clients: 1, exercises: 1, sessions: 1 }); undo(d, b); expect(live(d)).toMatchObject({ sessions: 0 }) })
  it('działa po przejściu przez chmurę, która zmienia kolejność pól', () => { const d = base(), b = load(d, j), turn = (v: unknown): unknown => (Array.isArray(v) ? v.map(turn) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turn(x)])) : v); for (const c of ['clients', 'exercises', 'sessions'] as const) for (const x of Object.values(d[c])) (d[c] as Record<string, Doc>)[x.id] = mergeDocs(c, turn(JSON.parse(JSON.stringify(x))) as Doc, x); undo(d, b); expect(live(d)).toEqual({ clients: 0, exercises: 0, sessions: 0 }) })
})

it('zapis w pamięci: wszystko razem, a zwykła kopia wczytuje się jak dawniej', async () => {
  const s = await Store.open('imp-1'), a = analyzeNow(s.data, read(example())), b = build(s.data, a, { answers: {}, people: ['new', 'new'], twins: false }, NOW); s.saveAll(b.docs); await vi.waitFor(() => expect(s.saved).toBe(true)); s.close()
  const t = await Store.open('imp-1'); expect(live(t.data)).toEqual({ clients: 2, exercises: 6, sessions: 3 }); const copy = JSON.parse(JSON.stringify(t.backup())); expect(isImport(copy)).toBe(false); expect(() => t.restore(example())).toThrow(); const n = await Store.open('imp-2'); expect(n.restore(copy)).toBe(11); expect(live(n.data)).toEqual(live(t.data)); t.close(); n.close()
})
it('duży plik: 40 osób, 3200 wpisów, 600 nazw', () => {
  const g = ['DB', 'BB', 'Cable', 'Landmine', 'KB'], p = ['seated', 'standing', 'incline', 'half kneeling', 'SL', 'SA'], m = ['row', 'press', 'curl', 'squat', 'lunge', 'RDL', 'lateral raise', 'fly', 'calf raise', 'rotation'], names = g.flatMap((a) => p.flatMap((b) => m.flatMap((c) => [`${a} ${b} ${c}`, `${b} ${c} ${a} iso`])))
  const j = F(names.map((n) => E(n)), Array.from({ length: 40 }, (_, i) => ({ name: `Osoba ${i}`, workouts: Array.from({ length: 10 }, (_, k) => W(`#${k + 1}`, Array.from({ length: 8 }, (_, q) => T(names[(i * 80 + k * 8 + q) % names.length]!, { sets: [{ amount: 8, weight: 20 }] })))) })))
  const d = base(...names.slice(0, 200).map((n, i) => ex(`m${i}`, { name: n.toUpperCase() }))), t = performance.now(), b = load(d, j), ms = performance.now() - t
  console.log(`duży plik: ${Math.round(ms)} ms, nowe ćwiczenia: ${b.exercises}`); expect(b.sessions).toBe(400); expect(items(d)).toHaveLength(3200); expect(b.exercises).toBe(400); expect(ms).toBeLessThan(6000); expect(load(d, j).docs).toEqual([]); undo(d, b); expect(live(d)).toEqual({ clients: 0, exercises: 200, sessions: 0 })
})

it('zmyślone notatki przerobione według polecenia: w historii jest dokładnie to, co w notatkach', () => {
  // Notatki są w test/import/notatki-zmyslone.txt. Baza jest taka, jak u trenera: część ćwiczeń już ma.
  const d = base(ex('hb', { name: 'Hollow body', cat: 'core', measure: 'time', weight: 'none' }), ex('db', { name: 'DB bench press', weight: 'perHand' }), ex('ng', { name: 'Narrow grip pulldowns', cat: 'vpull' }), ex('iso', { name: 'Pull up iso hold', cat: 'vpull', measure: 'time', weight: 'none' }))
  const a = analyzeNow(d, read(notes)); expect(a.asks.map((u) => [u.name, u.ask!.name])).toEqual([['narow grip pulldowns', 'Narrow grip pulldowns']])
  load(d, notes, { answers: Object.fromEntries(a.asks.map((u) => [u.key, 'same' as const])) })
  const text = Object.values(d.sessions).sort((x, y) => x.startedAt - y.startedAt).map((s) => sessionText(s, true).replace(/^ok\. .*$/m, 'ok.')).join('\n---\n')
  expect(text).toMatchInlineSnapshot(`
    "#1 FBW
    ok.

    pre

    A1 kneeling hip cars: bez wyniku, cel 6 pow. / str.
    A2 Hollow body: bez wyniku, cel 30 s
       z planu: 2 wersja

    main

    A1 DB bench press: 12 kg na rękę × 12 pow. · 14 kg na rękę × 9 pow.
       z planu: RIR 1
    A2 sl rdl: bez wyniku, cel 6 pow. / str. · 16 kg

    B1 narow grip pulldowns: 22,7 kg × 12 pow.
       powtórzenia z planu
    B2 mb adductor squeeze: bez wyniku, cel 4 × 3 s
    ---
    #2 góra + plyo
    19.02.2026, z notatek

    pre

    A1 leaps in place 3 low 1 medium: bez wyniku, cel 20 s

    main

    A1 DB bench press: 14 kg na rękę × 10, 8 pow.

    B1 pull ups ecc: +5 kg × 5 pow.
       z planu: na pasie
       ciężar z planu
    B2 Pull up iso hold: bez wyniku, cel 20 s

    C1 cable row: 50 lbs × 10 pow.
       w notatkach: 50 lbs, chyba 9 albo 10; powtórzenia z planu
    ---
    #3 dół
    ok.

    main

    A1 sl rdl: 18 kg × 6, 6 pow. na stronę

    B1 hollow body: 10 pow."
  `)
  expect(visible(d).filter((e) => /bench|hollow|pulldown|iso/i.test(e.name)).map((e) => e.id).sort()).toEqual(['db', 'hb', 'iso', 'ng'])
})
