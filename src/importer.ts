/* Import notatek z pliku, który przygotowało AI. Czysty kod: sprawdza plik, rozpoznaje ćwiczenia i osoby, zwraca dokumenty do zapisania.
 * Format opisuje docs/import/POLECENIE-DLA-CLAUDE.md. Zasady:
 * - Plik zna tylko nazwy. Id wylicza aplikacja, zawsze tak samo, więc drugie wczytanie niczego nie dubluje.
 * - Samo dzieje się tylko to, co pewne (werdykt „same” z dopasuj.ts). O resztę pytamy, a bez odpowiedzi powstaje osobne ćwiczenie do rozstrzygnięcia w „Porządku”.
 * - Ta sama nazwa, inny zapis wyniku (np. czas zamiast powtórzeń): osobny dokument połączony z tamtym (into). Na liście jest jedno, a wyniki nigdy nie trafiają do wspólnego szeregu.
 * - To, czego nie było w notatkach, a dopisaliśmy z planu, ma w serii znacznik est i uwagę.
 * - Niczego nie nadpisujemy: ćwiczenie trenera dostaje najwyżej to, co ma puste, a trening, który już jest, zostaje bez zmian. */
import { differ, join, matcher, separate, type Entry } from './baza'
import { toCat } from './cats'
import { compare, parse, recording, type Matcher } from './dopasuj'
import { alive, canon, comparable, configOf, mainOf, norm, videoUrl } from './logic'
import { hash, plainText, print, reopen, TOO_BIG, weigh } from './skrot'
import type { Block, Client, Col, Data, Doc, ExConfig, Exercise, Measure, Range, Session, SessionItem, SetRec, WeightKind } from './types'

export const IMPORT_APP = 'dziennik-trenera-import'
export const isImport = (json: unknown) => (json as { app?: unknown } | null)?.app === IMPORT_APP

type Rec = Pick<ExConfig, 'measure' | 'weight' | 'unit' | 'perSide'>
export interface FileExercise extends Rec { name: string; aliases: string[]; category: string; shown?: string; how?: string; video?: string }
export interface FileSet { amount: number | null; weight: number | null; secs?: number }
export interface FileItem extends Rec { name: string; ex: FileExercise; section: string; group: string; sets: Range | null; amount: Range | null; secs?: number; load: Range | null; rest: number; note: string; done: FileSet[]; remark: string }
export interface FileWorkout { name: string; title: string; date: string; approx: boolean; items: FileItem[] }
export interface FilePerson { name: string; workouts: FileWorkout[] }
export interface ImportFile { exercises: FileExercise[]; people: FilePerson[] }
/** where: miejsce w pliku, np. „Ada › #3 › SL RDL”. */
export interface Problem { where: string; text: string }

const DAY = 86400000
/** Nazwa do porównań: bez wielkości liter, polskich znaków, interpunkcji i podwójnych spacji. */
export const keyOf = (s: string) => norm(s).replace(/[^\p{L}\p{N}+%/]+/gu, ' ').trim()

/* ---- sprawdzenie pliku ---- */
const MEASURES: Measure[] = ['reps', 'time', 'repsTime', 'distance'], WEIGHTS: WeightKind[] = ['none', 'total', 'perHand', 'added'], UNITS = ['kg', 'lbs'] as const
const HEALTH = /\b(kontuzj|uraz|operacj|zabieg|rehabilit|diagnoz|przepuklin|dyskopat|bol(i|a|u|em|ow|esn\w*)?\b|zapaleni|zlaman|skrecon|chorob|chory|chora|leki\b|ciaz|lekarz|fizjoterap|injur|pain|surgery|kluje|kluj[ea]|klucie|ciagnie (w|mnie)|naciagniet|naderwan|zerwan)/
const PRIVATE = /[^\s@]+@[^\s@]+\.[a-z]{2,}|(?:\+?\d[ -]?){9,}/i
type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** Zakres: 8, "8-12" albo "52,5". undefined: nie da się odczytać. */
function rangeOf(v: unknown): Range | null | undefined {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'string' && v.length > 40) return undefined
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? { min: v, max: v } : undefined
  const m = typeof v === 'string' ? /^\s*(\d+(?:[.,]\d+)?)\s*(?:[-–]\s*(\d+(?:[.,]\d+)?))?\s*$/.exec(v) : null
  if (!m) return undefined
  const min = Number(m[1]!.replace(',', '.')), max = m[2] ? Number(m[2].replace(',', '.')) : min
  return min <= max ? { min, max } : undefined
}
/** Dzień, miesiąc albo rok jako przedział. null: nie ma takiej daty. */
export function dateSpan(s: string): { lo: number; hi: number; day: boolean } | null {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(s)
  if (!m) return null
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) : 0, d = m[3] ? Number(m[3]) : 0
  if (y < 1990 || mo > 12 || (m[2] && !mo) || (m[3] && !d)) return null
  if (d) { const t = new Date(y, mo - 1, d, 12); return t.getMonth() === mo - 1 ? { lo: t.getTime(), hi: t.getTime(), day: true } : null }
  return { lo: new Date(y, mo ? mo - 1 : 0, 1, 12).getTime(), hi: new Date(mo ? y : y + 1, mo, 0, 12).getTime(), day: false }
}

