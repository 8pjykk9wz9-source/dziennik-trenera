import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { family, findExercises, join, joined, lastByExercise, library, matcher, nearby, separate, setBase, usage, useOf, visible, type Entry, type Group } from './baza'
import { catList, catName, hue, moveCat, toCat } from './cats'
import { recording, type Hit } from './dopasuj'
import { canon, fmtSets, hasTimer, mainOf, norm, side, uid, unitOf, videoUrl } from './logic'
import type { Col, ExConfig, Exercise, Measure, WeightKind } from './types'
import { Chips, H, Sheet, Switch, ui, when } from './ui'

const MEASURES: [Measure, string][] = [['reps', 'Powtórzenia'], ['time', 'Czas'], ['repsTime', 'Powtórzenia × czas'], ['distance', 'Dystans']]
const WEIGHTS: [WeightKind, string][] = [['none', 'Bez ciężaru'], ['total', 'Łączny'], ['perHand', 'Na rękę'], ['added', 'Dodatkowy']]
const PRESETS: [string, Measure, WeightKind][] = [
  ['Ciężar × powtórzenia', 'reps', 'total'], ['Same powtórzenia', 'reps', 'none'], ['Czas', 'time', 'none'], ['Czas z ciężarem', 'time', 'total'],
]
export const blank = (name = '', cat = 'hpush'): Exercise => ({
  id: uid(), updatedAt: 0, name, aliases: [], cat, measure: 'reps', weight: 'total', unit: 'kg', step: 2.5, perSide: false, rir: false,
})
const raw = () => Object.values(ui.store.data.exercises)
/** Do listy partii: ćwiczenie połączone z innym już się nie liczy. */
const all = () => { const seen = new Set(visible(ui.store.data)); return raw().map((e) => (e.deleted || seen.has(e) ? e : { ...e, deleted: true })) }

/* Wyliczenia z całej historii robimy raz, aż zmienią się dane. Bez tego pisanie w wyszukiwarce liczyłoby je przy każdej literze. */
const kept = new Map<string, { key: string; v: unknown }>()
function keep<T>(name: string, cols: Col[], make: () => T): T {
  const key = cols.map((c) => ui.store.rev[c]).join(), had = kept.get(name)
  if (had?.key === key) return had.v as T
  const v = make(); kept.set(name, { key, v }); return v
}
const HIST: Col[] = ['exercises', 'plans', 'sessions']
export const uses = (client = '') => keep('użycie', HIST, () => new Map<string, ReturnType<typeof usage>>()).get(client) ?? (() => { const u = usage(ui.store.data, client); (kept.get('użycie')!.v as Map<string, typeof u>).set(client, u); return u })()
const lastOf = (client: string) => keep('ostatnie', ['exercises', 'sessions'], () => { const by = new Map<string, ReturnType<typeof lastByExercise>>(); return (c: string) => { let f = by.get(c); if (!f) by.set(c, f = lastByExercise(ui.store.data, c)); return f } })(client)
const index = () => keep('indeks', ['exercises'], () => matcher(ui.store.data))
export const times = (n: number) => `${n} ${n === 1 ? 'trening' : n % 10 > 1 && n % 10 < 5 && (n % 100 < 10 || n % 100 > 20) ? 'treningi' : 'treningów'}`
/** Ile razy i kiedy: tyle wystarczy, żeby rozpoznać ćwiczenie na liście podobnych. */
export const useText = (e: Exercise) => { const u = useOf(uses(), e.id); return u.n ? `${times(u.n)}, ostatnio ${when(u.last)}` : 'jeszcze nieużywane' }
export const describe = (e: ExConfig) =>
  [e.weight === 'none' ? '' : `${e.weight === 'added' ? '+' : ''}${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`, e.measure === 'repsTime' ? 'pow. × s' : unitOf(e)]
    .filter(Boolean).join(' × ') + (e.perSide ? ', na stronę' : '')

