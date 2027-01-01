using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Karty.Models;
using Karty.Services;

namespace Karty.Simulation;

public static class GameSimulator
{
    private const int MaxRoundsPerGame = 250;
    private const int MaxLoopStepsPerGame = 6000;
    private static readonly CultureInfo PlCulture = new("pl-PL");
    private static readonly string[] Spices = ["neutral", "funny", "unhinged"];
    private static readonly Regex BlankRegex = new("____", RegexOptions.Compiled);

    private static readonly string[] BlankWriteInSamples =
    [
        "korek na autostradzie w piątek po południu",
        "niespodziewana wizyta teściowej z termomixem",
        "darmowa pizza na firmowym spotkaniu",
        "zepsuty ekspres do kawy o siódmej rano",
        "sąsiad wiercący w ścianie w niedzielę",
        "nieudany żart na rodzinnych urodzinach",
        "powiadomienie o niskim stanie baterii podczas prezentacji",
        "kolejka w przychodni dłuższa niż sezon serialu",
        "tajemnicza plama na białej koszuli przed rozmową",
        "aktualizacja Windowsa podczas wysyłania maila"
    ];

    private static readonly HashSet<string> KnownProperPrefixes = new(StringComparer.OrdinalIgnoreCase)
    {
        "JP2", "JKM", "Jan", "Jana", "Janowi", "Janem", "Janusz", "Janusza", "Korwin", "Korwina",
        "Polska", "Polski", "Polsce", "Polską", "Warszawa", "Warszawy", "Warszawie", "Kraków", "Krakowa",
        "Bóg", "Boga", "Jezus", "Jezusa", "Watykan", "Watykanu", "Kremówka", "Kremówki", "ZUS", "NFZ",
        "TVP", "TVN", "PKP", "PIS", "PO", "NATO", "UE", "CIA", "FBI", "NASA", "COVID", "AI", "ChatGPT", "TikTok",
        "Netflix", "IKEA", "Biedronka", "Lidl", "Żabka", "Uber", "Tinder", "Instagram", "YouTube", "Google", "Apple",
        "Windows", "Excel", "Linux", "Godzilla", "Batman", "Shrek", "SpongeBob", "Gandalf", "Hitler", "Stalin", "Putin",
        "Trump", "Elon", "Musk", "Kanye", "Obama", "Merkel", "Tusk", "Kaczyński", "Duda", "Morawiecki", "Mentzen"
    };

    private sealed record ScenarioConfig(
        string Name,
        int Weight,
        int PlayerCount,
        string JudgingMode,
        int TargetScore,
        bool EnableRando,
        bool IsChaos);

    private sealed record WinningComboSample(
        string ScenarioName,
        int RoundNumber,
        int Pick,
        string BlackPack,
        string BlackSpice,
        List<string> WhiteSpices,
        string BlackText,
        List<string> WhiteTexts,
        string ComposedText,
        double QualityScore,
        bool HasJp2);

    private sealed class ScenarioStats
    {
        public ScenarioConfig Config { get; }
        public int PlannedGames { get; set; }
        public int Completed { get; set; }
        public int Crashes { get; set; }
        public int Deadlocks { get; set; }
        public int InvariantViolations { get; set; }
        public List<int> RoundsPerGame { get; } = [];
        public long Pick1Rounds { get; set; }
        public long Pick2Rounds { get; set; }
        public long Pick3Rounds { get; set; }
        public long BlackReshufflesTotal { get; set; }
        public long WhiteReshufflesTotal { get; set; }
        public int[] SeatWins { get; }
        public int RandoWins { get; set; }
        public long RandoRoundWins { get; set; }
        public long TotalRounds { get; set; }
        public long Jp2AppearancesTotal { get; set; }
        public long ChaosDisconnects { get; set; }
        public long ChaosReconnects { get; set; }
        public long ChaosTimeouts { get; set; }
        public long ChaosSkipWaits { get; set; }
        public long ChaosMulligans { get; set; }
        public long ChaosBlankPlays { get; set; }
        public long ChaosKicks { get; set; }

        public ScenarioStats(ScenarioConfig config)
        {
            Config = config;
            SeatWins = new int[config.PlayerCount];
        }

        public int HumanWinsTotal => SeatWins.Sum();

        public double MaxSeatDeviationPp
        {
            get
            {
                int total = HumanWinsTotal;
                if (total == 0 || SeatWins.Length == 0) return 0.0;
                double expected = 1.0 / SeatWins.Length;
                double maxDev = 0.0;
                foreach (int w in SeatWins)
                {
                    double dev = Math.Abs((double)w / total - expected) * 100.0;
                    if (dev > maxDev) maxDev = dev;
                }
                return maxDev;
            }
        }
    }

