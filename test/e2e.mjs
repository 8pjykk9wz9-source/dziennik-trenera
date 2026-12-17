// Pełny trening w silniku Safari: node test/e2e.mjs <plik-startowy.json> [folder na zrzuty]
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { devices, webkit } from 'playwright'
const SHIFT = Number(process.env.PORT_SHIFT ?? 0) // pozwala puścić testy w kilku kopiach naraz
const [file, shots] = process.argv.slice(2)
const server = spawn('npx', ['vite', 'preview', '--port', String(4199 + SHIFT), '--strictPort'], { stdio: 'ignore', detached: true })
const dir = mkdtempSync(join(tmpdir(), 'dziennik-')), errors = []
const { defaultBrowserType: _, ...phone } = devices['iPhone 14']
const launch = async (scheme = 'light') => {
  const ctx = await webkit.launchPersistentContext(dir, { ...phone, colorScheme: scheme }), page = ctx.pages()[0] ?? await ctx.newPage()
  page.on('pageerror', (e) => errors.push(String(e))); page.setDefaultTimeout(6000)
  for (let i = 0; ; i++) try { await page.goto(`http://localhost:${4199 + SHIFT}/`); break } catch (e) { if (i > 20) throw e; await new Promise((r) => setTimeout(r, 300)) }
  return { ctx, page }
}
// cała karta bieżącego ćwiczenia, z „Zapisz serię” i 0, widoczna bez przewijania
const fits = async (p, what) => {
  await p.waitForTimeout(700)
  const box = (q) => p.locator(q).first().boundingBox(), m = await box('main'), foot = await box('footer'), c = await box('.now'), b = await box('.now .save'), z = await box('.now .nil')
  assert.ok(c.y >= m.y - 1 && c.y + c.height <= foot.y + 1, `karta nie mieści się: ${what}, ${JSON.stringify({ c, m })}`)
  for (const x of [b, z]) assert.ok(x.height >= 44 && x.y >= m.y && x.y + x.height <= foot.y, `przycisk zapisu poza ekranem: ${what}`)
}
const whole = async (p) => assert.equal(await p.locator('.sheet .bd').evaluate((b) => b.scrollHeight - b.clientHeight), 0, 'wybór wartości trzeba przewijać')
// komunikat nie zasłania powrotu, nazwiska ani przycisków na dole
const clear = async (p) => {
  const t = await p.locator('.toast').boundingBox()
  for (const q of ['header .ic', 'header h1', 'footer']) { const x = await p.locator(q).first().boundingBox(); assert.ok(t.x >= x.x + x.width || t.x + t.width <= x.x || t.y >= x.y + x.height || t.y + t.height <= x.y, `komunikat zasłania: ${q}`) }
}
const shot = (p, n) => shots && p.screenshot({ path: join(shots, n + '.png') })
try {
  let { ctx, page } = await launch()
  const save = () => page.getByRole('button', { name: /^Zapisz serię \d/ }), sets = () => page.locator('.now .sets button')
  const tapSave = async () => { await page.waitForTimeout(520); await save().click() }
  await page.getByRole('button', { name: 'Wczytaj dane z pliku' }).click()
  await page.locator('input[type=file]').setInputFiles(file)
  await page.getByText(/Wczytano pozycje/).waitFor()
  await page.getByRole('button', { name: 'Zamknij' }).click(); await shot(page, '1-lista')
  await page.locator('.row:has(.av)').first().click(); await shot(page, '2-plany')
  await page.getByRole('button', { name: /#35/ }).click()
  await page.getByText('Side lying hip IR').first().waitFor(); await shot(page, '3-trening'); await fits(page, 'start')
  // jedno stuknięcie = jedna seria i następne ćwiczenie; podwójne nie zapisuje drugiej
  await save().dblclick(); await page.getByText(/Zapisano: 60 s/).waitFor(); await clear(page)
  assert.match(await page.locator('.now b').first().innerText(), /alternatywka/)
  assert.equal(await page.locator('.it .q i').first().innerText(), '1/2')
  assert.equal(await sets().count(), 0)
  // zmiana ciężaru plusem i zapis: przerwa rusza po rundzie
  await page.waitForTimeout(520); await page.getByRole('button', { name: 'Ciężar: więcej' }).click(); await tapSave()
  await page.getByText(/Zapisano: 7 kg na rękę × 6/).waitFor(); await page.locator('.rest').waitFor()
  // cofnięcie
  await page.waitForTimeout(520); await page.getByRole('button', { name: 'Cofnij' }).click(); assert.match(await page.locator('.now b').first().innerText(), /alternatywka/)
  assert.equal(await page.locator('.rest').count(), 0)
  await tapSave(); await page.locator('.rest').waitFor(); assert.match(await page.locator('.rest strong').innerText(), /^1:(30|2\d)$/); await clear(page); await fits(page, 'przerwa'); await clear(page); await shot(page, '4-przerwa')
  // zamknięcie aplikacji w połowie
  await ctx.close(); ({ ctx, page } = await launch('dark'))
  await page.getByRole('button', { name: /^Zapisz serię 2 z 2/ }).waitFor(); await page.locator('.rest').waitFor()
  assert.equal(await page.locator('.it .q i').first().innerText(), '1/2'); await shot(page, '5-po-powrocie')
  // poprawa serii
  await tapSave(); await page.waitForTimeout(520); await sets().first().click(); await page.getByRole('button', { name: /^\+?7 kg/ }).last().click()
  await page.getByLabel('Inna wartość').fill('6,5'); await page.getByRole('button', { name: 'OK', exact: true }).click()
  await page.getByRole('button', { name: /6,5 kg na rękę/ }).last().waitFor(); await shot(page, '6-poprawa'); await page.getByRole('button', { name: 'Gotowe' }).click()
  // stoper
  await page.waitForTimeout(520); await page.locator('.it .o', { hasText: 'SL chair iso' }).click(); await page.getByRole('button', { name: 'Włącz stoper' }).click()
  // pauza zatrzymuje czas także po zamknięciu aplikacji, „Od nowa” zeruje, a „Cofnij” przywraca
  const clock = () => page.locator('.watch').innerText(), btn = (name) => page.getByRole('button', { name, exact: true })
  await page.waitForTimeout(3200); await btn('Pauza').click(); const held = await clock(); assert.match(held, /^0:03/)
  await ctx.close(); ({ ctx, page } = await launch()); await btn('Wznów').waitFor(); await page.waitForTimeout(1500); assert.equal(await clock(), held); await fits(page, 'stoper'); await shot(page, '6b-pauza')
  await btn('Od nowa').click(); assert.match(await clock(), /^0:00/); await btn('Cofnij').click(); assert.equal(await clock(), held)
  await btn('Od nowa').click(); await page.waitForTimeout(1200); await btn('Pauza').click(); await page.waitForTimeout(1500); await btn('Wznów').click(); await page.waitForTimeout(900); await save().click()
  await page.getByText(/Zapisano: 4 kg na rękę × 2 s/).waitFor(); await page.waitForTimeout(520)
  // uwaga, pominięcie z cofnięciem i zamiana ćwiczenia
  const menu = () => page.getByRole('button', { name: 'Opcje ćwiczenia' }).click(), now = () => page.locator('.now b').first().innerText()
  await page.locator('.it .o', { hasText: 'Push up drop and catch' }).click(); await menu(); await page.getByLabel('Uwaga z dzisiaj').fill('lekko bez bólu'); await shot(page, '6c-opcje'); await btn('Gotowe').click()
  await page.locator('.now', { hasText: '„lekko bez bólu”' }).waitFor()
  await page.locator('.it .o', { hasText: 'Single leg ecc do boxa' }).click(); await menu(); await btn('Pomiń ćwiczenie').click(); assert.doesNotMatch(await now(), /Single leg ecc/)
  await btn('Cofnij').click(); assert.match(await now(), /Single leg ecc/); await menu(); await btn('Pomiń ćwiczenie').click()
  await page.locator('.it .o', { hasText: 'Overhead side bend' }).click(); await menu(); await btn('Zamień na inne ćwiczenie').click(); await page.getByLabel('Szukaj ćwiczenia').fill('arnold'); await page.getByRole('button', { name: /^Arnold OHP/ }).click()
  assert.match(await now(), /Arnold OHP/); assert.equal(await page.getByText('Overhead side bend').count(), 0); await shot(page, '6d-zamiana')
  await page.getByRole('button', { name: 'Ciężar: więcej' }).click(); await page.waitForTimeout(700)
  // nowe ćwiczenie w trakcie
  await page.getByRole('button', { name: '+ Ćwiczenie' }).click(); assert.ok((await page.locator('.sheet .chips:not(.w)').boundingBox()).height >= 44, 'pasek partii jest zgnieciony')
  await page.getByLabel('Szukaj ćwiczenia').fill('Test ławki'); await shot(page, '7-dodaj')
  await page.getByRole('button', { name: /\+ Nowe: Test ławki/ }).click(); await shot(page, '8-nowe'); await page.getByRole('button', { name: 'Zapisz', exact: true }).click(); await btn('Dodaj wybrane: 1').click()
  await page.locator('.now', { hasText: 'Test ławki' }).waitFor(); assert.match(await page.locator('.stp .v').first().innerText(), /—/)
  await page.getByRole('button', { name: 'Ciężar: więcej' }).click(); await page.waitForTimeout(700); await tapSave()
  await page.getByText(/Zapisano: 2,5 kg × 8 pow/).waitFor()
  // druga seria przerwana: 0, powód i koniec ćwiczenia
  await page.waitForTimeout(520); await page.locator('.it .o', { hasText: 'Cable flys' }).click(); await tapSave(); await page.waitForTimeout(520); await page.locator('.it .o', { hasText: 'Cable flys' }).click(); await page.waitForTimeout(100)
  await btn('Seria niewykonana, zapisz 0').click(); await page.getByText('Dlaczego 0 pow.?').waitFor(); await page.waitForTimeout(520); await shot(page, '8b-powod')
  await btn('Cofnij zapis').click(); await page.getByRole('button', { name: /^Zapisz serię 2 z 2/ }).waitFor(); await btn('Seria niewykonana, zapisz 0').click(); await page.waitForTimeout(520)
  await btn('Ból lub kontuzja').click(); await btn('Zła technika').click(); assert.equal(await page.getByLabel('Powód, własnymi słowami').inputValue(), 'Ból lub kontuzja, Zła technika'); await btn('Gotowe').click()
  await page.locator('.it', { hasText: '0: Ból lub kontuzja, Zła technika' }).waitFor(); await shot(page, '8c-po-zerze')
  // dokończenie wszystkiego jednym przyciskiem
  for (let i = 0; i < 60 && await save().count(); i++) await tapSave()
  await page.getByText('Wszystkie serie z planu zapisane').waitFor(); await page.waitForTimeout(520)
  await page.getByRole('button', { name: 'Zakończ' }).click(); await page.getByRole('button', { name: 'Zakończ i zapisz' }).click()
  await page.getByText(/serie: /).waitFor(); assert.equal(await page.locator('.toast').count(), 0); await shot(page, '9-historia')
  const before = await page.locator('main').innerText(), flat = before.replace(/\s+/g, ' ')
  assert.match(flat, /BB bench press 75 kg × 5 5 pow\./); assert.match(flat, /20 lbs × 12 0 pow\. 0: Ból lub kontuzja, Zła technika/); assert.match(flat, /4 × 3 s 4 × 3 s/); assert.equal(flat.split('75 kg').length, 2, 'wynik powtórzony')
  assert.match(before, /„lekko bez bólu”/); assert.doesNotMatch(before, /Single leg ecc|Overhead side bend/); assert.match(before, /Arnold OHP/)
  await page.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.copied = t } }); await btn('Kopiuj jako tekst').click(); await page.getByText(/Skopiowano/).waitFor()
  const text = await page.evaluate(() => window.copied); assert.match(text, /^#35 Bench press, łapy\n/); assert.match(text, /\nmain\n\nA1 BB bench press: 75 kg × 5, 5 pow\.\n/); console.log(text)
  // zmiana nazwy nie rusza historii; drugi trening podpowiada ostatnie wyniki
  await page.getByRole('button', { name: 'Wróć' }).click(); await page.getByRole('button', { name: 'Wróć' }).click()
  await page.getByRole('button', { name: 'Ćwiczenia', exact: true }).click(); await page.getByLabel('Szukaj ćwiczenia').fill('bench press'); await shot(page, '10-cwiczenia')
  await page.getByRole('button', { name: /^BB bench press/ }).click(); await page.getByLabel('Nazwa', { exact: true }).fill('Wyciskanie'); await btn('RIR przy zapisie').click(); await shot(page, '11-ustawienia')
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click()
  await page.getByRole('button', { name: 'Podopieczni', exact: true }).click(); await page.locator('.row:has(.av)').first().click()
  await page.getByRole('button', { name: /serie:/ }).click(); assert.equal(await page.locator('main').innerText(), before)
  await page.getByRole('button', { name: 'Wróć' }).click(); assert.equal(await page.getByRole('button', { name: /#35.*Start/ }).count(), 0); await btn('Ułóż trening').click(); await page.locator('.sheet .row').first().click(); await btn('Zacznij trening').click()
  await page.locator('.it .o', { hasText: 'Wyciskanie' }).click(); await page.getByText('Ostatnio 75 kg × 5, 5 pow.').waitFor(); await fits(page, 'ostatnio i RIR'); await shot(page, '12-ostatnio')
  // najwyższa karta: ostatnio, RIR, zapisana seria i pasek przerwy naraz
  await btn('2').click(); await tapSave(); await tapSave(); await page.locator('.rest').waitFor(); assert.equal(await sets().innerText(), '5 · RIR 2'); await clear(page); await fits(page, 'ostatnio, RIR, seria i przerwa'); await shot(page, '12b-pelna')
  await btn('Cofnij').click(); assert.equal(await sets().count(), 0); await page.locator('.it .o', { hasText: 'Wyciskanie' }).click(); await sets().click(); await btn('Usuń serię').click(); assert.equal(await sets().count(), 0)
  // układanie treningu na podstawie ostatniego
  await btn('Wróć').click(); await page.locator('.row.big').click(); await btn('Zakończ').click(); await btn('Odrzuć trening').click(); await page.getByRole('button', { name: /Na pewno/ }).click(); await page.locator('.row:has(.av)').first().click()
  await btn('Ułóż trening').click(); await shot(page, '14-uloz'); await page.locator('.sheet .row').first().click(); await page.getByLabel('Opis').waitFor(); assert.equal(await page.getByLabel('Nazwa').inputValue(), '#38')
  // wskazówki: karta przy pierwszym wejściu znika na stałe, a „?” otwiera je w każdej chwili
  await shot(page, '15a-wskazowki'); await page.locator('.tipc', { hasText: 'Przeciągnij za kropki' }).waitFor(); await btn('Rozumiem').click(); assert.equal(await page.locator('.tipc').count(), 0)
  await btn('Jak to działa').click(); await page.getByRole('dialog', { name: 'Jak to działa' }).getByText('Zmiany zapisują się same').waitFor(); await shot(page, '15c-jak-to-dziala'); await btn('Gotowe').click(); await shot(page, '15-plan')
  const full = await page.evaluate(() => { const m = document.querySelector('main').getBoundingClientRect(); return [...document.querySelectorAll('main .it')].filter((x) => { const r = x.getBoundingClientRect(); return r.top >= m.top && r.bottom <= m.bottom }).length })
  console.log(`Całe ćwiczenia na ekranie: ${full}`); assert.ok(full >= 3, `widać tylko ${full}`) // podpowiedź ↑ zajmuje osobny wiersz na wąskim telefonie
  // najwęższy telefon: nic nie wystaje, a każde pole ma co najmniej 44 px
  const tidy = () => page.evaluate(() => ({ wide: [document.documentElement, ...document.querySelectorAll('main, .box, .box button')].filter((x) => x.scrollWidth > x.clientWidth + 1).length, small: [...document.querySelectorAll('header button, main button, main input, footer button')].filter((x) => { const r = x.getBoundingClientRect(); return r.width < 43.9 || r.height < 43.9 }).map((x) => x.getAttribute('aria-label') ?? x.innerText) }))
  const size = page.viewportSize(); assert.deepEqual(await tidy(), { wide: 0, small: [] }); await page.setViewportSize({ width: 320, height: 568 }); assert.deepEqual(await tidy(), { wide: 0, small: [] }); await shot(page, '15d-320'); await page.setViewportSize(size)
  const order = async () => (await page.locator('main .it b').allInnerTexts()).join('|'), was = await order()
  const drag = async (name, target, dy, n) => {
    const g = btn(`Przesuń: ${name}`); await g.scrollIntoViewIfNeeded(); const a = await g.boundingBox(), x = a.x + a.width / 2; let y = a.y + a.height / 2
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 12, { steps: 3 })
    // podąża za celem, gdy lista przewija się przy krawędzi
    for (let i = 0, still = 0; i < 200 && still < 4; i++) {
      const m = await page.locator('main').boundingBox(), b = await page.locator('main .it', { hasText: target }).boundingBox(), want = b.y + b.height + dy
      y = Math.max(m.y + 4, Math.min(m.y + m.height - 4, want)); still = Math.abs(y - want) < 1 ? still + 1 : 0; await page.mouse.move(x, y); await page.waitForTimeout(30)
    }
    const text = await page.locator('.drop').getAttribute('data-text'); if (n) await shot(page, n); await page.mouse.up(); await page.waitForTimeout(80); assert.equal(await page.locator('.drop').count(), 0); return text
  }
  assert.equal(await drag('Side lying hip IR', 'SL chair iso', 16, '15b-przeciaganie'), 'Osobno'); assert.match(await order(), /^Stopy jak.*SL chair iso\|Side lying hip IR\|Push up/); await btn('Cofnij').click(); assert.equal(await order(), was)
  assert.equal(await drag('Side lying hip IR', 'MB adductor squeeze', 3, null), 'W superserii B'); assert.match(await order(), /MB adductor squeeze\|Side lying hip IR\|SL chair iso/); await btn('Cofnij').click(); assert.equal(await order(), was)
  assert.equal(await drag('superseria A, pre', 'SL chair iso', 16, null), 'Osobno'); assert.match(await order(), /^MB adductor.*SL chair iso\|Side lying hip IR\|Stopy jak/); await btn('Cofnij').click(); assert.equal(await order(), was)
  await btn('Usuń: Push up drop and catch').click(); assert.doesNotMatch(await order(), /Push up drop/); await btn('Cofnij').click(); assert.equal(await order(), was)
  await btn('Przesuń: Side lying hip IR').press('ArrowDown'); assert.notEqual(await order(), was); await btn('Przesuń: Side lying hip IR').press('ArrowUp'); assert.equal(await order(), was)
  // cel, ciężar, serie i przerwa prosto z listy
  const tile = (n) => page.locator('.sheet .grid').last().getByRole('button', { name: n, exact: true }), seg = (n) => page.locator('.segs').getByRole('button', { name: n, exact: true }), bench = page.locator('.it', { hasText: 'Wyciskanie' })
  await btn('Ciężar: Wyciskanie').scrollIntoViewIfNeeded(); await shot(page, '16-lista'); await btn('Ciężar: Wyciskanie').click(); await page.locator('.segs').waitFor(); await shot(page, '16b-ciezar'); await btn('Bez ustalonego ciężaru').waitFor(); await whole(page); assert.ok(await page.locator('.sheet .grid button, .segs button').count() <= 20, 'za dużo kafelków')
  assert.equal(await seg('60–80').getAttribute('aria-pressed'), 'true'); await seg('80–100').click(); await tile('80').click(); assert.equal(await page.locator('.sheet').count(), 0); assert.equal(await btn('Ciężar: Wyciskanie').innerText(), '80 kg')
  await btn('Ciężar: Wyciskanie').click(); await page.getByLabel('Inna wartość').fill('81,3'); await btn('OK').click(); assert.equal(await btn('Ciężar: Wyciskanie').innerText(), '81,3 kg'); await btn('Ciężar: Wyciskanie').click(); await tile('81,3').waitFor(); await tile('80').click()
  // połówki: kafelki przesuwają się o 0,5
  await btn('Ciężar: Wyciskanie').click(); await btn('+0,5 kg').click(); await tile('82,5').waitFor({ state: 'detached' }); await tile('83').waitFor(); await shot(page, '16e-polowki'); await whole(page); await tile('80,5').click(); assert.equal(await btn('Ciężar: Wyciskanie').innerText(), '80,5 kg')
  await btn('Ciężar: Wyciskanie').click(); await tile('80,5').waitFor(); for (let i = 0; i < 5; i++) await btn('+0,5 kg').click(); await page.getByText('Przesuwa kafelki o pół').waitFor(); await btn('+0,5 kg').click(); await btn('Cofnij').click(); await tile('80').click()
  await btn('Cel: Wyciskanie').click(); await btn('Od–do').click(); await tile('4').click(); await page.getByText('Od 4. Teraz wybierz „do”').waitFor(); await shot(page, '16c-zakres'); await whole(page); await tile('6').click(); assert.equal(await btn('Cel: Wyciskanie').innerText(), '4–6 pow.')
  await page.getByRole('button', { name: /^Serie A, main/ }).click(); await btn('Jedna wartość').or(tile('3')).last().click(); await page.getByRole('button', { name: 'Serie A, main: 3', exact: true }).waitFor(); await page.getByRole('button', { name: /^Przerwa A, main/ }).click(); await tile('150').click(); await page.getByRole('button', { name: 'Przerwa A, main: 150 s', exact: true }).waitFor()
  await page.locator('.it .o', { hasText: 'Wyciskanie' }).click(); await page.getByLabel('Uwaga').fill('pauza 2 s'); await shot(page, '16d-okno'); await btn('Gotowe').click(); await bench.filter({ hasText: 'pauza 2 s' }).filter({ hasText: '4–6 pow.' }).filter({ hasText: '80 kg' }).waitFor()
  await page.locator('.it .o', { hasText: 'Lazy man curl' }).click(); await btn('Zamień na inne ćwiczenie').click(); await page.getByLabel('Szukaj ćwiczenia').fill('chin ups'); await page.getByRole('button', { name: /^Chin ups\b/ }).first().click(); assert.match(await order(), /Chin ups/); assert.doesNotMatch(await order(), /Lazy man/)
  await btn('Cofnij').click(); assert.match(await order(), /Lazy man/)
  await ctx.close(); ({ ctx, page } = await launch('dark')); await page.locator('.it', { hasText: 'Wyciskanie' }).filter({ hasText: '4–6 pow.' }).filter({ hasText: '80 kg' }).waitFor(); assert.equal(await page.locator('.tipc').count(), 0); await shot(page, '17-plan-ciemny')
  await btn('Wróć').click(); await page.getByRole('button', { name: /#38.*Start/ }).waitFor(); await shot(page, '18-osoba'); await page.getByRole('button', { name: /#38.*Start/ }).click()
  await page.locator('.it .o', { hasText: 'Wyciskanie' }).click(); await page.getByText('cel 4–6 pow. · 80 kg').waitFor()
  // od zera, a pusty plan nie zostaje
  await btn('Wróć').click(); await page.locator('.row.big').click(); await btn('Zakończ').click(); await btn('Odrzuć trening').click(); await page.getByRole('button', { name: /Na pewno/ }).click(); await page.locator('.row:has(.av)').first().click()
  await btn('Ułóż trening').click(); await btn('Od zera').click(); assert.equal(await btn('Zacznij trening').isDisabled(), true); await btn('Wróć').click(); assert.equal(await page.getByText('#39').count(), 0)
  await page.getByRole('button', { name: /#36.*Start/ }).click()
  // plan: z treningu w historii, bez ciężarów i uwag, a potem u innej osoby
  await btn('Zakończ').click(); await btn('Odrzuć trening').click(); await page.getByRole('button', { name: /Na pewno/ }).click()
  await page.locator('.row:has(.av)').first().click(); await page.getByRole('button', { name: /serie:/ }).click(); await btn('Zrób z tego plan').click(); await page.getByLabel('Nazwa planu').fill('Klatka'); await shot(page, '19-zapisz-plan'); await btn('Zapisz plan').click(); await page.getByText('Zapisano w Planach: Klatka').waitFor()
  await btn('Zrób z tego plan').click(); await page.getByLabel('Nazwa planu').fill('klatka'); await page.getByText('Plan o tej nazwie już jest').waitFor(); assert.equal(await btn('Zapisz plan').isDisabled(), true); await btn('Zamknij').click()
  await btn('Wróć').click(); await btn('Wróć').click(); await btn('Plany').click(); await shot(page, '20-plany'); assert.equal(await page.locator('main .row').count(), 1); await page.getByRole('button', { name: /Klatka/ }).click(); await page.locator('.tipc', { hasText: 'szablon dla wszystkich' }).waitFor(); await btn('Rozumiem').click()
  const tpl = await page.locator('main').innerText(); assert.match(tpl, /Wyciskanie\n5 pow\./); assert.doesNotMatch(tpl, /\d (kg|lbs)|lekko bez bólu|ostatnio/); await shot(page, '21-plan')
  await page.locator('.it .o', { hasText: 'Wyciskanie' }).click(); assert.equal(await page.getByLabel(/^Ciężar/).count(), 0); await page.locator('.sheet').getByRole('button', { name: 'Gotowe' }).click(); await btn('Gotowe').click()
  await btn('Podopieczni').click(); await btn('+ Dodaj podopiecznego').click(); await page.getByLabel('Imię').fill('Ola'); await btn('Dodaj').click(); await btn('Ułóż trening').waitFor(); assert.equal(await page.getByRole('button', { name: /Start$/ }).count(), 0)
  await btn('Ułóż trening').click(); await shot(page, '22-z-planu'); await page.locator('.sheet').getByRole('button', { name: /Klatka/ }).click(); await page.getByText('Ola: trening').waitFor()
  // pojedyncze ćwiczenie: serie, przerwa, cel i ciężar w jednej ramce; przeciąganie do superserii, na jej początek i między części
  await btn('Usuń: Wyciskanie').click(); const one = page.locator('.box', { hasText: 'Single arm DB press' }), ola = await order(); assert.equal(await one.locator('.sup').count(), 0); assert.equal(await one.getByRole('button', { name: /^(Serie|Przerwa|Cel|Ciężar)/ }).count(), 4)
  await btn('Ciężar: Single arm DB press').click(); await page.getByLabel('Inna wartość').fill('12,5'); await btn('OK').click()
  await one.locator('.o').click(); await page.getByLabel('Uwaga').fill('łokieć blisko tułowia, pauza na dole'); await btn('Gotowe').click(); await one.getByText('łokieć blisko').waitFor(); await one.scrollIntoViewIfNeeded(); await shot(page, '22b-pojedyncze')
  assert.deepEqual(await tidy(), { wide: 0, small: [] }); await page.setViewportSize({ width: 320, height: 568 }); await one.scrollIntoViewIfNeeded(); assert.deepEqual(await tidy(), { wide: 0, small: [] }); await shot(page, '22c-320'); await page.setViewportSize(size)
  assert.equal(await drag('Single arm DB press', 'Cable flys', 3, '22d-do-superserii'), 'W superserii B'); assert.match(await order(), /Cable flys\|Single arm DB press\|/); await btn('Cofnij').click(); assert.equal(await order(), ola)
  assert.equal(await drag('Single arm DB press', 'Cable flys', -(await page.locator('main .it', { hasText: 'Cable flys' }).boundingBox()).height, null), 'W superserii B'); assert.match(await order(), /Single arm DB press\|Cable flys\|/); await btn('Cofnij').click(); assert.equal(await order(), ola)
  const firstPre = ola.split('|')[0]; assert.equal(await drag('Single arm DB press', firstPre, -150, null), 'Osobno'); assert.equal((await order()).split('|')[0], 'Single arm DB press'); await btn('Cofnij').click(); assert.equal(await order(), ola)
  await btn('Usuń: Single arm DB press').click(); await btn('Cofnij').click(); assert.equal(await order(), ola)
  // łączenie, wyjmowanie, część treningu, czas powtórzenia i zapis jako plan
  const item = page.locator('main .it .o', { hasText: 'Single arm DB press' }), boxes = await page.locator('.box').count()
  await item.click(); await btn('Połącz z poprzednim w superserię').click(); assert.equal(await page.locator('.box').count(), boxes - 1); await item.click(); await btn('Wyjmij z superserii').click(); assert.equal(await page.locator('.box').count(), boxes); await btn('Serie D, pre: 2').waitFor()
  await item.click(); await btn('main').click(); await btn('Serie A, main: 2').waitFor(); if (await page.locator('.sheet').count()) await btn('Gotowe').click(); assert.equal(await order(), ola)
  await btn('Czas powtórzenia: MB adductor squeeze').click(); await page.getByLabel('Inna wartość').fill('7'); await btn('OK').click(); assert.equal(await btn('Czas powtórzenia: MB adductor squeeze').innerText(), '7 s')
  await btn('Zapisz też jako plan').click(); await page.getByLabel('Nazwa planu').waitFor(); await btn('Zamknij').click()
  await page.getByLabel('Opis').fill('Klatka Oli'); assert.doesNotMatch(await page.locator('main').innerText(), /Wyciskanie/); await btn('Wróć').click(); await page.getByRole('button', { name: /Klatka Oli.*Start$/ }).waitFor(); await btn('Wróć').click()
  await btn('Plany').click(); await page.getByRole('button', { name: /Klatka/ }).click(); assert.equal(await page.locator('main').innerText(), tpl); await btn('Wróć').click()
  await btn('+ Nowy plan').click(); await page.getByLabel('Nazwa planu').fill('Plecy'); await btn('Dalej').click(); await page.getByText('Dodaj pierwsze ćwiczenie').waitFor(); await btn('+ Ćwiczenie').click(); const pickRow = (n) => page.locator('.sheet .list .row').nth(n)
  // kilka ćwiczeń naraz: okno zostaje, a formularz nowego ćwiczenia nie gubi zaznaczenia
  const third = await pickRow(2).locator('b').innerText(); await pickRow(2).click(); await pickRow(0).click(); await pickRow(4).click(); await btn('Dodaj wybrane: 3').waitFor(); await shot(page, '19b-kilka'); await pickRow(4).click(); await btn('Dodaj wybrane: 2').waitFor()
  await page.getByLabel('Szukaj ćwiczenia').fill('Zupełnie nowe'); await btn('+ Nowe: Zupełnie nowe').click(); await btn('Zamknij').click(); await btn('Dodaj wybrane: 2').click(); assert.equal(await page.locator('.sheet').count(), 0)
  assert.equal(await page.locator('main .it').count(), 2); assert.match(await page.locator('main .it').first().innerText(), new RegExp(third.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await btn('Cofnij').click(); await page.locator('main .it').first().waitFor({ state: 'detached' }); await btn('+ Ćwiczenie').click(); await pickRow(0).click(); await btn('Dodaj wybrane: 1').click(); await page.locator('main .it').first().waitFor()
  await btn('Gotowe').click(); assert.equal(await page.locator('main .row').count(), 2)
  await btn('Podopieczni').click(); await page.locator('.row:has(.av)', { hasText: 'Michał' }).click(); await page.getByRole('button', { name: /#36.*Start/ }).waitFor(); assert.equal(await page.getByText('Klatka Oli').count(), 0); await page.getByRole('button', { name: /#36.*Start/ }).click()
  // ćwiczenie na czas bez stopera
  await page.getByRole('button', { name: 'Zakończ' }).click(); await page.getByRole('button', { name: 'Odrzuć trening' }).click(); await page.getByRole('button', { name: /Na pewno/ }).click()
  await page.getByRole('button', { name: 'Ćwiczenia', exact: true }).click(); await page.getByLabel('Szukaj ćwiczenia').fill('side lying hip ir'); await page.getByRole('button', { name: /^Side lying hip IR/ }).first().click()
  await page.getByRole('button', { name: 'Bez stopera' }).click(); await shot(page, '13-bez-stopera'); await page.getByRole('button', { name: 'Zapisz', exact: true }).click()
  await page.getByRole('button', { name: 'Podopieczni', exact: true }).click(); await page.locator('.row:has(.av)').first().click(); await page.getByRole('button', { name: /#36.*Start/ }).click()
  await page.locator('.now', { hasText: 'Side lying hip IR' }).waitFor(); assert.equal(await page.getByRole('button', { name: 'Włącz stoper' }).count(), 0)
  // nic nie wystaje poza ekran
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('main')].some((m) => m.scrollWidth > m.clientWidth)), false)
  assert.deepEqual(errors, []); await ctx.close(); console.log('OK: cały trening przeszedł')
} finally { try { process.kill(-server.pid) } catch { console.error("serwer testowy zniknął wcześniej") } }