/** Kawałek wartości do komunikatu. */
const bit = (v: unknown) => { const t = String(v); return t.length > 60 ? `${t.slice(0, 60)}…` : t }
/** Sprawdza cały plik i zbiera wszystkie błędy naraz, żeby AI mogło je poprawić za jednym razem. Przy błędach nie zwraca pliku. */
export function readImport(json: unknown, now: number): { file: ImportFile | null; errors: Problem[]; warns: Problem[] } {
  const errors: Problem[] = [], warns: Problem[] = [], bad = (where: string, text: string) => { errors.push({ where, text }) }, fail = () => ({ file: null, errors, warns })
  if (!isObj(json) || json.app !== IMPORT_APP) { bad('Plik', 'To nie jest plik importu notatek.'); return fail() }
  if (json.version !== 1) { bad('Plik', `Ta aplikacja czyta pliki w wersji 1, a ten ma: ${bit(json.version ?? 'brak')}.`); return fail() }
  /** Nieznane pole to zwykle pomyłka w nazwie, a wtedy po cichu zginąłby wynik. */
  const only = (o: Obj, where: string, keys: string) => {
    const ok = keys.split(' ')
    for (const k of Object.keys(o)) if (!ok.includes(k)) bad(where, /injur|kontuz|health|zdrow|pain/i.test(k) ? `Pole „${bit(k)}”: plik nie przyjmuje informacji o zdrowiu. Usuń je, a trener wpisze je sam na stronie osoby.` : `Nieznane pole „${bit(k)}”. Możliwe pola: ${ok.join(', ')}.`)
  }
  const text = (o: Obj, k: string, where: string, max: number, need = false): string => {
    const v = o[k]
    if (v === undefined || v === null || v === '') { if (need) bad(where, `Brakuje pola „${k}”.`); return '' }
    if (typeof v !== 'string') { bad(where, `Pole „${k}” musi być tekstem.`); return '' }
    const t = plainText(v).trim().replace(/[ \t]+/g, ' ')
    if (!t && need) bad(where, `Pole „${k}” jest puste.`)
    if (t.length > max) bad(where, `Pole „${k}” jest za długie: ${t.length} znaków, a może mieć ${max}.`)
    return t.slice(0, max) // dalsze sprawdzanie długiego tekstu mogłoby zatrzymać ekran
  }
  const flag = (o: Obj, k: string, where: string) => { if (o[k] !== undefined && typeof o[k] !== 'boolean') bad(where, `Pole „${k}” musi mieć wartość true albo false.`); return o[k] === true }
  const pick = <T extends string>(o: Obj, k: string, where: string, list: readonly T[], or: T | null): T => {
    const v = o[k]
    if (v === undefined && or !== null) return or
    if (list.includes(v as T)) return v as T
    bad(where, `Pole „${k}” ma wartość „${bit(v ?? 'brak')}”. Możliwe: ${list.join(', ')}.`); return list[0]!
  }
  const range = (o: Obj, k: string, where: string, max: number): Range | null => {
    const r = rangeOf(o[k])
    if (r === undefined || (r && r.max > max)) { bad(where, `Pole „${k}”: „${bit(o[k])}” to nie liczba ani zakres, np. 8 albo "8-12"${r ? ` (najwyżej ${max})` : ''}. Resztę wpisz w „note”.`); return null }
    return r
  }
  const number = (o: Obj, k: string, where: string, max: number, min = 0): number | null => {
    const v = o[k]
    if (v === undefined || v === null) return null
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) { bad(where, `Pole „${k}”: „${bit(v)}” to nie liczba od ${min} do ${max}.`); return null }
    return v
  }
  const list = (o: Obj, k: string, where: string, need = true): Obj[] => {
    const v = o[k]
    if (v === undefined && !need) return []
    if (!Array.isArray(v)) { bad(where, `Brakuje listy „${k}”.`); return [] }
    return v.filter((x, i): x is Obj => isObj(x) || (bad(where, `Pozycja ${i + 1} na liście „${k}” jest uszkodzona.`), false))
  }
  const watch = (where: string, t: string) => { const n = norm(t); if (HEALTH.test(n)) warns.push({ where, text: `Wygląda na informację o zdrowiu: „${t.slice(0, 80)}”. Lepiej wpisać ją przy kontuzjach tej osoby.` }); if (PRIVATE.test(t)) warns.push({ where, text: 'Jest tu telefon albo e-mail.' }) }

  only(json, 'Plik', 'app version exercises clients')
  const exercises: FileExercise[] = [], byName = new Map<string, FileExercise>()
  list(json, 'exercises', 'Plik').forEach((o, i) => {
    const name = text(o, 'name', `Ćwiczenie nr ${i + 1}`, 120, true), where = `Ćwiczenie „${name || i + 1}”`
    only(o, where, 'name aliases category measure weight unit perSide clientName clientDescription video')
    if (o.aliases !== undefined && (!Array.isArray(o.aliases) || o.aliases.some((a) => typeof a !== 'string'))) bad(where, 'Pole „aliases” musi być listą nazw.')
    const other = Array.isArray(o.aliases) ? o.aliases.filter((a): a is string => typeof a === 'string').map((a) => plainText(a).trim()).filter(Boolean) : []
    if (other.length > 50) bad(where, `Za dużo innych nazw: ${other.length}, a może być najwyżej 50.`)
    for (const a of other.slice(0, 50)) if (a.length > 120) bad(where, `Inna nazwa „${bit(a)}” jest za długa: ${a.length} znaków, a może mieć 120.`)
    const raw = typeof o.video === 'string' ? o.video.trim() : '', video = videoUrl(raw)
    if (o.video !== undefined && o.video !== null && o.video !== '' && !video) warns.push({ where, text: 'Link do filmu nie działa i zostanie pominięty.' })
    const shown = text(o, 'clientName', where, 80), how = text(o, 'clientDescription', where, 600), weight = pick(o, 'weight', where, WEIGHTS, null)
    const e: FileExercise = { name, category: text(o, 'category', where, 40), aliases: other.slice(0, 50).map((a) => a.slice(0, 120)),
      measure: pick(o, 'measure', where, MEASURES, null), weight, unit: pick(o, 'unit', where, UNITS, 'kg'), perSide: flag(o, 'perSide', where), ...(shown && { shown }), ...(how && { how }), ...(video && { video }) }
    if (name && !keyOf(name)) return bad(where, 'Nazwa nie zawiera żadnej litery ani cyfry.')
    for (const n of [name, ...e.aliases]) {
      const k = keyOf(n), had = byName.get(k)
      if (!k) continue
      if (had && had !== e) bad(where, `Nazwa „${n}” jest już przy ćwiczeniu „${had.name}”. Każda nazwa może być tylko w jednym miejscu.`)
      else byName.set(k, e)
    }
    exercises.push(e)
  })

  const people: FilePerson[] = [], names = new Set<string>()
  list(json, 'clients', 'Plik', false).forEach((o, i) => {
    const name = text(o, 'name', `Osoba nr ${i + 1}`, 60, true), who = name || `Osoba nr ${i + 1}`
    only(o, who, 'name workouts')
    if (PRIVATE.test(name)) warns.push({ where: who, text: 'W imieniu jest telefon albo e-mail.' })
    if (names.has(keyOf(name))) bad(who, 'Ta osoba jest w pliku dwa razy. Połącz jej treningi, a jeśli to dwie osoby, dopisz inicjał.')
    names.add(keyOf(name))
    const workouts = list(o, 'workouts', who).map((w, j): FileWorkout => {
      const wn = text(w, 'name', `${who} › trening ${j + 1}`, 40, true), at = `${who} › ${wn || `trening ${j + 1}`}`
      only(w, at, 'name title date approx exercises')
      const date = text(w, 'date', at, 10), span = date ? dateSpan(date) : null
      if (date && !span) bad(at, `Data „${date}” jest niepoprawna. Możliwe zapisy: 2026-05-14, 2026-05 albo 2026. Gdy jej nie znasz, pomiń to pole.`)
      if (span && span.lo > now + DAY) bad(at, `Data „${date}” jest z przyszłości.`)
      const items = list(w, 'exercises', at).flatMap((x, q): FileItem[] => {
        const en = text(x, 'name', `${at} › ćwiczenie ${q + 1}`, 120, true), here = `${at} › ${en || `ćwiczenie ${q + 1}`}`
        only(x, here, 'name section group planned sets remark measure weight unit perSide')
        const ex = byName.get(keyOf(en))
        if (!en) return []
        if (!ex) { bad(here, 'Tego ćwiczenia nie ma na liście „exercises”. Dopisz je tam albo dodaj tę nazwę do „aliases”.'); return [] }
        const rec: Rec = { measure: pick(x, 'measure', here, MEASURES, ex.measure), weight: pick(x, 'weight', here, WEIGHTS, ex.weight), unit: pick(x, 'unit', here, UNITS, ex.unit), perSide: x.perSide === undefined ? ex.perSide : flag(x, 'perSide', here) }
        if (x.planned !== undefined && !isObj(x.planned)) bad(here, 'Pole „planned” musi być obiektem.')
        const p = isObj(x.planned) ? x.planned : {}, cel = `${here} › planned`
        only(p, cel, 'sets amount seconds weight rest note')
        const load = range(p, 'weight', cel, 2000), secs = number(p, 'seconds', cel, 36000)
        if (load && rec.weight === 'none') bad(cel, 'Jest ciężar, a ćwiczenie opisano jako „weight”: "none".')
        if (secs !== null && rec.measure !== 'repsTime') bad(cel, 'Pole „seconds” służy tylko do „measure”: "repsTime". Przy ćwiczeniu na czas sekundy wpisz w „amount”.')
        const amount = range(p, 'amount', cel, 36000), sets = range(p, 'sets', cel, 30)
        if (sets && (sets.min < 1 || !Number.isInteger(sets.min) || !Number.isInteger(sets.max))) bad(cel, 'Liczba serii musi być całkowita i większa od zera.')
        const done = list(x, 'sets', here, false).map((s, k): FileSet => {
          const seria = `${here} › seria ${k + 1}`
          only(s, seria, 'amount weight seconds')
          const a = number(s, 'amount', seria, 36000), kg = number(s, 'weight', seria, 2000), sec = number(s, 'seconds', seria, 36000)
          if (a === 0) bad(seria, 'Zero powtórzeń. Niewykonanej serii nie wpisuj, a powód dodaj w „remark”.')
          if (a === null && kg === null) bad(seria, 'Seria nie ma ani liczby, ani ciężaru. Gdy wyniku nie zanotowano, usuń ją.')
          if (kg !== null && rec.weight === 'none') bad(seria, 'Jest ciężar, a ćwiczenie opisano jako „weight”: "none".')
          if (sec !== null && rec.measure !== 'repsTime') bad(seria, 'Pole „seconds” służy tylko do „measure”: "repsTime". Przy ćwiczeniu na czas sekundy wpisz w „amount”.')
          if (rec.measure === 'repsTime' && a !== null && sec === null && secs === null) bad(seria, 'Brakuje „seconds”, czyli czasu jednego powtórzenia.')
          return { amount: a, weight: kg, ...(sec !== null && { secs: sec }) }
        })
        const note = text(p, 'note', cel, 600), remark = text(x, 'remark', here, 1000)
        watch(here, note); watch(here, remark)
        return [{ ...rec, name: en, ex, section: text(x, 'section', here, 20) || 'main', group: text(x, 'group', here, 10), sets, amount, ...(secs !== null && { secs }), load, rest: number(p, 'rest', cel, 3600) ?? 0, note, done, remark }]
      })
      if (Array.isArray(w.exercises) && !w.exercises.length) bad(at, 'Trening nie ma żadnego ćwiczenia.')
      return { name: wn, title: text(w, 'title', at, 120), date, approx: flag(w, 'approx', at), items }
    })
    let last = 0
    for (const w of workouts) { const s = w.date ? dateSpan(w.date) : null; if (s && s.hi < last) { warns.push({ where: `${who} › ${w.name}`, text: `Data ${w.date} jest wcześniejsza niż przy poprzednim treningu.` }); break } if (s) last = s.lo }
    if (workouts.length && !workouts.some((w) => w.date)) warns.push({ where: who, text: 'Brak dat. Treningi ułożę po kolei, co tydzień, z dopiskiem „ok.”.' })
    people.push({ name, workouts })
  })
  if (!errors.length && !exercises.length && !people.length) bad('Plik', 'Plik jest pusty.')
  return errors.length ? fail() : { file: { exercises, people }, errors, warns }
}

