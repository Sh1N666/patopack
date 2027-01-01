using System.Text.Json;

namespace Karty.Party.Games;

public sealed class RoastEngine : IPartyGameEngine
{
    private const string PhaseWriting = "writing";
    private const string PhaseVoting = "voting";
    private const string PhaseReveal = "reveal";
    private const string PhaseFinished = "finished";

    private const string BotPlayerId = "__bot_janusz__";
    private const string BotDisplayName = "Janusz Bot";

    private const double WritingDurationSeconds = 50.0;
    private const double VotingDurationSeconds = 35.0;
    private const double RevealDurationSeconds = 14.0;

    private const int MaxAnswerLength = 140;
    private const int GoldPoints = 1000;
    private const int SilverPoints = 500;
    private const int GoldenTongueBonus = 300;

    private static readonly RoastPromptItem[] FallbackGeneralPrompts =
    [
        new()
        {
            Id = "fb_gen_1",
            Category = "chaos",
            Prompt = "Najgorsze hasło, które można wykrzyczeć na wigilii po trzeciej wódce.",
            BotAnswers =
            [
                "Kto w zeszłym roku zajebał kompot z suszu?",
                "Dobra, czas podzielić spadek po babci zanim ostygnie karp.",
                "Wujek, oddawaj pilota albo lecisz z opłatkiem na balkon."
            ]
        },
        new()
        {
            Id = "fb_gen_2",
            Category = "polska",
            Prompt = "Co naprawdę znajduje się w zapomnianym pudełku po margarynie w zamrażarce?",
            BotAnswers =
            [
                "Koper z czasów, kiedy dolar był po dwa złote.",
                "Zamrożone marzenia i pół kotleta z zeszłego roku.",
                "Gówno nie masło — oczywiście zamrożony bigos."
            ]
        }
    ];

    private static readonly RoastPromptItem[] FallbackPlayerPrompts =
    [
        new()
        {
            Id = "fb_pl_1",
            Category = "roast",
            Prompt = "Jedyna rzecz, której {PLAYER} nie powinien nigdy robić bez nadzoru dorosłych.",
            BotAnswers =
            [
                "Pisać wiadomości po północy i robić przelewy.",
                "Gotować wody — serio, spaliłby czajnik.",
                "Dawać komukolwiek życiowe rady na trzeźwo."
            ]
        }
    ];

    private static readonly string[] EmergencyBotAnswers =
    [
        "Nawet mój stary by się tu kurwa załamał.",
        "Brak słów, zostawiam tylko westchnienie rozczarowania.",
        "To jest tak pojebane, że nie mam puenty.",
        "Wszyscy siedzicie cicho jak na kolokwium z algebry."
    ];

    private readonly PartyContentRepository _content;
    private readonly Lock _sync = new();

    private Random _rng = Random.Shared;
    private PartyGameConfig _config = new();
    private double _timerMultiplier = 1.0;

    private readonly List<PlayerSnapshot> _players = [];
    private readonly Dictionary<string, PlayerSnapshot> _playersById = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _scores = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _lastRoundDeltas = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _totalGoldVotes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _totalSilverVotes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _botVotesReceivedByPlayer = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _goldenTongues = new(StringComparer.Ordinal);
    private readonly List<string> _personalRoastTargets = [];

    private readonly List<RoastPromptItem> _generalDeck = [];
    private readonly List<RoastPromptItem> _playerDeck = [];
    private int _generalDeckIndex;
    private int _playerDeckIndex;

    private string _phase = PhaseFinished;
    private int _round;
    private int _totalRounds = 4;
    private int _personalRoastRound = -1;
    private int _multiplier = 1;
    private bool _isPersonalRoast;
    private bool _isFinal;
    private string? _roastTargetName;
    private string _currentPromptText = "";
    private RoastPromptItem _currentPromptItem = FallbackGeneralPrompts[0];
    private double _phaseTimer;
    private int _lastDisplayedSeconds;

    private int _botScore;
    private readonly List<string> _fooledByBotNames = [];

    private readonly Dictionary<string, string> _submissions = new(StringComparer.Ordinal);
    private readonly Dictionary<string, PlayerVote> _votes = new(StringComparer.Ordinal);
    private readonly List<RoundAnswer> _currentAnswers = [];

    public RoastEngine(PartyContentRepository content)
    {
        ArgumentNullException.ThrowIfNull(content);
        _content = content;
    }

