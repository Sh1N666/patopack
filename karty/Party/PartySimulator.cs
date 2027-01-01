using System.Globalization;
using System.Text;
using System.Text.Json;
using Karty.Party.Games;

namespace Karty.Party;

public static class PartySimulator
{
    private const int Seed = 20270101;
    private const int GamesPerScenario = 5;
    private const int MaxTurnSteps = 120;
    private const int MaxCurveTicks = 15000;
    private const double CurveDt = 1.0 / 30.0;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    private static readonly JsonElement EmptyPayload = JsonSerializer.SerializeToElement(new { });

    private static readonly HashSet<string> FibbageForbiddenBeforeReveal = new(StringComparer.OrdinalIgnoreCase)
    {
        "isTruth",
        "authorName",
        "authorPlayerId",
        "isDecoy",
        "truthText"
    };

    private static readonly HashSet<string> RoastForbiddenBeforeReveal = new(StringComparer.OrdinalIgnoreCase)
    {
        "authorId",
        "authorName",
        "isBot"
    };

    private static readonly HashSet<string> DrawBattleForbiddenInVoting = new(StringComparer.OrdinalIgnoreCase)
    {
        "authorId",
        "authorName"
    };

    private static readonly HashSet<string> SpectrumTargetKey = new(StringComparer.OrdinalIgnoreCase)
    {
        "target"
    };

    private static readonly HashSet<string> RatStrictForbiddenBeforeReveal = new(StringComparer.OrdinalIgnoreCase)
    {
        "ratPlayerId",
        "ratPlayerName",
        "secretLocationId",
        "secretLocationName",
        "roles"
    };

    private static readonly HashSet<string> RatTvStrictForbiddenBeforeReveal = new(StringComparer.OrdinalIgnoreCase)
    {
        "ratPlayerId",
        "ratPlayerName",
        "secretLocationId",
        "secretLocationName",
        "locationName",
        "role",
        "roles"
    };

    private static readonly HashSet<string> RatHiddenSelfKeys = new(StringComparer.OrdinalIgnoreCase)
    {
        "locationName",
        "role"
    };

    public static int RunValidate(string contentRootPath)
    {
        var repo = new PartyContentRepository(contentRootPath);
        var report = repo.ValidateAll();

        Console.WriteLine("=== Walidacja paczek Party ===");
        Console.WriteLine($"Katalog danych: {repo.PartyDataDir}");
        Console.WriteLine("Liczniki:");
        foreach (var (key, count) in report.Counts)
        {
            Console.WriteLine($"  - {key}: {count}");
        }

        Console.WriteLine($"Ostrzeżenia ({report.Warnings.Count}):");
        if (report.Warnings.Count == 0)
        {
            Console.WriteLine("  (brak)");
        }
        else
        {
            foreach (var warning in report.Warnings)
            {
                Console.WriteLine($"  [WARN] {warning}");
            }
        }

        Console.WriteLine($"Błędy ({report.Errors.Count}):");
        if (report.Errors.Count == 0)
        {
            Console.WriteLine("  (brak)");
        }
        else
        {
            foreach (var error in report.Errors)
            {
                Console.WriteLine($"  [ERR]  {error}");
            }
        }

        Console.WriteLine(report.Passed
            ? "WYNIK: PASSED — wszystkie paczki przeszły walidację."
            : "WYNIK: FAILED — znaleziono błędy w paczkach.");

        return report.Passed ? 0 : 1;
    }

    public static int RunSimulate(string contentRootPath, string reportPath)
    {
        var repo = new PartyContentRepository(contentRootPath);
        var rng = new Random(Seed);

        var scenarios = new List<ScenarioResult>
        {
            RunScenario("fibbage", "standard", 3, rng, (r, g) => SimulateFibbage(repo, 3, r, g)),
            RunScenario("fibbage", "standard", 4, rng, (r, g) => SimulateFibbage(repo, 4, r, g)),
            RunScenario("roast", "standard", 3, rng, (r, g) => SimulateRoast(repo, 3, r, g)),
            RunScenario("roast", "standard", 4, rng, (r, g) => SimulateRoast(repo, 4, r, g)),
            RunScenario("draw", "chain", 3, rng, (r, g) => SimulateDrawChain(repo, 3, r, g)),
            RunScenario("draw", "chain", 4, rng, (r, g) => SimulateDrawChain(repo, 4, r, g)),
            RunScenario("draw", "battle", 3, rng, (r, g) => SimulateDrawBattle(repo, 3, r, g)),
            RunScenario("draw", "battle", 4, rng, (r, g) => SimulateDrawBattle(repo, 4, r, g)),
            RunScenario("spectrum", "standard", 3, rng, (r, g) => SimulateSpectrum(repo, 3, r, g)),
            RunScenario("spectrum", "standard", 4, rng, (r, g) => SimulateSpectrum(repo, 4, r, g)),
            RunScenario("rat", "standard", 3, rng, (r, g) => SimulateRat(repo, 3, r, g)),
            RunScenario("rat", "standard", 4, rng, (r, g) => SimulateRat(repo, 4, r, g)),
            RunScenario("curve", "realtime-30hz", 3, rng, (r, g) => SimulateCurve(3, r, g)),
            RunScenario("curve", "realtime-30hz", 4, rng, (r, g) => SimulateCurve(4, r, g))
        };

        var passedScenarios = scenarios.Count(s => s.Passed);
        var totalGames = scenarios.Sum(s => s.GamesPlayed);
        var passedGames = scenarios.Sum(s => s.GamesPassed);
        var totalLeaks = scenarios.Sum(s => s.LeaksDetected);

        var markdown = BuildMarkdownReport(repo.PartyDataDir, scenarios, passedScenarios, totalGames, passedGames, totalLeaks);
        WriteReport(reportPath, markdown);

        Console.WriteLine($"=== Symulacja Party Games ({passedScenarios}/{scenarios.Count} scenariuszy, {passedGames}/{totalGames} gier) ===");
        foreach (var s in scenarios)
        {
            var status = s.Passed ? "PASS" : "FAIL";
            Console.WriteLine(
                $"  [{status}] {s.GameId} ({s.Mode}, {s.PlayerCount}P) — gry {s.GamesPassed}/{s.GamesPlayed}, przecieki: {s.LeaksDetected}, śr. kroki: {s.AverageSteps.ToString("0.0", CultureInfo.InvariantCulture)} | {s.Notes}");
            foreach (var err in s.Errors)
            {
                Console.WriteLine($"         -> {err}");
            }
        }
        Console.WriteLine($"Raport zapisano do: {Path.GetFullPath(reportPath)}");

        return passedScenarios == scenarios.Count ? 0 : 1;
    }

