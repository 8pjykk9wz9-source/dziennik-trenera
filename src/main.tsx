import { render } from 'preact'
import { useEffect, useReducer, useRef, useState } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'
import { Account, cloudText, CloudStatus, startSync } from './account'
import { hue } from './cats'
import { ExerciseList, openForm } from './exercises'
import { ClientProgress, Overview, Side, Summary } from './desk'
import { alive, fmtGoal, history, letters, painText, sessionText, setCount, uid, unseen, whyText } from './logic'
import { AfterCard, Injuries, useKept } from './injury'
import { Access } from './dostep'
import { LastImport, openImport, parseFile } from './import'
import { isImport } from './importer'
import { NewPlanSheet, PlanView, start, Templates, TemplateSheet } from './plan'
import { TidySheet } from './porzadek'
import { Store } from './store'
import type { ProfileField } from './types'
import { Avatar, Danger, H, isWide, mmss, Name, Sheet, ToastBar, ui, useNow, when } from './ui'
import { liveSessions, SetButtons, Work } from './work'
import './style.css'

// Nowa wersja czeka, aż trener sam ją włączy: aplikacja nie przeładuje się w trakcie treningu.
const sw = { update: false }
const applyUpdate = registerSW({ onNeedRefresh: () => { sw.update = true; ui.notify() } })

const done = (clientId: string) => history(ui.store.data, clientId)
const Tabs = ({ at }: { at: 'home' | 'plans' | 'lib' }) => isWide() ? null : (
  <nav>
    <button aria-pressed={at === 'home'} onClick={() => ui.go({ v: 'home' })}>Podopieczni</button>
    <button aria-pressed={at === 'plans'} onClick={() => ui.go({ v: 'plans' })}>Plany</button>
    <button aria-pressed={at === 'lib'} onClick={() => ui.go({ v: 'lib' })}>Ćwiczenia</button>
  </nav>
)

function LiveRow({ id }: { id: string }) {
  const s = ui.store.data.sessions[id]!, c = ui.store.data.clients[s.clientId], now = useNow(1000)
  return (
    <button class="row c big" style={H(c?.hue ?? 0)} onClick={() => ui.go({ v: 'work', id })}>
      <span class="num time">{mmss((now - s.startedAt) / 1000)}</span><span><b>{c?.name ?? '?'}</b><small>{s.name} {s.title}</small></span><span class="go">›</span>
    </button>
  )
}
function Home() {
  const clients = alive(ui.store.data.clients).sort((a, b) => a.name.localeCompare(b.name, 'pl')), live = liveSessions()
  return (
    <>
      <header><h1>Podopieczni</h1>{isWide() ? <button class="btn" onClick={() => ui.open(() => <ClientSheet />)}>+ Dodaj podopiecznego</button> : <button class="ic" aria-label="Dane i konto" onClick={() => ui.open(() => <BackupSheet />)}>⋯</button>}</header>
      <main>
        {sw.update && !live.length && <button class="btn" onClick={() => applyUpdate(true)}>Jest nowa wersja. Włącz</button>}
        {!!live.length && <><h2>Trwa teraz</h2><div class="stk">{live.map((s) => <LiveRow key={s.id} id={s.id} />)}</div></>}
        <NewFromClients />
        <BackupNudge />
        {(!!live.length || !!unseen(ui.store.data).length) && !!clients.length && <h2>Wszyscy</h2>}
        {!clients.length && <section class="empty"><h2>Nie ma jeszcze podopiecznych</h2><p>Dodaj pierwszą osobę albo wczytaj plik z danymi.</p>
          <button class="btn s" onClick={() => ui.open(() => <BackupSheet />)}>Wczytaj dane z pliku</button></section>}
        {isWide() ? !!clients.length && <Overview /> : <div class="stk">
          {clients.map((c) => { const d = done(c.id); return (
            <button class="row" key={c.id} onClick={() => ui.go({ v: 'client', id: c.id })}>
              <Avatar name={c.name} h={c.hue} /><span><b>{c.name}</b><small>{d[0] ? `Ostatnio ${d[0].name} · ${when(d[0].startedAt, d[0].approx)}` : 'Jeszcze bez treningu'}</small></span><span class="go">›</span>
            </button>) })}
          <button class="btn s" onClick={() => ui.open(() => <ClientSheet />)}>+ Dodaj podopiecznego</button>
        </div>}
        <CloudStatus />
      </main>
      <Tabs at="home" />
    </>
  )
}
/** Treningi, które podopieczni zrobili sami, a trener ich jeszcze nie obejrzał. */
function NewFromClients() {
  const list = unseen(ui.store.data)
  if (!list.length) return null
  return (
    <section class="stk">
      <h2>Nowe od podopiecznych</h2>
      {list.map((s) => { const c = ui.store.data.clients[s.clientId]!, bad = s.check?.ok === false; return (
        <button class="row" key={s.id} onClick={() => ui.go({ v: 'sess', id: s.id })}>
          <Avatar name={c.name} h={c.hue} />
          <span><b>{c.name}: {s.title || s.name}</b><small>{when(s.startedAt)} · serie: {setCount(s)} · {bad ? `Coś było nie tak${s.check?.note ? `: „${s.check.note}”` : ''}` : s.check?.ok ? 'Wszystko OK' : 'bez odpowiedzi o samopoczucie'}</small>
            {s.check?.pains?.map((p) => <small key={p.injury} class={p.pain ? 'hurt' : undefined}>{p.text}: {painText(p)}</small>)}</span>
          <span class="go">›</span>
        </button>) })}
    </section>
  )
}
const KOPIA = 'kopia-do-pliku'
const lastFileBackup = () => { try { return Number(localStorage.getItem(KOPIA) ?? 0) } catch { return 0 } }
const daysAgo = (t: number) => Math.floor((Date.now() - t) / 86400000)
/** Darmowa chmura nie robi kopii zapasowych: przypominamy o kopii do pliku co dwa tygodnie. */
function BackupNudge() {
  const t = lastFileBackup()
  if (!alive(ui.store.data.sessions).length || (t && daysAgo(t) < 14)) return null
  return <button class="btn s" onClick={() => ui.open(() => <BackupSheet />)}>{t ? `Ostatnia kopia do pliku ${daysAgo(t)} dni temu. Zapisz nową` : 'Nie masz jeszcze kopii danych w pliku. Zapisz ją'}</button>
}