    private sealed class GlobalMetrics
    {
        public Dictionary<string, int> BlackDrawCounts { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, int> WhiteDrawCounts { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, long> PlayedWhiteSpice { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, long> WinningWhiteSpice { get; } = new(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, long> PlayedBlackSpice { get; } = new(StringComparer.OrdinalIgnoreCase);
        public long TotalJp2BlackSeen { get; set; }
        public long TotalJp2WhiteDrawn { get; set; }
        public long TotalJp2WhitePlayed { get; set; }
        public List<string> CrashSamples { get; } = [];
        public List<string> DeadlockSamples { get; } = [];
        public List<string> ViolationSamples { get; } = [];
        public List<WinningComboSample> FunnySamples { get; } = [];
        public HashSet<string> SampleBlackSeen { get; } = new(StringComparer.Ordinal);

        public GlobalMetrics(IReadOnlyList<BlackCard> black, IReadOnlyList<WhiteCard> white)
        {
            foreach (var bc in black)
                BlackDrawCounts[bc.Id] = 0;
            foreach (var wc in white)
                WhiteDrawCounts[wc.Id] = 0;
            foreach (var s in Spices)
            {
                PlayedWhiteSpice[s] = 0;
                WinningWhiteSpice[s] = 0;
                PlayedBlackSpice[s] = 0;
            }
        }

        public void AddCrash(string msg)
        {
            if (CrashSamples.Count < 10 && !CrashSamples.Contains(msg))
                CrashSamples.Add(msg);
        }

        public void AddDeadlock(string msg)
        {
            if (DeadlockSamples.Count < 10 && !DeadlockSamples.Contains(msg))
                DeadlockSamples.Add(msg);
        }

        public void AddViolation(string msg)
        {
            if (ViolationSamples.Count < 10 && !ViolationSamples.Contains(msg))
                ViolationSamples.Add(msg);
        }
    }

    private sealed record DrawUniformityStats(
        int TotalCards,
        int SeenCards,
        double CoveragePct,
        int MinDraws,
        double MeanDraws,
        int MaxDraws,
        double StdDev);

    public static int Run(string deckPath, int gameCount, string reportPath)
    {
        Console.WriteLine("============================================================");
        Console.WriteLine($"SYMULATOR GIER KARTY (GameSimulator) — {gameCount:N0} gier");
        Console.WriteLine("============================================================");

        if (gameCount <= 0)
        {
            Console.WriteLine($"[FAIL] Nieprawidłowa liczba gier: {gameCount}");
            return 1;
        }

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
            Console.WriteLine($"[FAIL] Błąd parsowania JSON talii: {ex.Message}");
            return 1;
        }

        if (deck is null || deck.Black.Count == 0 || deck.White.Count == 0)
        {
            Console.WriteLine("[FAIL] Talia jest pusta lub nieprawidłowa.");
            return 1;
        }

        var scenarios = new[]
        {
            new ScenarioConfig("Standard-4P-Czar", 2500, 4, "czar", 7, EnableRando: false, IsChaos: false),
            new ScenarioConfig("Party-8P-Czar", 2000, 8, "czar", 7, EnableRando: false, IsChaos: false),
            new ScenarioConfig("Small-3P-Rando", 1500, 3, "czar", 7, EnableRando: true, IsChaos: false),
            new ScenarioConfig("Democratic-6P", 1500, 6, "democratic", 7, EnableRando: false, IsChaos: false),
            new ScenarioConfig("Chaos-Stress-5P", 1500, 5, "czar", 7, EnableRando: false, IsChaos: true),
            new ScenarioConfig("Endurance-6P-15pts", 1000, 6, "czar", 15, EnableRando: false, IsChaos: false)
        };

        var statsList = scenarios.Select(s => new ScenarioStats(s)).ToList();
        int assigned = 0;
        for (int i = 0; i < statsList.Count; i++)
        {
            statsList[i].PlannedGames = (int)((long)gameCount * statsList[i].Config.Weight / 10000);
            assigned += statsList[i].PlannedGames;
        }
        statsList[0].PlannedGames += gameCount - assigned;

        var whiteByText = new Dictionary<string, WhiteCard>(StringComparer.Ordinal);
        foreach (var wc in deck.White)
            whiteByText.TryAdd(wc.Text, wc);

        var allPackIds = deck.Packs
            .Select(p => p.Id)
            .Concat(deck.Black.Select(c => c.Pack))
            .Concat(deck.White.Select(c => c.Pack))
            .Where(p => !string.IsNullOrWhiteSpace(p))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

        var global = new GlobalMetrics(deck.Black, deck.White);
        var sw = Stopwatch.StartNew();

        int globalGameSeed = 20270101;
        foreach (var st in statsList)
        {
            for (int g = 0; g < st.PlannedGames; g++)
            {
                var rng = new Random(unchecked(globalGameSeed++ * 16777619 + g * 31));
                RunSingleGame(deck, allPackIds, whiteByText, st, global, g, rng);
            }
        }

        // 10,000 random pairs compatibility evaluation
        var pairRng = new Random(1337);
        const int pairSampleCount = 10_000;
        double pairScoreSum = 0.0;
        int pairGoodCount = 0;
        int sameCnt = 0, sameGood = 0, adjCnt = 0, adjGood = 0, oppCnt = 0, oppGood = 0;
        for (int i = 0; i < pairSampleCount; i++)
        {
            var bc = deck.Black[pairRng.Next(deck.Black.Count)];
            var wc = deck.White[pairRng.Next(deck.White.Count)];
            var res = DeckValidator.EvaluatePairCompatibility(bc, wc);
            pairScoreSum += res.Score;
            if (res.IsGood) pairGoodCount++;
            switch (res.SpiceRelation)
            {
                case "same":
                    sameCnt++;
                    if (res.IsGood) sameGood++;
                    break;
                case "adjacent":
                    adjCnt++;
                    if (res.IsGood) adjGood++;
                    break;
                default:
                    oppCnt++;
                    if (res.IsGood) oppGood++;
                    break;
            }
        }

        sw.Stop();

        int totalCompleted = statsList.Sum(s => s.Completed);
        int totalCrashes = statsList.Sum(s => s.Crashes);
        int totalDeadlocks = statsList.Sum(s => s.Deadlocks);
        int totalViolations = statsList.Sum(s => s.InvariantViolations);

        var blackUniformity = ComputeUniformity(global.BlackDrawCounts);
        var whiteUniformity = ComputeUniformity(global.WhiteDrawCounts);

        var reportMarkdown = BuildMarkdownReport(
            deckPath,
            deck,
            gameCount,
            sw.Elapsed,
            statsList,
            global,
            blackUniformity,
            whiteUniformity,
            pairSampleCount,
            pairScoreSum / pairSampleCount,
            pairGoodCount,
            sameCnt, sameGood, adjCnt, adjGood, oppCnt, oppGood);

        string? reportDir = Path.GetDirectoryName(Path.GetFullPath(reportPath));
        if (!string.IsNullOrEmpty(reportDir))
            Directory.CreateDirectory(reportDir);
        File.WriteAllText(reportPath, reportMarkdown, Encoding.UTF8);

        bool passed = totalCrashes == 0
                      && totalDeadlocks == 0
                      && totalViolations == 0
                      && totalCompleted == gameCount;

        Console.WriteLine($"Czas wykonania: {sw.Elapsed.TotalSeconds:F2} s");
        Console.WriteLine($"Ukończone gry:  {totalCompleted:N0} / {gameCount:N0}");
        Console.WriteLine($"Crashes:        {totalCrashes}");
        Console.WriteLine($"Deadlocks:      {totalDeadlocks}");
        Console.WriteLine($"Violations:     {totalViolations}");
        Console.WriteLine($"Pokrycie kart:  czarne {blackUniformity.CoveragePct:F2}% ({blackUniformity.SeenCards}/{blackUniformity.TotalCards}), białe {whiteUniformity.CoveragePct:F2}% ({whiteUniformity.SeenCards}/{whiteUniformity.TotalCards})");
        var randoStats = statsList.FirstOrDefault(s => s.Config.EnableRando);
        if (randoStats is { Completed: > 0 })
            Console.WriteLine($"Rando WR (3P):  {randoStats.RandoWins}/{randoStats.Completed} ({randoStats.RandoWins * 100.0 / randoStats.Completed:F2}%)");
        Console.WriteLine($"Zgodność 10k:   avg={pairScoreSum / pairSampleCount:F3}, dobre={pairGoodCount * 100.0 / pairSampleCount:F2}%");
        Console.WriteLine($"Raport zapisano: {reportPath}");
        Console.WriteLine($"WYNIK: {(passed ? "PASS" : "FAIL")}");

        return passed ? 0 : 1;
    }

    private static void RunSingleGame(
        DeckFile deck,
        List<string> allPackIds,
        Dictionary<string, WhiteCard> whiteByText,
        ScenarioStats stats,
        GlobalMetrics global,
        int gameIndex,
        Random rng)
    {
        var cfg = stats.Config;
        string roomCode = $"SIM{gameIndex % 10000:D4}";

        try
        {
            var settings = new RoomSettings
            {
                EnabledPacks = new List<string>(allPackIds),
                AllowedSpices = ["neutral", "funny", "unhinged"],
                TargetScore = cfg.TargetScore,
                HandSize = 10,
                RoundTimerSeconds = 60,
                EnableRando = cfg.EnableRando,
                EnablePick2And3 = true,
                BlankCardsPerPlayer = cfg.IsChaos ? 2 : 1,
                MulliganMode = cfg.IsChaos ? (gameIndex % 2 == 0 ? "free_once" : "cost_point") : "free_once",
                JudgingMode = cfg.JudgingMode,
                AutoRevealOnTv = false
            };

            var engine = new GameEngine(roomCode, deck.Black, deck.White, settings, rng);
            engine.SetAvailablePacks(deck.Packs);

            var seatMap = new Dictionary<string, int>(StringComparer.Ordinal);
            var playerOrder = new List<PlayerState>(cfg.PlayerCount);
            for (int seat = 0; seat < cfg.PlayerCount; seat++)
            {
                string token = $"tok-{cfg.Name}-{gameIndex}-{seat}";
                var player = engine.AddPlayer($"Gracz{seat + 1}", token, isHost: seat == 0);
                seatMap[player.Id] = seat;
                playerOrder.Add(player);
            }

            var startRes = engine.StartGame();
            if (!startRes.Ok)
            {
                stats.Crashes++;
                global.AddCrash($"[{cfg.Name}] StartGame failed: {startRes.Error}");
                return;
            }

            var prevHandIds = new Dictionary<string, HashSet<string>>(StringComparer.Ordinal);
            var handDupCheck = new HashSet<string>(StringComparer.Ordinal);
            int lastBlackRoundTracked = -1;
            int lastRoundResultTracked = -1;
            string? lastRandoSubTracked = null;
            int stuckInPhaseCount = 0;
            GamePhase lastPhase = engine.Phase;
            int lastRoundNum = engine.RoundNumber;
            int steps = 0;
            int kickCount = 0;
            var gameJp2Count = 0L;

            while (engine.Phase != GamePhase.GameOver)
            {
                steps++;
                if (engine.RoundNumber > MaxRoundsPerGame || steps > MaxLoopStepsPerGame)
                {
                    stats.Deadlocks++;
                    global.AddDeadlock($"[{cfg.Name}] g={gameIndex} round={engine.RoundNumber} phase={engine.Phase} steps={steps} subs={engine.CurrentSubmissions.Count} players={engine.Players.Count}");
                    return;
                }

                if (engine.Phase == lastPhase && engine.RoundNumber == lastRoundNum)
                {
                    stuckInPhaseCount++;
                    if (stuckInPhaseCount > 25)
                    {
                        stats.Deadlocks++;
                        global.AddDeadlock($"[{cfg.Name}] stuck g={gameIndex} round={engine.RoundNumber} phase={engine.Phase} subs={engine.CurrentSubmissions.Count} czar={engine.CurrentCzarId}");
                        return;
                    }
                }
                else
                {
                    stuckInPhaseCount = 0;
                    lastPhase = engine.Phase;
                    lastRoundNum = engine.RoundNumber;
                }

                // Track newly drawn white cards & check invariants
                TrackDrawsAndCheckInvariants(
                    engine,
                    cfg.Name,
                    gameIndex,
                    prevHandIds,
                    handDupCheck,
                    global,
                    stats,
                    ref lastBlackRoundTracked,
                    ref gameJp2Count);

                switch (engine.Phase)
                {
                    case GamePhase.Playing:
                        StepPlaying(engine, cfg, rng, prevHandIds, global, stats, ref gameJp2Count, ref kickCount);
                        break;

                    case GamePhase.Judging:
                        TrackRandoSubmission(engine, whiteByText, global, stats, ref lastRandoSubTracked, ref gameJp2Count);
                        StepJudging(engine, cfg, rng, stats);
                        break;

                    case GamePhase.RoundResult:
                        TrackRandoSubmission(engine, whiteByText, global, stats, ref lastRandoSubTracked, ref gameJp2Count);
                        if (engine.RoundNumber != lastRoundResultTracked)
                        {
                            lastRoundResultTracked = engine.RoundNumber;
                            RecordRoundResult(engine, cfg, whiteByText, global, stats, rng);
                        }
                        var nextRes = engine.NextRound();
                        if (!nextRes.Ok && engine.Phase == GamePhase.RoundResult)
                        {
                            engine.HandleTimeout();
                        }
                        if (cfg.IsChaos)
                        {
                            // Reconnect most disconnected players between rounds so stress games reach GameOver naturally
                            foreach (var p in engine.Players.ToList())
                            {
                                if (!p.IsBot && !p.IsConnected && rng.NextDouble() < 0.75)
                                {
                                    var reconnected = engine.ReconnectPlayer(p.Token);
                                    if (reconnected is not null)
                                        stats.ChaosReconnects++;
                                }
                            }
                        }
                        break;

                    case GamePhase.Lobby:
                        var restartStart = engine.StartGame();
                        if (!restartStart.Ok)
                        {
                            stats.Deadlocks++;
                            global.AddDeadlock($"[{cfg.Name}] unexpected Lobby in g={gameIndex}: {restartStart.Error}");
                            return;
                        }
                        break;
                }
            }

            // Final invariant check and ensure final winning round is recorded even if engine jumped straight to GameOver
            TrackDrawsAndCheckInvariants(
                engine,
                cfg.Name,
                gameIndex,
                prevHandIds,
                handDupCheck,
                global,
                stats,
                ref lastBlackRoundTracked,
                ref gameJp2Count);
            TrackRandoSubmission(engine, whiteByText, global, stats, ref lastRandoSubTracked, ref gameJp2Count);
            if (engine.RoundNumber > 0 && engine.RoundNumber != lastRoundResultTracked)
            {
                lastRoundResultTracked = engine.RoundNumber;
                RecordRoundResult(engine, cfg, whiteByText, global, stats, rng);
            }

            stats.Completed++;
            stats.RoundsPerGame.Add(engine.RoundNumber);
            stats.BlackReshufflesTotal += engine.BlackReshuffleCount;
            stats.WhiteReshufflesTotal += engine.WhiteReshuffleCount;
            stats.Jp2AppearancesTotal += gameJp2Count;

            var winnerPlayer = engine.Players.FirstOrDefault(p => p.Id == engine.WinnerPlayerId);
            if (winnerPlayer is not null && !winnerPlayer.IsBot && seatMap.TryGetValue(winnerPlayer.Id, out int winSeat))
            {
                stats.SeatWins[winSeat]++;
            }
            else if (winnerPlayer is { IsBot: true })
            {
                stats.RandoWins++;
            }
            else
            {
                var snap = engine.GetSnapshot(null, isTvViewer: true);
                if (snap.GameWinner?.IsRando == true)
                {
                    stats.RandoWins++;
                }
                else if (snap.GameWinner is not null && seatMap.TryGetValue(snap.GameWinner.PlayerId, out int snapSeat))
                {
                    stats.SeatWins[snapSeat]++;
                }
                else
                {
                    stats.InvariantViolations++;
                    global.AddViolation($"[{cfg.Name}] GameOver bez rozpoznanego zwycięzcy (g={gameIndex}, winnerId='{engine.WinnerPlayerId}')");
                }
            }
        }
        catch (Exception ex)
        {
            stats.Crashes++;
            global.AddCrash($"[{cfg.Name}] {ex.GetType().Name}: {ex.Message}");
        }
    }

    private static void TrackDrawsAndCheckInvariants(
        GameEngine engine,
        string scenarioName,
        int gameIndex,
        Dictionary<string, HashSet<string>> prevHandIds,
        HashSet<string> handDupCheck,
        GlobalMetrics global,
        ScenarioStats stats,
        ref int lastBlackRoundTracked,
        ref long gameJp2Count)
    {
        // Track black card drawn in this round
        if (engine.CurrentBlackCard is { } bc && engine.RoundNumber > 0 && engine.RoundNumber != lastBlackRoundTracked)
        {
            lastBlackRoundTracked = engine.RoundNumber;
            global.BlackDrawCounts[bc.Id] = global.BlackDrawCounts.GetValueOrDefault(bc.Id) + 1;
            if (string.Equals(bc.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase))
            {
                global.TotalJp2BlackSeen++;
                gameJp2Count++;
            }
            switch (bc.Pick)
            {
                case 1: stats.Pick1Rounds++; break;
                case 2: stats.Pick2Rounds++; break;
                case 3: stats.Pick3Rounds++; break;
            }
        }

        // Check duplicate non-blank hand card IDs across all players + count new draws
        handDupCheck.Clear();
        foreach (var player in engine.Players)
        {
            if (player.Hand is null)
            {
                stats.InvariantViolations++;
                global.AddViolation($"[{scenarioName}] Player.Hand == null (g={gameIndex}, p={player.Id})");
                continue;
            }

            if (player.Hand.Count < 0)
            {
                stats.InvariantViolations++;
                global.AddViolation($"[{scenarioName}] Ujemna liczba kart w ręce (g={gameIndex}, p={player.Id})");
            }

            if (!prevHandIds.TryGetValue(player.Id, out var prevSet))
            {
                prevSet = new HashSet<string>(StringComparer.Ordinal);
                prevHandIds[player.Id] = prevSet;
            }

            var currentSet = new HashSet<string>(StringComparer.Ordinal);
            foreach (var card in player.Hand)
            {
                if (card.IsBlank) continue;

                if (!handDupCheck.Add(card.Id))
                {
                    stats.InvariantViolations++;
                    global.AddViolation($"[{scenarioName}] Duplikat nie-pustej karty '{card.Id}' w rękach graczy (g={gameIndex}, r={engine.RoundNumber})");
                }

                currentSet.Add(card.Id);
                if (!prevSet.Contains(card.Id))
                {
                    global.WhiteDrawCounts[card.Id] = global.WhiteDrawCounts.GetValueOrDefault(card.Id) + 1;
                    if (string.Equals(card.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase))
                    {
                        global.TotalJp2WhiteDrawn++;
                        gameJp2Count++;
                    }
                }
            }

            prevHandIds[player.Id] = currentSet;
        }
    }

    private static void TrackRandoSubmission(
        GameEngine engine,
        Dictionary<string, WhiteCard> whiteByText,
        GlobalMetrics global,
        ScenarioStats stats,
        ref string? lastRandoSubTracked,
        ref long gameJp2Count)
    {
        bool randoInPlayers = engine.Players.Any(p => p.IsBot);
        if (randoInPlayers) return;

        foreach (var sub in engine.CurrentSubmissions)
        {
            if (!sub.IsRando || sub.Id == lastRandoSubTracked) continue;
            lastRandoSubTracked = sub.Id;
            foreach (var card in sub.Cards)
            {
                if (card.IsBlank) continue;
                if (whiteByText.TryGetValue(card.Text, out var wc))
                    global.WhiteDrawCounts[wc.Id] = global.WhiteDrawCounts.GetValueOrDefault(wc.Id) + 1;
                if (string.Equals(card.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase))
                {
                    global.TotalJp2WhiteDrawn++;
                    gameJp2Count++;
                }
            }
        }
    }

    private static void StepPlaying(
        GameEngine engine,
        ScenarioConfig cfg,
        Random rng,
        Dictionary<string, HashSet<string>> prevHandIds,
        GlobalMetrics global,
        ScenarioStats stats,
        ref long gameJp2Count,
        ref int kickCount)
    {
        int pick = Math.Max(1, engine.CurrentBlackCard?.Pick ?? 1);
        var submittedPlayerIds = engine.CurrentSubmissions
            .Select(s => s.PlayerId)
            .ToHashSet(StringComparer.Ordinal);

        if (cfg.IsChaos)
        {
            var humans = engine.Players.Where(p => !p.IsBot).ToList();

            // Occasional kick (strictly keeping >= 3 human players, max 2 kicks per game so games remain lively)
            if (humans.Count >= 4 && kickCount < 2 && rng.NextDouble() < 0.025)
            {
                var nonHost = humans.Where(p => !p.IsHost).ToList();
                var target = nonHost.Count > 0 && rng.NextDouble() < 0.85
                    ? nonHost[rng.Next(nonHost.Count)]
                    : humans[rng.Next(humans.Count)];
                var kickRes = engine.KickPlayer(target.Id);
                if (kickRes.Ok)
                {
                    stats.ChaosKicks++;
                    kickCount++;
                    if (engine.Phase != GamePhase.Playing) return;
                }
            }

            // Random disconnects & reconnects
            foreach (var p in engine.Players.ToList())
            {
                if (p.IsBot) continue;
                if (p.IsConnected && p.Id != engine.CurrentCzarId && !submittedPlayerIds.Contains(p.Id) && rng.NextDouble() < 0.08)
                {
                    engine.SetPlayerConnected(p.Id, false);
                    stats.ChaosDisconnects++;
                }
                else if (!p.IsConnected && rng.NextDouble() < 0.45)
                {
                    if (engine.ReconnectPlayer(p.Token) is not null)
                        stats.ChaosReconnects++;
                }
            }

            // Occasional mulligan before submitting
            foreach (var p in engine.Players.ToList())
            {
                if (p.IsBot || !p.IsConnected || p.Id == engine.CurrentCzarId || submittedPlayerIds.Contains(p.Id))
                    continue;
                if (rng.NextDouble() < 0.07)
                {
                    var mRes = engine.Mulligan(p.Id);
                    if (mRes.Ok)
                    {
                        stats.ChaosMulligans++;
                        if (prevHandIds.TryGetValue(p.Id, out var prevSet))
                        {
                            var updated = new HashSet<string>(StringComparer.Ordinal);
                            foreach (var card in p.Hand)
                            {
                                if (card.IsBlank) continue;
                                updated.Add(card.Id);
                                if (!prevSet.Contains(card.Id))
                                {
                                    global.WhiteDrawCounts[card.Id] = global.WhiteDrawCounts.GetValueOrDefault(card.Id) + 1;
                                    if (string.Equals(card.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase))
                                    {
                                        global.TotalJp2WhiteDrawn++;
                                        gameJp2Count++;
                                    }
                                }
                            }
                            prevHandIds[p.Id] = updated;
                        }
                    }
                }
            }

            // Early timeout test even with 0 submissions (rare)
            if (engine.CurrentSubmissions.Count == 0 && rng.NextDouble() < 0.03)
            {
                stats.ChaosTimeouts++;
                engine.HandleTimeout();
                return;
            }
        }

        var unsubmitted = engine.Players
            .Where(p => !p.IsBot && p.Id != engine.CurrentCzarId && !submittedPlayerIds.Contains(p.Id))
            .ToList();

        int submittedThisTick = 0;
        foreach (var player in unsubmitted)
        {
            if (engine.Phase != GamePhase.Playing)
                break;

            // Leave disconnected players hanging occasionally in Chaos mode so timeout/skipWaiting fires
            if (cfg.IsChaos && !player.IsConnected && rng.NextDouble() < 0.65)
                continue;

            // Occasional mid-round timeout / skipWaiting once at least one submission exists
            if (cfg.IsChaos && (engine.CurrentSubmissions.Count > 0 || submittedThisTick > 0))
            {
                double roll = rng.NextDouble();
                if (roll < 0.08)
                {
                    stats.ChaosTimeouts++;
                    engine.HandleTimeout();
                    return;
                }
                if (roll < 0.13)
                {
                    stats.ChaosSkipWaits++;
                    engine.SkipWaiting();
                    return;
                }
            }

            var chosen = PickHandCards(player.Hand, pick, cfg.IsChaos, rng, out var blankTexts, out int blanksUsed);
            if (chosen.Count < pick)
                continue;

            var res = engine.SubmitPlay(player.Id, chosen, blankTexts);
            if (res.Ok)
            {
                submittedThisTick++;
                stats.ChaosBlankPlays += blanksUsed;
            }
        }

        if (engine.Phase == GamePhase.Playing)
        {
            // Force timeout or skipWaiting if disconnected players or edge cases kept phase in Playing
            if (cfg.IsChaos && rng.NextDouble() < 0.4 && engine.CurrentSubmissions.Count > 0)
            {
                stats.ChaosSkipWaits++;
                var skipRes = engine.SkipWaiting();
                if (skipRes.Ok && engine.Phase != GamePhase.Playing)
                    return;
            }

            if (cfg.IsChaos) stats.ChaosTimeouts++;
            engine.HandleTimeout();
            if (engine.Phase == GamePhase.Playing)
            {
                if (cfg.IsChaos) stats.ChaosSkipWaits++;
                engine.SkipWaiting();
            }
        }
    }

    private static List<string> PickHandCards(
        IReadOnlyList<HandCard> hand,
        int pick,
        bool allowBlankPreference,
        Random rng,
        out Dictionary<string, string>? blankTexts,
        out int blanksUsed)
    {
        blankTexts = null;
        blanksUsed = 0;

        var nonBlanks = hand.Where(c => !c.IsBlank).ToList();
        var blanks = hand.Where(c => c.IsBlank).ToList();
        Shuffle(nonBlanks, rng);
        Shuffle(blanks, rng);

        var selected = new List<HandCard>(pick);
        if (allowBlankPreference && blanks.Count > 0 && rng.NextDouble() < 0.22)
            selected.Add(blanks[0]);

        foreach (var card in nonBlanks)
        {
            if (selected.Count >= pick) break;
            selected.Add(card);
        }

        foreach (var card in blanks)
        {
            if (selected.Count >= pick) break;
            if (!selected.Contains(card))
                selected.Add(card);
        }

        var ids = new List<string>(selected.Count);
        foreach (var card in selected)
        {
            ids.Add(card.Id);
            if (card.IsBlank)
            {
                blankTexts ??= new Dictionary<string, string>(StringComparer.Ordinal);
                blankTexts[card.Id] = BlankWriteInSamples[rng.Next(BlankWriteInSamples.Length)];
                blanksUsed++;
            }
        }

        return ids;
    }

    private static void StepJudging(GameEngine engine, ScenarioConfig cfg, Random rng, ScenarioStats stats)
    {
        if (engine.CurrentSubmissions.Count == 0)
        {
            if (cfg.IsChaos) stats.ChaosTimeouts++;
            engine.HandleTimeout();
            if (engine.Phase == GamePhase.Judging)
                engine.NextRound();
            return;
        }

        if (cfg.IsChaos && rng.NextDouble() < 0.08)
        {
            stats.ChaosTimeouts++;
            engine.HandleTimeout();
            return;
        }

        var humans = engine.Players.Where(p => !p.IsBot).ToList();
        string actorId = engine.CurrentCzarId
                         ?? humans.FirstOrDefault(p => p.IsHost)?.Id
                         ?? humans.FirstOrDefault()?.Id
                         ?? string.Empty;

        // Reveal submissions
        if (engine.CurrentSubmissions.Any(s => !s.Revealed))
        {
            if (rng.NextDouble() < 0.5)
            {
                int guard = engine.CurrentSubmissions.Count + 2;
                while (guard-- > 0 && engine.Phase == GamePhase.Judging && engine.CurrentSubmissions.Any(s => !s.Revealed))
                {
                    var rev = engine.RevealNext(actorId, allowHostOverride: true);
                    if (!rev.Ok) break;
                }
            }
            else
            {
                engine.RevealAll(actorId, allowHostOverride: true);
            }

            if (engine.CurrentSubmissions.Any(s => !s.Revealed))
                engine.RevealAll(actorId, allowHostOverride: true);
        }

        if (engine.Phase != GamePhase.Judging)
            return;

        if (string.Equals(engine.Settings.JudgingMode, "democratic", StringComparison.OrdinalIgnoreCase))
        {
            foreach (var voter in humans)
            {
                if (engine.Phase != GamePhase.Judging)
                    break;
                var candidates = engine.CurrentSubmissions.Where(s => s.PlayerId != voter.Id).ToList();
                if (candidates.Count == 0)
                    candidates = engine.CurrentSubmissions.ToList();
                if (candidates.Count == 0) break;
                var pickSub = candidates[rng.Next(candidates.Count)];
                engine.CastVote(voter.Id, pickSub.Id);
            }

            if (engine.Phase == GamePhase.Judging)
            {
                engine.HandleTimeout();
            }
        }
        else
        {
            var chosen = engine.CurrentSubmissions[rng.Next(engine.CurrentSubmissions.Count)];
            var pickRes = engine.PickWinner(actorId, chosen.Id, allowHostOverride: true);
            if (!pickRes.Ok && engine.Phase == GamePhase.Judging)
            {
                string? hostId = humans.FirstOrDefault(p => p.IsHost)?.Id;
                if (!string.IsNullOrEmpty(hostId))
                    pickRes = engine.PickWinner(hostId, chosen.Id, allowHostOverride: true);
            }
            if (!pickRes.Ok && engine.Phase == GamePhase.Judging)
            {
                engine.HandleTimeout();
            }
        }
    }

    private static void RecordRoundResult(
        GameEngine engine,
        ScenarioConfig cfg,
        Dictionary<string, WhiteCard> whiteByText,
        GlobalMetrics global,
        ScenarioStats stats,
        Random rng)
    {
        stats.TotalRounds++;

        if (engine.CurrentBlackCard is { } bc)
            IncrementSpice(global.PlayedBlackSpice, bc.Spice);

        SubmittedPlay? winner = null;
        foreach (var sub in engine.CurrentSubmissions)
        {
            if (sub.IsWinner)
            {
                winner = sub;
                if (sub.IsRando)
                    stats.RandoRoundWins++;
            }

            foreach (var card in sub.Cards)
            {
                if (!card.IsBlank)
                {
                    IncrementSpice(global.PlayedWhiteSpice, card.Spice);
                    if (sub.IsWinner)
                        IncrementSpice(global.WinningWhiteSpice, card.Spice);
                    if (string.Equals(card.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase))
                        global.TotalJp2WhitePlayed++;
                }
            }
        }

        // Collect diverse, funny, naturally composed winning combinations from real rounds across all scenarios
        if (winner is not null && engine.CurrentBlackCard is { } blackCard && winner.Cards.All(c => !c.IsBlank))
        {
            bool hasJp2 = string.Equals(blackCard.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase)
                          || winner.Cards.Any(c => string.Equals(c.Pack, "jp2_jkm", StringComparison.OrdinalIgnoreCase));
            double sampleChance = (hasJp2 || blackCard.Pick >= 2) ? 0.04 : 0.015;

            if (global.FunnySamples.Count < 120 && !global.SampleBlackSeen.Contains(blackCard.Id) && rng.NextDouble() < sampleChance)
            {
                var whiteTexts = winner.Cards.Select(c => c.Text).ToList();
                var whiteSpices = winner.Cards.Select(c => c.Spice).ToList();

                double quality = 0.0;
                foreach (var wt in whiteTexts)
                {
                    if (whiteByText.TryGetValue(wt, out var wc))
                        quality += DeckValidator.EvaluatePairCompatibility(blackCard, wc).Score;
                    else
                        quality += 0.5;
                }
                quality /= Math.Max(1, whiteTexts.Count);

                // Slight preference for funny/unhinged/jp2 combos and well-fitting blanks
                if (hasJp2) quality += 0.08;
                if (whiteSpices.Any(s => string.Equals(s, "funny", StringComparison.OrdinalIgnoreCase)
                                         || string.Equals(s, "unhinged", StringComparison.OrdinalIgnoreCase)))
                    quality += 0.05;

                string composed = FormatFilledCard(blackCard.Text, whiteTexts);
                global.FunnySamples.Add(new WinningComboSample(
                    cfg.Name,
                    engine.RoundNumber,
                    blackCard.Pick,
                    blackCard.Pack,
                    blackCard.Spice,
                    whiteSpices,
                    blackCard.Text,
                    whiteTexts,
                    composed,
                    quality,
                    hasJp2));
                global.SampleBlackSeen.Add(blackCard.Id);
            }
        }
    }

    internal static string FormatFilledCard(string blackText, IReadOnlyList<string> whiteTexts)
    {
        if (whiteTexts.Count == 0)
            return blackText;

        if (!blackText.Contains("____", StringComparison.Ordinal))
        {
            string joined = string.Join(" / ", whiteTexts.Select(t => $"**{EscapeMarkdown(t.Trim())}**"));
            string trimmedBlack = blackText.TrimEnd();
            return $"{EscapeMarkdown(trimmedBlack)} {joined}";
        }

        int idx = 0;
        var sb = new StringBuilder();
        int lastPos = 0;
        foreach (Match match in BlankRegex.Matches(blackText))
        {
            sb.Append(EscapeMarkdown(blackText[lastPos..match.Index]));
            string replacement = idx < whiteTexts.Count ? whiteTexts[idx] : "____";
            idx++;

            bool atSentenceStart = IsAtSentenceStart(blackText, match.Index);
            bool atSentenceEnd = IsAtSentenceEnd(blackText, match.Index + match.Length);
            string formatted = AdjustReplacementCasingAndPeriod(replacement, atSentenceStart, atSentenceEnd);
            sb.Append("**").Append(EscapeMarkdown(formatted)).Append("**");
            lastPos = match.Index + match.Length;
        }
        sb.Append(EscapeMarkdown(blackText[lastPos..]));

        if (idx < whiteTexts.Count)
        {
            sb.Append(" / ");
            sb.Append(string.Join(" / ", whiteTexts.Skip(idx).Select(t => $"**{EscapeMarkdown(t.Trim())}**")));
        }

        return sb.ToString();
    }

    private static bool IsAtSentenceStart(string text, int index)
    {
        int i = index - 1;
        while (i >= 0 && char.IsWhiteSpace(text[i])) i--;
        if (i < 0) return true;
        return text[i] is '.' or '!' or '?' or ':';
    }

    private static bool IsAtSentenceEnd(string text, int afterIndex)
    {
        int i = afterIndex;
        while (i < text.Length && char.IsWhiteSpace(text[i])) i++;
        if (i >= text.Length) return true;
        return text[i] is '.' or '!' or '?' or ';';
    }

    private static string AdjustReplacementCasingAndPeriod(string raw, bool atSentenceStart, bool atSentenceEnd)
    {
        string s = raw.Trim();
        if (s.Length == 0) return s;

        if (!atSentenceEnd && s.EndsWith('.') && !s.EndsWith("...", StringComparison.Ordinal))
            s = s[..^1].TrimEnd();

        if (!atSentenceStart && char.IsUpper(s[0]))
        {
            string firstWord = s.Split([' ', ',', '.', ':', ';', '!', '?'], 2, StringSplitOptions.RemoveEmptyEntries)[0];
            bool keepUpper = KnownProperPrefixes.Contains(firstWord)
                             || (firstWord.Length >= 2 && char.IsUpper(firstWord[1]));
            if (!keepUpper)
                s = char.ToLower(s[0], PlCulture) + s[1..];
        }
        else if (atSentenceStart && char.IsLower(s[0]))
        {
            s = char.ToUpper(s[0], PlCulture) + s[1..];
        }

        return s;
    }

    private static string EscapeMarkdown(string text)
        => text.Replace('\r', ' ')
               .Replace('\n', ' ')
               .Replace("*", "\\*", StringComparison.Ordinal)
               .Replace("_", "\\_", StringComparison.Ordinal);

    private static void IncrementSpice(Dictionary<string, long> dict, string? spice)
    {
        string key = (spice ?? "neutral").Trim().ToLowerInvariant();
        if (!dict.ContainsKey(key))
            dict[key] = 0;
        dict[key]++;
    }

    private static void Shuffle<T>(List<T> list, Random rng)
    {
        for (int i = list.Count - 1; i > 0; i--)
        {
            int j = rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
    }

    private static DrawUniformityStats ComputeUniformity(Dictionary<string, int> counts)
    {
        if (counts.Count == 0)
            return new DrawUniformityStats(0, 0, 0, 0, 0, 0, 0);

        int min = int.MaxValue;
        int max = int.MinValue;
        int seen = 0;
        long sum = 0;
        foreach (var v in counts.Values)
        {
            if (v > 0) seen++;
            if (v < min) min = v;
            if (v > max) max = v;
            sum += v;
        }
        double mean = (double)sum / counts.Count;
        double varSum = 0;
        foreach (var v in counts.Values)
        {
            double d = v - mean;
            varSum += d * d;
        }
        double stdDev = Math.Sqrt(varSum / counts.Count);
        return new DrawUniformityStats(counts.Count, seen, seen * 100.0 / counts.Count, min, mean, max, stdDev);
    }

    private static int Percentile(List<int> sortedValues, double percentile)
    {
        if (sortedValues.Count == 0) return 0;
        int idx = (int)Math.Ceiling(percentile * sortedValues.Count) - 1;
        idx = Math.Clamp(idx, 0, sortedValues.Count - 1);
        return sortedValues[idx];
    }

    private static List<WinningComboSample> SelectBest15Samples(List<WinningComboSample> pool)
    {
        var ordered = pool
            .OrderByDescending(s => s.QualityScore)
            .ToList();

        var result = new List<WinningComboSample>(15);
        // Ensure representation: up to 3 jp2_jkm, at least 2 pick>=2 if available, then best remaining
        foreach (var s in ordered.Where(x => x.HasJp2).Take(3))
            result.Add(s);
        foreach (var s in ordered.Where(x => x.Pick >= 2 && !result.Contains(x)).Take(4))
            result.Add(s);
        foreach (var s in ordered)
        {
            if (result.Count >= 15) break;
            if (!result.Contains(s))
                result.Add(s);
        }
        return result;
    }

    private static string BuildMarkdownReport(
        string deckPath,
        DeckFile deck,
        int gameCount,
        TimeSpan elapsed,
        List<ScenarioStats> statsList,
        GlobalMetrics global,
        DrawUniformityStats blackUni,
        DrawUniformityStats whiteUni,
        int pairSampleCount,
        double pairAvgScore,
        int pairGoodCount,
        int sameCnt, int sameGood,
        int adjCnt, int adjGood,
        int oppCnt, int oppGood)
    {
        int totalCompleted = statsList.Sum(s => s.Completed);
        int totalCrashes = statsList.Sum(s => s.Crashes);
        int totalDeadlocks = statsList.Sum(s => s.Deadlocks);
        int totalViolations = statsList.Sum(s => s.InvariantViolations);
        long totalRounds = statsList.Sum(s => s.TotalRounds);
        long totalPick1 = statsList.Sum(s => s.Pick1Rounds);
        long totalPick2 = statsList.Sum(s => s.Pick2Rounds);
        long totalPick3 = statsList.Sum(s => s.Pick3Rounds);
        long totalPicks = Math.Max(1, totalPick1 + totalPick2 + totalPick3);
        var allRounds = statsList.SelectMany(s => s.RoundsPerGame).OrderBy(x => x).ToList();
        var randoScen = statsList.FirstOrDefault(s => s.Config.EnableRando);
        bool passed = totalCrashes == 0 && totalDeadlocks == 0 && totalViolations == 0 && totalCompleted == gameCount;

        var sb = new StringBuilder();
        sb.AppendLine($"# Raport symulacji Karty ({gameCount:N0} gier)");
        sb.AppendLine();
        sb.AppendLine($"- **Status**: {(passed ? "PASS" : "FAIL")}");
        sb.AppendLine($"- **Talia**: `{deckPath}` ({deck.Black.Count} czarnych, {deck.White.Count} białych, {deck.Packs.Count} paczek)");
        sb.AppendLine($"- **Czas wykonania**: {elapsed.TotalSeconds:F2} s ({(elapsed.TotalSeconds > 0 ? gameCount / elapsed.TotalSeconds : 0):F0} gier/s)");
        sb.AppendLine($"- **Łącznie rozegranych rund**: {totalRounds:N0}");
        sb.AppendLine();

        sb.AppendLine("## Podsumowanie ogólne");
        sb.AppendLine();
        sb.AppendLine("| Metryka | Wartość |");
        sb.AppendLine("|---|---:|");
        sb.AppendLine($"| Ukończone gry | {totalCompleted:N0} / {gameCount:N0} |");
        sb.AppendLine($"| Wyjątki (crashes) | {totalCrashes} |");
        sb.AppendLine($"| Deadlocki (> {MaxRoundsPerGame} rund) | {totalDeadlocks} |");
        sb.AppendLine($"| Naruszenia niezmienników | {totalViolations} |");
        sb.AppendLine($"| Rundy/grę (avg / p50 / p95 / min / max) | {(allRounds.Count > 0 ? allRounds.Average() : 0):F2} / {Percentile(allRounds, 0.50)} / {Percentile(allRounds, 0.95)} / {(allRounds.Count > 0 ? allRounds[0] : 0)} / {(allRounds.Count > 0 ? allRounds[^1] : 0)} |");
        sb.AppendLine($"| Rozkład Pick 1 / Pick 2 / Pick 3 | {totalPick1 * 100.0 / totalPicks:F1}% / {totalPick2 * 100.0 / totalPicks:F1}% / {totalPick3 * 100.0 / totalPicks:F1}% |");
        sb.AppendLine($"| Pokrycie czarnych kart (>= 1 raz) | {blackUni.CoveragePct:F2}% ({blackUni.SeenCards}/{blackUni.TotalCards}) |");
        sb.AppendLine($"| Pokrycie białych kart (>= 1 raz) | {whiteUni.CoveragePct:F2}% ({whiteUni.SeenCards}/{whiteUni.TotalCards}) |");
        if (randoScen is { Completed: > 0 })
            sb.AppendLine($"| Win rate Rando Cardrissian (3P+Rando) | {randoScen.RandoWins}/{randoScen.Completed} ({randoScen.RandoWins * 100.0 / randoScen.Completed:F2}%) |");
        sb.AppendLine($"| Zgodność par ({pairSampleCount:N0} losowych) | avg {pairAvgScore:F3}, dobre {pairGoodCount * 100.0 / pairSampleCount:F2}% |");
        sb.AppendLine($"| Śr. pojawień kart `jp2_jkm` na grę (czarne + białe dobrane) | {(totalCompleted > 0 ? (global.TotalJp2BlackSeen + global.TotalJp2WhiteDrawn) / (double)totalCompleted : 0):F2} |");
        sb.AppendLine();

        sb.AppendLine("## Porównanie scenariuszy");
        sb.AppendLine();
        sb.AppendLine("| Scenariusz | Plan | OK | Crash | Deadlock | Viol | Rundy Avg | Min | P50 | P95 | Max | Pick 1/2/3 % | Przetas. C/B | Max Δ miejsca | Rando WR | jp2_jkm/grę |");
        sb.AppendLine("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
        foreach (var s in statsList)
        {
            var r = s.RoundsPerGame.OrderBy(x => x).ToList();
            long sp = Math.Max(1, s.Pick1Rounds + s.Pick2Rounds + s.Pick3Rounds);
            double bResh = s.Completed > 0 ? (double)s.BlackReshufflesTotal / s.Completed : 0;
            double wResh = s.Completed > 0 ? (double)s.WhiteReshufflesTotal / s.Completed : 0;
            string randoCol = s.Config.EnableRando && s.Completed > 0
                ? $"{s.RandoWins * 100.0 / s.Completed:F1}%"
                : "—";
            double jp2PerGame = s.Completed > 0 ? (double)s.Jp2AppearancesTotal / s.Completed : 0;

            sb.AppendLine($"| {s.Config.Name} | {s.PlannedGames} | {s.Completed} | {s.Crashes} | {s.Deadlocks} | {s.InvariantViolations} | {(r.Count > 0 ? r.Average() : 0):F2} | {(r.Count > 0 ? r[0] : 0)} | {Percentile(r, 0.50)} | {Percentile(r, 0.95)} | {(r.Count > 0 ? r[^1] : 0)} | {s.Pick1Rounds * 100.0 / sp:F1}/{s.Pick2Rounds * 100.0 / sp:F1}/{s.Pick3Rounds * 100.0 / sp:F1} | {bResh:F2}/{wResh:F2} | {s.MaxSeatDeviationPp:F2} pp | {randoCol} | {jp2PerGame:F2} |");
        }
        sb.AppendLine($"| **RAZEM** | **{gameCount}** | **{totalCompleted}** | **{totalCrashes}** | **{totalDeadlocks}** | **{totalViolations}** | **{(allRounds.Count > 0 ? allRounds.Average() : 0):F2}** | **{(allRounds.Count > 0 ? allRounds[0] : 0)}** | **{Percentile(allRounds, 0.50)}** | **{Percentile(allRounds, 0.95)}** | **{(allRounds.Count > 0 ? allRounds[^1] : 0)}** | **{totalPick1 * 100.0 / totalPicks:F1}/{totalPick2 * 100.0 / totalPicks:F1}/{totalPick3 * 100.0 / totalPicks:F1}** | **{(totalCompleted > 0 ? (double)statsList.Sum(s => s.BlackReshufflesTotal) / totalCompleted : 0):F2}/{(totalCompleted > 0 ? (double)statsList.Sum(s => s.WhiteReshufflesTotal) / totalCompleted : 0):F2}** | **—** | **{(randoScen is { Completed: > 0 } ? $"{randoScen.RandoWins * 100.0 / randoScen.Completed:F1}%" : "—")}** | **{(totalCompleted > 0 ? (double)statsList.Sum(s => s.Jp2AppearancesTotal) / totalCompleted : 0):F2}** |");
        sb.AppendLine();

        // Chaos stress stats
        var chaos = statsList.FirstOrDefault(s => s.Config.IsChaos);
        if (chaos is not null && chaos.PlannedGames > 0)
        {
            sb.AppendLine("## Statystyki chaosu (`Chaos-Stress-5P`)");
            sb.AppendLine();
            sb.AppendLine("| Akcja | Liczba |");
            sb.AppendLine("|---|---:|");
            sb.AppendLine($"| Disconnecty (`SetPlayerConnected(false)`) | {chaos.ChaosDisconnects:N0} |");
            sb.AppendLine($"| Reconnecty (`ReconnectPlayer`) | {chaos.ChaosReconnects:N0} |");
            sb.AppendLine($"| Timeouty AFK (`HandleTimeout`) | {chaos.ChaosTimeouts:N0} |");
            sb.AppendLine($"| Pominięcia oczekiwania (`SkipWaiting`) | {chaos.ChaosSkipWaits:N0} |");
            sb.AppendLine($"| Wymiany ręki (`Mulligan`) | {chaos.ChaosMulligans:N0} |");
            sb.AppendLine($"| Zagrane puste karty write-in | {chaos.ChaosBlankPlays:N0} |");
            sb.AppendLine($"| Wyrzucenia graczy (`KickPlayer`) | {chaos.ChaosKicks:N0} |");
            sb.AppendLine();
        }

        // Seat win distribution
        sb.AppendLine("## Rozkład zwycięstw per miejsce przy stole");
        sb.AppendLine();
        foreach (var s in statsList)
        {
            int hw = Math.Max(1, s.HumanWinsTotal);
            double expected = 100.0 / s.SeatWins.Length;
            sb.AppendLine($"### {s.Config.Name} (oczekiwane per miejsce ludzkie: {expected:F2}%, max Δ: {s.MaxSeatDeviationPp:F2} pp)");
            sb.AppendLine();
            sb.AppendLine("| Miejsce | Wygrane | Udział (%) |");
            sb.AppendLine("|---|---:|---:|");
            for (int seat = 0; seat < s.SeatWins.Length; seat++)
                sb.AppendLine($"| Seat {seat} | {s.SeatWins[seat]} | {s.SeatWins[seat] * 100.0 / hw:F2}% |");
            if (s.Config.EnableRando)
                sb.AppendLine($"| Rando Cardrissian (wygrane gry / rundy) | {s.RandoWins} / {s.RandoRoundWins} | {(s.Completed > 0 ? s.RandoWins * 100.0 / s.Completed : 0):F2}% gier |");
            sb.AppendLine();
        }

        // Deck coverage & uniformity
        sb.AppendLine("## Pokrycie talii i równomierność losowań");
        sb.AppendLine();
        sb.AppendLine("| Talia | Karty | Użyte >= 1 | Pokrycie | Min | Średnia | Max | StdDev |");
        sb.AppendLine("|---|---:|---:|---:|---:|---:|---:|---:|");
        sb.AppendLine($"| Czarne | {blackUni.TotalCards} | {blackUni.SeenCards} | {blackUni.CoveragePct:F2}% | {blackUni.MinDraws} | {blackUni.MeanDraws:F1} | {blackUni.MaxDraws} | {blackUni.StdDev:F1} |");
        sb.AppendLine($"| Białe | {whiteUni.TotalCards} | {whiteUni.SeenCards} | {whiteUni.CoveragePct:F2}% | {whiteUni.MinDraws} | {whiteUni.MeanDraws:F1} | {whiteUni.MaxDraws} | {whiteUni.StdDev:F1} |");
        sb.AppendLine();

        // Spice distribution
        sb.AppendLine("## Rozkład ostrości (`neutral`, `funny`, `unhinged`)");
        sb.AppendLine();
        long totBlackPlayed = Math.Max(1, global.PlayedBlackSpice.Values.Sum());
        long totWhitePlayed = Math.Max(1, global.PlayedWhiteSpice.Values.Sum());
        long totWhiteWon = Math.Max(1, global.WinningWhiteSpice.Values.Sum());
        sb.AppendLine("| Ostrość | Talia czarne % | Talia białe % | Zagrane czarne % | Zagrane białe % | Zwycięskie białe % |");
        sb.AppendLine("|---|---:|---:|---:|---:|---:|");
        foreach (var spice in Spices)
        {
            double db = deck.Black.Count(c => string.Equals(c.Spice, spice, StringComparison.OrdinalIgnoreCase)) * 100.0 / Math.Max(1, deck.Black.Count);
            double dw = deck.White.Count(c => string.Equals(c.Spice, spice, StringComparison.OrdinalIgnoreCase)) * 100.0 / Math.Max(1, deck.White.Count);
            double pb = global.PlayedBlackSpice.GetValueOrDefault(spice) * 100.0 / totBlackPlayed;
            double pw = global.PlayedWhiteSpice.GetValueOrDefault(spice) * 100.0 / totWhitePlayed;
            double ww = global.WinningWhiteSpice.GetValueOrDefault(spice) * 100.0 / totWhiteWon;
            sb.AppendLine($"| {spice} | {db:F2}% | {dw:F2}% | {pb:F2}% | {pw:F2}% | {ww:F2}% |");
        }
        sb.AppendLine();
        sb.AppendLine($"- Pojawienia `jp2_jkm` łącznie: czarne={global.TotalJp2BlackSeen:N0}, białe dobrane={global.TotalJp2WhiteDrawn:N0}, białe zagrane={global.TotalJp2WhitePlayed:N0}");
        sb.AppendLine();

        // Pair compatibility
        sb.AppendLine($"## Zgodność kontekstowo-gramatyczna ({pairSampleCount:N0} losowych par)");
        sb.AppendLine();
        sb.AppendLine("| Kategoria | Pary | Dobre (>= 0.75) | Odsetek |");
        sb.AppendLine("|---|---:|---:|---:|");
        sb.AppendLine($"| Wszystkie losowe pary | {pairSampleCount:N0} | {pairGoodCount:N0} | {pairGoodCount * 100.0 / pairSampleCount:F2}% |");
        sb.AppendLine($"| Ta sama ostrość | {sameCnt:N0} | {sameGood:N0} | {(sameCnt > 0 ? sameGood * 100.0 / sameCnt : 0):F2}% |");
        sb.AppendLine($"| Sąsiednia ostrość | {adjCnt:N0} | {adjGood:N0} | {(adjCnt > 0 ? adjGood * 100.0 / adjCnt : 0):F2}% |");
        sb.AppendLine($"| Skrajna ostrość (neutral vs unhinged) | {oppCnt:N0} | {oppGood:N0} | {(oppCnt > 0 ? oppGood * 100.0 / oppCnt : 0):F2}% |");
        sb.AppendLine();

        // 15 sample funny winning combos
        sb.AppendLine("## 15 przykładowych zwycięskich kombinacji z symulowanych rund");
        sb.AppendLine();
        var top15 = SelectBest15Samples(global.FunnySamples);
        for (int i = 0; i < top15.Count; i++)
        {
            var s = top15[i];
            sb.AppendLine($"{i + 1}. {s.ComposedText}  ");
            sb.AppendLine($"   *({s.ScenarioName}, runda {s.RoundNumber}, pick {s.Pick}, paczka: `{s.BlackPack}`, ostrość: `{s.BlackSpice}` + `{string.Join("/", s.WhiteSpices)}`)*");
        }
        sb.AppendLine();

        // Diagnostics
        sb.AppendLine("## Diagnostyka błędów i niezmienników");
        sb.AppendLine();
        if (global.CrashSamples.Count == 0 && global.DeadlockSamples.Count == 0 && global.ViolationSamples.Count == 0)
        {
            sb.AppendLine("Brak błędów, deadlocków i naruszeń niezmienników.");
        }
        else
        {
            if (global.CrashSamples.Count > 0)
            {
                sb.AppendLine("### Wyjątki (max 10)");
                foreach (var c in global.CrashSamples)
                    sb.AppendLine($"- `{c}`");
                sb.AppendLine();
            }
            if (global.DeadlockSamples.Count > 0)
            {
                sb.AppendLine("### Deadlocki (max 10)");
                foreach (var d in global.DeadlockSamples)
                    sb.AppendLine($"- `{d}`");
                sb.AppendLine();
            }
            if (global.ViolationSamples.Count > 0)
            {
                sb.AppendLine("### Naruszenia niezmienników (max 10)");
                foreach (var v in global.ViolationSamples)
                    sb.AppendLine($"- `{v}`");
                sb.AppendLine();
            }
        }

        return sb.ToString();
    }
}
