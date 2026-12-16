import { useEffect, useRef, useState } from 'preact/hooks'
import { hue } from './cats'
import { ExerciseList, openForm } from './exercises'
import { addExercise, alive, editSet, finish, fmtGoal, fmtSets, fmtWeight, goalOf, hasTimer, lastSets, letters, locate, logSet, nf, range, removeSet, setComment, setCount, side, skipRest, suggest, swapExercise, toggleWatch, unitOf, watchMs, whyText, type Draft } from './logic'
import { beep, keepAwake, unlockSound } from './sound'
import type { Exercise, Session, SessionItem, SetRec } from './types'
import { Chips, Danger, H, Hold, mmss, Sheet, ui, useNow } from './ui'

const save = (s: Session) => ui.store.put('sessions', s)
const session = (id: string) => ui.store.data.sessions[id]!

/* Zmienione, ale jeszcze niezapisane wartości. Wynikiem stają się dopiero po stuknięciu „Zapisz serię”. */
const drafts = new Map<string, Partial<Draft>>()
const dkey = (t: SessionItem) => `${t.id}:${t.sets.length}`
const last = (s: Session, t: SessionItem) => lastSets(ui.store.data, s.clientId, t.exId, t.ex, s.id)
const draftOf = (s: Session, t: SessionItem): Draft => ({ ...suggest(t, last(s, t)), ...drafts.get(dkey(t)) })
const setDraft = (t: SessionItem, p: Partial<Draft>) => { drafts.set(dkey(t), { ...drafts.get(dkey(t)), ...p }); ui.notify() }

let lastLog = 0
// Po zapisie karty się przesuwają. Drugie z dwóch szybkich stuknięć trafiłoby w inny przycisk, więc je pomijamy.
addEventListener('click', (e) => { if (Date.now() - lastLog < 500) { e.stopPropagation(); e.preventDefault() } }, true)
function log(sid: string, itemId: string, zero = false) {
  const now = Date.now()
  const before = session(sid), at = locate(before, itemId)
  if (!at) return
  lastLog = now
  unlockSound()
  const d = draftOf(before, at.t)
  if (zero) { d.amount = 0; delete d.rir }
  else if (before.watch?.item === itemId) d.amount = Math.max(1, Math.round(watchMs(before.watch, now) / 1000))
  save(logSet(before, itemId, d, now))
  const set = locate(session(sid), itemId)!.t.sets.at(-1)!
  const undo = () => save({ ...removeSet(session(sid), itemId, set.id), cur: before.cur, rest: before.rest })
  if (set.amount === 0) ui.open(() => <WhySheet id={sid} item={itemId} set={set.id} undo={undo} />)
  else ui.say(`Zapisano: ${fmtSets([set], at.t.ex)}`, undo)
}

export function Work({ id }: { id: string }) {
  const s = session(id), client = ui.store.data.clients[s.clientId], lt = letters(s), main = useRef<HTMLElement>(null), first = useRef(true)
  useEffect(() => {
    const el = main.current?.querySelector('.now'), box = main.current
    if (!el || !box) return
    const r = el.getBoundingClientRect(), m = box.getBoundingClientRect()
    if (r.top < m.top || r.bottom > m.bottom) el.scrollIntoView({ block: 'center', behavior: first.current ? 'instant' : 'smooth' })
    first.current = false
  }, [s.cur])
  return (
    <>
      <header>
        <button class="ic" onClick={() => ui.go({ v: 'home' })} aria-label="Wróć">‹</button>
        <h1 class="mid">{client?.name ?? '?'}</h1><Elapsed from={s.startedAt} />
      </header>
      <main ref={main}>
        <p class="mut">{s.name} {s.title}</p>
        {!s.blocks.length && <section class="empty"><h2>Dodaj pierwsze ćwiczenie</h2><p>Ciężar podpowiem z ostatniego razu.</p></section>}
        {s.blocks.map((b, i) => (
          <section class="blk" key={b.items[0]!.id}>
            <div class="bh"><b>{b.section !== s.blocks[i - 1]?.section ? b.section : ''}</b><span>{range(b.sets)} × {b.rest ? `· przerwa ${b.rest} s` : ''}</span></div>
            {b.items.map((t, j) => {
              const p = { s, t, goal: goalOf(b, t), label: `${lt[i]}${j + 1}` }
              return s.cur === t.id ? <Now key={t.id} {...p} /> : <Line key={t.id} {...p} />
            })}
          </section>
        ))}
        {!!s.blocks.length && !s.cur && <section class="empty"><h2>Wszystkie serie z planu zapisane</h2><p>Dodaj ćwiczenie albo zakończ trening.</p></section>}
      </main>
      <footer>
        <RestBar s={s} />
        <div class="two">
          <button class="btn s" onClick={() => ui.open(() => <AddSheet id={id} />)}>+ Ćwiczenie</button>
          <button class="btn" onClick={() => ui.open(() => <FinishSheet id={id} />)}>Zakończ</button>
        </div>
      </footer>
    </>
  )
}
function Elapsed({ from }: { from: number }) { return <span class="mut num">{Math.floor((useNow(5000) - from) / 60000)} min</span> }

