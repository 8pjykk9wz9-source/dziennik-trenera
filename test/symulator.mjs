// Testowa chmura + aplikacja na localhost dla symulatora iPhone'a. Trener (Playwright) przygotowuje link i wysłany trening.
import { execSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { webkit } from 'playwright'
const repo = process.argv[2], dir = process.argv[3], file = process.argv[4]
process.chdir(repo)
import { cloud, PASS } from './chmura.mjs'
const c = await cloud(4398), out = mkdtempSync(join(tmpdir(), 'sim-www-'))
execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { env: { ...process.env, VITE_CLOUD_URL: c.url, VITE_CLOUD_KEY: 'klucz' }, stdio: 'ignore' })
spawn('npx', ['vite', 'preview', '--port', '4397', '--strictPort', '--host', '127.0.0.1', '--outDir', out], { stdio: 'ignore', detached: false })
const ctx = await webkit.launchPersistentContext(mkdtempSync(join(tmpdir(), 'sim-t-')), { viewport: { width: 430, height: 900 } }), page = ctx.pages()[0] ?? await ctx.newPage()
await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__link = t } } }) })
page.setDefaultTimeout(15000)
process.on('uncaughtException', async (e) => { console.log('BŁĄD', e.message); await page.screenshot({ path: join(dir, 'blad.png') }).catch(() => {}); process.exit(1) })
const btn = (name) => page.getByRole('button', { name, exact: true })
for (let i = 0; ; i++) try { await page.goto('http://localhost:4397/'); break } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 300)) }
await btn('Wczytaj dane z pliku').click(); await page.locator('input[type=file]').setInputFiles(file); await page.getByText(/Wczytano pozycje/).waitFor(); await btn('Zamknij').click()
await btn('Zaloguj się i włącz kopię w chmurze').click()
await page.getByLabel('E-mail').fill('trener@example.test'); await page.getByLabel('Hasło', { exact: true }).fill(PASS); await btn('Zaloguj').click()
await page.getByText('Wszystko zapisane w chmurze').waitFor()
await page.locator('.row:has(.av)', { hasText: 'Ania' }).click()
await btn('Daj dostęp przez link').click(); await page.getByText(/Link działa od/).waitFor()
await btn('Wyślij link').click(); const link = await page.evaluate(() => window.__link)
await btn('Ułóż trening').click(); await page.locator('.sheet .row').first().click()
if (await btn('Rozumiem').count()) await btn('Rozumiem').click()
await btn('Wyślij podopiecznemu').click(); await page.getByText(/Wysłany /).waitFor(); await btn('Wróć').click(); await page.waitForTimeout(3000)
writeFileSync(join(dir, 'link.txt'), link)
console.log('GOTOWE', link)
// Na sygnał: trener sprawdza, co przyszło od podopiecznego.
for (;;) {
  await new Promise((r) => setTimeout(r, 1000))
  if (!existsSync(join(dir, 'sprawdz'))) continue
  rmSync(join(dir, 'sprawdz'))
  try {
    await page.goto('http://localhost:4397/'); await page.waitForTimeout(4000)
    await page.screenshot({ path: join(dir, 't1-glowny.png') })
    await page.locator('.row:has(.av)', { hasText: 'Ania' }).first().click(); await page.waitForTimeout(1500)
    await page.screenshot({ path: join(dir, 't2-ania.png'), fullPage: true })
    const row = page.getByText(/wpisał podopieczny/).first()
    if (await row.count()) { await row.click(); await page.waitForTimeout(800); await page.screenshot({ path: join(dir, 't3-trening.png'), fullPage: true }) }
    writeFileSync(join(dir, 'wynik.txt'), await page.locator('body').innerText())
  } catch (e) { writeFileSync(join(dir, 'wynik.txt'), 'BŁĄD ' + e) }
}
