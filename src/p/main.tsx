import { render } from 'preact'
import { useEffect, useReducer, useState } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'
import { CLOUD } from '../config'
import { letters, nf, range, side, unitOf, videoUrl } from '../logic'
import type { ClientSet, ExConfig, Pain, Range } from '../types'
import { begin, type Got, key, load, type PEx, type PItem, type PPlan, unlock, withdraw } from './dane'
import * as W from './wyniki'
import '../style.css'

// Nowa wersja włącza się od razu, ale nie w trakcie treningu: wtedy przy następnym otwarciu.
const update = registerSW({ immediate: true, onNeedRefresh: () => { if (!W.mine().some((m) => !m.endedAt && Date.now() - m.startedAt < 12 * 3600e3)) void update(true) } })
const day = (t: number) => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })
const SECTION: Record<string, string> = { pre: 'Przygotowanie', main: 'Główna część' }
const series = (r: Range) => `${range(r)} ${r.max === 1 ? 'seria' : r.max < 5 ? 'serie' : 'serii'}`
const cfg = (e: PEx) => e as unknown as ExConfig
const kg = (v: number, e: PEx) => `${e.weight === 'added' ? '+' : ''}${nf(v)} ${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`
function goal(t: PItem, e: PEx): string {
  const p: string[] = []
  if (t.amount) p.push(e.measure === 'repsTime' ? `${range(t.amount)} × ${nf(t.secs ?? 0)} s` : `${range(t.amount)} ${unitOf(cfg(e))}${side(cfg(e))}`)
  if (t.load && e.weight !== 'none') p.push(`${e.weight === 'added' ? '+' : ''}${range(t.load)} ${e.unit}${e.weight === 'perHand' ? ' na rękę' : ''}`)
  return p.join(' · ')
}
const setText = (s: ClientSet, e: PEx) => {
  const a = e.measure === 'repsTime' ? `${nf(s.amount)} × ${nf(s.secs ?? 0)} s` : `${nf(s.amount)} ${unitOf(cfg(e))}`
  return e.weight === 'none' || s.weight === null ? a : `${kg(s.weight, e)} × ${a}`
}
/** Film otwiera się obok, więc trening zostaje tak, jak był. Starszy serwer nie zna filmów: wtedy nic nie pokazujemy. */
function Film({ e }: { e: PEx }) {
  const url = videoUrl(e.video)
  return url && <a class="film" href={url} target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z" /></svg>Zobacz film</a>
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/* ---- wysyłanie do trenera ---- */
const net = { state: 'ok' as W.SendState }
let timer: ReturnType<typeof setTimeout> | undefined
function sendSoon(ms = 300) {
  clearTimeout(timer)
  timer = setTimeout(async () => {
    if (!W.pending().length) { net.state = 'ok'; return bump() }
    net.state = await W.send(CLOUD.url, CLOUD.key)
    if (net.state === 'offline') sendSoon(30000)
    bump()
  }, ms)
}
let bump = () => {}
const Status = ({ m }: { m?: W.Mine }) => {
  if (m?.error) return <p class="err" role="status">{m.error}</p>
  const n = m ? (m.v > m.sent ? 1 : 0) : W.pendingMine().length
  return <p class="mut" role="status">{!n ? 'Zapisane i wysłane trenerowi.' : net.state === 'offline' ? 'Zapisane na telefonie. Wyślę trenerowi, gdy wróci internet.'
    : net.state === 'stuck' || net.state === 'dead' ? 'Zapisane na telefonie. Nie udało się wysłać, spróbuję przy następnym otwarciu.' : 'Zapisane na telefonie. Wysyłam trenerowi…'}</p>
}

/* ---- skrót na ekranie ---- */
const SKROT = 'podopieczny-skrot'
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
function Shortcut() {
  const [hidden, set] = useState(() => { try { return standalone() || localStorage.getItem(SKROT) === 'ok' } catch { return standalone() } })
  if (hidden) return null
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua), android = /Android/.test(ua)
  return (
    <section class="empty">
      <h2>Dodaj skrót na ekran telefonu</h2>
      <p>Treningi otworzysz wtedy jedną ikoną, jak zwykłą aplikację.</p>
      {(ios || !android) && <ol class="how">
        {!ios && <li><b>iPhone:</b></li>}
        <li>Otwórz ten link w <b>Safari</b>. Jeśli otworzył się w WhatsAppie lub Messengerze, wybierz „Otwórz w Safari”.</li>
        <li>Stuknij <b>Udostępnij</b> (kwadrat ze strzałką w górę).</li>
        <li>Wybierz <b>Do ekranu początkowego</b>, potem <b>Dodaj</b>.</li>
        <li>Otwórz treningi ikoną. Za pierwszym razem wpisz swój PIN.</li>
      </ol>}
      {(android || !ios) && <ol class="how">
        {!android && <li><b>Android:</b></li>}
        <li>Otwórz ten link w <b>Chrome</b>.</li>
        <li>Stuknij <b>⋮</b> w prawym górnym rogu.</li>
        <li>Wybierz <b>Dodaj do ekranu głównego</b>, potem <b>Dodaj</b>.</li>
      </ol>}
      <button class="btn s" onClick={() => { try { localStorage.setItem(SKROT, 'ok') } catch { /* tylko wygoda */ } set(true) }}>Rozumiem</button>
    </section>
  )
}

