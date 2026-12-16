import type { TargetedKeyboardEvent, TargetedPointerEvent } from 'preact'
import type { Drop } from './logic'

/** Miejsce upuszczenia: y względem listy, cel i podpis, który widzi trener. */
export interface Slot { y: number; to: Drop; text: string }
interface Opts { label: string; slots: (list: HTMLElement) => Slot[]; onDrop: (to: Drop) => void; onStep: (dir: -1 | 1) => void }

/** Uchwyt do przeciągania myszą i palcem. Z klawiatury przesuwa strzałkami. Lista ma atrybut data-list, a przesuwany element data-drag. */
export function Grip({ label, slots, onDrop, onStep }: Opts) {
  const down = (e: TargetedPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    const grip = e.currentTarget, id = e.pointerId, el = grip.closest<HTMLElement>('[data-drag]')!, list = grip.closest<HTMLElement>('[data-list]')!, main = grip.closest('main')!
    const all = slots(list), y0 = e.clientY, s0 = main.scrollTop
    const line = document.createElement('div')
    line.className = 'drop'; line.hidden = true; list.append(line)
    let y = y0, to: Slot | null = null, frame = 0
    const tick = () => {
      const box = main.getBoundingClientRect(), edge = 70, over = y < box.top + edge ? y - box.top - edge : y > box.bottom - edge ? y - box.bottom + edge : 0
      if (to && over) main.scrollTop += Math.max(-9, Math.min(9, over / 7))
      const dy = y - y0 + main.scrollTop - s0
      // Lekkie drgnięcie palca to jeszcze nie przeciąganie.
      if (to || Math.abs(dy) > 5) {
        el.classList.add('drag'); el.style.transform = `translateY(${dy}px)`
        const at = y - list.getBoundingClientRect().top
        to = all.reduce((a, b) => (Math.abs(b.y - at) < Math.abs(a.y - at) ? b : a))
        line.hidden = false; line.style.top = `${to.y}px`; line.dataset.text = to.text
      }
      frame = requestAnimationFrame(tick)
    }
    const move = (m: PointerEvent) => { if (m.pointerId === id) y = m.clientY }
    const end = (m: PointerEvent | KeyboardEvent) => {
      if (m instanceof KeyboardEvent ? m.key !== 'Escape' : m.pointerId !== id) return
      cancelAnimationFrame(frame); line.remove(); el.classList.remove('drag'); el.style.transform = ''
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) grip.removeEventListener(t, end)
      grip.removeEventListener('pointermove', move); removeEventListener('keydown', end, true)
      // iOS musi najpierw skończyć obsługę dotyku. Inaczej, gdy dotykany element zniknie z listy, gubi następne stuknięcie.
      const at = to
      if (m.type === 'pointerup' && at) setTimeout(() => onDrop(at.to))
    }
    grip.setPointerCapture(id)
    grip.addEventListener('pointermove', move)
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) grip.addEventListener(t, end)
    addEventListener('keydown', end, true)
    frame = requestAnimationFrame(tick)
  }
  const key = (e: TargetedKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault(); onStep(e.key === 'ArrowUp' ? -1 : 1)
    const name = e.currentTarget.getAttribute('aria-label')
    requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>('.grip')].find((g) => g.getAttribute('aria-label') === name)?.focus())
  }
  return <button class="grip" aria-label={label} title="Przeciągnij" onPointerDown={down} onTouchStart={(e) => e.preventDefault()} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}><i /></button>
}
