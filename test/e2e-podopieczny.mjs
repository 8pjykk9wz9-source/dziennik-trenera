// Osobisty link podopiecznego w silniku Safari: node test/e2e-podopieczny.mjs <plik z danymi> [folder na zrzuty]
import { execSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
import { cloud, PASS } from './chmura.mjs'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0), PORT = 4297 + SHIFT, URL0 = `http://localhost:${PORT}`
const [src, shots] = process.argv.slice(2), out = mkdtempSync(join(tmpdir(), 'dziennik-www-'))
// bez dawnych odpowiedzi o bólu: inaczej zasada „bolało, więc bez podpowiedzi” wstrzyma wszystkie podpowiedzi progresji
const start = JSON.parse(readFileSync(src, 'utf8')), file = join(out + '-dane.json')
for (const x of start.sessions ?? []) if (x.check) delete x.check.pains
writeFileSync(file, JSON.stringify(start))
const c = await cloud(4298 + SHIFT), mail = 'trener@example.test'
execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { env: { ...process.env, VITE_CLOUD_URL: c.url, VITE_CLOUD_KEY: 'klucz' }, stdio: 'ignore' })
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--outDir', out], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14'], errors = []
const open = async (url) => {
  const ctx = await webkit.launchPersistentContext(mkdtempSync(join(tmpdir(), 'dziennik-')), { ...phone }), page = ctx.pages()[0] ?? await ctx.newPage()
  // Zamiast okna udostępniania: zapamiętaj link.
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', { value: undefined }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.__link = t } } }) })
  page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(8000)
  for (let i = 0; ; i++) try { await page.goto(url); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
  return { ctx, page, btn: (name) => page.getByRole('button', { name, exact: true }), shot: (n) => shots && page.screenshot({ path: join(shots, n + '.png') }) }
}
try {
  const t = await open(URL0 + '/')
  await t.btn('Wczytaj dane z pliku').click(); await t.page.locator('input[type=file]').setInputFiles(file); await t.page.getByText(/Wczytano pozycje/).waitFor(); await t.btn('Zamknij').click()
  // bez logowania nie da się dać dostępu
  await t.page.locator('.row:has(.av)', { hasText: 'Ania' }).click()
  await t.page.getByText('Link do treningów działa po zalogowaniu').waitFor()
  await t.btn('Wróć').click()
  await t.btn('Zaloguj się i włącz kopię w chmurze').click()
  await t.page.getByLabel('E-mail').fill(mail); await t.page.getByLabel('Hasło', { exact: true }).fill(PASS); await t.btn('Zaloguj').click()
  await t.page.getByText('Wszystko zapisane w chmurze').waitFor()
  // dostęp i trening
  await t.page.locator('.row:has(.av)', { hasText: 'Ania' }).click()
  await t.btn('Daj dostęp przez link').click(); await t.page.getByText(/Link działa od/).waitFor()
  await t.btn('Wyślij link').click(); const link = await t.page.evaluate(() => window.__link)
  assert.match(link, new RegExp(`^${URL0}/p/#[\\w-]{30,}$`)); await t.shot('p1-dostep')
  await t.btn('Ułóż trening').click(); await t.page.locator('.sheet .row').first().click()
  if (await t.btn('Rozumiem').count()) await t.btn('Rozumiem').click()
  const exName = (await t.page.locator('.plan .it b').first().textContent()).trim()
  await t.btn('Wyślij podopiecznemu').click(); await t.page.getByText(/Wysłany /).waitFor(); await t.shot('p2-wyslany')
  // nazwa i opis dla podopiecznego
  await t.btn('Wróć').click(); await t.btn('Wróć').click(); await t.btn('Ćwiczenia').click()
  await t.page.getByPlaceholder(/Szukaj/).fill(exName); await t.page.locator('.row', { hasText: exName }).first().click()
  await t.page.getByLabel('Nazwa dla podopiecznego').fill('Ćwiczenie po ludzku'); await t.page.getByLabel('Opis dla podopiecznego').fill('Plecy proste, ruch powoli.')
  // film: zły link daje błąd i zostaje w polu, dobry zapisuje się jako https
  const film = t.page.getByLabel('Film dla podopiecznego'); await film.fill('javascript:alert(1)'); await t.btn('Zapisz').click()
  await t.page.getByText(/Ten link do filmu nie zadziała/).waitFor(); assert.equal(await film.inputValue(), 'javascript:alert(1)'); await t.shot('f1-zly-link')
  await film.fill(' youtu.be/dQw4w9WgXcQ '); assert.equal(await t.page.getByText(/Ten link do filmu nie zadziała/).count(), 0); await t.shot('f2-formularz')
  await t.btn('Zapisz').click(); await t.page.locator('.row small', { hasText: '· film' }).first().waitFor(); await t.shot('f3-lista'); await t.btn('Podopieczni').click(); await t.page.getByText('Wszystko zapisane w chmurze').waitFor()
  // podopieczny
  const p = await open(link)
  // pierwsze otwarcie: zgoda i PIN, zanim cokolwiek zobaczy
  await p.page.getByRole('heading', { name: 'Zanim zaczniesz' }).waitFor()
  assert.ok(!(await p.page.locator('body').textContent()).includes('Do zrobienia'))
  const goBtn = p.page.getByRole('button', { name: 'Zgadzam się i zaczynam' }); assert.ok(await goBtn.isDisabled())
  await p.page.getByLabel('PIN', { exact: true }).fill('2580'); await p.page.getByLabel('Powtórz PIN').fill('2580'); assert.ok(await goBtn.isDisabled())
  await p.page.getByRole('checkbox').check(); await p.shot('p2b-zgoda'); await goBtn.click()
  await p.page.getByText('Cześć, Ania').waitFor(); await p.shot('p3-lista')
  await p.page.locator('.row').first().click(); await p.page.getByText('Ćwiczenie po ludzku').waitFor(); await p.page.getByText('Plecy proste, ruch powoli.').waitFor(); await p.shot('p4-trening')
  const FILM = 'https://youtu.be/dQw4w9WgXcQ', link2 = p.page.getByRole('link', { name: 'Zobacz film' })
  const checkFilm = async () => {
    assert.equal(await link2.count(), 1); assert.equal(await link2.getAttribute('href'), FILM); assert.equal(await link2.getAttribute('target'), '_blank'); assert.equal(await link2.getAttribute('rel'), 'noopener noreferrer')
    assert.ok((await link2.boundingBox()).height >= 44)
  }
  await checkFilm()
  const body = await p.page.locator('body').textContent()
  for (const secret of ['Prawe kolano', '600 111 222', 'ania@example.com', 'Lubi poranne', exName === 'Ćwiczenie po ludzku' ? 'x' : exName]) assert.ok(!body.includes(secret), `podopieczny widzi: ${secret}`)
  // bez internetu: zapisane treningi
  c.state.down = true; await p.page.reload(); await p.page.getByText(/Bez internetu. Pokazuję treningi/).waitFor(); c.state.down = false
  // nowy telefon: PIN
  const n = await open(link); await n.page.getByRole('heading', { name: 'Wpisz PIN' }).waitFor(); await n.shot('p3c-pin')
  await n.page.getByLabel('PIN', { exact: true }).fill('1111'); await n.btn('Otwórz treningi').click(); await n.page.getByText('Zły PIN. Zostało prób: 4.').waitFor()
  await n.page.getByLabel('PIN', { exact: true }).fill('2580'); await n.btn('Otwórz treningi').click(); await n.page.getByText('Cześć, Ania').waitFor(); await n.ctx.close()
  // ikona na ekranie: ten sam adres bez kotwicy też działa (klucz zapamiętany)
  await p.page.goto(URL0 + '/p/'); await p.page.getByText('Cześć, Ania').waitFor()
  await p.page.getByText('Dodaj skrót na ekran telefonu').waitFor(); await p.page.getByText('Do ekranu początkowego').waitFor(); await p.shot('p3b-skrot')
  await p.btn('Rozumiem').click(); await p.page.reload(); await p.page.getByText('Cześć, Ania').waitFor(); assert.equal(await p.page.getByText('Dodaj skrót na ekran telefonu').count(), 0)
  // podopieczny robi trening
  await p.page.locator('.row').first().click(); await p.btn('Zacznij trening').click()
  const saveSet = () => p.page.getByRole('button', { name: /^Zapisz serię \d+ z \d+$/ }).click()
  await p.page.getByRole('button', { name: 'Powtórzenia: więcej' }).click()
  // film otwiera się w nowej karcie, a ustawione powtórzenia zostają
  await checkFilm(); await p.shot('f4-film-w-treningu')
  const reps = () => p.page.getByLabel('Powtórzenia', { exact: true }).textContent(), was = await reps()
  await p.ctx.route('https://youtu.be/**', (r) => r.fulfill({ contentType: 'text/html', body: 'film' }))
  const [tab] = await Promise.all([p.ctx.waitForEvent('page'), link2.click()]); await tab.waitForURL(FILM); await tab.close(); assert.equal(await reps(), was)
  await saveSet(); await p.page.getByText(/^1\. /).waitFor(); await saveSet()
  await p.page.getByText('Zapisane i wysłane trenerowi.').waitFor(); await p.shot('p6-seria')
  c.state.down = true; await saveSet(); await p.page.getByText(/gdy wróci internet/).waitFor()
  await p.page.reload(); await p.page.getByText(/W trakcie · serie: 3/).waitFor(); await p.shot('p7-w-trakcie')
  await p.page.getByText(/W trakcie/).click()
  // superseria: serie rozłożone na ćwiczenia, razem 3; omyłkę usuwa się dwoma stuknięciami
  const chips = p.page.locator('main .chip'); assert.equal(await chips.count(), 3)
  await chips.last().click(); await p.page.getByText('Usunąć? Stuknij').click(); await p.page.waitForTimeout(200); assert.equal(await chips.count(), 2)
  c.state.down = false; await p.page.evaluate(() => dispatchEvent(new Event('online'))); await p.page.getByText('Zapisane i wysłane trenerowi.').waitFor()
  await p.btn('Zakończ trening').click()
  const fin = p.page.getByRole('button', { name: 'Zakończ i wyślij' })
  await p.page.getByRole('heading', { name: 'Prawe kolano' }).waitFor(); await p.btn('Coś było nie tak').click(); assert.ok(await fin.isDisabled())
  await p.page.getByRole('group', { name: 'Prawe kolano: czy bolało' }).getByRole('button', { name: 'Tak' }).click()
  await p.page.getByRole('group', { name: 'Prawe kolano: jak mocno' }).getByRole('button', { name: '4', exact: true }).click()
  await p.page.getByRole('group', { name: 'Prawe kolano: przy którym ćwiczeniu' }).getByRole('button', { name: 'Ćwiczenie po ludzku' }).click()
  await p.page.getByRole('group', { name: 'Prawe kolano: w porównaniu z poprzednim' }).getByRole('button', { name: 'Gorzej' }).click()
  await p.page.getByLabel(/Co się działo/).fill('Bolało lewe kolano'); await p.shot('p8-koniec'); await p.btn('Zakończ i wyślij').click()
  await p.page.getByRole('heading', { name: 'Zrobione' }).waitFor(); await p.page.waitForTimeout(1500); await p.shot('p9-zrobione')
  // trener widzi wyniki w historii
  await t.page.reload(); await t.page.getByText('Wszystko zapisane w chmurze').or(t.page.getByText('Dziennik trenera')).first().waitFor()
  await t.page.getByRole('heading', { name: 'Nowe od podopiecznych' }).waitFor({ timeout: 20000 }); await t.page.getByText(/Coś było nie tak: „Bolało lewe kolano”/).waitFor(); await t.shot('p9b-nowe')
  await t.page.getByText(/Coś było nie tak: „Bolało lewe kolano”/).click()
  await t.page.getByText('Wyniki wpisał podopieczny').waitFor(); await t.page.getByText(new RegExp(`Prawe kolano: ból 4/10, gorzej, przy: ${exName}`)).waitFor(); await t.page.getByText(/Bolało lewe kolano/).waitFor(); await t.shot('p10-trener')
  const clientSets = async () => (await c.docs(mail)).filter((d) => d.col === 'sessions' && d.data.from === 'client').flatMap((d) => d.data.blocks.flatMap((b) => b.items.flatMap((x) => x.sets))).length
  for (let i = 0; i < 40 && await clientSets() < 2; i++) await t.page.waitForTimeout(250)
  assert.equal((await c.docs(mail)).filter((d) => d.col === 'sessions' && d.data.from === 'client').flatMap((d) => d.data.blocks.flatMap((b) => b.items.flatMap((x) => x.sets))).length, 2)
  await t.btn('Wróć').click(); await t.page.getByText(/wpisał podopieczny/).first().waitFor(); assert.equal(await t.page.locator('.new').count(), 0); await t.btn('Wróć').click()
  await t.page.getByRole('heading', { name: 'Podopieczni' }).waitFor(); assert.equal(await t.page.getByRole('heading', { name: 'Nowe od podopiecznych' }).count(), 0)
  // drugi trening na podstawie treningu podopiecznego: podpowiedź progresji
  await t.page.locator('.row:has(.av)', { hasText: 'Ania' }).click()
  await t.btn('Ułóż trening').click(); await t.page.locator('.sheet .row').first().click()
  if (await t.btn('Rozumiem').count()) await t.btn('Rozumiem').click()
  await t.page.getByRole('heading', { name: 'Czas dołożyć' }).waitFor(); await t.shot('p11-progresja')
  // Trap bar: podopieczny zrobił 2 z 3 serii, więc bez podpowiedzi
  assert.equal(await t.page.getByRole('button', { name: /^Podpowiedź: Trap bar deadlift/ }).count(), 0)
  const hints = t.page.getByRole('button', { name: /^Podpowiedź: .*Stuknij, żeby przyjąć$/ }), before = await hints.count()
  const [, hintEx, val] = /^Podpowiedź: (.+), (\d+(?:,\d+)?) /.exec(await hints.first().getAttribute('aria-label'))
  await hints.first().click(); await t.page.waitForTimeout(300); assert.equal(await hints.count(), before - 1)
  await t.page.getByRole('button', { name: `Ciężar: ${hintEx}` }).filter({ hasText: val }).waitFor()
  await t.btn(/^Przyjmij wszystkie/).click(); await t.page.waitForTimeout(300); assert.equal(await t.page.getByRole('button', { name: /^Podpowiedź:/ }).count(), 0); await t.shot('p12-przyjete')
  await t.btn('Cofnij').click(); await t.page.getByRole('button', { name: /^Podpowiedź:/ }).first().waitFor()
  await t.btn('Wyślij podopiecznemu').click(); await t.btn('Wróć').click(); await t.page.waitForTimeout(2500)
  await p.page.reload(); await p.page.getByRole('heading', { name: 'Do zrobienia' }).waitFor(); assert.equal(await p.page.getByText('Nowy trening pojawi się tu').count(), 0)
  await t.page.getByRole('button', { name: /Zmień trening/ }).first().click()
  await t.btn('Cofnij wysłanie').click(); await t.btn('Wróć').click(); await t.page.waitForTimeout(2500)
  await p.page.reload(); await p.page.getByText('Nowy trening pojawi się tu').waitFor()
  await t.page.getByText(/Zgoda na dane o zdrowiu od/).waitFor()
  // podopieczny wycofuje zgodę
  await p.btn('Twoje dane i zgoda').click(); await p.btn('Wycofaj zgodę i wyłącz link').click(); await p.btn(/Na pewno/).click()
  await p.page.getByRole('heading', { name: 'Zgoda wycofana' }).waitFor()
  await t.btn('Wróć').click(); await t.page.locator('.row:has(.av)', { hasText: 'Ania' }).click(); await t.page.getByText(/^Zgoda wycofana/).waitFor(); await t.shot('p13-wycofana'); assert.equal(await t.btn("Wyślij link").count(), 0)
  // odebranie dostępu
  await t.btn('Odbierz dostęp').click(); await t.page.getByRole('button', { name: /Na pewno/ }).click(); await t.btn('Daj dostęp przez link').waitFor()
  await p.page.reload(); await p.page.getByText('Ten link już nie działa').waitFor(); await p.shot('p5-odebrany')
  // trener w trakcie treningu: film w opcjach ćwiczenia
  await t.btn('Ułóż trening').click(); await t.page.locator('.sheet .row').first().click(); await t.btn('Zacznij trening').click()
  await t.page.locator('.it .o, .now .t', { hasText: exName }).first().click(); await t.btn('Opcje ćwiczenia').click()
  assert.equal(await t.page.getByRole('link', { name: 'Film', exact: true }).getAttribute('href'), FILM); await t.page.waitForTimeout(300); await t.shot('f5-trener')
  // zły link
  const q = await open(URL0 + '/p/#zgadywany-klucz-zgadywany-klucz'); await q.page.getByText('Ten link już nie działa').waitFor()
  assert.deepEqual(errors, []); console.log('OK: osobisty link podopiecznego')
  await Promise.all([t.ctx.close(), p.ctx.close(), q.ctx.close()])
} catch (e) { console.error('BŁĄD', e); process.exitCode = 1 } finally { process.kill(-server.pid); setTimeout(() => process.exit(), 3000); await c.close() }
