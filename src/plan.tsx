import { useState } from 'preact/hooks'
import { hue } from './cats'
import { Grip, type Slot } from './drag'
import { ExerciseList, openForm } from './exercises'
import { addToPlan, dropItem, editBlock, editItem, fmtSets, fmtWeight, history, joinPrev, lastSets, letters, moveBlock, moveItem, newPlan, newTemplate, nf, norm, range, removeItem, setSection, side, splitItem, stale, startSession, templates, unitOf, usedWeights } from './logic'
import { Pick } from './pick'
import type { Exercise, Plan, PlanItem, Session } from './types'
import { Chips, Danger, H, isWide, Sheet, ui, when } from './ui'

const plan = (id: string) => ui.store.data.plans[id]!
const put = (p: Plan) => ui.store.put('plans', p)
export const start = (client: string, p: Plan | null) => {
  const s = startSession(ui.store.data, client, p, Date.now()); ui.store.put('sessions', s); ui.go({ v: 'work', id: s.id })
}
const size = (p: Plan) => `Ćwiczenia: ${p.blocks.reduce((a, b) => a + b.items.length, 0)}`
export function NewPlanSheet({ client }: { client: string }) {
  const make = (from: Plan | Session | null) => { const p = newPlan(ui.store.data, client, from); put(p); ui.go({ v: 'plan', id: p.id }) }
  const done = history(ui.store.data, client), plans = templates(ui.store.data).filter((p) => p.blocks.length)
  const [from, set] = useState(done.length ? 'past' : 'plan')
  return (
    <Sheet title="Ułóż trening">
      <button class="btn" onClick={() => make(null)}>Od zera</button>
      <div><span class="lab">Albo na podstawie</span><Chips options={[['past', 'Poprzedniego treningu'], ['plan', 'Planu']]} value={from} onPick={set} /></div>
      <div class="stk">
        {from === 'past' ? done.map((s) => <button class="row sm" key={s.id} onClick={() => make(s)}><span class="lt grey">{s.name.slice(0, 4)}</span><span><b>{s.title || s.name}</b><small>{when(s.startedAt, s.approx)}</small></span><span class="go">›</span></button>)
          : plans.map((p) => <button class="row sm" key={p.id} onClick={() => make(p)}><span class="lt grey">≡</span><span><b>{p.title || 'Bez nazwy'}</b><small>{size(p)}</small></span><span class="go">›</span></button>)}
        {from === 'past' && !done.length && <p class="mut">Ta osoba nie ma jeszcze zakończonego treningu.</p>}
        {from === 'plan' && !plans.length && <p class="mut">Nie masz jeszcze planów. Zrobisz je w zakładce Plany albo z treningu w historii.</p>}
      </div>
    </Sheet>
  )
}
/** Nazwa nowego planu: pustego albo zrobionego z treningu. */
export function TemplateSheet({ from }: { from: Plan | Session | null }) {
  const [name, set] = useState(from?.title ?? ''), title = name.trim(), twin = templates(ui.store.data).some((p) => norm(p.title) === norm(title))
  return (
    <Sheet title={from ? 'Zapisz jako plan' : 'Nowy plan'}>
      <form class="stk" onSubmit={(e) => {
        e.preventDefault(); if (!title || twin) return
        const p = newTemplate(title, from); put(p)
        if (from) { ui.close(); ui.say(`Zapisano w Planach: ${title}`) } else ui.go({ v: 'plan', id: p.id })
      }}>
        <label><span class="lab">Nazwa planu</span><input autoFocus autocomplete="off" maxLength={60} placeholder="np. Klatka" value={name} onInput={(e) => set(e.currentTarget.value)} /></label>
        {from && <p class="mut">Plan użyjesz u każdego podopiecznego. Ciężary i uwagi tej osoby do niego nie przejdą.</p>}
        {title && twin && <p class="err" role="alert">Plan o tej nazwie już jest. Wpisz inną.</p>}
        <button class="btn" disabled={!title || twin}>{from ? 'Zapisz plan' : 'Dalej'}</button>
      </form>
    </Sheet>
  )
}
export function Templates() {
  const list = templates(ui.store.data), add = () => ui.open(() => <TemplateSheet from={null} />)
  return (
    <>
      <header><h1>Plany</h1>{isWide() && <button class="btn" onClick={add}>+ Nowy plan</button>}</header>
      <main class="lib">
        {!list.length && <section class="empty"><h2>Nie masz jeszcze planów</h2><p>Plan to gotowy szablon, np. „Klatka” albo „Plecy”. Układasz z niego treningi dla różnych osób. Możesz go też zrobić z treningu w historii.</p></section>}
        <div class="stk list">{list.map((p) => (
          <button class="row" key={p.id} onClick={() => ui.go({ v: 'plan', id: p.id })}><span class="res"><b>{p.title || 'Bez nazwy'}</b><small>{size(p)}</small></span><span class="go">›</span></button>))}
        </div>
        {!isWide() && <button class="btn s" onClick={add}>+ Nowy plan</button>}
      </main>
    </>
  )
}

