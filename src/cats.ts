import type { Exercise } from './types'

/** Partie na start: nazwa i miejsce w spektrum kolorów, jak w prototypie. */
export const CATS: Record<string, [string, number]> = {
  hpush: ['Hor push', 18], vpush: ['Ver push', 42], hpull: ['Hor pull', 64], vpull: ['Ver pull', 88], knee: ['Knee', 112],
  hip: ['Biodro', 134], dupa: ['Dupa', 154], ham: ['Hamstringi', 172], calf: ['Łydka', 190], add: ['Przywodziciel', 208],
  core: ['Core', 226], side: ['Zgięcie boczne', 244], rot: ['Rotacje', 264], bi: ['Biceps', 290], tri: ['Triceps', 312],
  plyo: ['Plyo', 335], mob: ['Rozgrzewka', 356],
}
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pl')
/** Partia dodana przez trenera jest zapisana przy ćwiczeniu po prostu jako nazwa. Kolor wynika z nazwy. */
export const catName = (c: string) => CATS[c]?.[0] ?? c
export const hue = (c: string) => CATS[c]?.[1] ?? [...c].reduce((a, x) => (a * 31 + x.codePointAt(0)!) % 360, 7)

/** Partie do wyboru: startowe i własne. Startowa znika, gdy trener zmienił jej nazwę. */
export function catList(all: Exercise[]): string[] {
  const used = new Set(all.filter((e) => !e.deleted).map((e) => e.cat)), renamed = new Set(all.flatMap((e) => e.wasCats ?? []))
  const own = [...used].filter((c) => !CATS[c]).sort((a, b) => a.localeCompare(b, 'pl'))
  return [...Object.keys(CATS).filter((c) => used.has(c) || !renamed.has(c)), ...own]
}
/** Zamienia wpisaną nazwę na partię. Istniejąca wraca bez względu na wielkość liter, więc nie powstają dublety. */
export function toCat(all: Exercise[], name: string): string {
  const n = norm(name), clean = name.trim().replace(/\s+/g, ' ')
  // Wielka litera odróżnia własną nazwę od kluczy partii startowych.
  return [...catList(all), ...Object.keys(CATS)].find((c) => norm(catName(c)) === n) ?? clean.charAt(0).toLocaleUpperCase('pl') + clean.slice(1)
}
/** Ćwiczenia po zmianie nazwy partii. Nazwa, która już istnieje, łączy obie partie. */
export const moveCat = (all: Exercise[], from: string, to: string): Exercise[] =>
  from === to ? [] : all.filter((e) => e.cat === from).map((e) => ({ ...e, cat: to, wasCats: [...new Set([...(e.wasCats ?? []), from])].filter((c) => c !== to) }))
