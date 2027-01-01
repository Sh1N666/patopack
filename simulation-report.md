# Raport symulacji Karty (10 000 gier)

- **Status**: PASS
- **Talia**: `/home/milosz/RiderProjects/karty/karty/Data/cards.pl.json` (426 czarnych, 1026 białych, 4 paczek)
- **Czas wykonania**: 18,16 s (551 gier/s)
- **Łącznie rozegranych rund**: 260 802

## Podsumowanie ogólne

| Metryka | Wartość |
|---|---:|
| Ukończone gry | 10 000 / 10 000 |
| Wyjątki (crashes) | 0 |
| Deadlocki (> 250 rund) | 0 |
| Naruszenia niezmienników | 0 |
| Rundy/grę (avg / p50 / p95 / min / max) | 26,08 / 21 / 64 / 7 / 83 |
| Rozkład Pick 1 / Pick 2 / Pick 3 | 83,8% / 14,1% / 2,1% |
| Pokrycie czarnych kart (>= 1 raz) | 100,00% (426/426) |
| Pokrycie białych kart (>= 1 raz) | 100,00% (1026/1026) |
| Win rate Rando Cardrissian (3P+Rando) | 853/1500 (56,87%) |
| Zgodność par (10 000 losowych) | avg 0,857, dobre 82,53% |
| Śr. pojawień kart `jp2_jkm` na grę (czarne + białe dobrane) | 15,65 |

## Porównanie scenariuszy

| Scenariusz | Plan | OK | Crash | Deadlock | Viol | Rundy Avg | Min | P50 | P95 | Max | Pick 1/2/3 % | Przetas. C/B | Max Δ miejsca | Rando WR | jp2_jkm/grę |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Standard-4P-Czar | 2500 | 2500 | 0 | 0 | 0 | 18,43 | 9 | 19 | 23 | 25 | 83,8/14,0/2,2 | 0,00/0,00 | 1,56 pp | — | 8,61 |
| Party-8P-Czar | 2000 | 2000 | 0 | 0 | 0 | 30,30 | 11 | 30 | 40 | 47 | 83,7/14,2/2,1 | 0,00/0,00 | 1,30 pp | — | 24,56 |
| Small-3P-Rando | 1500 | 1500 | 0 | 0 | 0 | 17,67 | 7 | 18 | 23 | 25 | 84,0/13,9/2,1 | 0,00/0,00 | 1,44 pp | 56,9% | 6,26 |
| Democratic-6P | 1500 | 1500 | 0 | 0 | 0 | 24,24 | 9 | 25 | 32 | 37 | 84,0/13,9/2,1 | 0,00/0,00 | 1,20 pp | — | 17,67 |
| Chaos-Stress-5P | 1500 | 1500 | 0 | 0 | 0 | 18,63 | 9 | 18 | 26 | 39 | 83,6/14,2/2,2 | 0,00/0,00 | 37,40 pp | — | 9,91 |
| Endurance-6P-15pts | 1000 | 1000 | 0 | 0 | 0 | 63,35 | 37 | 64 | 75 | 83 | 83,7/14,2/2,1 | 0,00/0,00 | 0,93 pp | — | 35,18 |
| **RAZEM** | **10000** | **10000** | **0** | **0** | **0** | **26,08** | **7** | **21** | **64** | **83** | **83,8/14,1/2,1** | **0,00/0,00** | **—** | **56,9%** | **15,65** |

## Statystyki chaosu (`Chaos-Stress-5P`)

| Akcja | Liczba |
|---|---:|
| Disconnecty (`SetPlayerConnected(false)`) | 8 146 |
| Reconnecty (`ReconnectPlayer`) | 7 705 |
| Timeouty AFK (`HandleTimeout`) | 6 574 |
| Pominięcia oczekiwania (`SkipWaiting`) | 2 225 |
| Wymiany ręki (`Mulligan`) | 4 362 |
| Zagrane puste karty write-in | 10 030 |
| Wyrzucenia graczy (`KickPlayer`) | 686 |

## Rozkład zwycięstw per miejsce przy stole

### Standard-4P-Czar (oczekiwane per miejsce ludzkie: 25,00%, max Δ: 1,56 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 612 | 24,48% |
| Seat 1 | 613 | 24,52% |
| Seat 2 | 611 | 24,44% |
| Seat 3 | 664 | 26,56% |