/** Układanie: treningu jednej osoby albo planu dla wszystkich. */
export function PlanView({ id }: { id: string }) {
  const p = plan(id), client = p.clientId ?? '', lt = letters(p), n = p.blocks.length
  const leave = () => ui.go(client ? { v: 'client', id: client } : { v: 'plans' })
  const back = () => { if (!plan(id).blocks.length) ui.store.remove('plans', id); leave() }
  const add = (e: Exercise) => { put(addToPlan(plan(id), e)); ui.close() }
  const openAdd = () => ui.open(() => <Sheet title="Dodaj ćwiczenie"><ExerciseList onPick={add} onNew={(e) => openForm(e, true, add)} extra={(e) => fmtSets(lastSets(ui.store.data, client, e.id, e), e)} /></Sheet>)
  const change = (next: Plan, text: string) => {
    const before = plan(id)
    if (JSON.stringify(next.blocks) === JSON.stringify(before.blocks)) return
    put(next); ui.say(text, () => put({ ...plan(id), blocks: before.blocks }))
  }
  /** Miejsca, w które można upuścić ćwiczenie. Cała superseria trafia tylko między bloki. */
  const slots = (whole: boolean) => (list: HTMLElement): Slot[] => {
    const top = list.getBoundingClientRect().top, at = (el: Element) => { const r = el.getBoundingClientRect(); return { a: r.top - top, b: r.bottom - top } }
    const out: Slot[] = []
    let prev = 0
    list.querySelectorAll('.blk').forEach((el, i) => {
      const b = plan(id).blocks[i]!, before = plan(id).blocks[i - 1], rows = [...el.querySelectorAll('.it')].map(at), first = at(el.querySelector('.sup, .it')!).a
      if (before && before.section !== b.section) out.push({ y: prev + 4, to: { i, j: null, section: before.section }, text: `Osobno, ${before.section}` }, { y: first - 3, to: { i, j: null, section: b.section }, text: `Osobno, ${b.section}` })
      else out.push({ y: before ? (prev + first) / 2 : first - 3, to: { i, j: null, section: b.section }, text: 'Osobno' })
      if (!whole && rows.length > 1) rows.forEach((r, j) => {
        out.push({ y: j ? (rows[j - 1]!.b + r.a) / 2 : r.a + 12, to: { i, j }, text: `W superserii ${lt[i]}` })
        if (j === rows.length - 1) out.push({ y: r.b - 12, to: { i, j: j + 1 }, text: `W superserii ${lt[i]}` })
      })
      prev = rows.at(-1)!.b
      if (i === n - 1) out.push({ y: prev + 8, to: { i: n, j: null, section: b.section }, text: 'Osobno' })
    })
    return out
  }
  const pickBlock = (i: number, f: 'sets' | 'rest') => ui.open(() => {
    const b = plan(id).blocks[i]
    if (!b) return <Sheet title="Ćwiczenie usunięte">{null}</Sheet>
    const set = (x: Parameters<typeof editBlock>[2]) => { put(editBlock(plan(id), i, x)); ui.close() }
    return f === 'sets' ? <Pick title="Serie" unit={`blok ${lt[i]}`} list={[1, 2, 3, 4, 5, 6, 7, 8]} step={1} min={1} ranged value={b.sets} onPick={(r) => set({ sets: { min: Math.min(20, Math.round(r.min)), max: Math.min(20, Math.round(r.max)) } })} />
      : <Pick title="Przerwa" unit="s" list={[0, 30, 45, 60, 75, 90, 120, 150, 180, 240]} step={1} value={{ min: b.rest, max: b.rest }} onPick={(r) => set({ rest: r.min })} />
  })
  const pickItem = (i: number, j: number, f: 'amount' | 'secs' | 'load') => ui.open(() => {
    const t = plan(id).blocks[i]?.items[j], e = t && ui.store.data.exercises[t.exId]
    if (!t || !e) return <Sheet title="Ćwiczenie usunięte">{null}</Sheet>
    const set = (x: Partial<PlanItem>) => { put(editItem(plan(id), i, j, x)); ui.close() }
    if (f === 'secs') return <Pick title="Czas powtórzenia" unit="s" step={1} min={0.01} value={{ min: t.secs ?? 5, max: t.secs ?? 5 }} onPick={(r) => set({ secs: r.min })} />
    if (f === 'amount') return <Pick title={e.name} unit={unitOf(e)} step={e.measure === 'time' ? 5 : 1} min={0.01} ranged value={t.amount} onPick={(amount) => set({ amount })} clear={{ text: 'Bez celu', on: () => set({ amount: null }) }} />
    return <Pick title={e.name} unit={`${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`} step={e.step} weight ranged used={usedWeights(ui.store.data, client, e.id, e)} value={t.load} onPick={(load) => set({ load })} clear={{ text: 'Bez ustalonego ciężaru', on: () => set({ load: null }) }} />
  })
  const grip = (label: string, i: number, j: number | null) => {
    const blocks = p.blocks
    return <Grip label={`Przesuń: ${label}`} slots={slots(j === null)}
      onStep={(d) => put(j === null ? moveBlock(plan(id), i, d) : moveItem(plan(id), i, j, d))}
      // Gdy w trakcie przeciągania plan zmieni się z innego urządzenia, numery już nie pasują.
      onDrop={(to) => { if (plan(id).blocks === blocks) change(dropItem(plan(id), i, j, to), 'Zmieniono kolejność') }} />
  }
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć">‹</button><h1 class="mid">{client ? `${ui.store.data.clients[client]?.name}: trening` : 'Plan'}</h1></header>
      <main class="client">
        <section class="stk">
          {client ? <div class="two"><label class="nm"><span class="lab">Nazwa</span><input maxLength={12} value={p.name} onInput={(e) => put({ ...plan(id), name: e.currentTarget.value })} /></label>
            <label><span class="lab">Opis</span><input maxLength={60} placeholder="np. Klatka, łapy" value={p.title} onInput={(e) => put({ ...plan(id), title: e.currentTarget.value })} /></label></div>
            : <><label><span class="lab">Nazwa planu</span><input maxLength={60} placeholder="np. Klatka" value={p.title} onInput={(e) => put({ ...plan(id), title: e.currentTarget.value })} /></label>
              <p class="mut">Szablon dla wszystkich podopiecznych. Zmiany nie ruszają treningów, które już z niego powstały.</p></>}
          {!n && <section class="empty"><h2>Dodaj pierwsze ćwiczenie</h2><p>{client ? 'Serie, powtórzenia i ciężar' : 'Serie, powtórzenia i przerwę'} ustawisz od razu na liście.</p></section>}
          {!!n && <p class="mut">Przeciągnij za kropki, żeby zmienić kolejność. Stuknij nazwę, żeby zamienić ćwiczenie albo dopisać uwagę.</p>}
          <div class="plan" data-list>{p.blocks.map((b, i) => (
            <section class="blk" key={b.items[0]!.exId + i} {...(b.items.length > 1 && { 'data-drag': '' })}>
              {b.section !== p.blocks[i - 1]?.section && <div class="bh"><b>{b.section}</b></div>}
              <div class="sup">{b.items.length > 1 && grip(`superseria ${lt[i]}, ${b.section}`, i, null)}<span>{b.items.length > 1 && `Superseria ${lt[i]}`}</span>
                <button class="val" aria-label={`Serie ${lt[i]}, ${b.section}: ${range(b.sets)}`} onClick={() => pickBlock(i, 'sets')}>Serie: {range(b.sets)}</button>
                <button class="val" aria-label={`Przerwa ${lt[i]}, ${b.section}: ${b.rest} s`} onClick={() => pickBlock(i, 'rest')}>{b.rest ? `Przerwa: ${b.rest} s` : 'Bez przerwy'}</button></div>
              {b.items.map((t, j) => { const e = ui.store.data.exercises[t.exId]; if (!e) return null
                const prev = fmtSets(lastSets(ui.store.data, client, e.id, e), e)
                return (
                  <div class="it" key={t.exId + j} data-drag>
                    {grip(e.name, i, j)}
                    <div class="ed">
                      <button class="o" onClick={() => ui.open(() => <ItemEdit id={id} i={i} j={j} />)}>
                        <span class="lt c" style={H(hue(e.cat))}>{lt[i]}{j + 1}</span>
                        <span><b>{e.name}</b>{(t.note || prev) && <small>{[t.note, prev && `ostatnio ${prev}`].filter(Boolean).join(' · ')}</small>}</span>
                      </button>
                      <div class="vals num">
                        <button class={`val${t.amount ? '' : ' no'}`} aria-label={`Cel: ${e.name}`} onClick={() => pickItem(i, j, 'amount')}>{t.amount ? `${range(t.amount)} ${e.measure === 'repsTime' ? '×' : unitOf(e)}${side(e)}` : '+ cel'}</button>
                        {e.measure === 'repsTime' && <button class="val" aria-label={`Czas powtórzenia: ${e.name}`} onClick={() => pickItem(i, j, 'secs')}>{nf(t.secs ?? 5)} s</button>}
                        {client && e.weight !== 'none' && <button class={`val${t.load ? '' : ' no'}`} aria-label={`Ciężar: ${e.name}`} onClick={() => pickItem(i, j, 'load')}>{t.load ? fmtWeight(range(t.load), e) : '+ ciężar'}</button>}
                      </div>
                    </div>
                    <button class="ar x" aria-label={`Usuń: ${e.name}`} onClick={() => change(removeItem(plan(id), i, j), `Usunięto: ${e.name}`)}>×</button>
                  </div>) })}
            </section>
          ))}</div>
        </section>
        <div class="rail">
          {client && <Hints id={id} client={client} />}
          {client && !!n && <button class="btn s" onClick={() => ui.open(() => <TemplateSheet from={plan(id)} />)}>Zapisz też jako plan</button>}
          <Danger label={client ? 'Usuń trening' : 'Usuń plan'} onConfirm={() => { ui.store.remove('plans', id); leave() }} />
          {isWide() && <p class="mut">Zmiany zapisują się same.</p>}
        </div>
      </main>
      <footer><div class="two"><button class="btn s" onClick={openAdd}>+ Ćwiczenie</button>{client ? <button class="btn" disabled={!n} onClick={() => start(client, plan(id))}>Zacznij trening</button> : <button class="btn" onClick={back}>Gotowe</button>}</div></footer>
    </>
  )
}

