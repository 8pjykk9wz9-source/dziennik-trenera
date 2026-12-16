import type { Data, Exercise, Plan } from '../src/types'
export const ex = (id: string, p: Partial<Exercise> = {}): Exercise => ({
  id, updatedAt: 1, name: id, aliases: [], cat: 'hpush', measure: 'reps', weight: 'total', unit: 'kg', step: 2.5, perSide: false, rir: false, ...p,
})
export const plan = (): Plan => ({
  id: 'p', updatedAt: 1, name: '#1', title: '', order: 1, blocks: [
    { section: 'main', sets: { min: 2, max: 2 }, rest: 90, items: [
      { exId: 'a', amount: { min: 8, max: 12 }, load: { min: 70, max: 72.5 }, note: '' },
      { exId: 'b', amount: { min: 6, max: 6 }, load: null, note: '' },
    ] },
    { section: 'main', sets: { min: 1, max: 1 }, rest: 60, items: [{ exId: 'c', amount: { min: 30, max: 30 }, load: null, note: '' }] },
  ],
})
export const data = (): Data => ({
  clients: { k: { id: 'k', updatedAt: 1, name: 'Test', hue: 0, note: '' } },
  exercises: { a: ex('a'), b: ex('b'), c: ex('c', { measure: 'time', weight: 'none' }) },
  plans: { p: plan() }, sessions: {},
})
