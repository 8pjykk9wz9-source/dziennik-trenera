import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { registerSW } from 'virtual:pwa-register'
import './style.css'

type View = 'clients' | 'exercises'

// Nowa wersja czeka, aż trener sam ją włączy: aplikacja nie przeładuje się w trakcie treningu.
const sw = { ready: false, update: false, changed: () => {} }
const applyUpdate = registerSW({
  onOfflineReady: () => { sw.ready = true; sw.changed() },
  onNeedRefresh: () => { sw.update = true; sw.changed() },
})

function App() {
  const [view, setView] = useState<View>('clients')
  const [online, setOnline] = useState(navigator.onLine)
  const [, refresh] = useState(0)

  useEffect(() => {
    const net = () => setOnline(navigator.onLine)
    sw.changed = () => refresh((n) => n + 1)
    navigator.serviceWorker?.getRegistration().then((r) => { if (r?.active) { sw.ready = true; sw.changed() } })
    addEventListener('online', net)
    addEventListener('offline', net)
    return () => { removeEventListener('online', net); removeEventListener('offline', net) }
  }, [])

  return (
    <>
      <header><h1>{view === 'clients' ? 'Podopieczni' : 'Ćwiczenia'}</h1></header>
      <main>
        {sw.update && <button class="update" onClick={() => applyUpdate(true)}>Jest nowa wersja. Włącz</button>}
        <section class="empty">
          <h2>{view === 'clients' ? 'Nie ma jeszcze podopiecznych' : 'Nie ma jeszcze ćwiczeń'}</h2>
          <p>To pusty szkielet aplikacji. Zapis treningu dojdzie w następnym etapie.</p>
        </section>
        <p class="status" role="status">
          {online ? 'Jest internet' : 'Brak internetu'} · {sw.ready ? 'działa też bez internetu' : 'przygotowuję działanie bez internetu'}
          <br />Wersja {__APP_VERSION__}
        </p>
      </main>
      <nav>
        <button aria-pressed={view === 'clients'} onClick={() => setView('clients')}>Podopieczni</button>
        <button aria-pressed={view === 'exercises'} onClick={() => setView('exercises')}>Ćwiczenia</button>
      </nav>
    </>
  )
}

render(<App />, document.getElementById('app')!)