/* ---- rozpoznawanie ćwiczeń ---- */
/** Jedna nazwa z jednym sposobem zapisu wyniku. id: dokąd trafiają treningi. doc: nowe ćwiczenie. into: samo połączone, bo różni się tylko zapis wyniku.
 *  ask: pytanie, czy to samo. alias: nazwa, którą plik podaje jako inną nazwę ćwiczenia, a sama z siebie nie jest pewna. */
export interface Unit { key: string; f: FileExercise; rec: Rec; name: string; n: number; id: string; doc?: Exercise; into?: string; alias?: boolean; ask?: { to: string; name: string; reason: string } }
export interface Analysis { file: ImportFile; units: Unit[]; asks: Unit[]; of: Map<FileItem, Unit> }
const recKey = (r: Rec) => [r.measure, r.weight, r.weight === 'none' ? '' : r.unit, r.perSide ? 's' : ''].join('|')
const recOf = (r: Rec): Rec => ({ measure: r.measure, weight: r.weight, unit: r.unit, perSide: r.perSide })
const stepOf = (r: Rec) => (r.weight !== 'none' && r.unit === 'lbs' ? 5 : r.weight === 'perHand' ? 1 : 2.5)
const entryOf = (e: Exercise): Entry => ({ id: e.id, e, name: e.name, aliases: e.aliases, measure: e.measure, weight: e.weight, unit: e.weight === 'none' ? undefined : e.unit, perSide: e.perSide })
const NO_CAT = 'Do ustalenia'

