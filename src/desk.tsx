import { useState } from 'preact/hooks'
import { catName, hue } from './cats'
import { alive, fmtSets, history, progress, side, summaryText, TRENDS, type ExProgress, type Trend } from './logic'
import { Avatar, Chips, H, Sheet, ui, when } from './ui'

const DAY = 86400000
const PERIODS: [number, string][] = [[30, '30 dni'], [90, '90 dni'], [0, 'Wszystko']]
/** Okres jest wspólny dla listy i podopiecznego. */
let period = 90
const since = (days: number) => (days ? Date.now() - days * DAY : 0)
const Period = ({ value, set }: { value: number; set: (n: number) => void }) => <Chips options={PERIODS} value={value} onPick={(n) => { period = n; set(n) }} />
const Badge = ({ t, n }: { t: Trend; n?: number }) => <span class={`tr ${n === 0 ? 'zero' : t}`}><i aria-hidden="true">{TRENDS[t][0]}</i> {n === undefined ? TRENDS[t][1] : <><span class="num">{n}</span><span class="sr"> {TRENDS[t][1]}</span></>}</span>
const count = (p: ExProgress[], t: Trend) => p.filter((x) => x.trend === t).length
const ago = (t: number) => {
  const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / DAY)
  return d <= 0 ? 'dzisiaj' : d === 1 ? 'wczoraj' : `${d} dni temu`
}

export function Side({ openData }: { openData: () => void }) {
  const v = ui.view, at = v.v === 'lib' ? 'lib' : v.v === 'plans' || (v.v === 'plan' && !ui.store.data.plans[v.id]?.clientId) ? 'plans' : 'home'
  return (
    <aside>
      <b class="logo">Dziennik trenera</b>
      <button aria-pressed={at === 'home'} onClick={() => ui.go({ v: 'home' })}>Podopieczni</button>
      <button aria-pressed={at === 'plans'} onClick={() => ui.go({ v: 'plans' })}>Plany</button>
      <button aria-pressed={at === 'lib'} onClick={() => ui.go({ v: 'lib' })}>Ćwiczenia</button>
      <button class="end" onClick={openData}>Dane i konto</button>
    </aside>
  )
}

type Sort = 'name' | 'n' | 'last' | 'up' | 'stall'
/** Wszyscy podopieczni naraz: ile trenują i czy ich wyniki rosną. */
export function Overview() {
  const [days, setDays] = useState(period), [sort, setSort] = useState<Sort>('name')
  const rows = alive(ui.store.data.clients).map((c) => {
    const all = history(ui.store.data, c.id), p = progress(all, since(days), ui.store.data)
    return { c, all: all.length, n: all.filter((s) => s.startedAt >= since(days)).length, last: all[0], p, up: count(p, 'up'), stall: count(p, 'same') + count(p, 'down') }
  })
  const by: Record<Sort, (a: typeof rows[0], b: typeof rows[0]) => number> = {
    name: () => 0, n: (a, b) => b.n - a.n, last: (a, b) => (a.last?.startedAt ?? 0) - (b.last?.startedAt ?? 0), up: (a, b) => b.up - a.up, stall: (a, b) => b.stall - a.stall,
  }
  rows.sort((a, b) => by[sort](a, b) || a.c.name.localeCompare(b.c.name, 'pl'))
  const Th = ({ k, children }: { k: Sort; children: string }) => <th scope="col" aria-sort={sort === k ? (k === 'name' || k === 'last' ? 'ascending' : 'descending') : undefined}><button onClick={() => setSort(k)}>{children}{sort === k && <span aria-hidden="true"> ▾</span>}</button></th>
  return (
    <section class="stk">
      <div class="bar"><p class="mut">Progres: pierwszy i ostatni wynik ćwiczenia w wybranym okresie.</p><Period value={days} set={setDays} /></div>
      <table>
        <thead><tr><Th k="name">Podopieczny</Th><Th k="n">Treningi</Th><Th k="last">Ostatni trening</Th><Th k="up">Progres</Th><Th k="stall">Bez progresu</Th></tr></thead>
        <tbody>{rows.map(({ c, n, all, last, p, up }) => (
          <tr key={c.id} onClick={() => ui.go({ v: 'client', id: c.id })}>
            <td><button class="who" onClick={(e) => { e.stopPropagation(); ui.go({ v: 'client', id: c.id }) }}><Avatar name={c.name} h={c.hue} /><b>{c.name}</b></button></td>
            <td class="num"><b>{n}</b>{!!days && <small>łącznie {all}</small>}</td>
            <td>{last ? <>{last.approx ? 'ok. ' : ''}{ago(last.startedAt)}<small>{last.name} {last.title}</small></> : <span class="mut">Jeszcze bez treningu</span>}</td>
            {p.some((x) => x.trend !== 'new')
              ? <><td><Badge t="up" n={up} /></td><td><Badge t="same" n={count(p, 'same')} /> <Badge t="down" n={count(p, 'down')} /></td></>
              : <td colSpan={2}><span class="mut">Za mało danych</span></td>}
          </tr>))}</tbody>
      </table>
    </section>
  )
}

