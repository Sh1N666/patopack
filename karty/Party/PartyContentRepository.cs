using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Karty.Party;

public sealed class PartyContentRepository
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private static readonly Regex BannedSexRegex = new(
        @"(\bseks|\brucha|\bporno|\borgazm|\bpenis|\bpochw(a|y|ą|ę|ie|o)\b|\bcyck|\bkutas|\bfiut|\bloda\b|\boral(n|s|\b)|\banal(n|s|\b)|\bbdsm\b|" +
        @"onlyfans|\bkochank|zdrad.{0,20}łóżk|\bmasturb|\berekcj|\bprezerwatyw|\bviagr|\bburdel|" +
        @"\bdziwk|\bstriptiz|\bfetysz|\borgi(a|ę|i|e)\b|\bnimfoman|\bwyrucha|\bwydyma|\bruchan)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex AiSlopRegex = new(
        @"(w dzisiejszych czasach|nie tylko .{1,30}, lecz|kluczowe znaczenie|warto podkreślić|" +
        @"podsumowując|ostatecznie to|w tym kontekście|prawdziwą siłą)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public IReadOnlyList<PartyGameCatalogItem> Catalog { get; } =
    [
        new(
            Id: "fibbage",
            Name: "Ściema Totalna",
            Tagline: "Prawdziwe absurdy. Twoje pojebane kłamstwa.",
            Description: "Wymyśl wiarygodną bujdę do dziwacznego prawdziwego faktu i wkręć resztę stołu. Na 3–4 osoby system dokłada 2 wiarygodne zmyłki.",
            MinPlayers: 2,
            RecommendedPlayers: "3–4 osoby",
            DurationLabel: "~10 min",
            Accent: "#06b6d4",
            Badge: "BLEF",
            Icon: "🤥",
            ModeOptions: []
        ),
        new(
            Id: "roast",
            Name: "Trybunał Chamstwa",
            Tagline: "Wszyscy na jeden prompt + personalny roast.",
            Description: "Każdy dopisuje najostrzejszą ripostę (dołącza anonimowy Janusz Bot). Głosujecie złotem i srebrem. W 3. rundzie leci roast na wybraną osobę z pokoju.",
            MinPlayers: 2,
            RecommendedPlayers: "3–4 osoby",
            DurationLabel: "~8 min",
            Accent: "#ec4899",
            Badge: "ROAST",
            Icon: "🔥",
            ModeOptions: []
        ),
        new(
            Id: "draw",
            Name: "Bazgroły po Promilach",
            Tagline: "Głuchy telefon z rysowaniem i replayem na TV.",
            Description: "Rysujesz palcem na telefonie przeklęte hasła, reszta zgaduje co to kurwa jest, a potem TV odtwarza każdą kreskę na żywo. Możesz zapisać PNG!",
            MinPlayers: 2,
            RecommendedPlayers: "3–4 osoby",
            DurationLabel: "~12 min",
            Accent: "#a855f7",
            Badge: "RYSUNEK",
            Icon: "🎨",
            ModeOptions:
            [
                new("chain", "Łańcuch (Głuchy Telefon)"),
                new("battle", "Bitwa (Ten sam prompt)")
            ]
        ),
        new(
            Id: "spectrum",
            Name: "Skala Pojebania",
            Tagline: "Czytaj chore myśli Psychopaty na tarczy 0–100.",
            Description: "Jedna osoba widzi sekretny punkt na skali i rzuca jedno hasło. Reszta niezależnie kręci swoją wskazówką na telefonie — kto trafi najbliżej, kosi tysiaka.",
            MinPlayers: 2,
            RecommendedPlayers: "3–4 osoby",
            DurationLabel: "~8 min",
            Accent: "#facc15",
            Badge: "MIND-READ",
            Icon: "🎯",
            ModeOptions: []
        ),
        new(
            Id: "rat",
            Name: "Szczur w Pokoju",
            Tagline: "Spyfall Blitz z pytaniami do udupienia.",
            Description: "Wszyscy poza jednym znają chorą polską lokację i swoją rolę. TV co 25s wywołuje parę z brutalnym pytaniem kontrolnym. Szczur ma ostatnią szansę po złapaniu!",
            MinPlayers: 3,
            RecommendedPlayers: "3–4 osoby",
            DurationLabel: "~8 min",
            Accent: "#ef4444",
            Badge: "SZPIEG",
            Icon: "🐀",
            ModeOptions: []
        ),
        new(
            Id: "curve",
            Name: "Krzywa Jazda",
            Tagline: "Achtung die Kurve! Telefony jako pady.",
            Description: "Zero czytania, czysta rzeźnia 60 FPS na TV. Na telefonie masz LEWO, PRAWO i NITRO. Zbieraj power-upy, odwracaj sterowanie rywalom i nie jebnij w ścianę.",
            MinPlayers: 2,
            RecommendedPlayers: "2–4 osoby",
            DurationLabel: "~5 min",
            Accent: "#84cc16",
            Badge: "ARCADE 60FPS",
            Icon: "🐍",
            ModeOptions: []
        )
    ];

    public string PartyDataDir { get; }
    public IReadOnlyList<FibbageQuestion> FibbageQuestions { get; private set; } = [];
    public IReadOnlyList<RoastPromptItem> RoastGeneralPrompts { get; private set; } = [];
    public IReadOnlyList<RoastPromptItem> RoastPlayerPrompts { get; private set; } = [];
    public IReadOnlyList<DrawPromptItem> DrawPrompts { get; private set; } = [];
    public IReadOnlyList<SpectrumScaleItem> SpectrumScales { get; private set; } = [];
    public IReadOnlyList<RatLocationItem> RatLocations { get; private set; } = [];
    public IReadOnlyList<string> RatInterrogationQuestions { get; private set; } = [];

    public PartyContentRepository(string contentRootPath)
    {
        PartyDataDir = ResolvePartyDataDir(contentRootPath);
        Reload();
    }

    public static string ResolvePartyDataDir(string? contentRootPath)
    {
        var candidates = new List<string>();
        if (!string.IsNullOrWhiteSpace(contentRootPath))
        {
            candidates.Add(Path.Combine(contentRootPath, "Data", "party"));
            candidates.Add(Path.Combine(contentRootPath, "karty", "Data", "party"));
        }

        candidates.Add(Path.Combine(AppContext.BaseDirectory, "Data", "party"));
        candidates.Add(Path.Combine(Directory.GetCurrentDirectory(), "Data", "party"));
        candidates.Add(Path.Combine(Directory.GetCurrentDirectory(), "karty", "Data", "party"));

        foreach (var candidate in candidates)
        {
            if (Directory.Exists(candidate))
            {
                return Path.GetFullPath(candidate);
            }
        }

        return Path.GetFullPath(candidates[0]);
    }

    public void Reload()
    {
        var fib = LoadJson<FibbageDataset>("fibbage.pl.json");
        FibbageQuestions = fib?.Questions ?? [];

        var roast = LoadJson<RoastDataset>("roast.pl.json");
        RoastGeneralPrompts = roast?.GeneralPrompts ?? [];
        RoastPlayerPrompts = roast?.PlayerPrompts ?? [];

        var draw = LoadJson<DrawDataset>("draw.pl.json");
        DrawPrompts = draw?.Prompts ?? [];

        var spec = LoadJson<SpectrumDataset>("spectrum.pl.json");
        SpectrumScales = spec?.Scales ?? [];

        var rat = LoadJson<RatDataset>("rat.pl.json");
        RatLocations = rat?.Locations ?? [];
        RatInterrogationQuestions = rat?.InterrogationQuestions ?? [];
    }

    public PartyGameCatalogItem? GetCatalogItem(string? gameId)
    {
        if (string.IsNullOrWhiteSpace(gameId)) return null;
        return Catalog.FirstOrDefault(c => string.Equals(c.Id, gameId, StringComparison.OrdinalIgnoreCase));
    }

    public PartyValidationReport ValidateAll()
    {
        var report = new PartyValidationReport();
        report.Counts["fibbage_questions"] = FibbageQuestions.Count;
        report.Counts["roast_general"] = RoastGeneralPrompts.Count;
        report.Counts["roast_player"] = RoastPlayerPrompts.Count;
        report.Counts["draw_prompts"] = DrawPrompts.Count;
        report.Counts["spectrum_scales"] = SpectrumScales.Count;
        report.Counts["rat_locations"] = RatLocations.Count;
        report.Counts["rat_questions"] = RatInterrogationQuestions.Count;

        CheckMin(report, "fibbage.pl.json questions", FibbageQuestions.Count, 110);
        CheckMin(report, "roast.pl.json generalPrompts", RoastGeneralPrompts.Count, 100);
        CheckMin(report, "roast.pl.json playerPrompts", RoastPlayerPrompts.Count, 45);
        CheckMin(report, "draw.pl.json prompts", DrawPrompts.Count, 120);
        CheckMin(report, "spectrum.pl.json scales", SpectrumScales.Count, 120);
        CheckMin(report, "rat.pl.json locations", RatLocations.Count, 56);
        CheckMin(report, "rat.pl.json interrogationQuestions", RatInterrogationQuestions.Count, 100);

        // Fibbage checks
        var fibIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var fibPrompts = new HashSet<string>(StringComparer.Ordinal);
        foreach (var q in FibbageQuestions)
        {
            if (string.IsNullOrWhiteSpace(q.Id) || !fibIds.Add(q.Id))
                report.Errors.Add($"fibbage duplicate/empty id: {q.Id}");
            var blanks = CountOccurrences(q.Prompt, "____");
            if (blanks != 1)
                report.Errors.Add($"fibbage {q.Id}: expected exactly 1 '____', got {blanks}");
            if (string.IsNullOrWhiteSpace(q.Answer))
                report.Errors.Add($"fibbage {q.Id}: empty answer");
            if (q.Decoys is null || q.Decoys.Count < 3)
                report.Errors.Add($"fibbage {q.Id}: need >= 3 decoys");
            else
            {
                var ansNorm = Normalize(q.Answer);
                foreach (var d in q.Decoys)
                {
                    if (Normalize(d) == ansNorm)
                        report.Errors.Add($"fibbage {q.Id}: decoy matches answer '{d}'");
                }
            }
            var pn = Normalize(q.Prompt);
            if (!fibPrompts.Add(pn))
                report.Errors.Add($"fibbage {q.Id}: duplicate prompt");

            CheckTextRules(report, $"fibbage:{q.Id}", q.Prompt, q.Answer, q.FactNote);
            if (q.Decoys is not null) CheckTextRules(report, $"fibbage:{q.Id}:decoys", q.Decoys.ToArray());
        }

        // Roast checks
        ValidateRoastList(report, "roast_general", RoastGeneralPrompts, requirePlayer: false);
        ValidateRoastList(report, "roast_player", RoastPlayerPrompts, requirePlayer: true);

        // Draw checks
        var drawIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var drawTexts = new HashSet<string>(StringComparer.Ordinal);
        foreach (var d in DrawPrompts)
        {
            if (string.IsNullOrWhiteSpace(d.Id) || !drawIds.Add(d.Id))
                report.Errors.Add($"draw duplicate/empty id: {d.Id}");
            if (string.IsNullOrWhiteSpace(d.Text))
                report.Errors.Add($"draw {d.Id}: empty text");
            if (!drawTexts.Add(Normalize(d.Text)))
                report.Errors.Add($"draw {d.Id}: duplicate text '{d.Text}'");
            CheckTextRules(report, $"draw:{d.Id}", d.Text);
        }

        // Spectrum checks
        var specIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var specKeys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var s in SpectrumScales)
        {
            if (string.IsNullOrWhiteSpace(s.Id) || !specIds.Add(s.Id))
                report.Errors.Add($"spectrum duplicate/empty id: {s.Id}");
            if (string.IsNullOrWhiteSpace(s.Left) || string.IsNullOrWhiteSpace(s.Right))
                report.Errors.Add($"spectrum {s.Id}: empty left/right");
            if (Normalize(s.Left) == Normalize(s.Right))
                report.Errors.Add($"spectrum {s.Id}: identical left/right");
            var key = $"{Normalize(s.Left)}|{Normalize(s.Right)}";
            if (!specKeys.Add(key))
                report.Errors.Add($"spectrum {s.Id}: duplicate scale");
            CheckTextRules(report, $"spectrum:{s.Id}", s.Left, s.Right);
        }

        // Rat checks
        var ratIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ratNames = new HashSet<string>(StringComparer.Ordinal);
        foreach (var loc in RatLocations)
        {
            if (string.IsNullOrWhiteSpace(loc.Id) || !ratIds.Add(loc.Id))
                report.Errors.Add($"rat location duplicate/empty id: {loc.Id}");
            if (string.IsNullOrWhiteSpace(loc.Name))
                report.Errors.Add($"rat {loc.Id}: empty name");
            if (!ratNames.Add(Normalize(loc.Name)))
                report.Errors.Add($"rat {loc.Id}: duplicate name '{loc.Name}'");
            if (loc.Roles is null || loc.Roles.Count < 6)
                report.Errors.Add($"rat {loc.Id}: expected >= 6 roles, got {loc.Roles?.Count ?? 0}");
            else
            {
                var roleNorms = new HashSet<string>(StringComparer.Ordinal);
                foreach (var r in loc.Roles)
                {
                    if (!roleNorms.Add(Normalize(r)))
                        report.Errors.Add($"rat {loc.Id}: duplicate role '{r}'");
                }
                CheckTextRules(report, $"rat:{loc.Id}:roles", loc.Roles.ToArray());
            }
            CheckTextRules(report, $"rat:{loc.Id}", loc.Name);
        }

        var ratQs = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i < RatInterrogationQuestions.Count; i++)
        {
            var q = RatInterrogationQuestions[i];
            if (string.IsNullOrWhiteSpace(q))
                report.Errors.Add($"rat question #{i}: empty");
            else if (!ratQs.Add(Normalize(q)))
                report.Errors.Add($"rat question #{i}: duplicate '{q}'");
            CheckTextRules(report, $"rat_q:{i}", q);
        }

        report.Passed = report.Errors.Count == 0;
        return report;
    }

    private static void ValidateRoastList(
        PartyValidationReport report,
        string label,
        IReadOnlyList<RoastPromptItem> list,
        bool requirePlayer)
    {
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var prompts = new HashSet<string>(StringComparer.Ordinal);
        foreach (var item in list)
        {
            if (string.IsNullOrWhiteSpace(item.Id) || !ids.Add(item.Id))
                report.Errors.Add($"{label} duplicate/empty id: {item.Id}");
            if (string.IsNullOrWhiteSpace(item.Prompt))
                report.Errors.Add($"{label} {item.Id}: empty prompt");
            if (requirePlayer && !item.Prompt.Contains("{PLAYER}", StringComparison.Ordinal))
                report.Errors.Add($"{label} {item.Id}: missing {{PLAYER}} token");
            if (item.BotAnswers is null || item.BotAnswers.Count < 2)
                report.Errors.Add($"{label} {item.Id}: need >= 2 botAnswers");
            if (!prompts.Add(Normalize(item.Prompt)))
                report.Errors.Add($"{label} {item.Id}: duplicate prompt");
            CheckTextRules(report, $"{label}:{item.Id}", item.Prompt);
            if (item.BotAnswers is not null)
                CheckTextRules(report, $"{label}:{item.Id}:bots", item.BotAnswers.ToArray());
        }
    }

    private static void CheckMin(PartyValidationReport report, string label, int actual, int min)
    {
        if (actual < min)
            report.Errors.Add($"{label}: got {actual}, expected >= {min}");
    }

    private static void CheckTextRules(PartyValidationReport report, string ctx, params string[] texts)
    {
        foreach (var t in texts)
        {
            if (string.IsNullOrWhiteSpace(t)) continue;
            var m = BannedSexRegex.Match(t);
            if (m.Success)
                report.Errors.Add($"BANNED SEX/HORNY term '{m.Value}' in {ctx}: {t}");
            var ai = AiSlopRegex.Match(t);
            if (ai.Success)
                report.Warnings.Add($"AI-slop phrase '{ai.Value}' in {ctx}: {t}");
        }
    }

    private T? LoadJson<T>(string fileName) where T : class
    {
        var path = Path.Combine(PartyDataDir, fileName);
        if (!File.Exists(path))
        {
            return null;
        }

        var raw = File.ReadAllText(path, Encoding.UTF8);
        return JsonSerializer.Deserialize<T>(raw, JsonOptions);
    }

    private static int CountOccurrences(string source, string token)
    {
        if (string.IsNullOrEmpty(source) || string.IsNullOrEmpty(token)) return 0;
        var count = 0;
        var idx = 0;
        while ((idx = source.IndexOf(token, idx, StringComparison.Ordinal)) >= 0)
        {
            count++;
            idx += token.Length;
        }
        return count;
    }

    public static string Normalize(string? input)
    {
        if (string.IsNullOrWhiteSpace(input)) return "";
        var decomposed = input.Trim().ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);
        var prevSpace = false;
        foreach (var ch in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
                continue;
            if (ch == 'ł')
            {
                sb.Append('l');
                prevSpace = false;
            }
            else if (char.IsLetterOrDigit(ch))
            {
                sb.Append(ch);
                prevSpace = false;
            }
            else if (!prevSpace && sb.Length > 0)
            {
                sb.Append(' ');
                prevSpace = true;
            }
        }
        return sb.ToString().Trim();
    }
}
