import type { ComponentChildren, VNode } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Store } from './store'

export type View = { v: 'home' } | { v: 'lib' } | { v: 'plans' } | { v: 'client'; id: string } | { v: 'work'; id: string } | { v: 'sess'; id: string } | { v: 'plan'; id: string }
interface Toast { text: string; undo?: () => void }

/** Widok na komputer. Warunek wysokości wyklucza telefon obrócony poziomo. */
const WIDE = matchMedia('(min-width:900px) and (min-height:560px)')
export const isWide = () => WIDE.matches
const VIEW_KEY = 'dziennik-widok'
const listeners = new Set<() => void>()
/** Stan ekranu. Dane treningu są w Store; tu tylko to, co aktualnie widać. */
export const ui = {
  store: null as unknown as Store,
  view: { v: 'home' } as View,
  sheet: null as (() => VNode) | null,
  toast: null as Toast | null,
  notify() { listeners.forEach((f) => f()) },
  subscribe(f: () => void) { listeners.add(f); return () => { listeners.delete(f) } },
  go(view: View) {
    if (isWide()) window.history.pushState(view, '')
    ui.view = view; ui.sheet = null; ui.toast = null // „Cofnij” nie może działać na innym ekranie
    try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)) } catch { /* tylko wygoda */ }
    ui.notify()
  },
  open(sheet: () => VNode) { ui.sheet = sheet; ui.toast = null; ui.notify() },
  close() { ui.sheet = null; ui.notify() },
  say(text: string, undo?: () => void) {
    clearTimeout(toastTimer); ui.toast = { text, undo }
    toastTimer = setTimeout(() => { ui.toast = null; ui.notify() }, undo ? 6000 : 2500)
    ui.notify()
  },
}
let toastTimer: ReturnType<typeof setTimeout> | undefined
try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null'); if (v?.v) ui.view = v } catch { /* start od listy */ }

WIDE.addEventListener('change', () => ui.notify())
// Przyciski „wstecz” i „dalej” przeglądarki.
window.history.replaceState(ui.view, '')
addEventListener('popstate', (e) => { ui.view = (e.state as View | null) ?? { v: 'home' }; ui.sheet = null; ui.toast = null; ui.notify() })

export const date = (t: number) => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' })
/** Data treningu. „ok.” przy treningach z notatek, których dokładnej daty nie znamy. */
export const when = (t: number, approx?: boolean) => `${approx ? 'ok. ' : ''}${date(t)}`
export const Avatar = ({ name, h }: { name: string; h: number }) => <span class="av c" style={H(h)}>{name.trim()[0] ?? '?'}</span>
export function useNow(ms = 500) {
  const [now, set] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => set(Date.now()), ms); return () => clearInterval(t) }, [ms])
  return now
}
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const H = (h: number) => ({ '--h': h }) as Record<string, number>

export function Sheet({ title, children }: { title: string; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') ui.close() }
    if (!box.current?.contains(back)) box.current?.focus()
    addEventListener('keydown', esc)
    return () => { removeEventListener('keydown', esc); back?.focus?.() }
  }, [])
  return (
    <div class="scrim" onClick={(e) => { if (e.target === e.currentTarget) ui.close() }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div class="hd"><h2>{title}</h2><button class="ic" onClick={() => ui.close()} aria-label="Zamknij">×</button></div>
        <div class="bd">{children}</div>
      </div>
    </div>
  )
}
/** Przycisk, który wymaga drugiego stuknięcia. */
export function Danger({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [sure, set] = useState(false)
  return <button class="btn d" onClick={() => (sure ? onConfirm() : set(true))}>{sure ? 'Na pewno? Stuknij jeszcze raz' : label}</button>
}
export function Chips<T extends string | number>({ options, value, onPick }: { options: [T, string, number?][]; value: T; onPick: (v: T) => void }) {
  return (
    <div class="chips w">
      {options.map(([k, n, h]) => (
        <button type="button" class="chip" key={k} aria-pressed={k === value} onClick={() => onPick(k)}>
          {h !== undefined && <span class="dot c" style={H(h)} />}{n}
        </button>
      ))}
    </div>
  )
}
/** Przytrzymanie plusa lub minusa zmienia wartość dalej. */
export function Hold({ label, text, onStep }: { label: string; text: string; onStep: () => void }) {
  const step = useRef(onStep); step.current = onStep
  const t = useRef<{ wait?: ReturnType<typeof setTimeout>; rep?: ReturnType<typeof setInterval>; held: boolean }>({ held: false })
  const stop = () => { clearTimeout(t.current.wait); clearInterval(t.current.rep) }
  useEffect(() => stop, [])
  return (
    <button class="pm" aria-label={label} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={() => { stop(); t.current.held = false; t.current.wait = setTimeout(() => { t.current.held = true; t.current.rep = setInterval(() => step.current(), 90) }, 400) }}
      onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onClick={() => { if (t.current.held) t.current.held = false; else step.current() }}>{text}</button>
  )
}
