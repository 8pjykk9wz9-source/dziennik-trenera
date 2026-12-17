// Kontuzje i pytania po treningu: node test/e2e-kontuzje.mjs <plik-startowy.json> [folder na zrzuty]
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0), [file, shots] = process.argv.slice(2), URL_ = `http://localhost:${4195 + SHIFT}/`
const server = spawn('npx', ['vite', 'preview', '--port', String(4195 + SHIFT), '--strictPort'], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
try {
  const b = await webkit.launch(), errors = []
  for (const colorScheme of ['light', 'dark']) {
    const page = await b.newPage({ ...phone, colorScheme }), btn = (name) => page.getByRole('button', { name, exact: true }), ask = (n) => page.getByRole('group', { name: `Kontuzja: ${n}` })
    page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(6000)
    const shot = (n) => shots && page.screenshot({ path: join(shots, `kon-${colorScheme}-${n}.png`) })
    for (let i = 0; ; i++) try { await page.goto(URL_); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
    await btn('Wczytaj dane z pliku').click(); await page.locator('input[type=file]').setInputFiles(file); await page.getByText(/Wczytano pozycje/).waitFor(); await btn('Zamknij').click()
    const train = async () => { await page.goto(`${URL_}#/podopieczny/kl-michal`); await btn('Pusty trening').click(); await btn('+ Ćwiczenie').click(); await page.locator('.sheet .list .row').first().click(); await btn('Dodaj wybrane: 1').click(); await page.waitForTimeout(600); await page.getByRole('button', { name: /^Zapisz serię 1/ }).click(); await page.waitForTimeout(600); await btn('Zakończ').click(); await page.getByText('Czy wszystko OK?').waitFor() }
    // bez kontuzji: samo „czy wszystko OK”, z którego można zgłosić kontuzję
    await train(); assert.equal(await page.locator('.ask').count(), 1); await btn('Nie').click(); await page.getByLabel('Co było nie tak').fill('Lewe kolano'); await btn('Zapisz to jako kontuzję').click()
    await ask('Lewe kolano').waitFor(); await page.waitForTimeout(500); assert.equal(await ask('Lewe kolano').locator('[aria-pressed=true]').count(), 0); await ask('Lewe kolano').getByRole('button', { name: 'Tak' }).click(); await page.waitForTimeout(500); await ask('Lewe kolano').getByRole('button', { name: '4', exact: true }).click(); await ask('Lewe kolano').getByRole('button', { name: 'Gorzej' }).click()
    await ask('Lewe kolano').getByRole('combobox').selectOption({ index: 1 }); await shot('1-ankieta'); await btn('Zakończ i zapisz').click()
    await page.getByText(/Lewe kolano: ból 4\/10, gorzej, przy:/).waitFor(); await shot('2-historia')
    // aktywna kontuzja: pytanie wraca po każdym treningu, a pominięcie to „brak odpowiedzi”
    await train(); await ask('Lewe kolano').getByText(/Ostatnio ból 4\/10/).waitFor(); await shot('3-druga'); await btn('Zakończ i zapisz').click(); await page.getByText('Lewe kolano: brak odpowiedzi').waitFor()
    await btn('Zmień odpowiedzi po treningu').click(); await ask('Lewe kolano').getByRole('button', { name: 'Nie', exact: true }).click(); await btn('Gotowe').click(); await page.getByText('Lewe kolano: bez bólu').waitFor(); await page.reload(); await page.getByText('Lewe kolano: bez bólu').waitFor()
    // profil: historia odpowiedzi, opis i status
    await page.goto(`${URL_}#/podopieczny/kl-michal`); await page.locator('.row', { hasText: 'Lewe kolano' }).filter({ hasText: 'Aktywna' }).click(); await page.getByText(/ból 4\/10, gorzej/).waitFor(); await page.getByLabel('Opis').fill('Kolano lewe'); await shot('4-kontuzja')
    await btn('Zakończona').click(); await btn('Gotowe').click(); await page.locator('.row', { hasText: 'Kolano lewe' }).filter({ hasText: 'Zakończona' }).waitFor(); await shot('5-profil')
    await train(); assert.equal(await page.locator('.ask').count(), 1); await btn('Tak').click(); await btn('Zakończ i zapisz').click(); await page.getByText('Wszystko OK').waitFor()
    // kilka kontuzji: podwójne stuknięcie nie trafia w inną, kolejność stoi, omyłkę można odznaczyć
    await page.goto(`${URL_}#/podopieczny/kl-michal`); for (const n of ['Bark', 'Łokieć', 'Nadgarstek']) { await btn('Dodaj kontuzję').click(); await page.getByLabel('Co się dzieje').fill(n); await page.locator('.sheet').getByRole('button', { name: 'Dodaj kontuzję' }).click(); await page.waitForTimeout(20) }
    await train(); const order = () => page.locator('.ask[role=group] > b').allInnerTexts(), was = await order(), low = ask(was[2]), pressed = () => page.locator('.ask [aria-pressed=true]').count(); assert.equal(was.length, 3)
    for (const name of ['Nie', 'Tak']) {
      const b = low.getByRole('button', { name, exact: true }); await b.scrollIntoViewIfNeeded(); const box = await b.boundingBox(), x = box.x + 20, y = box.y + 20
      await page.mouse.click(x, y); await page.mouse.click(x, y); assert.deepEqual(await order(), was); assert.equal(await pressed(), 1); assert.equal(await b.getAttribute('aria-pressed'), 'true'); await page.waitForTimeout(500)
    }
    await low.getByRole('button', { name: 'Tak', exact: true }).click(); assert.equal(await pressed(), 0); await page.waitForTimeout(500); await btn('Zakończ i zapisz').click(); await page.getByText('Bark: brak odpowiedzi').waitFor()
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('main')].some((m) => m.scrollWidth > m.clientWidth)), false); await page.close()
  }
  assert.deepEqual(errors, []); await b.close(); console.log('OK: kontuzje i pytania po treningu')
} finally { try { process.kill(-server.pid) } catch { console.error("serwer testowy zniknął wcześniej") } }
