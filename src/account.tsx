import { useEffect, useRef, useState } from 'preact/hooks'
import { Cloud, CloudError, MIN_PASS, passwordProblem } from './cloud'
import { CLOUD } from './config'
import { cleanResult, fromClient, missingExercises, strayPlan } from './logic'
import { Sync } from './sync'
import { claim } from './importy'
import type { ClientResult } from './types'
import { isWide, Sheet, ui } from './ui'

const cloud = CLOUD.url ? new Cloud(CLOUD.url, CLOUD.key) : null
let sync: Sync | null = null

/** Po zalogowaniu czeka na komplet danych z chmury, żeby nie przypisać treningu złej osobie. */
function tidy() {
  if (ui.store.owner && sync?.status !== 'ok') return
  const p = strayPlan(ui.store.data)
  if (p) ui.store.put('plans', p) // zapis woła tidy ponownie, aż nic nie zostanie
}
/** Pełna wymiana z chmurą. True: mamy zmiany ze wszystkich urządzeń, a chmura nasze. */
export async function syncNow(): Promise<boolean> { await sync?.run(); return sync?.status === 'ok' && !ui.store.pending().length }
export function startSync() {
  ui.store.subscribe(tidy); tidy()
  if (!cloud) return
  sync = new Sync(ui.store, cloud, () => { tidy(); ui.notify(); if (sync!.status === 'ok') void pullResults() })
  ui.store.subscribe(() => { if (ui.store.owner && ui.store.pending().length) sync!.later() })
  addEventListener('online', () => sync!.later(0))
  document.addEventListener('visibilitychange', () => sync!.later(0))
  // Zmiany z drugiego urządzenia.
  setInterval(() => { if (document.visibilityState === 'visible' && ui.store.owner) sync!.later(0) }, 60000)
  sync.later(0)
}

const items = (n: number) => `${n} ${n === 1 ? 'zmiana czeka' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'zmiany czekają' : 'zmian czeka'} na wysłanie`
const here = () => (isWide() ? 'tym komputerze' : 'tym telefonie')
export function cloudText(): string {
  if (!ui.store.owner) return `Dane są tylko na ${here()}`
  const n = ui.store.pending().length, st = sync?.status
  if (st === 'login') return 'Kopia w chmurze stoi. Zaloguj się ponownie'
  if (st === 'error') return `Kopia w chmurze nie działa. Dane są na ${here()}`
  if (n) return st === 'offline' ? `Bez internetu · ${items(n)}` : items(n)
  return st === 'offline' ? 'Wszystko w chmurze · teraz bez internetu' : 'Wszystko zapisane w chmurze'
}
const needLogin = () => !!cloud && (!ui.store.owner || sync?.status === 'login')
export const CloudStatus = () => (
  <>
    {needLogin() && <button class="btn s" onClick={openLogin}>{ui.store.owner ? 'Zaloguj się ponownie' : 'Zaloguj się i włącz kopię w chmurze'}</button>}
    <p class="status">{cloudText()}<br />Wersja {__APP_VERSION__}</p>
  </>
)
export function Account() {
  const [msg, set] = useState(''), [sure, ask] = useState(false)
  if (!cloud) return null
  if (needLogin()) return <button class="btn s" onClick={openLogin}>Zaloguj się</button>
  const out = async () => {
    set('')
    await sync!.run()
    if (ui.store.pending().length || sync!.status !== 'ok') { ask(false); return set('Nie wylogowuję: część danych nie jest jeszcze w chmurze. Połącz się z internetem i spróbuj ponownie.') }
    if (!sure) return ask(true)
    if (ui.store.owner) claim(localStorage, ui.store.owner)
    await cloud!.signOut(); await ui.store.wipe(); ui.go({ v: 'home' }); await sync!.run()
  }
  return (
    <>
      <p class="mut">Konto: {cloud.session?.email}</p>
      <button class="btn s" onClick={() => ui.open(() => <PasswordSheet />)}>Zmień hasło</button>
      <button class="btn d" onClick={out}>{sure ? `Na pewno? Dane znikną z tego ${isWide() ? 'komputera' : 'telefonu'}, zostaną w chmurze` : 'Wyloguj'}</button>
      {msg && <p class="err" role="alert">{msg}</p>}
    </>
  )
}

