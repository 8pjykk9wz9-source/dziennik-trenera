import { describe, expect, it } from 'vitest'
import { compare, distance, fingerprint, Matcher, parse, type Verdict } from '../src/dopasuj'

const all = (want: Verdict[], pairs: [string, string][]) => { for (const [a, b] of pairs) for (const [x, y] of [[a, b], [b, a]] as const) it(`${x} ~ ${y}`, () => expect(want, compare(x, y).reason).toContain(compare(x, y).verdict)) }

describe('to samo: ten sam zapis inaczej', () => all(['same'], [
  ['SL RDL', 'sl rdl'], ['Single leg RDL', 'SL RDL'], ['single-leg rdl', 'SL  RDL'], ['Single arm row', 'SA row'], ['DB bench press', 'Dumbbell bench press'],
  ['BB back squat', 'Barbell back squat'], ['Push ups', 'Push up'], ['Push-up', 'pushups'], ['Pull ups', 'pull-up'], ['KB swing', 'Kettlebell swings'], ['Romanian deadlift', 'RDL'],
]))
describe('nigdy to samo ani literówka: różni się istotna cecha', () => all(['variant', 'different'], [
  ['SL RDL', 'RDL'], ['SA row', 'row'], ['SL RDL', 'SA RDL'], ['DB bench press', 'BB bench press'], ['DB row', 'KB row'], ['Left side plank', 'Right side plank'],
  ['Seated DB press', 'Standing DB press'], ['Seated leg curl', 'Lying leg curl'], ['Incline DB press', 'DB press'], ['Incline DB press', 'Decline DB press'],
  ['Iso squat hold', 'Ecc squat'], ['Squat', 'Tempo squat'], ['Wide grip pulldown', 'Narrow grip pulldown'], ['Neutral grip pull up', 'Pull up'], ['Long lever plank', 'Plank'], ['Long lever plank', 'Short lever plank'],
  ['Assisted pull up', 'Pull up'], ['Assisted pull up', 'Weighted pull up'], ['Band resisted push up', 'Assisted push up'], ['Goblet squat', 'Front squat'], ['Push up', 'Pull up'], ['Internal rotation', 'External rotation'],
  ['Hip abduction', 'Hip adduction'], ['Leg curl', 'Leg extension'], ['Leg press', 'Bench press'], ['Lateral raise', 'Front raise'], ['Plank', 'Side plank'],
]))
describe('pewne może być tylko to, co pewne', () => {
  it('literówka to najwyżej „prawdopodobnie”', () => { for (const [a, b] of [['Bench press', 'Bnech press'], ['Copenhagen plank', 'Copnehagen plank'], ['Hamstring curl', 'Hamstrng curl']] as const) expect(compare(a, b).verdict, a).toBe('likely') })
  it('inna liczba w nazwie to nie to samo', () => { for (const [a, b] of [['Row 45 stopni', 'Row 90 stopni'], ['Squat 3 sek', 'Squat 5 sek']] as const) expect(['variant', 'different']).toContain(compare(a, b).verdict) })
  it('ta sama nazwa z innym zapisem wyniku nie łączy się sama', () => {
    const base = { name: 'Plank', measure: 'reps', weight: 'none', perSide: false } as const
    for (const p of [{ measure: 'time' }, { weight: 'total' }, { perSide: true }] as const) expect(compare(base, { ...base, ...p })).toMatchObject({ verdict: 'likely', separate: true })
    expect(compare(base, base)).toMatchObject({ verdict: 'same', separate: false })
  })
  it('puste i niezrozumiałe nazwy nic nie udają', () => { for (const [a, b] of [['', ''], ['', 'Squat'], ['...', '!!!'], ['90', 'Squat']] as const) expect(['same', 'likely']).not.toContain(compare(a, b).verdict) })
})
it('dawna nazwa liczy się jak nazwa', () => expect(compare({ name: 'Wiosłowanie w podporze', aliases: ['Chest supported row'] }, 'chest supported rows').verdict).toBe('same'))
it('odcisk nie zależy od wielkości liter, myślników i skrótów', () => { expect(fingerprint('Single-Leg RDL')).toBe(fingerprint('sl rdl')); expect(fingerprint('SL RDL')).not.toBe(fingerprint('RDL')); expect(parse('SL DB RDL').attrs).toMatchObject({ limb: ['sl'], gear: ['db'] }) })
it('odległość liter przerywa na progu', () => { expect(distance('press', 'pres')).toBe(1); expect(distance('hoold', 'hold')).toBe(1); expect(distance('abc', 'xyzabc', 2)).toBeGreaterThan(2) })
it('indeks: znajduje, podmienia, usuwa i pomija wskazane', () => {
  const m = new Matcher([{ id: '1', name: 'SL RDL' }, { id: '2', name: 'RDL' }, { id: '3', name: 'Plank' }])
  expect(m.find('single leg rdl')[0]).toMatchObject({ verdict: 'same', entry: { id: '1' } })
  expect(m.find('single leg rdl', 5, 'likely').map((h) => h.entry.id)).toEqual(['1']); expect(m.find('SL RDL', 5, 'same', '1')).toEqual([])
  m.add({ id: '3', name: 'Dead bug' }); expect(m.find('Plank', 1, 'same')).toEqual([]); expect(m.find('dead bugs', 1, 'same')[0]!.entry.id).toBe('3')
  m.remove('1'); expect(m.find('SL RDL', 5, 'same')).toEqual([])
})
it('indeks daje to samo co porównanie parami', () => {
  const names = ['SL RDL', 'RDL', 'DB RDL', 'BB RDL', 'Bench press', 'DB bench press', 'Bench pres', 'Incline DB bench press', 'Plank', 'Side plank', 'Long lever plank', 'Push up', 'Pull up', 'Band pull up'], list = names.map((name, i) => ({ id: String(i), name })), m = new Matcher(list)
  for (const x of list) { const got = new Map(m.find(x, 99, 'variant', x.id).map((h) => [h.entry.id, h.verdict])); for (const y of list) if (y !== x) { const v = compare(x, y).verdict; expect(got.get(y.id) ?? 'different', `${x.name} ~ ${y.name}`).toBe(v) } }
})
