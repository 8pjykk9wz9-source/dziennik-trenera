import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import sample from '../docs/import/przyklad.json'
import prompt from '../docs/import/POLECENIE-DLA-CLAUDE.md?raw'
import notes from './import/notatki-zmyslone.json'
import { join, readAliases, separate, tidy, usage, visible } from '../src/baza'
import { analyzeNow, build, doubled, fates, isImport, namesakes, readImport, revert, times, willFill, type Built, type Choices, type FileWorkout, type ImportFile } from '../src/importer'
import { claim, forget, past, remember } from '../src/importy'
import { canon, editSet, fmtSets, lastSets, mainOf, nextLoad, progress, sessionText } from '../src/logic'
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
    expect(load(d, j).docs).toEqual([]); const more = F(j.exercises, [{ name: 'Ada', workouts: [W('#3', [T('SL RDL'), T('Hollow body')])] }]); const q = analyzeNow(d, read(more)).asks; expect(q.map((u) => u.name)).toEqual(['SL RDL']); expect(load(d, more, { answers: { [q[0]!.key]: 'same' } }).exercises).toBe(0); expect(visible(d)).toHaveLength(n.exercises! - 1); expect(live(d).sessions).toBe(n.sessions! + 1)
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

describe('poprawki po przeglądzie', () => {
  const old = (name: string, at: number, approx = false): Data['sessions'][string] => ({ id: `s${name}`, updatedAt: 1, clientId: 'k', planId: '', name, title: '', startedAt: at, endedAt: at + 3600e3, ...(approx && { approx }), cur: null, rest: null, watch: null, blocks: [] })
  const order = (list: [string, string?][], have: ReturnType<typeof old>[]) => { const w = list.map(([name, date]) => ({ name, title: '', date: date ?? '', approx: false, items: [] })) as FileWorkout[], t = times(w, have, NOW); return [...w.map((x, i) => ({ n: x.name, t: t[i]! })), ...have.map((s) => ({ n: `${s.name}!`, t: s.startedAt }))].sort((a, b) => a.t - b.t).map((x) => x.n) }
  const dec = (d: number, h = 18) => new Date(2026, 11, d, h).getTime()
  it('sam miesiąc albo rok: kolejność według numerów treningów, które już są', () => {
    for (const date of ['2026-12', '2026']) expect(order([['#19', date], ['#20', date]], [old('#21', dec(5))])).toEqual(['#19', '#20', '#21!'])
    expect(order([['#22', '2026-12']], [old('#21', dec(5))])).toEqual(['#21!', '#22']); expect(order([['#19', '2026-12'], ['#22', '2026-12']], [old('#18', dec(2)), old('#21', dec(5)), old('#23', dec(9))])).toEqual(['#18!', '#19', '#21!', '#22', '#23!'])
    expect(order([['#19', '2026-12']], [old('#20', dec(1, 7))])).toEqual(['#19', '#20!']); expect(order([['#19', '2026-11']], [old('#20', dec(5))])).toEqual(['#19', '#20!'])
  })
  it('bez numerów przybliżony trening staje przed pierwszym prawdziwym w tym czasie', () => {
    expect(order([['góra', '2026-12'], ['dół', '2026-12']], [old('Trening 1', dec(5)), old('Trening 2', dec(8))])).toEqual(['góra', 'dół', 'Trening 1!', 'Trening 2!']); expect(order([['#7', '2026-12']], [old('Trening 1', dec(5))])).toEqual(['#7', 'Trening 1!'])
    expect(order([['#19'], ['#20']], [old('#21', dec(5))])).toEqual(['#19', '#20', '#21!']); expect(order([['#1', '2026-05'], ['#2'], ['#3', '2026-12']], [old('#4', dec(5))])).toEqual(['#1', '#2', '#3', '#4!'])
  })
  it('osoba ze zmienionym imieniem: pytanie zamiast duplikatu', () => {
    const d = base(), j = one('A', {}); load(d, j); const c = Object.values(d.clients)[0]!, p = read(j).people[0]!; d.clients[c.id] = { ...c, name: 'Ada Kowalska' }; expect(namesakes(d, p).map((x) => x.id)).toEqual([c.id]); expect(load(d, j).docs).toEqual([]); expect(live(d).clients).toBe(1)
    const k = base(); k.clients.k = { id: 'k', updatedAt: 1, name: 'Ada', hue: 0, note: '' }; load(k, j); k.clients.k = { ...k.clients.k, name: 'Ada K' }; expect(namesakes(k, p).map((x) => x.id)).toEqual(['k'])
  })
  it('sam numer treningu nie robi z obcych osób „może ta sama”', () => {
    const who = (l: [string, number, number][], date?: string) => F([E('A')], l.map(([name, n, w]) => ({ name, workouts: Array.from({ length: n }, (_, i) => W(`#${i + 1}`, [T('A', { sets: [{ amount: 8, weight: w + i }] })], { date })) })))
    for (const date of [undefined, '2026-05']) {
      const d = base(), j = who([['Ola', 3, 60], ['Ada', 5, 30], ['Ewa', 2, 10]], date); load(d, j)
      expect(namesakes(d, read(who([['Iza', 4, 20]], date)).people[0]!)).toEqual([])
      for (const p of read(j).people) expect(namesakes(d, p).map((c) => c.name)).toEqual([p.name])
    }
  })
  it('dwie osoby z pliku nie trafią do jednej: ich treningi by się zastąpiły', () => {
    const w = (a: number) => [W('#1', [T('A', { sets: [{ amount: a }] })])], d = base(), a = analyzeNow(d, read(F([E('A')], [{ name: 'Ola', workouts: w(8) }, { name: 'Ola K', workouts: w(9) }])))
    d.clients.k = { id: 'k', updatedAt: 1, name: 'Ola', hue: 0, note: '' }
    expect(doubled(['k', 'k'])).toEqual([0, 1]); expect(doubled(['new', 'new'])).toEqual([]); expect(doubled(['k', 'new', null, null])).toEqual([])
    expect(() => build(d, a, { answers: {}, people: ['k', 'k'], twins: false }, NOW)).toThrow(/Ola, Ola K/); expect(build(d, a, { answers: {}, people: ['k', 'new'], twins: false }, NOW).sessions).toBe(2)
  })
  it('znaki, których baza w chmurze nie przyjmie, znikają, a za długie pola są błędem', () => {
    const r = readImport(F([E('Bench\u0000 press \ud83d', { aliases: ['wyc\u0001isk \udc00'], clientDescription: 'Opis 💪' })], [{ name: 'A\u0000da', workouts: [W('#1', [T('Bench press', { remark: 'ok\u0000' })])] }]), NOW); expect(r.errors).toEqual([]); expect(r.file!.exercises[0]).toMatchObject({ name: 'Bench press', aliases: ['wycisk'], how: 'Opis 💪' }); expect(JSON.stringify(r.file)).not.toMatch(/\\u0000|\\ud/i)
    expect(errs(F([E('A', { aliases: ['x'.repeat(121)] })]))[0]).toMatch(/za długa/); expect(errs(F([E('A', { aliases: Array.from({ length: 51 }, (_, i) => `a${i}`) })]))[0]).toMatch(/najwyżej 50/)
  })
  it('trening większy, niż przyjmie chmura, nie zostaje zapisany', () => { const d = base(), f = read(F([E('A')], [{ name: 'Ada', workouts: [W('#1', Array.from({ length: 1200 }, () => T('A', { remark: 'x'.repeat(1000) })))] }])); expect(() => build(d, analyzeNow(d, f), { answers: {}, people: ['new'], twins: false }, NOW)).toThrow(/Ada › #1.*za duż/) })
  it('bardzo długi tekst nie wiesza sprawdzania', () => { const t = performance.now(), n = 200000; for (const p of [{ remark: 'a'.repeat(n) }, { remark: '1 '.repeat(n) }, { planned: { weight: `1${' '.repeat(n)}x` } }, { ['x'.repeat(n)]: 1 }]) { const e = errs(one('A', {}, p)); expect(e.length).toBeGreaterThan(0); expect(e.join().length).toBeLessThan(2000) } expect(performance.now() - t).toBeLessThan(500) })
  it('czas powtórzenia z planu jest oznaczony, a zapisane zero przy ciężarze dodanym zostaje zerem', () => {
    const d = base(); load(d, F([E('Hold', { measure: 'repsTime', weight: 'none' }), E('Dip', { weight: 'added' }), E('B')], [{ name: 'Ada', workouts: [W('#1', [T('Hold', { planned: { amount: 4, seconds: 3 }, sets: [{ amount: 4 }] }), T('Hold', { sets: [{ amount: 4, seconds: 5 }] }), T('Dip', { planned: { weight: 10 }, sets: [{ amount: 5, weight: 0 }] }), T('B', { sets: [{ amount: 5, weight: 0 }] })])] }]))
    const [a, b, c, e] = items(d); expect(a!.comment).toBe('czas powtórzenia z planu'); expect(b!.comment).toBe(undefined); expect(c!.sets[0]!.weight).toBe(0); expect(e!.sets[0]!.weight).toBe(null)
  })
  it('wynik uzupełniony z planu nie jest dowodem na większy ciężar, dopóki trener go nie poprawi', () => {
    for (const [set, up] of [[{ weight: 60 }, false], [{ amount: 6 }, false], [{ amount: 6, weight: 60 }, true]] as const) {
      const d = base(); load(d, F([E('A')], [{ name: 'Ada', workouts: [W('#1', [T('A', { planned: { sets: 2, amount: 6, weight: 60 }, sets: [set, set] })])] }])); const s = Object.values(d.sessions)[0]!, t = items(d)[0]!, e = d.exercises[t.exId]!, hint = () => nextLoad(d, s.clientId, { exId: e.id, amount: { min: 6, max: 6 }, load: null, note: '' }, e)
      expect(!!hint(), JSON.stringify(set)).toBe(up); expect(lastSets(d, s.clientId, e.id, e).map((x) => [x.weight, x.amount])).toEqual([[60, 6], [60, 6]])
      const copy = mergeDocs('sessions', JSON.parse(JSON.stringify(s)), { ...s, updatedAt: 0 }) as typeof s; expect(copy.blocks[0]!.items[0]!.sets.map((x) => !!x.est)).toEqual([!up, !up])
      d.sessions[s.id] = t.sets.reduce((x, q) => editSet(x, t.id, q.id, { amount: 6 }), s); expect(hint()).toMatchObject({ to: 62.5 })
    }
  })
  it('cofnięcie drugiego, a potem pierwszego importu niczego nie zostawia', () => {
    const d = base(), f = (n: string, w: string) => F([E(n)], [{ name: 'Ada', workouts: [W(w, [T(n, { sets: [{ amount: 8 }] })])] }]), x = load(d, f('Zorbacle press', '#1')), j = f('Zorbacel press', '#2'), a = analyzeNow(d, read(j)); expect(a.asks).toHaveLength(1)
    const y = load(d, j, { answers: { [a.asks[0]!.key]: 'diff' } }); undo(d, y); undo(d, x); expect(live(d)).toEqual({ clients: 0, exercises: 0, sessions: 0 })
  })
  it('ćwiczenie z importu, któremu trener zmienił nazwę na inną: pytanie, nie ciche dołączenie', () => {
    const d = base(), j = one('Bench press', {}); load(d, j); const e = Object.values(d.exercises)[0]!; d.exercises[e.id] = { ...e, name: 'Incline bench press' }; const two = F(j.exercises, [{ name: 'Ada', workouts: [W('#2', [T('Bench press')])] }]), a = analyzeNow(d, read(two))
    expect(a.asks.map((u) => [u.name, u.ask!.to])).toEqual([['Bench press', e.id]]); expect(a.asks[0]!.ask!.reason).toMatch(/zmieni/)
    const same = structuredClone(d); load(same, two, { answers: { [a.asks[0]!.key]: 'same' } }); expect(visible(same)).toHaveLength(1); expect(analyzeNow(same, read(two)).asks).toEqual([])
    load(d, two); const y = Object.values(d.sessions).find((s) => s.name === '#2')!.blocks[0]!.items[0]!.exId; expect(y).not.toBe(e.id); expect(d.exercises[y]!.name).toBe('Bench press'); expect(load(d, two).docs).toEqual([])
    const own = structuredClone(d); own.exercises = { [e.id]: d.exercises[e.id]!, n: ex('n', { name: 'Bench press' }) }; expect(analyzeNow(own, read(two)).units.map((u) => [u.id, !!u.ask])).toEqual([['n', false]])
  })
  it('podgląd mówi, które puste pola istniejących ćwiczeń uzupełni', () => {
    const d = base(ex('m', { name: 'SL RDL', how: 'Mój' })), a = analyzeNow(d, read(one('Single leg rdl', { clientDescription: 'Z pliku', clientName: 'Martwy ciąg', video: 'example.com/film' }))); expect(willFill(d, a, {})).toEqual([{ id: 'm', fields: ['shown', 'video'] }])
    const t = base(ex('m', { name: 'Pendlay row' })), q = analyzeNow(t, read(one('Pendley row', { clientName: 'Wiosło' }))), k = q.asks[0]!.key; expect(willFill(t, q, {})).toEqual([]); expect(willFill(t, q, { [k]: 'same' })).toEqual([{ id: 'm', fields: ['shown'] }])
  })
  it('wczytanie na miejsce usuniętego treningu zachowuje to, czego nie ma w pliku', () => {
    const d = base(), j = one('A', {}, { remark: 'z pliku' }); load(d, j); const s = structuredClone(Object.values(d.sessions)[0]!), t = s.blocks[0]!.items[0]!, c = d.clients[s.clientId]!
    t.sets[0]!.amount = 7; t.sets.push({ id: 'own', amount: 3, weight: 90, at: 5, by: 'trener' }); t.comment = 'moje'; s.check = { at: 1, ok: true, pains: [] }; d.sessions[s.id] = { ...s, deleted: true }; d.clients[c.id] = { ...c, deleted: true, link: { k: 'klucz', at: 3 }, note: 'ważne', injuries: [{ id: 'i', text: 'bark', since: 0, status: 'active', changed: 0, at: 0 }] }
    load(d, j); const x = d.sessions[s.id]!, y = x.blocks[0]!.items[0]!; expect(x.deleted).toBeFalsy(); expect(y.sets.map((q) => q.amount)).toEqual([7, 3]); expect(y.comment).toBe('z pliku; moje'); expect(x.check).toBeTruthy(); expect(d.clients[c.id]).toMatchObject({ note: 'ważne', link: { k: 'klucz' }, injuries: [{ text: 'bark' }] }); expect(d.clients[c.id]!.deleted).toBeFalsy()
  })
  it('po cofnięciu poprawiony plik zastępuje poprzedni, bez podwójnych serii', () => { const d = base(), b = load(d, one('A', {}, { sets: [{ amount: 8, weight: 60 }] })); undo(d, b); load(d, one('A', {}, { sets: [{ amount: 8, weight: 65 }] })); expect(items(d)[0]!.sets.map((s) => s.weight)).toEqual([65]) })
})
it('dawne nazwy z przecinkiem nie rozpadają się przy zapisie ustawień', () => {
  const old = ['DB press, seated', 'wyciskanie', 'a, b, c']; expect(readAliases(old, old.join(', '))).toBe(old); expect(readAliases(old, 'DB press, seated, wyciskanie, a, b, c, nowa')).toEqual([...old, 'nowa']); expect(readAliases(old, 'nowa,DB press,  seated')).toEqual(['nowa', 'DB press, seated']); expect(readAliases(old, 'DB press, wyciskanie')).toEqual(['DB press', 'wyciskanie']); expect(readAliases([], ' x ,, y ')).toEqual(['x', 'y'])
})
it('zapamiętane importy należą do konta', () => {
  const m = new Map<string, string>(), kv = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }, u = (at: number) => ({ at, text: '', clients: [], sessions: [], exercises: [], fills: [], diffs: [] })
  remember(kv, u(1), null); expect(past(kv, null).map((x) => x.at)).toEqual([1]); expect(past(kv, 'ola').map((x) => x.at)).toEqual([1]) // zalogowanie przejmuje dane z telefonu, więc i import
  remember(kv, u(2), 'ola'); claim(kv, 'ola'); expect(past(kv, null)).toEqual([]); expect(past(kv, 'jan')).toEqual([]); remember(kv, u(3), 'jan'); forget(kv, 3); expect(past(kv, 'ola').map((x) => x.at)).toEqual([1, 2])
})