export function ExerciseForm({ start, isNew, onSave, onClose }: { start: Exercise; isNew: boolean; onSave: (e: Exercise) => void; onClose?: () => void }) {
  const [e, set] = useState(start)
  const [aliases, setAliases] = useState(start.aliases.join(', '))
  const [more, setMore] = useState(!isNew)
  const [err, setErr] = useState('')
  const [newCat, setNewCat] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const up = (p: Partial<Exercise>) => { set({ ...e, ...p }); if (p.name !== undefined) { setSure(false); setErr('') } }
  const like = isNew && !e.base ? similar(e.name) : [], data = ui.store.data
  const save = () => {
    const name = e.name.trim()
    if (!name) return setErr('Wpisz nazwę ćwiczenia.')
    if (newCat !== null && !newCat.trim()) return setErr('Wpisz nazwę partii albo wybierz ją z listy.')
    const video = videoUrl(e.video)
    if (e.video?.trim() && !video) return setErr('Ten link do filmu nie zadziała. Skopiuj go jeszcze raz, np. z YouTube, albo wyczyść pole.')
    // Ostrzegamy raz, ale nie blokujemy: trener wie lepiej.
    const twin = !sure && (isNew || norm(name) !== norm(start.name)) ? index().find(name, 1, 'same', e.id)[0] : undefined
    if (twin) { setSure(true); return setErr(`Takie ćwiczenie już jest: ${twin.entry.name}. ${isNew ? 'Użyj go' : 'Możesz je połączyć na dole tego okna'} albo zapisz mimo to.`) }
    const shown = e.shown?.trim(), how = e.how?.trim()
    const doc = { ...e, name, shown: shown || undefined, how: how || undefined, video: video ?? undefined, cat: newCat === null ? e.cat : toCat(all(), newCat), aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean), touched: Date.now() }
    // Powiązania mogły się zmienić na innym urządzeniu, gdy to okno było otwarte: bierzemy bieżące.
    const now = data.exercises[e.id]
    if (now) Object.assign(doc, { into: now.into, base: now.base, took: now.took, linkAt: now.linkAt, diff: now.diff })
    ui.store.put('exercises', doc); onSave(doc)
  }
  return (
    <Sheet title={isNew ? 'Nowe ćwiczenie' : 'Ustawienia ćwiczenia'} onClose={onClose} foot={<>
      {err && <p class="err" role="alert">{err}</p>}
      <button class="btn" onClick={save}>{sure ? 'Zapisz mimo to' : 'Zapisz'}</button></>}>
      <label><span class="lab">Nazwa</span><input value={e.name} onInput={(x) => up({ name: x.currentTarget.value })} /></label>
      {!!like.length && <section class="stk" aria-label="Podobne ćwiczenia">
        <span class="lab">Masz już podobne</span>
        {like.map((x) => (
          <div class="sim" key={x.e.id}><span class="dot c" style={H(hue(x.e.cat))} /><span><b>{x.e.name}</b><small>{x.why} · {useText(x.e)}</small></span>
            <div class="two"><button class="chip" aria-label={`Użyj: ${x.e.name}`} onClick={() => onSave(x.e)}>Użyj tego</button>
              <button class="chip" aria-label={`Zrób wariant: ${x.e.name}`} onClick={() => { const m = data.exercises[mainOf(data, x.e.id)]!; up({ base: m.id, linkAt: Date.now(), cat: x.e.cat, ...(!more && { weight: x.e.weight, unit: x.e.unit, step: x.e.step }) }) }}>Zrób wariant</button></div>
          </div>))}
        <small>Żadne nie pasuje? Uzupełnij resztę i zapisz jako nowe.</small>
      </section>}
      {isNew && e.base && <div class="after"><div><b>Wariant ćwiczenia: {data.exercises[e.base]?.name}</b><small>Na liście stoi pod nim, a wyniki ma osobne.</small></div>
        <button class="chip" onClick={() => up({ base: undefined, linkAt: undefined })}>Cofnij</button></div>}
      <label><span class="lab">Nazwa dla podopiecznego</span><input value={e.shown ?? ''} maxLength={80} placeholder="Nieobowiązkowa, np. Wyciskanie hantli na siedząco"
        onInput={(x) => up({ shown: x.currentTarget.value })} /></label>
      <label><span class="lab">Opis dla podopiecznego</span><textarea rows={2} value={e.how ?? ''} maxLength={600} placeholder="Nieobowiązkowy, np. Plecy oparte, opuszczaj powoli"
        onInput={(x) => up({ how: x.currentTarget.value })} /></label>
      <label><span class="lab">Film dla podopiecznego</span><input inputMode="url" autocapitalize="off" autocorrect="off" spellcheck={false} value={e.video ?? ''} placeholder="Link, np. z YouTube"
        onInput={(x) => { up({ video: x.currentTarget.value }); setErr('') }} /></label>
      {isNew && !more && <div><span class="lab">Typ</span>
        <Chips options={PRESETS.map((p, i) => [i, p[0]])} value={PRESETS.findIndex((p) => p[1] === e.measure && p[2] === e.weight)}
          onPick={(i) => up({ measure: PRESETS[i]![1], weight: PRESETS[i]![2] })} /></div>}
      {more && <>
        <div><span class="lab">Co zapisujemy</span><Switch options={MEASURES} value={e.measure} onPick={(measure) => up({ measure })} /></div>
        <div><span class="lab">Ciężar</span><Switch options={WEIGHTS} value={e.weight} onPick={(weight) => up({ weight })} />
          {e.weight === 'added' && <p class="mut">Np. do masy ciała albo na sztangę.</p>}</div>
        {e.weight !== 'none' && <div class="two wrap">
          <div class="unit"><span class="lab">Jednostka</span><Switch options={[['kg', 'kg'], ['lbs', 'lbs']]} value={e.unit} onPick={(unit) => up({ unit })} /></div>
          <div class="step"><span class="lab">Krok plusa i minusa</span><Switch options={[0.5, 1, 1.25, 2.5, 5].map((n) => [n, String(n).replace('.', ',')])} value={e.step} onPick={(step) => up({ step })} /></div>
        </div>}
      </>}
      {e.measure === 'time' && <div><span class="lab">Stoper</span>
        <Switch options={[[1, 'Ze stoperem'], [0, 'Bez stopera']]} value={hasTimer(e) ? 1 : 0} onPick={(v) => up({ timer: v === 1 })} /></div>}
      <div class="chips w">
        <button class="chip" aria-pressed={e.perSide} onClick={() => up({ perSide: !e.perSide })}>Na stronę</button>
        {more && <button class="chip" aria-pressed={e.rir} onClick={() => up({ rir: !e.rir })}>RIR przy zapisie</button>}
        {!more && <button class="chip" onClick={() => setMore(true)}>Więcej ustawień…</button>}
      </div>
      <div><span class="lab">Partia</span>
        <Chips options={[...catList(all()).map((c): [string, string, number] => [c, catName(c), hue(c)]), ['', '+ Nowa partia']]} value={newCat === null ? e.cat : ''}
          onPick={(cat) => { if (cat) { setNewCat(null); up({ cat }) } else setNewCat(newCat ?? '') }} /></div>
      {newCat !== null && <label><span class="lab">Nazwa nowej partii</span><input autoFocus maxLength={40} value={newCat} onInput={(x) => { setNewCat(x.currentTarget.value); setErr('') }} /></label>}
      {more && <label><span class="lab">Inne nazwy, po przecinku</span><input value={aliases} onInput={(x) => setAliases(x.currentTarget.value)} /></label>}
      {!isNew && <p class="mut">Zmiany zadziałają od następnego treningu. Zapisane wyniki się nie zmienią.</p>}
      {!isNew && <Links id={e.id} ready={JSON.stringify(e) === JSON.stringify(start) && aliases === start.aliases.join(', ')} warn={setErr} back={() => openForm(ui.store.data.exercises[e.id]!, false, onSave, onClose)} />}
    </Sheet>
  )
}
/** Podobne do wpisywanej nazwy. Najpierw rozpoznane, a gdy takich nie ma, zawierające te same słowa. */
function similar(name: string): { e: Exercise; why: string }[] {
  if (name.trim().length < 3) return []
  const hits: Hit<Entry>[] = index().find(name, 3), sure = hits.filter((h) => h.verdict !== 'variant')
  if (hits.length) return (sure.length ? sure : hits.slice(0, 2)).map((h) => ({ e: h.entry.e, why: h.verdict === 'variant' ? h.reason : h.verdict === 'same' ? 'To samo ćwiczenie' : h.reason }))
  return findExercises(ui.store.data, name, '', uses()).slice(0, 2).map((e) => ({ e, why: 'Ma te same słowa' }))
}

