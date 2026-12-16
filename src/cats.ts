/** Partie: nazwa i miejsce w spektrum kolorów, jak w prototypie. */
export const CATS: Record<string, [string, number]> = {
  hpush: ['Hor push', 18], vpush: ['Ver push', 42], hpull: ['Hor pull', 64], vpull: ['Ver pull', 88], knee: ['Knee', 112],
  hip: ['Biodro', 134], dupa: ['Dupa', 154], ham: ['Hamstringi', 172], calf: ['Łydka', 190], add: ['Przywodziciel', 208],
  core: ['Core', 226], side: ['Zgięcie boczne', 244], rot: ['Rotacje', 264], bi: ['Biceps', 290], tri: ['Triceps', 312],
  plyo: ['Plyo', 335], mob: ['Rozgrzewka', 356],
}
export const hue = (c: string) => (CATS[c] ?? CATS.mob!)[1]
export const catName = (c: string) => (CATS[c] ?? CATS.mob!)[0]
