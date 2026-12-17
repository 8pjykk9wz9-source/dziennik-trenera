import { SendBox } from './dostep'
import { useState } from 'preact/hooks'
import { hue } from './cats'
import { Grip, type Slot } from './drag'
import { ExerciseList, openForm, openMany } from './exercises'
import { addToPlan, dropItem, editBlock, editItem, fmtSets, fmtWeight, history, joinPrev, lastSets, letters, moveBlock, moveItem, newPlan, newTemplate, loadHint, nextLoad, nf, painAt, painText, norm, range, removeItem, setSection, side, splitItem, stale, startSession, templates, unitOf, usedWeights } from './logic'
import { Pick } from './pick'
import { Icon, TipsButton, TipsCard, type Tip } from './tips'
import type { Exercise, Plan, PlanItem, Range, Session, SetRec } from './types'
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

const TIPS: Tip[] = [
  { icon: 'grip', text: 'Przeciągnij za kropki, żeby zmienić kolejność albo dołożyć ćwiczenie do superserii.' },
  { icon: 'tap', text: 'Stuknij nazwę, żeby zamienić ćwiczenie, dopisać uwagę albo połączyć w superserię.' },
  { icon: 'edit', text: 'Stuknij serie, powtórzenia lub ciężar, żeby je zmienić.' },
  { icon: 'pause', text: 'Dwie kreski to przerwa między seriami.' },
  { icon: 'save', text: 'Zmiany zapisują się same.' },
]
const PLAN_TIPS: Tip[] = [{ icon: 'share', text: 'To szablon dla wszystkich podopiecznych. Zmiany nie ruszają treningów, które już z niego powstały.' }, ...TIPS.map((t) => (t.icon === 'edit' ? { ...t, text: 'Stuknij serie lub powtórzenia, żeby je zmienić.' } : t))]
const fmtSeries = (r: Range) => `${range(r)} ${r.max === 1 ? 'seria' : r.max < 5 ? 'serie' : 'serii'}`
/** Czy ostatni wynik mówi coś ponad ustawiony cel i ciężar. Zakres (np. 8–12) nie zdradza wyniku, więc wtedy też tak. */
const tells = (sets: SetRec[], t: PlanItem, e: Exercise) => {
  const is = (r: Range | null, v: number | null) => !!r && r.min === r.max && r.min === v
  return !sets.every((s) => is(t.amount, s.amount) && (e.measure !== 'repsTime' || s.secs === (t.secs ?? 5)) && (e.weight === 'none' || is(t.load, s.weight)))
}

