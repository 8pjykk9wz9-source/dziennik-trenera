# Polecenie dla Claude

Skopiuj wszystko od linii „POCZĄTEK POLECENIA” do końca, wklej do nowej rozmowy z Claude i dołącz pliki z notatkami.

---

**POCZĄTEK POLECENIA**

Jestem trenerem. W załączniku są moje notatki z treningów. Zamień je na jeden plik JSON, który wczytam do aplikacji „Dziennik trenera”. Oddaj go jako plik do pobrania o nazwie `import.json`. Najważniejsza jest wierność notatkom: lepiej coś pominąć i mi o tym napisać, niż zgadnąć.

## Zasady

1. **Nie zgaduj.** Nie dopisuj wyników, ciężarów, dat ani ćwiczeń, których nie ma w notatkach. To, co niejasne, zapisz tak dosłownie, jak się da, w `remark` przy ćwiczeniu, i wypisz na liście „Do sprawdzenia” w odpowiedzi.
2. **Cel to nie wynik.** Linia ćwiczenia (np. „A1 bench press / 8 pow. / 60 kg”) to plan i trafia do `planned`. Wynikiem jest to, co zapisałem jako wykonane, zwykle w linii pod spodem (np. „62.5 na 8”). Gdy wyniku nie ma, nie dodawaj pola `sets`.
   - Plan i wynik mogą być w jednej linii: w „pull up +5 kg 3x5: 5, 5, 4” plan to 3x5, a wyniki to 5, 5 i 4.
   - „30x10 x3” (ciężar x powtórzenia x serie) bez osobnego planu to trzy wykonane serie.
   - Pojedyncza linia bez wyniku, np. „rower 5 min”, to plan.
   - Gdy jest tylko „ok”, „zrobione” albo „x3”, nie twórz serii. Przepisz to do `remark` i dodaj do listy „Do sprawdzenia”.
3. **Jeden zanotowany wynik to jedna seria**, nawet gdy w planie były trzy. „24 na 10, 22,5 na 10” to dwie serie. „47.5 kg x 10 i x12” to dwie serie z tym samym ciężarem.
4. **Sam ciężar bez powtórzeń:** wpisz serię z samym `weight`, bez `amount`. Aplikacja weźmie liczbę z planu i to oznaczy.
5. **Same powtórzenia bez ciężaru:** wpisz serię z samym `amount`, a ciężar z linii ćwiczenia zostaw w `planned`. Gdy plan podaje jeden konkretny ciężar, aplikacja go weźmie i to oznaczy. Gdy z notatek wynika, że seria była bez ciężaru, wpisz `"weight": 0`.
6. **Nazwy ćwiczeń przepisuj tak, jak są w notatkach** (małe i wielkie litery nie mają znaczenia). Na liście `exercises` każde ćwiczenie ma być raz. Do `aliases` wpisz inne zapisy **tego samego** ćwiczenia z notatek: skróty i literówki. Nazwy polskiej i angielskiej oraz nazwy krótszej o sprzęt nie łącz: zrób osobne ćwiczenia, aplikacja je rozpozna albo zapyta.
7. **Tych rzeczy nigdy nie łącz w jedno ćwiczenie:** SL (jedna noga) i SA (jedna ręka), DB (hantle) i BB (sztanga), lewa i prawa, ecc i iso, siedząc i stojąc, różne tempo i różne liczby w nazwie. Gdy masz wątpliwość, zrób dwa osobne ćwiczenia. Aplikacja sama zapyta mnie o podobne.
8. **Zdrowie:** nie wpisuj do pliku informacji o kontuzjach, bólu, chorobach, lekach ani zabiegach, także w uwagach. Wypisz je osobno w odpowiedzi: osoba, trening, treść. Wpiszę je sam. Dotyczy to też słów takich jak „kłuje”, „ciągnie”, „naciągnięty” i zaleceń z tego powodu, np. „nie robić 2 tygodnie”.
9. **Prywatność:** używaj samego imienia albo pseudonimu. Bez nazwisk, telefonów i adresów e-mail. Dwie osoby o tym samym imieniu rozróżnij inicjałem, np. „Ania K”.
10. **Bez nadmiaru:** pomiń listy pomysłów, podsumowania i linki, które nie dotyczą konkretnego treningu. Link do filmu przy ćwiczeniu wpisz w `video` tego ćwiczenia.
11. **Niezrobione:** pomiń treningi oznaczone jako plan lub jeszcze niezrobione oraz przekreślone ćwiczenia (`~~tekst~~`). Wypisz je w odpowiedzi i nie licz ich przy sprawdzaniu liczby treningów.
12. **Różne strony:** gdy lewa i prawa mają różne wyniki, np. „L 9, P 10” albo „7/8”, wpisz jedną serię ze słabszą stroną, a dosłowny zapis przepisz do `remark`.