/* ---- łączenie ---- */
/** Zapisuje połączenie i zwraca jego cofnięcie. */
export function doJoin(from: string, to: string): () => void {
  const id = canon(ui.store.data, from)
  ui.store.putAll('exercises', join(ui.store.data, from, to, Date.now()))
  return () => ui.store.putAll('exercises', separate(ui.store.data, id, Date.now()))
}
export function doVariant(id: string, to: string | null): () => void {
  const docs = setBase(ui.store.data, id, to, Date.now()), before = docs.map((d) => [d.id, ui.store.data.exercises[d.id]!.base] as const)
  ui.store.putAll('exercises', docs)
  return () => ui.store.putAll('exercises', before.map(([k, base]) => { const e = ui.store.data.exercises[k]!; return { ...e, base, linkAt: Math.max(Date.now(), (e.linkAt ?? 0) + 1) } }))
}
/** Skutki połączenia, zanim trener je potwierdzi. */
export function JoinNote({ from, to }: { from: Exercise; to: Exercise }) {
  const odd = recording(from, to), gets = ([['shown', 'nazwę dla podopiecznego'], ['how', 'opis'], ['video', 'film']] as const).filter(([f]) => from[f]?.trim() && !to[f]?.trim()).map((x) => x[1])
  return (
    <>
      <p class="mut">Na liście zostanie „{to.name}”. „{from.name}” dalej znajdziesz w wyszukiwarce. Dawne treningi i plany się nie zmienią, a ostatni wynik i progres będą wspólne.{!!gets.length && ` Przejmie też: ${gets.join(', ')}.`}</p>
      {!!odd.length && <p class="err">Inny zapis wyniku: {odd.join(', ')}. Takich wyników nie da się porównać, więc dawne zobaczysz w progresie osobno.</p>}
    </>
  )
}
function JoinSheet({ a, b, back }: { a: Exercise; b: Exercise; back: () => void }) {
  const n = (e: Exercise) => useOf(uses(), e.id).n, [stay, set] = useState(n(b) > n(a) ? b.id : a.id), [to, from] = stay === a.id ? [a, b] : [b, a]
  return (
    <Sheet title="Połączyć w jedno?" onClose={back} foot={<button class="btn" onClick={() => { const undo = doJoin(from.id, to.id); ui.close(); ui.say(`Połączono: ${to.name}`, undo) }}>Połącz</button>}>
      <span class="lab">Która nazwa zostaje</span>
      <div class="stk">{[a, b].map((e) => <button class="row sm" key={e.id} aria-pressed={stay === e.id} onClick={() => set(e.id)}><span class="dot c" style={H(hue(e.cat))} /><span><b>{e.name}</b><small>{describe(e)} · {useText(e)}</small></span></button>)}</div>
      <JoinNote from={from} to={to} />
    </Sheet>
  )
}
/** Na dole ustawień ćwiczenia: połącz, zrób wariantem i to samo z powrotem. */
function Links({ id, ready, warn, back }: { id: string; ready: boolean; warn: (s: string) => void; back: () => void }) {
  const data = ui.store.data, e = data.exercises[id]!, main = mainOf(data, id), kin = family(data, id), old = joined(data, id)
  const act = (f: () => void) => () => (ready ? f() : warn('Najpierw zapisz zmiany w tym oknie.'))
  const choose = (title: string, on: (x: Exercise) => void) => ui.open(() => <Sheet title={title} onClose={back}><ExerciseList near={id} client="" onPick={on} /></Sheet>)
  const variant = (x: Exercise) => { const undo = doVariant(id, x.id); ui.close(); ui.say(`Wariant ćwiczenia: ${ui.store.data.exercises[mainOf(ui.store.data, id)]!.name}`, undo) }
  return (
    <section class="stk">
      <span class="lab">Porządek</span>
      {main !== id && <p class="mut">Wariant ćwiczenia „{data.exercises[main]!.name}”. Wyniki ma osobne.</p>}
      {main === id && !!kin.length && <p class="mut">Warianty: {kin.map((x) => x.name).join(', ')}.</p>}
      <div class="acts">
        <button class="btn s" onClick={act(() => choose('To samo co', (x) => ui.open(() => <JoinSheet a={e} b={x} back={back} />)))}>Połącz z innym…</button>
        {main !== id ? <button class="btn s" onClick={act(() => { const undo = doVariant(id, null); back(); ui.say('Odłączono wariant', undo) })}>Odłącz od „{data.exercises[main]!.name}”</button>
          : <button class="btn s" onClick={act(() => choose('Wariant ćwiczenia', variant))}>Ustaw jako wariant innego…</button>}
        {old.map((x) => <button class="btn s" key={x.id} onClick={act(() => { const to = x.into!; ui.store.putAll('exercises', separate(ui.store.data, x.id, Date.now())); back(); ui.say(`Rozdzielono: ${x.name}`, () => { doJoin(x.id, to); back() }) })}>Rozdziel: {x.name}</button>)}
      </div>
    </section>
  )
}