### Party-8P-Czar (oczekiwane per miejsce ludzkie: 12,50%, max Δ: 1,30 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 239 | 11,95% |
| Seat 1 | 248 | 12,40% |
| Seat 2 | 235 | 11,75% |
| Seat 3 | 253 | 12,65% |
| Seat 4 | 253 | 12,65% |
| Seat 5 | 276 | 13,80% |
| Seat 6 | 259 | 12,95% |
| Seat 7 | 237 | 11,85% |

### Small-3P-Rando (oczekiwane per miejsce ludzkie: 33,33%, max Δ: 1,44 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 211 | 32,61% |
| Seat 1 | 225 | 34,78% |
| Seat 2 | 211 | 32,61% |
| Rando Cardrissian (wygrane gry / rundy) | 853 / 8816 | 56,87% gier |

### Democratic-6P (oczekiwane per miejsce ludzkie: 16,67%, max Δ: 1,20 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 232 | 15,47% |
| Seat 1 | 252 | 16,80% |
| Seat 2 | 252 | 16,80% |
| Seat 3 | 243 | 16,20% |
| Seat 4 | 255 | 17,00% |
| Seat 5 | 266 | 17,73% |

### Chaos-Stress-5P (oczekiwane per miejsce ludzkie: 20,00%, max Δ: 37,40 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 861 | 57,40% |
| Seat 1 | 425 | 28,33% |
| Seat 2 | 159 | 10,60% |
| Seat 3 | 43 | 2,87% |
| Seat 4 | 12 | 0,80% |

### Endurance-6P-15pts (oczekiwane per miejsce ludzkie: 16,67%, max Δ: 0,93 pp)

| Miejsce | Wygrane | Udział (%) |
|---|---:|---:|
| Seat 0 | 161 | 16,10% |
| Seat 1 | 160 | 16,00% |
| Seat 2 | 176 | 17,60% |
| Seat 3 | 168 | 16,80% |
| Seat 4 | 159 | 15,90% |
| Seat 5 | 176 | 17,60% |

## Pokrycie talii i równomierność losowań

| Talia | Karty | Użyte >= 1 | Pokrycie | Min | Średnia | Max | StdDev |
|---|---:|---:|---:|---:|---:|---:|---:|
| Czarne | 426 | 426 | 100,00% | 550 | 612,2 | 686 | 21,8 |
| Białe | 1026 | 1026 | 100,00% | 1791 | 1906,6 | 2019 | 36,6 |

## Rozkład ostrości (`neutral`, `funny`, `unhinged`)

| Ostrość | Talia czarne % | Talia białe % | Zagrane czarne % | Zagrane białe % | Zwycięskie białe % |
|---|---:|---:|---:|---:|---:|
| neutral | 33,33% | 33,33% | 33,41% | 33,33% | 33,34% |
| funny | 33,33% | 33,33% | 33,39% | 33,32% | 33,32% |
| unhinged | 33,33% | 33,33% | 33,20% | 33,36% | 33,34% |

- Pojawienia `jp2_jkm` łącznie: czarne=23 193, białe dobrane=133 352, białe zagrane=99 865

## Zgodność kontekstowo-gramatyczna (10 000 losowych par)

| Kategoria | Pary | Dobre (>= 0.75) | Odsetek |
|---|---:|---:|---:|
| Wszystkie losowe pary | 10 000 | 8 253 | 82,53% |
| Ta sama ostrość | 3 295 | 3 222 | 97,78% |
| Sąsiednia ostrość | 4 446 | 4 240 | 95,37% |
| Skrajna ostrość (neutral vs unhinged) | 2 259 | 791 | 35,02% |

## 15 przykładowych zwycięskich kombinacji z symulowanych rund

1. Cukiernia w Wadowicach ma nowy hit zamiast kremówki. Nazywa się **walka na wózki o masło w promocji od poniedziałku.**.  
   *(Standard-4P-Czar, runda 8, pick 1, paczka: `jp2_jkm`, ostrość: `funny` + `funny`)*
2. Prawdziwy dżentelmen śpi w muszce z jednego powodu: **Chujowy dzień już od zimnego prysznica.**.  
   *(Standard-4P-Czar, runda 10, pick 1, paczka: `jp2_jkm`, ostrość: `funny` + `unhinged`)*
