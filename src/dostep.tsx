import { useEffect, useState } from 'preact/hooks'
import { accessState, canLink, giveLink, linkUrl, takeLink } from './account'
import type { AccessState } from './cloud'
import { exOf } from './logic'
import type { Plan } from './types'
import { Danger, ui, when } from './ui'

/** Na stronie podopiecznego: osobisty link do jego treningów. */
export function Access({ id }: { id: string }) {
  const c = ui.store.data.clients[id]!, k = c.link?.k, [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const [st, setSt] = useState<AccessState | null>(null)
  useEffect(() => { let on = true; if (k && canLink()) void accessState(id).then((x) => on && setSt(x)); return () => { on = false } }, [id, k])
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
          {st?.wycofana ? <p class="err">Zgoda wycofana {when(st.wycofana)}. Link nie działa. Jeśli podopieczny o to poprosi, usuń jego dane o zdrowiu.</p>
            : st?.zablokowany ? <p class="err">Link zablokowany po 5 błędnych PIN-ach. Daj nowy link.</p>
            : <p class="mut">Link działa od {when(c.link!.at)}. {st?.zgoda ? `Zgoda na dane o zdrowiu od ${when(st.zgoda)}, PIN ustawiony.` : st ? 'Podopieczny jeszcze nie otworzył linku i nie wyraził zgody.' : ''} Podopieczny widzi tylko treningi, które mu wyślesz.</p>}
          {/* Martwego linku nie wysyłamy: po wycofaniu zgody albo blokadzie zostaje tylko nowy link. */}
          {!st?.wycofana && !st?.zablokowany && <div class="two"><button class="btn s" onClick={() => send(linkUrl(k))}>Wyślij link</button>
            <button class="btn s" onClick={() => open(linkUrl(k), '_blank')}>Podgląd</button></div>}
          {st?.zgoda && !st.wycofana && !st.zablokowany && <p class="mut">Jeśli podopieczny zobaczy, że PIN jest już ustawiony, a sam go nie ustawiał, ktoś inny otworzył link: daj nowy link.</p>}
          {(st?.wycofana || st?.zablokowany) && <button class="btn s" disabled={busy} onClick={() => run(() => giveLink(id))}>Daj nowy link</button>}
          <Danger label="Odbierz dostęp" onConfirm={() => run(() => takeLink(id))} />
        </> : <>
          <p class="mut">Podopieczny dostanie link do swoich treningów. Przy pierwszym otwarciu wyrazi zgodę na dane o zdrowiu i ustawi PIN. Bez zakładania konta.</p>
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
        {/* Po połączeniu ćwiczeń podopieczny ma zobaczyć tę samą nazwę, opis i film co trener. */}
        <button class="btn s" onClick={() => { put({ ...p, sentAt: Date.now(), blocks: p.blocks.map((b) => ({ ...b, items: b.items.map((t) => ({ ...t, exId: exOf(ui.store.data, t.exId)?.id ?? t.exId })) })) }); ui.say(c.link?.k ? `Wysłano. ${c.name} zobaczy go w swoim linku` : 'Wysłano. Daj jeszcze dostęp przez link na stronie podopiecznego') }}>Wyślij podopiecznemu</button>
        <p class="mut">Podopieczny zobaczy ćwiczenia, serie, ciężary i uwagi przy ćwiczeniach. Nie zobaczy notatek, kontuzji ani historii.</p>
        {!c.link?.k && <p class="mut">{c.name} nie ma jeszcze linku. Dasz go na stronie podopiecznego.</p>}
      </>}
    </section>
  )
}
