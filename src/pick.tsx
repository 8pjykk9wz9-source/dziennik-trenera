import { useRef, useState } from 'preact/hooks'
import { nf, range, segment, segments } from './logic'
import type { Range } from './types'
import { Chips, Sheet } from './ui'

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
  const start = segment(value?.min ?? used.at(-1) ?? (weight ? 0 : step), step, weight)
  const [seg, setSeg] = useState(start), [win, setWin] = useState(Math.max(0, start - 2))
  const [two, setTwo] = useState(!!value && value.min !== value.max), [from, setFrom] = useState<number | null>(null)
  const [text, setText] = useState(''), field = useRef<HTMLInputElement>(null)
  const recent = [...new Set(used)].slice(-5).sort((a, b) => a - b)
  const odd = value && segment(value.min, step, weight) === seg && !recent.includes(value.min) ? [value.min] : []
  const tiles = list ?? [...new Set([...segments(seg, step, weight), ...odd])].sort((a, b) => a - b)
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
      {ranged && <Chips options={[[0, 'Jedna wartość'], [1, 'Od–do']]} value={two ? 1 : 0} onPick={(v) => { setTwo(v === 1); setFrom(null) }} />}
      {two && <p role="status"><b>{from === null ? 'Wybierz pierwszą wartość' : `Od ${nf(from)}. Teraz wybierz „do”`}</b></p>}
      {!!recent.length && <div><span class="lab">Ostatnio</span><div class="grid num">{recent.map(cell)}</div></div>}
      {!list && <div><span class="lab">Zakres</span><div class="segs num">{Array.from({ length: 5 }, (_, i) => win + i).map((k) => {
        const s = segments(k, step, weight)
        return <button key={k} aria-pressed={k === seg} onClick={() => move(k)}>{range({ min: s[0]!, max: s.at(-1)! })}</button> })}</div></div>}
      <div class={`grid num${tiles.length === 8 ? ' g4' : ''}`}>{tiles.map(cell)}</div>
      <form class="two" onSubmit={(e) => { e.preventDefault(); const n = read(field.current!.value); if (n !== null) take(n) }}>
        <input ref={field} inputMode="decimal" placeholder="Inna wartość" aria-label="Inna wartość" value={text} onInput={(e) => setText(e.currentTarget.value)} />
        <button class="btn fit" disabled={read(text) === null}>OK</button>
      </form>
      {clear && value && <button class="btn s" onClick={clear.on}>{clear.text}</button>}
    </Sheet>
  )
}
