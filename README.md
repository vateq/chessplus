# Szachy Plus

Rozszerzenie do Brave/Chrome dla Chess.com: boks gracza, peak i przyrost elo przy graczach oraz darmowy przegląd partii.

Nieoficjalny projekt, niezwiązany z Chess.com. W trakcie gry nie podpowiada ruchów: silnik rusza dopiero po zakończonej partii.

## Instalacja
1. Pobierz [extension.zip](https://github.com/vateq/chessplus/raw/main/extension.zip) i rozpakuj do osobnego folderu.
1. Otwórz `brave://extensions` i włącz **Tryb dewelopera** (prawy górny róg).
1. Kliknij **Załaduj rozpakowane** i wskaż rozpakowany folder (ten, w którym jest `manifest.json`).
1. Odśwież kartę z Chess.com. Ustawienia są pod ikoną rozszerzenia.

Folderu nie można potem usunąć ani przenieść, bo Brave czyta wtyczkę prosto z niego.

## Skąd są dane
- Statystyki: publiczne API Chess.com. Archiwa partii odświeżają się tam z opóźnieniem.
- Przegląd: Stockfish 18 Lite na Twoim komputerze. Działa dopiero, gdy serwer Chess.com potwierdzi koniec partii.

## Klasyfikacja
Zmieniony fork klasyfikatora [WintrChess](https://github.com/WintrCat/wintrchess) (GPL-3.0), przerobiony w grudniu 2026, z progami utraty punktów z pomocy Chess.com oraz ocenami „Przeoczenie” i „Podchwytliwy”.
Krzywa szans i dokładność są dopasowane do jednego prawdziwego przeglądu Chess.com (`test/reference.json`, gracze 2853 i 3442).
„Genialny” to poświęcenie liczone wymianami (`reporter/lib/reporter/utils/sacrifice.ts`), a nie reguła z WintrChess: materiał musi być oddany celowo, nie być i tak stracony i nie wracać od razu.
„Wspaniały” wymaga, by drugi ruch był wyraźnie gorszy w medianie z pięciu najgłębszych poziomów liczenia i nadal na ostatnim z nich. Pamięć silnika jest czyszczona przed każdą pozycją, więc ta sama partia zawsze daje te same oceny.
„Ranking na podstawie partii”, „Kombinacje” i „Strategia” to własne szacunki.
Dla niższych rankingów krzywa jest założeniem, a reguła „Podchwytliwy” przybliżeniem, bo Chess.com ich nie publikuje.

## Budowanie
`npm install && npm run build && npm test`

Gotowy `extension/vendor/reporter.js` powstaje z folderu `reporter`.
Paczka do pobrania: `git archive --format=zip -o extension.zip HEAD:extension`.

## Licencja
GPL-3.0, pełny tekst w pliku `LICENSE`.
- Klasyfikator: na podstawie [WintrChess](https://github.com/WintrCat/wintrchess), GPL-3.0.
- Silnik: niezmieniony [Stockfish.js](https://github.com/nmrugg/stockfish.js) 18.0.7 w wersji Lite, GPL-3.0. Kod źródłowy jest w jego repozytorium.
