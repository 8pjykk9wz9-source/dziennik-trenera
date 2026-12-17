import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { Sheet, ui } from './ui'

/* Proste ikony kreską, żeby wskazówkę dało się poznać bez czytania. */
const ICONS = {
  grip: <path d="M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01" stroke-width="3" />,
  tap: <path d="M9 13V5.5a1.5 1.5 0 0 1 3 0V11l5 1.2a2 2 0 0 1 1.5 2.3L17.8 19a2 2 0 0 1-2 1.6h-4.1a2 2 0 0 1-1.6-.8L6 14.6a1.4 1.4 0 0 1 2-1.9z" />,
  edit: <path d="M5 19l.8-3.6L16 5.2a1.5 1.5 0 0 1 2.1 0l.7.7a1.5 1.5 0 0 1 0 2.1L8.6 18.2zM14 7.2l2.8 2.8" />,
  pause: <path d="M9 6v12M15 6v12" stroke-width="3" />,
  save: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  share: <path d="M9 9V6a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3M6 9h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z" />,
} satisfies Record<string, JSX.Element>
export interface Tip { icon: keyof typeof ICONS; text: string }
export const Icon = ({ name }: { name: Tip['icon'] }) => <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>

const List = ({ tips }: { tips: Tip[] }) => <ul class="tips">{tips.map((t) => <li key={t.text}><Icon name={t.icon} /><span>{t.text}</span></li>)}</ul>
const TITLE = 'Jak to działa'

/** „?” w nagłówku: otwiera wskazówki do ekranu. */
export const TipsButton = ({ tips }: { tips: Tip[] }) => (
  <button class="ic" aria-label={TITLE} onClick={() => ui.open(() => <Sheet title={TITLE}><List tips={tips} /><button class="btn" onClick={() => ui.close()}>Gotowe</button></Sheet>)}>?</button>
)

const seen = (key: string) => { try { return localStorage.getItem(key) === 'tak' } catch { return false } }
/** Te same wskazówki jako karta, aż trener stuknie „Rozumiem”. id: osobna pamięć dla każdego ekranu. */
export function TipsCard({ id, tips }: { id: string; tips: Tip[] }) {
  const key = `dziennik-wskazowki-${id}`, [done, set] = useState(() => seen(key))
  if (done) return null
  return (
    <section class="tipc" aria-label={TITLE}>
      <List tips={tips} />
      <button class="btn s" onClick={() => { set(true); try { localStorage.setItem(key, 'tak') } catch { /* tylko wygoda */ } }}>Rozumiem</button>
    </section>
  )
}
