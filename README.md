# PATOPACK 2027 · Sylwester Party Pack + Karty Dżentelmenów (PL · LAN · QR)

Imprezowy pakiet **6 dorosłych gier Jackbox-style** plus **Karty Dżentelmenów PL** w sieci lokalnej (**PC = tylko ekran TV/Host, telefony wbijają przez kod QR**). Zbudowany na **ASP.NET Core 10** i **Vue 3** (lokalny bundle ESM — działa w 100% offline, bez Node.js i bez zewnętrznych CDN).

---

## PATOPACK 2027 (6 gier na 3–4 osoby, jeden kod QR na całą noc)

Kliknij **Odpal Ekran TV (6 Gier + QR)** na stronie głównej, zeskanuj kod QR telefonami i przełączaj gry z jednego hubu ze wspólną punktacją **Wielkiego Turnieju Nocy**, **Ruletką Chaosu**, bombami reakcji i **soundboardem** na TV:

| Gra | Opis | Baza (`karty/Data/party/`) |
|---|---|---|
| **Ściema Totalna** (`fibbage`) | Absurdalne prawdziwe fakty + Twoje bujdy + 2 systemowe zmyłki pod 3–4 osoby | `fibbage.pl.json` (**130** pytań) |
| **Trybunał Chamstwa** (`roast`) | Wszyscy na 1 prompt + anonimowy **Janusz Bot** + runda personalnego roastu `{PLAYER}` | `roast.pl.json` (**115** ogólnych + **50** personalnych) |
| **Bazgroły po Promilach** (`draw`) | Głuchy telefon z rysowaniem lub Bitwa + animowany replay na TV i **Zapisz PNG** | `draw.pl.json` (**130** haseł) |
| **Skala Pojebania** (`spectrum`) | Wavelength na 3–4 osoby z tarczą SVG 0–100 (zero przecieków celu) | `spectrum.pl.json` (**130** skal) |
| **Szczur w Pokoju** (`rat`) | Spyfall Blitz z pytaniami kontrolnymi na TV, wykreślanką i Ostatnią Szansą | `rat.pl.json` (**64** lokacje × 6 ról + **115** pytań) |
| **Krzywa Jazda** (`curve`) | Achtung, die Kurve! 60 FPS na TV (server tick 30 Hz), telefony jako pady **LEWO / PRAWO / NITRO** + 6 power-upów | fizyka real-time `CurveEngine.cs` |

Dodatkowe tryby CLI dla Party Packa:

```bash
# Walidacja wszystkich 5 paczek Party (liczność, schemat, duplikaty, zero seksu, AI-slop)
dotnet run --project karty -- --validate-party

# Symulacja wszystkich 6 gier dla 3P i 4P (70 gier, testy braku przecieków i 30 Hz Curve)
dotnet run --project karty -- --simulate-party
```

Wynik symulacji zapisywany jest w [party-simulation-report.md](party-simulation-report.md).

---

## Szybki start

Z katalogu projektu uruchom:

```bash
dotnet run --project karty
```

Możesz też otworzyć rozwiązanie `karty.slnx` w **JetBrains Rider** i nacisnąć **F5**.

- Domyślny port: **`5080`** (serwer nasłuchuje na `0.0.0.0:5080`).
- Zmiana portu: `dotnet run --project karty -- --port 8080` albo zmienna środowiskowa `PORT=8080`.
- Przy starcie w terminalu wyświetlą się: lokalny adres LAN, kompaktowy **kod QR** do zeskanowania telefonem oraz podpowiedź firewalld dla Fedory.

### Gra w sieci lokalnej (LAN + kod QR)

1. Upewnij się, że laptop/TV i telefony są w tej samej sieci Wi-Fi.
2. Otwórz adres z terminala (np. `http://192.168.1.25:5080`) i kliknij **Odpal Ekran Host / TV (z kodem QR)**.
   - Jeśli masz kilka interfejsów sieciowych (np. Wi-Fi + Docker/VPN), wybierz właściwy adres IP w rozwijanej liście w lobby.
   - Host może tylko wyświetlać ekran TV albo zaznaczyć **Chcę też grać z tego urządzenia** (wtedy ma szufladę **Moja ręka**).
3. Znajomi skanują kod QR telefonem — trafiają prosto do pokoju (`/join/KOD`), wpisują nick i grają.
4. Jeśli na Fedorze telefony nie mogą się połączyć, otwórz port w firewallu:

```bash
sudo firewall-cmd --add-port=5080/tcp
# na stałe:
sudo firewall-cmd --permanent --add-port=5080/tcp && sudo firewall-cmd --reload
```

---

## Talia kart (`karty/Data/cards.pl.json`)

Cała baza została wygenerowana równoległym swarmem agentów, przepuszczona przez zasady skilla [`blader/humanizer`](.agents/skills/humanizer/SKILL.md) (13 równoległych redaktorów), zdeduplikowana i wyrównana:

| Kategoria | Czarne | Białe | Udział |
|---|---:|---:|---:|
| **Neutralne / Codzienny Absurd** (`neutral`) | 142 | 342 | 33,3% |
| **Zabawne / Polska & PYX** (`funny`) + **Specjał: Papież & Korwin-Mikke** (`jp2_jkm`) | 104 + 38 = 142 | 272 + 70 = 342 | 33,3% |
| **Unhinged / Karty Dżentelmenów** (`unhinged`) | 142 | 342 | 33,3% |
| **Razem** | **426** | **1026** | **100%** |