/** Zmienia nazwę partii we wszystkich ćwiczeniach. */
function CatSheet({ cat, done }: { cat: string; done: (to: string) => void }) {
  const [name, set] = useState(catName(cat))
  const to = name.trim() ? toCat(all(), name) : cat, joins = to !== cat && catList(all()).includes(to), n = visible(ui.store.data).filter((e) => e.cat === cat).length
  return (
    <Sheet title="Nazwa partii">
      <form class="stk" onSubmit={(e) => {
        e.preventDefault(); if (!name.trim()) return
        ui.store.putAll('exercises', moveCat(raw(), cat, to))
        done(to); ui.close()
      }}>
        <label><span class="lab">Nazwa</span><input autoFocus maxLength={40} value={name} onInput={(e) => set(e.currentTarget.value)} /></label>
        <p class="mut">{joins ? `Taka partia już jest. Ćwiczenia z „${catName(cat)}” (${n}) przejdą do niej i nie da się tego cofnąć jednym ruchem.` : `Zmiana obejmie ćwiczenia: ${n}. Zapisane wyniki się nie zmienią.`}</p>
        <button class="btn" disabled={!name.trim()}>{joins ? 'Połącz partie' : 'Zapisz'}</button>
      </form>
    </Sheet>
  )
}
const PAGE = 60
/** Lista ćwiczeń. Bez wyszukiwania: częste na górze, warianty zwinięte pod głównym, rzadkie pod jednym wierszem. Szukanie pokazuje wszystko.
 *  client: czyje ostatnie wyniki pokazać i czyje ćwiczenia dać wyżej ('' to nikt). near: ćwiczenie, dla którego szukamy zamiennika. */