## Format

Cały plik:

- `app`: zawsze `"dziennik-trenera-import"`, `version`: zawsze `1`
- `exercises`: lista ćwiczeń
- `clients`: lista osób

Nie dodawaj żadnych innych pól niż opisane niżej. Liczby zapisuj z kropką i bez jednostek. Pole, którego nie znasz, pomiń.

**Ćwiczenie** (`exercises`):

| Pole | Co wpisać |
|---|---|
| `name` | nazwa, wymagana |
| `aliases` | lista innych zapisów tej samej nazwy z notatek |
| `category` | jedna z: Hor push, Ver push, Hor pull, Ver pull, Knee, Biodro, Dupa, Hamstringi, Łydka, Przywodziciel, Core, Zgięcie boczne, Rotacje, Biceps, Triceps, Plyo, Rozgrzewka. Gdy żadna nie pasuje, pomiń |
| `measure` | wymagane, co liczymy: `"reps"` powtórzenia, `"time"` sekundy, `"repsTime"` powtórzenia po kilka sekund (np. 4 × 3 s), `"distance"` metry |
| `weight` | wymagane, jaki ciężar: `"none"` bez ciężaru, `"total"` łączny (sztanga, wyciąg, jeden hantel), `"perHand"` na rękę (dwa hantle), `"added"` dodatkowy, np. „+5 kg” do masy ciała |
| `unit` | `"kg"` albo `"lbs"`, bez tego pola: kg |
| `perSide` | `true`, gdy wynik jest na stronę, nogę lub rękę |
| `clientName`, `clientDescription` | nazwa i opis dla podopiecznego, tylko jeśli są w notatkach |
| `video` | link do filmu |

Jeśli ćwiczenie choć raz ma w notatkach ciężar, nie wpisuj `"none"`. Minuty zamień na sekundy.

„24 kg na rękę” przy dwóch hantlach to `"weight": "perHand"`. „10 pow. na rękę” to `"perSide": true`. Ćwiczenie jedną ręką z jednym hantlem (SA) to `"weight": "total"` i `"perSide": true`.

Gdy zanotowano i dystans, i czas (np. „3 km 16:40”), wybierz `"measure": "time"`, czas w sekundach wpisz do `sets`, a dystans do `planned.note`, np. „3 km”.

**Osoba** (`clients`): `name` oraz `workouts`, czyli treningi od najstarszego.

**Trening** (`workouts`):

| Pole | Co wpisać |
|---|---|
| `name` | numer lub nazwa jak w notatkach, np. `"#12"`. Gdy nie ma, numeruj po kolei: `"#1"`, `"#2"`. „1.” zapisz jako `"#1"`. Sama data to nie nazwa. Wymagane |
| `title` | dopisek po numerze, np. `"FBW + plyo"` |
| `date` | `"2026-05-14"`, sam miesiąc `"2026-05"` albo sam rok `"2026"`. Gdy daty nie ma, pomiń. Gdy jest tylko dzień i miesiąc, rok weź z nagłówka lub sąsiednich treningów, a gdy się nie da, zapytaj |
| `approx` | `true`, gdy data jest z grubsza |
| `exercises` | ćwiczenia po kolei |

**Ćwiczenie w treningu** (`exercises` w treningu):