3. Co tak wkurzyło kelnera na weselu, że wyrzucił Korwina sprzed baru? **Towarzyski mecz o pietruszkę zakończony awanturą o karnego.**  
   *(Standard-4P-Czar, runda 2, pick 1, paczka: `jp2_jkm`, ostrość: `funny` + `neutral`)*
4. Pielgrzymka autokarowa: do południa **pięćdziesiąt złotych kary za brak podpisu w jednej kratce**, a od 18:00 już tylko **partia brydża na kolanach pod wigilijnym stołem.**.  
   *(Standard-4P-Czar, runda 16, pick 2, paczka: `jp2_jkm`, ostrość: `funny` + `funny/funny`)*
5. Trzy główne punkty programu kolejnej komisji śledczej: **Pytanie o oczekiwania finansowe przy ofercie poniżej minimalnej**, **koguty włączone w drodze po nocnego kebaba** oraz **powrót z domówki bez butów w cudzym szlafroku.**.  
   *(Standard-4P-Czar, runda 19, pick 3, paczka: `funny`, ostrość: `funny` + `funny/funny/unhinged`)*
6. Niewidzialna ręka wolnego rynku wystawiła fakturę. W kosztorysie: **Ręczniki „dla gości”, których nie wolno dotykać** i **nocne turlanie metalowych kulek piętro wyżej.**.  
   *(Standard-4P-Czar, runda 21, pick 2, paczka: `jp2_jkm`, ostrość: `funny` + `neutral/neutral`)*
7. Bilans trzydniówki: w galerii w telefonie **szuflada na rzeczy bez przyszłości**, w sypialni **defetyzm po trzeciej nieudanej próbie podtarcia**, a w papierach na komendzie **chowanie schabowych w serwetkę „dla psa”.**.  
   *(Standard-4P-Czar, runda 15, pick 3, paczka: `unhinged`, ostrość: `unhinged` + `neutral/unhinged/funny`)*
8. Co znalazło się na dnie mojej torebki po weekendzie, z którego pamiętam tylko szatnię? **Siódmy z rzędu „ostatni kieliszek”.**  
   *(Standard-4P-Czar, runda 1, pick 1, paczka: `unhinged`, ostrość: `unhinged` + `unhinged`)*
9. Co wylądowało na scenie podczas koncertu disco polo, że wezwali straż pożarną? **Zapiekanka z dworca odgrzewana trzeci dzień.**  
   *(Standard-4P-Czar, runda 1, pick 1, paczka: `unhinged`, ostrość: `unhinged` + `unhinged`)*
10. Coś, co ciotka dolała do wigilijnego barszczu, że stryj przyznał się do wszystkiego: **Próba odpalenia kabanosa zamiast szluga po wódce.**.  
   *(Standard-4P-Czar, runda 5, pick 1, paczka: `unhinged`, ostrość: `unhinged` + `unhinged`)*
11. Co naprawdę trzymają na zapleczu Lidla, tam gdzie nie ma kamer? **Stół wiejski ogołocony do gołego chleba w dziesięć minut.**  
   *(Standard-4P-Czar, runda 8, pick 1, paczka: `funny`, ostrość: `funny` + `funny`)*
12. Co ZUS robi z twoją składką przez pierwsze pięć minut po wpłacie? **Termin do kardiologa na dzień po pogrzebie.**  
   *(Standard-4P-Czar, runda 16, pick 1, paczka: `funny`, ostrość: `funny` + `unhinged`)*
13. Zabawa oczepinowa, po której DJ stracił wiarę w ludzi: **Skierowanie do specjalisty odrzucone przez jedną cyfrę.**.  
   *(Standard-4P-Czar, runda 10, pick 1, paczka: `funny`, ostrość: `funny` + `funny`)*
14. **Paczka przekierowana do paczkomatu w sąsiednim powiecie** i zimna zapiekanka z dworca PKP: śniadanie mistrzów.  
   *(Standard-4P-Czar, runda 15, pick 1, paczka: `funny`, ostrość: `funny` + `funny`)*
15. Co najbardziej wkurwia taksówkarza, który i tak z łaską podjechał pod klub? **Półgodzinne wachlowanie grilla tekturą po sześciopaku.**  
   *(Standard-4P-Czar, runda 12, pick 1, paczka: `unhinged`, ostrość: `unhinged` + `funny`)*

## Diagnostyka błędów i niezmienników

Brak błędów, deadlocków i naruszeń niezmienników.
