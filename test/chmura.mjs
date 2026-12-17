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
  const access = new Map(), refresh = new Map(), state = { down: false, loseReply: 0, calls: [] }
  const as = (sub, f) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.sub', $1, true)`, [sub ?? '']); await tx.exec(`set local role ${sub ? 'authenticated' : 'anon'}`)
    return f(tx)
  })
  const login = (email) => {
    const a = randomUUID(), r = randomUUID(); access.set(a, users[email]); refresh.set(r, email)
    return { access_token: a, refresh_token: r, expires_in: 3600, user: { id: users[email], email } }
  }
  const handle = async (path, body, auth) => {
    if (path.endsWith('grant_type=password')) return body.password === PASS && users[body.email] ? [200, login(body.email)] : [400, { msg: 'Invalid login credentials' }]
    if (path.startsWith('/auth/v1/token')) { const e = refresh.get(body.refresh_token); refresh.delete(body.refresh_token); return e ? [200, login(e)] : [400, { msg: 'Invalid Refresh Token' }] }
    if (path.startsWith('/auth/v1/logout')) { access.delete(auth); return [204, null] }
    const sub = auth ? access.get(auth) : null
    if (auth && !sub) return [401, { message: 'JWT expired' }]
    const fn = path.match(/^\/rest\/v1\/rpc\/(\w+)$/)?.[1]
    if (!fn) return [404, { message: 'nie ma' }]
    const keys = Object.keys(body), vals = keys.map((k) => (body[k] !== null && typeof body[k] === 'object' ? JSON.stringify(body[k]) : body[k]))
    // Jak PostgREST: kod błędu z bazy, odmowa dostępu to 401 tylko bez logowania.
    try { return [200, (await as(sub, (tx) => tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, vals))).rows[0].r] }
    catch (e) { return [e.code === '42501' ? (sub ? 403 : 401) : /^28/.test(e.code) ? 403 : e.code === 'P0002' || e.code === '42883' ? 404 : 400, { message: e.message, code: e.code }] }
  }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type' }
  const server = createServer(async (req, res) => {
    if (state.down) return req.socket.destroy()
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
    let text = ''; for await (const c of req) text += c
    state.calls.push(req.url)
    const [code, json] = await handle(req.url, JSON.parse(text), req.headers.authorization?.slice(7))
    if (state.loseReply && req.url.endsWith('/push')) { state.loseReply--; return req.socket.destroy() }
    res.writeHead(code, { ...cors, 'content-type': 'application/json' }).end(json === null ? undefined : JSON.stringify(json))
  })
  await new Promise((ok) => server.listen(port, '127.0.0.1', ok))
  return {
    url: `http://127.0.0.1:${server.address().port}`, db, as, users, state, expire: () => access.clear(), revoke: () => { access.clear(); refresh.clear() },
    docs: async (email) => (await db.query('select col, data from public.docs where user_id = $1', [users[email]])).rows,
    close: async () => { server.closeAllConnections(); server.close(); await db.close() },
  }
}