interface ItemProps { s: Session; t: SessionItem; goal: number; label: string }
function Line({ s, t, goal, label }: ItemProps) {
  const done = t.sets.length >= goal, d = draftOf(s, t)
  return (
    <div class={`it${done ? ' ok' : ''}`}>
      <button class="o" onClick={() => save({ ...s, cur: t.id, watch: null })}>
        <span class="lt c" style={H(hue(t.ex.cat))}>{label}</span>
        <span><b>{t.ex.name}</b><small>{t.sets.length ? fmtSets(t.sets, t.ex) : `${fmtSets([{ ...d, id: '', at: 0, by: '' }], t.ex)}${side(t.ex)}`}{t.note && ` · ${t.note}`}{whyText(t) && ` · 0: ${whyText(t)}`}{t.comment && ` · „${t.comment}”`}</small></span>
      </button>
      <button class="q num" aria-label={`Zapisz serię: ${t.ex.name}`} onClick={() => log(s.id, t.id)}><i>{done ? (t.sets.length ? '✓' : '–') : `${t.sets.length}/${goal}`}</i></button>
    </div>
  )
}
function Now({ s, t, goal, label }: ItemProps) {
  const e = t.ex, d = draftOf(s, t), prev = last(s, t), watching = s.watch?.item === t.id
  const goalText = [fmtGoal(t, e), t.note].filter(Boolean).join(' · ')
  const bump = (f: 'weight' | 'amount' | 'secs', dir: number) => {
    const step = f === 'weight' ? e.step : f === 'amount' && e.measure === 'time' ? 5 : 1
    const now = draftOf(session(s.id), t)
    setDraft(t, { [f]: Math.max(f === 'secs' ? 1 : 0, Math.round(((now[f] ?? 0) + dir * step) * 100) / 100) })
  }
  const step = (f: 'weight' | 'amount' | 'secs', value: string, unit: string, name: string) => (
    <div class="stp num">
      <Hold label={`${name}: mniej`} text="−" onStep={() => bump(f, -1)} />
      <button class="v" aria-label={`${name}: wybierz`} onClick={() => ui.open(() => <Pick title={name} unit={unit} value={d[f] ?? null} step={f === 'weight' ? e.step : f === 'amount' && e.measure === 'time' ? 5 : 1} zero={f !== 'secs'}
        used={f === 'weight' ? [...prev, ...t.sets].flatMap((x) => x.weight ?? []) : []} onPick={(v) => { setDraft(t, { [f]: v }); ui.close() }} />)}>{value}<small>{unit}</small></button>
      <Hold label={`${name}: więcej`} text="+" onStep={() => bump(f, 1)} />
    </div>
  )
  return (
    <div class="now c" style={H(hue(e.cat))}>
      <div class="t"><span class="lt">{label}</span><span><b>{e.name}</b>{goalText && <small>cel {goalText}</small>}{t.comment && <small>„{t.comment}”</small>}</span>
        <button class="ic" aria-label="Opcje ćwiczenia" onClick={() => ui.open(() => <ItemSheet id={s.id} item={t.id} />)}>⋯</button></div>
      {!!prev.length && <p class="last">Ostatnio <b>{fmtSets(prev, e)}</b></p>}
      {e.weight !== 'none' && step('weight', d.weight === null ? '—' : `${e.weight === 'added' ? '+' : ''}${nf(d.weight)}`, e.weight === 'perHand' ? `${e.unit} / rękę` : e.unit, 'Ciężar')}
      {watching ? <StopWatch s={s} /> : step('amount', nf(d.amount), unitOf(e) + side(e), e.measure === 'time' ? 'Czas' : e.measure === 'distance' ? 'Dystans' : 'Powtórzenia')}
      {e.measure === 'repsTime' && step('secs', nf(d.secs), 's każde', 'Czas powtórzenia')}
      {hasTimer(e) && !watching && <button class="last mid" onClick={() => { unlockSound(); save({ ...s, watch: { item: t.id, at: Date.now() } }) }}>Włącz stoper</button>}
      {e.rir && <div class="rir"><span>RIR</span>{[0, 1, 2, 3, 4].map((r) => <button key={r} aria-pressed={d.rir === r} onClick={() => setDraft(t, { rir: d.rir === r ? undefined : r })}>{r}</button>)}</div>}
      <div class="two"><button class="save" onClick={() => log(s.id, t.id)}>Zapisz serię {t.sets.length + 1}{t.sets.length < goal ? ` z ${goal}` : ''}</button>
        <button class="save nil fit" aria-label="Seria niewykonana, zapisz 0" onClick={() => log(s.id, t.id, true)}>0</button></div>
      {whyText(t) && <p class="last">0 {unitOf(e)}: {whyText(t)}</p>}
      {!!t.sets.length && <div class="sets num">{t.sets.map((x, n) => (
        <button key={x.id} aria-label={`Popraw serię ${n + 1}`} onClick={() => ui.open(() => <SetSheet id={s.id} item={t.id} set={x.id} n={n + 1} />)}>{chip(x, t)}</button>
      ))}</div>}
    </div>
  )
}
const chip = (x: SetRec, t: SessionItem) => `${fmtSets([x], t.ex)}${x.rir !== undefined ? ` · RIR ${x.rir}` : ''}`
function StopWatch({ s }: { s: Session }) {
  const now = useNow(250), w = s.watch!, set = (watch: Session['watch']) => save({ ...session(s.id), watch })
  return (
    <>
      <div class="stp watch num" role="timer">{mmss(watchMs(w, now) / 1000)}{w.stop !== undefined && <small>pauza</small>}</div>
      <div class="two">
        <button class="last mid" onClick={() => set(toggleWatch(w, Date.now()))}>{w.stop === undefined ? 'Pauza' : 'Wznów'}</button>
        <button class="last mid" onClick={() => { set({ item: w.item, at: Date.now() }); ui.say('Stoper ruszył od zera', () => set(w)) }}>Od nowa</button>
        <button class="last mid" onClick={() => set(null)}>Wyłącz</button>
      </div>
    </>
  )
}

