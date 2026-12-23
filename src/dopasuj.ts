/* Rozpoznawanie tych samych ćwiczeń zapisanych na różne sposoby. Czysty kod: bez ekranu, sieci i danych aplikacji.
 *
 * Jak używać (np. przy imporcie notatek):
 *   const m = new Matcher(entries)            // entries: ćwiczenia z bazy: { id, name, aliases?, measure?, weight?, … }
 *   m.find('SL chair iso hold')               // trafienia od najlepszego; [0]?.verdict === 'same' znaczy: to samo ćwiczenie
 *   m.add({ id, name })                       // nowe ćwiczenie od razu widać w następnych wyszukiwaniach
 *   compare('BB bench press', 'Barbell bench press') // { verdict: 'same', reason, … }
 *
 * Co znaczy verdict:
 *   same      pewne, można połączyć bez pytania: różni się tylko zapis (skrót, polska nazwa, liczba mnoga, kolejność słów)
 *   likely    prawdopodobne, ZAWSZE do potwierdzenia: literówka, drobne słowo, niejasna kolejność albo inny sposób zapisu wyniku
 *   variant   ten sam ruch w innej wersji (siedząc / stojąc, hantle / sztanga, izometria…): wyniki osobno
 *   different inne ćwiczenie
 * separate: true znaczy, że sposób zapisu wyniku jest inny (np. powtórzenia i czas), więc wyników nie wolno wkładać do jednego szeregu.
 * Porównuje tyle, ile wie: bez measure, weight, unit i perSide patrzy na same nazwy. Import powinien je podać, jeśli je zna. */
import type { Measure, WeightKind } from './types'

export interface Named { name: string; aliases?: string[]; measure?: Measure; weight?: WeightKind; unit?: 'kg' | 'lbs'; perSide?: boolean }
export type Verdict = 'same' | 'likely' | 'variant' | 'different'
/** score 0–1 służy tylko do kolejności. diff: cechy, którymi nazwy się różnią, po polsku. */
export interface Match { verdict: Verdict; reason: string; score: number; diff: string[]; separate: boolean }
/** Nazwa rozłożona na części. core: ruch. attrs: cechy wersji, po rodzajach. minor: drobne słowa. seq: kolejność. typos: poprawione literówki. ordered: kolejność słów ma znaczenie. */
export interface Parsed { core: string[]; attrs: Record<string, string[]>; minor: string[]; seq: string[]; typos: [string, string][]; ordered: boolean; key: string }

/* Słownik. Po lewej postać wspólna (słowa rozdzielone spacją), po prawej inne zapisy. Liczba mnoga, wielkość liter,
 * polskie znaki i słowa „na”, „w”, „on”, „in” nie mają znaczenia, więc ich tu nie ma. Dłuższe wyrażenie wygrywa z krótszym. */