const ORDER: Trend[] = ['down', 'same', 'mixed', 'up', 'new']
/** Ćwiczenia jednego podopiecznego. Na górze te, które wymagają uwagi. */
export function ClientProgress({ id }: { id: string }) {
  const [days, setDays] = useState(period), [only, setOnly] = useState<Trend | ''>('')
  const all = progress(history(ui.store.data, id), since(days), ui.store.data)
  const shown = all.filter((x) => !only || x.trend === only).sort((a, b) => ORDER.indexOf(a.trend) - ORDER.indexOf(b.trend) || a.name.localeCompare(b.name, 'pl'))
  const name = (x: ExProgress) => ui.store.data.exercises[x.exId]?.name ?? x.name
  const cat = (x: ExProgress) => ui.store.data.exercises[x.exId]?.cat ?? x.last.ex.cat
  return (
    <section class="stk">
      <div class="bar"><h2>Progres na ćwiczeniach</h2><Period value={days} set={setDays} /></div>
      {!all.length ? <p class="empty">W tym okresie nie ma zakończonych treningów.</p> : <>
        <Chips options={[['' as Trend | '', `Wszystkie ${all.length}`], ...(['up', 'same', 'down', 'mixed', 'new'] as Trend[]).filter((t) => count(all, t) || t === only).map((t): [Trend, string] => [t, `${TRENDS[t][0]} ${TRENDS[t][1]} ${count(all, t)}`])]} value={only} onPick={setOnly} />
        <table>
          <thead><tr><th scope="col">Ćwiczenie</th><th scope="col">Na początku</th><th scope="col">Ostatnio</th><th scope="col">Zmiana</th></tr></thead>
          <tbody>{shown.map((x) => { const open = () => ui.open(() => <Results x={x} name={name(x)} />); return (
            <tr key={x.exId} onClick={open}>
              <td><button class="who" onClick={(e) => { e.stopPropagation(); open() }}><span class="dot c" style={H(hue(cat(x)))} /><span><b>{name(x)}</b><small>{catName(cat(x))}{x.apart && ' · dawny zapis'}</small></span></button></td>
              <td class="num">{x.trend === 'new' ? '–' : <>{fmtSets([x.first.best], x.first.ex)}{side(x.first.ex)}<small>{when(x.first.at, x.first.approx)}</small></>}</td>
              <td class="num">{fmtSets([x.last.best], x.last.ex)}{side(x.last.ex)}<small>{when(x.last.at, x.last.approx)}</small></td>
              <td><Badge t={x.trend} /></td>
            </tr>) })}</tbody>
        </table>
        <p class="mut">Liczy się najlepsza seria z treningu: największy ciężar, a przy równym więcej powtórzeń lub dłuższy czas. „Inny zakres” znaczy, że ciężar wzrósł, a powtórzenia spadły, albo odwrotnie.</p>
      </>}
    </section>
  )
}
function Results({ x, name }: { x: ExProgress; name: string }) {
  return (
    <Sheet title={name}>
      <div class="stk">{[...x.results].reverse().map((r) => (
        <button class="row sm" key={r.sid} onClick={() => ui.go({ v: 'sess', id: r.sid })}><span class="num res"><b>{fmtSets(r.sets, r.ex)}{side(r.ex)}</b><small>{when(r.at, r.approx)}{r.ex.name !== name && ` · ${r.ex.name}`}</small></span><span class="go">›</span></button>))}</div>
    </Sheet>
  )
}

/** Jedna strona zwykłego tekstu, którą agent AI przeczyta bez klikania. */
export function Summary({ id }: { id: string }) {
  const [days, setDays] = useState(0), text = summaryText(ui.store.data, id, since(days), Date.now())
  const copy = async () => { try { await navigator.clipboard.writeText(text); ui.say('Skopiowano podsumowanie') } catch { ui.say('Nie udało się skopiować') } }
  return (
    <>
      <header><button class="ic" onClick={() => ui.go({ v: 'client', id })} aria-label="Wróć">‹</button><h1 class="mid">Podsumowanie dla AI</h1></header>
      <main>
        <p>{ui.store.data.clients[id]!.name}. Nie dodajemy imienia, telefonu ani e-maila, ale sprawdź, czy ktoś nie wpisał ich w tytule, celu lub uwagach. Tekst zawiera też uwagi o bólu i kontuzjach, więc wklejaj go tylko tam, gdzie ta osoba się na to zgodziła.</p>
        <Chips options={PERIODS} value={days} onPick={setDays} />
        <button class="btn" onClick={copy}>Kopiuj tekst</button>
        <article aria-label="Treść podsumowania"><pre class="note">{text}</pre></article>
      </main>
    </>
  )
}