const HINTS = 'dziennik-podpowiedzi'
const hintsOn = () => { try { return localStorage.getItem(HINTS) !== 'nie' } catch { return true } }
function Hints({ id, client }: { id: string; client: string }) {
  const [on, set] = useState(hintsOn), p = plan(id)
  const list = stale(ui.store.data, client, Date.now(), p.blocks.flatMap((b) => b.items.map((t) => t.exId)))
  if (!list.length) return null
  const flip = (v: boolean) => { set(v); try { localStorage.setItem(HINTS, v ? 'tak' : 'nie') } catch { /* tylko wygoda */ } }
  if (!on) return <button class="btn s" onClick={() => flip(true)}>Pokaż dawno nierobione</button>
  return (
    <section class="stk">
      <div class="bar"><h2>Dawno nierobione</h2><button class="chip" onClick={() => flip(false)}>Ukryj</button></div>
      {list.map((x) => (
        <button class="row sm" key={x.e.id} aria-label={`Dodaj: ${x.e.name}`} onClick={() => put(addToPlan(plan(id), x.e))}>
          <span class="dot c" style={H(hue(x.e.cat))} /><span><b>{x.e.name}</b><small>{x.days} dni temu{x.sets.length ? ` · ${fmtSets(x.sets, x.ex)}` : ''}</small></span><span class="go">+</span>
        </button>))}
    </section>
  )
}