const ATTRS: Record<string, [string, string][]> = {
  limb: [
    ['sl', 'single leg, one leg, one legged, single legged, 1 leg, jednonoz, jednej nodze, jedna noga, jednej nogi'],
    ['sa', 'single arm, one arm, one armed, 1 arm, single hand, one hand, jednoracz, jedna reka, jednej rece'],
    ['alternating', 'alt, alternate, alternated, naprzemienne, naprzemiennie, naprzemienny, naprzemienna'], ['single', ''],
  ],
  gear: [
    ['db', 'dumbbell, dumbell, dumbel, dumbbel, hantel, hantle, hantli, hantlami, hantlach, sztangielki, sztangielek, sztangielkami'],
    ['bb', 'barbell, barbbell, barbel, sztanga, sztangi, sztange'], ['ez', 'ez bar, ezbar, sztanga lamana, lamana sztanga, gryf lamany'],
    ['trapbar', 'trap bar, hex bar, hexbar, sztanga trapezowa, gryf trapezowy'], ['kb', 'kettlebell, kettle bell, kettle, kettel, kettlem'],
    ['mb', 'medball, med ball, medicine ball, pilka lekarska, pilki lekarskiej'],
    ['cable', 'brama, bramie, bramy, brame, wyciag, wyciagu, wyciagiem, linka wyciagu, linki wyciagu'], ['band', 'banded, band resisted, resistance band, guma, gumy, gume, gumie'], ['miniband', 'mini band'],
    ['machine', 'maszyna, maszynie, maszyny'], ['smith', 'smith machine, suwnica smitha, suwnicy smitha, maszyna smitha, maszynie smitha'],
    ['landmine', 'land mine, polsztanga'], ['trx', ''], ['ring', 'kolka gimnastyczne, kolkach gimnastycznych'], ['plate', 'talerz, talerze, talerzem, talerza'],
    ['swissball', 'swiss ball, stability ball, gym ball, fitball, pilka gimnastyczna, pilce gimnastycznej'], ['bodyweight', 'bw, body weight, masa ciala, wlasna masa ciala'], ['rope', 'lina'],
  ],
  pose: [
    ['seated', 'sitting, siedzac, siedzaco, siadzie, siedzacy, siedzaca, siedzace'], ['standing', 'stojac, stojaco, stojacy, stojaca, stojace, staniu'], ['lying', 'laying, lezac, lezaco, lezeniu, lezacy, lezaca'],
    ['sidelying', 'side lying, side laying, lezac boku, lezeniu bokiem, lezeniu boku, bokiem lezac'], ['prone', 'lying prone, prone lying, lezac brzuchu, lezeniu brzuchu, lezeniu przodem'], ['supine', 'lying supine, supine lying, lezac plecach, lezeniu plecach, lezeniu tylem'],
    ['incline', 'skos dodatni, skosie dodatnim, lawce skosnej dodatniej, dodatni, dodatnim'], ['decline', 'skos ujemny, skosie ujemnym, ujemny, ujemnym'], ['skos', 'skosie, skosna, skosnej'], ['flat', 'plaska, plaskiej, pozioma, poziomej'],
    ['kneeling', 'kleczac, kleku'], ['hk', 'half kneeling, half kneel, half knee, 1/2 kneeling, polkleczac, polkleku, polklek'], ['bentover', 'bent over, opad, opadzie tulowia, opadzie'],
    ['chestsupported', 'chest supported, chest support'], ['splitstance', 'split stance'], ['kickstand', 'b stance, bstance'], ['staggered', 'staggered stance'], ['squatted', ''], ['widestance', 'wide stance'], ['narrowstance', 'narrow stance, close stance'],
    ['heelelevated', 'heel elevated, heel elevation'], ['toeelevated', 'toe elevated'], ['frontfootelevated', 'front foot elevated, ffe'], ['rearfootelevated', 'rear foot elevated, back foot elevated, rfe'], ['elevated', ''],
    ['overhead', 'over head, nad glowa'], ['frontrack', 'front rack, front rack load'],
  ],
  work: [
    ['iso', 'iso hold, isohold, isometric, isometric hold, izometria, izometrycznie, izometryczny, izometryczna, izometryczne'], ['hold', 'trzymanie, przytrzymanie'], ['overcoming', ''],
    ['ecc', 'eccentric, ecentric, excentric, negative, negatywy, negatyw, negatywne, negatywna, ekscentryka, ekscentrycznie, ekscentryczny, ekscentryczne, ekscentryczna'], ['con', 'concentric, koncentryka, koncentrycznie'],
    ['slowecc', 'slow ecc, slow eccentric, slow negative, wolna ekscentryka'], ['fastecc', 'fast ecc, fast eccentric, szybka ekscentryka'], ['slow', 'wolno, wolne, powoli'], ['fast', 'szybko, szybkie'],
    ['tempo', ''], ['pause', 'paused, pauza, pauzy, zatrzymanie, zatrzymaniem'], ['explosive', 'eksplozywnie, eksplozywny, eksplozywne'], ['plyo', 'plyometric, plyometryczne, plyometrycznie'], ['deficit', 'deficyt, deficycie'], ['pulse', ''],
  ],
  grip: [
    ['widegrip', 'wide grip, szeroki chwyt, szerokim chwytem'], ['narrowgrip', 'narrow grip, close grip, waski chwyt, waskim chwytem'], ['neutralgrip', 'neutral grip, chwyt neutralny, chwytem neutralnym, hammer grip, chwyt mlotkowy, chwytem mlotkowym'],
    ['underhand', 'underhand grip, supinated, supinated grip, reverse grip, podchwyt, podchwytem'], ['overhandgrip', 'overhand, overhand grip, pronated, pronated grip, nachwyt, nachwytem'], ['mixedgrip', 'mixed grip'],
    ['wideelbows', 'wide elbow, elbow wide, szerokie lokcie, szeroko lokcie'], ['narrowelbows', 'narrow elbow'], ['wide', 'szeroki, szerokie, szeroko'], ['narrow', 'close, waski, waskie, wasko'], ['neutral', 'neutralny, neutralnie'],
  ],
  lever: [
    ['longlever', 'long lever, dluga dzwignia, dlugiej dzwigni'], ['shortlever', 'short lever, krotka dzwignia, krotkiej dzwigni'], ['bentknee', 'bent knee, bent leg, ugiete kolano, ugietym kolanie, ugiete kolana'],
    ['straightleg', 'straight leg, straight knee, proste nogi, prostych nogach, prosta noga'], ['straightarm', 'straight arm, proste rece, prostych rekach, prostych ramionach'], ['bentarm', 'bent arm'], ['stiffleg', 'stiff leg, stiff legged, stifflegged'],
  ],
  side: [['left', 'lewa, lewy, lewe, lewej'], ['right', 'prawa, prawy, prawe, prawej'], ['contralateral', 'contra lateral, kontralateralnie'], ['ipsilateral', 'ipsi lateral, ipsilateralnie']],
  load: [['weighted', 'loaded, obciazeniem, dociazeniem, ciezarem'], ['assisted', 'asysta, odciazeniem, wspomagane, wspomagany'], ['unloaded', 'unweighted, bez ciezaru, bez obciazenia, no weight']],
  range: [['deep', 'gleboki, glebokie, gleboko'], ['half', 'polowa, polowy'], ['partial', 'czesciowy, czesciowe'], ['fullrom', 'full rom, full range, pelny zakres'], ['high', 'wysoko, wysoki, gorny, gornego, gorne, gornym'], ['low', 'nisko, niski, dolny, dolnego, dolne, dolnym'], ['medium', '']],
  turn: [['ir', 'internal rotation, internally rotated, ir rotated, rotacja wewnetrzna, rotacji wewnetrznej'], ['er', 'external rotation, externally rotated, er rotated, rotacja zewnetrzna, rotacji zewnetrznej'], ['rotated', '']],
}
const CORE: [string, string][] = [
  ['bench press', 'wyciskanie lezac, wyciskanie lawce plaskiej, wyciskanie plaskiej lawce, wyciskanie lawce poziomej, benchpress'], ['bb bench press', 'wyciskanie sztangi lezac'], ['db bench press', 'wyciskanie hantli lezac'], ['press', 'wyciskanie, wyciskania'],
  ['overhead press', 'ohp, wyciskanie nad glowe'], ['frenchpress', 'french press, wyciskanie francuskie, francuskie wyciskanie'], ['pushpress', 'push press'], ['legpress', 'leg press, wyciskanie nogami, wyciskanie suwnicy, wyciskanie suwnica'],
  ['sl legpress', 'single leg press'], ['legcurl', 'leg curl, uginanie nog, uginanie nogi'], ['sl legcurl', 'single leg curl'], ['legextension', 'leg extension, prostowanie nog, prostowanie nogi, wyprosty nog'], ['sl legextension', 'single leg extension'],
  ['legraise', 'leg raise, unoszenie nog, wznosy nog, wznos nog'], ['sl legraise', 'single leg raise'], ['pushup', 'push up, press up, pompka, pompki, pompek'], ['pullup', 'pull up, podciaganie, podciaganie drazku'], ['chinup', 'chin up, podciaganie podchwytem, podciaganie drazku podchwytem'],
  ['pushdown', 'push down'], ['pulldown', 'pull down, sciaganie drazka, sciaganie drazka wyciagu gornego'], ['stepup', 'step up'], ['situp', 'sit up'], ['deadbug', 'dead bug'], ['dip', 'dipy, pompki poreczach'],
  ['row', 'rowing, wioslowanie, wioslowania'], ['rowerek', 'rower stacjonarny, stationary bike'], ['curl', 'uginanie, uginanie ramion, uginania ramion'], ['hammer curl', 'uginanie mlotkowe, uginanie ramion mlotkowe, uginanie ramion chwytem mlotkowym, uginanie mlotkowo'], ['hammer', 'mlotkowe, mlotkowo'],
  ['bicep', 'biceps, dwuglowy, dwuglowego'], ['tricep', 'triceps, trojglowy, trojglowego'], ['extension', 'ext, wyprost, wyprosty, prostowanie'], ['tricep extension', 'prostowanie ramion, wyprosty ramion'], ['squat', 'przysiad, przysiady, przysiadu'], ['splitsquat', 'split squat, przysiad wykroczny, przysiady wykroczne'],
  ['bulgarian splitsquat', 'bulgarian split squat, bulgarian squat, bss, przysiad bulgarski, przysiady bulgarskie'], ['rearfootelevated splitsquat', 'rfess'], ['lunge', 'wykrok, wykroki, wykrokow'], ['reverse lunge', 'zakrok, zakroki, wykroki tyl'], ['walking lunge', 'wykroki chodzone, wykroki chodzie'],
  ['deadlift', 'dead lift, dl, martwy ciag, martwego ciagu, martwe ciagi'], ['rdl', 'romanian deadlift, romanian dl, rumunski martwy ciag, martwy ciag rumunski'], ['hipthrust', 'hip thrust, wypychanie bioder'], ['hiphinge', 'hip hinge'], ['glutebridge', 'glute bridge, mostek biodrowy, mostek posladkowy'],
  ['calfraise', 'calf raise, wspiecia palce, wspiecie palce, wspiecia lydek, wspiecia lydki'], ['lateralraise', 'lateral raise, side raise, lat raise, side lateral raise, wznosy bokiem, wznosy ramion bokiem, unoszenie ramion bokiem, wznosy bok, wznos bokiem'], ['frontraise', 'front raise, wznosy przodem, wznosy ramion przodem, unoszenie ramion przodem, wznosy przod'],
  ['raise', 'wznos, wznosy, unoszenie'], ['fly', 'flye, rozpietka, rozpietki, rozpietek'], ['reversefly', 'reverse fly, rear delt fly, odwrotne rozpietki, rozpietki odwrotne'], ['facepull', 'face pull'], ['skullcrusher', 'skull crusher, skull'], ['shrug', 'szrugsy, szrugs'],
  ['plank', 'deska, deski, desce'], ['sideplank', 'side plank, deska bokiem, deska boczna, deska boku, plank bokiem, plank boku, plank boczny'], ['sidebend', 'side bend, sklon boczny, sklony boczne, sklony bokiem, sklony bok'], ['hollowbody', 'hollow body'], ['deadhang', 'dead hang'], ['farmer walk', 'spacer farmera, farmer carry'],
  ['goodmorning', 'good morning'], ['copenhagen', 'copenhaga, kopenhaska'], ['adduction', 'przywodzenie, przywodzenia'], ['abduction', 'odwodzenie, odwodzenia'], ['adductor', 'przywodziciel, przywodziciele'], ['rotation', 'rotational, rotacja, rotacje, rotacji'],
  ['jump', 'skok, skoki, skokow'], ['throw', 'rzut, rzuty'], ['walk', 'spacer, chodzenie'], ['stretch', 'stretching, rozciaganie'], ['box', 'boxa, boxie, boksie, skrzynia, skrzyni, skrzynie'], ['bench', 'lawka, lawce, lawke, lawki'], ['step', 'stepie, stepa, step upa'], ['downward dog', 'down dog, pies z glowa dole, pies glowa dole'], ['wall', 'sciana, scianie, sciane'], ['hip', 'biodro, biodra, bioder'], ['knee', 'kolano, kolana'], ['arm', 'ramiona, ramion'],
  ['glute', 'posladek, posladki, posladkow'], ['calf', 'lydka, lydki, lydek'], ['chest', 'klatka, klatki'], ['shoulder', 'bark, barki, barkow'], ['back', 'plecy, plecow'], ['place', 'miejscu'], ['wristcurl', 'wrist curl, uginanie nadgarstkow, uginanie nadgarstka'], ['foamroller', 'foam roller, roller, foam rolling'],
]
/** Drobne słowa zmieniające sens tylko trochę: sama taka różnica to najwyżej „prawdopodobne”. */
const MINOR: [string, string][] = [['to', 'into, do'], ['from', 'off, z, ze'], ['over', 'nad'], ['under', 'pod'], ['behind', 'za'], ['between', 'miedzy, pomiedzy'], ['against', 'o'], ['only', 'tylko, sam, same'], ['without', 'bez, no'], ['grip', 'chwyt, chwytem'], ['plus', ''], ['then', 'potem'], ['sec', 'sek, sekund, sekundy, second'], ['style', ''], ['exercise', 'cwiczenie']]
/** Słowa bez znaczenia. */
const SKIP = new Set('the a an of in on na w we at s'.split(' '))
/** Łączniki: „with” i „and” znikają, ale kolejność przestaje wtedy być dowolna. */
const JOIN = new Set('with and i oraz to from then plus'.split(' ')), DROP = new Set('with and i oraz'.split(' '))
/** Jedna nazwa, dwa ruchy: „seated row standing press” to nie „standing row seated press”. */
const HEADS = new Set('press frenchpress pushpress legpress legcurl legextension legraise pushup pullup chinup pushdown pulldown stepup situp deadbug dip row curl extension squat splitsquat lunge deadlift rdl hipthrust hiphinge glutebridge calfraise lateralraise frontraise raise fly reversefly facepull skullcrusher shrug plank sideplank sidebend jump throw slam clean snatch jerk swing thruster rotation walk leap pass catch drop stretch adduction abduction bridge kickback pullover wristcurl hop bound lift chop reach'.split(' '))
/** Gdy oba słowa z pary są w jednej nazwie, kolejność decyduje, czego dotyczą. */
const OPPOSITE = 'left right,front back,front rear,slow fast,slowecc fast,fastecc slow,wide narrow,high low,straight bent,ir er,sl sa,deep half,up down,upper lower,inner outer'.split(',').map((x) => x.split(' ') as [string, string])
/** Słowo domyślne przy danym ruchu: „hammer curl” to „hammer biceps curl”. Sama taka różnica to najwyżej „prawdopodobne”. */
const IMPLIED: [string, (core: string[]) => boolean][] = [
  ['bicep', (c) => c.includes('curl') && !c.includes('hamstring')], ['tricep', (c) => c.some((x) => x === 'pushdown' || x === 'frenchpress' || x === 'skullcrusher')], ['lat', (c) => c.includes('pulldown')],
  ['chest', (c) => c.includes('fly')], ['shoulder', (c) => c.includes('lateralraise')], ['glute', (c) => c.includes('hipthrust')], ['hamstring', (c) => c.includes('nordic')], ['plank', (c) => c.includes('copenhagen') && !c.includes('adduction')],
]
/** Znane słowa spoza słownika. Literówka nie może trafić w inne prawdziwe słowo (adduction i abduction to dwa ruchy). */
const WORDS = `airplane ankle archer arnold australian backward ball barefoot bayesian bear bird body bottom bound bounce breath bridge bulgarian burpee butterfly carry catch chop chopper circle clamshell clean cmj concentration cossack crab crawl cross crossover crunch cuban curtsy deep delt depth diagonal diamond dog donkey double down downward dragon drag drop
elbow external facing femur finger flag flex flexion flexor flow foot forearm forward frog front full gastroc glide goblet ground groiner hack half hamstring hand handstand hang head heel high hinge hollow hook hop inchworm inner internal inverted inward jack jefferson jerk katana kick kickback kneel lateral lazy leap lean leg lift lizard lower machine march middle military monster mountain muscle neck
nordic oblique opener outer outward pallof pass peroneal pendlay pigeon pike pin pistol plank point preacher prayer pullover pull punch push rack reach rear rebound renegade reverse rocking roll rollout rotator run scapula scissor shin shoulder shrimp side sidestep sissy sit skater skate skip slam slide sling slouch slider sled snatch soleus spanish sphinx spider spine spiral split
squeeze stability stance star stick stiff stomp stride sumo superman suitcase swing swimmer switch tall tate tap thigh thoracic thread throw thruster tibia tibialis toe torso torsion touch tuck twist turkish upper upright upward vertical horizontal wood woodchop wrist zercher zottman stir pot bamboo ergometr brzuch lokiec nadgarstek stopa palce drill twister glider planche plane stair tread treadmill resisted assisted resistance seconds upa skos`.split(/\s+/)

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l')
const IRREGULAR: Record<string, string> = { calves: 'calf', flies: 'fly', flys: 'fly', flyes: 'fly', flye: 'fly', feet: 'foot', ups: 'up', dbs: 'db', kbs: 'kb', mbs: 'mb', bbs: 'bb' }
function singular(w: string): string {
  if (IRREGULAR[w]) return IRREGULAR[w]
  if (w.length < 4 || !w.endsWith('s') || /(ss|us|is)$/.test(w)) return w
  return w.slice(0, /(ss|ch|sh|x)es$/.test(w) ? -2 : -1)
}
/** Słowa nazwy. Liczby zostają w całości: 90/90, 2:1, 3131, 2F1B. */
const split = (s: string) => (fold(s).match(/[a-z0-9]+(?:[.,:/][0-9]+)*/g) ?? []).map((w) => (/\d/.test(w) ? w.replace(',', '.') : singular(w)))

