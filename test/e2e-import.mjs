// Import notatek na iPhonie i komputerze: node test/e2e-import.mjs [folder na zrzuty]. Dane są zmyślone.
import { execSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
import { cloud, PASS } from './chmura.mjs'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0), [shots] = process.argv.slice(2), URL_ = `http://localhost:${4192 + SHIFT}/`, now = Date.now()
const dir = mkdtempSync(join(tmpdir(), 'dziennik-')), file = (name, x) => { const p = join(dir, name); writeFileSync(p, typeof x === 'string' ? x : JSON.stringify(x)); return p }
const ex = (id, name, cat, p = {}) => ({ id, updatedAt: 1, name, aliases: [], cat, measure: 'reps', weight: 'total', unit: 'kg', step: 2.5, perSide: false, rir: false, ...p })
const exercises = [ex('db', 'DB bench press', 'hpush', { weight: 'perHand' }), ex('ng', 'Narrow grip pulldowns', 'vpull'), ex('hb', 'Hollow body', 'core', { measure: 'time', weight: 'none' })]
const at = now - 9 * 86400000, old = { id: 's1', updatedAt: 1, clientId: 'k', planId: '', name: '#40', title: 'Stary trening', startedAt: at, endedAt: at + 3600000, cur: null, rest: null, watch: null, blocks: [{ section: 'main', sets: { min: 1, max: 1 }, rest: 60, items: [{ id: 't1', exId: 'db', ex: exercises[0], amount: null, load: null, note: '', sets: [{ id: 'q1', at, by: 'trener', amount: 8, weight: 20 }] }] }] }
const backup = file('kopia.json', { app: 'dziennik-trenera', version: 1, clients: [{ id: 'k', updatedAt: 1, name: 'Kasia', hue: 200, note: 'moja notatka' }], exercises, plans: [], sessions: [old] })
const notes = JSON.parse(readFileSync('test/import/notatki-zmyslone.json')); notes.clients.push({ name: 'Bartek', workouts: [{ name: '#1', date: '2026-04-02', exercises: [{ name: 'hollow body', planned: { amount: 30 }, sets: [{ amount: 25 }] }, { name: 'sl rdl', remark: 'boli kolano' }] }] })
Object.assign(notes.exercises.find((e) => /db bench|dumbb?ell? bench/i.test(e.name)), { clientName: 'Wyciskanie hantli', video: 'https://example.com/film' })
const good = file('import.json', notes), fenced = file('import-ramka.json', `Oto plik:\n\`\`\`json\n${JSON.stringify(notes)}\n\`\`\``), cut = file('uciety.json', JSON.stringify(notes).slice(0, 900)), alien = file('obcy.json', { foo: 1 })
const wrong = structuredClone(notes); wrong.clients[0].workouts[1].exercises[1].sets[0] = { reps: 10, weight: 14 }; wrong.clients[0].injuries = ['x']; const bad = file('bledny.json', wrong)
// Duży plik: 40 osób, 3200 wpisów, 480 nazw z literówkami.
const names = ['DB', 'BB', 'Cable', 'KB'].flatMap((a) => ['seated', 'standing', 'incline', 'half kneeling', 'SL', 'SA'].flatMap((b) => ['row', 'press', 'curl', 'squat', 'lunge', 'RDL', 'fly', 'calf raise', 'rotation', 'pulldown'].flatMap((c) => [`${a} ${b} ${c}`, `${a} ${b.replace('e', 'ee')} ${c} tempo 3131`])))
const big = file('duzy.json', { app: 'dziennik-trenera-import', version: 1, exercises: names.map((name) => ({ name, category: 'Core', measure: 'reps', weight: 'total' })), clients: Array.from({ length: 40 }, (_, i) => ({ name: `Osoba ${i + 1}`, workouts: Array.from({ length: 10 }, (_, k) => ({ name: `#${k + 1}`, date: '2026-05', exercises: Array.from({ length: 8 }, (_, q) => ({ name: names[(i * 80 + k * 8 + q) % names.length], sets: [{ amount: 8, weight: 20 }] })) })) })) })
// --bypass-lock: podglądy kilku testów naraz, każdy na swoim porcie.
const server = spawn('npx', ['vite', 'preview', '--port', String(4192 + SHIFT), '--strictPort', '--bypass-lock'], { stdio: 'ignore', detached: true })
const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
try {
  const b = await webkit.launch(), errors = []
  for (const [kind, opts] of [['iphone', { ...phone, colorScheme: 'light' }], ['iphone-ciemny', { ...phone, colorScheme: 'dark' }], ['komputer', { viewport: { width: 1440, height: 900 } }]]) {
    const wide = kind === 'komputer', page = await b.newPage(opts), btn = (name, exact = true) => page.getByRole('button', { name, exact }), sheet = page.locator('.sheet')
    page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(8000)
    const shot = async (n) => { if (shots) { await page.waitForTimeout(300); await page.screenshot({ path: join(shots, `${kind}-${n}.png`) }) } }
    const fits = async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('main, .sheet, .sheet .bd')].filter((m) => m.scrollWidth > m.clientWidth + 1).map((m) => m.className)), [])
    const tall = async () => assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.sheet button')].filter((x) => x.offsetParent && x.getBoundingClientRect().height < 43.5).map((x) => x.textContent)), [], 'za małe przyciski')
    const stored = () => page.evaluate(() => new Promise((ok, no) => { void indexedDB.databases().then(([d]) => { const q = indexedDB.open(d.name); q.onerror = no; q.onsuccess = () => { const db = q.result, cols = ['clients', 'exercises', 'plans', 'sessions'], tx = db.transaction(cols), out = {}; for (const c of cols) { const g = tx.objectStore(c).getAll(); g.onsuccess = () => { out[c] = g.result } } tx.oncomplete = () => { db.close(); ok(out) } } }) }))
    const live = async () => { const d = await stored(); return ['clients', 'exercises', 'sessions'].map((c) => d[c].filter((x) => !x.deleted).length) }
    const open = async () => { await page.goto(`${URL_}#/podopieczni`); await btn('Dane i konto').click(); await sheet.waitFor() }, choose = (f) => page.locator('input[type=file]').setInputFiles(f)
    for (let i = 0; ; i++) try { await page.goto(URL_); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }

    // zwykła kopia działa jak dotąd, a obcy i ucięty plik dostają zrozumiały komunikat
    await btn('Wczytaj dane z pliku').click(); await choose(backup); await page.getByText('Wczytano pozycje: 5.').waitFor(); await choose(backup); await page.getByText('Wszystko z tego pliku już tu jest.').waitFor()
    await choose(alien); await page.getByText('To nie jest plik z tej aplikacji.').waitFor(); await choose(cut); await page.getByText(/ucięty albo uszkodzony/).waitFor(); assert.equal(await btn('Cofnij import').count(), 0); await page.waitForTimeout(300); const before = JSON.stringify(await stored())

    // plik z błędami: mówi, gdzie są, i niczego nie zapisuje
    await choose(bad); await sheet.getByText('Plik wymaga poprawek').waitFor(); await sheet.getByText('Kasia › #2 › dumbell bench press › seria 1').first().waitFor(); await sheet.getByText(/Nieznane pole „reps”/).waitFor(); await sheet.getByText(/nie przyjmuje informacji o zdrowiu/).waitFor(); await fits(); await tall(); await shot('1-bledy'); await btn('Zamknij').click()

    // podgląd: nic nie zapisane, wybór osoby jest konieczny
    await open(); await choose(good); await sheet.getByText('Te osoby możesz już mieć').waitFor(); assert.ok(await btn('Wczytaj').isDisabled()); await sheet.getByText('Najpierw wybierz, do kogo dodać: Kasia').waitFor(); await fits(); await tall(); await shot('2-podglad')
    await sheet.getByRole('group', { name: 'Osoba z pliku: Kasia' }).getByRole('button', { name: 'Dodaj do: Kasia' }).click(); assert.ok(await btn('Wczytaj').isEnabled())
    const ask = sheet.getByRole('group', { name: 'narow grip pulldowns i Narrow grip pulldowns' }); await ask.scrollIntoViewIfNeeded(); await shot('3-pytanie'); await ask.getByRole('button', { name: 'To samo' }).click(); assert.equal(await ask.getByRole('button', { name: 'To samo' }).getAttribute('aria-pressed'), 'true')
    await btn(/^Rozpoznane: \d+/).click(); await btn(/^Nowe: \d+/).click(); await btn(/^Znane, ale inaczej zapisane: 1/).click(); await sheet.getByText(/wyglądają|Wygląda na informację o zdrowiu/).first().waitFor(); await fits(); await tall(); await btn(/^Rozpoznane/).scrollIntoViewIfNeeded(); await shot('4-cwiczenia'); await sheet.locator('.bd').evaluate((x) => x.scrollTo(0, x.scrollHeight)); await shot('5-uwagi')
    await page.waitForTimeout(200); assert.equal(JSON.stringify(await stored()), before, 'podgląd nie może niczego zapisać')

    const fill = sheet.getByText('Uzupełnię w Twoich ćwiczeniach: 1'); await fill.scrollIntoViewIfNeeded(); await sheet.getByText('nazwa dla podopiecznego, film').waitFor(); await fits(); await shot('5b-uzupelnie')

    // zapis i podsumowanie
    await btn('Wczytaj').click(); await sheet.getByText('Dodane treningi').waitFor(); assert.match(await sheet.locator('.sum').innerText(), /4[\s\S]*11[\s\S]*7/); await fits(); await tall(); await shot('6-gotowe'); await page.waitForTimeout(300)
    assert.deepEqual(await live(), [2, 12, 5]); const after = await stored(), k = after.clients.find((c) => c.id === 'k'); assert.deepEqual(k, JSON.parse(before).clients[0]); assert.deepEqual(after.sessions.find((s) => s.id === 's1'), JSON.parse(before).sessions[0]); assert.ok(after.clients.every((c) => !c.injuries)); assert.ok(after.exercises.every((e) => !e.touched))
    await btn('Gotowe').click(); await page.goto(`${URL_}#/podopieczny/k`); await page.getByText('19 lut 2026').waitFor(); await shot('7-historia'); await page.locator('.row', { hasText: 'góra + plyo' }).click(); await page.getByText('DB bench press').waitFor(); assert.match(await page.locator('main').innerText(), /14 kg na rękę/); assert.doesNotMatch(await page.locator('main .mut').first().innerText(), /min/); await shot('8-trening')

    // drugi raz ten sam plik (tym razem w ramce z rozmowy): nic nowego i nie trzeba nic wybierać
    await open(); await choose(fenced); await sheet.getByText('Import notatek').waitFor(); await sheet.getByText(/Już w aplikacji, więc pominę/).waitFor(); await fits(); await shot('9-drugi-raz'); await btn('Wczytaj').click(); await sheet.getByText('Nic nowego').waitFor(); await btn('Gotowe').click(); await page.waitForTimeout(200); assert.deepEqual(await live(), [2, 12, 5])

    // cofnięcie później, po ponownym otwarciu aplikacji
    await page.reload(); await open(); await btn('Cofnij import').scrollIntoViewIfNeeded(); await shot('10-dane-i-konto'); await btn('Cofnij import').click(); await btn('Na pewno? Stuknij jeszcze raz').click(); await sheet.getByText(/^Import cofnięty\. Zniknęło/).waitFor(); await page.waitForTimeout(300); assert.deepEqual(await live(), [1, 3, 1])
    const was = JSON.parse(before), back = await stored(), plain = (e) => { const { updatedAt: _u, linkAt: _l, ...x } = JSON.parse(JSON.stringify(e)); return x }; for (const e of was.exercises) assert.deepEqual(plain(back.exercises.find((x) => x.id === e.id)), plain(e)); assert.equal(await btn('Cofnij import').count(), 0); await btn('Zamknij').click()

    // duży plik: ekran odpowiada w trakcie, a cofnięcie zaraz po imporcie działa
    await open(); await page.evaluate(() => { window.gap = 0; let t = performance.now(); const f = () => { const n = performance.now(); window.gap = Math.max(window.gap, n - t); t = n; window.raf = requestAnimationFrame(f) }; f() })
    const t0 = Date.now(); await choose(big); await sheet.getByText('Treningi', { exact: true }).waitFor({ timeout: 30000 }); const t1 = Date.now() - t0, gap = await page.evaluate(() => { const g = window.gap; window.gap = 0; return Math.round(g) }); await fits(); await tall(); await shot('11-duzy')
    const t2 = Date.now(); await btn('Wczytaj').click(); await sheet.getByText('Dodane treningi').waitFor({ timeout: 30000 }); const t3 = Date.now() - t2; await page.waitForTimeout(500); const all = await live(); assert.equal(all[0], 41); assert.equal(all[2], 401)
    console.log(`${kind}: duży plik, podgląd ${t1} ms, zapis ${t3} ms, najdłuższa przerwa ekranu ${gap} ms przy podglądzie i ${await page.evaluate(() => Math.round(window.gap))} ms przy zapisie`); assert.ok(gap < 1500, 'ekran stanął')
    await btn('Cofnij import').click(); await btn('Na pewno? Stuknij jeszcze raz').click(); await sheet.getByText('Zniknęło tylko to, co dodał ten plik.').waitFor(); await shot('12-cofniety'); await page.waitForTimeout(700); assert.deepEqual(await live(), [1, 3, 1]); await btn('Gotowe').click(); assert.equal(await page.locator(wide ? 'tbody tr' : '.row:has(.av)').count(), 1)
    await page.close()
  }

  // przy koncie: bez chmury cofnięcie odmawia i niczego nie rusza, a z chmurą zostawia to, co dopisało drugie urządzenie
  const c = await cloud(4193 + SHIFT), out = mkdtempSync(join(tmpdir(), 'dziennik-www-')); execSync(`npx vite build --outDir "${out}" --emptyOutDir`, { env: { ...process.env, VITE_CLOUD_URL: c.url, VITE_CLOUD_KEY: 'klucz' }, stdio: 'ignore' })
  const two = spawn('npx', ['vite', 'preview', '--port', String(4191 + SHIFT), '--strictPort', '--bypass-lock', '--outDir', out], { stdio: 'ignore', detached: true })
  try {
    const dev = async () => {
      const ctx = await b.newContext({ ...phone, colorScheme: 'light' }), page = await ctx.newPage(), btn = (name) => page.getByRole('button', { name, exact: true }); page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(8000)
      for (let i = 0; ; i++) try { await page.goto(`http://localhost:${4191 + SHIFT}/`); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
      await btn('Zaloguj się i włącz kopię w chmurze').click(); await page.getByLabel('E-mail').fill('trener@example.test'); await page.getByLabel('Hasło', { exact: true }).fill(PASS); await btn('Zaloguj').click(); await page.getByText('Wszystko zapisane w chmurze').waitFor()
      return { page, btn, menu: async () => { await btn('Dane i konto').click(); await page.locator('.sheet').waitFor() } }
    }
    const one = await dev(); await one.menu(); await one.page.locator('input[type=file]').setInputFiles(good); await one.btn('Wczytaj').click(); await one.page.getByText('Dodane treningi').waitFor(); await one.btn('Gotowe').click(); await one.page.getByText('Wszystko zapisane w chmurze').waitFor()
    const other = await dev(); await other.page.locator('.row', { hasText: 'Kasia' }).click(); await other.btn('Dodaj kontuzję').click(); await other.page.locator('.sheet input, .sheet textarea').first().fill('bark'); await other.page.locator('.sheet').getByRole('button', { name: 'Dodaj kontuzję' }).click(); await other.page.getByText('bark').first().waitFor()
    for (let i = 0; !(await c.docs('trener@example.test')).some((d) => d.data.injuries?.length); i++) { assert.ok(i < 40, 'kontuzja nie doszła do chmury'); await new Promise((r) => setTimeout(r, 250)) }
    c.state.down = true; await one.menu(); await one.btn('Cofnij import').click(); await one.btn('Na pewno? Stuknij jeszcze raz').click(); await one.page.getByText(/^Nie cofnięto\./).waitFor(); if (shots) await one.page.screenshot({ path: join(shots, 'chmura-1-odmowa.png') }); await one.btn('Zamknij').click(); assert.equal(await one.page.locator('.row:has(.av)').count(), 2)
    c.state.down = false; await one.menu(); await one.btn('Cofnij import').click(); await one.btn('Na pewno? Stuknij jeszcze raz').click(); await one.page.getByText(/^Import cofnięty\. Zostało.*osoby: 1/).waitFor(); if (shots) await one.page.screenshot({ path: join(shots, 'chmura-2-cofniety.png') }); await one.btn('Zamknij').click(); assert.equal(await one.page.locator('.row:has(.av)').count(), 1); await one.page.getByText('Kasia').first().waitFor()
  } finally { try { process.kill(-two.pid) } catch { /* już nie działa */ } await c.close() }
  assert.deepEqual(errors, []); await b.close(); console.log('OK: import notatek')
} finally { try { process.kill(-server.pid) } catch { console.error('serwer testowy zniknął wcześniej') } }
