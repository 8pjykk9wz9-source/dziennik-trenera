import { plainText } from './skrot'
import type { Doc, Col } from './types'

export interface Remote { col: Col; seq: number; data: Doc }
export type PushResult = ({ ok: false } & Remote) | { ok: true; col: Col; seq: number; id: string; at: number }
export interface Session { access: string; refresh: string; exp: number; user: string; email: string }
/** kind: 'offline' – spróbuj później, 'login' – trzeba zalogować się ponownie, 'other' – odmowa serwera. */
export class CloudError extends Error { constructor(public kind: 'offline' | 'login' | 'other', msg: string, public status = 0, public code = '') { super(msg) } }
type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Logowanie hasłem i dwa wywołania bazy: pobierz i wyślij. */
export class Cloud {
  constructor(private url: string, private key: string, private kv: KV = localStorage, private get: typeof fetch = (...a) => fetch(...a)) {}
  get session(): Session | null { try { return JSON.parse(this.kv.getItem('konto') ?? 'null') } catch { return null } }
  private keep(s: Session | null) { if (s) this.kv.setItem('konto', JSON.stringify(s)); else this.kv.removeItem('konto') }

  private async call(path: string, body: unknown, token?: string, method = 'POST'): Promise<any> {
    let r: Response
    try {
      r = await this.get(this.url + path, {
        method, body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
        headers: { apikey: this.key, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      })
    } catch { throw new CloudError('offline', 'Brak połączenia z internetem.') }
    const json = await r.json().catch(() => null)
    if (r.ok) return json
    throw new CloudError(r.status >= 500 || r.status === 429 ? 'offline' : r.status === 401 ? 'login' : 'other', String(json?.msg ?? json?.message ?? r.status), r.status, String(json?.error_code ?? json?.code ?? ''))
  }
  private from(j: any): Session {
    return { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, user: j.user.id, email: j.user.email }
  }
  private async grant(email: string, password: string): Promise<Session> { return this.from(await this.call('/auth/v1/token?grant_type=password', { email, password })) }
  /** Sprawdza hasło. Sesję zapisuje dopiero `accept`, gdy wiadomo, że dane na telefonie należą do tego konta. */
  async signIn(email: string, password: string): Promise<Session> {
    try { return await this.grant(email, password) } catch (e) {
      const c = e as CloudError
      if (c.status === 429) throw new CloudError('offline', 'Za dużo prób. Odczekaj minutę i spróbuj ponownie.', 429)
      throw c.kind === 'offline' ? c : new CloudError('other', 'Błędny adres lub hasło.', c.status)
    }
  }
  accept(s: Session) { this.keep(s) }
  async signOut() {
    const s = this.session
    this.keep(null)
    if (s) await this.drop(s)
  }
  private drop(s: Session): Promise<void> { return this.call('/auth/v1/logout?scope=local', {}, s.access).catch(() => {}) }
  /** Zmienia hasło. Zwraca, czy serwer potwierdził wylogowanie innych urządzeń. Błąd nigdy nie wylogowuje tego urządzenia.
   *  Sesja ze sprawdzenia hasła od razu zastępuje dotychczasową: jest świeża, więc Supabase nie zażąda kodu z e-maila,
   *  i zostaje ważna także wtedy, gdy hasło się zmieni, a odpowiedź zginie. */
  async changePassword(old: string, neu: string): Promise<boolean> {
    const same = 'Hasło się nie zmieniło.'
    const fail = (e: unknown, rest: (c: CloudError) => CloudError) => {
      const c = e as CloudError
      if (c.status === 429) return new CloudError('offline', `Za dużo prób. ${same} Odczekaj kilka minut i spróbuj ponownie.`, 429, c.code)
      return rest(c)
    }
    const before = (c: CloudError) => c.kind === 'offline' ? new CloudError('offline', `Brak połączenia z chmurą. ${same} Spróbuj ponownie, gdy będzie internet.`, c.status) : null
    let s: Session
    try { await this.token() } catch (e) { throw fail(e, (c) => before(c) ?? new CloudError('login', `${same} Zaloguj się ponownie i spróbuj jeszcze raz.`, c.status)) }
    const email = this.session?.email, gone = () => new CloudError('login', `${same} Zaloguj się ponownie i spróbuj jeszcze raz.`)
    if (!email) throw gone() // wylogowanie w innym oknie
    try { s = await this.grant(email, old) } catch (e) { throw fail(e, (c) => before(c) ?? new CloudError('other', 'Obecne hasło jest nieprawidłowe.', c.status, 'current_password_invalid')) }
    const swap = async () => { const x = this.session; if (x?.user !== s.user) return null; this.keep(s); return x }
    const prev = await (navigator.locks ? navigator.locks.request('konto', swap) : swap())
    if (!prev) { await this.drop(s); throw gone() }
    void this.drop(prev)
    try { await this.call('/auth/v1/user', { password: neu, current_password: old }, s.access, 'PUT') } catch (e) {
      throw fail(e, (c) => c.kind === 'offline'
        ? new CloudError('offline', 'Połączenie się urwało i nie wiadomo, czy hasło się zmieniło. Przy następnym logowaniu spróbuj najpierw nowego hasła, a potem starego.', c.status, 'unknown')
        : new CloudError('other', REFUSED[c.code] ?? `${same} Serwer odmówił. Spróbuj ponownie później.`, c.status, c.code))
    }
    try { await this.call('/auth/v1/logout?scope=others', {}, s.access); return true } catch { return false }
  }
  /** Odświeża sesję najwyżej raz naraz, także gdy aplikacja jest otwarta w dwóch oknach. */
  private async token(stale?: string): Promise<string> {
    const fresh = () => { const s = this.session; if (!s) throw new CloudError('login', 'Brak logowania.'); return s.exp - Date.now() > 60000 && s.access !== stale ? s.access : null }
    const now = fresh()
    if (now) return now
    const renew = async () => {
      const again = fresh()
      if (again) return again
      const old = this.session!
      try {
        const s = this.from(await this.call('/auth/v1/token?grant_type=refresh_token', { refresh_token: old.refresh }))
        if (this.session?.refresh === old.refresh) this.keep(s)
        return s.access
      } catch (e) { const c = e as CloudError; throw c.kind === 'offline' ? c : new CloudError('login', 'Zaloguj się ponownie.') }
    }
    return navigator.locks ? navigator.locks.request('konto', renew) : renew()
  }
  private async rpc(name: string, args: unknown) {
    const t = await this.token()
    try { return await this.call(`/rest/v1/rpc/${name}`, args, t) } catch (e) {
      if ((e as CloudError).kind !== 'login') throw e
      return this.call(`/rest/v1/rpc/${name}`, args, await this.token(t))
    }
  }
  pull(after: number, lim: number): Promise<Remote[]> { return this.rpc('pull', { after, lim }) }
  /** Osobisty link podopiecznego: w bazie tylko skrót klucza. */
  accessState(client: string): Promise<AccessState | null> { return this.rpc('dostep_stan', { client }) }
  giveAccess(client: string, h: string): Promise<number> { return this.rpc('dostep_daj', { client, h }) }
  takeAccess(client: string): Promise<number> { return this.rpc('dostep_odbierz', { client }) }
  /** Nowe wyniki od podopiecznych, po numerze kolejnym. */
  results(after: number): Promise<{ seq: number; data: import('./types').ClientResult }[]> { return this.rpc('wyniki_pobierz', { after, lim: 100 }) }
  push(docs: { col: Col; base: number; data: Doc }[]): Promise<PushResult[]> {
    // Ucięta emotka albo znak zerowy, np. z wklejonego tekstu: baza odrzuciłaby całą paczkę.
    const text = JSON.stringify(docs)
    return this.rpc('push', { docs: /\\u0000|\\ud[89a-f]/i.test(text) ? JSON.parse(text, (_, v) => (typeof v === 'string' ? plainText(v) : v)) : docs })
  }
}

/** Stan osobistego linku: kiedy dany, czy jest zgoda i PIN, czy zablokowany albo wycofany. Czasy w ms. */
export interface AccessState { od: number; zgoda: number | null; pin: boolean; zablokowany: boolean; wycofana: number | null; odebrany: number | null }

/** Odmowy zmiany hasła po kodzie błędu Supabase. */
const REFUSED: Record<string, string> = {
  weak_password: 'To hasło jest za słabe albo znane z wycieków. Wymyśl inne.',
  same_password: 'Nowe hasło musi być inne niż obecne.',
  current_password_invalid: 'Obecne hasło jest nieprawidłowe.',
  reauthentication_needed: 'Hasło się nie zmieniło. Serwer wymaga dodatkowego potwierdzenia. Poproś właściciela aplikacji o pomoc.',
}
// Ciągi z klawiatury i alfabetu. Pierwszy znak cyfr jest powtórzony na końcu, bo po 9 bywa 0, a po 0 znowu 1.
const ROWS = ['12345678901', 'abcdefghijklmnopqrstuvwxyz', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1qaz', '2wsx', '3edc', '4rfv', '5tgb', '6yhn', '7ujm']
const near = (a: string, b: string) => a === b || ROWS.some((r) => r.includes(a + b) || r.includes(b + a))
/** Hasło z samych ciągów po co najmniej 3 znaki: 1234567890, qwerty12345, aaaaabbbbb. */
function simple(p: string) {
  let run = 1
  for (let i = 1; i <= p.length; i++) if (i < p.length && near(p[i - 1]!, p[i]!)) run++; else { if (run < 3) return false; run = 1 }
  return true
}
export const MIN_PASS = 10 // tyle samo w supabase/config.toml
/** Co jest nie tak z nowym hasłem. Null, gdy jest dobre. */
export function passwordProblem(neu: string, old: string, email: string): string | null {
  const low = neu.toLowerCase(), mail = email.toLowerCase(), name = mail.split('@')[0]!
  if ([...neu].length < MIN_PASS) return `Nowe hasło musi mieć co najmniej ${MIN_PASS} znaków.`
  if (new TextEncoder().encode(neu).length > 72) return 'Nowe hasło jest za długie. Skróć je do 72 znaków, a polskie litery licz podwójnie.'
  if (neu !== neu.trim()) return 'Usuń spację z początku lub końca nowego hasła.'
  if (neu === old) return 'Nowe hasło musi być inne niż obecne.'
  if (mail && low.includes(mail) || name.length > 2 && low.includes(name) && low.replace(name, '').length < 5) return 'Nowe hasło nie może być Twoim adresem e-mail ani jego częścią.'
  if (simple(low)) return 'To hasło łatwo odgadnąć: to prosty ciąg znaków. Wymyśl inne.'
  return null
}
