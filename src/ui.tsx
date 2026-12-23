import type { ComponentChildren, VNode } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Store } from './store'

export type View = { v: 'home' } | { v: 'lib' } | { v: 'plans' } | { v: 'client'; id: string } | { v: 'work'; id: string } | { v: 'sess'; id: string } | { v: 'plan'; id: string } | { v: 'sum'; id: string }

/* Adres ekranu po znaku #: zostaje w przeglądarce, nie trafia na serwer, i nie zawiera imion. */
const PATHS: Record<View['v'], [string, string]> = {
  home: ['podopieczni', 'Podopieczni'], plans: ['plany', 'Plany'], lib: ['cwiczenia', 'Ćwiczenia'], client: ['podopieczny', 'Podopieczny'],
  sum: ['podsumowanie', 'Podsumowanie dla AI'], work: ['trwajacy', 'Trwający trening'], sess: ['trening', 'Trening z historii'], plan: ['uklad', 'Układanie'],
}
export const urlOf = (v: View) => `#/${PATHS[v.v][0]}${'id' in v ? `/${encodeURIComponent(v.id)}` : ''}`
export function viewOf(hash: string): View | null {
  const [, path, id] = hash.split('/'), k = (Object.keys(PATHS) as View['v'][]).find((x) => PATHS[x][0] === path)
  if (!k) return null
  if (k === 'home' || k === 'plans' || k === 'lib') return { v: k }
  try { return id ? { v: k, id: decodeURIComponent(id) } : null } catch { return null }
}
function address(v: View, push: boolean) {
  document.title = `${PATHS[v.v][1]} · Dziennik trenera`
  try { if (push) window.history.pushState(null, '', urlOf(v)); else window.history.replaceState(null, '', urlOf(v)) } catch { /* przeglądarka ogranicza liczbę zmian adresu; ekran działa bez tego */ }
}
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
    address(view, isWide())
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
try { const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null'); if (v?.v && v.v in PATHS) ui.view = v } catch { /* start od listy */ }

WIDE.addEventListener('change', () => ui.notify())
// Przyciski „wstecz” i „dalej” przeglądarki.
ui.view = viewOf(location.hash) ?? ui.view
address(ui.view, false)
// Liczy się tylko adres. Zapamiętany stan (e.state) bywa w Safari nieaktualny po „wstecz” i „dalej”.
const arrive = () => {
  if (location.hash === urlOf(ui.view)) return
  ui.view = viewOf(location.hash) ?? { v: 'home' }; address(ui.view, false); ui.sheet = null; ui.toast = null; ui.notify()
}
addEventListener('popstate', arrive)
addEventListener('hashchange', arrive)

/** Nagłówek z nazwiskiem. Długie jest mniejsze, żeby nie zabierało miejsca na trening. */
export const Name = ({ text }: { text: string }) => <h1 class={text.length > 20 ? 'mid long' : 'mid'}>{text}</h1>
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

/** Komunikat tuż pod nagłówkiem: nie zasłania powrotu, nazwiska ani przycisków na dole. Nagłówek rośnie przy długim nazwisku, dlatego mierzymy go. */
export function ToastBar() {
  const el = useRef<HTMLDivElement>(null), t = ui.toast
  useLayoutEffect(() => { const h = document.querySelector('header'); if (el.current && h) el.current.style.top = `${h.getBoundingClientRect().bottom + 2}px` })
  return t && <div class="toast" role="status" ref={el}><span>{t.text}</span>{t.undo && <button onClick={() => { ui.toast = null; t.undo?.(); ui.notify() }}>Cofnij</button>}</div>
}

/** hold: stuknięcie obok nie zamyka, bo coś by przepadło. foot: pasek pod przewijaną treścią. onClose: dokąd wrócić zamiast zamknięcia. */
export function Sheet({ title, children, foot, hold, onClose = () => ui.close() }: { hold?: boolean; title: string; children: ComponentChildren; foot?: ComponentChildren; onClose?: () => void }) {
  const shut = useRef(onClose); shut.current = onClose
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') shut.current() }
    if (!box.current?.contains(back)) box.current?.focus()
    addEventListener('keydown', esc)
    return () => { removeEventListener('keydown', esc); back?.focus?.() }
  }, [])
  // Klawiatura iPhone'a zasłania dół strony, a strona o tym nie wie: okno mieści się w tym, co naprawdę widać.
  const scrim = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const v = window.visualViewport
    if (!v) return
    const fit = () => {
      const el = scrim.current
      if (!el) return
      // Wysokość z samego tła: innerHeight na iPhonie maleje, gdy Safari przesunie stronę do pola.
      const hidden = el.clientHeight - v.height, low = hidden - v.offsetTop, up = v.scale === 1 && hidden > 120
      el.style.padding = up ? `${Math.max(0, v.offsetTop)}px 0 ${Math.max(0, low)}px` : ''
      el.classList.toggle('up', up)
      const f = document.activeElement
      if (up && f instanceof HTMLElement && f.matches('input,textarea') && el.contains(f)) f.scrollIntoView({ block: 'nearest' })
    }
    fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit)
    return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit) }
  }, [])
  return (
    <div class="scrim" ref={scrim} onClick={(e) => { if (e.target === e.currentTarget && !hold) onClose() }}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={box}>
        <div class="hd"><h2>{title}</h2><button class="ic" onClick={onClose} aria-label="Zamknij">×</button></div>
        <div class="bd">{children}</div>
        {foot && <div class="ft">{foot}</div>}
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
/** Zwarty przełącznik: wszystkie możliwości w jednej ramce. */
export function Switch<T extends string | number>({ options, value, onPick }: { options: [T, string][]; value: T; onPick: (v: T) => void }) {
  return <div class="sw" style={{ '--n': options.length }}>{options.map(([k, n]) => <button type="button" key={k} aria-pressed={k === value} onClick={() => onPick(k)}>{n}</button>)}</div>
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
