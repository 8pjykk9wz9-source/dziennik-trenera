// Porządek w bazie ćwiczeń na iPhonie i komputerze: node test/e2e-baza.mjs [folder na zrzuty]. Dane są zmyślone.
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0), [shots] = process.argv.slice(2), URL_ = `http://localhost:${4194 + SHIFT}/`, DAY = 86400000, now = Date.now()
const NAMES = [['rdl', 'SL RDL', 'hinge', 9], ['rdl2', 'Single leg RDL', 'hinge', 3], ['db', 'DB bench press', 'hpush', 8], ['bb', 'BB bench press', 'hpush', 6], ['inc', 'Incline DB bench press', 'hpush', 2], ['row', 'Seated cable row', 'hpull', 7],
  ['pull', 'Pull up', 'vpull', 5], ['squat', 'BB back squat', 'squat', 6], ['plank', 'Copenhagen plank', 'core', 4], ['curl', 'DB biceps curl', 'arms', 3], ['fly', 'Cable fly', 'hpush', 2],
  ['r1', 'Pallof press', 'core', 1], ['r2', 'Sled push', 'squat', 1], ['r3', 'Farmer walk', 'core', 0], ['r4', 'Box jump', 'squat', 0], ['r5', 'Bear crawl', 'core', 0], ['r6', 'Battle ropes', 'core', 0]]