    private static ScenarioResult RunScenario(
        string gameId,
        string mode,
        int playerCount,
        Random rng,
        Func<Random, int, GameRunResult> runner)
    {
        var result = new ScenarioResult
        {
            GameId = gameId,
            Mode = mode,
            PlayerCount = playerCount,
            GamesPlayed = GamesPerScenario
        };

        var noteTags = new List<string>();
        var totalSteps = 0;

        for (var g = 0; g < GamesPerScenario; g++)
        {
            var gameRng = new Random(rng.Next());
            try
            {
                var run = runner(gameRng, g + 1);
                totalSteps += run.Steps;
                result.LeaksDetected += run.LeaksDetected;

                foreach (var tag in run.NoteTags)
                {
                    if (!noteTags.Contains(tag, StringComparer.Ordinal))
                    {
                        noteTags.Add(tag);
                    }
                }

                if (run.Errors.Count == 0)
                {
                    result.GamesPassed++;
                }
                else
                {
                    foreach (var err in run.Errors)
                    {
                        result.Errors.Add($"gra #{g + 1}: {err}");
                    }
                }
            }
            catch (Exception ex)
            {
                result.Errors.Add($"gra #{g + 1}: wyjątek {ex.GetType().Name}: {ex.Message}");
            }
        }

        // Cross-game checks for scenarios where specific branches are covered across the batch
        if (gameId == "rat" && result.GamesPassed > 0)
        {
            if (!noteTags.Contains("vote/last-chance", StringComparer.Ordinal))
                result.Errors.Add("brak pokrycia ścieżki głosowania/last-chance w scenariuszu Rat");
            if (!noteTags.Contains("rat_guess-panic", StringComparer.Ordinal))
                result.Errors.Add("brak pokrycia ścieżki mid-round rat_guess panic w scenariuszu Rat");
        }

        result.AverageSteps = result.GamesPlayed > 0 ? totalSteps / (double)result.GamesPlayed : 0.0;
        result.Notes = noteTags.Count > 0 ? string.Join(", ", noteTags) : "brak uwag";
        result.Passed = result.GamesPassed == result.GamesPlayed && result.Errors.Count == 0 && result.LeaksDetected == 0;
        return result;
    }

    // --- 1. Fibbage ---

