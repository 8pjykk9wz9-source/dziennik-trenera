// Zastępca Supabase do testów: prawdziwy Postgres (PGlite) z naszą migracją, a logowanie udawane. Działa tylko na tym komputerze.
import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

export const PASS = 'haslo-testowe'
export async function cloud(port = 0, emails = ['trener@example.test', 'inny@example.test']) {
  const db = await PGlite.create()
  await db.exec(`create role anon; create role authenticated; create schema auth; grant usage on schema auth, public to anon, authenticated;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;`)
  const dir = new URL('../supabase/migrations/', import.meta.url)
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'))
  const users = Object.fromEntries(emails.map((e) => [e, randomUUID()]))
  for (const [e, id] of Object.entries(users)) await db.query('insert into auth.users values ($1, $2)', [id, e])
  const access = new Map(), refresh = new Map(), alive = new Set(), passwords = {}
  // traps: jednorazowe awarie [fragment adresu, 'cut' (nie dotarło) | 'lose' (zginęła odpowiedź) | [kod, treść]]
  const state = { down: false, loseReply: 0, calls: [], traps: [], needCurrent: false }
  const as = (sub, f) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.sub', $1, true)`, [sub ?? '']); await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}`)
    return f(tx)
  })
  const passOf = (email) => passwords[email] ?? PASS
  const login = (email, sid = randomUUID()) => {
    const a = randomUUID(), r = randomUUID(); alive.add(sid); access.set(a, { sub: users[email], email, sid }); refresh.set(r, { email, sid })
    return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: users[email], email } }
  }
  const end = (which) => { for (const [r, x] of refresh) if (which(x)) { refresh.delete(r); alive.delete(x.sid) } }
  const handle = async (path, body, auth, method) => {
    if (path.endsWith('grant_type=password')) return users[body.email] && body.password === passOf(body.email) ? [200, login(body.email)] : [400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }]
    if (path.startsWith('/auth/v1/token')) { const e = refresh.get(body.refresh_token); refresh.delete(body.refresh_token); return e ? [200, login(e.email, e.sid)] : [400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }] }
    // Jak Supabase: zakończona sesja nie odświeży się, ale wydany klucz dostępu działa w bazie aż do wygaśnięcia.
    if (path.startsWith('/auth/v1/logout') || path === '/auth/v1/user') {
      const me = access.get(auth), no = (code, error_code, msg) => [code, { code, error_code, msg }]
      if (!me) return no(403, 'bad_jwt', 'invalid JWT')
      if (!alive.has(me.sid)) return no(403, 'session_not_found', 'Session from session_id claim in JWT does not exist')
      if (path.startsWith('/auth/v1/logout')) {
        const scope = new URL(path, 'http://x').searchParams.get('scope') ?? 'global'
        end((x) => x.email === me.email && (scope === 'global' || (scope === 'others') !== (x.sid === me.sid)))
        return [204, null]
      }
      if (method !== 'PUT') return no(405, 'validation_failed', 'Method not allowed')
      if ([...body.password].length < 10) return [422, { ...no(422, 'weak_password', 'Password should be at least 10 characters.')[1], weak_password: { reasons: ['length'] } }]
      if (state.needCurrent && !body.current_password) return no(400, 'current_password_required', 'Current password required')
      if (state.needCurrent && body.current_password !== passOf(me.email)) return no(400, 'current_password_invalid', 'Current password invalid')
      if (body.password === passOf(me.email)) return no(422, 'same_password', 'New password should be different from the old password.')
      passwords[me.email] = body.password; end((x) => x.email === me.email && x.sid !== me.sid)
      return [200, { id: me.sub, email: me.email }]
    }
    const sub = auth ? access.get(auth)?.sub : null
    if (auth && !sub) return [401, { message: 'JWT expired' }]
    const fn = path.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1]
    if (!fn) return [404, { message: 'nie ma' }]
    const keys = Object.keys(body), vals = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]))
    // Jak PostgREST: kod błędu z bazy, odmowa dostępu to 401 tylko bez logowania.
    try { return [200, (await as(sub, (tx) => tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, vals))).rows[0].r] }
    catch (e) { return [e.code === '42501' ? (sub ? 403 : 401) : /^28/.test(e.code) ? 403 : e.code === 'P0002' || e.code === '42883' ? 404 : 400, { message: e.message, code: e.code }] }
  }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE', 'access-control-allow-headers': '*, authorization, apikey, content-type' }
  const server = createServer(async (req, res) => {
    if (state.down) return req.socket.destroy()
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
    let text = ''; for await (const c of req) text += c
    state.calls.push(req.url)
    const at = state.traps.findIndex(([p]) => req.url.includes(p)), how = at < 0 ? null : state.traps.splice(at, 1)[0][1]
    if (how === 'cut') return req.socket.destroy()
    const [code, json] = Array.isArray(how) ? how : await handle(req.url, JSON.parse(text), req.headers.authorization?.slice(7), req.method)
    if (how === 'lose') return req.socket.destroy()
    if (state.loseReply && req.url.endsWith('/push')) { state.loseReply--; return req.socket.destroy() }
    res.writeHead(code, { ...cors, 'content-type': 'application/json' }).end(json === null ? undefined : JSON.stringify(json))
  })
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok))
  return {
    url: `http://127.0.0.1:${server.address().port}`, db, as, users, state, passwords, sessions: (email) => new Set([...refresh.values()].filter((x) => x.email === email).map((x) => x.sid)).size, expire: () => access.clear(), revoke: () => { access.clear(); refresh.clear(); alive.clear() },
    docs: async (email) => (await db.query('select col, data from public.docs where user_id = $1', [users[email]])).rows,
    close: async () => { server.closeAllConnections(); server.close(); await db.close() },
  }
}