const openLogin = () => ui.open(() => <LoginSheet />)
function LoginSheet() {
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [show, setShow] = useState(false)
  const email = useRef<HTMLInputElement>(null), pass = useRef<HTMLInputElement>(null)
  const login = async () => {
    const to = email.current!.value.trim().toLowerCase(), word = pass.current!.value
    if (!to || !word) return setErr('Wpisz adres i hasło.')
    setBusy(true); setErr('')
    try {
      const s = await cloud!.signIn(to, word)
      if (ui.store.owner && ui.store.owner !== s.user) setErr(`Na ${here()} są dane innego konta. Zaloguj się na tamto konto i najpierw się wyloguj.`)
      else {
        cloud!.accept(s)
        if (!ui.store.owner) ui.store.setOwner(s.user)
        ui.close(); ui.say('Zalogowano'); void sync!.run()
      }
    } catch (e) { setErr(e instanceof CloudError ? e.message : 'Coś poszło nie tak. Spróbuj ponownie.') }
    setBusy(false)
  }
  return (
    <Sheet title="Logowanie">
      <form class="stk" onSubmit={(e) => { e.preventDefault(); if (!busy) void login() }}>
        <label><span class="lab">E-mail</span><input ref={email} type="email" autocomplete="username" autocapitalize="off" /></label>
        <label><span class="lab">Hasło</span><input ref={pass} type={(show ? 'text' : 'password') as 'password'} autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck={false} /></label>
        <div><button type="button" class="chip" aria-pressed={show} onClick={() => setShow(!show)}>Pokaż hasło</button></div>
        {err && <p class="err" role="alert">{err}</p>}
        <button class="btn" disabled={busy}>{busy ? 'Chwila…' : 'Zaloguj'}</button>
      </form>
    </Sheet>
  )
}

/** Zmiana hasła. Hasła są tylko w polach formularza, które znikają razem z arkuszem albo po zmianie. */
function PasswordSheet() {
  const [busy, setBusy] = useState(false), [show, setShow] = useState(false), [done, setDone] = useState('')
  const [err, setErr] = useState<{ at: number; text: string } | null>(null) // at: numer pola, 3 = cały formularz
  const form = useRef<HTMLFormElement>(null), old = useRef<HTMLInputElement>(null), neu = useRef<HTMLInputElement>(null), again = useRef<HTMLInputElement>(null), open = useRef(true)
  const email = cloud!.session?.email ?? ''
  useEffect(() => () => { open.current = false }, [])
  // Komunikat przy polu, którego dotyczy: klawiatura iPhone'a zasłania dół arkusza.
  useEffect(() => { if (!err) return; [old, neu, again][err.at]?.current?.focus(); form.current?.querySelector('.err')?.scrollIntoView({ block: 'nearest' }) }, [err])
  const change = async () => {
    const was = old.current!.value, word = neu.current!.value
    if (!was) return setErr({ at: 0, text: 'Wpisz obecne hasło.' })
    const bad = passwordProblem(word, was, email)
    if (bad) return setErr({ at: 1, text: bad })
    if (word !== again.current!.value) return setErr({ at: 2, text: 'Hasła nie są takie same. Wpisz nowe hasło jeszcze raz.' })
    setBusy(true); setErr(null); setShow(false)
    try {
      const others = await cloud!.changePassword(was, word)
      if (open.current) setDone(others ? 'Inne urządzenia wylogują się najpóźniej w ciągu godziny. Dane na nich zostaną, trzeba tylko zalogować się nowym hasłem.' : 'Nie udało się potwierdzić wylogowania innych urządzeń. Mogą być nadal zalogowane. Jeśli ktoś obcy znał stare hasło, zmień hasło jeszcze raz.')
      else ui.say('Hasło zmienione')
    } catch (e) {
      const c = e instanceof CloudError ? e : null, text = c?.message ?? 'Coś poszło nie tak. Nie wiadomo, czy hasło się zmieniło. Przy następnym logowaniu spróbuj najpierw nowego hasła.'
      if (!open.current) ui.say(text)
      else {
        if (!c || c.code === 'unknown') form.current?.reset()
        setErr({ at: c?.code === 'current_password_invalid' ? 0 : c?.code === 'same_password' || c?.code === 'weak_password' ? 1 : 3, text })
      }
    }
    setBusy(false); void sync!.run()
  }
  if (done) return <Sheet title="Hasło zmienione"><p role="status">{done}</p><button class="btn" onClick={() => ui.close()}>Gotowe</button></Sheet>
  const field = (at: number, label: string, ref: typeof old, auto: 'current-password' | 'new-password') => (
    <div>
      <label><span class="lab">{label}</span><input ref={ref} type={(show ? 'text' : 'password') as 'password'} autocomplete={auto} autocapitalize="off" autocorrect="off" spellcheck={false} enterkeyhint={at === 2 ? 'go' : 'next'} aria-invalid={err?.at === at} aria-describedby={err?.at === at ? 'haslo-blad' : undefined} {...(at > 0 && { passwordrules: `minlength: ${MIN_PASS};` })} /></label>
      {err?.at === at && <p class="err" role="alert" id="haslo-blad">{err.text}</p>}
    </div>
  )
  return (
    <Sheet title="Zmień hasło" hold onClose={() => { if (!busy) ui.close() }}>
      <form ref={form} class="stk" noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) void change() }}>
        {/* Dla menedżera haseł: wie, które konto zaktualizować. */}
        <input class="vh" type="email" autocomplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />
        {field(0, 'Obecne hasło', old, 'current-password')}
        {field(1, `Nowe hasło, co najmniej ${MIN_PASS} znaków`, neu, 'new-password')}
        {field(2, 'Powtórz nowe hasło', again, 'new-password')}
        <div><button type="button" class="chip" aria-pressed={show} onClick={() => setShow(!show)}>Pokaż hasła</button></div>
        {err?.at === 3 && <p class="err" role="alert">{err.text}</p>}
        <button class="btn" disabled={busy}>{busy ? 'Chwila…' : 'Zmień hasło'}</button>
      </form>
    </Sheet>
  )
}

