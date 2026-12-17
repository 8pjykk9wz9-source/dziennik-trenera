import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'
import { CLOUD } from '../config'
import { letters, nf, range, side, unitOf } from '../logic'
import type { ExConfig } from '../types'
import { type Got, type PEx, type PItem, type PPlan, load } from './dane'
import '../style.css'

// Nowa wersja włącza się od razu: podopieczny nie ma czego stracić, a stara wersja mogłaby wisieć tygodniami.
const update = registerSW({ immediate: true, onNeedRefresh: () => void update(true) })
const day = (t: number) => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })
const SECTION: Record<string, string> = { pre: 'Przygotowanie', main: 'Główna część' }
const series = (r: Range) => `${range(r)} ${r.max === 1 ? 'seria' : r.max < 5 ? 'serie' : 'serii'}`
type Range = { min: number; max: number }
const asCfg = (e: PEx) => e as unknown as ExConfig
function goal(t: PItem, e: PEx): string {
  const p: string[] = []
  if (t.amount) p.push(e.measure === 'repsTime' ? `${range(t.amount)} × ${nf(t.secs ?? 0)} s` : `${range(t.amount)} ${unitOf(asCfg(e))}${side(asCfg(e))}`)
  if (t.load && e.weight !== 'none') p.push(`${e.weight === 'added' ? '+' : ''}${range(t.load)} ${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`)
  return p.join(' · ')
}

function Plan({ p, ex, back }: { p: PPlan; ex: Record<string, PEx>; back: () => void }) {
  const lt = letters(p)
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć">‹</button><h1 class="mid">{p.title || p.name}</h1></header>
      <main>
        <p class="mut">{p.doneAt ? `Zrobiony ${day(p.doneAt)}` : `Od trenera, ${day(p.sentAt)}`}</p>
        {p.blocks.map((b, i) => { const multi = b.items.length > 1; return (
          <section class="stk" key={i}>
            {b.section !== p.blocks[i - 1]?.section && <h2>{SECTION[b.section] ?? b.section}</h2>}
            {multi && <p class="mut"><b>Superseria {lt[i]}</b>: ćwiczenia po kolei, {series(b.sets)}{b.rest ? `, przerwa ${b.rest} s po każdej rundzie` : ''}</p>}
            {b.items.map((t, j) => { const e = ex[t.exId]; if (!e) return null; const g = goal(t, e); return (
              <div class="card" key={j}>
                <span class="lt grey">{lt[i]}{j + 1}</span>
                <span><b>{e.name}</b>
                  <small>{[!multi && series(b.sets), g, !multi && b.rest && `przerwa ${b.rest} s`].filter(Boolean).join(' · ')}</small>
                  {e.how && <small class="how">{e.how}</small>}
                  {t.note && <small>Uwaga trenera: {t.note}</small>}
                </span>
              </div>) })}
          </section>) })}
      </main>
    </>
  )
}

function App() {
  const [got, set] = useState<Got | null>(null), [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    const go = () => void load(CLOUD.url, CLOUD.key).then(set)
    go()
    const wake = () => { if (document.visibilityState === 'visible') go() }
    document.addEventListener('visibilitychange', wake); addEventListener('hashchange', go)
    return () => { document.removeEventListener('visibilitychange', wake); removeEventListener('hashchange', go) }
  }, [])
  if (!got) return <main><p class="mut">Wczytuję treningi…</p></main>
  if (!got.ok) return (
    <main><section class="empty">
      <h2>{got.why === 'dead' ? 'Ten link już nie działa' : got.why === 'offline' ? 'Brak internetu' : 'Otwórz link od trenera'}</h2>
      <p>{got.why === 'dead' ? 'Poproś trenera o nowy link.' : got.why === 'offline' ? 'Połącz się z internetem, żeby pobrać treningi.' : 'Treningi zobaczysz po otwarciu linku, który dostałeś od trenera.'}</p>
    </section></main>
  )
  const d = got.data, p = d.plans.find((x) => x.id === open)
  if (p) return <Plan p={p} ex={d.ex} back={() => setOpen(null)} />
  const todo = d.plans.filter((x) => !x.doneAt), done = d.plans.filter((x) => x.doneAt)
  const row = (x: PPlan) => (
    <button class="row" key={x.id} onClick={() => setOpen(x.id)}>
      <span class="lt grey">{x.name.slice(0, 4)}</span>
      <span><b>{x.title || x.name}</b><small>{x.doneAt ? `Zrobiony ${day(x.doneAt)}` : `Od trenera, ${day(x.sentAt)}`} · ćwiczenia: {x.blocks.reduce((a, b) => a + b.items.length, 0)}</small></span><span class="go">›</span>
    </button>)
  return (
    <>
      <header><h1>{d.name ? `Cześć, ${d.name}` : 'Twoje treningi'}</h1></header>
      <main>
        {!got.fresh && <p class="mut">Bez internetu. Pokazuję treningi z {day(got.at)}.</p>}
        <h2>Do zrobienia</h2>
        {todo.length ? <div class="stk">{todo.map(row)}</div> : <p class="mut">Nowy trening pojawi się tu, gdy trener go wyśle.</p>}
        {!!done.length && <><h2>Zrobione</h2><div class="stk">{done.map(row)}</div></>}
        <p class="mut">Zapisz ten link albo dodaj stronę do ekranu początkowego. Nie przekazuj go innym: to Twój osobisty dostęp.</p>
      </main>
    </>
  )
}
render(<App />, document.getElementById('app')!)