const exercises = NAMES.map(([id, name, cat], i) => ({ id, updatedAt: 1, name, aliases: [], cat, measure: id === 'plank' ? 'time' : 'reps', weight: id === 'plank' || id === 'pull' ? 'none' : 'total', unit: 'kg', step: 2.5, perSide: false, rir: false, ...(id === 'rdl2' && { how: 'Plecy proste', video: 'https://example.test/film' }) }))
const sessions = NAMES.flatMap(([id, , , n], i) => Array.from({ length: n }, (_, k) => {
  const e = exercises[i], at = now - (n === 1 ? 400 : (k + 1) * 3 + (id === 'rdl2' ? 1 : 0)) * DAY
  return { id: `s-${id}-${k}`, updatedAt: 1, clientId: 'k', planId: null, name: '#1', title: 'Trening', startedAt: at, endedAt: at + 3600000, cur: null, rest: null, watch: null,
    blocks: [{ section: 'Główna', sets: { min: 2, max: 2 }, rest: 60, items: [{ id: `t-${id}-${k}`, exId: id, ex: e, amount: { min: 8, max: 8 }, load: null, note: '', sets: [0, 1].map((q) => ({ id: `q-${id}-${k}-${q}`, at, by: 'trener', amount: 8, weight: e.weight === 'none' ? null : 40 - k })) }] }] }
}))
const data = { app: 'dziennik-trenera', version: 1, clients: [{ id: 'k', updatedAt: 1, name: 'Ada', hue: 200, note: '' }], exercises, plans: [], sessions }
const demo = join(mkdtempSync(join(tmpdir(), 'dziennik-')), 'demo.json'); writeFileSync(demo, JSON.stringify(data))
// --bypass-lock: podglądy kilku testów naraz, każdy na swoim porcie.
const server = spawn('npx', ['vite', 'preview', '--port', String(4194 + SHIFT), '--strictPort', '--bypass-lock'], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
try {
  const b = await webkit.launch(), errors = []
  for (const [kind, opts] of [['iphone', { ...phone, colorScheme: 'light' }], ['iphone-ciemny', { ...phone, colorScheme: 'dark' }], ['komputer', { viewport: { width: 1440, height: 900 } }]]) {
    const page = await b.newPage({ ...opts, acceptDownloads: true }), btn = (name, exact = true) => page.getByRole('button', { name, exact }), sheet = page.locator('.sheet'), row = (name) => page.locator('.list .row', { has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) })
    page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(6000)
    const shot = async (n) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${kind}-${n}.png`) }) } }
    const fits = async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main, .sheet, .sheet .bd')].filter((m) => m.scrollWidth > m.clientWidth + 1).map((m) => m.className)), [])
    const big = async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.vb, .ask button, .sim button, .list .row, .acts button')].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43.5).map((x) => x.textContent)), [], 'za małe przyciski')
    // Zapisane dane prosto z pamięci przeglądarki: treningi mają być nietknięte.
    const stored = (col) => page.evaluate((c) => new Promise((ok, no) => { void indexedDB.databases().then(([d]) => { const q = indexedDB.open(d.name); q.onerror = no; q.onsuccess = () => { const db = q.result, names = [...db.objectStoreNames]; const g = db.transaction(names.includes(c) ? c : names[0]).objectStore(names.includes(c) ? c : names[0]).getAll(); g.onsuccess = () => { db.close(); ok(g.result) } } }) }), col)
    for (let i = 0; ; i++) try { await page.goto(URL_); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
    await btn('Wczytaj dane z pliku').click(); await page.locator('input[type=file]').setInputFiles(demo); await page.getByText(/Wczytano pozycje/).waitFor(); await btn('Zamknij').click(); await page.waitForTimeout(300)
    const before = JSON.stringify(await stored('sessions')); assert.ok(before.includes('q-rdl2-0-0'))

    // lista: częste na górze, rzadkie zwinięte, wyszukiwarka znajduje wszystko
    await btn('Ćwiczenia').click(); await row('SL RDL').waitFor(); assert.match(await page.locator('.list .row').first().innerText(), /SL RDL/)
    assert.equal(await row('Bear crawl').count(), 0); await fits(); await big(); await shot('1-lista')
    await btn('Rzadko używane', false).click(); await row('Bear crawl').waitFor(); await btn('Rzadko używane', false).click()
    const find = page.getByLabel('Szukaj ćwiczenia'); await find.fill('bear'); await row('Bear crawl').waitFor(); await find.fill('single leg'); assert.equal(await page.locator('.list .row').count(), 2); await find.fill('')

    // porządek: to samo, wariant, różne, cofnij
    await btn('Porządek w ćwiczeniach').click(); const card = (n) => sheet.getByRole('group', { name: n }), one = card(/RDL/); await one.waitFor(); await fits(); await big(); await shot('2-porzadek')
    await one.getByRole('button', { name: 'To samo' }).click(); await one.getByText(/Na liście zostanie „SL RDL”/).waitFor(); assert.match(await one.innerText(), /Przejmie też: opis, film/); await fits(); await big(); await shot('3-to-samo')
    await one.getByRole('button', { name: 'Połącz', exact: true }).click(); await sheet.getByText('Połączono: SL RDL').waitFor()
    await btn('Cofnij: Połączono: SL RDL').click(); await one.getByRole('button', { name: 'To samo' }).click(); await one.getByRole('button', { name: 'Połącz', exact: true }).click()
    const two = card(/bench press/).first(); await two.getByRole('button', { name: 'Wariant' }).click(); await sheet.getByText(/: wariant „/).waitFor(); await shot('4-po-odpowiedziach')
    await sheet.getByRole('button', { name: /^(Gotowe|Na dziś dość)$/ }).click()
    await btn('Porządek w ćwiczeniach').click(); assert.equal(await card(/RDL/).count(), 0)
    if (await card(/bench press/).count()) { await card(/bench press/).first().getByRole('button', { name: 'Różne' }).click(); await sheet.getByText(/^Różne: /).waitFor(); await sheet.getByRole('button', { name: /^(Gotowe|Na dziś dość)$/ }).click(); await btn('Porządek w ćwiczeniach').click() }
    assert.equal(await sheet.locator('.ask').count(), 0); await sheet.getByText('Wszystko uporządkowane').waitFor(); await btn('Gotowe').click()

    // po połączeniu: jedno na liście, dawna nazwa w wyszukiwarce, wariant pod głównym
    assert.equal(await row('Single leg RDL').count(), 0); await find.fill('Single leg'); assert.equal(await page.locator('.list .row').count(), 1); await row('SL RDL').waitFor(); await find.fill('')
    const more = page.locator('.vb').first(); await more.click(); await page.locator('.row.sub').first().waitFor(); await fits(); await big(); await shot('5-warianty')

    // nowe ćwiczenie: podobne w trakcie pisania, nigdy nie blokuje
    await btn('+ Nowe ćwiczenie').click(); const name = sheet.getByLabel('Nazwa', { exact: true }); await name.fill('Seated cable rows'); await btn('Użyj: Seated cable row').waitFor(); await fits(); await big(); await shot('6-podobne')
    await btn('Użyj: Seated cable row').click(); await page.getByText('Na liście: Seated cable row').waitFor()
    await btn('+ Nowe ćwiczenie').click(); await name.fill('Seated cable row'); await btn('Zapisz').click(); await sheet.getByText(/Takie ćwiczenie już jest: Seated cable row/).waitFor(); await btn('Zapisz mimo to').waitFor()
    await name.fill('SA seated cable row'); await btn('Zrób wariant: Seated cable row').click(); await sheet.getByText('Wariant ćwiczenia: Seated cable row').waitFor(); await btn('Zapisz').click(); await btn(/^Warianty: Seated cable row, 1/).waitFor()
    await btn('+ Nowe ćwiczenie').click(); await name.fill('Zupełnie nowe'); assert.equal(await sheet.locator('.sim').count(), 0); await btn('Zapisz').click(); await row('Zupełnie nowe').waitFor()

    // ręcznie: połącz, a potem rozdziel
    await row('Cable fly').click(); await btn('Połącz z innym…').click(); await sheet.getByLabel('Szukaj ćwiczenia').fill('zupe'); await sheet.locator('.list .row').first().click(); await sheet.getByText('Połączyć w jedno?').waitFor(); await fits(); await big(); await shot('7-polacz'); await btn('Połącz').click()
    await page.getByText('Połączono: Cable fly').waitFor(); assert.equal(await row('Zupełnie nowe').count(), 0); await row('Cable fly').click(); await btn('Rozdziel: Zupełnie nowe').scrollIntoViewIfNeeded(); await big(); await shot('8-ustawienia'); await btn('Rozdziel: Zupełnie nowe').click(); await btn('Zamknij').click(); await row('Zupełnie nowe').waitFor()

    // wyniki: ostatni wynik i zamiana w planie
    await page.goto(`${URL_}#/podopieczny/k`); await btn('Ułóż trening').click(); await btn('Od zera').click(); await btn('+ Ćwiczenie', false).first().click(); await sheet.locator('.list .row', { hasText: 'SL RDL' }).first().getByText(/40 kg/).waitFor(); await shot('9-dodaj'); await sheet.locator('.list .row', { hasText: 'DB bench press' }).first().click(); await btn('Dodaj wybrane: 1').click(); await sheet.waitFor({ state: 'detached' })
    await page.locator('main .it', { hasText: 'DB bench press' }).locator('button').filter({ hasText: 'DB bench press' }).first().click(); await btn('Zamień na inne ćwiczenie').click(); await sheet.getByText('Warianty tego ćwiczenia').waitFor(); await sheet.getByText('Ta sama partia').waitFor(); await fits(); await shot('10-zamiana'); await btn('Zamknij').click()

    // po ponownym otwarciu porządki zostają, a zapisane treningi są co do znaku takie same
    await page.waitForTimeout(300); await page.goto(`${URL_}#/cwiczenia`); await page.reload(); await page.waitForTimeout(500)
    assert.equal(JSON.stringify(await stored('sessions')), before); const saved = await stored('exercises'), old = saved.find((e) => e.id === 'rdl2'); assert.equal(old.into, 'rdl'); assert.equal(saved.find((e) => e.id === 'rdl').how, 'Plecy proste')
    await page.close()
  }
  assert.deepEqual(errors, []); await b.close(); console.log('OK: baza ćwiczeń')
} finally { try { process.kill(-server.pid) } catch { console.error('serwer testowy zniknął wcześniej') } }
