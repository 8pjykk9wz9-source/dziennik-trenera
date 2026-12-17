import { useEffect, useRef, useState } from 'preact/hooks'
import { addInjury, askPains, injuriesOf, nf, painText, painsOf, setPain, STATUS, uid } from './logic'
import type { Check, Injury, InjuryStatus, Pain, Session } from './types'
import { Chips, Danger, Sheet, ui, when } from './ui'

const session = (id: string) => ui.store.data.sessions[id]!
const client = (id: string) => ui.store.data.clients[id]!
const save = (s: Session) => ui.store.put('sessions', s)
const putInjury = (clientId: string, x: Injury) => ui.store.put('clients', addInjury(client(clientId), x))

/** Tekst zapisywany dopiero po opuszczeniu pola lub zamknięciu okna: przy kasowaniu po literze zostałaby sama pierwsza. Pustego nie zapisuje. */
export function useKept(start: string, keep: (v: string) => void): [string, (v: string) => void, () => void] {
  const [v, set] = useState(start), now = useRef(v), fn = useRef(keep), old = useRef(start)
  now.current = v; fn.current = keep
  const flush = () => { const t = now.current.trim(); if (t && t !== old.current) { old.current = t; fn.current(t) } }
  useEffect(() => flush, [])
  return [v, set, flush]
}

/** Pytania po treningu. Każda odpowiedź zapisuje się od razu, a brak odpowiedzi zostaje brakiem. */
export function CheckForm({ id }: { id: string }) {
  const s = session(id), check = s.check, pains = askPains(ui.store.data, s)
  const up = (p: Partial<Check>) => { const now = session(id); save({ ...now, check: { at: 0, pains: [], ...now.check, ...p } }) }
  // Szybkie drugie stuknięcie nie może odznaczyć odpowiedzi ani, gdy okno właśnie zmieniło wysokość, trafić w inne pytanie.
  const tapped = useRef({ at: 0, key: '', moves: false })
  const tap = (key: string, moves: boolean, fn: () => void) => {
    const l = tapped.current, at = Date.now()
    if (at - l.at < 450 && (l.moves || l.key === key)) return
    tapped.current = { at, key, moves }; fn()
  }
  const pain = (p: Pain) => save(setPain(session(id), p, Date.now()))
  const items = [...new Map(s.blocks.flatMap((b) => b.items).filter((t) => t.sets.length).map((t) => [t.exId, t.ex.name]))]
  const report = () => {
    const text = check?.note?.trim(); if (!text) return
    const x: Injury = { id: uid(), text, since: s.endedAt || Date.now(), status: 'active', changed: Date.now(), at: Date.now() }
    putInjury(s.clientId, x); up({ note: '', noteAt: Date.now() }); pain({ injury: x.id, text })
  }
  return (
    <>
      <div class="ask"><div class="yn"><b>Czy wszystko OK?</b><Chips options={[[1, 'Tak'], [0, 'Nie']]} value={check?.ok === undefined ? -1 : check.ok ? 1 : 0} onPick={(v) => tap(`ok${v}`, true, () => up({ ok: check?.ok === (v === 1) ? undefined : v === 1, at: Date.now() }))} /></div>
        {check?.ok === false && <>
          <textarea rows={2} aria-label="Co było nie tak" placeholder="Co było nie tak?" value={check.note ?? ''} onInput={(e) => up({ note: e.currentTarget.value, noteAt: Date.now() })} />
          {!!check.note?.trim() && <button class="btn s" onClick={() => { tapped.current = { at: Date.now(), key: '', moves: true }; report() }}>Zapisz to jako kontuzję</button>}
        </>}</div>
      {pains.map((p) => {
        const last = painsOf(ui.store.data, s.clientId, p.injury).find((x) => x.s.id !== id && x.s.startedAt < s.startedAt && x.p.pain !== undefined)
        return (
          <div class="ask" key={p.injury} role="group" aria-label={`Kontuzja: ${p.text}`}>
            <b>{p.text}</b><small>{last ? `Ostatnio ${painText(last.p)} · ${when(last.s.startedAt, last.s.approx)}` : 'Pierwsze pytanie o tę kontuzję'}</small>
            <div class="yn"><span>Czy pojawił się ból?</span>
            <Chips options={[[0, 'Nie'], [1, 'Tak']]} value={p.pain === undefined ? -1 : p.pain ? 1 : 0} onPick={(v) => tap(`${p.injury}${v}`, !!v || !!p.pain, () => pain({ injury: p.injury, text: p.text, pain: p.pain === !!v ? undefined : !!v }))} /></div>
            {p.pain && <>
              <span class="lab">Jak mocno, od 1 do 10</span>
              <div class="grid num">{Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <button key={n} aria-pressed={p.level === n} onClick={() => tap(`${p.injury}n${n}`, false, () => pain({ ...p, level: p.level === n ? undefined : n }))}>{nf(n)}</button>)}</div>
              <span class="lab">W porównaniu z ostatnim razem</span>
              <Chips options={[['better', 'Lepiej'], ['same', 'Tak samo'], ['worse', 'Gorzej']] as [NonNullable<Pain['vs']>, string][]} value={p.vs as NonNullable<Pain['vs']>} onPick={(vs) => tap(`${p.injury}${vs}`, false, () => pain({ ...p, vs: p.vs === vs ? undefined : vs }))} />
              <label><span class="lab">Przy którym ćwiczeniu (opcjonalnie)</span>
                <select value={p.exId ?? ''} onChange={(e) => { const exId = e.currentTarget.value, ex = items.find((x) => x[0] === exId)?.[1]; pain({ ...p, exId: exId || undefined, ex }) }}>
                  <option value="">Nie wiem albo ogólnie</option>{items.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                </select></label>
            </>}
          </div>
        )
      })}
    </>
  )
}
/** Odpowiedzi przy treningu w historii. Można je uzupełnić albo poprawić później. */
export function AfterCard({ s }: { s: Session }) {
  const c = s.check, has = !!c && (c.ok !== undefined || c.pains.length > 0)
  if (s.approx && !has) return null
  return (
    <section class="after">
      <div><b>Po treningu</b>{!has && <small>Brak odpowiedzi</small>}
        {c?.ok !== undefined && <small>{c.ok ? 'Wszystko OK' : `Nie wszystko OK${c.note?.trim() ? `: ${c.note.trim()}` : ''}`}</small>}
        {c?.pains.map((p) => <small key={p.injury}>{p.text}: {painText(p)}</small>)}</div>
      <button class="chip" aria-label="Zmień odpowiedzi po treningu" onClick={() => ui.open(() => <Sheet title="Po treningu" foot={<button class="btn" onClick={() => ui.close()}>Gotowe</button>}><CheckForm id={s.id} /></Sheet>)}>{has ? 'Zmień' : 'Uzupełnij'}</button>
    </section>
  )
}

