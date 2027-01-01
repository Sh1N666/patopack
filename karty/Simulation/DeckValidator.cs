using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Karty.Models;

namespace Karty.Simulation;

public static class DeckValidator
{
    private static readonly CultureInfo PlCulture = new("pl-PL");
    private static readonly string[] ExpectedSpices = ["neutral", "funny", "unhinged"];
    private static readonly HashSet<string> ValidSpiceSet = new(ExpectedSpices, StringComparer.OrdinalIgnoreCase);

    private static readonly Regex UnderscoreRunRegex = new(@"_+", RegexOptions.Compiled);
    private static readonly Regex BracketBlankRegex = new(@"\[[^\]]*\]", RegexOptions.Compiled);
    private static readonly Regex PunctuationRegex = new(@"[.,!?;:""'„”«»()\-—–…/\\]+", RegexOptions.Compiled);
    private static readonly Regex WhitespaceRegex = new(@"\s+", RegexOptions.Compiled);

    private static readonly (string Name, Regex Pattern)[] ImpersonalViolationRegexes =
    [
        ("czasownik_1_2_os_przeszly", new Regex(@"\b(?!ciałem\b|hasłem\b|stołem\b|kościołem\b|masłem\b|krzesłem\b|mydłem\b|światłem\b|szkłem\b|złem\b|czołem\b|kołem\b|żalem\b|szalem\b|balem\b)\w+(łem|łam|łeś|łaś|liśmy|łyśmy)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("czasownik_1_2_os_poczatek", new Regex(@"^(jestem|mam|chcę|muszę|robię|widzę|idę|piję|śpię|myślę|czuję|wracam|jesteś|masz|musisz)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("fraza_kiedy_1_os", new Regex(@"\bkiedy (wracam|idę|budzę|widzę|piję)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled))
    ];

    private static readonly (string Name, Regex Pattern)[] HumanizerPatterns =
    [
        ("nie tylko ... ale", new Regex(@"nie tylko .* ale", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("coś więcej niż", new Regex(@"coś więcej niż", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("ostatecznie", new Regex(@"\bostatecznie\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("kluczow(y|a|e)", new Regex(@"\bkluczow(y|a|e)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("niesamowit(y|a|e)", new Regex(@"\bniesamowit(y|a|e)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("krajobraz", new Regex(@"\bkrajobraz\w*\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("gobelin", new Regex(@"\bgobelin\w*\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("testament czegoś (AI trope)", new Regex(@"\b(jest|stanowi|pozostaje)\s+testamentem\b|\btestament(em)?\s+(dla|do|tego|naszej)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)),
        ("w świecie gdzie", new Regex(@"\bw świecie,?\s+gdzie\b", RegexOptions.IgnoreCase | RegexOptions.Compiled))
    ];

    private static readonly HashSet<string> UniversalContextTags = new(StringComparer.OrdinalIgnoreCase)
    {
        "any", "all", "universal", "general", "ogólny", "ogolny", "uniwersalny", "wszystko"
    };

    private static readonly Regex ClauseStarterRegex = new(@"^(a|i|ale|bo|ponieważ|żeby|gdy|kiedy|że|czy|lecz|więc)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    internal readonly record struct PairCompatibilityResult(double Score, bool IsGood, string SpiceRelation, bool SharedContext);

    public static int Run(string deckPath)
    {
        Console.WriteLine("============================================================");
        Console.WriteLine("WALIDATOR TALII KART (DeckValidator)");
        Console.WriteLine("============================================================");
        Console.WriteLine($"Plik: {deckPath}");

        if (!File.Exists(deckPath))
        {
            Console.WriteLine($"[FAIL] Nie znaleziono pliku talii: {deckPath}");
            return 1;
        }

        DeckFile? deck;
        try
        {
            string json = File.ReadAllText(deckPath, Encoding.UTF8);
            deck = JsonSerializer.Deserialize<DeckFile>(json, new JsonSerializerOptions
            {
                PropertyNameCaseInsensitive = true
            });
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[FAIL] Błąd parsowania JSON: {ex.Message}");
            return 1;
        }

        if (deck is null)
        {
            Console.WriteLine("[FAIL] Zdeserializowana talia jest null.");
            return 1;
        }

        var black = deck.Black ?? [];
        var white = deck.White ?? [];
        var packs = deck.Packs ?? [];

        Console.WriteLine($"Paczki: {packs.Count} | Czarne: {black.Count} | Białe: {white.Count}");
        Console.WriteLine();

        int errors = 0;
        int warnings = 0;

        // Sanity check for empty IDs / texts / duplicate IDs
        var badEntries = new List<string>();
        var blackIds = new HashSet<string>(StringComparer.Ordinal);
        var whiteIds = new HashSet<string>(StringComparer.Ordinal);
        foreach (var c in black)
        {
            if (string.IsNullOrWhiteSpace(c.Id) || string.IsNullOrWhiteSpace(c.Text))
                badEntries.Add($"[Czarna] puste ID lub tekst (id='{c.Id}')");
            else if (!blackIds.Add(c.Id))
                badEntries.Add($"[Czarna] zduplikowane ID: '{c.Id}'");
        }
        foreach (var c in white)
        {
            if (string.IsNullOrWhiteSpace(c.Id) || string.IsNullOrWhiteSpace(c.Text))
                badEntries.Add($"[Biała] puste ID lub tekst (id='{c.Id}')");
            else if (!whiteIds.Add(c.Id))
                badEntries.Add($"[Biała] zduplikowane ID: '{c.Id}'");
        }
        if (badEntries.Count > 0)
        {
            errors++;
            Console.WriteLine($"[FAIL] 0. Integralność pól/ID: wykryto {badEntries.Count} problemów.");
            foreach (var item in badEntries.Take(10))
                Console.WriteLine($"   - {item}");
            Console.WriteLine();
        }

        // 1. Card counts
        Console.WriteLine("1. Liczba kart");
        CheckCount("Czarne", black.Count, 300, 500, 380, 460, ref errors, ref warnings);
        CheckCount("Białe", white.Count, 950, 1080, 980, 1060, ref errors, ref warnings);
        Console.WriteLine();

        // 2. Spice distribution
        Console.WriteLine("2. Podział ostrości (cel: ~33.3%, dozwolone: 28%–38%, warn > 3 pp odchylenia)");
        CheckSpiceDistribution("Czarne", black.Select(c => c.Spice).ToList(), ref errors, ref warnings);
        CheckSpiceDistribution("Białe", white.Select(c => c.Spice).ToList(), ref errors, ref warnings);
        CheckSpiceDistribution("Łącznie", black.Select(c => c.Spice).Concat(white.Select(c => c.Spice)).ToList(), ref errors, ref warnings);
        Console.WriteLine();

        // 3. jp2_jkm pack count
        Console.WriteLine("3. Paczka jp2_jkm i rozkład paczek");
        int jp2Black = black.Count(c => string.Equals(c.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase));
        int jp2White = white.Count(c => string.Equals(c.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase));
        if (jp2Black >= 25 && jp2White >= 55)
        {
            Console.WriteLine($"   [PASS] jp2_jkm: czarne={jp2Black} (min 25), białe={jp2White} (min 55)");
        }
        else
        {
            errors++;
            Console.WriteLine($"   [FAIL] jp2_jkm: czarne={jp2Black} (min 25), białe={jp2White} (min 55)");
        }
        var allPackIds = black.Select(c => c.Pack).Concat(white.Select(c => c.Pack))
            .Where(p => !string.IsNullOrWhiteSpace(p))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderBy(p => p, StringComparer.OrdinalIgnoreCase);
        foreach (var pid in allPackIds)
        {
            int pb = black.Count(c => string.Equals(c.Pack, pid, StringComparison.OrdinalIgnoreCase));
            int pw = white.Count(c => string.Equals(c.Pack, pid, StringComparison.OrdinalIgnoreCase));
            Console.WriteLine($"   - {pid}: czarne={pb}, białe={pw}");
        }
        Console.WriteLine();

        // 4. Pick distribution & blanks validation
        Console.WriteLine("4. Rozkład pick oraz poprawność luk ____");
        int pick1 = black.Count(c => c.Pick == 1);
        int pick2 = black.Count(c => c.Pick == 2);
        int pick3 = black.Count(c => c.Pick == 3);
        int pickOther = black.Count(c => c.Pick is < 1 or > 3);
        double blackTotal = Math.Max(1, black.Count);
        double p1Pct = pick1 * 100.0 / blackTotal;
        double p2Pct = pick2 * 100.0 / blackTotal;
        double p3Pct = pick3 * 100.0 / blackTotal;

        CheckRange("pick=1", p1Pct, pick1, 72.0, 88.0, ref errors);
        CheckRange("pick=2", p2Pct, pick2, 10.0, 24.0, ref errors);
        CheckRange("pick=3", p3Pct, pick3, 1.0, 8.0, ref errors);
        if (pickOther > 0)
        {
            errors++;
            Console.WriteLine($"   [FAIL] Karty z nieprawidłowym pick (poza 1–3): {pickOther}");
        }

        var blankIssues = new List<string>();
        foreach (var card in black)
        {
            var runs = UnderscoreRunRegex.Matches(card.Text ?? string.Empty);
            int validBlanks = 0;
            bool hasBrokenRun = false;
            foreach (Match m in runs)
            {
                if (m.Length == 4)
                    validBlanks++;
                else
                    hasBrokenRun = true;
            }

            bool hasBracketBlank = BracketBlankRegex.IsMatch(card.Text ?? string.Empty);
            if (hasBrokenRun)
                blankIssues.Add($"{card.Id} (zepsuta luka '_' != 4): {card.Text}");
            if (hasBracketBlank)
                blankIssues.Add($"{card.Id} (nawias [...]): {card.Text}");

            bool pickOk = card.Pick switch
            {
                1 => validBlanks is 0 or 1,
                2 => validBlanks == 2,
                3 => validBlanks == 3,
                _ => false
            };

            if (!pickOk)
                blankIssues.Add($"{card.Id} (pick={card.Pick}, luk={validBlanks}): {card.Text}");
        }

        if (blankIssues.Count == 0)
        {
            Console.WriteLine("   [PASS] Wszystkie luki ____ i wartości pick są w pełni spójne.");
        }
        else
        {
            errors++;
            Console.WriteLine($"   [FAIL] Wykryto {blankIssues.Count} problemów z lukami / pick:");
            foreach (var issue in blankIssues.Take(15))
                Console.WriteLine($"      - {issue}");
        }
        Console.WriteLine();

        // 5. Exact duplicates & near duplicates (Jaccard >= 0.84)
        Console.WriteLine("5. Duplikaty dokładne oraz bliskie (Jaccard słów >= 0.84)");
        CheckDuplicates("Czarne", black.Select(c => (c.Id, c.Text)).ToList(), ref errors, ref warnings);
        CheckDuplicates("Białe", white.Select(c => (c.Id, c.Text)).ToList(), ref errors, ref warnings);
        Console.WriteLine();

        // 6. Impersonal white cards test
        Console.WriteLine("6. Test bezosobowości białych kart (cel >= 95%, warn 85–95%, fail < 85%)");
        var personalHits = new List<(string Id, string Rule, string Match, string Text)>();
        foreach (var card in white)
        {
            string? rule;
            string? matchText;
            if (HasPersonalForm(card.Text, out rule, out matchText))
                personalHits.Add((card.Id, rule!, matchText!, card.Text));
        }

        double whiteTotal = Math.Max(1, white.Count);
        double impersonalPct = (white.Count - personalHits.Count) * 100.0 / whiteTotal;
        if (impersonalPct >= 95.0)
        {
            Console.WriteLine($"   [PASS] Bez osobowych zwrotów: {white.Count - personalHits.Count}/{white.Count} ({impersonalPct:F2}%)");
        }
        else if (impersonalPct >= 85.0)
        {
            warnings++;
            Console.WriteLine($"   [WARN] Bez osobowych zwrotów: {white.Count - personalHits.Count}/{white.Count} ({impersonalPct:F2}%) — poniżej celu 95%");
        }
        else
        {
            errors++;
            Console.WriteLine($"   [FAIL] Bez osobowych zwrotów: {white.Count - personalHits.Count}/{white.Count} ({impersonalPct:F2}%) — poniżej progu 85%");
        }
        if (personalHits.Count > 0)
        {
            Console.WriteLine($"   Wyjątki (max 15 z {personalHits.Count}):");
            foreach (var hit in personalHits.Take(15))
                Console.WriteLine($"      - [{hit.Id}] ({hit.Rule}: '{hit.Match}') {hit.Text}");
        }
        Console.WriteLine();

        // 7. Humanizer AI-slop scan
        Console.WriteLine("7. Skan humanizer (wzorce AI-slopu)");
        var slopHits = new List<(string Side, string Id, string Rule, string Text)>();
        ScanHumanizer("Czarna", black.Select(c => (c.Id, c.Text)), slopHits);
        ScanHumanizer("Biała", white.Select(c => (c.Id, c.Text)), slopHits);

        if (slopHits.Count == 0)
        {
            Console.WriteLine("   [PASS] Zero trafień wzorców AI-slopu.");
        }
        else
        {
            warnings++;
            Console.WriteLine($"   [WARN] Znaleziono {slopHits.Count} trafień AI-slopu (max 15):");
            foreach (var hit in slopHits.Take(15))
                Console.WriteLine($"      - [{hit.Side} {hit.Id}] ({hit.Rule}) {hit.Text}");
        }
        Console.WriteLine();

        // 8. Contextual-grammatical compatibility on 10,000 random pairs
        Console.WriteLine("8. Zgodność gramatyczno-kontekstowa (10 000 losowych par czarna + biała)");
        const int sampleCount = 10_000;
        if (black.Count == 0 || white.Count == 0)
        {
            errors++;
            Console.WriteLine("   [FAIL] Brak kart do wykonania testu par.");
        }
        else
        {
            var rng = new Random(42);
            double scoreSum = 0.0;
            int goodCount = 0;
            int sameSpiceCount = 0, sameSpiceGood = 0;
            int adjSpiceCount = 0, adjSpiceGood = 0;
            int oppSpiceCount = 0, oppSpiceGood = 0;
            var bestSamples = new List<(double Score, string Black, string White)>();
            var worstSamples = new List<(double Score, string Black, string White)>();

            for (int i = 0; i < sampleCount; i++)
            {
                var bc = black[rng.Next(black.Count)];
                var wc = white[rng.Next(white.Count)];
                var res = EvaluatePairCompatibility(bc, wc);
                scoreSum += res.Score;
                if (res.IsGood)
                    goodCount++;

                switch (res.SpiceRelation)
                {
                    case "same":
                        sameSpiceCount++;
                        if (res.IsGood) sameSpiceGood++;
                        break;
                    case "adjacent":
                        adjSpiceCount++;
                        if (res.IsGood) adjSpiceGood++;
                        break;
                    default:
                        oppSpiceCount++;
                        if (res.IsGood) oppSpiceGood++;
                        break;
                }

                if (bestSamples.Count < 3 && res.Score >= 0.92)
                    bestSamples.Add((res.Score, bc.Text, wc.Text));
                else if (worstSamples.Count < 3 && res.Score < 0.70)
                    worstSamples.Add((res.Score, bc.Text, wc.Text));
            }

            double avgScore = scoreSum / sampleCount;
            double goodPct = goodCount * 100.0 / sampleCount;
            string status = goodPct >= 85.0 ? "PASS" : goodPct >= 75.0 ? "WARN" : "FAIL";
            if (status == "WARN") warnings++;
            if (status == "FAIL") errors++;

            Console.WriteLine($"   [{status}] Średni score: {avgScore:F3} | Dobra zgodność (>= 0.75): {goodCount}/{sampleCount} ({goodPct:F2}%) [cel >= 85%]");
            Console.WriteLine($"   - Ta sama ostrość:     {sameSpiceGood}/{sameSpiceCount} ({Percent(sameSpiceGood, sameSpiceCount):F1}%)");
            Console.WriteLine($"   - Sąsiednia ostrość:   {adjSpiceGood}/{adjSpiceCount} ({Percent(adjSpiceGood, adjSpiceCount):F1}%)");
            Console.WriteLine($"   - Skrajna ostrość:     {oppSpiceGood}/{oppSpiceCount} ({Percent(oppSpiceGood, oppSpiceCount):F1}%)");
            Console.WriteLine("   Przykłady wysokiej zgodności:");
            foreach (var s in bestSamples)
                Console.WriteLine($"      - ({s.Score:F2}) {s.Black}  ->  {s.White}");
            if (worstSamples.Count > 0)
            {
                Console.WriteLine("   Przykłady niskiej zgodności:");
                foreach (var s in worstSamples)
                    Console.WriteLine($"      - ({s.Score:F2}) {s.Black}  ->  {s.White}");
            }
        }

        Console.WriteLine();
        Console.WriteLine("------------------------------------------------------------");
        Console.WriteLine($"PODSUMOWANIE: błędy={errors}, ostrzeżenia={warnings} => {(errors == 0 ? "PASS" : "FAIL")}");
        Console.WriteLine("------------------------------------------------------------");
        return errors == 0 ? 0 : 1;
    }

    internal static PairCompatibilityResult EvaluatePairCompatibility(BlackCard black, WhiteCard white)
    {
        if (string.IsNullOrWhiteSpace(black.Text) || string.IsNullOrWhiteSpace(white.Text))
            return new PairCompatibilityResult(0.0, false, "opposite", false);

        double score = 0.35;

        // 1. Impersonality check on white card (critical for Polish grammar)
        bool isPersonal = HasPersonalForm(white.Text, out _, out _);
        score += isPersonal ? -0.25 : 0.20;

        // 2. White formatting hygiene
        if (white.Text.Contains("____", StringComparison.Ordinal))
            score -= 0.40;

        // 3. Slot / form grammatical compatibility
        string slot = (black.SlotType ?? string.Empty).Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(slot))
        {
            if (black.Text.TrimEnd().EndsWith('?')) slot = "question";
            else if (black.Text.TrimEnd().EndsWith(':')) slot = "colon";
            else if (black.Text.Contains("____", StringComparison.Ordinal)) slot = "nominative";
            else slot = "question";
        }

        string form = (white.Form ?? "noun_phrase").Trim().ToLowerInvariant();
        bool nounLike = form is "noun_phrase" or "noun" or "gerund" or "person" or "concept" or "activity" or "object" or "event" or "place" or "phrase";
        bool clauseLike = form is "clause" or "sentence" or "verb_phrase" or "action";
        bool startsWithClauseConnector = ClauseStarterRegex.IsMatch(white.Text.TrimStart());
        bool endsWithExclaimOrQuestion = white.Text.TrimEnd().EndsWith('!') || white.Text.TrimEnd().EndsWith('?');

        if (slot is "question" or "colon")
        {
            if (nounLike && !startsWithClauseConnector)
                score += 0.15;
            else if (clauseLike && !isPersonal)
                score += 0.10;
            else if (startsWithClauseConnector && slot == "colon")
                score -= 0.05;
            else
                score += 0.05;
        }
        else if (slot is "nominative" or "blank" or "fill_blank" or "statement")
        {
            if (nounLike && !endsWithExclaimOrQuestion)
                score += 0.15;
            else if (!isPersonal && !startsWithClauseConnector)
                score += 0.10;
            else
                score -= 0.10;
        }
        else
        {
            // Other specific grammatical slots (e.g. accusative/instrumental/genitive/locative)
            score += nounLike && !isPersonal ? 0.12 : 0.05;
        }

        // 4. Context overlap
        bool sharedContext = false;
        var bCtx = black.Context?.Where(t => !string.IsNullOrWhiteSpace(t)).Select(t => t.Trim().ToLowerInvariant()).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var wCtx = white.Context?.Where(t => !string.IsNullOrWhiteSpace(t)).Select(t => t.Trim().ToLowerInvariant()).ToHashSet(StringComparer.OrdinalIgnoreCase);

        if (bCtx is { Count: > 0 } && wCtx is { Count: > 0 })
        {
            bool hasUniversal = bCtx.Overlaps(UniversalContextTags) || wCtx.Overlaps(UniversalContextTags);
            int overlap = bCtx.Intersect(wCtx, StringComparer.OrdinalIgnoreCase).Count();
            if (overlap >= 2)
            {
                score += 0.22;
                sharedContext = true;
            }
            else if (overlap == 1)
            {
                score += 0.18;
                sharedContext = true;
            }
            else if (hasUniversal)
            {
                score += 0.12;
                sharedContext = true;
            }
        }
        else
        {
            score += 0.06;
        }

        // 5. Spice alignment
        string spiceRel = GetSpiceRelation(black.Spice, white.Spice);
        score += spiceRel switch
        {
            "same" => 0.12,
            "adjacent" => 0.08,
            _ => 0.03
        };

        // 6. Special thematic pack synergy (avoid double-counting neutral/funny/unhinged)
        if (!string.IsNullOrWhiteSpace(black.Pack)
            && !ValidSpiceSet.Contains(black.Pack)
            && string.Equals(black.Pack, white.Pack, StringComparison.OrdinalIgnoreCase))
        {
            score += 0.05;
        }

        double clamped = Math.Clamp(score, 0.0, 1.0);
        return new PairCompatibilityResult(clamped, clamped >= 0.75, spiceRel, sharedContext);
    }

    internal static bool HasPersonalForm(string text, out string? ruleName, out string? matchedText)
    {
        string trimmed = (text ?? string.Empty).Trim();
        foreach (var (name, pattern) in ImpersonalViolationRegexes)
        {
            var match = pattern.Match(trimmed);
            if (match.Success)
            {
                ruleName = name;
                matchedText = match.Value;
                return true;
            }
        }
        ruleName = null;
        matchedText = null;
        return false;
    }

    internal static string NormalizeText(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
            return string.Empty;

        string replaced = UnderscoreRunRegex.Replace(text, " BLANK ");
        replaced = replaced.ToLower(PlCulture);
        replaced = PunctuationRegex.Replace(replaced, " ");
        replaced = WhitespaceRegex.Replace(replaced, " ").Trim();
        return replaced;
    }

    private static string GetSpiceRelation(string? a, string? b)
    {
        int ra = SpiceRank(a);
        int rb = SpiceRank(b);
        if (ra < 0 || rb < 0) return "adjacent";
        int diff = Math.Abs(ra - rb);
        return diff switch
        {
            0 => "same",
            1 => "adjacent",
            _ => "opposite"
        };
    }

    private static int SpiceRank(string? spice) => (spice ?? string.Empty).Trim().ToLowerInvariant() switch
    {
        "neutral" => 0,
        "funny" => 1,
        "unhinged" => 2,
        _ => -1
    };

    private static void CheckCount(string label, int count, int minOk, int maxOk, int minIdeal, int maxIdeal, ref int errors, ref int warnings)
    {
        if (count < minOk || count > maxOk)
        {
            errors++;
            Console.WriteLine($"   [FAIL] {label}: {count} (wymagane {minOk}–{maxOk}, idealnie {minIdeal}–{maxIdeal})");
        }
        else if (count < minIdeal || count > maxIdeal)
        {
            warnings++;
            Console.WriteLine($"   [WARN] {label}: {count} (OK {minOk}–{maxOk}, ale poza ideałem {minIdeal}–{maxIdeal})");
        }
        else
        {
            Console.WriteLine($"   [PASS] {label}: {count} (idealny zakres {minIdeal}–{maxIdeal})");
        }
    }

    private static void CheckSpiceDistribution(string label, IReadOnlyList<string> spices, ref int errors, ref int warnings)
    {
        double total = Math.Max(1, spices.Count);
        var unexpected = spices.Where(s => !ValidSpiceSet.Contains(s ?? string.Empty)).ToList();
        var parts = new List<string>();
        bool failed = false;
        bool warned = false;

        foreach (var spice in ExpectedSpices)
        {
            int count = spices.Count(s => string.Equals(s, spice, StringComparison.OrdinalIgnoreCase));
            double pct = count * 100.0 / total;
            double dev = Math.Abs(pct - (100.0 / 3.0));
            string tag = "OK";
            if (pct < 28.0 || pct > 38.0)
            {
                failed = true;
                tag = "FAIL";
            }
            else if (dev > 3.0)
            {
                warned = true;
                tag = "WARN";
            }
            parts.Add($"{spice}={count} ({pct:F1}%, Δ{dev:F1}pp {tag})");
        }

        if (unexpected.Count > 0)
        {
            failed = true;
            parts.Add($"nieznane={unexpected.Count} (FAIL)");
        }

        string overall = failed ? "FAIL" : warned ? "WARN" : "PASS";
        if (failed) errors++;
        else if (warned) warnings++;

        Console.WriteLine($"   [{overall}] {label}: {string.Join(" | ", parts)}");
    }

    private static void CheckRange(string label, double pct, int count, double minPct, double maxPct, ref int errors)
    {
        if (pct >= minPct && pct <= maxPct)
        {
            Console.WriteLine($"   [PASS] {label}: {count} ({pct:F2}%, zakres {minPct:F0}%–{maxPct:F0}%)");
        }
        else
        {
            errors++;
            Console.WriteLine($"   [FAIL] {label}: {count} ({pct:F2}%, wymagany zakres {minPct:F0}%–{maxPct:F0}%)");
        }
    }

    private static void CheckDuplicates(string label, IReadOnlyList<(string Id, string Text)> cards, ref int errors, ref int warnings)
    {
        var byNorm = new Dictionary<string, List<(string Id, string Text)>>(StringComparer.Ordinal);
        var tokensByCard = new List<(string Id, string Text, string Norm, HashSet<string> Tokens)>(cards.Count);

        foreach (var card in cards)
        {
            string norm = NormalizeText(card.Text);
            if (!byNorm.TryGetValue(norm, out var list))
            {
                list = [];
                byNorm[norm] = list;
            }
            list.Add(card);

            var tokens = norm.Split(' ', StringSplitOptions.RemoveEmptyEntries)
                .ToHashSet(StringComparer.Ordinal);
            tokensByCard.Add((card.Id, card.Text, norm, tokens));
        }

        var exactGroups = byNorm.Where(kv => kv.Value.Count > 1).ToList();
        if (exactGroups.Count == 0)
        {
            Console.WriteLine($"   [PASS] {label} — dokładnie 0 znormalizowanych duplikatów.");
        }
        else
        {
            errors++;
            Console.WriteLine($"   [FAIL] {label} — znaleziono {exactGroups.Count} grup dokładnych duplikatów:");
            foreach (var grp in exactGroups.Take(10))
            {
                string ids = string.Join(", ", grp.Value.Select(v => v.Id));
                Console.WriteLine($"      - [{ids}] \"{grp.Value[0].Text}\"");
            }
        }

        var nearDupes = new List<(double Similarity, string IdA, string TextA, string IdB, string TextB)>();
        for (int i = 0; i < tokensByCard.Count; i++)
        {
            var a = tokensByCard[i];
            if (a.Tokens.Count == 0) continue;

            for (int j = i + 1; j < tokensByCard.Count; j++)
            {
                var b = tokensByCard[j];
                if (b.Tokens.Count == 0) continue;
                if (a.Norm == b.Norm) continue;

                int minSize = Math.Min(a.Tokens.Count, b.Tokens.Count);
                int maxSize = Math.Max(a.Tokens.Count, b.Tokens.Count);
                if (minSize < 0.84 * maxSize)
                    continue;

                int intersection = 0;
                var smaller = a.Tokens.Count <= b.Tokens.Count ? a.Tokens : b.Tokens;
                var larger = a.Tokens.Count <= b.Tokens.Count ? b.Tokens : a.Tokens;
                foreach (var token in smaller)
                {
                    if (larger.Contains(token))
                        intersection++;
                }

                int union = a.Tokens.Count + b.Tokens.Count - intersection;
                if (union == 0) continue;
                double jaccard = (double)intersection / union;
                if (jaccard >= 0.84)
                    nearDupes.Add((jaccard, a.Id, a.Text, b.Id, b.Text));
            }
        }

        if (nearDupes.Count == 0)
        {
            Console.WriteLine($"   [PASS] {label} — brak bliskich duplikatów (Jaccard >= 0.84).");
        }
        else
        {
            warnings++;
            Console.WriteLine($"   [WARN] {label} — {nearDupes.Count} par bliskich duplikatów (max 10):");
            foreach (var nd in nearDupes.OrderByDescending(x => x.Similarity).Take(10))
                Console.WriteLine($"      - ({nd.Similarity:F2}) [{nd.IdA}] \"{nd.TextA}\"  <~>  [{nd.IdB}] \"{nd.TextB}\"");
        }
    }

    private static void ScanHumanizer(string side, IEnumerable<(string Id, string Text)> cards, List<(string Side, string Id, string Rule, string Text)> hits)
    {
        foreach (var (id, rawText) in cards)
        {
            string text = rawText ?? string.Empty;
            foreach (var (ruleName, pattern) in HumanizerPatterns)
            {
                if (pattern.IsMatch(text))
                    hits.Add((side, id, ruleName, text));
            }

            int emDashCount = 0;
            foreach (char ch in text)
            {
                if (ch == '—') emDashCount++;
            }
            if (emDashCount >= 2)
                hits.Add((side, id, $"pauza '—' x{emDashCount}", text));
        }
    }

    private static double Percent(int part, int total) => total == 0 ? 0.0 : part * 100.0 / total;
}