const PHRASES = new Map<string, string[]>(), SLOT = new Map<string, string>(), FORMS = new Map<string, string[]>(), SMALL = new Set<string>(), VOCAB = new Set<string>()
let longest = 1
{
  const add = (to: string, forms: string) => {
    const out = to.split(' ')
    for (const f of [to, ...forms.split(',')].map((x) => split(x).filter((w) => !SKIP.has(w))).filter((x) => x.length)) {
      const k = f.join(' ')
      if (!PHRASES.has(k)) PHRASES.set(k, out)
      longest = Math.max(longest, f.length); f.forEach((w) => { if (!/\d/.test(w)) VOCAB.add(w) })
      if (out.length === 1) FORMS.set(to, [...(FORMS.get(to) ?? []), k])
    }
  }
  for (const [slot, list] of Object.entries(ATTRS)) for (const [to, forms] of list) { SLOT.set(to, slot); add(to, forms) }
  for (const [to, forms] of MINOR) { SMALL.add(to); add(to, forms) }
  for (const [to, forms] of CORE) add(to, forms)
  // Jeden hantel to nie dwa: „z hantlem” i „z hantlami” różnią się ciężarem.
  for (const f of ['hantlem', 'hantla', 'sztangielka', 'one dumbbell', 'single dumbbell', 'one db', 'single db', 'jednym hantlem', 'jeden hantel']) if (!PHRASES.has(f)) PHRASES.set(f, ['db', '1'])
  for (const w of WORDS) VOCAB.add(singular(w))
}