/* ---- trening ---- */
type Draft = { weight: number | null; amount: number; secs?: number }
function Step({ name, value, unit, onStep }: { name: string; value: string; unit: string; onStep: (d: number) => void }) {
  return (
    <div class="stp num">
      <button class="pm" aria-label={`${name}: mniej`} onClick={() => onStep(-1)}>−</button>
      <span class="v" aria-label={name}>{value}<small>{unit}</small></span>
      <button class="pm" aria-label={`${name}: więcej`} onClick={() => onStep(1)}>+</button>
    </div>
  )
}
function Rest({ end }: { end: number }) {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => { const t = setInterval(tick, 500); return () => clearInterval(t) }, [])
  const left = (end - Date.now()) / 1000
  return left > 0 ? <p class="last mid num pause" role="timer">Przerwa {mmss(left)}</p> : <p class="last mid">Przerwa skończona. Następna seria</p>
}

function Workout({ m, ex, rany, back }: { m: W.Mine; ex: Record<string, PEx>; rany: { id: string; text: string }[]; back: () => void }) {
  const lt = letters(m), keys = m.blocks.flatMap((b, i) => b.items.map((_, j) => `${i}.${j}`))
  const goalOf = (k: string) => m.blocks[Number(k.split('.')[0])]!.sets.max
  const left = (k: string) => (m.sets[k]?.length ?? 0) < goalOf(k)
  // Po powrocie do treningu w superserii wracamy do ćwiczenia z najmniejszą liczbą serii, czyli tam, gdzie przerwała się runda.
  const [cur, setCur] = useState<string | null>(() => {
    const first = keys.find(left)
    if (!first) return null
    const inBlock = keys.filter((x) => x.startsWith(`${first.split('.')[0]}.`) && left(x)), n = (x: string) => m.sets[x]?.length ?? 0
    return inBlock.reduce((a, x) => (n(x) < n(a) ? x : a), first)
  })
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [rest, setRest] = useState<number | null>(null), [sure, setSure] = useState<string | null>(null), [ending, setEnding] = useState(false), [err, setErr] = useState('')
  const draftOf = (k: string): Draft => {
    if (drafts[k]) return drafts[k]!
    const [i, j] = k.split('.').map(Number), t = m.blocks[i!]!.items[j!]!, last = m.sets[k]?.at(-1)
    return last ? { weight: last.weight, amount: last.amount, secs: last.secs } : { weight: t.load?.min ?? null, amount: t.amount?.min ?? (ex[t.exId]?.measure === 'time' ? 30 : 10), secs: t.secs ?? undefined }
  }
  const save = (k: string) => {
    const [i, j] = k.split('.').map(Number), b = m.blocks[i!]!, e = ex[b.items[j!]!.exId]!, d = draftOf(k)
    if (!W.addSet(m.id, k, { amount: d.amount, weight: e.weight === 'none' ? null : d.weight ?? 0, ...(e.measure === 'repsTime' && { secs: d.secs ?? 0 }), at: Date.now() })) return setErr('Telefon nie pozwolił zapisać serii. Zapisz wynik na kartce i powiedz trenerowi.')
    setErr(''); sendSoon()
    const now = W.forPlan(m.planId)!, open = (x: string) => (now.sets[x]?.length ?? 0) < goalOf(x)
    // W superserii przechodzimy do następnego ćwiczenia z tego bloku, potem do kolejnego bloku.
    const inBlock = keys.filter((x) => x.startsWith(`${i}.`)), after = [...inBlock.slice(inBlock.indexOf(k) + 1), ...inBlock.slice(0, inBlock.indexOf(k) + 1)]
    const next = after.find(open) ?? keys.find(open) ?? null
    setCur(next)
    if (b.rest && next && (next.startsWith(`${i}.`) ? inBlock.indexOf(next) <= inBlock.indexOf(k) : true)) setRest(Date.now() + b.rest * 1000); else setRest(null)
  }
  const bumpDraft = (k: string, f: 'weight' | 'amount' | 'secs', dir: number, e: PEx) => {
    const d = draftOf(k), st = f === 'weight' ? e.step ?? 2.5 : f === 'amount' && e.measure === 'time' ? 5 : 1
    setDrafts({ ...drafts, [k]: { ...d, [f]: Math.max(0, Math.round(((d[f] ?? 0) + dir * st) * 100) / 100) } })
  }
  if (ending) return <Finish m={m} ex={ex} rany={rany} back={() => setEnding(false)} done={back} />
  const allDone = !keys.some(left)
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć">‹</button><h1 class="mid">{m.title || m.name}</h1></header>
      <main>
        {rest && <Rest end={rest} />}
        {err && <p class="err" role="alert">{err}</p>}
        {m.blocks.map((b, i) => (
          <section class="stk" key={i}>
            {b.section !== m.blocks[i - 1]?.section && <h2>{SECTION[b.section] ?? b.section}</h2>}
            {b.items.length > 1 && <p class="mut"><b>Superseria {lt[i]}</b>: ćwiczenia po kolei, {series(b.sets)}{b.rest ? `, przerwa ${b.rest} s po rundzie` : ''}</p>}
            {b.items.map((t, j) => {
              const k = `${i}.${j}`, e = ex[t.exId]; if (!e) return null
              const sets = m.sets[k] ?? [], g = goal(t, e), d = draftOf(k), open = cur === k
              return (
                <div class={open ? 'now c' : 'card'} style={open ? ({ '--h': 210 } as Record<string, number>) : undefined} key={k}>
                  <div class={open ? 't' : 'pt'} onClick={() => !open && setCur(k)}>
                    <span class={`lt ${open ? '' : 'grey'}`}>{lt[i]}{j + 1}</span>
                    <span><b>{e.name}</b><small>{[series(b.sets), g].filter(Boolean).join(' · ')}{!open && ` · zrobione ${sets.length}/${b.sets.max}`}</small></span>
                  </div>
                  {open && e.how && <p class="aim">{e.how}</p>}
                  {open && t.note && <p class="aim">Uwaga trenera: {t.note}</p>}
                  {open && <Film e={e} />}
                  {!!sets.length && <div class="chips w">{sets.map((s, n) => (
                    <button class="chip num" key={n} aria-label={`Seria ${n + 1}: ${setText(s, e)}${sure === `${k}/${n}` ? ', stuknij, żeby usunąć' : ''}`}
                      onClick={() => { if (sure === `${k}/${n}`) { W.dropSet(m.id, k, n); setSure(null); sendSoon() } else setSure(`${k}/${n}`) }}>
                      {sure === `${k}/${n}` ? 'Usunąć? Stuknij' : `${n + 1}. ${setText(s, e)}`}</button>))}</div>}
                  {open && <>
                    {e.weight !== 'none' && <Step name="Ciężar" value={d.weight === null ? '—' : nf(d.weight)} unit={e.weight === 'perHand' ? `${e.unit} / rękę` : e.unit} onStep={(x) => bumpDraft(k, 'weight', x, e)} />}
                    <Step name={e.measure === 'time' ? 'Czas' : e.measure === 'distance' ? 'Dystans' : 'Powtórzenia'} value={nf(d.amount)} unit={unitOf(cfg(e)) + side(cfg(e))} onStep={(x) => bumpDraft(k, 'amount', x, e)} />
                    {e.measure === 'repsTime' && <Step name="Czas powtórzenia" value={nf(d.secs ?? 0)} unit="s" onStep={(x) => bumpDraft(k, 'secs', x, e)} />}
                    <button class="btn" onClick={() => save(k)}>Zapisz serię {Math.min(sets.length + 1, Math.max(b.sets.max, sets.length + 1))} z {b.sets.max}</button>
                  </>}
                </div>)
            })}
          </section>))}
        <Status m={m} />
      </main>
      <footer><button class={allDone ? 'btn' : 'btn s'} onClick={() => setEnding(true)}>Zakończ trening</button></footer>
    </>
  )
}
type Opt<T> = [T, string][]
function Pick<T extends string | number>({ label, options, value, onPick }: { label: string; options: Opt<T>; value: T | undefined; onPick: (v: T | undefined) => void }) {
  return (
    <div role="group" aria-label={label} class="chips w">
      {options.map(([v, t]) => <button key={String(v)} class="chip" aria-pressed={value === v} onClick={() => onPick(value === v ? undefined : v)}>{t}</button>)}
    </div>
  )
}
const VS: Opt<NonNullable<Pain['vs']>> = [['better', 'Lepiej'], ['same', 'Tak samo'], ['worse', 'Gorzej']]
/** Pytanie o każdą aktywną kontuzję: czy bolało, jak mocno, czy lepiej niż ostatnio i przy którym ćwiczeniu. */
function Finish({ m, ex, rany, back, done }: { m: W.Mine; ex: Record<string, PEx>; rany: { id: string; text: string }[]; back: () => void; done: () => void }) {
  const [ok, setOk] = useState<boolean | undefined>(), [note, setNote] = useState(''), [err, setErr] = useState('')
  const [pains, setPains] = useState<Record<string, Pain>>({})
  const done_ = m.blocks.flatMap((b, i) => b.items.flatMap((t, j) => (m.sets[`${i}.${j}`]?.length && ex[t.exId] ? [[t.exId, ex[t.exId]!.name] as [string, string]] : [])))
  const exOpts = [...new Map(done_).entries()]
  const up = (id: string, text: string, p: Partial<Pain>) => setPains({ ...pains, [id]: { ...(pains[id] ?? { injury: id, text }), ...p } })
  const missing = rany.filter((x) => pains[x.id]?.pain === undefined).length
  const end = () => {
    if (ok === undefined || missing) return
    if (!W.finish(m.id, ok, ok ? '' : note, Object.values(pains))) return setErr('Telefon nie pozwolił zapisać. Spróbuj ponownie.')
    sendSoon(); done()
  }
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć do treningu">‹</button><h1 class="mid">Koniec treningu</h1></header>
      <main>
        {rany.map((x) => { const p = pains[x.id]; return (
          <section class="stk card col" key={x.id}>
            <h2>{x.text}</h2>
            <p class="mut">Czy bolało podczas treningu?</p>
            <Pick label={`${x.text}: czy bolało`} options={[[0, 'Nie'], [1, 'Tak']]} value={p?.pain === undefined ? undefined : p.pain ? 1 : 0}
              onPick={(v) => up(x.id, x.text, v === undefined ? { pain: undefined, level: undefined, vs: undefined, exId: undefined, ex: undefined } : v ? { pain: true } : { pain: false, level: undefined, exId: undefined, ex: undefined })} />
            {p?.pain && <>
              <p class="mut">Jak mocno? 1 to lekko, 10 to bardzo</p>
              <Pick label={`${x.text}: jak mocno`} options={Array.from({ length: 10 }, (_, n) => [n + 1, String(n + 1)] as [number, string])} value={p.level} onPick={(v) => up(x.id, x.text, { level: v })} />
              {exOpts.length > 0 && <><p class="mut">Przy którym ćwiczeniu najbardziej?</p>
                <Pick label={`${x.text}: przy którym ćwiczeniu`} options={exOpts} value={p.exId} onPick={(v) => up(x.id, x.text, { exId: v, ex: v ? ex[v]?.name : undefined })} /></>}
            </>}
            {p?.pain !== undefined && <><p class="mut">W porównaniu z poprzednim treningiem</p>
              <Pick label={`${x.text}: w porównaniu z poprzednim`} options={VS} value={p.vs} onPick={(v) => up(x.id, x.text, { vs: v })} /></>}
          </section>) })}
        <h2>Jak się czujesz po treningu?</h2>
        <div class="two"><button class={ok === true ? 'btn' : 'btn s'} aria-pressed={ok === true} onClick={() => setOk(true)}>Wszystko OK</button>
          <button class={ok === false ? 'btn' : 'btn s'} aria-pressed={ok === false} onClick={() => setOk(false)}>Coś było nie tak</button></div>
        {ok === false && <label><span class="lab">Co się działo? Trener to przeczyta</span><textarea rows={3} value={note} onInput={(e) => setNote(e.currentTarget.value)} placeholder="np. zakręciło mi się w głowie" /></label>}
        {err && <p class="err" role="alert">{err}</p>}
        <p class="mut">{missing ? `Odpowiedz jeszcze na pytania o ból (${missing}).` : ok === undefined ? 'Wybierz, jak się czujesz.' : 'Po zakończeniu wyniki trafią do trenera.'}</p>
        <button class="btn" disabled={ok === undefined || !!missing} onClick={end}>Zakończ i wyślij</button>
      </main>
    </>
  )
}
function Results({ m, ex, back }: { m: W.Mine; ex: Record<string, PEx>; back: () => void }) {
  const lt = letters(m)
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć">‹</button><h1 class="mid">{m.title || m.name}</h1></header>
      <main>
        <p class="mut">Zrobiony {day(m.startedAt)}{m.check?.ok === false && m.check.note ? ` · „${m.check.note}”` : ''}</p>
        <Status m={m} />
        {m.blocks.map((b, i) => b.items.map((t, j) => { const e = ex[t.exId], sets = m.sets[`${i}.${j}`] ?? []; if (!e) return null; return (
          <div class="card" key={`${i}.${j}`}><span class="lt grey">{lt[i]}{j + 1}</span>
            <span><b>{e.name}</b><small>{sets.length ? sets.map((s) => setText(s, e)).join(' · ') : 'Bez wyniku'}</small></span></div>) }))}
      </main>
    </>
  )
}
function Preview({ p, ex, back, begin }: { p: PPlan; ex: Record<string, PEx>; back: () => void; begin: () => void }) {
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
                  <Film e={e} />
                </span>
              </div>) })}
          </section>) })}
      </main>
      {!p.doneAt && <footer><button class="btn" onClick={begin}>Zacznij trening</button></footer>}
    </>
  )
}

