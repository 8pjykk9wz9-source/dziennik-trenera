export type Measure = 'reps' | 'time' | 'repsTime' | 'distance'
export type WeightKind = 'none' | 'total' | 'perHand' | 'added'
export interface Range { min: number; max: number }
export interface Doc { id: string; updatedAt: number; deleted?: boolean
  /** Usunięte przez „Cofnij import”: skrót treści, którą dodał import. Gdy ktoś ją zmienił na innym urządzeniu, dokument wraca. */
  undo?: string
}

/** Ustawienia ćwiczenia, które trafiają też jako kopia do treningu. Dzięki temu zmiany w bazie nie ruszają historii. */
export interface ExConfig {
  name: string; cat: string; measure: Measure; weight: WeightKind
  unit: 'kg' | 'lbs'; step: number; perSide: boolean; rir: boolean
  /** Brak wartości znaczy „ze stoperem”. Dotyczy tylko ćwiczeń na czas. */
  timer?: boolean
  /** Nazwa i opis, które widzi podopieczny. Bez nazwy widzi nazwę trenera. */
  shown?: string; how?: string
  /** Link do filmu, który pokazuje, jak zrobić ćwiczenie. Zawsze po videoUrl. */
  video?: string
}
/** cat: klucz partii startowej albo własna nazwa. wasCats: partie, których nazwę trener zmienił. */
export interface Exercise extends Doc, ExConfig { aliases: string[]; wasCats?: string[]
  /** To samo co ćwiczenie o tym id: dokument zostaje, bo wskazują na niego treningi, plany i serwer. Czytać przez canon, nigdy wprost. */
  into?: string
  /** Wariant ćwiczenia o tym id: na liście razem, wyniki osobno. Czytać przez mainOf. */
  base?: string
  /** Kiedy ostatnio zmieniono into albo base. Rozstrzyga między urządzeniami. */
  linkAt?: number
  /** Co po połączeniu dostało ćwiczenie docelowe. Rozłączenie zabiera dokładnie to. */
  took?: { aliases: string[]; fields: Partial<Pick<ExConfig, 'shown' | 'how' | 'video'>> }
  /** Odpowiedzi „Różne”: id drugiego ćwiczenia i chwila. Ujemna: odpowiedź cofnięta. Zapisane przy mniejszym id z pary. */
  diff?: Record<string, number>
  /** Kiedy trener sam dodał lub zmienił ćwiczenie. Import tego nie ustawia. Świeże nie trafia do „Rzadko używane”. */
  touched?: number
}
/** Pytamy tylko o aktywne. at: ostatnia zmiana, changed: zmiana statusu, named: zmiana opisu. gone: usunięta, odpowiedzi zostają w treningach. */
export type InjuryStatus = 'active' | 'watch' | 'done'
export interface Injury { id: string; text: string; since: number; status: InjuryStatus; changed: number; at: number; named?: number; gone?: boolean }
/** Odpowiedź o jedną kontuzję. text i ex to kopie, więc zmiana opisu nie rusza historii. Brak pain znaczy brak odpowiedzi, nie brak bólu. */
export interface Pain { injury: string; text: string; pain?: boolean; level?: number; vs?: 'better' | 'same' | 'worse'; exId?: string; ex?: string; at?: number }
/** Każda odpowiedź ma własny czas (at: ok, noteAt: note), żeby odpowiedzi z dwóch urządzeń się nie kasowały. */
export interface Check { at: number; ok?: boolean; note?: string; noteAt?: number; pains: Pain[] }

/** note: stała notatka o osobie, np. kontuzje i ograniczenia. */
export interface Client extends Doc { name: string; hue: number; note: string; phone?: string; email?: string; goal?: string
  injuries?: Injury[]
  /** Osobisty link podopiecznego. Bez k: dostęp odebrany. at: kiedy dany albo odebrany. */
  link?: { k?: string; at: number }
  /** Kiedy zmieniono dane pole. Dzięki temu dopiski z dwóch urządzeń się nie kasują. */
  edited?: Partial<Record<ProfileField, number>>
}
export const PROFILE = ['name', 'phone', 'email', 'goal', 'note'] as const
export type ProfileField = typeof PROFILE[number]

export interface PlanItem { exId: string; amount: Range | null; secs?: number; load: Range | null; goal?: number; note: string }
export interface Block<T> { section: string; sets: Range; rest: number; items: T[] }
/** Z clientId: trening przygotowany dla jednej osoby. Bez niego: plan, czyli szablon dla każdego, bez ciężarów. Nazwą planu jest title. */
export interface Plan extends Doc { clientId?: string; name: string; title: string; order: number; blocks: Block<PlanItem>[]
  /** Kiedy trener wysłał trening podopiecznemu. Bez tego podopieczny go nie widzi. */
  sentAt?: number
}

/** amount 0 to seria niewykonana, a why mówi dlaczego. */
export interface SetRec { why?: string;
  /** Część wyniku pochodzi z planu, a nie z notatek: pokazujemy, ale nie jest dowodem, że ktoś tyle zrobił. */
  est?: true; id: string; amount: number; secs?: number; weight: number | null; rir?: number; at: number; by: string }
/** note: uwaga z planu, comment: uwaga trenera z tego treningu. */
export interface SessionItem extends PlanItem { id: string; ex: ExConfig; sets: SetRec[]; comment?: string }
export interface Session extends Doc {
  clientId: string; planId: string; name: string; title: string
  startedAt: number; endedAt: number; blocks: Block<SessionItem>[]
  /** Przepisany z notatek: data jest przybliżona, a część ćwiczeń nie ma zanotowanego wyniku. */
  approx?: boolean
  /** Odpowiedzi po treningu. */
  check?: Check
  /** Kiedy trener obejrzał trening wpisany przez podopiecznego. Bez tego: nowy. */
  seen?: number
  /** Usunięte serie: bez tego wróciłyby przy łączeniu z wersją z innego urządzenia. */
  gone?: string[]
  /** Wyniki wpisał sam podopieczny przez swój link. */
  from?: 'client'
  /** Skrót ostatnio przyjętej wersji wyników od podopiecznego: ta sama wersja nie nadpisze poprawek trenera. */
  clientV?: string
  cur: string | null
  rest: { end: number; len: number } | null
  /** stop: chwila pauzy. Po wznowieniu start przesuwa się o długość pauzy. */
  watch: { item: string; at: number; stop?: number } | null
}
export interface Data {
  clients: Record<string, Client>; exercises: Record<string, Exercise>
  plans: Record<string, Plan>; sessions: Record<string, Session>
}
export type Col = keyof Data
/** Wyniki od podopiecznego. sets: klucz to „blok.ćwiczenie” w blocks, czyli w planie, który widział. */
export interface ClientSet { amount: number; weight: number | null; secs?: number; at: number }
export interface ClientResult {
  id: string; clientId: string; planId: string; name: string; title: string; startedAt: number; endedAt: number
  blocks: Block<PlanItem>[]; sets: Record<string, ClientSet[]>; check?: { ok?: boolean; note?: string; at: number; pains?: Pain[] }
}
export const COLS: Col[] = ['clients', 'exercises', 'plans', 'sessions']