/** Rozpoznaje ćwiczenia z pliku. Oddaje postęp (0–1), żeby ekran nie stanął przy dużym pliku. */
export function* analyze(data: Data, file: ImportFile): Generator<number, Analysis> {
  const units = new Map<string, Unit>(), of = new Map<FileItem, Unit>(), sure = new Map<string, boolean>()
  const unit = (f: FileExercise, raw: string, rec: Rec): Unit => {
    const k = `${f.name}\n${raw}`
    // Alias z pliku to tylko zdanie AI. Pewny jest wtedy, gdy sami widzimy to samo; inaczej jest osobną nazwą i zapytamy.
    if (!sure.has(k)) sure.set(k, keyOf(raw) === keyOf(f.name) || compare(raw, f.name).verdict === 'same')
    const main = sure.get(k)!, name = main ? f.name : raw, key = `${keyOf(name)}|${recKey(rec)}`
    let u = units.get(key)
    if (!u) units.set(key, u = { key, f, rec: recOf(rec), name, n: 0, id: `imp-e-${hash(key)}`, ...(!main && { alias: true }) })
    return u
  }
  const used = new Set<FileExercise>()
  for (const p of file.people) for (const w of p.workouts) for (const t of w.items) { const u = unit(t.ex, t.name, t); u.n++; of.set(t, u); used.add(t.ex) }
  for (const f of file.exercises) if (!used.has(f)) unit(f, f.name, f)
  // Nazwa z aliasu potrzebuje ćwiczenia głównego, o które pytamy.
  for (const u of [...units.values()]) if (u.alias) unit(u.f, u.f.name, u.f)
  yield 0

  const m: Matcher<Entry> = matcher(data), fresh = new Map<string, Exercise>(), root = new Map<string, string>()
  // Połączone, ale z innym zapisem wyniku: nie ma ich na liście, a ten sam zapis ma trafić właśnie do nich.
  for (const e of alive(data.exercises)) { const id = canon(data, e.id); if (id !== e.id && !comparable(e, data.exercises[id]!)) { m.add(entryOf(e)); root.set(e.id, id) } }
  const top = (id: string) => root.get(id) ?? id
  const cats = new Map<string, string>(), all = Object.values(data.exercises)
  const cat = (s: string) => { const k = keyOf(s || NO_CAT); if (!cats.has(k)) cats.set(k, toCat(all, s || NO_CAT)); return cats.get(k)! }
  // Najpierw krótkie i częste nazwy, żeby to one były głównymi, a dłuższe ich wariantami.
  const size = new Map([...units.values()].map((u) => [u, parse(u.name).seq.length])), order = [...units.values()].sort((a, b) => Number(!!a.alias) - Number(!!b.alias) || size.get(a)! - size.get(b)! || b.n - a.n || (a.key < b.key ? -1 : 1))
  let i = 0
  for (const u of order) {
    if (++i % 10 === 0) yield i / order.length
    // Ta nazwa była już wczytana. Trener mógł ją potem zmienić albo połączyć i to obowiązuje.
    // Zmiana na zupełnie inną nazwę mogła zrobić z niego inne ćwiczenie: wtedy szukamy dalej, a na końcu pytamy.
    // Dawne nazwy z pliku tego nie rozstrzygają, chyba że trener sam dopisał właśnie tę.
    let was: Exercise | undefined, id = u.id
    for (let k = 2; ; k++) {
      const had = data.exercises[id]
      if (!had || had.deleted) break
      if (keyOf(had.name) === keyOf(u.name) || compare(u.name, had.name).verdict === 'same' || had.aliases.some((x) => keyOf(x) === keyOf(u.name))) { was = undefined; u.id = id; break }
      was ??= had; id = `${u.id}-${k}`
    }
    if (data.exercises[id] && !data.exercises[id]!.deleted) continue
    u.id = id
    const q = { name: u.name, measure: u.rec.measure, weight: u.rec.weight, unit: u.rec.weight === 'none' ? undefined : u.rec.unit, perSide: u.rec.perSide }
    const hits = m.find(q, 12), same = hits.filter((h) => h.verdict === 'same' && !h.separate && (!was || top(h.entry.id) !== canon(data, was.id)))
    const exact = same.find((h) => keyOf(h.entry.name) === keyOf(u.name)) ?? same[0]
    if (exact) { u.id = exact.entry.id; continue }
    const doc: Exercise = { id: u.id, updatedAt: 0, name: u.name, aliases: [], cat: cat(u.f.category), ...u.rec, step: stepOf(u.rec), rir: false,
      ...(!u.alias && { ...(u.f.shown && { shown: u.f.shown }), ...(u.f.how && { how: u.f.how }), ...(u.f.video && { video: u.f.video }) }) }
    if (!u.alias) doc.aliases = u.f.aliases.filter((a) => keyOf(a) !== keyOf(u.name) && compare(a, u.name).verdict === 'same')
    u.doc = doc; fresh.set(doc.id, doc)
    const twin = hits.find((h) => h.separate && compare({ name: u.name }, { name: h.entry.name, aliases: h.entry.aliases }).verdict === 'same')
    const main = u.alias ? units.get(`${keyOf(u.f.name)}|${recKey(u.f)}`) : undefined, likely = hits.find((h) => h.verdict === 'likely')
    const nameOf = (id: string) => (fresh.get(id) ?? data.exercises[id])!.name
    if (was) { const to = canon(data, was.id); u.ask = { to, name: nameOf(to), reason: 'Tak nazywało się w poprzednim pliku, a potem zmieniono mu nazwę' } }
    else if (twin) { u.into = top(twin.entry.id); root.set(doc.id, u.into) }
    else if (main) { const to = top(main.id), odd = recording(u.rec, main.rec); u.ask = { to, name: nameOf(to), reason: `W pliku podane jako inna nazwa${odd.length ? `, ale inny zapis wyniku: ${odd.join(', ')}` : ''}` } }
    else if (likely) { const to = top(likely.entry.id); u.ask = { to, name: nameOf(to), reason: likely.reason } }
    else {
      // Wariant sam tylko w oczywistym przypadku: ta sama partia, a nazwa to cała nazwa głównego i coś jeszcze („Incline DB bench press” pod „DB bench press”).
      // „DB bench press” pod „BB bench press” to już wybór trenera: zaproponuje go Porządek.
      const own = parse(u.name).seq
      for (const h of hits) {
        if (h.verdict !== 'variant') continue
        const id = top(h.entry.id), b = fresh.get(id) ? fresh.get(id)!.base ?? id : mainOf(data, id), e = fresh.get(b) ?? data.exercises[b]
        if (e && e.cat === doc.cat && parse(e.name).seq.every((x) => own.includes(x))) { doc.base = b; break }
      }
    }
    m.add(entryOf(doc))
  }
  const list = [...units.values()]
  return { file, units: list, asks: list.filter((u) => u.ask).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'pl')), of }
}
/** To samo bez przerw, do testów i małych plików. */
export function analyzeNow(data: Data, file: ImportFile): Analysis { const g = analyze(data, file); for (;;) { const r = g.next(); if (r.done) return r.value } }