/* ---- zgoda i PIN ---- */
function Consent() {
  return (
    <div class="stk">
      <p>Twój trener prowadzi w tej aplikacji Twoje treningi. Zapisuje w niej Twoje wyniki, uwagi po treningu oraz informacje o kontuzjach i bólu. Informacje o zdrowiu mogą być zapisywane tylko za Twoją wyraźną zgodą.</p>
      <ul class="how">
        <li><b>Kto widzi:</b> tylko Twój trener.</li>
        <li><b>Po co:</b> żeby dobierać treningi do Ciebie i do Twojego zdrowia.</li>
        <li><b>Gdzie:</b> na serwerach firmy Supabase we Frankfurcie, w Unii Europejskiej.</li>
        <li><b>Jak długo:</b> do końca współpracy z trenerem albo do wycofania zgody.</li>
        <li><b>Twoje prawa:</b> zgodę możesz wycofać w każdej chwili na tej stronie. Możesz też poprosić trenera o wgląd w swoje dane, ich poprawienie albo usunięcie.</li>
      </ul>
    </div>
  )
}
function PinInput({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return <label><span class="lab">{label}</span><input class="num pin" inputMode="numeric" autocomplete="off" maxLength={6} value={value} onInput={(e) => set(e.currentTarget.value.replace(/\D/g, ''))} /></label>
}
function Gate({ why, name, again }: { why: 'nowy' | 'pin'; name: string; again: () => void }) {
  const [yes, setYes] = useState(false), [pin, setPin] = useState(''), [pin2, setPin2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true); setErr('')
    const e = why === 'nowy' ? await begin(CLOUD.url, CLOUD.key, pin) : await unlock(CLOUD.url, CLOUD.key, pin)
    setBusy(false)
    if (e) { setErr(e); setPin(''); setPin2(''); if (/już ustawił/.test(e)) again() } else again()
  }
  const ready = pin.length >= 4 && (why === 'pin' || (yes && pin === pin2))
  const typed = (set: (v: string) => void) => (v: string) => { set(v); setErr('') }
  return (
    <>
      <header><h1>{name ? `Cześć, ${name}` : 'Twoje treningi'}</h1></header>
      <main>
        {why === 'nowy' ? <>
          <h2>Zanim zaczniesz</h2>
          <Consent />
          <label class="check"><input type="checkbox" checked={yes} onChange={(e) => setYes(e.currentTarget.checked)} />
            <span>Zgadzam się na zapisywanie moich danych o zdrowiu (kontuzje, ból) przez mojego trenera w celu prowadzenia treningów.</span></label>
          <h2>Ustaw PIN</h2>
          <p class="mut">4 do 6 cyfr. Zapamiętaj go. Będzie potrzebny, gdy otworzysz link na innym telefonie albo w innej przeglądarce. Na iPhonie wpiszesz go też raz po otwarciu treningów ikoną z ekranu.</p>
          <PinInput label="PIN" value={pin} set={typed(setPin)} />
          <PinInput label="Powtórz PIN" value={pin2} set={typed(setPin2)} />
          {pin2.length >= 4 && pin !== pin2 && <p class="err">PIN-y się różnią.</p>}
        </> : <>
          <h2>Wpisz PIN</h2>
          <p class="mut">{standalone() ? 'Wpisz PIN, żeby otwierać treningi ikoną. Potem nie trzeba będzie.' : 'Ten link otwarto na nowym telefonie albo w nowej przeglądarce. Wpisz PIN ustawiony przy pierwszym otwarciu.'} Po 5 błędnych próbach link się zablokuje.</p>
          <PinInput label="PIN" value={pin} set={typed(setPin)} />
          <p class="mut">Nie pamiętasz PIN-u? Poproś trenera o nowy link.</p>
        </>}
        {err && <p class="err" role="alert">{err}</p>}
        {/* Przycisk pod polami, nie przyklejony do dołu: na iPhonie klawiatura zasłoniłaby nim pola. */}
        <button class="btn" disabled={!ready || busy} onClick={() => void go()}>{busy ? 'Chwila…' : why === 'nowy' ? 'Zgadzam się i zaczynam' : 'Otwórz treningi'}</button>
      </main>
    </>
  )
}
function MyData({ zgoda, gone }: { zgoda?: number; gone: () => void }) {
  const [open, setOpen] = useState(false), [sure, setSure] = useState(false), [err, setErr] = useState('')
  const out = async () => { const k = key(), e = await withdraw(CLOUD.url, CLOUD.key); if (e) return setErr(e); if (k) W.forget(k); gone() }
  if (!open) return <button class="btn s" onClick={() => setOpen(true)}>Twoje dane i zgoda</button>
  return (
    <section class="stk card col">
      <h2>Twoje dane i zgoda</h2>
      {zgoda && <p class="mut">Zgoda udzielona {day(zgoda)}.</p>}
      <Consent />
      <button class="btn d" onClick={() => (sure ? void out() : setSure(true))}>{sure ? 'Na pewno? Stuknij jeszcze raz' : 'Wycofaj zgodę i wyłącz link'}</button>
      <p class="mut">Po wycofaniu zgody link przestanie działać, a trener zobaczy, że zgoda została wycofana. Wyniki znikną z tego telefonu. Te, które trener już dostał, zostają u niego, dopóki nie poprosisz o ich usunięcie.</p>
      {err && <p class="err" role="alert">{err}</p>}
    </section>
  )
}

