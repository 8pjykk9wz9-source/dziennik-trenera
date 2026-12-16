import { useRef, useState } from 'preact/hooks'
import { Cloud, CloudError } from './cloud'
import { CLOUD } from './config'
import { Sync } from './sync'
import { Sheet, ui } from './ui'

const cloud = CLOUD.url ? new Cloud(CLOUD.url, CLOUD.key) : null
let sync: Sync | null = null

export function startSync() {
  if (!cloud) return
  sync = new Sync(ui.store, cloud, ui.notify)
  ui.store.subscribe(() => { if (ui.store.owner && ui.store.pending().length) sync!.later() })
  addEventListener('online', () => sync!.later(0))
  document.addEventListener('visibilitychange', () => sync!.later(0))
  // Zmiany z drugiego urządzenia.
  setInterval(() => { if (document.visibilityState === 'visible' && ui.store.owner) sync!.later(0) }, 60000)
  sync.later(0)
}

const items = (n: number) => `${n} ${n === 1 ? 'zmiana czeka' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'zmiany czekają' : 'zmian czeka'} na wysłanie`
export function cloudText(): string {
  if (!ui.store.owner) return 'Dane są tylko na tym telefonie'
  const n = ui.store.pending().length, st = sync?.status
  if (st === 'login') return 'Kopia w chmurze stoi. Zaloguj się ponownie'
  if (st === 'error') return 'Kopia w chmurze nie działa. Dane są na tym telefonie'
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
    await cloud!.signOut(); await ui.store.wipe(); ui.go({ v: 'home' }); await sync!.run()
  }
  return (
    <>
      <p class="mut">Konto: {cloud.session?.email}</p>
      <button class="btn d" onClick={out}>{sure ? 'Na pewno? Dane znikną z tego telefonu, zostaną w chmurze' : 'Wyloguj'}</button>
      {msg && <p class="err" role="alert">{msg}</p>}
    </>
  )
}

/* Trener wychodzi z aplikacji po kod, a iPhone może ją wtedy zamknąć. Dlatego pamiętamy, że kod został wysłany. */
const WAIT = 'konto-kod'
const waiting = (): string => { try { const w = JSON.parse(localStorage.getItem(WAIT) ?? 'null'); return w && Date.now() - w.at < 15 * 60000 ? w.email : '' } catch { return '' } }
export const openLogin = () => ui.open(() => <LoginSheet />)
export const resumeLogin = () => { if (cloud && waiting() && needLogin()) openLogin() }

function LoginSheet() {
  const [email, setEmail] = useState(waiting), [sent, setSent] = useState(!!email), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const attempt = async (f: () => Promise<void>) => {
    setBusy(true); setErr('')
    try { await f() } catch (e) { setErr(e instanceof CloudError ? e.message : 'Coś poszło nie tak. Spróbuj ponownie.') }
    setBusy(false)
  }
  const send = () => attempt(async () => {
    const to = (sent ? email : field.current!.value).trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(to)) return setErr('Wpisz adres e-mail.')
    await cloud!.sendCode(to)
    localStorage.setItem(WAIT, JSON.stringify({ email: to, at: Date.now() })); setEmail(to); setSent(true)
  })
  const check = () => attempt(async () => {
    const code = field.current!.value.replace(/\s/g, '')
    if (!/^\d{6,10}$/.test(code)) return setErr('Wpisz cyfry z e-maila.')
    const s = await cloud!.verify(email, code)
    if (ui.store.owner && ui.store.owner !== s.user) return setErr('Na tym telefonie są dane innego konta. Zaloguj się na tamto konto i najpierw się wyloguj.')
    cloud!.accept(s); localStorage.removeItem(WAIT)
    if (!ui.store.owner) ui.store.setOwner(s.user)
    ui.close(); ui.say('Zalogowano'); void sync!.run()
  })
  return (
    <Sheet title={sent ? 'Wpisz kod' : 'Logowanie'}>
      <form class="stk" onSubmit={(e) => { e.preventDefault(); if (!busy) void (sent ? check() : send()) }}>
        {sent
          ? <label key="kod"><span class="lab">Kod wysłany na {email}</span><input ref={field} inputMode="numeric" autocomplete="one-time-code" /></label>
          : <label key="email"><span class="lab">E-mail</span><input ref={field} type="email" autocomplete="email" autocapitalize="off" /></label>}
        {err && <p class="err" role="alert">{err}</p>}
        <button class="btn" disabled={busy}>{busy ? 'Chwila…' : sent ? 'Zaloguj' : 'Wyślij kod'}</button>
      </form>
      {sent && <div class="two">
        <button class="btn s" disabled={busy} onClick={send}>Wyślij nowy kod</button>
        <button class="btn s" disabled={busy} onClick={() => { localStorage.removeItem(WAIT); setSent(false); setErr('') }}>Inny adres</button>
      </div>}
    </Sheet>
  )
}