const OPTIONS = Object.entries(STATUS) as [InjuryStatus, string][]
const openNewInjury = (id: string) => ui.open(() => <InjurySheet id={id} />)
export function Injuries({ id }: { id: string }) {
  const list = injuriesOf(client(id))
  return (
    <section class="stk">
      <div class="bar"><h2>Kontuzje</h2><button class="chip" aria-label="Dodaj kontuzję" onClick={() => openNewInjury(id)}>+ Dodaj</button></div>
      {list.map((x) => { const last = painsOf(ui.store.data, id, x.id).find((q) => q.p.pain !== undefined); return (
        <button class="row sm" key={x.id} onClick={() => ui.open(() => <InjurySheet id={id} injury={x.id} />)}>
          <span class="res"><b>{x.text}</b><small>{last ? `${painText(last.p)} · ${when(last.s.startedAt)}` : `od ${when(x.since)}`}</small></span><span class={`tag ${x.status}`}>{STATUS[x.status]}</span>
        </button>) })}
    </section>
  )
}
function InjurySheet({ id, injury }: { id: string; injury?: string }) {
  const x = injury ? injuriesOf(client(id)).find((q) => q.id === injury) : undefined, [text, setText] = useState('')
  const now = () => client(id).injuries?.find((q) => q.id === injury)
  const up = (p: Partial<Injury>) => { const q = now(); if (q && !q.gone) putInjury(id, { ...q, ...p, at: Date.now() }) }
  const [name, setName, flush] = useKept(x?.text ?? '', (v) => up({ text: v, named: Date.now() }))
  if (!injury) return (
    <Sheet title="Nowa kontuzja">
      <form class="stk" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; putInjury(id, { id: uid(), text: text.trim(), since: Date.now(), status: 'active', changed: Date.now(), at: Date.now() }); ui.close() }}>
        <label><span class="lab">Co się dzieje</span><input autoFocus autocomplete="off" maxLength={120} placeholder="np. lewe kolano, ból przy zgięciu" value={text} onInput={(e) => setText(e.currentTarget.value)} /></label>
        <p class="mut">Po każdym treningu aplikacja zapyta, czy pojawił się ból. Jeśli podopieczny ma link, zobaczy ten opis w pytaniu po treningu, więc pisz go tak, jak do niego.</p>
        <button class="btn" disabled={!text.trim()}>Dodaj kontuzję</button>
      </form>
    </Sheet>
  )
  if (!x) return <Sheet title="Kontuzja usunięta">{null}</Sheet>
  const answers = painsOf(ui.store.data, id, x.id)
  return (
    <Sheet title="Kontuzja">
      <label><span class="lab">Opis</span><input autocomplete="off" maxLength={120} value={name} onInput={(e) => setName(e.currentTarget.value)} onBlur={flush} /></label>
      <div><span class="lab">Status, od {when(x.changed)}</span><Chips options={OPTIONS} value={x.status} onPick={(status) => { if (status !== x.status) up({ status, changed: Date.now() }) }} /></div>
      <p class="mut">{x.status === 'active' ? 'Pytamy o nią po każdym treningu.' : x.status === 'watch' ? 'Widać ją na profilu, ale o nią nie pytamy.' : 'Zostaje w historii. Nie pytamy o nią.'}</p>
      <div><span class="lab">Odpowiedzi po treningach</span>
        {answers.length ? <div class="stk">{answers.map(({ s, p }) => <button class="row sm" key={s.id} onClick={() => ui.go({ v: 'sess', id: s.id })}><span class="res"><b>{painText(p)}</b><small>{when(s.startedAt, s.approx)} · {s.name} {s.title}</small></span><span class="go">›</span></button>)}</div>
          : <p>Jeszcze żadnych.</p>}</div>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
      <Danger label="Usuń kontuzję" onConfirm={() => { up({ gone: true }); ui.close() }} />
    </Sheet>
  )
}