/* ---- osoby i treningi ---- */
const personId = (p: FilePerson) => `imp-k-${hash(keyOf(p.name))}`
/** Osoby w aplikacji, które mogą być osobą z pliku: to samo imię, wczytana kiedyś pod tym imieniem albo mająca już trening z tego pliku. Trener mógł zmienić imię.
 *  Sama nazwa „#1” nic nie znaczy, bo ma ją każdy: trening musi mieć też te same ćwiczenia i wyniki. */
export function namesakes(data: Data, p: FilePerson): Client[] {
  const id = personId(p), made = new Set(alive(data.sessions).filter((s) => s.id.startsWith('imp-s-')).map((s) => s.clientId))
  const held = (cid: string) => sessionIds(cid, p.workouts).some((x, i) => {
    const s = data.sessions[x], w = p.workouts[i]!
    if (!s || s.deleted || s.clientId !== cid) return false
    const items = s.blocks.flatMap((b) => b.items), got = results(items.flatMap((t) => t.sets))
    return !!got && got === results(w.items.flatMap((t) => setsOf(t).sets)) && items.length === w.items.length && items.every((t, q) => t.id === itemId(x, q, w.items[q]!))
  })
  const same = (c: Client) => Number(keyOf(c.name) === keyOf(p.name))
  return alive(data.clients).filter((c) => keyOf(c.name) === keyOf(p.name) || c.id === id || (c.id.startsWith(`${id}-`) && /^\d+$/.test(c.id.slice(id.length + 1))) || (made.has(c.id) && held(c.id))).sort((a, b) => same(b) - same(a))
}
function newClientId(data: Data, p: FilePerson): string {
  const id = personId(p)
  for (let i = 1; ; i++) { const x = i > 1 ? `${id}-${i}` : id, c = data.clients[x]; if (!c || c.deleted) return x }
}
const sessionIds = (cid: string, list: FileWorkout[]) => {
  const seen = new Map<string, number>()
  return list.map((w) => { const k = [cid, keyOf(w.name), keyOf(w.title), w.date].join('\n'), n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return `imp-s-${hash(`${k}\n${n}`)}` })
}
const itemId = (sid: string, q: number, t: FileItem) => `${sid}-${q}-${hash(keyOf(t.ex.name)).slice(0, 7)}`
const results = (sets: { amount: number | null; weight: number | null; secs?: number }[]) => sets.map((s) => `${s.weight ?? ''}x${s.amount ?? ''}x${s.secs ?? ''}`).join()
/** Co zrobić z każdym treningiem: new: dodać, present: już jest, changed: już jest, ale z innymi wynikami, twin: podobny trening pod tą samą nazwą. */
export type Fate = 'new' | 'present' | 'changed' | 'twin'
export function fates(data: Data, a: Analysis, p: FilePerson, cid: string | null): { ids: string[]; fate: Fate[] } {
  const id = cid ?? newClientId(data, p), ids = sessionIds(id, p.workouts), own = new Set(ids)
  const like = (u: Unit) => [u.id, u.into, u.ask?.to].flatMap((q) => (q ? [canon(data, q)] : []))
  const old = cid ? alive(data.sessions).filter((s) => s.clientId === cid && !own.has(s.id)) : [], byName = new Map<string, { ids: Set<string>; names: Set<string>; n: number }[]>()
  for (const s of old) { const t = s.blocks.flatMap((b) => b.items), k = keyOf(s.name); byName.set(k, [...(byName.get(k) ?? []), { ids: new Set(t.map((x) => canon(data, x.exId))), names: new Set(t.map((x) => keyOf(x.ex.name))), n: t.length }]) }
  return { ids, fate: p.workouts.map((w, i): Fate => {
    const s = data.sessions[ids[i]!]
    if (s && !s.deleted) return results(s.blocks.flatMap((b) => b.items).flatMap((t) => t.sets)) === results(w.items.flatMap((t) => setsOf(t).sets)) ? 'present' : 'changed'
    // Ten sam numer i w większości te same ćwiczenia: ten trening mógł już zostać wpisany ręcznie albo z innego pliku.
    const alike = (byName.get(keyOf(w.name)) ?? []).some((x) => { const hit = w.items.filter((t) => like(a.of.get(t)!).some((id) => x.ids.has(id)) || x.names.has(keyOf(t.name)) || x.names.has(keyOf(t.ex.name))).length; return hit / Math.max(1, Math.min(x.n, w.items.length)) >= 0.6 })
    return alike ? 'twin' : 'new'
  }) }
}
/** Zanotowany sam ciężar: liczbę bierzemy z planu i mówimy o tym w uwadze, tak jak we wcześniej przepisanej historii. Bez planu zostaje „Bez wyniku” i ciężar w uwadze.
 *  Zanotowane same powtórzenia: ciężar z planu, gdy plan podaje jeden konkretny, a żadna seria nie ma własnego. Zanotowane 0 znaczy: na pewno bez ciężaru. */