export function ExerciseList({ onPick, onNew, client, near, manage, chosen }: { chosen?: Exercise[]; manage?: boolean; onPick: (e: Exercise) => void; onNew?: (e: Exercise) => void; client?: string; near?: string }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState(''), [open, setOpen] = useState<string[]>([]), [cap, setCap] = useState(PAGE), [rares, setRares] = useState(false)
  const data = ui.store.data, use = uses(client), last = client ? lastOf(client) : null, own = near && canon(data, near)
  const pick = (c: string) => { setCat(c); setCap(PAGE); setRares(false) }
  const row = (e: Exercise, sub = false) => { const at = chosen?.findIndex((x) => x.id === e.id) ?? -1, sets = last?.(e), main = q && mainOf(data, e.id), n = useOf(use, e.id).n; return (
    <button class={`row sm${sub ? ' sub' : ''}`} key={e.id} aria-pressed={chosen && at >= 0} onClick={() => onPick(e)}>
      <span class="dot c" style={H(hue(e.cat))} /><span><b>{e.name}</b><small>{catName(e.cat)} · {sets?.length ? `${fmtSets(sets, e)}${side(e)}` : describe(e)}{manage && !!n && ` · ${times(n)}`}{manage && e.video && ' · film'}{main && main !== e.id && ` · wariant: ${data.exercises[main]!.name}`}{manage && e.shown && <> · dla podopiecznego: {e.shown}</>}</small></span>{at >= 0 && <span class="nr num">{at + 1}</span>}
    </button>) }
  const group = (g: Group) => { const n = g.variants.length, on = open.includes(g.e.id) || g.variants.some((e) => chosen?.some((x) => x.id === e.id)); return !n ? row(g.e) : (
    <div class="fam" key={g.e.id}><div>{row(g.e)}<button class="vb num" aria-expanded={on} aria-label={`Warianty: ${g.e.name}, ${n}`} onClick={() => setOpen(on ? open.filter((x) => x !== g.e.id) : [...open, g.e.id])}><b>{on ? '–' : `+${n}`}</b><small>{n === 1 ? 'wariant' : n < 5 ? 'warianty' : 'wariantów'}</small></button></div>
      {on && g.variants.map((e) => row(e, true))}</div>) }
  let total = 0, body: ComponentChildren
  if (q.trim()) { const list = findExercises(data, q, cat, use).filter((e) => e.id !== own); total = list.length; body = list.slice(0, cap).map((e) => row(e)) }
  else {
    const near_ = own && !cat ? nearby(data, use, own) : null, skip = new Set([own, ...(near_ ? [...near_.kin, ...near_.cat] : []).map((e) => e && (typeof e === 'string' ? e : e.id))])
    const cut = (list: Group[]) => list.flatMap((g) => { const [e, ...variants] = [g.e, ...g.variants].filter((x) => !skip.has(x.id)); return e ? [{ e, variants }] : [] })
    const lib = library(data, use, cat, Date.now()), main = cut(lib.main), rare = cut(lib.rare)
    total = main.length + (rares ? rare.length : 0)
    body = <>
      {!!near_?.kin.length && <><span class="lab">Warianty tego ćwiczenia</span>{near_.kin.map((e) => row(e))}</>}
      {!!near_?.cat.length && <><span class="lab">Ta sama partia</span>{near_.cat.map((e) => row(e))}</>}
      {near_ && !!(near_.kin.length + near_.cat.length) && <span class="lab">Pozostałe</span>}
      {main.slice(0, cap).map(group)}
      {main.length <= cap && !!rare.length && <button class="row sm quiet" aria-expanded={rares} onClick={() => setRares(!rares)}><span class="res"><b>Rzadko używane</b><small>Użyte najwyżej raz i dawno: {rare.length}</small></span><span class="go" aria-hidden="true">{rares ? '–' : '+'}</span></button>}
      {rares && rare.slice(0, Math.max(0, cap - main.length)).map(group)}
    </>
  }
  return (
    <>
      <input type="search" placeholder={onNew ? 'Szukaj lub wpisz nowe' : 'Szukaj'} aria-label="Szukaj ćwiczenia" value={q} onFocus={(e) => e.currentTarget.select()} onInput={(e) => { setQ(e.currentTarget.value); setCap(PAGE) }} />
      <div class="chips">
        <button class="chip" aria-pressed={!cat} onClick={() => pick('')}>Wszystkie</button>
        {catList(all()).map((k) => <button class="chip" key={k} aria-pressed={cat === k} onClick={() => pick(k)}><span class="dot c" style={H(hue(k))} />{catName(k)}</button>)}
      </div>
      {manage && cat && visible(data).some((e) => e.cat === cat) && <button class="btn s" onClick={() => ui.open(() => <CatSheet cat={cat} done={setCat} />)}>Zmień nazwę partii „{catName(cat)}”</button>}
      <div class="stk list">
        {body}
        {total > cap && <button class="btn s" onClick={() => setCap(cap + 200)}>Pokaż więcej ({total - cap})</button>}
        {!!q.trim() && !total && <p class="mut">Nie ma takiego ćwiczenia.</p>}
        {onNew && <button class="btn s" onClick={() => onNew(blank(q.trim(), cat || 'hpush'))}>+ Nowe{q.trim() ? `: ${q.trim()}` : ' ćwiczenie'}</button>}
      </div>
    </>
  )
}
export const openForm = (e: Exercise, isNew: boolean, done: (e: Exercise) => void, onClose?: () => void) =>
  ui.open(() => <ExerciseForm key={e.id} start={e} isNew={isNew} onSave={done} onClose={onClose} />)

/** Wybór kilku ćwiczeń naraz. Okno zamyka dopiero zatwierdzenie, a kolejność zaznaczania to kolejność w treningu. */
export function openMany({ onAdd, client, head }: { onAdd: (list: Exercise[]) => void; client: string; head?: () => ComponentChildren }) {
  let chosen: Exercise[] = []
  const toggle = (e: Exercise) => {
    chosen = chosen.some((x) => x.id === e.id) ? chosen.filter((x) => x.id !== e.id) : [...chosen, e]
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur() // klawiatura zasłania przycisk
    ui.notify()
  }
  const show = () => ui.open(() => (
    <Sheet title="Dodaj ćwiczenia" hold={!!chosen.length} foot={!!chosen.length && <>
      <p class="mut">{chosen.map((e) => e.name).join(', ')}</p>
      <button class="btn" onClick={() => { ui.close(); onAdd(chosen) }}>Dodaj wybrane: {chosen.length}</button></>}>
      {head?.()}
      <ExerciseList chosen={chosen} onPick={toggle} client={client} onNew={(n) => openForm(n, true, (e) => { if (!chosen.some((x) => x.id === e.id)) chosen = [...chosen, e]; show() }, show)} />
    </Sheet>
  ))
  show()
}