/** Odległość między słowami; zamiana sąsiednich liter liczy się jako jedna pomyłka. Powyżej max zwraca max + 1. */
export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let p2: number[] = [], p = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const r = [i]
    let low = i
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(p[j]! + 1, r[j - 1]! + 1, p[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2]! + 1)
      r.push(v); low = Math.min(low, v)
    }
    if (low > max) return max + 1
    p2 = p; p = r
  }
  return Math.min(p[b.length]!, max + 1)
}
const slack = (w: string) => (w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0)
const fixes = new Map<string, string | null>()
/** Znane słowo, z którego mogła powstać ta literówka. Gdy pasuje kilka równie blisko, nie zgadujemy. */
function fix(w: string): string | null {
  const had = fixes.get(w)
  if (had !== undefined) return had
  const max = slack(w)
  let best = max + 1, hit: string | null = null
  if (max) for (const v of VOCAB) {
    if (v.length < 4) continue
    const d = distance(w, v, max)
    if (d > max) continue
    if (d < best) { best = d; hit = v } else if (d === best) hit = null
  }
  if (fixes.size > 20000) fixes.clear()
  fixes.set(w, hit)
  return hit
}

const parsedNames = new Map<string, Parsed>()
/** Rozkłada nazwę na ruch i cechy. Wynik jest pamiętany, bo te same nazwy wracają. */
export function parse(name: string): Parsed {
  const had = parsedNames.get(name)
  if (had) return had
  const typos: [string, string][] = []
  const words = split(name).filter((w) => !SKIP.has(w)).map((w) => {
    if (/\d/.test(w) || VOCAB.has(w) || PHRASES.has(w) || JOIN.has(w)) return w
    const f = fix(w)
    if (f) typos.push([w, f])
    return f ?? w
  })
  const seq: string[] = []
  for (let i = 0; i < words.length;) {
    // „SL leg press” to „leg press” na jednej nodze, a w „SL leg chair” słowo leg jest zbędne.
    if (i && (words[i - 1] === 'sl' && words[i] === 'leg' || words[i - 1] === 'sa' && words[i] === 'arm') && !PHRASES.has(`${words[i]} ${words[i + 1]}`)) { i++; continue }
    let n = Math.min(longest, words.length - i), hit: string[] | undefined
    for (; n > 0; n--) if ((hit = PHRASES.get(words.slice(i, i + n).join(' ')))) break
    if (hit) { seq.push(...hit); i += n } else seq.push(words[i++]!)
  }
  // „Z hantlami” znaczy to samo co „hantle”. „Z boxa” to już skąd.
  const byGear = (w: string, i: number) => (w === 'from' || w === 'with') && SLOT.get(seq[i + 1] ?? '') === 'gear'
  const list = seq.filter((w, i) => !DROP.has(w) && !byGear(w, i))
  const core: string[] = [], minor: string[] = [], attrs: Record<string, string[]> = {}, nums = list.filter((w) => /\d/.test(w)).length
  list.forEach((w, i) => {
    const slot = /\d/.test(w) ? 'num' : SLOT.get(w)
    // Przy kilku liczbach ważne, czego dotyczą: „3 low 1 medium” to nie „1 low 3 medium”.
    if (slot === 'num') (attrs.num ??= []).push(nums > 1 ? `${w} ${list[i + 1] ?? ''}`.trim() : w)
    else if (slot) { if (!attrs[slot]?.includes(w)) (attrs[slot] ??= []).push(w) }
    else (SMALL.has(w) ? minor : core).push(w)
  })
  core.sort(); minor.sort(); Object.values(attrs).forEach((x) => x.sort())
  const has = new Set(list)
  const ordered = seq.some((w, i) => JOIN.has(w) && !byGear(w, i)) || core.filter((x) => HEADS.has(x)).length > 1 || nums > 1 || OPPOSITE.some(([a, b]) => has.has(a) && has.has(b))
  const key = [core.join(' '), Object.keys(attrs).sort().map((k) => attrs[k]!.join('+')).join(' '), minor.join(' ')].join('|')
  const out: Parsed = { core, attrs, minor, seq: list, typos, ordered, key: list.length ? key : `?${fold(name).trim()}` }
  if (parsedNames.size > 20000) parsedNames.clear()
  parsedNames.set(name, out)
  return out
}
/** Odcisk nazwy. Równe odciski to zwykle to samo ćwiczenie, ale decyzję podejmuje compare: sprawdza też kolejność i literówki. */
export const fingerprint = (name: string) => parse(name).key

