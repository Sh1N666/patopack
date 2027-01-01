# Raport symulacji Party Games

- **Data (UTC):** 2027-01-01 13:30:22
- **Seed:** `20270101`
- **Katalog danych:** `/home/milosz/RiderProjects/karty/karty/Data/party`
- **Scenariusze:** **14/14** PASSED
- **Gry:** **70/70** PASSED (5 gier na scenariusz)
- **Wykryte przecieki DTO:** **0**

## Wyniki scenariuszy

| Gra | Tryb | Gracze | Gry OK | Przecieki | Śr. kroki/ticki | Status | Uwagi |
|---|---|---:|---:|---:|---:|---|---|
| `fibbage` | `standard` | 3P | 5/5 | 0 | 15.0 | **PASS** | truth-reject×5, zero-leak |
| `fibbage` | `standard` | 4P | 5/5 | 0 | 15.0 | **PASS** | truth-reject×5, zero-leak |
| `roast` | `standard` | 3P | 5/5 | 0 | 12.0 | **PASS** | Janusz Bot, gold/silver, {PLAYER}, zero-leak |
| `roast` | `standard` | 4P | 5/5 | 0 | 12.0 | **PASS** | Janusz Bot, gold/silver, {PLAYER}, zero-leak |
| `draw` | `chain` | 3P | 5/5 | 0 | 18.0 | **PASS** | strokes-vector, showcase×13, voting→finished |
| `draw` | `chain` | 4P | 5/5 | 0 | 27.0 | **PASS** | strokes-vector, showcase×21, voting→finished |
| `draw` | `battle` | 3P | 5/5 | 0 | 6.0 | **PASS** | strokes-vector, zero-leak |
| `draw` | `battle` | 4P | 5/5 | 0 | 6.0 | **PASS** | strokes-vector, zero-leak |
| `spectrum` | `standard` | 3P | 5/5 | 0 | 18.0 | **PASS** | zero-target-leak |
| `spectrum` | `standard` | 4P | 5/5 | 0 | 12.0 | **PASS** | zero-target-leak |
| `rat` | `standard` | 3P | 5/5 | 0 | 9.0 | **PASS** | vote/last-chance, rat_guess-panic, rat_escaped, zero-leak |
| `rat` | `standard` | 4P | 5/5 | 0 | 9.0 | **PASS** | vote/last-chance, rat_guess-panic, rat_escaped, zero-leak |
| `curve` | `realtime-30hz` | 3P | 5/5 | 0 | 3423.4 | **PASS** | 30Hz-json×66, 30Hz-json×58, 30Hz-json×52, 30Hz-json×60, 30Hz-json×56 |
| `curve` | `realtime-30hz` | 4P | 5/5 | 0 | 3357.8 | **PASS** | 30Hz-json×60, 30Hz-json×63, 30Hz-json×50, 30Hz-json×52, 30Hz-json×62 |

## Podsumowanie

Zero deadlocków, zero wyjątków, zero przecieków sekretów przed fazą reveal. Wszystko przeszło czysto.