/** Układanie: treningu jednej osoby albo planu dla wszystkich. */
export function PlanView({ id }: { id: string }) {
  const p = plan(id), client = p.clientId ?? '', lt = letters(p), n = p.blocks.length
  const leave = () => ui.go(client ? { v: 'client', id: client } : { v: 'plans' })
  const back = () => { if (!plan(id).blocks.length) ui.store.remove('plans', id); leave() }
  const openAdd = () => openMany({ onAdd: (list) => change(list.reduce(addToPlan, plan(id)), `Dodano ćwiczenia: ${list.length}`), extra: (e) => fmtSets(lastSets(ui.store.data, client, e.id, e), e) })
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
      const b = plan(id).blocks[i]!, before = plan(id).blocks[i - 1], rows = [...el.querySelectorAll('.it')].map(at), { a: first, b: last } = at(el.querySelector('.box')!)
      if (before && before.section !== b.section) out.push({ y: prev + 4, to: { i, j: null, section: before.section }, text: `Osobno, ${before.section}` }, { y: first - 3, to: { i, j: null, section: b.section }, text: `Osobno, ${b.section}` })
      else out.push({ y: before ? (prev + first) / 2 : first - 3, to: { i, j: null, section: b.section }, text: 'Osobno' })
      if (!whole && rows.length > 1) rows.forEach((r, j) => {
        out.push({ y: r.a, to: { i, j }, text: `W superserii ${lt[i]}` })
        if (j === rows.length - 1) out.push({ y: r.b - 12, to: { i, j: j + 1 }, text: `W superserii ${lt[i]}` })
      })
      prev = last
      if (i === n - 1) out.push({ y: prev + 4, to: { i: n, j: null, section: b.section }, text: 'Osobno' })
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
  /** Serie i przerwa: w nagłówku superserii albo w ramce pojedynczego ćwiczenia. */
  const sets = (i: number) => { const b = p.blocks[i]!; return <button class="val" aria-label={`Serie ${lt[i]}, ${b.section}: ${range(b.sets)}`} onClick={() => pickBlock(i, 'sets')}>{fmtSeries(b.sets)}</button> }
  const rest = (i: number) => { const b = p.blocks[i]!; return <button class="val" title="Przerwa" aria-label={`Przerwa ${lt[i]}, ${b.section}: ${b.rest} s`} onClick={() => pickBlock(i, 'rest')}>{b.rest ? <><Icon name="pause" />{b.rest} s</> : 'Bez przerwy'}</button> }
  const tips = client ? TIPS : PLAN_TIPS
  return (
    <>
      <header class="slim"><button class="ic" onClick={back} aria-label="Wróć">‹</button><h1 class="mid">{client ? `${ui.store.data.clients[client]?.name}: trening` : 'Plan'}</h1><TipsButton tips={tips} /></header>
      <main class="client">
        <section class="stk">
          <div class="names">
            {client && <label class="nm"><span class="lab">Nazwa</span><input maxLength={12} value={p.name} onInput={(e) => put({ ...plan(id), name: e.currentTarget.value })} /></label>}
            <label><span class="lab">{client ? 'Opis' : 'Nazwa planu'}</span><input maxLength={60} placeholder={client ? 'np. Klatka, łapy' : 'np. Klatka'} value={p.title} onInput={(e) => put({ ...plan(id), title: e.currentTarget.value })} /></label>
          </div>
          <TipsCard key={client ? 'trening' : 'plan'} id={client ? 'trening' : 'plan'} tips={tips} />
          {!n && <section class="empty"><h2>Dodaj pierwsze ćwiczenie</h2><p>{client ? 'Serie, powtórzenia i ciężar' : 'Serie, powtórzenia i przerwę'} ustawisz od razu na liście.</p></section>}
          <div class="plan" data-list>{p.blocks.map((b, i) => { const multi = b.items.length > 1; return (
            <section class="blk" key={b.items[0]!.exId + i}>
              {b.section !== p.blocks[i - 1]?.section && <div class="bh"><b>{b.section}</b></div>}
              <div class={`box${multi ? '' : ' one'}`} data-drag>
                {multi && <div class="sup num">{grip(`superseria ${lt[i]}, ${b.section}`, i, null)}<span>Superseria {lt[i]}</span>{sets(i)}{rest(i)}</div>}
                {b.items.map((t, j) => { const e = ui.store.data.exercises[t.exId]; if (!e) return null
                  const last = lastSets(ui.store.data, client, e.id, e), prev = tells(last, t, e) && `ostatnio ${fmtSets(last, e)}`, same = !!last.length && !prev && 'jak ostatnio'
                  const up = client ? nextLoad(ui.store.data, client, t, e) : null
                  return (
                    <div class="it" key={t.exId + j} {...(multi && { 'data-drag': '' })}>
                      {grip(e.name, i, j)}
                      <button class="o" onClick={() => ui.open(() => <ItemEdit id={id} i={i} j={j} />)}>
                        <span class="lt c" style={H(hue(e.cat))}>{lt[i]}{j + 1}</span>
                        <span><b>{e.name}</b>{(t.note || prev || (!multi && same)) && <small>{[t.note, prev, !multi && same].filter(Boolean).join(' · ')}</small>}</span>
                      </button>
                      <div class="vals num">
                        {!multi && sets(i)}
                        <button class={`val${t.amount ? '' : ' no'}`} aria-label={`Cel: ${e.name}`} onClick={() => pickItem(i, j, 'amount')}>{t.amount ? `${range(t.amount)} ${e.measure === 'repsTime' ? '×' : unitOf(e)}${side(e)}` : '+ cel'}</button>
                        {e.measure === 'repsTime' && <button class="val" aria-label={`Czas powtórzenia: ${e.name}`} onClick={() => pickItem(i, j, 'secs')}>{nf(t.secs ?? 5)} s</button>}
                        {client && e.weight !== 'none' && <button class={`val${t.load ? '' : ' no'}`} aria-label={`Ciężar: ${e.name}`} onClick={() => pickItem(i, j, 'load')}>{t.load ? fmtWeight(range(t.load), e) : '+ ciężar'}</button>}
                        {up && <button class="val up" aria-label={`Podpowiedź: ${e.name}, ${fmtWeight(nf(up.to), e)}. Stuknij, żeby przyjąć`} title={`Ostatnio wszystkie serie po ${nf(up.amount)} przy ${fmtWeight(nf(up.from), e)}`}
                          onClick={() => change(editItem(plan(id), i, j, { load: { min: up.to, max: up.to } }), `${e.name}: ${fmtWeight(nf(up.to), e)}`)}>↑ {fmtWeight(nf(up.to), e)}?</button>}
                        {!multi && rest(i)}{multi && same && <small class="same">{same}</small>}
                      </div>
                      <button class="ar x" aria-label={`Usuń: ${e.name}`} onClick={() => change(removeItem(plan(id), i, j), `Usunięto: ${e.name}`)}>×</button>
                    </div>) })}
              </div>
            </section>
          ) })}</div>
        </section>
        <div class="rail">
          {client && <SendBox id={id} />}
          {client && <Ups id={id} client={client} />}
          {client && <Hints id={id} client={client} />}
          {client && !!n && <button class="btn s" onClick={() => ui.open(() => <TemplateSheet from={plan(id)} />)}>Zapisz też jako plan</button>}
          <Danger label={client ? 'Usuń trening' : 'Usuń plan'} onConfirm={() => { ui.store.remove('plans', id); leave() }} />
        </div>
      </main>
      <footer><div class="two"><button class="btn s" onClick={openAdd}>+ Ćwiczenie</button>{client ? <button class="btn" disabled={!n} onClick={() => start(client, plan(id))}>Zacznij trening</button> : <button class="btn" onClick={back}>Gotowe</button>}</div></footer>
    </>
  )
}