function setsOf(t: FileItem): { sets: { amount: number; weight: number | null; secs?: number; est?: true }[]; said: string[] } {
  const plan = t.load && t.load.min === t.load.max && t.load.min > 0 && t.weight !== 'none' && t.done.every((s) => s.weight === null) ? t.load.min : null
  const said = new Set<string>(), sets = t.done.flatMap((s) => {
    const amount = s.amount ?? t.amount?.min ?? 0
    if (!amount || (t.measure === 'repsTime' && s.secs === undefined && t.secs === undefined)) { said.add(`zanotowany sam ciężar: ${String(s.weight).replace('.', ',')} ${t.unit}`); return [] }
    if (s.amount === null) said.add(`${t.measure === 'time' ? 'czas' : t.measure === 'distance' ? 'dystans' : 'powtórzenia'} z planu`)
    if (plan !== null) said.add('ciężar z planu')
    const pace = t.measure === 'repsTime' && s.secs === undefined
    if (pace) said.add('czas powtórzenia z planu')
    const kg = s.weight ?? plan
    // Zero to wynik tylko przy ciężarze dodanym: samo ciało. Gdzie indziej znaczy brak ciężaru.
    return [{ amount, weight: kg === 0 && t.weight !== 'added' ? null : kg, ...(t.measure === 'repsTime' && { secs: s.secs ?? t.secs! }), ...((s.amount === null || plan !== null || pace) && { est: true as const }) }]
  })
  return { sets, said: [...said] }
}
const numberOf = (s: string) => { const m = /^#?\s*(\d+)$/.exec(s.trim()); return m ? Number(m[1]) : null }
/** Chwila każdego treningu. Dokładna data zostaje, a przybliżone i brakujące rozkładamy po kolei między znanymi.
 *  Treningi, które już są w aplikacji, wyznaczają granice: najpierw po numerach („#19” przed „#21”), a bez numerów przybliżony staje przed prawdziwym,
 *  bo ostatni wynik ma pochodzić z treningu, którego data jest pewna. */
export function times(list: FileWorkout[], old: Session[], now: number): number[] {
  const n = list.length, no = list.map((w) => numberOf(w.name)), have = old.map((s) => ({ no: numberOf(s.name), at: s.startedAt, real: !s.approx }))
  const t: (number | null)[] = list.map((w) => { const s = w.date ? dateSpan(w.date) : null; return s?.day ? Math.min(s.lo, now) : null })
  const before = (i: number) => { for (let k = i - 1; k >= 0; k--) if (t[k] !== null) return t[k]!; return null }, after = (i: number) => { for (let k = i; k < n; k++) if (t[k] !== null) return t[k]!; return null }
  // Między numerami sąsiadów z pliku może leżeć trening z aplikacji: wtedy to dwie osobne grupy.
  const apart = (k: number) => no[k - 1] !== null && no[k] !== null && have.some((o) => o.no !== null && o.no > no[k - 1]! && o.no < no[k]!)
  const run = (from: number, is: (w: FileWorkout) => boolean) => { let e = from; while (e < n && t[e] === null && is(list[e]!) && (e === from || !apart(e))) e++; return e }
  /** Granice z aplikacji dla grupy i..e-1: po czym i przed czym. free: numery nic nie mówią, więc granicą jest pierwszy prawdziwy trening. */
  const bounds = (i: number, e: number, lo = -Infinity, hi = Infinity) => {
    const first = no[i]!, last = no[e - 1]!, near = have.filter((o) => o.at >= lo && o.at <= hi), under = near.filter((o) => o.no !== null && first !== null && o.no < first), over = near.filter((o) => o.no !== null && last !== null && (o.no > last || (o.no === last && o.real)))
    const free = near.filter((o) => o.real && (o.no === null || last === null))
    const min = (l: typeof have) => (l.length ? l.reduce((a, o) => Math.min(a, o.at), Infinity) : null)
    return { prev: under.length ? under.reduce((a, o) => Math.max(a, o.at), -Infinity) : null, over: min(over), free: min(free) }
  }
  for (let i = 0; i < n; i++) {
    const w = list[i]!, s = w.date ? dateSpan(w.date) : null
    if (t[i] !== null || !s) continue
    const e = run(i, (x) => x.date === w.date), a = before(i), b = after(e), q = bounds(i, e, s.lo - DAY / 2, s.hi + DAY / 2)
    let lo = Math.max(s.lo, a !== null && a < s.hi ? a : s.lo, q.prev ?? s.lo), hi = Math.min(b !== null && b > lo && b < s.hi ? b : s.hi, Math.max(now, lo))
    for (const x of [q.over, q.free]) if (x !== null) { if (x > lo) hi = Math.min(hi, x); else if (lo === s.lo) { lo = x - DAY / 2; hi = x } }
    for (let k = i; k < e; k++) t[k] = lo + (hi - lo) * (k - i + 1) / (e - i + 1)
  }
  for (let i = 0; i < n; i++) {
    if (t[i] !== null) continue
    const e = run(i, () => true), k = e - i, q = bounds(i, e), x = before(i), y = after(e), a = x !== null && q.prev !== null ? Math.max(x, q.prev) : x ?? q.prev
    const next = [y, q.over ?? (q.prev === null ? q.free : null)].filter((v) => v !== null && (a === null || v > a)) as number[], b = next.length ? Math.min(...next) : null
    for (let g = 0; g < k; g++) t[i + g] = a !== null && b !== null ? a + (b - a) * (g + 1) / (k + 1) : a !== null ? a + Math.min(7 * DAY, Math.max(k + 1, now - a) / (k + 1)) * (g + 1) : (b ?? now) - 7 * DAY * (k - g)
  }
  // Dwa treningi jednego dnia zachowują kolejność.
  for (let i = 1; i < n; i++) if (t[i]! >= t[i - 1]! && t[i]! - t[i - 1]! < 60000 && list[i]!.date && list[i]!.date === list[i - 1]!.date) t[i] = t[i - 1]! + 60000
  return t.map((x) => Math.round(x!))
}

/* ---- zapis ---- */
/** answers: odpowiedź na pytanie (klucz to Unit.key). people: id osoby albo „new”, w kolejności z pliku. twins: dodać też treningi, które wyglądają na już wpisane. */
export interface Choices { answers: Record<string, 'same' | 'diff'>; people: (string | null)[]; twins: boolean }
/** Co dodał import. Skrót treści pozwala poznać, czy ktoś to potem zmienił. fills: pola dopisane do istniejących ćwiczeń. diffs: odpowiedzi „Różne”. */
export interface Undo { at: number; text: string; clients: [string, string][]; sessions: [string, string][]; exercises: [string, string][]; fills: [string, string, string][]; diffs: [string, string][] }
export interface Built { docs: [Col, Doc][]; undo: Undo; people: number; sessions: number; exercises: number; sets: number; skipped: { present: number; changed: number; twin: number } }
const FILL = ['shown', 'how', 'video'] as const

/** Osoby z pliku, które mają trafić do tej samej osoby w aplikacji. Ich treningi „#1” zastąpiłyby się nawzajem. */
export function doubled(people: (string | null)[]): number[] { return people.flatMap((x, i) => (x && x !== 'new' && people.some((y, k) => k !== i && y === x) ? [i] : [])) }

/** Które puste pola istniejących ćwiczeń uzupełni plik. Widzą je podopieczni, więc mówimy o tym przed zapisem. */
export function willFill(data: Data, a: Analysis, answers: Choices['answers']): { id: string; fields: typeof FILL[number][] }[] {
  const out = new Map<string, Set<typeof FILL[number]>>()
  for (const u of a.units) {
    const to = u.alias ? undefined : !u.doc ? u.id : u.into ?? (u.ask && answers[u.key] === 'same' ? u.ask.to : undefined), id = to && canon(data, to), e = id && data.exercises[id]
    if (e) for (const k of FILL) if (u.f[k] && !e[k]?.trim()) out.set(id, (out.get(id) ?? new Set()).add(k))
  }
  return [...out].map(([id, f]) => ({ id, fields: FILL.filter((k) => f.has(k)) }))
}
const setId = (item: string, r: number, s: { amount: number | null; weight: number | null; secs?: number }) => `${item}-${r}-${results([s])}`
/** Trening z pliku na miejscu usuniętego: zostaje wszystko, czego nie ma w pliku, a seria poprawiona przez trenera ma pierwszeństwo.
 *  Nietknięte serie z poprzedniej wersji pliku znikają, bo zastępuje je ta. */
function over(old: Session, neu: Session): Session {
  const pure = !!old.undo && print(old) === old.undo, raw = (q: SetRec) => q.by === 'notatki' && q.id.endsWith(`-${results([q])}`)
  const was = new Map(old.blocks.flatMap((b) => b.items.map((t) => [t.id, t] as const))), seen = new Set(neu.blocks.flatMap((b) => b.items.map((t) => t.id)))
  const note = (a = '', b = '') => (!b || pure || a.includes(b) ? a : b.includes(a) ? b : `${a}; ${b}`)
  const blocks = neu.blocks.map((b) => ({ ...b, items: b.items.map((t): SessionItem => {
    const o = was.get(t.id)
    if (!o) return t
    const comment = note(t.comment, o.comment)
    return { ...t, ...(comment && { comment }), sets: [...t.sets.map((q) => o.sets.find((x) => x.id === q.id) ?? q), ...o.sets.filter((x) => !raw(x) && !t.sets.some((q) => q.id === x.id))] }
  }) }))
  for (const b of old.blocks) { const items = b.items.filter((t) => !seen.has(t.id)).map((t) => ({ ...t, sets: t.sets.filter((q) => !raw(q)) })).filter((t) => t.sets.length || (!pure && t.comment)); if (items.length) blocks.push({ ...b, items }) }
  const back = new Set(blocks.flatMap((b) => b.items.flatMap((t) => t.sets.map((q) => q.id)))), gone = (old.gone ?? []).filter((x) => !back.has(x))
  return { ...reopen(old), ...neu, blocks, ...(old.gone && { gone }) }
}
/** Składa wszystkie dokumenty do jednego zapisu. Niczego nie usuwa. Rzuca błąd, gdy trening nie zmieściłby się w chmurze. */
export function build(data: Data, a: Analysis, c: Choices, now: number): Built {
  const w: Data = { ...data, exercises: { ...data.exercises } }, put = (list: Exercise[]) => { for (const e of list) w.exercises[e.id] = e }
  const clients: Client[] = [], picked: { p: FilePerson; cid: string; ids: string[]; at: number[]; add: number[] }[] = [], skipped = { present: 0, changed: 0, twin: 0 }
  const hues = Object.keys(data.clients).length
  const twice = doubled(c.people)
  if (twice.length) throw new Error(`Do jednej osoby można dodać tylko jedną osobę z pliku: ${twice.map((i) => a.file.people[i]!.name).join(', ')}.`)
  a.file.people.forEach((p, i) => {
    const to = c.people[i] ?? 'new', cid = to === 'new' ? newClientId(data, p) : to, f = fates(data, a, p, to === 'new' ? null : to), add: number[] = []
    f.fate.forEach((x, k) => { if (x === 'new' || (x === 'twin' && c.twins)) add.push(k); else skipped[x]++ })
    // Po cofniętym imporcie osoba wraca ze wszystkim, co miała: kontuzjami, linkiem i notatką.
    const gone = data.clients[cid]
    if (to === 'new') clients.push(gone ? reopen(gone) : { id: cid, updatedAt: 0, name: p.name, hue: (18 + (hues + clients.length) * 67) % 360, note: '' })
    picked.push({ p, cid, ids: f.ids, add, at: times(p.workouts, alive(data.sessions).filter((s) => s.clientId === cid && s.endedAt), now) })
  })
  // Nowe ćwiczenia tylko te, których coś używa: ponowne wczytanie nie zostawia pustych.
  const mentioned = new Set([...a.of.keys()].map((t) => t.ex)), need = new Set<string>(), byId = new Map(a.units.flatMap((u) => (u.doc ? [[u.id, u] as const] : [])))
  const want = (id: string) => { if (need.has(id)) return; need.add(id); const u = byId.get(id); if (u?.into) want(u.into); if (u?.ask && c.answers[u.key] === 'same') want(u.ask.to) }
  for (const x of picked) for (const k of x.add) for (const t of x.p.workouts[k]!.items) want(a.of.get(t)!.id)
  for (const u of a.units) if (!mentioned.has(u.f)) want(u.id)
  const news = a.units.filter((u) => u.doc && need.has(u.id)), diffs: [string, string][] = [], fills: Undo['fills'] = []
  put(news.map((u) => {
    const { base, ...e } = u.doc!, gone = data.exercises[u.id]
    if (gone && !(gone.undo && print(gone) === gone.undo)) return reopen(gone)
    if (gone?.linkAt) e.linkAt = Math.max(now, gone.linkAt + 1) // dawne połączenie nie wróci z innego urządzenia
    return base && (need.has(base) || (data.exercises[base] && !data.exercises[base]!.deleted)) ? { ...e, base, linkAt: e.linkAt ?? now } : e
  }))
  // Ćwiczenie trenera dostaje tylko to, co ma puste, i tylko przy pewnym rozpoznaniu.
  for (const u of a.units) {
    const id = canon(w, u.id)
    if (u.doc || u.alias || !w.exercises[id] || !need.has(u.id)) continue
    for (const k of FILL) { const v = u.f[k], x = w.exercises[id]!; if (v && !x[k]?.trim()) { put([{ ...x, [k]: v }]); if (!byId.has(id)) fills.push([id, k, v]) } }
  }
  for (const u of news) {
    if (u.into) put(join(w, u.id, u.into, now))
    else if (u.ask && c.answers[u.key] === 'same') put(join(w, u.id, u.ask.to, now))
    else if (u.ask && c.answers[u.key] === 'diff' && w.exercises[u.ask.to]) { put(differ(w, u.id, u.ask.to, now)); diffs.push([u.id, u.ask.to]) }
  }
  let count = 0
  const sessions = picked.flatMap((x) => x.add.map((k): Session => {
    const o = x.p.workouts[k]!, id = x.ids[k]!, at = x.at[k]!, blocks: Block<SessionItem>[] = []
    let last = ''
    o.items.forEach((t, q) => {
      // Id zostaje własne także po połączeniu: „Rozdziel” potrafi wtedy naprawić pomyłkę.
      const e = w.exercises[a.of.get(t)!.id]!, g = `${t.section}\n${t.group}`, { sets, said } = setsOf(t)
      if (!t.group || g !== last) blocks.push({ section: t.section, sets: t.sets ?? { min: Math.max(1, sets.length), max: Math.max(1, sets.length) }, rest: t.rest, items: [] })
      last = g
      const b = blocks.at(-1)!, tid = itemId(id, q, t), comment = [t.remark, ...said].filter(Boolean).join('; '), goal = t.sets && t.sets.max !== b.sets.max ? t.sets.max : undefined
      if (!b.rest) b.rest = t.rest
      count += sets.length
      // Kopia ustawień jak zawsze, ale sposób zapisu wyniku jest ten z notatek.
      const ex: ExConfig = !recording({ ...recOf(e), unit: t.weight === 'none' ? undefined : e.unit }, recOf(t)).length ? configOf(e) : { ...configOf(e), ...recOf(t), step: stepOf(t) }
      b.items.push({ id: tid, exId: e.id, ex, amount: t.amount, ...(t.secs !== undefined && { secs: t.secs }), load: t.load, note: t.note, ...(goal && { goal }), ...(comment && { comment }),
        sets: sets.map((s, r): SetRec => ({ id: setId(tid, r, s), amount: s.amount, weight: s.weight, ...(s.secs !== undefined && { secs: s.secs }), ...(s.est && { est: s.est }), at, by: 'notatki' })) })
    })
    const s: Session = { id, updatedAt: 0, clientId: x.cid, planId: '', name: o.name, title: o.title, startedAt: at, endedAt: at + 1, ...((o.approx || !dateSpan(o.date)?.day) && { approx: true }), blocks, cur: null, rest: null, watch: null }, gone = data.sessions[id], out = gone ? over(gone, s) : s
    if (weigh(out) > 900000) throw new Error(`${x.p.name} › ${o.name}: trening jest za duży, żeby zmieścić się w chmurze. Podziel go w pliku na mniejsze.`)
    return out
  }))
  for (const e of Object.values(w.exercises)) if (e !== data.exercises[e.id] && weigh(e) > TOO_BIG) throw new Error(`Ćwiczenie „${e.name}” jest za duże, żeby zmieścić się w chmurze.`)
  const added = news.filter((u) => !w.exercises[u.id]!.into).length // połączone od razu nie są nowe na liście
  const exercises = Object.values(w.exercises).filter((e) => e !== data.exercises[e.id]), isNew = new Set(news.map((u) => u.id)), mark = (d: Doc): [string, string] => [d.id, print(d)]
  const undo: Undo = { at: now, text: [`osoby: ${picked.filter((x) => x.add.length).length}`, `treningi: ${sessions.length}`, `nowe ćwiczenia: ${added}`].join(', '), clients: clients.map(mark), sessions: sessions.map(mark), exercises: exercises.filter((e) => isNew.has(e.id)).map(mark), fills, diffs }
  return { docs: [...clients.map((d): [Col, Doc] => ['clients', d]), ...exercises.map((d): [Col, Doc] => ['exercises', d]), ...sessions.map((d): [Col, Doc] => ['sessions', d])], undo, people: picked.filter((x) => x.add.length).length, sessions: sessions.length, exercises: added, sets: count, skipped }
}

/* ---- cofnięcie ---- */
/** Zabiera dokładnie to, co dodał import. Zostaje wszystko, co trener potem zmienił albo czego użył. */
export function revert(data: Data, u: Undo, now: number): { docs: [Col, Doc][]; kept: { clients: number; sessions: number; exercises: number } } {
  const w: Data = { clients: { ...data.clients }, exercises: { ...data.exercises }, plans: data.plans, sessions: { ...data.sessions } }, kept = { clients: 0, sessions: 0, exercises: 0 }
  const intact = (d: Doc | undefined, h: string) => !!d && !d.deleted && print(d) === h, gone = (d: Doc | undefined) => !d || d.deleted
  // Znacznik undo: na innym urządzeniu ktoś mógł w tym czasie coś dopisać i wtedy dokument wróci (mergeDocs, revive).
  const drop = <T extends Doc>(d: T): T => ({ ...d, deleted: true, undo: print(d) })
  for (const [id, h] of u.sessions) { const s = data.sessions[id]; if (intact(s, h)) w.sessions[id] = drop(s!); else if (!gone(s)) kept.sessions++ }
  // Ćwiczenie znika, gdy nikt go nie zmienił, nie ma go w żadnym treningu ani planie i nie wskazuje na nie ćwiczenie, które zostaje.
  const busy = new Set([...alive(w.sessions), ...alive(w.plans)].flatMap((s) => (s.blocks as Block<{ exId: string }>[]).flatMap((b) => b.items.map((t) => t.exId))))
  const out = new Set(u.exercises.filter(([id, h]) => intact(data.exercises[id], h) && !busy.has(id)).map(([id]) => id))
  for (let again = true; again;) { again = false; for (const e of alive(data.exercises)) if (!out.has(e.id)) for (const id of [e.into, e.base]) if (id && out.delete(id)) again = true }
  kept.exercises = u.exercises.filter(([id]) => !out.has(id) && !gone(data.exercises[id])).length
  for (const [x, y] of u.diffs) if (out.has(x) || out.has(y)) for (const e of differ(w, x, y, now, true)) w.exercises[e.id] = e
  for (const id of out) for (const e of separate(w, id, now)) w.exercises[e.id] = e
  for (const [id, k, v] of u.fills) { const e = w.exercises[id], f = k as typeof FILL[number]; if (e && !e.deleted && e[f] === v) w.exercises[id] = { ...e, [f]: undefined } }
  for (const id of out) w.exercises[id] = drop(data.exercises[id]!)
  const people = new Set([...alive(w.sessions), ...alive(w.plans)].map((s) => s.clientId))
  for (const [id, h] of u.clients) { const c = data.clients[id]; if (intact(c, h) && !people.has(id)) w.clients[id] = drop(c!); else if (!gone(c)) kept.clients++ }
  const docs = (['clients', 'exercises', 'sessions'] as const).flatMap((col) => Object.values(w[col] as Record<string, Doc>).filter((d) => d !== data[col][d.id]).map((d): [Col, Doc] => [col, d]))
  return { docs, kept }
}