function ClientSheet() {
  const [name, set] = useState('')
  return (
    <Sheet title="Nowy podopieczny">
      <form class="stk" onSubmit={(e) => {
        e.preventDefault(); if (!name.trim()) return
        const id = uid(); ui.store.put('clients', { id, updatedAt: 0, name: name.trim(), hue: (18 + Object.keys(ui.store.data.clients).length * 67) % 360, note: '' }); ui.go({ v: 'client', id })
      }}>
        <label><span class="lab">Imię</span><input autoFocus autocomplete="off" value={name} onInput={(e) => set(e.currentTarget.value)} /></label>
        <button class="btn" disabled={!name.trim()}>Dodaj</button>
      </form>
    </Sheet>
  )
}
function Profile({ id }: { id: string }) {
  const c = ui.store.data.clients[id]!, phone = c.phone?.trim(), email = c.email?.trim(), goal = c.goal?.trim(), note = c.note.trim(), edit = () => ui.open(() => <ProfileSheet id={id} />)
  // Na telefonie pusty profil uzupełnia się przyciskiem w nagłówku.
  if (!phone && !email && !goal && !note) return <>{isWide() && <button class="btn s" onClick={edit}>Uzupełnij profil</button>}<Injuries id={id} /></>
  return (
    <><section class="stk">
      <div class="bar"><h2>Profil</h2><button class="chip" aria-label="Zmień profil" onClick={edit}>Zmień</button></div>
      <dl class="prof">
        {phone && <div><dt>Telefon</dt><dd><a href={`tel:${phone.replace(/[^+\d]/g, '')}`}>{phone}</a></dd></div>}
        {email && <div><dt>E-mail</dt><dd><a href={`mailto:${encodeURIComponent(email).replace('%40', '@')}`}>{email}</a></dd></div>}
        {goal && <div><dt>Cel</dt><dd>{goal}</dd></div>}
        {note && <div><dt>Notatka</dt><dd>{note}</dd></div>}
      </dl>
    </section><Injuries id={id} /></>
  )
}
function ProfileSheet({ id }: { id: string }) {
  const c = ui.store.data.clients[id]!, [name, setName, keepName] = useKept(c.name, (v) => up('name', v))
  const up = (f: ProfileField, v: string) => { const now = ui.store.data.clients[id]!; ui.store.put('clients', { ...now, [f]: v, edited: { ...now.edited, [f]: Date.now() } }) }
  return (
    <Sheet title="Profil podopiecznego">
      <label><span class="lab">Imię</span><input autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} onBlur={keepName} /></label>
      <label><span class="lab">Telefon</span><input type="tel" autocomplete="off" value={c.phone ?? ''} onInput={(e) => up('phone', e.currentTarget.value)} /></label>
      <label><span class="lab">E-mail</span><input type="email" autocomplete="off" autocapitalize="off" value={c.email ?? ''} onInput={(e) => up('email', e.currentTarget.value)} /></label>
      <label><span class="lab">Cel</span><input autocomplete="off" placeholder="np. 100 kg na ławce" value={c.goal ?? ''} onInput={(e) => up('goal', e.currentTarget.value)} /></label>
      <label><span class="lab">Notatka</span><textarea rows={4} placeholder="np. kontuzje i ograniczenia, dni treningów" value={c.note} onInput={(e) => up('note', e.currentTarget.value)} /></label>
      <p class="mut">Zmiany zapisują się same.</p>
      <button class="btn" onClick={() => ui.close()}>Gotowe</button>
    </Sheet>
  )
}
function BackupSheet() {
  const input = useRef<HTMLInputElement>(null), [msg, set] = useState('')
  const out = async () => {
    const f = new File([JSON.stringify(ui.store.backup())], `dziennik-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })
    const ok = () => { try { localStorage.setItem(KOPIA, String(Date.now())) } catch { /* tylko przypomnienie */ } set('Kopia zapisana.') }
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); ok() } catch (e) { if ((e as Error).name !== 'AbortError') set('Nie udało się zapisać pliku.') } return }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); ok()
  }
  const load = async (f?: File) => {
    if (!f) return
    if (f.size > 50e6) return set('Ten plik jest za duży, żeby go tu wczytać.')
    const x = parseFile(await f.text())
    if ('error' in x) return set(x.error)
    const { json } = x
    if (isImport(json)) return f.size > 10e6 ? set('Ten plik z notatkami jest za duży. Poproś Claude o kilka mniejszych, po kilka osób w każdym.') : openImport(json)
    try { const n = ui.store.restore(json); set(n ? `Wczytano pozycje: ${n}.` : 'Wszystko z tego pliku już tu jest.') } catch (e) { set((e as Error).message) }
  }
  return (
    <Sheet title="Dane i konto">
      <p class="mut">{cloudText()}.{!ui.store.owner && ' Zapisz kopię po treningu.'}</p>
      <button class="btn" onClick={out}>Zapisz kopię do pliku</button>
      <p class="mut">{lastFileBackup() ? `Ostatnia kopia do pliku: ${when(lastFileBackup())}.` : 'Kopii do pliku jeszcze nie było.'} Plik przechowuj w bezpiecznym miejscu: są w nim dane podopiecznych.</p>
      <button class="btn s" onClick={() => input.current?.click()}>Wczytaj z pliku</button>
      <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { void load(e.currentTarget.files?.[0]); e.currentTarget.value = '' }} />
      {msg && <p role="status"><b>{msg}</b></p>}
      <LastImport />
      <Account />
    </Sheet>
  )
}

function ClientView({ id }: { id: string }) {
  const c = ui.store.data.clients[id]!, hist = done(id)
  // Przygotowany trening znika z listy po wykonaniu. Zostaje w historii, skąd można go użyć ponownie.
  const ready = alive(ui.store.data.plans).filter((p) => p.blocks.length && p.clientId === id && !hist.some((s) => s.planId === p.id)).sort((a, b) => a.order - b.order)
  const live = liveSessions().find((s) => s.clientId === id)
  return (
    <>
      <header><button class="ic" onClick={() => ui.go({ v: 'home' })} aria-label="Wróć">‹</button><Name text={c.name} />{!isWide() && ![c.phone, c.email, c.goal, c.note].some((x) => x?.trim()) && <button class="chip" aria-label="Uzupełnij profil" onClick={() => ui.open(() => <ProfileSheet id={id} />)}>Profil</button>}</header>
      <main class="client">
        {isWide() && <ClientProgress id={id} />}
        <div class="rail">
        {live ? <button class="btn" onClick={() => ui.go({ v: 'work', id: live.id })}>Wróć do trwającego treningu</button> : <>
          <h2>Zacznij trening</h2>
          <div class="stk">
            {ready.map((p) => (
              <div class="it" key={p.id}><button class="o" onClick={() => start(id, p)}>
                <span class="lt grey">{p.name}</span><span><b>{p.title || p.name}</b><small>Ćwiczenia: {p.blocks.reduce((a, b) => a + b.items.length, 0)}{p.sentAt ? ' · wysłany' : ''}</small></span><b class="go sm">Start</b>
              </button><button class="ar" aria-label={`Zmień trening: ${p.title || p.name}`} onClick={() => ui.go({ v: 'plan', id: p.id })}>✎</button></div>))}
            <div class="two"><button class="btn" onClick={() => ui.open(() => <NewPlanSheet client={id} />)}>Ułóż trening</button>
              <button class="btn s fit" onClick={() => start(id, null)}>Pusty trening</button></div>
          </div></>}
        <div class="pf"><Profile id={id} /></div>
        <Access id={id} />
        <div class="bar"><h2>Historia</h2>{!!hist.length && <button class="chip" onClick={() => ui.go({ v: 'sum', id })}>Podsumowanie dla AI</button>}</div>
        {hist.length ? <div class="stk">{hist.map((s) => (
          <button class="row sm" key={s.id} onClick={() => ui.go({ v: 'sess', id: s.id })}><span class="lt grey">{s.name.slice(0, 4)}</span><span><b>{s.title || s.name}</b><small>{when(s.startedAt, s.approx)} · serie: {setCount(s)}{s.from === 'client' ? ' · wpisał podopieczny' : ''} {s.from === 'client' && !s.seen && <span class="new">nowy</span>}</small></span><span class="go">›</span></button>
        ))}</div> : <p class="mut">Pojawi się po pierwszym zakończonym treningu.</p>}
        </div>
      </main>
    </>
  )
}
function SessionView({ id }: { id: string }) {
  const s = ui.store.data.sessions[id]!, c = ui.store.data.clients[s.clientId], lt = letters(s)
  const back = () => ui.go({ v: 'client', id: s.clientId })
  const copy = async () => { try { await navigator.clipboard.writeText(sessionText(s)); ui.say('Skopiowano. Wklej w notatkach') } catch { ui.say('Nie udało się skopiować') } }
  // Otwarcie treningu od podopiecznego znaczy: trener go obejrzał.
  useEffect(() => { const x = ui.store.data.sessions[id]; if (x?.from === 'client' && !x.seen) ui.store.put('sessions', { ...x, seen: Date.now() }) }, [id])
  return (
    <>
      <header><button class="ic" onClick={back} aria-label="Wróć">‹</button><Name text={`${s.name} · ${c?.name ?? '?'}`} /></header>
      <main>
        <p class="mut">{when(s.startedAt, s.approx)}{!s.approx && s.endedAt - s.startedAt > 1 && ` · ${Math.max(1, Math.round((s.endedAt - s.startedAt) / 60000))} min`} · serie: {setCount(s)}</p>
        {s.from === 'client' && <p class="mut"><b>Wyniki wpisał podopieczny</b> przez swój link.</p>}
        {s.approx && <p class="mut">Przepisane z notatek. Data jest przybliżona, a wynik jest tylko tam, gdzie był zanotowany.</p>}
        <AfterCard s={s} />
        {s.blocks.map((b, i) => (
          <section class="stk" key={b.items[0]?.id ?? i}>
            {b.section !== s.blocks[i - 1]?.section && <h2>{b.section}</h2>}
            {b.items.map((t, j) => (
              <div class="card" key={t.id}>
                <span class="lt c" style={H(hue(t.ex.cat))}>{lt[i]}{j + 1}</span>
                <span><b>{t.ex.name}</b>{!t.sets.length && <small>Bez wyniku{(t.amount || t.load) && ` · cel ${fmtGoal(t, t.ex)}`}</small>}{t.note && <small>{t.note}</small>}
                  <SetButtons id={id} t={t} name={`: ${t.ex.name}`} />
                  {whyText(t) && <small>0: {whyText(t)}</small>}{t.comment && <small>„{t.comment}”</small>}
                </span>
              </div>
            ))}
          </section>
        ))}
        <div class="acts">
          <button class="btn s" onClick={() => ui.open(() => <TemplateSheet from={s} />)}>Zrób z tego plan</button>
          <button class="btn s" onClick={copy}>Kopiuj jako tekst</button>
          <Danger label="Usuń z historii" onConfirm={() => { ui.store.remove('sessions', id); back() }} />
        </div>
      </main>
    </>
  )
}
function Library() {
  return (
    <>
      <header><h1>Ćwiczenia</h1>{alive(ui.store.data.exercises).length > 1 && <button class="chip" aria-label="Porządek w ćwiczeniach" onClick={() => ui.open(() => <TidySheet />)}>Porządek</button>}</header>
      <main class="lib"><ExerciseList manage onPick={(e) => openForm(e, false, () => ui.close())} onNew={(e) => openForm(e, true, (x) => { ui.close(); ui.say(`Na liście: ${x.name}`) })} /></main>
      <Tabs at="lib" />
    </>
  )
}

/** Adres wskazuje coś, czego nie ma na tym urządzeniu. Gdy dane dojdą z chmury, właściwy ekran pokaże się sam. */
function Missing() {
  return (
    <>
      <header><h1>Nie ma tego na tym urządzeniu</h1></header>
      <main><p>Ten ekran mógł zostać usunięty albo dane nie są jeszcze pobrane z chmury.</p><button class="btn" onClick={() => ui.go({ v: 'home' })}>Przejdź do podopiecznych</button><CloudStatus /></main>
    </>
  )
}
function Screen() {
  const v = ui.view, d = ui.store.data
  if (v.v === 'lib') return <Library />
  if (v.v === 'plans') return <><Templates /><Tabs at="plans" /></>
  if (v.v === 'client' && d.clients[v.id] && !d.clients[v.id]!.deleted) return <ClientView key={v.id} id={v.id} />
  if (v.v === 'sum' && d.clients[v.id] && !d.clients[v.id]!.deleted) return <Summary key={v.id} id={v.id} />
  if ((v.v === 'work' || v.v === 'sess') && d.sessions[v.id] && !d.sessions[v.id]!.deleted) return d.sessions[v.id]!.endedAt ? <SessionView key={v.id} id={v.id} /> : <Work key={v.id} id={v.id} />
  const p = v.v === 'plan' ? d.plans[v.id] : undefined, owner = p?.clientId ? d.clients[p.clientId] : undefined
  if (p && !p.deleted && (!p.clientId || (owner && !owner.deleted))) return <PlanView key={p.id} id={p.id} />
  if (v.v !== 'home') return <Missing />
  return <Home />
}
function App() {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const a = ui.subscribe(() => tick(undefined as never)), b = ui.store.subscribe(() => tick(undefined as never))
    tick(undefined as never) // zmiana mogła przyjść między pierwszym rysowaniem a subskrypcją
    const wake = () => { if (document.visibilityState === 'visible') { void ui.store.recover(); ui.notify() } }
    document.addEventListener('visibilitychange', wake)
    return () => { a(); b(); document.removeEventListener('visibilitychange', wake) }
  }, [])
  return (
    <>
      {ui.store.failed && <p class="alarm" role="alert">Ostatnia zmiana nie jest jeszcze zapisana. Nie zamykaj aplikacji, próbuję ponownie.</p>}
      {isWide() ? <><Side openData={() => ui.open(() => <BackupSheet />)} /><div class={`pane ${ui.view.v}`}><Screen /></div></> : <Screen />}
      <ToastBar />
      {ui.sheet?.()}
    </>
  )
}

const root = document.getElementById('app')!
Store.open().then((s) => {
  ui.store = s
  void navigator.storage?.persist?.()
  startSync()
  render(<App />, root)
}, () => render(<main><section class="empty"><h2>Ten telefon nie pozwala zapisać danych</h2><p>Nie zaczynaj treningu. Zamknij aplikację i otwórz ją ponownie z ikony, nie w karcie prywatnej.</p></section></main>, root))