const HINTS = 'dziennik-podpowiedzi'
const hintsOn = () => { try { return localStorage.getItem(HINTS) !== 'nie' } catch { return true } }
/** Podpowiedzi progresji dla całego treningu naraz. Każdą można też przyjąć osobno przy ćwiczeniu. */
function Ups({ id, client }: { id: string; client: string }) {
  const ups = (p: Plan) => p.blocks.flatMap((b, i) => b.items.flatMap((t, j) => {
    const e = ui.store.data.exercises[t.exId], up = e && nextLoad(ui.store.data, client, t, e)
    return up && e ? [{ i, j, e, up }] : []
  }))
  const list = ups(plan(id))
  // Tylko tam, gdzie podpowiedź by była, gdyby nie ból.
  const hurt = [...new Map(plan(id).blocks.flatMap((b) => b.items).map((t) => [t.exId, t])).values()].flatMap((t) => {
    const e = ui.store.data.exercises[t.exId], p = e && loadHint(ui.store.data, client, t, e) ? painAt(ui.store.data, client, t.exId, e) : null
    return p && e ? [{ e, p }] : []
  })
  if (!list.length && !hurt.length) return null
  const all = () => {
    const before = plan(id), now = ups(before)
    put(now.reduce((q, x) => editItem(q, x.i, x.j, { load: { min: x.up.to, max: x.up.to } }), before))
    ui.say(`Podniesiono ciężar: ${now.length}`, () => put({ ...plan(id), blocks: before.blocks }))
  }
  return (
    <section class="stk">
      <h2>{list.length ? 'Czas dołożyć' : 'Ból przy ćwiczeniach'}</h2>
      {!!list.length && <p class="mut">Ostatnio we wszystkich seriach górna granica celu. Przy ćwiczeniu stuknij ↑, żeby przyjąć jedną podpowiedź.</p>}
      {hurt.map((x) => <p class="mut hurt" key={x.e.id}><b>{x.e.name}</b>: bez podpowiedzi, ostatnio bolało ({x.p.text}: {painText(x.p)})</p>)}
      {list.map((x) => <p class="mut" key={`${x.i}.${x.j}`}><b>{x.e.name}</b>: {fmtWeight(nf(x.up.from), x.e)} → {fmtWeight(nf(x.up.to), x.e)}</p>)}
      {list.length > 1 && <button class="btn s" onClick={all}>Przyjmij wszystkie ({list.length})</button>}
    </section>
  )
}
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
      <label><span class="lab">{client ? 'Uwaga · widzi ją podopieczny, gdy wyślesz trening' : 'Uwaga'}</span><input maxLength={120} placeholder="np. tempo, pauza, guma" value={t.note} onInput={(x) => item({ note: x.currentTarget.value })} /></label>
      <div><span class="lab">Część treningu</span><Chips options={[['pre', 'pre'], ['main', 'main']]} value={b.section} onPick={(s) => { if (s !== b.section) act(setSection(plan(id), i, s)) }} /></div>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      <button class="btn s" onClick={openSwap}>Zamień na inne ćwiczenie</button>
      {multi ? <button class="btn s" onClick={() => act(splitItem(plan(id), i, j))}>Wyjmij z superserii</button>
        : i > 0 && <button class="btn s" onClick={() => act(joinPrev(plan(id), i))}>Połącz z poprzednim w superserię</button>}
      <button class="btn d" onClick={() => act(removeItem(plan(id), i, j), 'Usunięto ćwiczenie')}>{client ? 'Usuń z treningu' : 'Usuń z planu'}</button>
    </Sheet>
  )
}