/* ---- opis po polsku ---- */
const LABEL: Record<string, string> = {
  sl: 'na jednej nodze', sa: 'jednorącz', alternating: 'naprzemiennie', db: 'hantle', bb: 'sztanga', ez: 'sztanga łamana', trapbar: 'trap bar', kb: 'kettlebell', mb: 'piłka lekarska', cable: 'wyciąg', band: 'guma', machine: 'maszyna', smith: 'maszyna Smitha', plate: 'talerz', bodyweight: 'masa ciała', rope: 'lina', ring: 'kółka',
  seated: 'siedząc', standing: 'stojąc', lying: 'leżąc', sidelying: 'leżąc na boku', prone: 'na brzuchu', supine: 'na plecach', incline: 'skos dodatni', decline: 'skos ujemny', flat: 'płaska ławka', kneeling: 'klęcząc', hk: 'w półklęku', bentover: 'w opadzie', chestsupported: 'z podparciem klatki', overhead: 'nad głową', elevated: 'na podwyższeniu',
  iso: 'izometria', ecc: 'ekscentryka', con: 'koncentryka', slowecc: 'wolna ekscentryka', fastecc: 'szybka ekscentryka', slow: 'wolno', fast: 'szybko', pause: 'pauza', hold: 'przytrzymanie', widegrip: 'szeroki chwyt', narrowgrip: 'wąski chwyt', neutralgrip: 'chwyt neutralny', underhand: 'podchwyt', overhandgrip: 'nachwyt', wideelbows: 'szerokie łokcie',
  longlever: 'długa dźwignia', shortlever: 'krótka dźwignia', bentknee: 'ugięte kolano', straightleg: 'prosta noga', straightarm: 'proste ręce', stiffleg: 'sztywne nogi', left: 'lewa strona', right: 'prawa strona', contralateral: 'ciężar po przeciwnej stronie', ipsilateral: 'ciężar po tej samej stronie', weighted: 'z obciążeniem', assisted: 'z odciążeniem', unloaded: 'bez ciężaru', deep: 'głęboko', half: 'połowa zakresu', ir: 'rotacja wewnętrzna', er: 'rotacja zewnętrzna',
  splitstance: 'split stance', frontfootelevated: 'przednia noga wyżej', rearfootelevated: 'tylna noga wyżej', heelelevated: 'pięty wyżej', frontrack: 'front rack',
}
const label = (w: string) => LABEL[w] ?? w
/** Czego jest za dużo po każdej stronie, z powtórzeniami. */
function extra(a: string[], b: string[]): [string[], string[]] {
  const left = [...b], x = a.filter((w) => { const i = left.indexOf(w); if (i < 0) return true; left.splice(i, 1); return false })
  return [x, left]
}
const typo = (a: string, b: string) => {
  if (VOCAB.has(a) && VOCAB.has(b)) return false
  const s = Math.min(slack(a), slack(b))
  return s > 0 && distance(a, b, s) <= s
}
const KIND = { measure: { reps: 'powtórzenia', time: 'czas', repsTime: 'powtórzenia × czas', distance: 'dystans' }, weight: { none: 'bez ciężaru', total: 'ciężar łączny', perHand: 'ciężar na rękę', added: 'ciężar dodatkowy' } }
/** Różnice w zapisie wyniku. Nieznane pole (import bez ustawień) nie jest różnicą. Pusta lista: wyniki można porównywać. */
export function recording(a: Omit<Named, 'name'>, b: Omit<Named, 'name'>): string[] {
  const out: string[] = []
  if (a.measure && b.measure && a.measure !== b.measure) out.push(`${KIND.measure[a.measure]} / ${KIND.measure[b.measure]}`)
  if (a.weight && b.weight && a.weight !== b.weight) out.push(`${KIND.weight[a.weight]} / ${KIND.weight[b.weight]}`)
  if (a.unit && b.unit && a.unit !== b.unit) out.push(`${a.unit} / ${b.unit}`)
  if (a.perSide !== undefined && b.perSide !== undefined && a.perSide !== b.perSide) out.push(a.perSide ? 'na stronę / razem' : 'razem / na stronę')
  return out
}