| Pole | Co wpisać |
|---|---|
| `name` | nazwa z listy `exercises` albo jeden z `aliases`. Wymagana |
| `section` | część treningu małymi literami, np. `"pre"` albo `"main"` |
| `group` | litera bloku: A1 i A2 mają `"A"`, B1 ma `"B"` |
| `planned` | plan: `sets` (serie, np. `"2-3"`), `amount` (powtórzenia, sekundy albo metry, np. `"8-12"`), `seconds` (tylko przy `repsTime`), `weight` (np. `"45-50"`), `rest` (przerwa w sekundach), `note` (reszta, np. „RIR 1”, „tempo 3131”) |
| `sets` | wyniki, każda seria osobno: `amount`, `weight`, `seconds` (tylko przy `repsTime`) |
| `remark` | moja uwaga z tego treningu |
| `measure`, `weight`, `unit`, `perSide` | tylko gdy w tym jednym treningu było inaczej niż na liście `exercises`, np. tym razem na czas albo w lbs |

Serie i przerwę całego bloku (np. „x2-3 / 120 sek. przerwy”) wpisz przy każdym jego ćwiczeniu. W `planned` zakres jest tekstem (`"8-12"`), a jedna liczba może być liczbą (`8`). W `sets` są zawsze zwykłe liczby.

## Przykład

Notatka osoby „Ola”:

```
#7 góra    maj 2026
pre
A1 hollow body / 30 sek
x2 / 60 sek. przerwy
main
A1 dumbell bench press / 8-12 pow. / RIR 1 / 14 kg
14 na 12
16 na 9
A2 sl rdl / 6 pow. na stronę / wolno w dół
20 kg
x2-3 / 120 sek. przerwy
```

Wynik:

```json
{
  "app": "dziennik-trenera-import",
  "version": 1,
  "exercises": [
    { "name": "hollow body", "category": "Core", "measure": "time", "weight": "none" },
    { "name": "dumbbell bench press", "aliases": ["dumbell bench press"], "category": "Hor push", "measure": "reps", "weight": "perHand" },
    { "name": "sl rdl", "category": "Hamstringi", "measure": "reps", "weight": "total", "perSide": true }
  ],
  "clients": [
    {
      "name": "Ola",
      "workouts": [
        {
          "name": "#7", "title": "góra", "date": "2026-05",
          "exercises": [
            { "name": "hollow body", "section": "pre", "group": "A", "planned": { "sets": 2, "amount": 30, "rest": 60 } },
            { "name": "dumbell bench press", "section": "main", "group": "A", "planned": { "sets": "2-3", "amount": "8-12", "weight": 14, "rest": 120, "note": "RIR 1" }, "sets": [{ "amount": 12, "weight": 14 }, { "amount": 9, "weight": 16 }] },
            { "name": "sl rdl", "section": "main", "group": "A", "planned": { "sets": "2-3", "amount": 6, "rest": 120, "note": "wolno w dół" }, "sets": [{ "weight": 20 }] }
          ]
        }
      ]
    }
  ]
}
```

## Gdy materiału jest dużo

Nie skracaj i nie pomijaj treningów. Podziel pracę na części po około 10–15 treningów i oddawaj osobne pliki: `import-1.json`, `import-2.json` i tak dalej. Wczytam je po kolei. Każda część ma być kompletnym plikiem z własną listą `exercises` wszystkich ćwiczeń, które się w niej pojawiają. W każdej części używaj dokładnie tych samych imion, nazw ćwiczeń i ustawień oraz numeruj treningi dalej, nie od nowa. Po każdej części napisz, co już jest gotowe i co zostało.

## Zanim oddasz plik

Jeżeli przy jakiejś osobie nie ma żadnych dat, zapytaj mnie, kiedy mniej więcej był jej pierwszy i ostatni trening. Odpowiedź wpisz jako `date` z `"approx": true` tylko przy tych dwóch, resztę zostaw bez daty: aplikacja rozłoży je po kolei. Potem sprawdź, najlepiej uruchamiając kod:

- plik jest poprawnym JSON-em i nie jest ucięty
- każda nazwa ćwiczenia z treningów jest na liście `exercises` albo w `aliases`, a żadna nie powtarza się przy dwóch ćwiczeniach
- liczba treningów każdej osoby zgadza się z notatkami
- nie ma nazwisk, telefonów, adresów e-mail ani informacji o zdrowiu

W odpowiedzi podaj: plik, liczbę treningów każdej osoby, listę „Do sprawdzenia” i osobno listę „Zdrowie” do ręcznego wpisania.