    private static GameRunResult SimulateFibbage(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var engine = new FibbageEngine(repo);
        engine.Start(players, new PartyGameConfig { Rounds = 5, EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var truthRejectedCount = 0;
        var sawVoting = false;
        var sawReveal = false;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");
            var round = GetInt(tvRoot, "round");

            if (phase is "writing" or "voting")
            {
                CheckStrictLeaks(tvRoot, FibbageForbiddenBeforeReveal, $"fibbage/TV/{phase}/r{round}", run);
                foreach (var p in players)
                {
                    using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                    CheckStrictLeaks(pDoc.RootElement, FibbageForbiddenBeforeReveal, $"fibbage/{p.Id}/{phase}/r{round}", run);
                }
            }

            switch (phase)
            {
                case "writing":
                {
                    var prompt = GetString(tvRoot, "prompt");
                    var matched = repo.FibbageQuestions.FirstOrDefault(q =>
                        string.Equals(q.Prompt, prompt, StringComparison.Ordinal));
                    if (matched is not null)
                    {
                        var truthPayload = JsonSerializer.SerializeToElement(new { text = matched.Answer }, JsonOptions);
                        var (truthOk, _) = engine.HandleCommand(players[0].Id, false, "submit_lie", truthPayload);
                        if (truthOk)
                        {
                            run.Errors.Add($"r{round}: silnik zaakceptował prawdziwą odpowiedź zamiast ją odrzucić!");
                        }
                        else
                        {
                            truthRejectedCount++;
                        }
                    }

                    for (var i = 0; i < players.Count; i++)
                    {
                        var lie = $"Bujda g{gameNo} r{round} p{i + 1} nr{rng.Next(1000, 9999)}";
                        var payload = JsonSerializer.SerializeToElement(new { text = lie }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_lie", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} submit_lie ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "voting":
                {
                    sawVoting = true;
                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        if (!TryGetArray(pDoc.RootElement, "options", out var optionsEl))
                        {
                            run.Errors.Add($"r{round} voting: brak tablicy options u {p.Id}");
                            continue;
                        }

                        var candidates = new List<string>();
                        foreach (var opt in optionsEl.EnumerateArray())
                        {
                            var id = GetString(opt, "id");
                            var isMine = GetBool(opt, "isMine");
                            if (!isMine && !string.IsNullOrEmpty(id))
                            {
                                candidates.Add(id);
                            }
                        }

                        if (candidates.Count == 0)
                        {
                            run.Errors.Add($"r{round} voting: brak opcji do głosowania u {p.Id}");
                            continue;
                        }

                        var optionId = candidates[rng.Next(candidates.Count)];
                        var funnyOptionId = candidates[rng.Next(candidates.Count)];
                        var payload = JsonSerializer.SerializeToElement(
                            new { optionId, funnyOptionId },
                            JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "vote", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} vote ({p.Id}): {err}");
                        }
                    }
                    break;
                }

                case "reveal":
                {
                    sawReveal = true;
                    var truthText = GetString(tvRoot, "truthText");
                    if (string.IsNullOrWhiteSpace(truthText))
                    {
                        run.Errors.Add($"r{round} reveal: brak truthText");
                    }

                    if (!TryGetArray(tvRoot, "options", out var revealOpts) ||
                        revealOpts.EnumerateArray().Count(o => GetBool(o, "isTruth")) != 1)
                    {
                        run.Errors.Add($"r{round} reveal: powinna być dokładnie 1 opcja z isTruth=true");
                    }

                    if (round % 2 == 1)
                    {
                        var (ok, err) = engine.HandleCommand(players[0].Id, true, "next", EmptyPayload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} next: {err}");
                        }
                    }
                    else
                    {
                        engine.Tick(15.0);
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza fibbage: '{phase}'");
                    return run;
            }
        }

        if (truthRejectedCount == 0)
            run.Errors.Add("nie zweryfikowano odrzucenia prawdziwej odpowiedzi");
        if (!sawVoting || !sawReveal)
            run.Errors.Add("nie osiągnięto fazy voting lub reveal");

        ValidateFinishedEngine(engine, players, run, "fibbage");
        run.NoteTags.Add($"truth-reject×{truthRejectedCount}");
        run.NoteTags.Add("zero-leak");
        return run;
    }

    // --- 2. Roast ---

    private static GameRunResult SimulateRoast(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var playerNames = players.Select(p => p.Name).ToHashSet(StringComparer.Ordinal);
        var engine = new RoastEngine(repo);
        engine.Start(players, new PartyGameConfig { Rounds = 4, EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var sawBot = false;
        var sawPersonalRound = false;
        var sawGoldSilver = false;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");
            var round = GetInt(tvRoot, "round");

            if (phase is "writing" or "voting")
            {
                CheckStrictLeaks(tvRoot, RoastForbiddenBeforeReveal, $"roast/TV/{phase}/r{round}", run);
                foreach (var p in players)
                {
                    using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                    CheckStrictLeaks(pDoc.RootElement, RoastForbiddenBeforeReveal, $"roast/{p.Id}/{phase}/r{round}", run);
                }
            }

            switch (phase)
            {
                case "writing":
                {
                    if (GetBool(tvRoot, "isPersonalRoast"))
                    {
                        var targetName = GetString(tvRoot, "roastTargetName");
                        var prompt = GetString(tvRoot, "prompt");
                        if (string.IsNullOrWhiteSpace(targetName) || !playerNames.Contains(targetName))
                        {
                            run.Errors.Add($"r{round}: personal roast ma niepoprawny roastTargetName='{targetName}'");
                        }
                        if (prompt.Contains("{PLAYER}", StringComparison.Ordinal))
                        {
                            run.Errors.Add($"r{round}: niepodmieniony token {{PLAYER}} w prompcie personalnym");
                        }
                        else if (!string.IsNullOrWhiteSpace(targetName) && prompt.Contains(targetName, StringComparison.Ordinal))
                        {
                            sawPersonalRound = true;
                        }
                    }

                    for (var i = 0; i < players.Count; i++)
                    {
                        var answer = $"Chamska riposta g{gameNo} r{round} p{i + 1} #{rng.Next(1000, 9999)} — niezłe gówno";
                        var payload = JsonSerializer.SerializeToElement(new { text = answer }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_answer", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} submit_answer ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "voting":
                {
                    if (!TryGetArray(tvRoot, "answers", out var tvAnswers) || tvAnswers.GetArrayLength() != players.Count + 1)
                    {
                        run.Errors.Add($"r{round} voting: oczekiwano {players.Count + 1} odpowiedzi (z Janusz Botem)");
                    }

                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        if (!TryGetArray(pDoc.RootElement, "answers", out var answersEl))
                        {
                            run.Errors.Add($"r{round} voting: brak answers u {p.Id}");
                            continue;
                        }

                        var otherIds = new List<string>();
                        foreach (var ans in answersEl.EnumerateArray())
                        {
                            var id = GetString(ans, "id");
                            if (!GetBool(ans, "isMine") && !string.IsNullOrEmpty(id))
                            {
                                otherIds.Add(id);
                            }
                        }

                        if (otherIds.Count < 2)
                        {
                            run.Errors.Add($"r{round} voting: za mało cudzych odpowiedzi dla gold+silver u {p.Id}");
                            continue;
                        }

                        var goldIdx = rng.Next(otherIds.Count);
                        var silverIdx = (goldIdx + 1 + rng.Next(otherIds.Count - 1)) % otherIds.Count;
                        var payload = JsonSerializer.SerializeToElement(
                            new { goldId = otherIds[goldIdx], silverId = otherIds[silverIdx] },
                            JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "vote", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} vote ({p.Id}): {err}");
                        }
                        else
                        {
                            sawGoldSilver = true;
                        }
                    }
                    break;
                }

                case "reveal":
                {
                    if (TryGetArray(tvRoot, "answers", out var revealAnswers))
                    {
                        foreach (var ans in revealAnswers.EnumerateArray())
                        {
                            if (GetBool(ans, "isBot") && GetString(ans, "authorName") == "Janusz Bot")
                            {
                                sawBot = true;
                            }
                        }
                    }

                    if (round % 2 == 1)
                    {
                        var (ok, err) = engine.HandleCommand(players[0].Id, true, "next", EmptyPayload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} next: {err}");
                        }
                    }
                    else
                    {
                        engine.Tick(15.0);
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza roast: '{phase}'");
                    return run;
            }
        }

        if (!sawBot)
            run.Errors.Add("nie wykryto odpowiedzi Janusz Bota w fazie reveal");
        if (!sawPersonalRound)
            run.Errors.Add("brak rundy personalnej {PLAYER}");
        if (!sawGoldSilver)
            run.Errors.Add("nie oddano głosów gold/silver");

        ValidateFinishedEngine(engine, players, run, "roast");
        run.NoteTags.Add("Janusz Bot");
        run.NoteTags.Add("gold/silver");
        run.NoteTags.Add("{PLAYER}");
        run.NoteTags.Add("zero-leak");
        return run;
    }

    // --- 3. Draw (chain) ---

    private static GameRunResult SimulateDrawChain(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var engine = new DrawEngine(repo);
        engine.Start(players, new PartyGameConfig { Mode = "chain", EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var sawWritePrompt = false;
        var sawDraw = false;
        var sawCaption = false;
        var sawShowcase = false;
        var sawVoting = false;
        var testedShowcasePrev = false;
        var showcaseSteps = 0;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");

            switch (phase)
            {
                case "write_prompt":
                {
                    sawWritePrompt = true;
                    for (var i = 0; i < players.Count; i++)
                    {
                        var text = $"Pijany gołąb g{gameNo} p{i + 1} #{rng.Next(100, 999)}";
                        var payload = JsonSerializer.SerializeToElement(new { text }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_prompt", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"submit_prompt ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "draw":
                {
                    sawDraw = true;
                    var payload = CreateVectorDrawingPayload();
                    for (var i = 0; i < players.Count; i++)
                    {
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_drawing", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"submit_drawing ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "caption":
                {
                    sawCaption = true;
                    for (var i = 0; i < players.Count; i++)
                    {
                        var text = $"Co to kurwa jest g{gameNo} p{i + 1} #{rng.Next(100, 999)}";
                        var payload = JsonSerializer.SerializeToElement(new { text }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_caption", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"submit_caption ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "showcase":
                {
                    sawShowcase = true;
                    showcaseSteps++;

                    if (!TryGetObject(tvRoot, "activeBook", out var activeBook) ||
                        !TryGetArray(activeBook, "stepsUpToCurrent", out var stepsEl) ||
                        stepsEl.GetArrayLength() == 0)
                    {
                        run.Errors.Add("showcase: brak activeBook.stepsUpToCurrent");
                    }

                    if (!testedShowcasePrev && showcaseSteps == 2)
                    {
                        testedShowcasePrev = true;
                        var (prevOk, prevErr) = engine.HandleCommand(players[0].Id, true, "showcase_prev", EmptyPayload);
                        if (!prevOk)
                        {
                            run.Errors.Add($"showcase_prev: {prevErr}");
                        }
                    }

                    var (ok, err) = engine.HandleCommand(players[0].Id, true, "showcase_next", EmptyPayload);
                    if (!ok)
                    {
                        run.Errors.Add($"showcase_next: {err}");
                    }
                    break;
                }

                case "voting":
                {
                    sawVoting = true;
                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        if (!TryGetArray(pDoc.RootElement, "voteOptions", out var opts))
                        {
                            run.Errors.Add($"chain voting: brak voteOptions u {p.Id}");
                            continue;
                        }

                        var candidateIds = new List<string>();
                        foreach (var opt in opts.EnumerateArray())
                        {
                            var id = GetString(opt, "id");
                            if (!GetBool(opt, "isMine") && !string.IsNullOrEmpty(id))
                            {
                                candidateIds.Add(id);
                            }
                        }

                        if (candidateIds.Count == 0)
                        {
                            run.Errors.Add($"chain voting: brak cudzych książek do głosowania u {p.Id}");
                            continue;
                        }

                        var targetId = candidateIds[rng.Next(candidateIds.Count)];
                        var payload = JsonSerializer.SerializeToElement(new { targetId }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "vote", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"chain vote ({p.Id}): {err}");
                        }
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza draw/chain: '{phase}'");
                    return run;
            }
        }

        if (!sawWritePrompt || !sawDraw || !sawCaption || !sawShowcase || !sawVoting)
            run.Errors.Add("draw/chain nie przeszedł przez wszystkie wymagane fazy (write_prompt/draw/caption/showcase/voting)");

        ValidateFinishedEngine(engine, players, run, "draw/chain");
        run.NoteTags.Add("strokes-vector");
        run.NoteTags.Add($"showcase×{showcaseSteps}");
        run.NoteTags.Add("voting→finished");
        return run;
    }

    // --- 4. Draw (battle) ---

    private static GameRunResult SimulateDrawBattle(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var playerNames = players.Select(p => p.Name).ToList();
        var engine = new DrawEngine(repo);
        engine.Start(players, new PartyGameConfig { Mode = "battle", EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var sawVoting = false;
        var sawReveal = false;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");
            var round = GetInt(tvRoot, "round");

            switch (phase)
            {
                case "draw":
                {
                    var payload = CreateVectorDrawingPayload();
                    for (var i = 0; i < players.Count; i++)
                    {
                        var (ok, err) = engine.HandleCommand(players[i].Id, i == 0, "submit_drawing", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} battle submit_drawing ({players[i].Id}): {err}");
                        }
                    }
                    break;
                }

                case "voting":
                {
                    sawVoting = true;
                    CheckStrictLeaks(tvRoot, DrawBattleForbiddenInVoting, $"draw/battle/TV/voting/r{round}", run);

                    if (!TryGetArray(tvRoot, "entries", out var tvEntries) || tvEntries.GetArrayLength() != players.Count)
                    {
                        run.Errors.Add($"r{round} battle voting: niepoprawna liczba entries na TV");
                    }

                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        CheckStrictLeaks(pDoc.RootElement, DrawBattleForbiddenInVoting, $"draw/battle/{p.Id}/voting/r{round}", run);

                        if (!TryGetArray(pDoc.RootElement, "voteOptions", out var opts))
                        {
                            run.Errors.Add($"r{round} battle voting: brak voteOptions u {p.Id}");
                            continue;
                        }

                        var candidateIds = new List<string>();
                        foreach (var opt in opts.EnumerateArray())
                        {
                            var id = GetString(opt, "id");
                            var label = GetString(opt, "label");
                            foreach (var name in playerNames)
                            {
                                if (label.Contains(name, StringComparison.OrdinalIgnoreCase))
                                {
                                    run.LeaksDetected++;
                                    run.Errors.Add($"PRZECIEK autora w label='{label}' (draw/battle r{round} u {p.Id})");
                                }
                            }

                            if (!GetBool(opt, "isMine") && !string.IsNullOrEmpty(id))
                            {
                                candidateIds.Add(id);
                            }
                        }

                        if (candidateIds.Count < 2)
                        {
                            run.Errors.Add($"r{round} battle voting: za mało cudzych prac u {p.Id}");
                            continue;
                        }

                        var targetIdx = rng.Next(candidateIds.Count);
                        var cursedIdx = (targetIdx + 1 + rng.Next(candidateIds.Count - 1)) % candidateIds.Count;
                        var payload = JsonSerializer.SerializeToElement(
                            new { targetId = candidateIds[targetIdx], cursedId = candidateIds[cursedIdx] },
                            JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "vote", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} battle vote ({p.Id}): {err}");
                        }
                    }
                    break;
                }

                case "reveal":
                {
                    sawReveal = true;
                    if (!TryGetArray(tvRoot, "entries", out var entries) ||
                        entries.EnumerateArray().Any(e => string.IsNullOrWhiteSpace(GetString(e, "authorName"))))
                    {
                        run.Errors.Add($"r{round} battle reveal: brak authorName w entries");
                    }

                    var (ok, err) = engine.HandleCommand(players[0].Id, true, "next", EmptyPayload);
                    if (!ok)
                    {
                        run.Errors.Add($"r{round} battle next (g{gameNo}): {err}");
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza draw/battle: '{phase}'");
                    return run;
            }
        }

        if (!sawVoting || !sawReveal)
            run.Errors.Add("draw/battle nie osiągnął fazy voting lub reveal");

        ValidateFinishedEngine(engine, players, run, "draw/battle");
        run.NoteTags.Add("strokes-vector");
        run.NoteTags.Add("zero-leak");
        return run;
    }

    // --- 5. Spectrum ---

    private static GameRunResult SimulateSpectrum(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var engine = new SpectrumEngine(repo);
        engine.Start(players, new PartyGameConfig { EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var sawReveal = false;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");
            var round = GetInt(tvRoot, "round");

            switch (phase)
            {
                case "clue":
                {
                    CheckNonNullLeaks(tvRoot, SpectrumTargetKey, $"spectrum/TV/clue/r{round}", run);
                    string? clueGiverId = null;

                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        if (GetBool(pDoc.RootElement, "isClueGiver"))
                        {
                            clueGiverId = p.Id;
                            if (!TryGetInt(pDoc.RootElement, "target", out var targetVal) || targetVal < 0 || targetVal > 100)
                            {
                                run.Errors.Add($"r{round} clue: Psychopata ({p.Id}) nie dostał poprawnego target");
                            }
                        }
                        else
                        {
                            CheckNonNullLeaks(pDoc.RootElement, SpectrumTargetKey, $"spectrum/{p.Id}/clue/r{round}", run);
                        }
                    }

                    if (string.IsNullOrEmpty(clueGiverId))
                    {
                        run.Errors.Add($"r{round} clue: brak Psychopaty");
                        return run;
                    }

                    var payload = JsonSerializer.SerializeToElement(
                        new { clue = $"Wskazówka g{gameNo} r{round} #{rng.Next(10, 99)}" },
                        JsonOptions);
                    var (ok, err) = engine.HandleCommand(clueGiverId, clueGiverId == players[0].Id, "submit_clue", payload);
                    if (!ok)
                    {
                        run.Errors.Add($"r{round} submit_clue ({clueGiverId}): {err}");
                    }
                    break;
                }

                case "guessing":
                {
                    CheckNonNullLeaks(tvRoot, SpectrumTargetKey, $"spectrum/TV/guessing/r{round}", run);

                    foreach (var p in players)
                    {
                        using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                        if (GetBool(pDoc.RootElement, "isClueGiver"))
                        {
                            continue;
                        }

                        CheckNonNullLeaks(pDoc.RootElement, SpectrumTargetKey, $"spectrum/{p.Id}/guessing/r{round}", run);
                        var guessVal = rng.Next(0, 101);
                        var payload = JsonSerializer.SerializeToElement(new { value = guessVal }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "submit_guess", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} submit_guess ({p.Id}): {err}");
                        }
                    }
                    break;
                }

                case "reveal":
                {
                    sawReveal = true;
                    if (!TryGetInt(tvRoot, "target", out var revealedTarget) || revealedTarget < 0 || revealedTarget > 100)
                    {
                        run.Errors.Add($"r{round} reveal: brak target w BuildTvState()");
                    }

                    if (round % 2 == 1)
                    {
                        var (ok, err) = engine.HandleCommand(players[0].Id, true, "next", EmptyPayload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} spectrum next: {err}");
                        }
                    }
                    else
                    {
                        engine.Tick(15.0);
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza spectrum: '{phase}'");
                    return run;
            }
        }

        if (!sawReveal)
            run.Errors.Add("spectrum nie osiągnął fazy reveal");

        ValidateFinishedEngine(engine, players, run, "spectrum");
        run.NoteTags.Add("zero-target-leak");
        return run;
    }

    // --- 6. Rat ---

    private static GameRunResult SimulateRat(PartyContentRepository repo, int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var engine = new RatEngine(repo);
        engine.Start(players, new PartyGameConfig { Rounds = 3, EnableBot = true, TimerMultiplier = 1.0 }, rng);

        var sawVoteLastChance = false;
        var sawPanicGuess = false;
        var sawEscaped = false;
        var testedEarlyCallVoteBlock = false;
        var handledRoundPlan = -1;

        for (var step = 0; step < MaxTurnSteps && !engine.IsFinished; step++)
        {
            run.Steps++;
            using var tvDoc = SerializeToDoc(engine.BuildTvState());
            var tvRoot = tvDoc.RootElement;
            var phase = GetString(tvRoot, "phase");
            var round = GetInt(tvRoot, "roundNumber");

            if (phase is "discussion" or "voting" or "rat_last_chance")
            {
                CheckStrictLeaks(tvRoot, RatTvStrictForbiddenBeforeReveal, $"rat/TV/{phase}/r{round}", run);
            }

            string? ratId = null;
            string? secretLocationName = null;
            var candidateLocations = new List<(string Id, string Name)>();

            if (TryGetArray(tvRoot, "candidateLocations", out var candArr))
            {
                foreach (var c in candArr.EnumerateArray())
                {
                    var id = GetString(c, "id");
                    var name = GetString(c, "name");
                    if (!string.IsNullOrEmpty(id) && !string.IsNullOrEmpty(name))
                    {
                        candidateLocations.Add((id, name));
                    }
                }
            }

            foreach (var p in players)
            {
                using var pDoc = SerializeToDoc(engine.BuildPlayerState(p.Id));
                var isRat = GetBool(pDoc.RootElement, "isRat");
                if (phase is "discussion" or "voting" or "rat_last_chance")
                {
                    CheckStrictLeaks(pDoc.RootElement, RatStrictForbiddenBeforeReveal, $"rat/{p.Id}/{phase}/r{round}", run);
                    if (isRat)
                    {
                        ratId = p.Id;
                        CheckNonNullLeaks(pDoc.RootElement, RatHiddenSelfKeys, $"rat/SZCZUR-{p.Id}/{phase}/r{round}", run);
                    }
                    else
                    {
                        var loc = GetString(pDoc.RootElement, "locationName");
                        if (string.IsNullOrWhiteSpace(loc))
                        {
                            run.Errors.Add($"r{round} {phase}: Miejscowy ({p.Id}) nie dostał locationName");
                        }
                        else
                        {
                            secretLocationName = loc;
                        }
                    }
                }
                else if (isRat)
                {
                    ratId = p.Id;
                }
            }

            if (phase is "discussion" or "voting" or "rat_last_chance" && string.IsNullOrEmpty(ratId))
            {
                run.Errors.Add($"r{round} {phase}: nie znaleziono Szczura");
                return run;
            }

            var correctLocId = candidateLocations
                .FirstOrDefault(c => string.Equals(c.Name, secretLocationName, StringComparison.OrdinalIgnoreCase)).Id;
            var wrongLocId = candidateLocations
                .FirstOrDefault(c => !string.Equals(c.Name, secretLocationName, StringComparison.OrdinalIgnoreCase)).Id;

            switch (phase)
            {
                case "discussion":
                {
                    // Rotate across rounds/games so both vote/last-chance, mid-round panic guess, and escape are exercised.
                    var plan = (gameNo + round) % 3;
                    if (plan == 0 && !string.IsNullOrEmpty(ratId))
                    {
                        // Mid-round rat_guess panic
                        var guessCorrect = (gameNo + round) % 2 == 0;
                        var locId = guessCorrect ? correctLocId : wrongLocId;
                        if (string.IsNullOrEmpty(locId))
                        {
                            run.Errors.Add($"r{round} panic guess: brak kandydata lokacji");
                            return run;
                        }

                        var payload = JsonSerializer.SerializeToElement(new { locationId = locId }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(ratId, ratId == players[0].Id, "rat_guess", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} mid-round rat_guess: {err}");
                        }
                        else
                        {
                            sawPanicGuess = true;
                        }
                    }
                    else
                    {
                        if (!testedEarlyCallVoteBlock)
                        {
                            testedEarlyCallVoteBlock = true;
                            var nonHostId = players[1].Id;
                            var (earlyOk, _) = engine.HandleCommand(nonHostId, false, "call_vote", EmptyPayload);
                            if (earlyOk)
                            {
                                run.Errors.Add($"r{round}: call_vote przed 15s powinno być zablokowane dla nie-hosta");
                            }
                        }

                        handledRoundPlan = plan;
                        engine.Tick(26.0); // odblokowuje call_vote i sprawdza rotację pytania po 25s
                        var callerId = players[0].Id;
                        var (ok, err) = engine.HandleCommand(callerId, false, "call_vote", EmptyPayload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} call_vote po 26s: {err}");
                        }
                    }
                    break;
                }

                case "voting":
                {
                    var locals = players.Where(p => p.Id != ratId).ToList();
                    var voteInnocent = handledRoundPlan == 2 && locals.Count >= 2;

                    foreach (var p in players)
                    {
                        string targetId;
                        if (voteInnocent)
                        {
                            // Wszyscy wskazują niewinnego locals[0] (a on innego niewinnego locals[1]), żeby Szczur uciekł
                            targetId = p.Id == locals[0].Id ? locals[1].Id : locals[0].Id;
                        }
                        else
                        {
                            targetId = p.Id == ratId ? locals[0].Id : ratId!;
                        }

                        var payload = JsonSerializer.SerializeToElement(new { targetPlayerId = targetId }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(p.Id, p.Id == players[0].Id, "vote", payload);
                        if (!ok)
                        {
                            run.Errors.Add($"r{round} rat vote ({p.Id}->{targetId}): {err}");
                        }
                    }
                    break;
                }

                case "rat_last_chance":
                {
                    sawVoteLastChance = true;
                    var modeChoice = gameNo % 3;
                    if (modeChoice == 0 && !string.IsNullOrEmpty(correctLocId))
                    {
                        var payload = JsonSerializer.SerializeToElement(new { locationId = correctLocId }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(ratId, ratId == players[0].Id, "rat_guess", payload);
                        if (!ok)
                            run.Errors.Add($"r{round} last-chance correct rat_guess: {err}");
                    }
                    else if (modeChoice == 1 && !string.IsNullOrEmpty(wrongLocId))
                    {
                        var payload = JsonSerializer.SerializeToElement(new { locationId = wrongLocId }, JsonOptions);
                        var (ok, err) = engine.HandleCommand(ratId, ratId == players[0].Id, "rat_guess", payload);
                        if (!ok)
                            run.Errors.Add($"r{round} last-chance wrong rat_guess: {err}");
                    }
                    else
                    {
                        engine.Tick(16.0);
                    }
                    break;
                }

                case "round_result":
                {
                    var revealedRat = GetString(tvRoot, "ratPlayerId");
                    var revealedLoc = GetString(tvRoot, "secretLocationName");
                    var outcome = GetString(tvRoot, "outcome");
                    if (string.IsNullOrWhiteSpace(revealedRat) || string.IsNullOrWhiteSpace(revealedLoc))
                    {
                        run.Errors.Add($"r{round} round_result: brak ratPlayerId lub secretLocationName");
                    }
                    if (outcome == "rat_escaped")
                    {
                        sawEscaped = true;
                    }

                    var (ok, err) = engine.HandleCommand(players[0].Id, true, "next", EmptyPayload);
                    if (!ok)
                    {
                        run.Errors.Add($"r{round} rat next: {err}");
                    }
                    break;
                }

                default:
                    run.Errors.Add($"nieoczekiwana faza rat: '{phase}'");
                    return run;
            }
        }

        if (sawVoteLastChance) run.NoteTags.Add("vote/last-chance");
        if (sawPanicGuess) run.NoteTags.Add("rat_guess-panic");
        if (sawEscaped) run.NoteTags.Add("rat_escaped");
        run.NoteTags.Add("zero-leak");

        ValidateFinishedEngine(engine, players, run, "rat");
        return run;
    }

    // --- 7. Curve (realtime 30Hz) ---

    private static GameRunResult SimulateCurve(int playerCount, Random rng, int gameNo)
    {
        var run = new GameRunResult();
        var players = CreatePlayers(playerCount);
        var engine = new CurveEngine();
        engine.Start(players, new PartyGameConfig { EnableBot = true }, rng);

        var holdTicks = new int[playerCount];
        var dirs = new int[playerCount];
        var boosts = new bool[playerCount];

        var nullFrames = 0;
        var nullHuds = 0;
        var jsonValidated = 0;

        for (var tick = 1; tick <= MaxCurveTicks && !engine.IsFinished; tick++)
        {
            run.Steps++;
            for (var i = 0; i < playerCount; i++)
            {
                if (holdTicks[i] <= 0)
                {
                    holdTicks[i] = rng.Next(4, 20);
                    var roll = rng.NextDouble();
                    dirs[i] = roll < 0.35 ? -1 : roll < 0.70 ? 1 : 0;
                    boosts[i] = rng.NextDouble() < 0.16;
                }
                else
                {
                    holdTicks[i]--;
                }

                engine.HandleFastInput(players[i].Id, dirs[i], boosts[i]);
            }

            engine.Tick(CurveDt);

            var frame = engine.BuildRealtimeTvFrame();
            if (frame is null)
            {
                nullFrames++;
            }

            object? hud0 = null;
            for (var i = 0; i < players.Count; i++)
            {
                var hud = engine.BuildRealtimePlayerHud(players[i].Id);
                if (hud is null)
                {
                    nullHuds++;
                }
                else if (i == 0)
                {
                    hud0 = hud;
                }
            }

            if (frame is not null && (tick == 1 || tick % 60 == 0 || engine.IsFinished))
            {
                using var frameDoc = SerializeToDoc(frame);
                var phase = GetString(frameDoc.RootElement, "phase");
                if (string.IsNullOrWhiteSpace(phase))
                {
                    run.Errors.Add($"tick {tick}: pusty phase w BuildRealtimeTvFrame()");
                }

                if (hud0 is not null)
                {
                    using var hudDoc = SerializeToDoc(hud0);
                    if (string.IsNullOrWhiteSpace(GetString(hudDoc.RootElement, "phase")))
                    {
                        run.Errors.Add($"tick {tick}: pusty phase w BuildRealtimePlayerHud()");
                    }
                }

                jsonValidated++;
            }
        }

        if (!engine.IsFinished)
        {
            run.Errors.Add($"curve (g{gameNo}) nie zakończyła się w limicie {MaxCurveTicks} ticków!");
        }
        if (nullFrames > 0)
        {
            run.Errors.Add($"BuildRealtimeTvFrame() zwróciło null {nullFrames}×");
        }
        if (nullHuds > 0)
        {
            run.Errors.Add($"BuildRealtimePlayerHud() zwróciło null {nullHuds}×");
        }

        ValidateFinishedEngine(engine, players, run, "curve");
        run.NoteTags.Add($"30Hz-json×{jsonValidated}");
        return run;
    }

    // --- Shared validation & JSON helpers ---

    private static void ValidateFinishedEngine(
        IPartyGameEngine engine,
        IReadOnlyList<PartyPlayer> players,
        GameRunResult run,
        string label)
    {
        if (!engine.IsFinished)
        {
            run.Errors.Add($"{label}: silnik nie osiągnął IsFinished=true (potencjalny deadlock)");
        }

        var scores = engine.GetFinalScores();
        if (scores.Count == 0)
        {
            run.Errors.Add($"{label}: GetFinalScores() zwróciło pusty słownik");
        }
        else if (scores.Count != players.Count)
        {
            run.Errors.Add($"{label}: GetFinalScores() ma {scores.Count} wpisów, oczekiwano {players.Count}");
        }

        foreach (var p in players)
        {
            if (!scores.TryGetValue(p.Id, out var val))
            {
                run.Errors.Add($"{label}: brak wyniku dla gracza {p.Id}");
            }
            else if (val < 0)
            {
                run.Errors.Add($"{label}: ujemny wynik ({val}) dla gracza {p.Id}");
            }
        }

        var awards = engine.GetAwards();
        if (awards.Count == 0)
        {
            run.Errors.Add($"{label}: GetAwards() zwróciło pustą listę");
        }
    }

    private static void CheckStrictLeaks(
        JsonElement root,
        IReadOnlySet<string> forbiddenKeys,
        string context,
        GameRunResult run)
    {
        var leaks = new List<string>();
        FindForbiddenKeys(root, forbiddenKeys, "$", requireNonNull: false, leaks);
        foreach (var leak in leaks)
        {
            run.LeaksDetected++;
            run.Errors.Add($"PRZECIEK ({context}): {leak}");
        }
    }

    private static void CheckNonNullLeaks(
        JsonElement root,
        IReadOnlySet<string> forbiddenKeys,
        string context,
        GameRunResult run)
    {
        var leaks = new List<string>();
        FindForbiddenKeys(root, forbiddenKeys, "$", requireNonNull: true, leaks);
        foreach (var leak in leaks)
        {
            run.LeaksDetected++;
            run.Errors.Add($"PRZECIEK ({context}): {leak}");
        }
    }

    private static void FindForbiddenKeys(
        JsonElement el,
        IReadOnlySet<string> forbiddenKeys,
        string path,
        bool requireNonNull,
        List<string> leaks)
    {
        switch (el.ValueKind)
        {
            case JsonValueKind.Object:
                foreach (var prop in el.EnumerateObject())
                {
                    var propPath = $"{path}.{prop.Name}";
                    if (forbiddenKeys.Contains(prop.Name))
                    {
                        var isHiddenValue = prop.Value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined;
                        if (!requireNonNull || !isHiddenValue)
                        {
                            leaks.Add($"{propPath}={prop.Value.GetRawText()}");
                        }
                    }

                    FindForbiddenKeys(prop.Value, forbiddenKeys, propPath, requireNonNull, leaks);
                }
                break;

            case JsonValueKind.Array:
                var idx = 0;
                foreach (var item in el.EnumerateArray())
                {
                    FindForbiddenKeys(item, forbiddenKeys, $"{path}[{idx}]", requireNonNull, leaks);
                    idx++;
                }
                break;
        }
    }

    private static JsonDocument SerializeToDoc(object value)
    {
        var json = JsonSerializer.Serialize(value, JsonOptions);
        return JsonDocument.Parse(json);
    }

    private static JsonElement CreateVectorDrawingPayload()
    {
        return JsonSerializer.SerializeToElement(
            new
            {
                strokes = new[]
                {
                    new
                    {
                        color = "#ec4899",
                        width = 5,
                        pts = new[]
                        {
                            new[] { 0.1, 0.1 },
                            new[] { 0.5, 0.5 }
                        }
                    }
                }
            },
            JsonOptions);
    }

    private static List<PartyPlayer> CreatePlayers(int count)
    {
        var names = new[] { "Kamil", "Zuzia", "Marek", "Ola", "Bartek", "Wika" };
        var avatars = new[] { "💀", "🔥", "🐀", "🤡", "😈", "🎯" };
        var colors = new[] { "#ec4899", "#06b6d4", "#84cc16", "#facc15", "#a855f7", "#ef4444" };

        var list = new List<PartyPlayer>(count);
        for (var i = 0; i < count; i++)
        {
            list.Add(new PartyPlayer
            {
                Id = $"p{i + 1}",
                Token = $"tok_{i + 1}",
                Name = names[i % names.Length],
                Avatar = avatars[i % avatars.Length],
                Color = colors[i % colors.Length],
                IsConnected = true
            });
        }
        return list;
    }

    private static string GetString(JsonElement obj, string propName)
    {
        if (TryGetProp(obj, propName, out var el) && el.ValueKind == JsonValueKind.String)
        {
            return el.GetString() ?? "";
        }
        return "";
    }

    private static int GetInt(JsonElement obj, string propName) =>
        TryGetInt(obj, propName, out var val) ? val : 0;

    private static bool TryGetInt(JsonElement obj, string propName, out int value)
    {
        value = 0;
        if (TryGetProp(obj, propName, out var el) && el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out value))
        {
            return true;
        }
        return false;
    }

    private static bool GetBool(JsonElement obj, string propName) =>
        TryGetProp(obj, propName, out var el) && el.ValueKind == JsonValueKind.True;

    private static bool TryGetArray(JsonElement obj, string propName, out JsonElement arrayEl)
    {
        if (TryGetProp(obj, propName, out arrayEl) && arrayEl.ValueKind == JsonValueKind.Array)
        {
            return true;
        }
        arrayEl = default;
        return false;
    }

    private static bool TryGetObject(JsonElement obj, string propName, out JsonElement objEl)
    {
        if (TryGetProp(obj, propName, out objEl) && objEl.ValueKind == JsonValueKind.Object)
        {
            return true;
        }
        objEl = default;
        return false;
    }

    private static bool TryGetProp(JsonElement obj, string propName, out JsonElement value)
    {
        if (obj.ValueKind == JsonValueKind.Object)
        {
            if (obj.TryGetProperty(propName, out value))
            {
                return true;
            }

            foreach (var prop in obj.EnumerateObject())
            {
                if (string.Equals(prop.Name, propName, StringComparison.OrdinalIgnoreCase))
                {
                    value = prop.Value;
                    return true;
                }
            }
        }

        value = default;
        return false;
    }

    private static string BuildMarkdownReport(
        string dataDir,
        IReadOnlyList<ScenarioResult> scenarios,
        int passedScenarios,
        int totalGames,
        int passedGames,
        int totalLeaks)
    {
        var sb = new StringBuilder();
        sb.AppendLine("# Raport symulacji Party Games");
        sb.AppendLine();
        sb.AppendLine($"- **Data (UTC):** {DateTimeOffset.UtcNow:yyyy-MM-dd HH:mm:ss}");
        sb.AppendLine($"- **Seed:** `{Seed}`");
        sb.AppendLine($"- **Katalog danych:** `{dataDir}`");
        sb.AppendLine($"- **Scenariusze:** **{passedScenarios}/{scenarios.Count}** PASSED");
        sb.AppendLine($"- **Gry:** **{passedGames}/{totalGames}** PASSED ({GamesPerScenario} gier na scenariusz)");
        sb.AppendLine($"- **Wykryte przecieki DTO:** **{totalLeaks}**");
        sb.AppendLine();
        sb.AppendLine("## Wyniki scenariuszy");
        sb.AppendLine();
        sb.AppendLine("| Gra | Tryb | Gracze | Gry OK | Przecieki | Śr. kroki/ticki | Status | Uwagi |");
        sb.AppendLine("|---|---|---:|---:|---:|---:|---|---|");

        foreach (var s in scenarios)
        {
            var status = s.Passed ? "PASS" : "FAIL";
            sb.AppendLine(
                $"| `{s.GameId}` | `{s.Mode}` | {s.PlayerCount}P | {s.GamesPassed}/{s.GamesPlayed} | {s.LeaksDetected} | {s.AverageSteps.ToString("0.0", CultureInfo.InvariantCulture)} | **{status}** | {s.Notes} |");
        }

        var failed = scenarios.Where(s => s.Errors.Count > 0).ToList();
        if (failed.Count > 0)
        {
            sb.AppendLine();
            sb.AppendLine("## Błędy");
            sb.AppendLine();
            foreach (var s in failed)
            {
                sb.AppendLine($"### `{s.GameId}` ({s.Mode}, {s.PlayerCount}P)");
                foreach (var err in s.Errors)
                {
                    sb.AppendLine($"- {err}");
                }
                sb.AppendLine();
            }
        }
        else
        {
            sb.AppendLine();
            sb.AppendLine("## Podsumowanie");
            sb.AppendLine();
            sb.AppendLine("Zero deadlocków, zero wyjątków, zero przecieków sekretów przed fazą reveal. Wszystko przeszło czysto.");
        }

        return sb.ToString();
    }

    private static void WriteReport(string reportPath, string content)
    {
        var fullPath = Path.GetFullPath(reportPath);
        var dir = Path.GetDirectoryName(fullPath);
        if (!string.IsNullOrEmpty(dir))
        {
            Directory.CreateDirectory(dir);
        }

        File.WriteAllText(fullPath, content, Encoding.UTF8);
    }

    private sealed class GameRunResult
    {
        public int Steps { get; set; }
        public int LeaksDetected { get; set; }
        public List<string> Errors { get; } = [];
        public List<string> NoteTags { get; } = [];
    }

    private sealed class ScenarioResult
    {
        public required string GameId { get; init; }
        public required string Mode { get; init; }
        public required int PlayerCount { get; init; }
        public required int GamesPlayed { get; init; }
        public int GamesPassed { get; set; }
        public int LeaksDetected { get; set; }
        public double AverageSteps { get; set; }
        public string Notes { get; set; } = "";
        public bool Passed { get; set; }
        public List<string> Errors { get; } = [];
    }
}