type Names = Omit<Match, 'separate'>
const RANK: Record<Verdict, number> = { same: 3, likely: 2, variant: 1, different: 0 }
function compareNames(x: string, y: string): Names {
  const a = parse(x), b = parse(y), none: Names = { verdict: 'different', reason: 'Inne ćwiczenia', score: 0, diff: [] }
  // Pusta nazwa albo same znaki: nic o niej nie wiadomo.
  if (!a.seq.length || !b.seq.length) return none
  if (a.key === b.key && split(x).join(' ') === split(y).join(' ')) return { verdict: 'same', reason: 'Ta sama nazwa', score: 1, diff: [] }
  const guess = [...a.typos, ...b.typos], order = (a.ordered || b.ordered) && a.seq.join(' ') !== b.seq.join(' ')
  const typoText = (t: [string, string][]) => `Wygląda na literówkę: ${t.map(([p, q]) => `${p} / ${q}`).join(', ')}`
  if (a.key === b.key) {
    if (guess.length) return { verdict: 'likely', reason: typoText(guess), score: 0.95, diff: [] }
    if (order) return { verdict: 'likely', reason: 'Te same słowa w innej kolejności', score: 0.9, diff: [] }
    return { verdict: 'same', reason: 'Ta sama nazwa, inny zapis', score: 1, diff: [] }
  }
  // Ruch: najpierw odkładamy słowa domyślne, potem szukamy literówek w tym, co zostało.
  const all = [...a.core, ...b.core], implied = (w: string) => IMPLIED.some(([v, on]) => v === w && on(all))
  let [p, q] = extra(a.core, b.core)
  const common = a.core.length - p.length, soft = [...p, ...q].filter(implied)
  p = p.filter((w) => !implied(w)); q = q.filter((w) => !implied(w))
  const pairs: [string, string][] = []
  p = p.filter((w) => { const i = q.findIndex((v) => typo(w, v)); if (i < 0) return true; pairs.push([w, q[i]!]); q.splice(i, 1); return false })
  const shared = common + pairs.length, odd = [...p, ...q]
  if (!shared) return none
  // Cechy: sprzeczne (siedząc / stojąc) i podane tylko w jednej nazwie.
  const diff: string[] = [], one: string[] = []
  let clash = 0, lack = 0
  for (const s of new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])) {
    const [m, n] = extra(a.attrs[s] ?? [], b.attrs[s] ?? [])
    if (!m.length && !n.length) continue
    if (m.length && n.length) { clash++; diff.push(`${m.map(label).join(', ')} / ${n.map(label).join(', ')}`) } else { lack++; one.push(...[...m, ...n].map(label)) }
  }
  const small = extra(a.minor, b.minor).flat(), typos = [...guess, ...pairs]
  if (!odd.length && !clash && !lack) {
    const why = typos.length ? typoText(typos) : soft.length ? `Tylko w jednej nazwie: ${soft.join(', ')}` : small.length ? `Różni się drobne słowo: ${small.join(', ')}` : 'Te same słowa w innej kolejności'
    return { verdict: 'likely', reason: why, score: 0.92 - 0.02 * (small.length + soft.length + typos.length) - (order ? 0.02 : 0), diff: [] }
  }
  // Jedno dodatkowe słowo przy wspólnym ruchu z co najmniej dwóch słów, np. „pin bench press” i „bench press”.
  const near = odd.length === 1 && shared >= 2 && !clash && lack <= 1
  if (near) one.unshift(odd[0]!)
  const names: Names = { verdict: 'variant', reason: `Różnica: ${[...diff, ...(one.length ? [`tylko w jednej nazwie: ${one.join(', ')}`] : [])].join('; ')}`, score: 0, diff: [...diff, ...one] }
  if (!odd.length && clash <= 1 && clash + lack <= 2) return { ...names, score: 0.75 - 0.1 * clash - 0.08 * lack - 0.02 * (typos.length + small.length) }
  if (near) return { ...names, score: 0.55 - 0.08 * lack }
  return { ...none, score: Math.min(0.4, shared / (shared + odd.length + clash + lack + 1)), diff: names.diff }
}
const named = (x: string | Named): Named => (typeof x === 'string' ? { name: x } : x)
/** Porównuje dwa ćwiczenia. Inne nazwy (aliases) też się liczą, bo potwierdził je trener: wygrywa najlepsze trafienie. */
export function compare(x: string | Named, y: string | Named): Match {
  const a = named(x), b = named(y), rec = recording(a, b)
  let best: Names | null = null
  for (const n of [a.name, ...(a.aliases ?? [])]) for (const m of [b.name, ...(b.aliases ?? [])]) {
    const r = compareNames(n, m)
    if (!best || RANK[r.verdict] > RANK[best.verdict] || (r.verdict === best.verdict && r.score > best.score)) best = r
  }
  const separate = rec.length > 0, m = best!
  if (separate && m.verdict === 'same') return { ...m, verdict: 'likely', reason: `Ta sama nazwa, ale inny zapis wyniku: ${rec.join(', ')}`, score: 0.94, separate }
  return { ...m, separate }
}

