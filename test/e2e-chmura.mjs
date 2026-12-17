// Logowanie i kopia w chmurze w silniku Safari: node test/e2e-chmura.mjs <plik-startowy.json> [folder na zrzuty]
import { execSync, spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
import { cloud, PASS } from './chmura.mjs'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0) // pozwala puścić testy w kilku kopiach naraz
const [file, shots] = process.argv.slice(2), out = mkdtempSync(join(tmpdir(), 'dziennik-www-'))
const c = await cloud(4198 + SHIFT), mail = 'trener@example.test'
execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { env: { ...process.env, VITE_CLOUD_URL: c.url, VITE_CLOUD_KEY: 'klucz' }, stdio: 'ignore' })
const server = spawn('npx', ['vite', 'preview', '--port', String(4197 + SHIFT), '--strictPort', '--outDir', out], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14'], errors = []
const open = async (dir, scheme = 'light') => {
  const ctx = await webkit.launchPersistentContext(dir, { ...phone, colorScheme: scheme }), page = ctx.pages()[0] ?? await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(8000)
  for (let i = 0; ; i++) try { await page.goto(`http://localhost:${4197 + SHIFT}/`); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
  return { ctx, page, btn: (name) => page.getByRole('button', { name, exact: true }), shot: (n) => shots && page.screenshot({ path: join(shots, n + '.png') }) }
}
const newDir = () => mkdtempSync(join(tmpdir(), 'dziennik-')), sets = async () => (await c.docs(mail)).filter((d) => d.col === 'sessions').flatMap((d) => d.data.blocks.flatMap((b) => b.items.flatMap((t) => t.sets))).length
try {
  const dir = newDir(); let a = await open(dir)
  await a.btn('Wczytaj dane z pliku').click(); await a.page.locator('input[type=file]').setInputFiles(file); await a.page.getByText(/Wczytano pozycje/).waitFor(); await a.btn('Zamknij').click()
  await a.page.getByText('Dane są tylko na tym telefonie').waitFor(); await a.shot('c1-przed')
  // złe hasło, brak internetu, poprawne hasło
  const login = async (p, mail, pass) => { await p.page.getByLabel('E-mail').fill(mail); await p.page.getByLabel('Hasło', { exact: true }).fill(pass); await p.btn('Zaloguj').click() }
  await a.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(a, mail, 'zle'); await a.page.getByText('Błędny adres lub hasło.').waitFor(); await a.shot('c2-haslo')
  c.state.down = true; await login(a, mail, PASS); await a.page.getByText('Brak połączenia z internetem.').waitFor(); c.state.down = false
  await login(a, ' Trener@example.test ', PASS)
  await a.page.getByText('Wszystko zapisane w chmurze').waitFor(); assert.equal((await c.docs(mail)).length, 126); await a.shot('c3-chmura')
  // trening bez internetu, zamknięcie aplikacji, powrót internetu
  c.state.down = true
  await a.page.locator('.row:has(.av)').first().click(); await a.page.getByRole('button', { name: /#35.*Start/ }).click()
  for (let i = 0; i < 3; i++) { await a.page.waitForTimeout(550); await a.page.getByRole('button', { name: /^Zapisz serię \d/ }).click() }
  await a.page.waitForTimeout(1800); await a.btn('Wróć').click(); await a.page.getByText(/Bez internetu · 1 zmiana czeka na wysłanie/).waitFor(); await a.shot('c4-bez-internetu')
  await a.btn('Dane i konto').click(); await a.btn('Wyloguj').click(); await a.page.getByText(/Nie wylogowuję/).waitFor(); await a.shot('c5-nie-wylogowuje')
  await a.ctx.close(); assert.equal(await sets(), 0); c.state.down = false
  a = await open(dir); await a.btn('Wróć').or(a.btn('Dane i konto')).first().waitFor(); await a.page.waitForTimeout(1500); assert.equal(await sets(), 3)
  // drugie urządzenie widzi trwający trening i dopisuje serię
  const b = await open(newDir(), 'dark'); await b.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(b, mail, PASS)
  await b.page.getByText('Trwa teraz').waitFor(); await b.shot('c6-drugie'); await b.page.locator('.row.big').click(); await b.page.getByRole('button', { name: /^Zapisz serię \d/ }).click()
  await b.page.waitForTimeout(2500); assert.equal(await sets(), 4)
  // wylogowanie czyści telefon, a dane zostają w chmurze
  await b.btn('Wróć').click(); await b.btn('Dane i konto').click(); await b.btn('Wyloguj').click(); await b.page.getByRole('button', { name: /Na pewno/ }).click()
  await b.page.getByText('Nie ma jeszcze podopiecznych').waitFor(); await b.shot('c7-wylogowany'); await b.page.reload(); await b.page.getByText('Nie ma jeszcze podopiecznych').waitFor(); assert.equal(await sets(), 4)
  assert.equal(await b.page.evaluate(() => [...document.querySelectorAll('main')].some((m) => m.scrollWidth > m.clientWidth)), false)
  // w chmurze są jeszcze wspólne plany sprzed 0.9: po zalogowaniu wracają do właściciela, niczego nie kasując
  const plans = async () => (await c.docs(mail)).filter((d) => d.col === 'plans').map((d) => [d.data.clientId ?? null, !!d.data.deleted, d.data.blocks.length])
  const was = await plans(); await c.db.query("update docs set data = data - 'clientId' where col = 'plans'"); assert.deepEqual((await plans()).map((x) => x[0]), [null, null])
  const d = await open(newDir()); await d.btn('Zaloguj się i włącz kopię w chmurze').click(); await login(d, mail, PASS); await d.page.waitForTimeout(4000)
  assert.deepEqual((await plans()).sort(), was.sort()); assert.ok(was.every((x) => x[0] && !x[1])); await d.ctx.close()
  assert.deepEqual(errors, []); await a.ctx.close(); await b.ctx.close(); console.log('OK: logowanie i chmura')
} finally { try { process.kill(-server.pid) } catch { console.error("serwer testowy zniknął wcześniej") }; await c.close() }
