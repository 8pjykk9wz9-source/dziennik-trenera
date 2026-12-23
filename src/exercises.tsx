import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { catList, catName, hue, moveCat, toCat } from './cats'
import { findExercises, hasTimer, norm, uid, unitOf, videoUrl } from './logic'
import type { ExConfig, Exercise, Measure, WeightKind } from './types'
import { Chips, H, Sheet, Switch, ui } from './ui'

const MEASURES: [Measure, string][] = [['reps', 'Powtórzenia'], ['time', 'Czas'], ['repsTime', 'Powtórzenia × czas'], ['distance', 'Dystans']]
const WEIGHTS: [WeightKind, string][] = [['none', 'Bez ciężaru'], ['total', 'Łączny'], ['perHand', 'Na rękę'], ['added', 'Dodatkowy']]
const PRESETS: [string, Measure, WeightKind][] = [
  ['Ciężar × powtórzenia', 'reps', 'total'], ['Same powtórzenia', 'reps', 'none'], ['Czas', 'time', 'none'], ['Czas z ciężarem', 'time', 'total'],
]
export const blank = (name = '', cat = 'hpush'): Exercise => ({
  id: uid(), updatedAt: 0, name, aliases: [], cat, measure: 'reps', weight: 'total', unit: 'kg', step: 2.5, perSide: false, rir: false,
})
const all = () => Object.values(ui.store.data.exercises)
export const describe = (e: ExConfig) =>
  [e.weight === 'none' ? '' : `${e.weight === 'added' ? '+' : ''}${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`, e.measure === 'repsTime' ? 'pow. × s' : unitOf(e)]
    .filter(Boolean).join(' × ') + (e.perSide ? ', na stronę' : '')

export function ExerciseForm({ start, isNew, onSave, onClose }: { start: Exercise; isNew: boolean; onSave: (e: Exercise) => void; onClose?: () => void }) {
  const [e, set] = useState(start)
  const [aliases, setAliases] = useState(start.aliases.join(', '))
  const [more, setMore] = useState(!isNew)
  const [err, setErr] = useState('')
  const [newCat, setNewCat] = useState<string | null>(null)
  const up = (p: Partial<Exercise>) => set({ ...e, ...p })
  const save = () => {
    const name = e.name.trim()
    if (!name) return setErr('Wpisz nazwę ćwiczenia.')
    const twin = Object.values(ui.store.data.exercises).find((x) => !x.deleted && x.id !== e.id && [x.name, ...x.aliases].some((n) => norm(n) === norm(name)))
    if (twin) return setErr(`Takie ćwiczenie już jest: ${twin.name}.`)
    if (newCat !== null && !newCat.trim()) return setErr('Wpisz nazwę partii albo wybierz ją z listy.')
    const video = videoUrl(e.video)
    if (e.video?.trim() && !video) return setErr('Ten link do filmu nie zadziała. Skopiuj go jeszcze raz, np. z YouTube, albo wyczyść pole.')
    const shown = e.shown?.trim(), how = e.how?.trim()
    const doc = { ...e, name, shown: shown || undefined, how: how || undefined, video: video ?? undefined, cat: newCat === null ? e.cat : toCat(all(), newCat), aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean) }
    ui.store.put('exercises', doc); onSave(doc)
  }
  return (
    <Sheet title={isNew ? 'Nowe ćwiczenie' : 'Ustawienia ćwiczenia'} onClose={onClose} foot={<>
      {err && <p class="err" role="alert">{err}</p>}
      <button class="btn" onClick={save}>Zapisz</button></>}>
      <label><span class="lab">Nazwa</span><input value={e.name} onInput={(x) => up({ name: x.currentTarget.value })} /></label>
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
    </Sheet>
  )
}

