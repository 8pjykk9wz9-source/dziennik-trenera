// Zmiana hasła w silniku Safari: node test/e2e-haslo.mjs <plik-startowy.json> [folder na zrzuty]
import { execSync, spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
import { cloud, PASS } from './chmura.mjs'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0), PORT = 4497 + SHIFT, NEW = 'zielony rower 58'
const [file, shots] = process.argv.slice(2), out = mkdtempSync(join(tmpdir(), 'dziennik-www-'))
const c = await cloud(4498 + SHIFT), mail = 'trener@example.test'
execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { env: { ...process.env, VITE_CLOUD_URL: c.url, VITE_CLOUD_KEY: 'klucz' }, stdio: 'ignore' })
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--outDir', out], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14'], errors = [], logs = []
const open = async (opts = {}) => {
  const ctx = await webkit.launchPersistentContext(mkdtempSync(join(tmpdir(), 'dziennik-')), { ...phone, ...opts }), page = ctx.pages()[0] ?? await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => logs.push(m.text())); page.setDefaultTimeout(8000)
  for (let i = 0; ; i++) try { await page.goto(`http://localhost:${PORT}/`); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
  return { ctx, page, btn: (name) => page.getByRole('button', { name, exact: true }), shot: (n) => shots && page.screenshot({ path: join(shots, n + '.png') }) }
}
const login = async (p, pass) => { await p.page.getByLabel('E-mail').fill(mail); await p.page.getByLabel('Hasło', { exact: true }).fill(pass); await p.btn('Zaloguj').click() }
const sheet = async (p) => { await p.btn('Dane i konto').first().click(); await p.btn('Zmień hasło').click(); await p.page.getByRole('dialog', { name: 'Zmień hasło' }).waitFor() }
const fields = (p) => [/^Obecne hasło/, /^Nowe hasło/, /^Powtórz nowe hasło/].map((x) => p.page.getByLabel(x))
const change = async (p, ...v) => { const f = fields(p); for (let i = 0; i < 3; i++) await f[i].fill(v[i]); await p.btn('Zmień hasło').click() }
const says = (p, t) => p.page.getByRole('alert').filter({ hasText: t }).waitFor()
const local = (p) => p.page.locator('.row:has(.av)').count()
try {
  const a = await open()
  await a.btn('Wczytaj dane z pliku').click(); await a.page.locator('input[type=file]').setInputFiles(file); await a.page.getByText(/Wczytano pozycje/).waitFor()
  assert.equal(await a.btn('Zmień hasło').count(), 0) // bez logowania nie ma czego zmieniać
  await a.btn('Zamknij').click(); await a.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(a, PASS); await a.page.getByText('Wszystko zapisane w chmurze').waitFor()
  const b = await open({ colorScheme: 'dark' }); await b.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(b, PASS); await b.page.getByText('Wszystko zapisane w chmurze').waitFor()
  const people = await local(b); assert.ok(people > 0)

  await a.btn('Dane i konto').click(); await a.shot('h1-konto'); await a.btn('Zmień hasło').click(); await a.shot('h2-pusty')
  const f = fields(a), attr = (i, n) => f[i].getAttribute(n)
  assert.deepEqual([await attr(0, 'autocomplete'), await attr(1, 'autocomplete'), await attr(2, 'autocomplete')], ['current-password', 'new-password', 'new-password'])
  assert.equal(await a.page.locator('input[autocomplete=username]').inputValue(), mail)
  // pomyłki wykrywane bez pytania serwera
  const calls = c.state.calls.filter((x) => x.startsWith('/auth')).length
  await change(a, PASS, 'krotkie', 'krotkie'); await says(a, 'co najmniej 10 znaków')
  await change(a, PASS, '1234567890', '1234567890'); await says(a, 'prosty ciąg'); await a.shot('h3-slabe')
  await change(a, PASS, 'trener1234', 'trener1234'); await says(a, 'adresem e-mail')
  await change(a, PASS, PASS, PASS); await says(a, 'inne niż obecne')
  await change(a, PASS, NEW, NEW + 'x'); await says(a, 'nie są takie same'); await a.shot('h4-rozne')
  assert.equal(c.state.calls.filter((x) => x.startsWith('/auth')).length, calls)
  // pokazywanie haseł
  await a.btn('Pokaż hasła').click(); assert.equal(await attr(1, 'type'), 'text'); await a.shot('h5-pokaz')
  await change(a, 'nie to haslo', NEW, NEW); await says(a, 'Obecne hasło jest nieprawidłowe.'); assert.equal(await attr(1, 'type'), 'password')
  assert.equal(await f[0].evaluate((x) => x === document.activeElement), true); await a.shot('h6-zle-obecne')
  // bez internetu: nic się nie zmieniło, a pola zostają
  c.state.down = true; await a.btn('Zmień hasło').click(); await f[0].fill(PASS); await a.btn('Zmień hasło').click(); await says(a, /Brak połączenia z chmurą. Hasło się nie zmieniło/); await a.shot('h7-offline'); c.state.down = false
  // zamknięcie czyści pola
  await a.btn('Zamknij').click(); await sheet(a); assert.deepEqual(await Promise.all(fields(a).map((x) => x.inputValue())), ['', '', ''])
  // zginęła odpowiedź: hasło się zmieniło, telefon tego nie wie i mówi o tym wprost
  c.state.traps = [['/auth/v1/user', 'lose']]; await change(a, PASS, 'tymczasowe haslo', 'tymczasowe haslo'); await says(a, /nie wiadomo, czy hasło się zmieniło/); await a.shot('h8-nie-wiadomo')
  assert.deepEqual(await Promise.all(fields(a).map((x) => x.inputValue())), ['', '', '']); assert.equal(c.passwords[mail], 'tymczasowe haslo')
  // udana zmiana
  await change(a, 'tymczasowe haslo', NEW, NEW); await a.page.getByRole('dialog', { name: 'Hasło zmienione' }).waitFor(); await a.shot('h9-zmienione')
  assert.equal(await a.page.locator('input[type=password]').count(), 0); await a.btn('Gotowe').click(); assert.equal(c.passwords[mail], NEW)
  // ten telefon dalej działa także po wygaśnięciu klucza, drugi musi się zalogować i ma swoje dane
  c.expire(); await a.page.reload(); await a.page.getByText('Wszystko zapisane w chmurze').waitFor()
  await b.page.reload(); await b.btn('Zaloguj się ponownie').first().waitFor(); assert.equal(await local(b), people); await b.shot('h10-drugi')
  await b.btn('Zaloguj się ponownie').first().click(); await login(b, PASS); await b.page.getByText('Błędny adres lub hasło.').waitFor()
  await login(b, NEW); await b.page.getByText('Wszystko zapisane w chmurze').waitFor(); assert.equal(await local(b), people)
  // nieudane wylogowanie innych: hasło zmienione, a komunikat uczciwy
  await sheet(b); c.state.traps = [['scope=others', 'cut']]; await change(b, NEW, NEW + '!', NEW + '!'); await b.page.getByText(/Nie udało się potwierdzić wylogowania/).waitFor(); await b.shot('h11-inne-nieznane'); assert.equal(c.passwords[mail], NEW + '!')
  // niski ekran, jak przy otwartej klawiaturze
  await a.ctx.close()
  const w = await open({ viewport: { width: 390, height: 420 } }); await w.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(w, NEW + '!'); await w.page.getByText('Wszystko zapisane w chmurze').waitFor(); await sheet(w)
  await change(w, NEW + '!', NEW, 'inne'); await says(w, 'nie są takie same')
  assert.ok(await w.page.evaluate(() => { const r = document.querySelector('.err').getBoundingClientRect(), d = document.activeElement.getBoundingClientRect(); return r.bottom <= innerHeight && d.top >= 0 && d.bottom <= innerHeight })); await w.shot('h12-niski')
  assert.equal(await w.page.evaluate(() => [...document.querySelectorAll('.sheet,.bd')].some((m) => m.scrollWidth > m.clientWidth)), false)
  await w.ctx.close(); await b.ctx.close()
  const k = await open({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false }); await k.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(k, NEW + '!'); await k.page.getByText('Wszystko zapisane w chmurze').waitFor(); await sheet(k)
  await change(k, NEW + '!', NEW, 'inne'); await says(k, 'nie są takie same'); await k.shot('h13-komputer'); await k.ctx.close()
  assert.deepEqual(errors, []); assert.ok(!logs.some((x) => [PASS, NEW, 'tymczasowe haslo'].some((p) => x.includes(p)))); console.log('OK: zmiana hasła')
} finally { try { process.kill(-server.pid) } catch { console.error('serwer testowy zniknął wcześniej') }; await c.close() }