function RestBar({ s }: { s: Session }) {
  const now = useNow(250), r = s.rest, left = r ? Math.min(r.len, (r.end - now) / 1000) : 0, over = !!r && left <= 0
  const beeped = useRef(r && r.end < now ? r.end : 0)
  const awake = (!!r && !over) || (!!s.watch && s.watch.stop === undefined)
  useEffect(() => { void keepAwake(awake); return () => { void keepAwake(false) } }, [r?.end, awake])
  useEffect(() => { if (r && over && beeped.current !== r.end) { beeped.current = r.end; beep() } }, [over, r?.end])
  if (!r || left < -20) return null
  return (
    <div class={`rest${over ? ' end' : ''}`} role="timer">
      <i style={{ width: `${Math.min(100, Math.max(0, (left / r.len) * 100))}%` }} />
      <strong class="num">{over ? 'Następna seria' : mmss(Math.ceil(left))}</strong>
      <button onClick={() => { const end = Math.max(r.end, Date.now()) + 30000; save({ ...s, rest: { end, len: Math.max(r.len, (end - Date.now()) / 1000) } }) }} aria-label="Dodaj 30 sekund przerwy">+30</button>
      <button onClick={() => save({ ...s, rest: null })}>{over ? 'OK' : 'Pomiń'}</button>
    </div>
  )
}