- Rozkład `pick` na czarnych kartach: **Pick 1: 357 (83,8%)**, **Pick 2: 60 (14,1%)**, **Pick 3: 9 (2,1%)**.
- Białe karty są w **100% bezosobowe** (rzeczowniki, frazy rzeczownikowe, rzeczowniki odczasownikowe, bezokoliczniki i koncepty), żeby gładko siadały w czarne setupy.
- `jp2_jkm`: 38 czarnych i 70 białych kart (21:37, kremówki z Wadowic, Barka, rzułta godzina, papamobile, paróweczki, niewidzialna ręka wolnego rynku, muszka, protokół 4,76% i reszta klasyków).
- Zero dokładnych i bliskich duplikatów, zero trafień wzorców AI-slopu.

---

## House Rules i funkcje imprezowe

- **Przełączniki paczek i ostrości** (`neutral`, `funny`, `unhinged`, `jp2_jkm` oraz zaimportowane custom paczki).
- **Dwa tryby oceniania**: klasyczny **Car Kart** (sprawiedliwa rotacja od losowego indeksu) albo **Głosowanie demokratyczne** (głosują wszyscy, nie można głosować na własną kartę).
- **Rando Cardrissian** — bot dobierający losową kartę co rundę (może wygrywać rundy i całą grę!).
- **Pick 2 / Pick 3** — oficjalna zasada *Draw 2, Pick 3* przy kartach na 3 odpowiedzi.
- **Puste karty (write-in)** — własny tekst na telefonie (do 140 znaków), wyłączane lub 0–3 na gracza.
- **Mulligan** — wymiana ręki (`1x gratis` / `za 1 pkt` / `wył`).
- **Timer, kick AFK, pomijanie czekania** — gra nie zablokuje się, gdy ktoś pójdzie do łazienki albo straci zasięg.
- **Auto-reconnect** — trwały token w `localStorage` przywraca rękę i punkty po zablokowaniu ekranu lub odświeżeniu strony.
- **Odkrywanie 1-po-1 na TV** z animacją 3D, **Hall of Fame** zwycięskich kombinacji po końcu gry i efekty dźwiękowe Web Audio API z wyciszeniem (offline).

---

## Edytor kart oraz import / eksport PYX JSON

Wejdź w zakładkę **Talie** (`/decks`), aby:

- wyszukiwać i filtrować wszystkie karty po typie, paczce i ostrości,
- dodawać własne czarne i białe karty (zapisywane do `karty/Data/custom-cards.json`),
- **importować pliki JSON** w 4 formatach:
  1. Klasyczny **Pretend You're Xyzzy** (`{ "black": [...], "white": [...] }`),
  2. **Bloob.io / RottenApples** (`{ "black": [{ "text": ["prefix ", " suffix"] }], "white": [...] }`),
  3. **JSON Against Humanity** (`{ "calls": [...], "responses": [...] }`),
  4. Format `blackCards` / `whiteCards`,
- **eksportować** wybrane paczki do pliku `.json` kompatybilnego z PYX.

---

## Tryby CLI: walidacja i symulacja 10 000 gier

```bash
# Walidacja balansu, duplikatów, luk ____, bezosobowości i wzorców humanizer
dotnet run --project karty -- --validate-deck

# Symulacja 10 000 pełnych gier na prawdziwym GameEngine (6 scenariuszy)
dotnet run --project karty -- --simulate 10000
```

Wynik ostatniej symulacji 10 000 gier zapisany jest w [simulation-report.md](simulation-report.md):

- **10 000 / 10 000** ukończonych gier w **18,16 s** (551 gier/s)
- **0** crashy, **0** deadlocków, **0** naruszeń niezmienników
- Pokrycie talii: **100%** czarnych (426/426) i **100%** białych (1026/1026)
- Rozkład ostrości zagranych kart: **33,33% / 33,32% / 33,36%** (zwycięskie: **33,34% / 33,32% / 33,34%**)
- Maks. odchylenie szans miejsc przy stole: `Standard-4P` 1,56 pp, `Party-8P` 1,30 pp, `Democratic-6P` 1,20 pp, `Endurance-6P-15pts` 0,93 pp.

---

## Co zostało zainstalowane / pobrane

Nie instalowano żadnych pakietów systemowych ani Node.js. Dodane zostały wyłącznie lokalne zasoby w projekcie:

1. **`.agents/skills/humanizer/SKILL.md`** — skill redakcyjny pobrany z [`blader/humanizer`](https://github.com/blader/humanizer) na GitHubie.
2. **`karty/wwwroot/lib/vue.esm-browser.prod.js`** — oficjalny produkcyjny bundle **Vue 3.5.13** ESM (159 KB, z kompilatorem szablonów) do działania 100% offline.
3. **`Net.Codecrete.QrCodeGenerator` v3.2.1** — czysty pakiet NuGet .NET (MIT) dodany do `karty/karty.csproj` do generowania kodów QR (SVG w przeglądarce oraz compact half-block w terminalu).
