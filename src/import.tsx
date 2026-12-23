import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { syncNow } from './account'
import { describe, times, useText } from './exercises'
import { hue } from './cats'
import { analyze, build, doubled, fates, IMPORT_APP, keyOf, namesakes, readImport, revert, willFill, type Analysis, type Built, type Fate, type ImportFile, type Problem, type Undo, type Unit } from './importer'
import { forget, past, remember } from './importy'
import { history } from './logic'
import type { Client } from './types'
import { Avatar, Danger, H, Sheet, ui, when } from './ui'

const mine = () => past(localStorage, ui.store.owner)
/** Cofa import i mówi, co zostało. Przy koncie najpierw pobiera zmiany z innych urządzeń, bo ktoś mógł już użyć tego, co zaraz zniknie. */
async function takeBack(u: Undo): Promise<{ ok: boolean; text: string }> {
  if (ui.store.owner && !(await syncNow())) return { ok: false, text: 'Nie cofnięto. Najpierw trzeba pobrać zmiany z innych urządzeń, a chmura teraz nie odpowiada. Sprawdź internet i logowanie, a potem spróbuj ponownie.' }
  const { docs, kept } = revert(ui.store.data, u, Date.now())
  ui.store.saveAll(docs); forget(localStorage, u.at)
  const left = [kept.clients && `osoby: ${kept.clients}`, kept.sessions && `treningi: ${kept.sessions}`, kept.exercises && `ćwiczenia: ${kept.exercises}`].filter(Boolean).join(', ')
  return { ok: true, text: left ? `Zostało to, co było potem zmienione albo użyte: ${left}.` : 'Zniknęło tylko to, co dodał ten plik.' }
}
/** Przycisk z potwierdzeniem. Do końca wymiany z chmurą nie da się go stuknąć drugi raz. */
function UndoButton({ u, done }: { u: Undo; done: (text: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async () => { setBusy(true); setErr(''); const r = await takeBack(u); setBusy(false); if (r.ok) done(r.text); else setErr(r.text) }
  return <>{busy ? <button class="btn s" disabled>Cofam…</button> : <Danger label="Cofnij import" onConfirm={() => void go()} />}{err && <p class="err" role="alert">{err}</p>}</>
}
const stillHere = (u: Undo) => { const d = ui.store.data; return ([['clients', u.clients], ['sessions', u.sessions], ['exercises', u.exercises]] as const).some(([c, l]) => l.some(([id]) => d[c][id] && !d[c][id]!.deleted)) || !!u.fills.length }
/** Wiersz w „Dane i konto”: ostatni import, który da się jeszcze cofnąć. */
export function LastImport() {
  const [msg, set] = useState(''), u = mine().findLast(stillHere)
  return <>{u && <div class="stk"><p class="mut">Ostatni import: {when(u.at)}, {u.text}.</p><UndoButton key={u.at} u={u} done={(t) => set(`Import cofnięty. ${t}`)} /></div>}{msg && <p role="status"><b>{msg}</b></p>}</>
}

/** Tekst z pliku. Null: to nie JSON. Plik z odpowiedzi AI bywa w ramce ``` albo ucięty. */
export function parseFile(text: string): { json: unknown } | { error: string } {
  const t = text.replace(/^\uFEFF/, '').trim()
  for (const x of [t, /```(?:json)?\s*([\s\S]*?)```/.exec(t)?.[1] ?? '']) try { return { json: JSON.parse(x) } } catch { /* następna próba */ }
  return { error: t.includes(IMPORT_APP) ? 'Plik z notatkami jest ucięty albo uszkodzony. Poproś Claude o cały plik jeszcze raz, najlepiej w mniejszych częściach.' : 'To nie jest plik z tej aplikacji.' }
}
export const openImport = (json: unknown) => ui.open(() => <ImportSheet key="import" json={json} />)

/** Lista, która na telefonie nie rysuje setek wierszy naraz. */
function Some<T>({ list, first = 8, row, what }: { list: T[]; first?: number; row: (x: T, i: number) => ComponentChildren; what: string }) {
  const [n, set] = useState(first)
  return <>{list.slice(0, n).map(row)}{list.length > n && <button class="btn s" onClick={() => set(n + 30)}>{what}: jeszcze {list.length - n}</button>}</>
}
/** Rozwijany szczegół podglądu. */
function Fold({ title, children }: { title: string; children: () => ComponentChildren }) {
  const [open, set] = useState(false)
  return <><button class="fold" aria-expanded={open} onClick={() => set(!open)}><span>{title}</span><span aria-hidden="true">{open ? '−' : '+'}</span></button>{open && <div class="stk">{children()}</div>}</>
}
const Issues = ({ list }: { list: Problem[] }) => <ul class="iss"><Some list={list} row={(p, i) => <li key={i}><b>{p.where}</b><small>{p.text}</small></li>} what="Pokaż dalsze" /></ul>

function ImportSheet({ json }: { json: unknown }) {
  const [read] = useState(() => readImport(json, Date.now()))
  if (!read.file) return <Errors list={read.errors} />
  return <Ready file={read.file} warns={read.warns} />
}
function Errors({ list }: { list: Problem[] }) {
  const [msg, set] = useState('')
  const copy = async () => { try { await navigator.clipboard.writeText(`Popraw plik importu. Aplikacja znalazła w nim błędy (${list.length}):\n${list.slice(0, 200).map((p) => `- ${p.where}: ${p.text}`).join('\n')}`); set('Skopiowano. Wklej w rozmowie z Claude.') } catch { set('Nie udało się skopiować.') } }
  return (
    <Sheet title="Plik wymaga poprawek" foot={<>{msg && <p role="status" class="mut">{msg}</p>}<button class="btn" onClick={copy}>Kopiuj błędy</button></>}>
      <p>Nic nie zostało wczytane. Skopiuj błędy, wklej je w rozmowie z Claude i poproś o poprawiony plik.</p>
      <h3>Błędy: {list.length}</h3>
      <Issues list={list} />
    </Sheet>
  )
}

const revs = () => JSON.stringify(ui.store.rev)
function Ready({ file, warns }: { file: ImportFile; warns: Problem[] }) {
  const [a, setA] = useState<Analysis | null>(null), [part, setPart] = useState(0), [rev, setRev] = useState(''), [note, setNote] = useState('')
  const [answers, setAnswers] = useState<Record<string, 'same' | 'diff'>>({}), [people, setPeople] = useState<(string | null)[]>(() => file.people.map(() => null)), [twins, setTwins] = useState(false)
  const [busy, setBusy] = useState(false), [done, setDone] = useState<Built | null>(null)
  // Rozpoznawanie w krótkich porcjach: ekran cały czas odpowiada, a „Zamknij” przerywa.
  useEffect(() => {
    if (a) return
    let timer: ReturnType<typeof setTimeout>, at = revs(), g = analyze(ui.store.data, file)
    const go = () => {
      if (at !== revs()) { at = revs(); g = analyze(ui.store.data, file) }
      for (const end = performance.now() + 25; performance.now() < end;) { const r = g.next(); if (r.done) { setRev(at); return setA(r.value) } setPart(r.value) }
      timer = setTimeout(go, 0)
    }
    timer = setTimeout(go, 30)
    return () => clearTimeout(timer)
  }, [a])
  const data = ui.store.data
  /** Dla każdej osoby: imiennicy i co stanie się z treningami po dodaniu do każdego z nich. */
  const rows = useMemo(() => a?.file.people.map((p, i) => {
    const count = (cid: string | null) => { const n: Record<Fate, number> = { new: 0, present: 0, changed: 0, twin: 0 }; for (const f of fates(data, a, p, cid).fate) n[f]++; return n }
    const to = namesakes(data, p).map((c) => ({ c, n: count(c.id) })), seen = to.filter((x) => keyOf(x.c.name) === keyOf(p.name) && x.n.present + x.n.changed > 0).sort((x, y) => y.n.present + y.n.changed - x.n.present - x.n.changed)[0]
    // Wybór robimy sami tylko wtedy, gdy ta osoba ma już treningi z tego pliku i nadal tak samo na imię.
    return { p, i, to, fresh: count(null), auto: to.length ? seen?.c.id ?? null : 'new' }
  }) ?? [], [a])
  if (done) return <Finished b={done} asks={(a?.asks ?? []).filter((u) => !answers[u.key]).length} />
  if (!a) return <Sheet title="Import notatek" hold><p role="status">Rozpoznaję ćwiczenia…</p><div class="prog" role="progressbar" aria-label="Postęp" aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div></Sheet>

  const pick = (r: typeof rows[number]) => people[r.i] ?? r.auto, now = (r: typeof rows[number]) => { const to = pick(r); return r.to.find((x) => x.c.id === to)?.n ?? r.fresh }
  const twice = doubled(rows.map(pick)), open = rows.filter((r) => !pick(r)), clash = rows.filter((r) => r.to.length), calm = rows.filter((r) => !r.to.length), sum = (f: Fate) => rows.reduce((n, r) => n + (pick(r) ? now(r)[f] : 0), 0)
  const fresh = a.units.filter((u) => u.doc && !u.into && !u.ask), odd = a.units.filter((u) => u.into), known = a.units.filter((u) => !u.doc), all = rows.reduce((n, r) => n + r.p.workouts.length, 0), left = a.asks.filter((u) => !answers[u.key]).length
  const fills = sum('new') || !file.people.length ? willFill(data, a, answers) : []
  const save = () => {
    if (rev !== revs()) { setNote('Dane w aplikacji właśnie się zmieniły. Sprawdź podgląd jeszcze raz.'); return setA(null) }
    setBusy(true)
    setTimeout(() => {
      // Kopia zapasowa nie jest potrzebna: import tylko dodaje, a zapis jest jeden i niepodzielny.
      let b: Built
      try { b = build(ui.store.data, a, { answers, people: rows.map(pick), twins }, Date.now()) } catch (e) { setBusy(false); return setNote(`Nic nie zapisano. ${(e as Error).message}`) }
      ui.store.saveAll(b.docs)
      if (b.docs.length) remember(localStorage, b.undo, ui.store.owner)
      setDone(b)
    }, 30)
  }
  return (
    <Sheet title="Import notatek" hold foot={<>
      {!!open.length && <p class="mut" role="status">Najpierw wybierz, do kogo dodać: {open.map((r) => r.p.name).join(', ')}</p>}
      {!!twice.length && <p class="err" role="alert">Do jednej osoby można dodać tylko jedną osobę z pliku. Zmień wybór: {twice.map((i) => file.people[i]!.name).join(', ')}. Jeśli to ta sama osoba, połącz ją w pliku.</p>}
      <button class="btn" disabled={busy || !!open.length || !!twice.length} onClick={save}>{busy ? 'Wczytuję…' : 'Wczytaj'}</button></>}>
      {note && <p class="err" role="alert">{note}</p>}
      <p class="mut">To podgląd. Nic nie jest jeszcze zapisane.</p>
      <dl class="sum"><div><dt>Osoby</dt><dd>{rows.length}</dd></div><div><dt>Treningi</dt><dd>{all}</dd></div><div><dt>Nowe ćwiczenia</dt><dd>{fresh.length + a.asks.filter((u) => answers[u.key] !== 'same').length}</dd></div></dl>
      {!!(sum('present') + sum('changed')) && <p>Już w aplikacji, więc pominę: <b>{times(sum('present') + sum('changed'))}</b>.{!!sum('changed') && ` W tym z innymi wynikami niż w pliku: ${sum('changed')}. Zostają wyniki z aplikacji.`}</p>}
      {!!sum('twin') && <div class="ask"><b>Podobne do już zapisanych: {times(sum('twin'))}</b><small>Ta sama osoba, ten sam numer i prawie te same ćwiczenia. Pewnie zostały już wpisane.</small>
        <div class="chips w"><button class="chip" aria-pressed={!twins} onClick={() => setTwins(false)}>Pomiń je</button><button class="chip" aria-pressed={twins} onClick={() => setTwins(true)}>Dodaj mimo to</button></div></div>}

      {!!clash.length && <section class="stk"><h3>Te osoby możesz już mieć</h3>
        {open.length > 1 && open.every((r) => r.to.length === 1 && keyOf(r.to[0]!.c.name) === keyOf(r.p.name)) && <button class="btn s" onClick={() => setPeople((x) => x.map((v, i) => v ?? open.find((r) => r.i === i)?.to[0]!.c.id ?? null))}>Dodaj wszystkich do istniejących osób</button>}
        {clash.map((r) => <Person key={r.i} name={r.p.name} n={r.p.workouts.length} to={r.to.map((x) => x.c)} value={pick(r)} onPick={(v) => setPeople((x) => x.map((q, i) => (i === r.i ? v : q)))} />)}</section>}
      {!!calm.length && <section class="stk"><h3>Nowe osoby</h3>
        <Some list={calm} what="Pokaż dalsze" row={(r) => <div class="after" key={r.i}><Avatar name={r.p.name} h={(18 + r.i * 67) % 360} /><div><b>{r.p.name}</b><small>{times(r.p.workouts.length)}</small></div></div>} /></section>}

      {!!a.asks.length && <section class="stk"><h3>Czy to to samo ćwiczenie?</h3>
        <p class="mut">Możesz pominąć. Wtedy zostaną osobno, a do pytania wrócisz w „Porządku”.{left && left < a.asks.length ? ` Zostało: ${left}.` : ''}</p>
        <Some list={a.asks} first={5} what="Pokaż dalsze" row={(u) => <Ask key={u.key} u={u} v={answers[u.key]} set={(v) => setAnswers(({ [u.key]: _, ...rest }) => (v ? { ...rest, [u.key]: v } : rest))} />} /></section>}

      <section class="stk"><h3>Ćwiczenia</h3>
        {!!known.length && <Fold title={`Rozpoznane: ${known.length}`}>{() => <Some list={known} first={30} what="Pokaż dalsze" row={(u) => <Ex key={u.key} u={u} sub={named(u)} />} />}</Fold>}
        {!!fresh.length && <Fold title={`Nowe: ${fresh.length}`}>{() => <Some list={fresh} first={30} what="Pokaż dalsze" row={(u) => <Ex key={u.key} u={u} sub={`${describe(u.doc!)}${u.doc!.base ? ` · wariant: ${nameOf(a, u.doc!.base)}` : ''}`} />} />}</Fold>}
        {!!odd.length && <Fold title={`Znane, ale inaczej zapisane: ${odd.length}`}>{() => <><p class="mut">Na liście będzie jedno ćwiczenie, a te wyniki zostaną osobno.</p><Some list={odd} first={30} what="Pokaż dalsze" row={(u) => <Ex key={u.key} u={u} sub={`W pliku: ${describe(u.doc!)} · na liście: ${nameOf(a, u.into!)}`} />} /></>}</Fold>}
      </section>
      {!!fills.length && <section class="stk"><h3>Uzupełnię w Twoich ćwiczeniach: {fills.length}</h3>
        <p class="mut">Tylko puste pola. Zobaczą to też podopieczni w wysłanych treningach.</p>
        <Some list={fills} first={5} what="Pokaż dalsze" row={(f) => { const e = data.exercises[f.id]!; return <div class="duo" key={f.id}><span class="dot c" style={H(hue(e.cat))} /><span><b>{e.name}</b><small>{f.fields.map((k) => FIELD[k]).join(', ')}</small></span></div> }} /></section>}
      {!!warns.length && <section class="stk"><h3>Zwróć uwagę: {warns.length}</h3><Issues list={warns} /></section>}
    </Sheet>
  )
}
const FIELD = { shown: 'nazwa dla podopiecznego', how: 'opis', video: 'film' }
const nameOf = (a: Analysis, id: string) => ui.store.data.exercises[id]?.name ?? a.units.find((u) => u.doc && u.id === id)?.name ?? '?'
const named = (u: Unit) => { const e = ui.store.data.exercises[u.id]; return e && e.name !== u.name ? `W aplikacji: ${e.name}` : e ? describe(e) : 'To samo co inne ćwiczenie z pliku' }
const Ex = ({ u, sub }: { u: Unit; sub: string }) => <div class="duo"><span class="dot c" style={H(hue(u.doc?.cat ?? ui.store.data.exercises[u.id]?.cat ?? ''))} /><span><b>{u.name}</b><small>{sub}</small></span></div>

function Person({ name, n, to, value, onPick }: { name: string; n: number; to: Client[]; value: string | null; onPick: (v: string) => void }) {
  const last = (c: Client) => { const h = history(ui.store.data, c.id); return h[0] ? `${times(h.length)}, ostatnio ${when(h[0].startedAt, h[0].approx)}` : 'jeszcze bez treningu' }
  return (
    <div class="ask" role="group" aria-label={`Osoba z pliku: ${name}`}>
      <div><b>{name}</b><small>W pliku: {times(n)}</small></div>
      {to.map((c) => <button class="duo" key={c.id} aria-pressed={value === c.id} onClick={() => onPick(c.id)}><Avatar name={c.name} h={c.hue} /><span><b>Dodaj do: {c.name}</b><small>{last(c)}</small></span></button>)}
      <button class="duo" aria-pressed={value === 'new'} onClick={() => onPick('new')}><span class="av plus" aria-hidden="true">+</span><span><b>Zrób nową osobę</b><small>{to.some((c) => keyOf(c.name) === keyOf(name)) ? 'Będą dwie osoby o tym imieniu' : `Pod imieniem ${name}`}</small></span></button>
    </div>
  )
}
function Ask({ u, v, set }: { u: Unit; v?: 'same' | 'diff'; set: (v?: 'same' | 'diff') => void }) {
  const e = ui.store.data.exercises[u.ask!.to], tap = (x: 'same' | 'diff') => set(v === x ? undefined : x)
  return (
    <div class="ask" role="group" aria-label={`${u.name} i ${u.ask!.name}`}>
      <div class="duo"><span class="dot c" style={H(hue(u.doc!.cat))} /><span><b>{u.name}</b><small>W pliku: {u.n ? `wpisy: ${u.n}` : 'bez treningu'} · {describe(u.doc!)}</small></span></div>
      <div class="duo"><span class="dot c" style={H(hue(e?.cat ?? u.doc!.cat))} /><span><b>{u.ask!.name}</b><small>{e ? `W aplikacji: ${useText(e)}` : 'Też z tego pliku'}</small></span></div>
      <small>{u.ask!.reason}</small>
      <div class="two"><button class="chip" aria-pressed={v === 'same'} onClick={() => tap('same')}>To samo</button><button class="chip" aria-pressed={v === 'diff'} onClick={() => tap('diff')}>Różne</button></div>
    </div>
  )
}
function Finished({ b, asks }: { b: Built; asks: number }) {
  const [msg, set] = useState(''), skip = b.skipped.present + b.skipped.changed + b.skipped.twin
  return (
    <Sheet title={msg ? 'Import cofnięty' : b.docs.length ? 'Wczytano' : 'Nic nowego'} foot={<button class="btn" onClick={() => ui.close()}>Gotowe</button>}>
      {msg ? <p role="status">{msg}</p> : <>
        {b.docs.length ? <><dl class="sum"><div><dt>Dodane treningi</dt><dd>{b.sessions}</dd></div><div><dt>Zapisane serie</dt><dd>{b.sets}</dd></div><div><dt>Nowe ćwiczenia</dt><dd>{b.exercises}</dd></div></dl>
          <p>Otwórz kilka treningów i porównaj je z notatkami.</p></> : <p role="status">Wszystko z tego pliku już tu jest.</p>}
        {!!skip && <p class="mut">Pominięte, bo już były: {times(skip)}.</p>}
        {!!asks && !!b.exercises && <p class="mut">Pominięte pytania o podobne ćwiczenia: {asks}. Znajdziesz je w Ćwiczenia → Porządek.</p>}
        {!!b.docs.length && <><UndoButton u={b.undo} done={set} /><p class="mut">Cofnąć możesz też później, w „Dane i konto” na tym urządzeniu.</p></>}
      </>}
    </Sheet>
  )
}
