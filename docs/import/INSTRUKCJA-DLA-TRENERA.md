# Jak przenieść notatki z Notion do aplikacji

Trzy kroki: eksport z Notion, zamiana notatek przez Claude, wczytanie pliku. Zacznij od jednej osoby. Resztę zrób dopiero, gdy pierwsza się zgadza.

## 1. Eksport z Notion (najlepiej na komputerze)

1. Otwórz stronę z notatkami jednej osoby.
2. Kliknij `•••` w prawym górnym rogu, potem `Export`.
3. Wybierz format `Markdown & CSV`. Jeśli treningi są na podstronach, włącz `Include subpages`.
4. Kliknij `Export`. Pobierze się plik ZIP. Przy dużych notatkach Notion może przysłać link e-mailem.
5. Rozpakuj ZIP. W środku są pliki z tekstem.

Usuń z plików nazwiska, telefony i adresy e-mail. Zostaw samo imię. Informacje o kontuzjach i zdrowiu najlepiej też usuń: wszystko, co wkleisz, trafia do Claude. Jeśli coś przeoczysz, Claude nie wpisze tego do pliku, tylko wypisze osobno.

## 2. Zamiana przez Claude

1. Otwórz nową rozmowę z Claude i wklej całe polecenie z pliku `POLECENIE-DLA-CLAUDE.md`.
2. Dołącz notatki tej osoby. Gdy Claude nie przyjmie pliku, skopiuj jego tekst i wklej do rozmowy.
3. Odpowiedz na pytania, np. o daty.
4. Pobierz plik `import.json`. Przeczytaj listę „Do sprawdzenia”.
5. Kontuzje z listy „Zdrowie” wpisz sam, na stronie tej osoby w aplikacji.

## 3. Wczytanie do aplikacji

1. Najpierw zrób kopię: na telefonie `⋯` na ekranie Podopieczni, potem **Zapisz kopię do pliku**. Na komputerze to samo jest pod **Dane i konto**.
2. W tym samym oknie stuknij **Wczytaj z pliku** i wskaż `import.json`.
3. Zobaczysz podgląd. Nic nie jest jeszcze zapisane. Sprawdź liczbę treningów każdej osoby.
4. Jeśli możesz już mieć tę osobę, wybierz: dodać do niej czy zrobić nową.
5. Przy podobnych ćwiczeniach wybierz **To samo** albo **Różne**. Nie wiesz? Pomiń. Wrócą później w **Ćwiczenia → Porządek**.
6. Stuknij **Wczytaj**.

Gdy aplikacja pokaże błędy, stuknij **Kopiuj błędy**, wklej je do rozmowy z Claude i poproś o poprawiony plik.

## 4. Sprawdź pierwszą osobę

Otwórz 3–4 treningi i porównaj z notatkami: ciężary, powtórzenia, czy wynik jest „na stronę”, czy „na rękę”. „Bez wyniku” znaczy, że wyniku nie było w notatkach. „Powtórzenia z planu” albo „ciężar z planu” znaczy, że notatka miała tylko drugą połowę wyniku, a resztę aplikacja wzięła z planu. „ok.” przy dacie znaczy datę przybliżoną.

## 5. Reszta osób

Rób po kilka osób naraz. Długie notatki Claude podzieli na części: wczytuj je po kolei. Ten sam plik wczytany drugi raz niczego nie dubluje.

## Coś poszło nie tak

Stuknij **Cofnij import** zaraz po wczytaniu albo później w oknie **Dane i konto**, na tym samym urządzeniu. Zniknie tylko to, co dodał ten plik. Zostanie wszystko, co potem zmieniłeś albo czego użyłeś, także na innym urządzeniu. Jeśli masz konto, cofnięcie wymaga internetu.