/* ---- arkusze ---- */
function Pick({ title, unit, value, step, zero, used, onPick }: { title: string; unit: string; value: number | null; step: number; zero: boolean; used: number[]; onPick: (v: number) => void }) {
  const [text, setText] = useState('')
  const base = value ?? 0, lo = base > step * 12 ? base - step * 12 : zero ? 0 : step
  const grid = Array.from({ length: 30 }, (_, i) => Math.round((lo + i * step) * 100) / 100)
  const field = useRef<HTMLInputElement>(null)
  const read = (v: string) => { const n = Number(v.trim().replace(',', '.')); return v.trim() && n >= (zero ? 0 : 0.01) && n < 10000 ? n : null }
  const cell = (n: number) => <button key={n} aria-pressed={n === value} onClick={() => onPick(n)}>{nf(n)}</button>
  const uniq = [...new Set(used)].sort((a, b) => a - b)
  return (
    <Sheet title={`${title}, ${unit}`}>
      {!!uniq.length && <div><span class="lab">Używane ostatnio</span><div class="grid num">{uniq.map(cell)}</div></div>}
      <div class="grid num">{grid.map(cell)}</div>
      <form class="two" onSubmit={(e) => { e.preventDefault(); const n = read(field.current!.value); if (n !== null) onPick(n) }}>
        <input ref={field} inputMode="decimal" placeholder="Inna wartość" aria-label="Inna wartość" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <button class="btn fit" disabled={read(text) === null}>OK</button>
      </form>
    </Sheet>
  )
}
const REASONS = ['Ból lub kontuzja', 'Złe samopoczucie', 'Zła technika', 'Za duży ciężar', 'Niewygodne ćwiczenie', 'Brak czasu']
function Why({ value, onValue }: { value: string; onValue: (v: string) => void }) {
  const parts = value.split(', ').filter(Boolean)
  return (
    <>
      <div class="chips w">{REASONS.map((r) => <button class="chip" key={r} aria-pressed={parts.includes(r)} onClick={() => onValue((parts.includes(r) ? parts.filter((x) => x !== r) : [...parts, r]).join(', '))}>{r}</button>)}</div>
      <label><span class="lab">Powód, własnymi słowami</span><textarea rows={2} value={value} onInput={(e) => onValue(e.currentTarget.value)} /></label>
    </>
  )
}
function WhySheet({ id, item, set, undo }: { id: string; item: string; set: string; undo: () => void }) {
  const at = locate(session(id), item), x = at?.t.sets.find((q) => q.id === set)
  if (!at || !x) return <Sheet title="Seria usunięta">{null}</Sheet>
  return (
    <Sheet title={`Dlaczego 0 ${unitOf(at.t.ex)}?`}>
      <p class="mut">Seria jest już zapisana. Powód możesz pominąć.</p>
      <Why value={x.why ?? ''} onValue={(why) => save(editSet(session(id), item, set, { why }))} />
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      {at.t.sets.length < goalOf(at.b, at.t) && <button class="btn s" onClick={() => { save(skipRest(session(id), item)); ui.close() }}>Nie rób więcej serii tego ćwiczenia</button>}
      <button class="btn s" onClick={() => { undo(); ui.close() }}>Cofnij zapis</button>
    </Sheet>
  )
}
export function SetSheet({ id, item, set, n }: { id: string; item: string; set: string; n: number }) {
  const t = locate(session(id), item)?.t, x = t?.sets.find((q) => q.id === set)
  if (!t || !x) return <Sheet title="Seria usunięta">{null}</Sheet>
  const patch = (p: Partial<SetRec>) => save(editSet(session(id), item, set, p)), e = t.ex
  const self = () => ui.open(() => <SetSheet id={id} item={item} set={set} n={n} />)
  const field = (f: 'weight' | 'amount' | 'secs', label: string, unit: string, text: string) => (
    <button class="btn s" onClick={() => ui.open(() => <Pick title={label} unit={unit} value={x[f] ?? null} step={f === 'weight' ? e.step : 1} zero={f !== 'secs'} used={[]} onPick={(v) => { patch({ [f]: v }); self() }} />)}>{text}</button>
  )
  return (
    <Sheet title={`Popraw serię ${n}`}>
      <div class="two">
        {e.weight !== 'none' && field('weight', 'Ciężar', e.unit, x.weight === null ? 'Dodaj ciężar' : fmtWeight(nf(x.weight), e))}
        {field('amount', 'Ile', unitOf(e), `${nf(x.amount)} ${unitOf(e)}`)}
        {e.measure === 'repsTime' && field('secs', 'Czas', 's', `${nf(x.secs ?? 0)} s`)}
      </div>
      {x.amount === 0 && <Why value={x.why ?? ''} onValue={(why) => patch({ why })} />}
      <div><span class="lab">RIR</span><Chips options={[[-1, 'brak'], [0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']]} value={x.rir ?? -1} onPick={(r) => patch({ rir: r < 0 ? undefined : r })} /></div>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      <button class="btn d" onClick={() => { const before = session(id); save(removeSet(before, item, set)); ui.close(); ui.say('Usunięto serię', () => { const now = session(id); save({ ...now, blocks: before.blocks }) }) }}>Usuń serię</button>
    </Sheet>
  )
}
function ItemSheet({ id, item }: { id: string; item: string }) {
  const at = locate(session(id), item)
  if (!at) return <Sheet title="Ćwiczenie usunięte">{null}</Sheet>
  const { t, b } = at
  const skip = () => { const before = session(id); save(skipRest(before, item)); ui.close(); ui.say(t.sets.length ? 'Zakończono ćwiczenie' : 'Pominięto ćwiczenie', () => { const now = session(id); save({ ...now, blocks: before.blocks, cur: before.cur }) }) }
  return (
    <Sheet title={t.ex.name}>
      <label><span class="lab">Uwaga z dzisiaj</span><textarea rows={2} value={t.comment ?? ''} onInput={(e) => save(setComment(session(id), item, e.currentTarget.value))} /></label>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      <button class="btn s" onClick={() => ui.open(() => <SwapSheet id={id} item={item} />)}>Zamień na inne ćwiczenie</button>
      {t.sets.length < goalOf(b, t) && <button class="btn s" onClick={skip}>{t.sets.length ? 'Nie rób więcej serii' : 'Pomiń ćwiczenie'}</button>}
    </Sheet>
  )
}
function SwapSheet({ id, item }: { id: string; item: string }) {
  const s = session(id)
  const swap = (e: Exercise) => {
    const before = session(id)
    for (const k of drafts.keys()) if (k.startsWith(`${item}:`)) drafts.delete(k)
    save(swapExercise(before, item, e)); ui.close()
    ui.say('Zamieniono ćwiczenie', () => save({ ...session(id), blocks: before.blocks, cur: before.cur }))
  }
  return (
    <Sheet title="Zamień na">
      <ExerciseList onPick={swap} onNew={(e) => openForm(e, true, swap)} extra={(e) => fmtSets(lastSets(ui.store.data, s.clientId, e.id, e), e)} />
    </Sheet>
  )
}
function AddSheet({ id }: { id: string }) {
  const [sup, setSup] = useState(false), s = session(id)
  const add = (e: Exercise) => { save(addExercise(session(id), e, sup)); ui.close() }
  return (
    <Sheet title="Dodaj ćwiczenie">
      {s.cur && <Chips options={[[0, 'Osobno'], [1, 'W superserii z bieżącym']]} value={sup ? 1 : 0} onPick={(v) => setSup(v === 1)} />}
      <ExerciseList onPick={add} onNew={(e) => openForm(e, true, add)} extra={(e) => fmtSets(lastSets(ui.store.data, s.clientId, e.id, e), e)} />
    </Sheet>
  )
}
function FinishSheet({ id }: { id: string }) {
  const n = setCount(session(id))
  const drop = () => { ui.store.remove('sessions', id); ui.go({ v: 'home' }) }
  return (
    <Sheet title="Zakończyć trening?">
      {n ? <>
        <p>Zapisane serie: <b>{n}</b>. Ćwiczenia bez serii nie trafią do historii.</p>
        <button class="btn" onClick={() => { save(finish(session(id), Date.now())); ui.go({ v: 'sess', id }) }}>Zakończ i zapisz</button>
        <Danger label="Odrzuć cały trening" onConfirm={drop} />
      </> : <><p>Nie ma jeszcze żadnej serii.</p><Danger label="Odrzuć trening" onConfirm={drop} /></>}
    </Sheet>
  )
}
export const liveSessions = () => alive(ui.store.data.sessions).filter((s) => !s.endedAt).sort((a, b) => a.startedAt - b.startedAt)