/* ---- osobisty link podopiecznego ---- */
export const linkUrl = (k: string) => `${location.origin}/p/#${k}`
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
/** Daje nowy link (stary przestaje działać). Wymaga logowania i internetu, bo link musi trafić do bazy. */
export async function giveLink(clientId: string): Promise<string> {
  if (!cloud || !sync || !ui.store.owner) throw new Error('Najpierw zaloguj się i włącz kopię w chmurze.')
  if (ui.store.pending().length) await sync.run() // podopieczny musi już być w chmurze
  const k = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/\+/g, '-').replace(/\//g, '_')
  let at: number
  try { at = await cloud.giveAccess(clientId, hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))) } catch (e) { throw linkError(e) }
  const c = ui.store.data.clients[clientId]!
  ui.store.put('clients', { ...c, link: { k, at: typeof at === 'number' ? at : Date.now() } })
  return linkUrl(k)
}
export async function takeLink(clientId: string) {
  if (!cloud || !ui.store.owner) throw new Error('Najpierw zaloguj się i włącz kopię w chmurze.')
  let at: number
  try { at = await cloud.takeAccess(clientId) } catch (e) { throw linkError(e) }
  ui.store.put('clients', { ...ui.store.data.clients[clientId]!, link: { at: typeof at === 'number' ? at : Date.now() } })
}
function linkError(e: unknown) {
  const c = e as CloudError
  if (c.kind === 'offline') return new Error('Brak internetu. Link działa dopiero po zapisaniu w chmurze, spróbuj za chwilę.')
  if (c.kind === 'login') return new Error('Zaloguj się ponownie w „Dane i konto”.')
  if (/nie ma takiego/.test(c.message)) return new Error('Ta osoba nie jest jeszcze zapisana w chmurze. Spróbuj za chwilę.')
  return new Error('Nie udało się. Spróbuj ponownie.')
}
export const canLink = () => !!cloud && !!ui.store.owner
/** Stan linku z serwera. Null bez internetu. */
export const accessState = async (clientId: string) => { try { return cloud ? await cloud.accessState(clientId) : null } catch { return null } }

/* ---- wyniki od podopiecznych ---- */
let pulling = false
/** Pobiera wyniki wpisane przez podopiecznych i zapisuje je jako treningi trenera. Numer ostatniego pobranego trzymamy osobno dla każdego konta. */
export async function pullResults() {
  const owner = ui.store.owner
  if (!cloud || !owner || pulling) return
  pulling = true
  const key = `wyniki-po-${owner}`, waitKey = `wyniki-czekaja-${owner}`
  // Niezakończone treningi czekają tutaj, aż podopieczny je zakończy albo minie 12 godzin od ostatniej serii.
  let waiting: Record<string, ClientResult> = {}
  try { waiting = JSON.parse(localStorage.getItem(waitKey) ?? '{}') ?? {} } catch { /* zaczynamy od pustej */ }
  const take = (raw: ClientResult) => {
    const w = cleanResult(raw)
    if (!w) return // zepsuty zapis: pomijamy go, żeby nie zatrzymał następnych
    try {
      if (missingExercises(ui.store.data, w)) { waiting[w.id] = w; return }
      const s = fromClient(ui.store.data, w, Date.now())
      if (s) ui.store.put('sessions', s)
      if (s || w.endedAt || ui.store.data.sessions[w.id]?.deleted) delete waiting[w.id]; else waiting[w.id] = w
    } catch { delete waiting[w.id] }
  }
  try {
    for (const w of Object.values(waiting)) take(w)
    for (;;) {
      const after = Number(localStorage.getItem(key) ?? 0), list = await cloud.results(after)
      for (const r of list) take(r.data)
      localStorage.setItem(waitKey, JSON.stringify(waiting))
      if (list.length) localStorage.setItem(key, String(list.at(-1)!.seq))
      if (list.length < 100) break
    }
  } catch { /* spróbujemy przy następnej synchronizacji */ } finally { pulling = false }
}