    public string GameId => "roast";
    public string DisplayName => "Trybunał Chamstwa";
    public bool IsRealtime => false;

    public bool IsFinished
    {
        get
        {
            lock (_sync)
            {
                return _phase == PhaseFinished;
            }
        }
    }

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        ArgumentNullException.ThrowIfNull(players);
        ArgumentNullException.ThrowIfNull(config);
        ArgumentNullException.ThrowIfNull(rng);

        lock (_sync)
        {
            _rng = rng;
            _config = config.Clone();
            _timerMultiplier = double.IsFinite(_config.TimerMultiplier) && _config.TimerMultiplier > 0.25
                ? Math.Min(3.0, _config.TimerMultiplier)
                : 1.0;

            _players.Clear();
            _playersById.Clear();
            _scores.Clear();
            _lastRoundDeltas.Clear();
            _totalGoldVotes.Clear();
            _totalSilverVotes.Clear();
            _botVotesReceivedByPlayer.Clear();
            _goldenTongues.Clear();
            _personalRoastTargets.Clear();

            foreach (var p in players)
            {
                if (string.IsNullOrWhiteSpace(p.Id) || _playersById.ContainsKey(p.Id))
                {
                    continue;
                }

                var snapshot = new PlayerSnapshot(
                    Id: p.Id,
                    Name: string.IsNullOrWhiteSpace(p.Name) ? "Anonim" : p.Name,
                    Avatar: string.IsNullOrWhiteSpace(p.Avatar) ? "💀" : p.Avatar,
                    Color: string.IsNullOrWhiteSpace(p.Color) ? "#ec4899" : p.Color);

                _players.Add(snapshot);
                _playersById[snapshot.Id] = snapshot;
                _scores[snapshot.Id] = 0;
                _lastRoundDeltas[snapshot.Id] = 0;
                _totalGoldVotes[snapshot.Id] = 0;
                _totalSilverVotes[snapshot.Id] = 0;
                _botVotesReceivedByPlayer[snapshot.Id] = 0;
                _goldenTongues[snapshot.Id] = 0;
            }

            _totalRounds = Math.Clamp(_config.Rounds ?? 4, 2, 8);
            _personalRoastRound = _totalRounds >= 3 && _players.Count > 0
                ? (_totalRounds / 2) + 1
                : -1;

            _botScore = 0;
            _fooledByBotNames.Clear();

            BuildShuffledDecks();

            if (_players.Count == 0)
            {
                _round = 0;
                _phase = PhaseFinished;
                _phaseTimer = 0;
                _lastDisplayedSeconds = 0;
                return;
            }

            StartRound(1);
        }
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        var normalizedAction = action?.Trim().ToLowerInvariant() ?? "";

