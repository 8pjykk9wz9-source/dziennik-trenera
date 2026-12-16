let ac: AudioContext | undefined
let lock: WakeLockSentinel | null = null
/** iPhone pozwala na dźwięk dopiero po stuknięciu, dlatego wywołujemy to przy zapisie serii. */
export function unlockSound() { try { ac ??= new AudioContext(); void ac.resume() } catch { /* bez dźwięku */ } }
export function beep() {
  try {
    for (const o of [0, 0.25]) {
      const g = ac!.createGain(), w = ac!.createOscillator()
      w.frequency.value = 880; g.gain.value = 0.15; w.connect(g).connect(ac!.destination)
      w.start(ac!.currentTime + o); w.stop(ac!.currentTime + o + 0.15)
    }
  } catch { /* bez dźwięku */ }
  navigator.vibrate?.([150, 80, 150])
}
/** Ekran nie gaśnie podczas przerwy, o ile telefon na to pozwala. */
export async function keepAwake(on: boolean) {
  try {
    if (on && !lock && document.visibilityState === 'visible') { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null }) }
    if (!on && lock) { const l = lock; lock = null; await l.release() }
  } catch { /* telefon odmówił */ }
}