/** Zmienia nazwę partii we wszystkich ćwiczeniach. */
function CatSheet({ cat, done }: { cat: string; done: (to: string) => void }) {
  const [name, set] = useState(catName(cat))
  const to = name.trim() ? toCat(all(), name) : cat, joins = to !== cat && catList(all()).includes(to), n = all().filter((e) => !e.deleted && e.cat === cat).length
  return (
    <Sheet title="Nazwa partii">
      <form class="stk" onSubmit={(e) => {
        e.preventDefault(); if (!name.trim()) return
        for (const x of moveCat(all(), cat, to)) ui.store.put('exercises', x)
        done(to); ui.close()
      }}>
        <label><span class="lab">Nazwa</span><input autoFocus maxLength={40} value={name} onInput={(e) => set(e.currentTarget.value)} /></label>
        <p class="mut">{joins ? `Taka partia już jest. Ćwiczenia z „${catName(cat)}” (${n}) przejdą do niej i nie da się tego cofnąć jednym ruchem.` : `Zmiana obejmie ćwiczenia: ${n}. Zapisane wyniki się nie zmienią.`}</p>
        <button class="btn" disabled={!name.trim()}>{joins ? 'Połącz partie' : 'Zapisz'}</button>
      </form>
    </Sheet>
  )
}
export function ExerciseList({ onPick, onNew, extra, manage, chosen }: { chosen?: Exercise[]; manage?: boolean; onPick: (e: Exercise) => void; onNew: (e: Exercise) => void; extra?: (e: Exercise) => string }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState('')
  const list = findExercises(ui.store.data, q, cat)
  return (
    <>
      <input type="search" placeholder="Szukaj lub wpisz nowe" aria-label="Szukaj ćwiczenia" value={q} onFocus={(e) => e.currentTarget.select()} onInput={(e) => setQ(e.currentTarget.value)} />
      <div class="chips">
        <button class="chip" aria-pressed={!cat} onClick={() => setCat('')}>Wszystkie</button>
        {catList(all()).map((k) => <button class="chip" key={k} aria-pressed={cat === k} onClick={() => setCat(k)}><span class="dot c" style={H(hue(k))} />{catName(k)}</button>)}
      </div>
      {manage && cat && all().some((e) => !e.deleted && e.cat === cat) && <button class="btn s" onClick={() => ui.open(() => <CatSheet cat={cat} done={setCat} />)}>Zmień nazwę partii „{catName(cat)}”</button>}
      <div class="stk list">
        {list.map((e) => { const at = chosen?.findIndex((x) => x.id === e.id) ?? -1; return (
          <button class="row sm" key={e.id} aria-pressed={chosen && at >= 0} onClick={() => onPick(e)}>
            <span class="dot c" style={H(hue(e.cat))} /><span><b>{e.name}</b><small>{catName(e.cat)} · {extra?.(e) || describe(e)}{!extra && e.video && ' · film'}{!extra && e.shown && <> · dla podopiecznego: {e.shown}</>}</small></span>{at >= 0 && <span class="nr num">{at + 1}</span>}
          </button>) })}
        {!list.length && <p class="mut">Nie ma takiego ćwiczenia.</p>}
        <button class="btn s" onClick={() => onNew(blank(q.trim(), cat || 'hpush'))}>+ Nowe{q.trim() ? `: ${q.trim()}` : ' ćwiczenie'}</button>
      </div>
    </>
  )
}
export const openForm = (e: Exercise, isNew: boolean, done: (e: Exercise) => void, onClose?: () => void) =>
  ui.open(() => <ExerciseForm key={e.id} start={e} isNew={isNew} onSave={done} onClose={onClose} />)

/** Wybór kilku ćwiczeń naraz. Okno zamyka dopiero zatwierdzenie, a kolejność zaznaczania to kolejność w treningu. */
export function openMany({ onAdd, extra, head }: { onAdd: (list: Exercise[]) => void; extra: (e: Exercise) => string; head?: () => ComponentChildren }) {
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
      <ExerciseList chosen={chosen} onPick={toggle} extra={extra} onNew={(n) => openForm(n, true, (e) => { chosen = [...chosen, e]; show() }, show)} />
    </Sheet>
  ))
  show()
}