        lock (_sync)
        {
            return normalizedAction switch
            {
                "submit_answer" => HandleSubmitAnswer(playerId, payload),
                "vote" => HandleVote(playerId, payload),
                "next" => HandleNext(isHost),
                "skip_timer" => HandleSkipTimer(isHost),
                _ => (false, $"Nieznana akcja: {action}.")
            };
        }
    }

    public void HandleFastInput(string playerId, int dir, bool boost) { }

    public bool Tick(double dtSeconds)
    {
        if (!double.IsFinite(dtSeconds) || dtSeconds <= 0)
        {
            return false;
        }

        lock (_sync)
        {
            if (_phase == PhaseFinished)
            {
                return false;
            }

            _phaseTimer -= dtSeconds;
            if (_phaseTimer <= 0)
            {
                _phaseTimer = 0;
                switch (_phase)
                {
                    case PhaseWriting:
                        EnterVotingPhase();
                        break;
                    case PhaseVoting:
                        EnterRevealPhase();
                        break;
                    case PhaseReveal:
                        AdvanceAfterReveal();
                        break;
                }

                _lastDisplayedSeconds = ComputeTimerRemaining();
                return true;
            }

            var currentSeconds = ComputeTimerRemaining();
            if (currentSeconds != _lastDisplayedSeconds)
            {
                _lastDisplayedSeconds = currentSeconds;
                return true;
            }

            return false;
        }
    }

    public object? BuildRealtimeTvFrame() => null;

    public object? BuildRealtimePlayerHud(string playerId) => null;

    public object BuildTvState()
    {
        lock (_sync)
        {
            var timerRemaining = ComputeTimerRemaining();
            var players = BuildPlayersStateList();
            var answers = BuildTvAnswersList();
            var fooled = _phase is PhaseReveal or PhaseFinished
                ? _fooledByBotNames.ToArray()
                : [];

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                multiplier = _multiplier,
                isPersonalRoast = _isPersonalRoast,
                isFinal = _isFinal,
                roastTargetName = _roastTargetName,
                prompt = _currentPromptText,
                timerRemaining,
                players,
                answers,
                botEnabled = _config.EnableBot,
                botScore = _botScore,
                fooledByBotNames = fooled
            };
        }
    }

    public object BuildPlayerState(string playerId)
    {
        lock (_sync)
        {
            var safePlayerId = playerId ?? "";
            var timerRemaining = ComputeTimerRemaining();
            var players = BuildPlayersStateList();
            var answers = BuildPlayerAnswersList(safePlayerId);
            var fooled = _phase is PhaseReveal or PhaseFinished
                ? _fooledByBotNames.ToArray()
                : [];

            var hasSubmitted = _submissions.TryGetValue(safePlayerId, out var mySubmission);
            var hasVoted = _votes.TryGetValue(safePlayerId, out var myVote);

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                multiplier = _multiplier,
                isPersonalRoast = _isPersonalRoast,
                isFinal = _isFinal,
                roastTargetName = _roastTargetName,
                prompt = _currentPromptText,
                timerRemaining,
                players,
                answers,
                botEnabled = _config.EnableBot,
                botScore = _botScore,
                fooledByBotNames = fooled,
                myPlayerId = safePlayerId,
                mySubmission = hasSubmitted ? mySubmission : null,
                hasSubmitted,
                hasVoted,
                myGoldId = hasVoted ? myVote?.GoldId : null,
                mySilverId = hasVoted ? myVote?.SilverId : null,
                myScore = _scores.GetValueOrDefault(safePlayerId),
                myLastDelta = _lastRoundDeltas.GetValueOrDefault(safePlayerId)
            };
        }
    }

    public Dictionary<string, int> GetFinalScores()
    {
        lock (_sync)
        {
            var result = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
            foreach (var p in _players)
            {
                result[p.Id] = _scores.GetValueOrDefault(p.Id);
            }
            return result;
        }
    }

    public List<PartyAwardDto> GetAwards()
    {
        lock (_sync)
        {
            var awards = new List<PartyAwardDto>();
            if (_players.Count == 0)
            {
                return awards;
            }

            // Największy Cham — najwięcej złotych głosów
            var topCham = _players
                .OrderByDescending(p => _totalGoldVotes.GetValueOrDefault(p.Id))
                .ThenByDescending(p => _scores.GetValueOrDefault(p.Id))
                .FirstOrDefault();

            if (topCham is not null && _totalGoldVotes.GetValueOrDefault(topCham.Id) > 0)
            {
                var golds = _totalGoldVotes[topCham.Id];
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topCham.Id,
                    PlayerName = topCham.Name,
                    Title = "Największy Cham",
                    Subtitle = $"{golds} {PluralizeGoldVote(golds)} — zero litości.",
                    Icon = "🔥"
                });
            }

            // Klasyczny Janusz — najczęściej głosował na bota
            var topJanusz = _players
                .OrderByDescending(p => _botVotesReceivedByPlayer.GetValueOrDefault(p.Id))
                .ThenBy(p => _scores.GetValueOrDefault(p.Id))
                .FirstOrDefault();

            if (topJanusz is not null && _botVotesReceivedByPlayer.GetValueOrDefault(topJanusz.Id) > 0)
            {
                var count = _botVotesReceivedByPlayer[topJanusz.Id];
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topJanusz.Id,
                    PlayerName = topJanusz.Name,
                    Title = "Klasyczny Janusz",
                    Subtitle = $"Dał się wkręcić Janusz Botowi ({count}×). Ja pierdolę.",
                    Icon = "🤡"
                });
            }

            // Ofiara Wieczoru — cel personalnego roasta
            if (_personalRoastTargets.Count > 0)
            {
                var victimId = _personalRoastTargets
                    .GroupBy(id => id, StringComparer.Ordinal)
                    .OrderByDescending(g => g.Count())
                    .Select(g => g.Key)
                    .FirstOrDefault();

                if (victimId is not null && _playersById.TryGetValue(victimId, out var victim))
                {
                    awards.Add(new PartyAwardDto
                    {
                        PlayerId = victim.Id,
                        PlayerName = victim.Name,
                        Title = "Ofiara Wieczoru",
                        Subtitle = "Stół zrobił z ciebie główną tarczę rundy personalnej.",
                        Icon = "🎯"
                    });
                }
            }

            // Srebrny Medalista — najwięcej srebrnych głosów (w przypadku remisu preferujemy kogoś bez tytułu Największy Cham)
            var chamId = awards.FirstOrDefault(a => a.Title == "Największy Cham")?.PlayerId;
            var topSilver = _players
                .OrderByDescending(p => _totalSilverVotes.GetValueOrDefault(p.Id))
                .ThenBy(p => p.Id == chamId ? 1 : 0)
                .ThenByDescending(p => _scores.GetValueOrDefault(p.Id))
                .FirstOrDefault();

            if (topSilver is not null && _totalSilverVotes.GetValueOrDefault(topSilver.Id) > 0)
            {
                var silvers = _totalSilverVotes[topSilver.Id];
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topSilver.Id,
                    PlayerName = topSilver.Name,
                    Title = "Srebrny Medalista",
                    Subtitle = $"{silvers} {PluralizeSilverVote(silvers)} — prawie jak pierwszy.",
                    Icon = "🥈"
                });
            }

            // Złoty Język — najwięcej bonusów za 2+ złote głosy w jednej rundzie
            var topTongue = _players
                .OrderByDescending(p => _goldenTongues.GetValueOrDefault(p.Id))
                .ThenByDescending(p => _totalGoldVotes.GetValueOrDefault(p.Id))
                .FirstOrDefault();

            if (topTongue is not null && _goldenTongues.GetValueOrDefault(topTongue.Id) > 0)
            {
                var bonuses = _goldenTongues[topTongue.Id];
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topTongue.Id,
                    PlayerName = topTongue.Name,
                    Title = "Złoty Język",
                    Subtitle = $"Bonus „Złoty Język” zdobyty {bonuses}× — publika padła.",
                    Icon = "👑"
                });
            }

            return awards;
        }
    }

    private void BuildShuffledDecks()
    {
        _generalDeck.Clear();
        _generalDeck.AddRange(
            _content.RoastGeneralPrompts.Count > 0
                ? _content.RoastGeneralPrompts
                : FallbackGeneralPrompts);
        Shuffle(_generalDeck);
        _generalDeckIndex = 0;

        _playerDeck.Clear();
        _playerDeck.AddRange(
            _content.RoastPlayerPrompts.Count > 0
                ? _content.RoastPlayerPrompts
                : FallbackPlayerPrompts);
        Shuffle(_playerDeck);
        _playerDeckIndex = 0;
    }

    private RoastPromptItem DrawNextGeneralPrompt()
    {
        if (_generalDeck.Count == 0)
        {
            return FallbackGeneralPrompts[0];
        }

        if (_generalDeckIndex >= _generalDeck.Count)
        {
            Shuffle(_generalDeck);
            _generalDeckIndex = 0;
        }

        return _generalDeck[_generalDeckIndex++];
    }

    private RoastPromptItem DrawNextPlayerPrompt()
    {
        if (_playerDeck.Count == 0)
        {
            return FallbackPlayerPrompts[0];
        }

        if (_playerDeckIndex >= _playerDeck.Count)
        {
            Shuffle(_playerDeck);
            _playerDeckIndex = 0;
        }

        return _playerDeck[_playerDeckIndex++];
    }

    private void StartRound(int roundNumber)
    {
        _round = roundNumber;
        _isFinal = _round == _totalRounds;
        _multiplier = _isFinal ? 2 : 1;
        _isPersonalRoast = _round == _personalRoastRound && _players.Count > 0;

        _submissions.Clear();
        _votes.Clear();
        _currentAnswers.Clear();
        _fooledByBotNames.Clear();

        if (_isPersonalRoast)
        {
            _currentPromptItem = DrawNextPlayerPrompt();
            var target = _players[_rng.Next(_players.Count)];
            _roastTargetName = target.Name;
            _personalRoastTargets.Add(target.Id);
            _currentPromptText = _currentPromptItem.Prompt.Replace("{PLAYER}", target.Name, StringComparison.Ordinal);
        }
        else
        {
            _currentPromptItem = DrawNextGeneralPrompt();
            _roastTargetName = null;
            _currentPromptText = _currentPromptItem.Prompt;
        }

        _phase = PhaseWriting;
        _phaseTimer = WritingDurationSeconds * _timerMultiplier;
        _lastDisplayedSeconds = ComputeTimerRemaining();
    }

    private (bool Ok, string? Error) HandleSubmitAnswer(string? playerId, JsonElement payload)
    {
        if (_phase != PhaseWriting)
        {
            return (false, "Czas na pisanie ripost już się skończył.");
        }

        if (string.IsNullOrEmpty(playerId) || !_playersById.ContainsKey(playerId))
        {
            return (false, "Nieznany gracz.");
        }

        if (!TryGetString(payload, "text", out var rawText))
        {
            return (false, "Brak pola 'text' z odpowiedzią.");
        }

        var cleaned = SanitizeAnswer(rawText);
        var normalized = PartyContentRepository.Normalize(cleaned);
        if (string.IsNullOrEmpty(cleaned) || string.IsNullOrEmpty(normalized))
        {
            return (false, "Wpisz konkretną ripostę, puste gówno się nie liczy.");
        }

        foreach (var (otherPlayerId, otherText) in _submissions)
        {
            if (otherPlayerId == playerId)
            {
                continue;
            }

            if (PartyContentRepository.Normalize(otherText) == normalized)
            {
                return (false, "Ktoś już wrzucił taką samą odpowiedź — wymyśl coś innego.");
            }
        }

        _submissions[playerId] = cleaned;

        if (_submissions.Count >= _players.Count)
        {
            EnterVotingPhase();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleVote(string? playerId, JsonElement payload)
    {
        if (_phase != PhaseVoting)
        {
            return (false, "Głosowanie nie jest teraz aktywne.");
        }

        if (string.IsNullOrEmpty(playerId) || !_playersById.TryGetValue(playerId, out _))
        {
            return (false, "Nieznany gracz.");
        }

        if (_votes.ContainsKey(playerId))
        {
            return (false, "Już oddałeś swoje głosy w tej rundzie.");
        }

        if (!TryGetString(payload, "goldId", out var goldIdRaw) || string.IsNullOrWhiteSpace(goldIdRaw))
        {
            return (false, "Musisz wskazać złoty głos (goldId).");
        }

        var goldId = goldIdRaw.Trim();
        var goldAnswer = _currentAnswers.FirstOrDefault(a => a.Id == goldId);
        if (goldAnswer is null)
        {
            return (false, "Nieprawidłowy wybór złotego głosu.");
        }

        if (!goldAnswer.IsBot && goldAnswer.AuthorId == playerId)
        {
            return (false, "Nie możesz głosować na własną ripostę.");
        }

        if (!TryGetOptionalString(payload, "silverId", out var silverIdRaw))
        {
            return (false, "Nieprawidłowy format pola 'silverId'.");
        }

        var silverId = string.IsNullOrWhiteSpace(silverIdRaw) ? null : silverIdRaw.Trim();
        var availableOtherCount = _currentAnswers.Count(a => a.IsBot || a.AuthorId != playerId);

        if (availableOtherCount >= 2)
        {
            if (silverId is null)
            {
                return (false, "Musisz wybrać również srebrny głos (silverId).");
            }

            if (silverId == goldId)
            {
                return (false, "Złoty i srebrny głos muszą wskazywać różne odpowiedzi.");
            }

            var silverAnswer = _currentAnswers.FirstOrDefault(a => a.Id == silverId);
            if (silverAnswer is null)
            {
                return (false, "Nieprawidłowy wybór srebrnego głosu.");
            }

            if (!silverAnswer.IsBot && silverAnswer.AuthorId == playerId)
            {
                return (false, "Nie możesz głosować na własną ripostę.");
            }
        }
        else if (silverId is not null)
        {
            if (silverId == goldId)
            {
                return (false, "Złoty i srebrny głos muszą wskazywać różne odpowiedzi.");
            }

            var silverAnswer = _currentAnswers.FirstOrDefault(a => a.Id == silverId);
            if (silverAnswer is null)
            {
                return (false, "Nieprawidłowy wybór srebrnego głosu.");
            }

            if (!silverAnswer.IsBot && silverAnswer.AuthorId == playerId)
            {
                return (false, "Nie możesz głosować na własną ripostę.");
            }
        }

        _votes[playerId] = new PlayerVote(goldId, silverId);

        if (_votes.Count >= _players.Count)
        {
            EnterRevealPhase();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleNext(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może przejść dalej.");
        }

        if (_phase != PhaseReveal)
        {
            return (false, "Komenda 'next' działa tylko w fazie wyników rundy.");
        }

        AdvanceAfterReveal();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleSkipTimer(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może pominąć licznik.");
        }

        switch (_phase)
        {
            case PhaseWriting:
                EnterVotingPhase();
                return (true, null);
            case PhaseVoting:
                EnterRevealPhase();
                return (true, null);
            case PhaseReveal:
                AdvanceAfterReveal();
                return (true, null);
            default:
                return (false, "Gra już się zakończyła.");
        }
    }

    private void EnterVotingPhase()
    {
        _currentAnswers.Clear();
        _votes.Clear();
        _fooledByBotNames.Clear();

        var usedNorms = new HashSet<string>(StringComparer.Ordinal);

        foreach (var player in _players)
        {
            if (!_submissions.TryGetValue(player.Id, out var text))
            {
                continue;
            }

            usedNorms.Add(PartyContentRepository.Normalize(text));
            _currentAnswers.Add(new RoundAnswer
            {
                AuthorId = player.Id,
                AuthorName = player.Name,
                IsBot = false,
                Text = text
            });
        }

        var botPool = BuildBotAnswerPool();

        if (_config.EnableBot)
        {
            AddNextBotAnswer(botPool, usedNorms);
        }

        // Jeśli po timeout (lub bez bota) jest mniej niż 2 odpowiedzi łącznie, dołóż zapasowe odpowiedzi bota
        while (_currentAnswers.Count < 2)
        {
            AddNextBotAnswer(botPool, usedNorms);
        }

        Shuffle(_currentAnswers);
        for (var i = 0; i < _currentAnswers.Count; i++)
        {
            _currentAnswers[i].Id = $"a_{i + 1}";
        }

        _phase = PhaseVoting;
        _phaseTimer = VotingDurationSeconds * _timerMultiplier;
        _lastDisplayedSeconds = ComputeTimerRemaining();
    }

    private List<string> BuildBotAnswerPool()
    {
        var pool = new List<string>();
        var targetName = _roastTargetName ?? "kogoś z pokoju";

        if (_currentPromptItem.BotAnswers is { Count: > 0 })
        {
            foreach (var raw in _currentPromptItem.BotAnswers)
            {
                var text = _isPersonalRoast
                    ? raw.Replace("{PLAYER}", targetName, StringComparison.Ordinal)
                    : raw;
                var cleaned = SanitizeAnswer(text);
                if (!string.IsNullOrEmpty(cleaned))
                {
                    pool.Add(cleaned);
                }
            }
        }

        Shuffle(pool);

        var emergency = EmergencyBotAnswers.ToList();
        Shuffle(emergency);
        pool.AddRange(emergency);

        return pool;
    }

    private void AddNextBotAnswer(List<string> botPool, HashSet<string> usedNorms)
    {
        string? chosen = null;

        for (var i = 0; i < botPool.Count; i++)
        {
            var candidate = botPool[i];
            var norm = PartyContentRepository.Normalize(candidate);
            if (!string.IsNullOrEmpty(norm) && usedNorms.Add(norm))
            {
                chosen = candidate;
                botPool.RemoveAt(i);
                break;
            }
        }

        if (chosen is null)
        {
            var suffix = _currentAnswers.Count + 1;
            chosen = $"Brak słów po raz #{suffix}, ja pierdolę.";
            usedNorms.Add(PartyContentRepository.Normalize(chosen));
        }

        _currentAnswers.Add(new RoundAnswer
        {
            AuthorId = BotPlayerId,
            AuthorName = BotDisplayName,
            IsBot = true,
            Text = chosen
        });
    }

    private void EnterRevealPhase()
    {
        foreach (var p in _players)
        {
            _lastRoundDeltas[p.Id] = 0;
        }
        _fooledByBotNames.Clear();

        var answerById = _currentAnswers.ToDictionary(a => a.Id, StringComparer.Ordinal);
        var fooledSet = new HashSet<string>(StringComparer.Ordinal);

        foreach (var (voterId, vote) in _votes)
        {
            if (!_playersById.TryGetValue(voterId, out var voter))
            {
                continue;
            }

            if (answerById.TryGetValue(vote.GoldId, out var goldAnswer))
            {
                goldAnswer.GoldVotes++;
                goldAnswer.GoldVoterNames.Add(voter.Name);
                goldAnswer.PointsEarned += GoldPoints * _multiplier;

                if (goldAnswer.IsBot)
                {
                    _botVotesReceivedByPlayer[voterId] = _botVotesReceivedByPlayer.GetValueOrDefault(voterId) + 1;
                    if (fooledSet.Add(voterId))
                    {
                        _fooledByBotNames.Add(voter.Name);
                    }
                }
            }

            if (vote.SilverId is not null && answerById.TryGetValue(vote.SilverId, out var silverAnswer))
            {
                silverAnswer.SilverVotes++;
                silverAnswer.SilverVoterNames.Add(voter.Name);
                silverAnswer.PointsEarned += SilverPoints * _multiplier;

                if (silverAnswer.IsBot)
                {
                    _botVotesReceivedByPlayer[voterId] = _botVotesReceivedByPlayer.GetValueOrDefault(voterId) + 1;
                    if (fooledSet.Add(voterId))
                    {
                        _fooledByBotNames.Add(voter.Name);
                    }
                }
            }
        }

        foreach (var answer in _currentAnswers)
        {
            if (answer.GoldVotes >= 2)
            {
                answer.GoldenTongue = true;
                answer.BonusPoints = GoldenTongueBonus * _multiplier;
                answer.PointsEarned += answer.BonusPoints;
            }

            if (answer.IsBot)
            {
                _botScore += answer.PointsEarned;
            }
            else
            {
                _scores[answer.AuthorId] = _scores.GetValueOrDefault(answer.AuthorId) + answer.PointsEarned;
                _lastRoundDeltas[answer.AuthorId] = _lastRoundDeltas.GetValueOrDefault(answer.AuthorId) + answer.PointsEarned;
                _totalGoldVotes[answer.AuthorId] = _totalGoldVotes.GetValueOrDefault(answer.AuthorId) + answer.GoldVotes;
                _totalSilverVotes[answer.AuthorId] = _totalSilverVotes.GetValueOrDefault(answer.AuthorId) + answer.SilverVotes;
                if (answer.GoldenTongue)
                {
                    _goldenTongues[answer.AuthorId] = _goldenTongues.GetValueOrDefault(answer.AuthorId) + 1;
                }
            }
        }

        _currentAnswers.Sort((a, b) =>
        {
            var cmp = b.PointsEarned.CompareTo(a.PointsEarned);
            if (cmp != 0) return cmp;
            cmp = b.GoldVotes.CompareTo(a.GoldVotes);
            if (cmp != 0) return cmp;
            cmp = b.SilverVotes.CompareTo(a.SilverVotes);
            if (cmp != 0) return cmp;
            return string.Compare(a.Id, b.Id, StringComparison.Ordinal);
        });

        _phase = PhaseReveal;
        _phaseTimer = RevealDurationSeconds;
        _lastDisplayedSeconds = ComputeTimerRemaining();
    }

    private void AdvanceAfterReveal()
    {
        if (_round >= _totalRounds)
        {
            _phase = PhaseFinished;
            _phaseTimer = 0;
            _lastDisplayedSeconds = 0;
            return;
        }

        StartRound(_round + 1);
    }

    private int ComputeTimerRemaining()
    {
        if (_phase == PhaseFinished || _phaseTimer <= 0)
        {
            return 0;
        }

        return (int)Math.Ceiling(_phaseTimer);
    }

    private object[] BuildPlayersStateList()
    {
        var list = new object[_players.Count];
        for (var i = 0; i < _players.Count; i++)
        {
            var p = _players[i];
            list[i] = new
            {
                id = p.Id,
                name = p.Name,
                avatar = p.Avatar,
                color = p.Color,
                score = _scores.GetValueOrDefault(p.Id),
                hasSubmitted = _submissions.ContainsKey(p.Id),
                hasVoted = _votes.ContainsKey(p.Id)
            };
        }
        return list;
    }

    private object[] BuildTvAnswersList()
    {
        if (_phase == PhaseWriting)
        {
            return [];
        }

        var list = new object[_currentAnswers.Count];
        if (_phase == PhaseVoting)
        {
            // Zero przecieków authorId / authorName / isBot przed fazą reveal
            for (var i = 0; i < _currentAnswers.Count; i++)
            {
                var a = _currentAnswers[i];
                list[i] = new
                {
                    id = a.Id,
                    text = a.Text
                };
            }
            return list;
        }

        for (var i = 0; i < _currentAnswers.Count; i++)
        {
            var a = _currentAnswers[i];
            list[i] = new
            {
                id = a.Id,
                text = a.Text,
                authorId = a.AuthorId,
                authorName = a.AuthorName,
                isBot = a.IsBot,
                goldVotes = a.GoldVotes,
                silverVotes = a.SilverVotes,
                pointsEarned = a.PointsEarned,
                bonusPoints = a.BonusPoints,
                goldenTongue = a.GoldenTongue,
                goldVoterNames = a.GoldVoterNames.ToArray(),
                silverVoterNames = a.SilverVoterNames.ToArray()
            };
        }
        return list;
    }

    private object[] BuildPlayerAnswersList(string playerId)
    {
        if (_phase == PhaseWriting)
        {
            return [];
        }

        var list = new object[_currentAnswers.Count];
        if (_phase == PhaseVoting)
        {
            // Tylko flaga isMine dla własnej odpowiedzi — zero przecieków cudzych autorów
            for (var i = 0; i < _currentAnswers.Count; i++)
            {
                var a = _currentAnswers[i];
                list[i] = new
                {
                    id = a.Id,
                    text = a.Text,
                    isMine = !a.IsBot && a.AuthorId == playerId
                };
            }
            return list;
        }

        for (var i = 0; i < _currentAnswers.Count; i++)
        {
            var a = _currentAnswers[i];
            list[i] = new
            {
                id = a.Id,
                text = a.Text,
                authorId = a.AuthorId,
                authorName = a.AuthorName,
                isBot = a.IsBot,
                goldVotes = a.GoldVotes,
                silverVotes = a.SilverVotes,
                pointsEarned = a.PointsEarned,
                bonusPoints = a.BonusPoints,
                goldenTongue = a.GoldenTongue,
                goldVoterNames = a.GoldVoterNames.ToArray(),
                silverVoterNames = a.SilverVoterNames.ToArray(),
                isMine = !a.IsBot && a.AuthorId == playerId
            };
        }
        return list;
    }

    private static string SanitizeAnswer(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return "";
        }

        var singleLine = raw
            .Replace('\r', ' ')
            .Replace('\n', ' ')
            .Replace('\t', ' ')
            .Trim();

        if (singleLine.Length > MaxAnswerLength)
        {
            var cut = MaxAnswerLength;
            if (char.IsHighSurrogate(singleLine[cut - 1]))
            {
                cut--;
            }
            singleLine = singleLine[..cut].Trim();
        }

        return singleLine;
    }

    private static bool TryGetString(JsonElement payload, string propertyName, out string? value)
    {
        value = null;
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return false;
        }

        if (!payload.TryGetProperty(propertyName, out var prop) || prop.ValueKind != JsonValueKind.String)
        {
            return false;
        }

        value = prop.GetString();
        return true;
    }

    private static bool TryGetOptionalString(JsonElement payload, string propertyName, out string? value)
    {
        value = null;
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return true;
        }

        if (!payload.TryGetProperty(propertyName, out var prop) || prop.ValueKind == JsonValueKind.Null)
        {
            return true;
        }

        if (prop.ValueKind != JsonValueKind.String)
        {
            return false;
        }

        value = prop.GetString();
        return true;
    }

    private void Shuffle<T>(IList<T> items)
    {
        for (var i = items.Count - 1; i > 0; i--)
        {
            var j = _rng.Next(i + 1);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    private static string PluralizeGoldVote(int count) =>
        IsPolishFew(count) ? "złote głosy" : count == 1 ? "złoty głos" : "złotych głosów";

    private static string PluralizeSilverVote(int count) =>
        IsPolishFew(count) ? "srebrne głosy" : count == 1 ? "srebrny głos" : "srebrnych głosów";

    private static bool IsPolishFew(int count)
    {
        var mod100 = Math.Abs(count) % 100;
        var mod10 = Math.Abs(count) % 10;
        return mod10 is >= 2 and <= 4 && mod100 is not (>= 12 and <= 14);
    }

    private sealed record PlayerSnapshot(string Id, string Name, string Avatar, string Color);

    private sealed record PlayerVote(string GoldId, string? SilverId);

    private sealed class RoundAnswer
    {
        public string Id { get; set; } = "";
        public string AuthorId { get; init; } = "";
        public string AuthorName { get; init; } = "";
        public bool IsBot { get; init; }
        public string Text { get; init; } = "";
        public int GoldVotes { get; set; }
        public int SilverVotes { get; set; }
        public int BonusPoints { get; set; }
        public bool GoldenTongue { get; set; }
        public int PointsEarned { get; set; }
        public List<string> GoldVoterNames { get; } = [];
        public List<string> SilverVoterNames { get; } = [];
    }
}
