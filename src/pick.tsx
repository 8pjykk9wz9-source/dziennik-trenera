import { useRef, useState } from 'preact/hooks'
import { nf, range, segment, segments } from './logic'
import type { Range } from './types'
import { Sheet, Switch } from './ui'

interface Props {
  title: string; unit: string; value: Range | null; onPick: (r: Range) => void
  /** Krok kafelków. weight: zakresy liczone od zera, inaczej od pierwszego kroku. */
  step: number; weight?: boolean
  /** Stała, krótka lista zamiast zakresów, np. liczba serii. */
  list?: number[]
  used?: number[]; min?: number
  /** Cel może być zakresem „od–do”. */
  ranged?: boolean
  clear?: { text: string; on: () => void }
}
/** Wybór liczby: ostatnio używane, potem zakres i kafelki tylko z tego zakresu. */
export function Pick({ title, unit, value, onPick, step, weight = false, list, used = [], min = 0, ranged, clear }: Props) {
  const [off, setOff] = useState(0), shift = (n: number) => Math.round((n + off) * 100) / 100
  const start = segment(value?.min ?? used.at(-1) ?? (weight ? 0 : step), step, weight)
  const [seg, setSeg] = useState(start), [win, setWin] = useState(Math.max(0, start - 2))
  const [two, setTwo] = useState(!!value && value.min !== value.max), [from, setFrom] = useState<number | null>(null)
  const [text, setText] = useState(''), field = useRef<HTMLInputElement>(null)
  const recent = [...new Set(used)].slice(-5).sort((a, b) => a - b)
  const odd = value && segment(value.min - off, step, weight) === seg && !recent.includes(value.min) ? [value.min] : []
  const tiles = list ?? [...new Set([...segments(seg, step, weight).map(shift), ...odd])].sort((a, b) => a - b)
  const half = !list && weight && step > 0.5, kind = unit.split(' ')[0]
  const take = (n: number) => {
    if (!two) return onPick({ min: n, max: n })
    if (from === null) { setFrom(n); setText(''); return }
    onPick({ min: Math.min(from, n), max: Math.max(from, n) })
  }
  const move = (k: number) => { setSeg(k); setWin(k === win + 4 ? win + 2 : k === win ? Math.max(0, win - 2) : win) }
  const read = (v: string) => { const n = Number(v.trim().replace(',', '.')); return v.trim() && n >= min && n < 10000 ? n : null }
  const on = (n: number) => (from !== null ? n === from : !!value && (n === value.min || n === value.max))
  const cell = (n: number) => <button key={n} aria-pressed={on(n)} onClick={() => take(n)}>{nf(n)}</button>
  return (
    <Sheet title={`${title}, ${unit}`}>
      {ranged && <Switch options={[[0, 'Jedna wartość'], [1, 'Od–do']]} value={two ? 1 : 0} onPick={(v) => { setTwo(v === 1); setFrom(null) }} />}
      {two && <p role="status"><b>{from === null ? 'Wybierz pierwszą wartość' : `Od ${nf(from)}. Teraz wybierz „do”`}</b></p>}
      {!!recent.length && <div><span class="lab">Ostatnio</span><div class="grid num">{recent.map(cell)}</div></div>}
      {!list && <div><div class="labs"><span class="lab">Zakres</span>{half && <span class="lab" role="status">{off ? `Kafelki większe o ${nf(off)}` : `+0,5 ${kind} przesuwa kafelki o pół`}</span>}</div><div class="segs num">{Array.from({ length: 5 }, (_, i) => win + i).map((k) => {
        const s = segments(k, step, weight)
        return <button key={k} aria-pressed={k === seg} onClick={() => move(k)}>{range({ min: s[0]!, max: weight ? segments(k + 1, step, weight)[0]! : s.at(-1)! })}</button> })}</div></div>}
      <div class={`grid num${tiles.length === 8 ? ' g4' : ''}`}>{tiles.map(cell)}</div>
      <form class="two other" onSubmit={(e) => { e.preventDefault(); const n = read(field.current!.value); if (n !== null) take(n) }}>
        {half && <button type="button" class="chip" onClick={() => setOff(off + 0.5 >= step ? 0 : off + 0.5)}>+0,5 {kind}</button>}
        {off > 0 && <button type="button" class="chip" onClick={() => setOff(0)}>Cofnij</button>}
        <input ref={field} inputMode="decimal" placeholder="Inna wartość" aria-label="Inna wartość" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <button class="btn fit" disabled={read(text) === null}>OK</button>
      </form>
      {clear && value && <button class="btn s" onClick={clear.on}>{clear.text}</button>}
    </Sheet>
  )
}