function ItemEdit({ id, i, j }: { id: string; i: number; j: number }) {
  const p = plan(id), client = p.clientId ?? '', b = p.blocks[i], t = b?.items[j], e = t && ui.store.data.exercises[t.exId]
  if (!b || !t || !e) return <Sheet title="Ćwiczenie usunięte">{null}</Sheet>
  const item = (x: Parameters<typeof editItem>[3]) => put(editItem(plan(id), i, j, x)), multi = b.items.length > 1
  const act = (next: Plan, text?: string) => { const before = plan(id); put(next); ui.close(); if (text) ui.say(text, () => put({ ...plan(id), blocks: before.blocks })) }
  const swap = (n: Exercise) => act(editItem(plan(id), i, j, { exId: n.id, load: null, note: '', ...(n.measure !== e.measure && { amount: null, secs: undefined }) }), 'Zamieniono ćwiczenie')
  const openSwap = () => ui.open(() => <Sheet title="Zamień na"><ExerciseList onPick={swap} onNew={(x) => openForm(x, true, swap)} extra={(x) => fmtSets(lastSets(ui.store.data, client, x.id, x), x)} /></Sheet>)
  return (
    <Sheet title={e.name}>
      <label><span class="lab">Uwaga</span><input maxLength={120} placeholder="np. tempo, pauza, guma" value={t.note} onInput={(x) => item({ note: x.currentTarget.value })} /></label>
      <div><span class="lab">Część treningu</span><Chips options={[['pre', 'pre'], ['main', 'main']]} value={b.section} onPick={(s) => { if (s !== b.section) act(setSection(plan(id), i, s)) }} /></div>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      <button class="btn s" onClick={openSwap}>Zamień na inne ćwiczenie</button>
      {multi ? <button class="btn s" onClick={() => act(splitItem(plan(id), i, j))}>Wyjmij z superserii</button>
        : i > 0 && <button class="btn s" onClick={() => act(joinPrev(plan(id), i))}>Połącz z poprzednim w superserię</button>}
      <button class="btn d" onClick={() => act(removeItem(plan(id), i, j), 'Usunięto ćwiczenie')}>{client ? 'Usuń z treningu' : 'Usuń z planu'}</button>
    </Sheet>
  )
}