export type Hit<T> = Match & { entry: T }
/** Indeks do szybkiego dopasowywania tysięcy nazw. Porównuje tylko z ćwiczeniami, które mają wspólne słowo ruchu. */
export class Matcher<T extends Named & { id: string }> {
  private byWord = new Map<string, Set<T>>()
  private byKey = new Map<string, Set<T>>()
  readonly entries = new Map<string, T>()
  constructor(list: Iterable<T> = []) { for (const e of list) this.add(e) }
  /** Dokłada ćwiczenie. To samo id zastępuje poprzedni wpis. */
  add(e: T) {
    this.remove(e.id); this.entries.set(e.id, e)
    const put = (m: Map<string, Set<T>>, k: string) => { const s = m.get(k); if (s) s.add(e); else m.set(k, new Set([e])) }
    for (const n of [e.name, ...(e.aliases ?? [])]) { const p = parse(n); put(this.byKey, p.key); for (const w of p.core) put(this.byWord, w) }
  }
  remove(id: string) {
    const e = this.entries.get(id)
    if (!e) return
    this.entries.delete(id)
    for (const n of [e.name, ...(e.aliases ?? [])]) { const p = parse(n); this.byKey.get(p.key)?.delete(e); for (const w of p.core) this.byWord.get(w)?.delete(e) }
  }
  /** Trafienia od najlepszego, bez „different”. least: najsłabszy werdykt, który nas interesuje. skip: id do pominięcia. */
  find(x: string | Named, max = 5, least: Verdict = 'variant', skip?: string): Hit<T>[] {
    const q = named(x), pool = new Set<T>()
    for (const n of [q.name, ...(q.aliases ?? [])]) {
      const p = parse(n)
      for (const e of this.byKey.get(p.key) ?? []) pool.add(e)
      for (const w of new Set(p.core)) {
        for (const e of this.byWord.get(w) ?? []) pool.add(e)
        // Literówka w słowie, którego nie ma w słowniku: szukamy podobnych słów w bazie.
        if (!VOCAB.has(w) && slack(w)) for (const [v, s] of this.byWord) if (v !== w && s.size && typo(w, v)) for (const e of s) pool.add(e)
      }
    }
    const out: Hit<T>[] = []
    for (const e of pool) { if (e.id === skip) continue; const m = compare(q, e); if (m.verdict !== 'different' && RANK[m.verdict] >= RANK[least]) out.push({ ...m, entry: e }) }
    return out.sort((a, b) => RANK[b.verdict] - RANK[a.verdict] || b.score - a.score || a.entry.name.localeCompare(b.entry.name, 'pl')).slice(0, max)
  }
}

/** Słowa zapytania: każde tak, jak wpisane, i bez angielskiej liczby mnogiej. */
export const queryWords = (q: string): string[][] => fold(q).split(/[\s,;()]+/).filter(Boolean).map((w) => [...new Set([w, singular(w)])])
const hays = new Map<string, string>()
/** Tekst do wyszukiwania: nazwa i wszystkie zapisy jej słów, więc „single leg” znajdzie „SL”, a „hantle” znajdą „DB”. */
export function searchText(name: string): string {
  const had = hays.get(name)
  if (had !== undefined) return had
  const out = [fold(name), ...new Set(parse(name).seq.flatMap((w) => [w, ...(FORMS.get(w) ?? [])]))].join(' ')
  if (hays.size > 20000) hays.clear()
  hays.set(name, out)
  return out
}