function App() {
  const [gone, setGone] = useState(false), [got, set] = useState<Got | null>(null), [open, setOpen] = useState<string | null>(null), [err, setErr] = useState(''), [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const t = () => tick(undefined as never)
    bump = t
    const off = W.onChange(t)
    const go = () => { const k = key(); if (k) W.use(k); return void load(CLOUD.url, CLOUD.key).then((g) => { if (g.ok && g.data.mine) W.merge(g.data.mine); set(g); sendSoon(0) }) }
    go()
    const wake = () => { if (document.visibilityState === 'visible') go() }
    document.addEventListener('visibilitychange', wake); addEventListener('hashchange', go); addEventListener('online', () => sendSoon(0))
    return () => { off(); document.removeEventListener('visibilitychange', wake); removeEventListener('hashchange', go) }
  }, [])
  if (!got) return <main><p class="mut">Wczytuję treningi…</p></main>
  if (!got.ok && (got.why === 'nowy' || got.why === 'pin')) return <Gate why={got.why} name={got.name} again={() => void load(CLOUD.url, CLOUD.key).then((g) => { if (g.ok && g.data.mine) W.merge(g.data.mine); set(g); sendSoon(0) })} />
  if (gone) return <main><section class="empty"><h2>Zgoda wycofana</h2><p>Link już nie działa. Trener widzi, że zgoda została wycofana. Jeśli chcesz, poproś go o usunięcie zapisanych danych.</p></section></main>
  if (!got.ok || net.state === 'dead') {
    const why = got.ok ? 'dead' : got.why
    return (
      <main><section class="empty">
        <h2>{why === 'dead' ? 'Ten link już nie działa' : why === 'offline' ? 'Brak internetu' : 'Otwórz link od trenera'}</h2>
        <p>{why === 'dead' ? 'Poproś trenera o nowy link.' : why === 'offline' ? 'Połącz się z internetem, żeby pobrać treningi.' : 'Treningi zobaczysz po otwarciu linku, który przysłał Ci trener.'}</p>
        {why === 'dead' && !!W.pendingMine().length && <p>Na tym telefonie są wyniki, których trener jeszcze nie dostał. Nie usuwaj strony, nowy link je wyśle.</p>}
      </section></main>
    )
  }
  const d = got.data, back = () => setOpen(null)
  const m = open ? W.mine().find((x) => x.id === open) ?? (W.forPlan(open)) : undefined
  if (m && m.endedAt) return <Results m={m} ex={d.ex} back={back} />
  if (m) return <Workout key={m.id} m={W.forPlan(m.planId)!} ex={d.ex} rany={d.rany ?? []} back={back} />
  const p = d.plans.find((x) => x.id === open)
  if (p) return <Preview p={p} ex={d.ex} back={back} begin={() => { const s = W.start(p); if (s) { sendSoon(); setOpen(s.id) } else setErr('Ten telefon nie pozwala zapisywać wyników. Otwórz link w zwykłym oknie Safari lub Chrome, nie w trybie prywatnym.') }} />

  const local = (id: string) => W.forPlan(id)
  const todo = d.plans.filter((x) => !x.doneAt && !local(x.id)?.endedAt)
  const doneMine = W.mine().filter((x) => x.endedAt).sort((a, b) => b.startedAt - a.startedAt)
  const doneTrainer = d.plans.filter((x) => x.doneAt && !local(x.id)?.endedAt)
  const row = (x: PPlan) => { const l = local(x.id); return (
    <button class="row" key={x.id} onClick={() => setOpen(l && !l.endedAt ? l.id : x.id)}>
      <span class="lt grey">{x.name.slice(0, 4)}</span>
      <span><b>{x.title || x.name}</b><small>{l ? `W trakcie · serie: ${Object.values(l.sets).flat().length}` : x.doneAt ? `Zrobiony ${day(x.doneAt)}` : `Od trenera, ${day(x.sentAt)}`} · ćwiczenia: {x.blocks.reduce((a, b) => a + b.items.length, 0)}</small></span><span class="go">›</span>
    </button>) }
  return (
    <>
      <header><h1>{d.name ? `Cześć, ${d.name}` : 'Twoje treningi'}</h1></header>
      <main>
        {!got.fresh && <p class="mut">Bez internetu. Pokazuję treningi z {day(got.at)}.</p>}
        {err && <p class="err" role="alert">{err}</p>}
        <Shortcut />
        <h2>Do zrobienia</h2>
        {todo.length ? <div class="stk">{todo.map(row)}</div> : <p class="mut">Nowy trening pojawi się tu, gdy trener go wyśle.</p>}
        {!!(doneMine.length + doneTrainer.length) && <><h2>Zrobione</h2><div class="stk">
          {doneMine.map((x) => (
            <button class="row" key={x.id} onClick={() => setOpen(x.id)}><span class="lt grey">{x.name.slice(0, 4)}</span>
              <span><b>{x.title || x.name}</b><small>{day(x.startedAt)} · serie: {Object.values(x.sets).flat().length}{x.error ? ' · nie wysłany' : x.v > x.sent ? ' · czeka na wysłanie' : ''}</small></span><span class="go">›</span></button>))}
          {doneTrainer.map(row)}
        </div></>}
        <MyData zgoda={d.zgoda} gone={() => setGone(true)} />
        <p class="mut">To Twój osobisty link. Nie przekazuj go innym.</p>
      </main>
    </>
  )
}
render(<App />, document.getElementById('app')!)
