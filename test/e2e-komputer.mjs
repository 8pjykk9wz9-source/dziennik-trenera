// Widok trenera na komputerze, na zmyślonych osobach: node test/e2e-komputer.mjs <plik-startowy.json> [folder na zrzuty]
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { webkit } from 'playwright'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0) // pozwala puścić testy w kilku kopiach naraz
const [file, shots] = process.argv.slice(2), DAY = 86400000, now = Date.now()
const data = JSON.parse(readFileSync(file)), ex = Object.fromEntries(data.exercises.map((e) => [e.id, e])), plans = data.plans
data.clients = ['Ada', 'Bartek', 'Celina', 'Darek', 'Ela', 'Filip'].map((name, i) => ({ id: `k${i}`, updatedAt: 1, name, hue: (18 + i * 67) % 360, note: '' }))
data.sessions = [[12, 1], [9, 0], [6, -1], [4, 1], [1, 0]].flatMap(([n, dir], c) => Array.from({ length: n }, (_, k) => {
  const p = plans[k % 2], at = now - (n - k) * 5 * DAY - (c === 3 ? 30 : c) * DAY
  return { id: `s${c}-${k}`, updatedAt: 1, clientId: `k${c}`, planId: p.id, name: p.name, title: p.title, startedAt: at, endedAt: at + 3600000, cur: null, rest: null, watch: null,
    blocks: p.blocks.map((b, i) => ({ ...b, items: b.items.map((t, j) => { const e = ex[t.exId], step = (i + j) % 3 ? dir * Math.floor(k / 2) : 0
      return { ...t, id: `t${c}-${k}-${i}-${j}`, ex: e, sets: [0, 1].map((q) => ({ id: `x${c}-${k}-${i}-${j}-${q}`, at, by: 'trener', amount: t.amount?.min ?? 8, ...(t.secs && { secs: t.secs }), weight: e.weight === 'none' ? null : Math.max(0, (t.load?.min ?? 20) + step * e.step) })) } }) })) }
}))
const demo = join(mkdtempSync(join(tmpdir(), 'dziennik-')), 'demo.json'); writeFileSync(demo, JSON.stringify(data))
const server = spawn('npx', ['vite', 'preview', '--port', String(4196 + SHIFT), '--strictPort'], { stdio: 'ignore', detached: true })
try {
  const b = await webkit.launch(), errors = []
  for (const scheme of ['light', 'dark']) {
    const page = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: scheme }), btn = (name) => page.getByRole('button', { name, exact: true })
    page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(6000)
    const shot = (n) => shots && page.screenshot({ path: join(shots, `k-${scheme}-${n}.png`) })
    for (let i = 0; ; i++) try { await page.goto(`http://localhost:${4196 + SHIFT}/`); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
    await btn('Wczytaj dane z pliku').click(); await page.locator('input[type=file]').setInputFiles(demo); await page.getByText(/Wczytano pozycje/).waitFor(); await btn('Zamknij').click()
    const row = (n) => page.locator('tbody tr', { hasText: n }).first().innerText()
    assert.equal(await page.locator('tbody tr').count(), 6); assert.match(await row('Ada'), /12/); assert.match(await row('Ela'), /Za mało danych/); assert.match(await row('Filip'), /Jeszcze bez treningu/); await shot('1-lista')
    await btn('30 dni').click(); assert.match(await row('Ada'), /^A\s*Ada\s+[567]\s+łącznie 12/); await btn('90 dni').click()
    await page.getByRole('button', { name: /^Bez progresu/ }).click(); assert.match(await page.locator('tbody tr').first().innerText(), /Bartek|Celina/)
    await btn('Ada').or(page.getByRole('button', { name: /Ada$/ })).first().click(); await page.getByText('Progres na ćwiczeniach').waitFor(); await shot('2-osoba')
    await page.getByRole('button', { name: /^↑ Progres \d/ }).click(); const bench = page.locator('tbody tr'); assert.equal(await page.locator('tbody .tr:not(.up)').count(), 0)
    await bench.first().click(); await page.locator('.sheet').waitFor(); await shot('3-wyniki'); assert.ok((await page.locator('main .chip').last().boundingBox()).height < 50, 'filtry są rozciągnięte'); await page.locator('.sheet .row').first().click(); await page.getByText('Kopiuj jako tekst').waitFor(); await shot('4-trening')
    await page.goBack(); await page.getByText('Progres na ćwiczeniach').waitFor(); await page.goBack(); await page.locator('tbody tr', { hasText: 'Filip' }).waitFor()
    // układanie treningu: podpowiedzi, dodanie jednym kliknięciem, ukrycie
    await page.locator('tbody tr', { hasText: 'Darek' }).click(); await btn('Ułóż trening').click(); await btn('Od zera').click(); await page.getByText('Dawno nierobione').waitFor(); await shot('9-plan-pusty')
    const hint = page.getByRole('button', { name: /^Dodaj: / }), name = (await hint.first().locator('b').innerText()); await hint.first().click(); await page.locator('main .it', { hasText: name }).waitFor(); assert.equal(await page.getByRole('button', { name: `Dodaj: ${name}`, exact: true }).count(), 0); await shot('10-plan')
    await btn('Ukryj').click(); assert.equal(await hint.count(), 0); await page.reload(); await btn('Pokaż dawno nierobione').click(); assert.ok(await hint.count() > 0)
    await page.getByRole('button', { name: 'Usuń trening' }).click(); await page.getByRole('button', { name: /Na pewno/ }).click(); await btn('Podopieczni').click()
    // plany: robione przez kilka osób zostają wspólne, ale bez ciężarów
    await btn('Plany').click(); assert.equal(await page.locator('main .row').count(), 2); await shot('11-plany'); await page.getByRole('button', { name: /Bench press/ }).click(); await page.getByLabel('Nazwa planu').waitFor()
    assert.match(await page.locator('main .it', { hasText: 'BB bench press' }).innerText(), /\n5 pow\.\n/); assert.equal(await btn('Plany').getAttribute('aria-pressed'), 'true'); await shot('12-plan')
    // własna partia: dodanie, zmiana nazwy, połączenie
    await btn('Ćwiczenia').click(); await shot('5-cwiczenia'); await btn('+ Nowe ćwiczenie').click(); await page.getByLabel('Nazwa', { exact: true }).fill('Uginanie nadgarstków')
    await btn('+ Nowa partia').click(); await btn('Zapisz').click(); await page.getByText('Wpisz nazwę partii').waitFor(); await page.getByLabel('Nazwa nowej partii').fill('przedramiona'); assert.equal(await page.getByRole('alert').count(), 0); await shot('6-partia'); await btn('Zapisz').click()
    await page.locator('.chips').getByRole('button', { name: 'Przedramiona' }).click(); assert.equal(await page.locator('.list .row').count(), 1)
    await page.getByRole('button', { name: /Zmień nazwę partii/ }).click(); await page.getByLabel('Nazwa', { exact: true }).fill('Chwyt'); await btn('Zapisz').click(); await page.getByRole('button', { name: /Zmień nazwę partii „Chwyt”/ }).waitFor()
    assert.equal(await page.locator('.chips').getByRole('button', { name: 'Przedramiona' }).count(), 0)
    await page.locator('.chips').getByRole('button', { name: 'Dupa' }).click(); await page.getByRole('button', { name: /Zmień nazwę/ }).click(); await page.getByLabel('Nazwa', { exact: true }).fill('Pośladki'); await btn('Zapisz').click()
    await page.getByRole('button', { name: /„Pośladki”/ }).waitFor(); assert.equal(await page.locator('.list .row').count(), 3); assert.equal(await page.getByText('Dupa').count(), 0)
    await page.getByRole('button', { name: /Zmień nazwę/ }).click(); await page.getByLabel('Nazwa', { exact: true }).fill('chwyt'); await btn('Połącz partie').click(); await page.getByRole('button', { name: /„Chwyt”/ }).waitFor(); assert.equal(await page.locator('.list .row').count(), 4)
    // adresy ekranów i podsumowanie dla AI
    const at = () => new URL(page.url()).hash, B = `http://localhost:${4196 + SHIFT}/`
    assert.equal(at(), '#/cwiczenia'); await btn('Podopieczni').click(); await page.locator('tbody tr', { hasText: 'Celina' }).click(); assert.equal(at(), '#/podopieczny/k2')
    await btn('Uzupełnij profil').click(); await page.getByLabel('Telefon').fill('600 100 200'); await page.getByLabel('E-mail').fill('celina@example.com'); await page.getByLabel('Cel').fill('Setka na ławce'); await page.getByLabel('Notatka').fill('Uraz kolana\nŚrody i piątki'); await page.getByLabel('Imię').press('End'); for (let i = 0; i < 6; i++) await page.getByLabel('Imię').press('Backspace'); await btn('Gotowe').click()
    assert.equal(await page.locator('h1').innerText(), 'Celina'); assert.equal(await page.getByRole('link', { name: '600 100 200' }).getAttribute('href'), 'tel:600100200'); assert.equal(await page.getByRole('link', { name: 'celina@example.com' }).getAttribute('href'), 'mailto:celina@example.com')
    await btn('Zmień profil').click(); await page.getByLabel('Imię').fill('Cela'); await page.keyboard.press('Escape'); await page.getByRole('heading', { name: 'Cela', exact: true }).waitFor()
    await btn('Zmień profil').click(); await page.getByLabel('Imię').fill('Celina'); await btn('Gotowe').click()
    await page.reload(); await page.getByText('Uraz kolana').waitFor(); await shot('8b-profil')
    await btn('Podsumowanie dla AI').click(); assert.equal(at(), '#/podsumowanie/k2'); const text = await page.locator('article').innerText(); assert.match(text, /Zakończone treningi: 6\./); assert.doesNotMatch(text, /Celina|undefined|NaN/); assert.equal((text.match(/^### /gm) ?? []).length, 6); await shot('9-podsumowanie')
    await page.goBack(); await page.getByRole('heading', { name: 'Celina' }).waitFor(); await page.goForward(); await page.locator('article').waitFor(); await page.reload(); await page.locator('article').waitFor()
    for (const [hash, want] of [['plany', 'Plany'], ['podopieczny/k0', 'Ada'], ['trening/s0-3', /Ada/], ['podopieczny/nie-ma', 'Nie ma tego na tym urządzeniu']]) { await page.goto(`${B}#/${hash}`); await page.getByRole('heading', { level: 1, name: want }).waitFor(); assert.equal(at(), `#/${hash}`) }
    await page.goto(`${B}#/bzdura`); await page.locator('tbody tr').first().waitFor(); assert.equal(at(), '#/podopieczni')
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('button')].filter((x) => !(x.getAttribute('aria-label') || x.innerText).trim()).length), 0)
    // najwęższe okno komputera
    await page.setViewportSize({ width: 900, height: 640 }); await btn('Podopieczni').click(); await shot('7-waskie')
    for (const open of [null, 'Celina']) { if (open) await page.locator('tbody tr', { hasText: open }).click(); assert.equal(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('main')].some((m) => m.scrollWidth > m.clientWidth)), false, `wystaje: ${open}`) }
    await shot('8-waska-osoba')
    for (const width of [900, 1199, 1200, 1440]) {
      await page.setViewportSize({ width, height: 700 })
      assert.equal(await page.evaluate(() => { const t = document.querySelector('main table').getBoundingClientRect(), r = document.querySelector('.rail').getBoundingClientRect(); return t.right <= r.left || t.bottom <= r.top }), true, `tabela zachodzi na panel przy ${width}`)
    }
    // telefon obrócony poziomo zostaje przy widoku telefonu
    await page.setViewportSize({ width: 956, height: 440 }); await page.waitForTimeout(200); assert.equal(await page.locator('aside').count(), 0); await page.close()
  }
  assert.deepEqual(errors, []); await b.close(); console.log('OK: widok na komputerze')
} finally { try { process.kill(-server.pid) } catch { console.error("serwer testowy zniknął wcześniej") } }
