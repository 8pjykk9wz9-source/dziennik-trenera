import type { Doc, Col } from './types'

export interface Remote { col: Col; seq: number; data: Doc }
export type PushResult = ({ ok: false } & Remote) | { ok: true; col: Col; seq: number; id: string; at: number }
export interface Session { access: string; refresh: string; exp: number; user: string; email: string }
/** kind: 'offline' – spróbuj później, 'login' – trzeba zalogować się ponownie, 'other' – odmowa serwera. */
export class CloudError extends Error { constructor(public kind: 'offline' | 'login' | 'other', msg: string, public status = 0) { super(msg) } }
type KV = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

/** Logowanie hasłem i dwa wywołania bazy: pobierz i wyślij. */
export class Cloud {
  constructor(private url: string, private key: string, private kv: KV = localStorage, private get: typeof fetch = (...a) => fetch(...a)) {}
  get session(): Session | null { try { return JSON.parse(this.kv.getItem('konto') ?? 'null') } catch { return null } }
  private keep(s: Session | null) { if (s) this.kv.setItem('konto', JSON.stringify(s)); else this.kv.removeItem('konto') }

  private async call(path: string, body: unknown, token?: string): Promise<any> {
    let r: Response
    try {
      r = await this.get(this.url + path, {
        method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
        headers: { apikey: this.key, 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      })
    } catch { throw new CloudError('offline', 'Brak połączenia z internetem.') }
    const json = await r.json().catch(() => null)
    if (r.ok) return json
    throw new CloudError(r.status >= 500 || r.status === 429 ? 'offline' : r.status === 401 ? 'login' : 'other', String(json?.msg ?? json?.message ?? r.status), r.status)
  }
  private from(j: any): Session {
    return { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + j.expires_in * 1000, user: j.user.id, email: j.user.email }
  }
  /** Sprawdza hasło. Sesję zapisuje dopiero `accept`, gdy wiadomo, że dane na telefonie należą do tego konta. */
  async signIn(email: string, password: string): Promise<Session> {
    try { return this.from(await this.call('/auth/v1/token?grant_type=password', { email, password })) } catch (e) {
      const c = e as CloudError
      if (c.status === 429) throw new CloudError('offline', 'Za dużo prób. Odczekaj minutę i spróbuj ponownie.', 429)
      throw c.kind === 'offline' ? c : new CloudError('other', 'Błędny adres lub hasło.', c.status)
    }
  }
  accept(s: Session) { this.keep(s) }
  async signOut() {
    const s = this.session
    this.keep(null)
    if (s) await this.call('/auth/v1/logout?scope=local', {}, s.access).catch(() => {})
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
  push(docs: { col: Col; base: number; data: Doc }[]): Promise<PushResult[]> { return this.rpc('push', { docs }) }
}

/** Stan osobistego linku: kiedy dany, czy jest zgoda i PIN, czy zablokowany albo wycofany. Czasy w ms. */
export interface AccessState { od: number; zgoda: number | null; pin: boolean; zablokowany: boolean; wycofana: number | null; odebrany: number | null }
