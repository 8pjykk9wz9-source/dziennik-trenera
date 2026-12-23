import { useState } from 'preact/hooks'
import { differ, pairKey, tidy, type Pair } from './baza'
import { describe, doJoin, doVariant, JoinNote, uses, useText } from './exercises'
import { hue } from './cats'
import { fmtSets } from './logic'
import type { Exercise } from './types'
import { H, Sheet, ui } from './ui'

/** Ostatni wynik u kogokolwiek: przypomina, o które ćwiczenie chodzi. */
function lastAny(e: Exercise): string {
  let best = 0, text = ''
  for (const s of Object.values(ui.store.data.sessions)) if (!s.deleted && s.endedAt && s.startedAt > best) for (const b of s.blocks) for (const t of b.items) if (t.exId === e.id && t.sets.length) { best = s.startedAt; text = fmtSets(t.sets, t.ex) }
  return text
}
interface Done { text: string; undo: () => void }
function Card({ p, done, answer }: { p: Pair; done?: Done; answer: (d: Done | null) => void }) {
  const [join, setJoin] = useState(false), [stay, setStay] = useState(p.keep.id), [info] = useState(() => [p.keep, p.other].map((e) => [useText(e), lastAny(e) || describe(e)].join(' · ')))
  const to = stay === p.keep.id ? p.keep : p.other, from = to === p.keep ? p.other : p.keep, main = p.main === p.keep.id ? p.keep : p.other, side = main === p.keep ? p.other : p.keep
  if (done) return <div class="after"><div><b>{done.text}</b></div><button class="chip" aria-label={`Cofnij: ${done.text}`} onClick={() => { done.undo(); setJoin(false); answer(null) }}>Cofnij</button></div>
  return (
    <div class="ask" role="group" aria-label={`${p.keep.name} i ${p.other.name}`}>
      {[p.keep, p.other].map((e, i) => { const body = <><span class="dot c" style={H(hue(e.cat))} /><span><b>{e.name}</b><small>{info[i]}</small></span></>
        return join ? <button class="duo" key={e.id} aria-pressed={stay === e.id} onClick={() => setStay(e.id)}>{body}</button> : <div class="duo" key={e.id}>{body}</div> })}
      {join ? <>
        <small>Wskaż nazwę, która zostaje.</small>
        <JoinNote from={from} to={to} />
        <div class="two"><button class="btn s" onClick={() => setJoin(false)}>Wróć</button><button class="btn" onClick={() => { const undo = doJoin(from.id, to.id); answer({ text: `Połączono: ${to.name}`, undo }) }}>Połącz</button></div>
      </> : <>
        <small>{p.match.reason}</small>
        <div class="trio">
          <button class="chip" onClick={() => setJoin(true)}>To samo</button>
          <button class="chip" onClick={() => { const undo = doVariant(side.id, main.id); answer({ text: `${side.name}: wariant „${main.name}”`, undo }) }}>Wariant</button>
          <button class="chip" onClick={() => {
            const save = (undo: boolean) => ui.store.putAll('exercises', differ(ui.store.data, p.keep.id, p.other.id, Date.now(), undo))
            save(false); answer({ text: `Różne: ${p.keep.name} i ${p.other.name}`, undo: () => save(true) })
          }}>Różne</button>
        </div>
      </>}
    </div>
  )
}
/** Krótka porcja par do rozstrzygnięcia. Nic nie dzieje się samo, a każdą odpowiedź można cofnąć. */
export function TidySheet() {
  const [seen] = useState(() => new Set<string>()), take = () => { const t = tidy(ui.store.data, uses(), 5, seen); t.pairs.forEach((p) => seen.add(pairKey(p))); return t }
  const [batch, setBatch] = useState(take), [done, setDone] = useState<Record<string, Done>>({}), left = batch.total - batch.pairs.length, ready = batch.pairs.every((p) => done[pairKey(p)])
  const [passed, setPassed] = useState(false)
  return (
    <Sheet title="Porządek w ćwiczeniach" foot={left > 0 ? <div class="two"><button class="btn s" onClick={() => ui.close()}>Na dziś dość</button><button class={ready ? 'btn' : 'btn s'} onClick={() => { if (!ready) setPassed(true); setBatch(take()); setDone({}); document.querySelector('.sheet .bd')?.scrollTo(0, 0) }}>Kolejne</button></div> : <button class="btn" onClick={() => ui.close()}>Gotowe</button>}>
      {batch.pairs.length ? <p class="mut"><b>To samo</b>: jedno ćwiczenie, dwie nazwy. <b>Wariant</b>: razem na liście, wyniki osobno. <b>Różne</b>: nie zapytam więcej.</p>
        : <section class="empty"><h2>{passed ? 'To wszystko na teraz' : 'Wszystko uporządkowane'}</h2><p>{passed ? 'Pominięte pary pokażę następnym razem.' : 'Nie widzę podobnych ćwiczeń do rozstrzygnięcia. Inne połączysz w ustawieniach ćwiczenia.'}</p></section>}
      {batch.pairs.map((p) => { const k = pairKey(p); return <Card key={k} p={p} done={done[k]} answer={(d) => setDone((all) => { const { [k]: _, ...rest } = all; return d ? { ...rest, [k]: d } : rest })} /> })}
    </Sheet>
  )
}
