import { useState } from 'preact/hooks'
import { canLink, giveLink, linkUrl, takeLink } from './account'
import type { Plan } from './types'
import { Danger, ui, when } from './ui'

/** Na stronie podopiecznego: osobisty link do jego treningów. */
export function Access({ id }: { id: string }) {
  const c = ui.store.data.clients[id]!, k = c.link?.k, [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await f() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) } }
  const send = async (url: string) => {
    if (navigator.share) { try { await navigator.share({ title: 'Twoje treningi', text: 'Twoje treningi od trenera:', url }); return } catch (e) { if ((e as Error).name === 'AbortError') return } }
    try { await navigator.clipboard.writeText(url); ui.say('Skopiowano link. Wklej go w wiadomości') } catch { ui.say('Nie udało się skopiować') }
  }
  return (
    <section class="stk">
      <h2>Dostęp podopiecznego</h2>
      {!canLink() ? <p class="mut">Link do treningów działa po zalogowaniu i włączeniu kopii w chmurze.</p>
        : k ? <>
          <p class="mut">Link działa od {when(c.link!.at)}. Podopieczny widzi tylko treningi, które mu wyślesz.</p>
          <div class="two"><button class="btn s" onClick={() => send(linkUrl(k))}>Wyślij link</button>
            <button class="btn s" onClick={() => open(linkUrl(k), '_blank')}>Podgląd</button></div>
          <Danger label="Odbierz dostęp" onConfirm={() => run(() => takeLink(id))} />
        </> : <>
          <p class="mut">Podopieczny dostanie link do swoich treningów. Bez hasła i bez zakładania konta.</p>
          <button class="btn s" disabled={busy} onClick={() => run(() => giveLink(id))}>{busy ? 'Tworzę link…' : 'Daj dostęp przez link'}</button>
        </>}
      {err && <p class="err" role="alert">{err}</p>}
    </section>
  )
}

/** W przygotowanym treningu: wysłanie go podopiecznemu. */
export function SendBox({ id }: { id: string }) {
  const p = ui.store.data.plans[id]!, c = p.clientId ? ui.store.data.clients[p.clientId] : undefined
  if (!c || !p.blocks.length) return null
  if (!canLink()) return <p class="mut">Wysyłanie treningu podopiecznemu działa po zalogowaniu.</p>
  const put = (x: Plan) => ui.store.put('plans', x)
  return (
    <section class="stk">
      <h2>Podopieczny</h2>
      {p.sentAt ? <>
        <p class="mut">Wysłany {when(p.sentAt)}. Zmiany w tym treningu podopieczny zobaczy od razu.</p>
        <button class="btn s" onClick={() => { const { sentAt: _, ...rest } = p; put(rest); ui.say('Cofnięto wysłanie') }}>Cofnij wysłanie</button>
      </> : <>
        <button class="btn s" onClick={() => { put({ ...p, sentAt: Date.now() }); ui.say(c.link?.k ? `Wysłano. ${c.name} zobaczy go w swoim linku` : 'Wysłano. Daj jeszcze dostęp przez link na stronie podopiecznego') }}>Wyślij podopiecznemu</button>
        <p class="mut">Podopieczny zobaczy ćwiczenia, serie, ciężary i uwagi przy ćwiczeniach. Nie zobaczy notatek, kontuzji ani historii.</p>
        {!c.link?.k && <p class="mut">{c.name} nie ma jeszcze linku. Dasz go na stronie podopiecznego.</p>}
      </>}
    </section>
  )
}
