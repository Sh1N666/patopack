using System.Text.Json;
using System.Text.Json.Serialization;

namespace Karty.Party.Games;

public sealed class RatEngine : IPartyGameEngine
{
    private const int DefaultRounds = 3;
    private const int MinRounds = 1;
    private const int MaxRounds = 6;
    private const int CandidateCount = 12;

    private const double DiscussionBaseSeconds = 150.0;
    private const double QuestionIntervalSeconds = 25.0;
    private const double CallVoteUnlockSeconds = 15.0;
    private const double VotingBaseSeconds = 30.0;
    private const double LastChanceBaseSeconds = 15.0;
    private const double RoundResultSeconds = 14.0;

    private const int PanicWinRatPoints = 1400;
    private const int PanicFailLocalPoints = 800;
    private const int EscapedRatPoints = 1200;
    private const int LastChanceWinRatPoints = 900;
    private const int LastChanceWinHunterPoints = 200;
    private const int CaughtLocalPoints = 700;
    private const int CaughtHunterBonusPoints = 300;

    private static readonly RatLocationItem[] FallbackLocations =
    [
        new() { Id = "fb_sor", Name = "SOR w piątek w nocy", Vibe = "chaos", Roles = ["Pielęgniarka triażowa", "Pijany z rozbitym łbem", "Ratownik", "Stażysta", "Hipochondryk", "Ochroniarz"] },
        new() { Id = "fb_us", Name = "Urząd Skarbowy", Vibe = "polska", Roles = ["Naczelnik", "Księgowa na skraju", "Petent z reklamówką", "Stażystka", "Informatyk", "Ochroniarz"] },
        new() { Id = "fb_wesele", Name = "Wesele na Podlasiu", Vibe = "melanz", Roles = ["Wujek Staszek", "Panna młoda", "DJ z laptopa", "Kuzyn z Niemiec", "Ciocia od bigosu", "Kamerzysta"] },
        new() { Id = "fb_pkp", Name = "Opóźniony pociąg PKP", Vibe = "polska", Roles = ["Konduktor", "Pasażer z jajkiem", "Student bez biletu", "Pan z WARS-u", "Emerytka", "Kierownik składu"] },
        new() { Id = "fb_komenda", Name = "Komenda Policji", Vibe = "chaos", Roles = ["Dyżurny", "Świadek", "Podejrzany", "Protokolant", "Radca prawny", "Komendant"] },
        new() { Id = "fb_dyskont", Name = "Dyskont o 7:55", Vibe = "polska", Roles = ["Kasjerka", "Łowca promocji", "Kierownik zmiany", "Magazynier", "Ochroniarz", "Dostawca"] },
        new() { Id = "fb_silownia", Name = "Siłownia osiedlowa", Vibe = "chaos", Roles = ["Trener personalny", "Kark bez nóg", "Typ w klapkach", "Recepcjonistka", "Sprzątacz", "Nowicjusz"] },
        new() { Id = "fb_kebab", Name = "Kebab o 3 w nocy", Vibe = "melanz", Roles = ["Mistrz rożna", "Głodny typ", "Dostawca na skuterze", "Kierownik", "Stały klient", "Zmywak"] },
        new() { Id = "fb_stacja", Name = "Stacja benzynowa", Vibe = "polska", Roles = ["Kasjer nocny", "Tirowiec", "Typ od hot-doga", "Kierownik", "Kierowca bez kasy", "Serwisant"] },
        new() { Id = "fb_cmentarz", Name = "Cmentarz 1 listopada", Vibe = "polska", Roles = ["Sprzedawca zniczy", "Ksiądz", "Wujek kierowca", "Babcia", "Grabarz", "Strażnik miejski"] },
        new() { Id = "fb_wywiadowka", Name = "Wywiadówka w podstawówce", Vibe = "polska", Roles = ["Wychowawczyni", "Matka trójki", "Ojciec z pretensjami", "Skarbnik klasy", "Dyrektor", "Woźny"] },
        new() { Id = "fb_dentysta", Name = "Gabinet dentystyczny", Vibe = "chaos", Roles = ["Dentysta", "Asystentka", "Pacjent z bólem", "Recepcjonistka", "Dzieciak z mamą", "Kurier medyczny"] }
    ];

    private static readonly string[] FallbackQuestions =
    [
        "Co tu najbardziej śmierdzi?",
        "Ile tu można wysiedzieć bez kurwicy?",
        "Kto tu jest największym zjebem?",
        "Czego absolutnie nie wolno tu głośno powiedzieć?",
        "Co masz w ręce albo przy sobie właśnie teraz?",
        "Jak wygląda typowy stały bywalec tego miejsca?",
        "Co tu się zawsze psuje w najgorszym momencie?",
        "Dlaczego w ogóle się tu dziś znalazłeś?"
    ];

    private readonly PartyContentRepository _content;
    private readonly Lock _lock = new();

    private Random _rng = Random.Shared;
    private PartyGameConfig _config = new();
    private double _timerMultiplier = 1.0;

    private List<PlayerSlot> _players = [];
    private Dictionary<string, PlayerSlot> _playersById = new(StringComparer.Ordinal);
    private Dictionary<string, int> _scores = new(StringComparer.Ordinal);

    // Award tracking stats
    private Dictionary<string, int> _correctRatVotes = new(StringComparer.Ordinal);
    private Dictionary<string, int> _innocentAccusations = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratEarnings = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratEscapes = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratPanicWins = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratPanicFails = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratLastChanceWins = new(StringComparer.Ordinal);
    private Dictionary<string, int> _ratCaughtCount = new(StringComparer.Ordinal);

    private readonly HashSet<string> _usedLocationIds = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _usedQuestions = new(StringComparer.Ordinal);

    private int _roundNumber;
    private int _totalRounds = DefaultRounds;
    private string _phase = "finished";
    private double _phaseElapsed;
    private double _phaseDuration;
    private DateTimeOffset? _phaseEndsAtUtc;
    private double _questionElapsed;
    private int _questionNumber;

    private string? _lastRatPlayerId;
    private string _ratPlayerId = "";
    private RatLocationItem _secretLocation = FallbackLocations[0];
    private List<CandidateLocationDto> _candidateLocations = [];
    private Dictionary<string, string> _rolesByPlayerId = new(StringComparer.Ordinal);

    private string _activeQuestion = "";
    private string _questionFromId = "";
    private string _questionFromName = "";
    private string _questionToId = "";
    private string _questionToName = "";
    private string? _lastPairKey;

    private string? _voteCallerId;
    private string? _voteCallerName;
    private readonly Dictionary<string, string> _votes = new(StringComparer.Ordinal);
    private Dictionary<string, int> _lastVoteCounts = new(StringComparer.Ordinal);

    private string? _accusedPlayerId;
    private string? _roundOutcome;
    private string? _roundOutcomeLabel;
    private string? _roundOutcomeDetail;
    private string? _roundGuessedLocationId;
    private string? _roundGuessedLocationName;
    private Dictionary<string, int> _roundDeltas = new(StringComparer.Ordinal);

    private RoundRevealDto? _lastReveal;

    public string GameId => "rat";
    public string DisplayName => "Szczur w Pokoju";
    public bool IsRealtime => false;

    public bool IsFinished
    {
        get
        {
            lock (_lock)
            {
                return _phase == "finished";
            }
        }
    }

    public RatEngine(PartyContentRepository content)
    {
        ArgumentNullException.ThrowIfNull(content);
        _content = content;
    }

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        lock (_lock)
        {
            _rng = rng ?? Random.Shared;
            _config = SanitizeConfig(config);
            _timerMultiplier = _config.TimerMultiplier;
            _totalRounds = Math.Clamp(_config.Rounds ?? DefaultRounds, MinRounds, MaxRounds);

            _players = (players ?? [])
                .Where(p => p is not null && !string.IsNullOrWhiteSpace(p.Id))
                .GroupBy(p => p.Id, StringComparer.Ordinal)
                .Select(g =>
                {
                    var p = g.First();
                    return new PlayerSlot(
                        p.Id,
                        string.IsNullOrWhiteSpace(p.Name) ? "Anonim" : p.Name,
                        p.Avatar,
                        p.Color,
                        p);
                })
                .ToList();

            _playersById = _players.ToDictionary(p => p.Id, StringComparer.Ordinal);
            _scores = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);

            _correctRatVotes = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _innocentAccusations = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratEarnings = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratEscapes = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratPanicWins = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratPanicFails = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratLastChanceWins = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
            _ratCaughtCount = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);

            _usedLocationIds.Clear();
            _usedQuestions.Clear();
            _lastRatPlayerId = null;
            _lastPairKey = null;
            _lastReveal = null;

            if (_players.Count == 0)
            {
                _roundNumber = 0;
                EnterFinishedPhase();
                return;
            }

            BeginRound(1);
        }
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        var normalizedAction = (action ?? "").Trim().ToLowerInvariant();

        lock (_lock)
        {
            if (_phase == "finished")
            {
                return (false, "Gra już się skończyła.");
            }

            switch (normalizedAction)
            {
                case "next_question":
                    return HandleNextQuestion(isHost);
                case "call_vote":
                    return HandleCallVote(playerId, isHost);
                case "vote":
                    return HandleVote(playerId, payload);
                case "rat_guess":
                    return HandleRatGuess(playerId, payload);
                case "skip_timer":
                case "next":
                    return HandleHostAdvance(isHost);
                default:
                    return (false, $"Nieznana akcja: {normalizedAction}");
            }
        }
    }

    public void HandleFastInput(string playerId, int dir, bool boost) { }

    public bool Tick(double dtSeconds)
    {
        if (dtSeconds <= 0 || !double.IsFinite(dtSeconds))
        {
            return false;
        }

        lock (_lock)
        {
            if (_phase == "finished")
            {
                return false;
            }

            var prevRemainingSec = ComputeRemainingSeconds();
            _phaseElapsed += dtSeconds;

            if (_phase == "discussion")
            {
                if (_phaseElapsed >= _phaseDuration)
                {
                    EnterVotingPhase();
                    return true;
                }

                _questionElapsed += dtSeconds;
                var questionChanged = false;
                if (_questionElapsed >= QuestionIntervalSeconds)
                {
                    _questionElapsed %= QuestionIntervalSeconds;
                    PickNextQuestionAndPair();
                    questionChanged = true;
                }

                var newRemainingSec = ComputeRemainingSeconds();
                return questionChanged || newRemainingSec != prevRemainingSec;
            }

            if (_phase == "voting")
            {
                if (_phaseElapsed >= _phaseDuration)
                {
                    ResolveVoting();
                    return true;
                }

                return ComputeRemainingSeconds() != prevRemainingSec;
            }

            if (_phase == "rat_last_chance")
            {
                if (_phaseElapsed >= _phaseDuration)
                {
                    ResolveRatCaught(null);
                    return true;
                }

                return ComputeRemainingSeconds() != prevRemainingSec;
            }

            if (_phase == "round_result")
            {
                if (_phaseElapsed >= _phaseDuration)
                {
                    AdvanceAfterRoundResult();
                    return true;
                }

                return ComputeRemainingSeconds() != prevRemainingSec;
            }

            return false;
        }
    }

    public object? BuildRealtimeTvFrame() => null;

    public object? BuildRealtimePlayerHud(string playerId) => null;

    public object BuildTvState()
    {
        lock (_lock)
        {
            var isRevealPhase = _phase is "round_result" or "finished";
            var state = new Dictionary<string, object?>
            {
                ["gameId"] = GameId,
                ["displayName"] = DisplayName,
                ["phase"] = _phase,
                ["roundNumber"] = _roundNumber,
                ["totalRounds"] = _totalRounds,
                ["phaseElapsedSec"] = Math.Round(_phaseElapsed, 2),
                ["phaseDurationSec"] = Math.Round(_phaseDuration, 2),
                ["timeRemainingSec"] = ComputeRemainingSeconds(),
                ["phaseEndsAtUtc"] = _phaseEndsAtUtc?.ToString("O"),
                ["players"] = BuildPublicPlayers(),
                ["candidateLocations"] = _candidateLocations.ToList()
            };

            if (_phase == "discussion")
            {
                state["activeQuestion"] = _activeQuestion;
                state["questionFromId"] = _questionFromId;
                state["questionFromName"] = _questionFromName;
                state["questionToId"] = _questionToId;
                state["questionToName"] = _questionToName;
                state["questionNumber"] = _questionNumber;
                state["nextQuestionInSec"] = Math.Max(0, (int)Math.Ceiling(QuestionIntervalSeconds - _questionElapsed));
                state["canCallVote"] = _phaseElapsed >= CallVoteUnlockSeconds;
                state["callVoteCooldownSec"] = Math.Max(0, (int)Math.Ceiling(CallVoteUnlockSeconds - _phaseElapsed));
            }
            else if (_phase == "voting")
            {
                state["votedCount"] = _votes.Count;
                state["totalPlayers"] = _players.Count;
                state["votedPlayerIds"] = _votes.Keys.ToList();
                state["voteCallerId"] = _voteCallerId;
                state["voteCallerName"] = _voteCallerName;
            }
            else if (_phase == "rat_last_chance")
            {
                // Intentionally exposes ONLY the voted suspect, NEVER secretLocation/roles/ratPlayerId fields.
                state["accusedPlayerId"] = _accusedPlayerId;
                state["accusedPlayerName"] = GetPlayerName(_accusedPlayerId);
            }

            if (isRevealPhase)
            {
                state["reveal"] = _lastReveal;
                state["standings"] = BuildStandings();

                if (_lastReveal is not null)
                {
                    state["outcome"] = _lastReveal.Outcome;
                    state["outcomeLabel"] = _lastReveal.OutcomeLabel;
                    state["outcomeDetail"] = _lastReveal.OutcomeDetail;
                    state["ratPlayerId"] = _lastReveal.RatPlayerId;
                    state["ratPlayerName"] = _lastReveal.RatPlayerName;
                    state["secretLocationId"] = _lastReveal.SecretLocationId;
                    state["secretLocationName"] = _lastReveal.SecretLocationName;
                    state["roles"] = _lastReveal.Roles;
                    state["votes"] = _lastReveal.Votes;
                    state["voteCounts"] = _lastReveal.VoteCounts;
                    state["deltas"] = _lastReveal.Deltas;
                }
            }

            if (_phase == "finished")
            {
                state["awards"] = BuildAwardsUnlocked();
            }

            return state;
        }
    }

    public object BuildPlayerState(string playerId)
    {
        lock (_lock)
        {
            var isKnownPlayer = !string.IsNullOrEmpty(playerId) && _playersById.ContainsKey(playerId);
            var isRat = isKnownPlayer && string.Equals(playerId, _ratPlayerId, StringComparison.Ordinal);
            var isRevealPhase = _phase is "round_result" or "finished";

            string? locationName = null;
            string? role = null;
            if (isKnownPlayer && (!isRat || isRevealPhase))
            {
                locationName = _secretLocation.Name;
                if (!isRat)
                {
                    role = _rolesByPlayerId.GetValueOrDefault(playerId);
                }
            }

            var state = new Dictionary<string, object?>
            {
                ["gameId"] = GameId,
                ["displayName"] = DisplayName,
                ["phase"] = _phase,
                ["roundNumber"] = _roundNumber,
                ["totalRounds"] = _totalRounds,
                ["phaseElapsedSec"] = Math.Round(_phaseElapsed, 2),
                ["phaseDurationSec"] = Math.Round(_phaseDuration, 2),
                ["timeRemainingSec"] = ComputeRemainingSeconds(),
                ["phaseEndsAtUtc"] = _phaseEndsAtUtc?.ToString("O"),
                ["isRat"] = isRat,
                ["locationName"] = locationName,
                ["role"] = role,
                ["myScore"] = isKnownPlayer ? _scores.GetValueOrDefault(playerId) : 0,
                ["candidateLocations"] = _candidateLocations.ToList()
            };

            if (_phase == "discussion")
            {
                state["activeQuestion"] = _activeQuestion;
                state["questionFromId"] = _questionFromId;
                state["questionFromName"] = _questionFromName;
                state["questionToId"] = _questionToId;
                state["questionToName"] = _questionToName;
                state["questionNumber"] = _questionNumber;
                state["nextQuestionInSec"] = Math.Max(0, (int)Math.Ceiling(QuestionIntervalSeconds - _questionElapsed));
                state["canCallVote"] = isKnownPlayer && _phaseElapsed >= CallVoteUnlockSeconds;
                state["callVoteCooldownSec"] = Math.Max(0, (int)Math.Ceiling(CallVoteUnlockSeconds - _phaseElapsed));
                state["canGuess"] = isRat;
            }
            else if (_phase == "voting")
            {
                var myVote = isKnownPlayer ? _votes.GetValueOrDefault(playerId) : null;
                state["hasVoted"] = myVote is not null;
                state["myVoteTargetId"] = myVote;
                state["votedCount"] = _votes.Count;
                state["totalPlayers"] = _players.Count;
                state["voteTargets"] = _players
                    .Where(p => !string.Equals(p.Id, playerId, StringComparison.Ordinal))
                    .Select(p => new
                    {
                        id = p.Id,
                        name = p.Name,
                        avatar = p.Avatar,
                        color = p.Color,
                        isConnected = p.Source.IsConnected
                    })
                    .ToList();
                state["canGuess"] = false;
            }
            else if (_phase == "rat_last_chance")
            {
                state["accusedPlayerId"] = _accusedPlayerId;
                state["accusedPlayerName"] = GetPlayerName(_accusedPlayerId);
                state["canGuess"] = isRat;
            }

            if (isRevealPhase)
            {
                state["myDelta"] = isKnownPlayer ? _roundDeltas.GetValueOrDefault(playerId) : 0;
                state["reveal"] = _lastReveal;
                state["standings"] = BuildStandings();

                if (_lastReveal is not null)
                {
                    state["outcome"] = _lastReveal.Outcome;
                    state["outcomeLabel"] = _lastReveal.OutcomeLabel;
                    state["outcomeDetail"] = _lastReveal.OutcomeDetail;
                    state["ratPlayerId"] = _lastReveal.RatPlayerId;
                    state["ratPlayerName"] = _lastReveal.RatPlayerName;
                    state["secretLocationId"] = _lastReveal.SecretLocationId;
                    state["secretLocationName"] = _lastReveal.SecretLocationName;
                    state["roles"] = _lastReveal.Roles;
                    state["votes"] = _lastReveal.Votes;
                    state["voteCounts"] = _lastReveal.VoteCounts;
                    state["deltas"] = _lastReveal.Deltas;
                }
            }

            if (_phase == "finished")
            {
                state["awards"] = BuildAwardsUnlocked();
            }

            return state;
        }
    }

    public Dictionary<string, int> GetFinalScores()
    {
        lock (_lock)
        {
            return new Dictionary<string, int>(_scores, StringComparer.Ordinal);
        }
    }

    public List<PartyAwardDto> GetAwards()
    {
        lock (_lock)
        {
            return BuildAwardsUnlocked();
        }
    }

    private (bool Ok, string? Error) HandleNextQuestion(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może wymusić nowe pytanie.");
        }

        if (_phase != "discussion")
        {
            return (false, "Zmiana pytania działa tylko w fazie przesłuchania.");
        }

        _questionElapsed = 0;
        PickNextQuestionAndPair();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleCallVote(string? playerId, bool isHost)
    {
        if (_phase != "discussion")
        {
            return (false, "Głosowanie można wywołać tylko w fazie przesłuchania.");
        }

        if (!isHost)
        {
            if (string.IsNullOrEmpty(playerId) || !_playersById.ContainsKey(playerId))
            {
                return (false, "Nieznany gracz.");
            }

            if (_phaseElapsed < CallVoteUnlockSeconds)
            {
                var left = Math.Max(1, (int)Math.Ceiling(CallVoteUnlockSeconds - _phaseElapsed));
                return (false, $"Zwolnij, jeszcze {left} s przesłuchania zanim wywołasz głosowanie.");
            }
        }

        if (!string.IsNullOrEmpty(playerId) && _playersById.TryGetValue(playerId, out var caller))
        {
            _voteCallerId = caller.Id;
            _voteCallerName = caller.Name;
        }
        else
        {
            _voteCallerId = null;
            _voteCallerName = isHost ? "Host" : null;
        }

        EnterVotingPhase();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleVote(string? playerId, JsonElement payload)
    {
        if (_phase != "voting")
        {
            return (false, "Głosowanie nie jest teraz aktywne.");
        }

        if (string.IsNullOrEmpty(playerId) || !_playersById.ContainsKey(playerId))
        {
            return (false, "Nieznany gracz.");
        }

        var targetPlayerId = ReadStringProperty(payload, "targetPlayerId");
        if (string.IsNullOrWhiteSpace(targetPlayerId))
        {
            return (false, "Brakuje targetPlayerId.");
        }

        if (!_playersById.ContainsKey(targetPlayerId))
        {
            return (false, "Wybrany gracz nie istnieje.");
        }

        if (string.Equals(targetPlayerId, playerId, StringComparison.Ordinal))
        {
            return (false, "Nie możesz głosować na siebie, zjebie.");
        }

        _votes[playerId] = targetPlayerId;

        if (_votes.Count >= _players.Count)
        {
            ResolveVoting();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleRatGuess(string? playerId, JsonElement payload)
    {
        if (_phase is not ("discussion" or "rat_last_chance"))
        {
            return (false, "W tej fazie nie można zgadywać lokacji.");
        }

        if (string.IsNullOrEmpty(playerId) || !string.Equals(playerId, _ratPlayerId, StringComparison.Ordinal))
        {
            return (false, "Tylko Szczur może zgadywać lokację.");
        }

        var locationId = ReadStringProperty(payload, "locationId");
        if (string.IsNullOrWhiteSpace(locationId))
        {
            return (false, "Brakuje locationId.");
        }

        var matchedCandidate = _candidateLocations.FirstOrDefault(c =>
            string.Equals(c.Id, locationId, StringComparison.OrdinalIgnoreCase));

        if (matchedCandidate is null)
        {
            return (false, "Nieznana lokacja — wybierz jedną z listy.");
        }

        _roundGuessedLocationId = matchedCandidate.Id;
        _roundGuessedLocationName = matchedCandidate.Name;

        var isCorrect = string.Equals(matchedCandidate.Id, _secretLocation.Id, StringComparison.OrdinalIgnoreCase);
        var ratName = GetPlayerName(_ratPlayerId) ?? "Szczur";

        if (_phase == "discussion")
        {
            if (isCorrect)
            {
                AddRoundPoints(_ratPlayerId, PanicWinRatPoints);
                _ratEarnings[_ratPlayerId] = _ratEarnings.GetValueOrDefault(_ratPlayerId) + PanicWinRatPoints;
                _ratPanicWins[_ratPlayerId] = _ratPanicWins.GetValueOrDefault(_ratPlayerId) + 1;

                _roundOutcome = "rat_panic_win";
                _roundOutcomeLabel = "SZCZUR ROZJEBAŁ SYSTEM!";
                _roundOutcomeDetail = $"{ratName} odpalił Panic Guess i bezbłędnie trafił „{_secretLocation.Name}”. Ja pierdolę, +{PanicWinRatPoints} pkt dla kanalii!";
            }
            else
            {
                foreach (var player in _players)
                {
                    if (!string.Equals(player.Id, _ratPlayerId, StringComparison.Ordinal))
                    {
                        AddRoundPoints(player.Id, PanicFailLocalPoints);
                    }
                }

                _ratPanicFails[_ratPlayerId] = _ratPanicFails.GetValueOrDefault(_ratPlayerId) + 1;

                _roundOutcome = "rat_panic_fail";
                _roundOutcomeLabel = "SZCZUR SIĘ SAM WYSPRZĘGLIŁ!";
                _roundOutcomeDetail = $"{ratName} strzelił „{matchedCandidate.Name}” zamiast „{_secretLocation.Name}”. Co za zjeb — +{PanicFailLocalPoints} pkt dla każdego Miejscowego!";
            }

            EnterRoundResultPhase();
            return (true, null);
        }

        // rat_last_chance
        if (isCorrect)
        {
            AddRoundPoints(_ratPlayerId, LastChanceWinRatPoints);
            _ratEarnings[_ratPlayerId] = _ratEarnings.GetValueOrDefault(_ratPlayerId) + LastChanceWinRatPoints;
            _ratLastChanceWins[_ratPlayerId] = _ratLastChanceWins.GetValueOrDefault(_ratPlayerId) + 1;

            foreach (var (voterId, targetId) in _votes)
            {
                if (!string.Equals(voterId, _ratPlayerId, StringComparison.Ordinal) &&
                    string.Equals(targetId, _ratPlayerId, StringComparison.Ordinal))
                {
                    AddRoundPoints(voterId, LastChanceWinHunterPoints);
                }
            }

            _roundOutcome = "rat_last_chance_win";
            _roundOutcomeLabel = "CUD Z KANALIZACJI!";
            _roundOutcomeDetail = $"{ratName} był już pod ścianą, a i tak trafił „{_secretLocation.Name}”. +{LastChanceWinRatPoints} pkt dla Szczura, +{LastChanceWinHunterPoints} pkt dla tropicieli!";
            EnterRoundResultPhase();
        }
        else
        {
            ResolveRatCaught(matchedCandidate.Name);
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleHostAdvance(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może pominąć tę fazę.");
        }

        switch (_phase)
        {
            case "discussion":
                _voteCallerId = null;
                _voteCallerName = "Host";
                EnterVotingPhase();
                return (true, null);
            case "voting":
                ResolveVoting();
                return (true, null);
            case "rat_last_chance":
                ResolveRatCaught(null);
                return (true, null);
            case "round_result":
                AdvanceAfterRoundResult();
                return (true, null);
            default:
                return (false, "Nie można teraz przejść dalej.");
        }
    }

    private void BeginRound(int roundNumber)
    {
        _roundNumber = roundNumber;
        _votes.Clear();
        _lastVoteCounts = new Dictionary<string, int>(StringComparer.Ordinal);
        _voteCallerId = null;
        _voteCallerName = null;
        _accusedPlayerId = null;
        _roundOutcome = null;
        _roundOutcomeLabel = null;
        _roundOutcomeDetail = null;
        _roundGuessedLocationId = null;
        _roundGuessedLocationName = null;
        _roundDeltas = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
        _lastReveal = null;

        var validLocations = GetValidLocations();
        var unusedLocations = validLocations
            .Where(l => !_usedLocationIds.Contains(l.Id))
            .ToList();

        if (unusedLocations.Count == 0)
        {
            _usedLocationIds.Clear();
            unusedLocations = validLocations;
        }

        _secretLocation = unusedLocations[_rng.Next(unusedLocations.Count)];
        _usedLocationIds.Add(_secretLocation.Id);

        var otherLocations = validLocations
            .Where(l => !string.Equals(l.Id, _secretLocation.Id, StringComparison.OrdinalIgnoreCase))
            .ToList();
        Shuffle(otherLocations);

        var candidates = new List<CandidateLocationDto>(Math.Min(CandidateCount, otherLocations.Count + 1))
        {
            ToCandidateDto(_secretLocation)
        };

        var decoysNeeded = Math.Min(CandidateCount - 1, otherLocations.Count);
        for (var i = 0; i < decoysNeeded; i++)
        {
            candidates.Add(ToCandidateDto(otherLocations[i]));
        }

        Shuffle(candidates);
        _candidateLocations = candidates;

        // Avoid picking the same player as Rat twice in a row when possible.
        var ratPool = _players.Count > 1 && _lastRatPlayerId is not null
            ? _players.Where(p => !string.Equals(p.Id, _lastRatPlayerId, StringComparison.Ordinal)).ToList()
            : _players;

        if (ratPool.Count == 0)
        {
            ratPool = _players;
        }

        _ratPlayerId = ratPool[_rng.Next(ratPool.Count)].Id;
        _lastRatPlayerId = _ratPlayerId;

        var rolePool = (_secretLocation.Roles ?? [])
            .Where(r => !string.IsNullOrWhiteSpace(r))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        Shuffle(rolePool);

        _rolesByPlayerId = new Dictionary<string, string>(StringComparer.Ordinal);
        var roleIdx = 0;
        foreach (var player in _players)
        {
            if (string.Equals(player.Id, _ratPlayerId, StringComparison.Ordinal))
            {
                continue;
            }

            if (rolePool.Count > 0)
            {
                _rolesByPlayerId[player.Id] = rolePool[roleIdx % rolePool.Count];
                roleIdx++;
            }
            else
            {
                _rolesByPlayerId[player.Id] = "Świadek z przypadku";
            }
        }

        _questionElapsed = 0;
        _questionNumber = 0;
        PickNextQuestionAndPair();

        SetPhase("discussion", DiscussionBaseSeconds * _timerMultiplier);
    }

    private void EnterVotingPhase()
    {
        _votes.Clear();
        _lastVoteCounts = new Dictionary<string, int>(StringComparer.Ordinal);
        SetPhase("voting", VotingBaseSeconds * _timerMultiplier);
    }

    private void ResolveVoting()
    {
        var counts = _players.ToDictionary(p => p.Id, _ => 0, StringComparer.Ordinal);
        foreach (var (voterId, targetId) in _votes)
        {
            if (counts.ContainsKey(targetId))
            {
                counts[targetId]++;
            }

            if (string.Equals(targetId, _ratPlayerId, StringComparison.Ordinal))
            {
                _correctRatVotes[voterId] = _correctRatVotes.GetValueOrDefault(voterId) + 1;
            }
            else if (!string.Equals(voterId, _ratPlayerId, StringComparison.Ordinal))
            {
                _innocentAccusations[voterId] = _innocentAccusations.GetValueOrDefault(voterId) + 1;
            }
        }

        _lastVoteCounts = counts;

        var maxVotes = counts.Count > 0 ? counts.Values.Max() : 0;
        var leaders = maxVotes > 0
            ? counts.Where(kv => kv.Value == maxVotes).Select(kv => kv.Key).ToList()
            : [];

        if (leaders.Count == 1 && string.Equals(leaders[0], _ratPlayerId, StringComparison.Ordinal))
        {
            _accusedPlayerId = _ratPlayerId;
            SetPhase("rat_last_chance", LastChanceBaseSeconds * _timerMultiplier);
            return;
        }

        _accusedPlayerId = leaders.Count == 1 ? leaders[0] : null;

        AddRoundPoints(_ratPlayerId, EscapedRatPoints);
        _ratEarnings[_ratPlayerId] = _ratEarnings.GetValueOrDefault(_ratPlayerId) + EscapedRatPoints;
        _ratEscapes[_ratPlayerId] = _ratEscapes.GetValueOrDefault(_ratPlayerId) + 1;

        var ratName = GetPlayerName(_ratPlayerId) ?? "Szczur";
        _roundOutcome = "rat_escaped";
        _roundOutcomeLabel = "SZCZUR WYŚLIZGAŁ SIĘ Z PUŁAPKI!";

        if (maxVotes == 0)
        {
            _roundOutcomeDetail = $"Nikt kurwa nie zagłosował! {ratName} spierdala na wolność i zgarnia +{EscapedRatPoints} pkt.";
        }
        else if (leaders.Count > 1)
        {
            _roundOutcomeDetail = $"Remis w głosowaniu — chuj z taką demokracją. {ratName} ucieka i kosi +{EscapedRatPoints} pkt!";
        }
        else
        {
            var scapegoatName = GetPlayerName(_accusedPlayerId) ?? "niewinnego";
            _roundOutcomeDetail = $"Zrobiliście z {scapegoatName} kozła ofiarnego, a {ratName} leje ze śmiechu i bierze +{EscapedRatPoints} pkt!";
        }

        EnterRoundResultPhase();
    }

    private void ResolveRatCaught(string? guessedLocationName)
    {
        foreach (var player in _players)
        {
            if (string.Equals(player.Id, _ratPlayerId, StringComparison.Ordinal))
            {
                continue;
            }

            AddRoundPoints(player.Id, CaughtLocalPoints);
            if (_votes.TryGetValue(player.Id, out var votedTarget) &&
                string.Equals(votedTarget, _ratPlayerId, StringComparison.Ordinal))
            {
                AddRoundPoints(player.Id, CaughtHunterBonusPoints);
            }
        }

        _ratCaughtCount[_ratPlayerId] = _ratCaughtCount.GetValueOrDefault(_ratPlayerId) + 1;

        var ratName = GetPlayerName(_ratPlayerId) ?? "Szczur";
        _roundOutcome = "rat_caught";
        _roundOutcomeLabel = "SZCZUR UDUPIONY!";
        _roundOutcomeDetail = guessedLocationName is not null
            ? $"{ratName} wpadł i strzelił „{guessedLocationName}” zamiast „{_secretLocation.Name}”. +{CaughtLocalPoints} pkt dla Miejscowych (+{CaughtHunterBonusPoints} bonusu za celny głos)!"
            : $"{ratName} się zaciął i nie trafił lokacji („{_secretLocation.Name}”). +{CaughtLocalPoints} pkt dla Miejscowych (+{CaughtHunterBonusPoints} bonusu za celny głos)!";

        EnterRoundResultPhase();
    }

    private void EnterRoundResultPhase()
    {
        _lastReveal = BuildRevealDto();
        SetPhase("round_result", RoundResultSeconds);
    }

    private void AdvanceAfterRoundResult()
    {
        if (_roundNumber < _totalRounds)
        {
            BeginRound(_roundNumber + 1);
        }
        else
        {
            EnterFinishedPhase();
        }
    }

    private void EnterFinishedPhase()
    {
        _phase = "finished";
        _phaseElapsed = 0;
        _phaseDuration = 0;
        _phaseEndsAtUtc = null;
    }

    private void SetPhase(string phase, double durationSeconds)
    {
        _phase = phase;
        _phaseElapsed = 0;
        _phaseDuration = Math.Max(0.1, durationSeconds);
        _phaseEndsAtUtc = DateTimeOffset.UtcNow.AddSeconds(_phaseDuration);
    }

    private void PickNextQuestionAndPair()
    {
        var questions = _content.RatInterrogationQuestions
            .Where(q => !string.IsNullOrWhiteSpace(q))
            .ToList();

        if (questions.Count == 0)
        {
            questions = [.. FallbackQuestions];
        }

        var unused = questions.Where(q => !_usedQuestions.Contains(q)).ToList();
        if (unused.Count == 0)
        {
            _usedQuestions.Clear();
            unused = questions;
        }

        _activeQuestion = unused[_rng.Next(unused.Count)];
        _usedQuestions.Add(_activeQuestion);
        _questionNumber++;

        if (_players.Count == 0)
        {
            _questionFromId = "";
            _questionFromName = "";
            _questionToId = "";
            _questionToName = "";
            return;
        }

        if (_players.Count == 1)
        {
            var solo = _players[0];
            _questionFromId = solo.Id;
            _questionFromName = solo.Name;
            _questionToId = solo.Id;
            _questionToName = solo.Name;
            return;
        }

        var pairs = new List<(PlayerSlot From, PlayerSlot To)>(_players.Count * (_players.Count - 1));
        for (var i = 0; i < _players.Count; i++)
        {
            for (var j = 0; j < _players.Count; j++)
            {
                if (i == j) continue;
                pairs.Add((_players[i], _players[j]));
            }
        }

        var candidates = _lastPairKey is not null && pairs.Count > 1
            ? pairs.Where(p => $"{p.From.Id}->{p.To.Id}" != _lastPairKey).ToList()
            : pairs;

        var chosen = candidates[_rng.Next(candidates.Count)];
        _questionFromId = chosen.From.Id;
        _questionFromName = chosen.From.Name;
        _questionToId = chosen.To.Id;
        _questionToName = chosen.To.Name;
        _lastPairKey = $"{chosen.From.Id}->{chosen.To.Id}";
    }

    private void AddRoundPoints(string playerId, int points)
    {
        if (!_scores.ContainsKey(playerId))
        {
            return;
        }

        _scores[playerId] += points;
        _roundDeltas[playerId] = _roundDeltas.GetValueOrDefault(playerId) + points;
    }

    private RoundRevealDto BuildRevealDto()
    {
        var roles = _players
            .Select(p =>
            {
                var isRat = string.Equals(p.Id, _ratPlayerId, StringComparison.Ordinal);
                return new RevealRoleDto(
                    p.Id,
                    p.Name,
                    p.Avatar,
                    p.Color,
                    isRat ? "SZCZUR" : _rolesByPlayerId.GetValueOrDefault(p.Id) ?? "Świadek",
                    isRat,
                    _roundDeltas.GetValueOrDefault(p.Id),
                    _scores.GetValueOrDefault(p.Id));
            })
            .ToList();

        var voteEntries = _players
            .Where(p => _votes.ContainsKey(p.Id))
            .Select(p =>
            {
                var targetId = _votes[p.Id];
                return new RevealVoteDto(
                    p.Id,
                    p.Name,
                    targetId,
                    GetPlayerName(targetId) ?? "?",
                    string.Equals(targetId, _ratPlayerId, StringComparison.Ordinal));
            })
            .ToList();

        return new RoundRevealDto(
            RoundNumber: _roundNumber,
            Outcome: _roundOutcome ?? "unknown",
            OutcomeLabel: _roundOutcomeLabel ?? "",
            OutcomeDetail: _roundOutcomeDetail ?? "",
            RatPlayerId: _ratPlayerId,
            RatPlayerName: GetPlayerName(_ratPlayerId) ?? "",
            SecretLocationId: _secretLocation.Id,
            SecretLocationName: _secretLocation.Name,
            SecretLocationVibe: string.IsNullOrWhiteSpace(_secretLocation.Vibe) ? "polska" : _secretLocation.Vibe,
            GuessedLocationId: _roundGuessedLocationId,
            GuessedLocationName: _roundGuessedLocationName,
            AccusedPlayerId: _accusedPlayerId,
            AccusedPlayerName: GetPlayerName(_accusedPlayerId),
            Roles: roles,
            Votes: voteEntries,
            VoteCounts: new Dictionary<string, int>(_lastVoteCounts, StringComparer.Ordinal),
            Deltas: new Dictionary<string, int>(_roundDeltas, StringComparer.Ordinal));
    }

    private List<object> BuildPublicPlayers()
    {
        return _players
            .Select(p => (object)new
            {
                id = p.Id,
                name = p.Name,
                avatar = p.Avatar,
                color = p.Color,
                score = _scores.GetValueOrDefault(p.Id),
                isConnected = p.Source.IsConnected,
                hasVoted = _phase == "voting" && _votes.ContainsKey(p.Id)
            })
            .ToList();
    }

    private List<object> BuildStandings()
    {
        var sorted = _players
            .OrderByDescending(p => _scores.GetValueOrDefault(p.Id))
            .ThenBy(p => p.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var result = new List<object>(sorted.Count);
        var rank = 1;
        for (var i = 0; i < sorted.Count; i++)
        {
            var p = sorted[i];
            var score = _scores.GetValueOrDefault(p.Id);
            if (i > 0 && score < _scores.GetValueOrDefault(sorted[i - 1].Id))
            {
                rank = i + 1;
            }

            result.Add(new
            {
                playerId = p.Id,
                playerName = p.Name,
                avatar = p.Avatar,
                color = p.Color,
                score,
                rank
            });
        }

        return result;
    }

    private List<PartyAwardDto> BuildAwardsUnlocked()
    {
        var awards = new List<PartyAwardDto>();
        if (_players.Count == 0)
        {
            return awards;
        }

        var topHunter = _players
            .Where(p => _correctRatVotes.GetValueOrDefault(p.Id) >= 1)
            .OrderByDescending(p => _correctRatVotes.GetValueOrDefault(p.Id))
            .ThenByDescending(p => _scores.GetValueOrDefault(p.Id))
            .FirstOrDefault();

        if (topHunter is not null)
        {
            var count = _correctRatVotes[topHunter.Id];
            awards.Add(new PartyAwardDto
            {
                PlayerId = topHunter.Id,
                PlayerName = topHunter.Name,
                Title = "Naczelny Konfident",
                Subtitle = $"Wytropił Szczura {count}× — nos do konfidentów ma pojebany.",
                Icon = "🕵️"
            });
        }

        var topRat = _players
            .Where(p => _ratEarnings.GetValueOrDefault(p.Id) > 0)
            .OrderByDescending(p => _ratEarnings.GetValueOrDefault(p.Id))
            .ThenByDescending(p =>
                _ratPanicWins.GetValueOrDefault(p.Id) +
                _ratEscapes.GetValueOrDefault(p.Id) +
                _ratLastChanceWins.GetValueOrDefault(p.Id))
            .ThenByDescending(p => _scores.GetValueOrDefault(p.Id))
            .FirstOrDefault();

        if (topRat is not null)
        {
            var pts = _ratEarnings[topRat.Id];
            awards.Add(new PartyAwardDto
            {
                PlayerId = topRat.Id,
                PlayerName = topRat.Name,
                Title = "Szczur Kanalizacyjny",
                Subtitle = $"Nakosił {pts} pkt jako Szczur — śliskie bydlę bez kręgosłupa.",
                Icon = "🐀"
            });
        }

        var topParanoid = _players
            .Where(p => _innocentAccusations.GetValueOrDefault(p.Id) >= 1)
            .OrderByDescending(p => _innocentAccusations.GetValueOrDefault(p.Id))
            .ThenBy(p => _correctRatVotes.GetValueOrDefault(p.Id))
            .ThenBy(p => _scores.GetValueOrDefault(p.Id))
            .FirstOrDefault();

        if (topParanoid is not null)
        {
            var count = _innocentAccusations[topParanoid.Id];
            awards.Add(new PartyAwardDto
            {
                PlayerId = topParanoid.Id,
                PlayerName = topParanoid.Name,
                Title = "Paranoik",
                Subtitle = $"Oskarżył niewinnych {count}× — kurwa, ten wszędzie widzi spisek.",
                Icon = "🚨"
            });
        }

        var topSniper = _players
            .Where(p => _ratPanicWins.GetValueOrDefault(p.Id) + _ratLastChanceWins.GetValueOrDefault(p.Id) >= 1)
            .OrderByDescending(p => _ratPanicWins.GetValueOrDefault(p.Id) + _ratLastChanceWins.GetValueOrDefault(p.Id))
            .ThenByDescending(p => _ratPanicWins.GetValueOrDefault(p.Id))
            .FirstOrDefault();

        if (topSniper is not null)
        {
            var count = _ratPanicWins.GetValueOrDefault(topSniper.Id) + _ratLastChanceWins.GetValueOrDefault(topSniper.Id);
            awards.Add(new PartyAwardDto
            {
                PlayerId = topSniper.Id,
                PlayerName = topSniper.Name,
                Title = "Snajper w Ciemno",
                Subtitle = $"Trafił lokację jako Szczur {count}× — czysta farsa i fart.",
                Icon = "🎯"
            });
        }

        var topKamikaze = _players
            .Where(p => _ratPanicFails.GetValueOrDefault(p.Id) >= 1)
            .OrderByDescending(p => _ratPanicFails.GetValueOrDefault(p.Id))
            .ThenByDescending(p => _ratCaughtCount.GetValueOrDefault(p.Id))
            .FirstOrDefault();

        if (topKamikaze is not null)
        {
            var count = _ratPanicFails[topKamikaze.Id];
            awards.Add(new PartyAwardDto
            {
                PlayerId = topKamikaze.Id,
                PlayerName = topKamikaze.Name,
                Title = "Samobójca Roku",
                Subtitle = $"Wysprzęglił się w Panic Guess {count}× — gówno, nie szpieg.",
                Icon = "💥"
            });
        }

        return awards;
    }

    private List<RatLocationItem> GetValidLocations()
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var valid = new List<RatLocationItem>();

        foreach (var loc in _content.RatLocations)
        {
            if (loc is null || string.IsNullOrWhiteSpace(loc.Id) || string.IsNullOrWhiteSpace(loc.Name))
            {
                continue;
            }

            if (seen.Add(loc.Id))
            {
                valid.Add(loc);
            }
        }

        if (valid.Count > 0)
        {
            return valid;
        }

        return [.. FallbackLocations];
    }

    private int ComputeRemainingSeconds()
    {
        if (_phase == "finished")
        {
            return 0;
        }

        return Math.Max(0, (int)Math.Ceiling(_phaseDuration - _phaseElapsed));
    }

    private string? GetPlayerName(string? playerId)
    {
        if (string.IsNullOrEmpty(playerId))
        {
            return null;
        }

        return _playersById.TryGetValue(playerId, out var slot) ? slot.Name : null;
    }

    private void Shuffle<T>(IList<T> items)
    {
        for (var i = items.Count - 1; i > 0; i--)
        {
            var j = _rng.Next(i + 1);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    private static CandidateLocationDto ToCandidateDto(RatLocationItem loc) =>
        new(loc.Id, loc.Name, string.IsNullOrWhiteSpace(loc.Vibe) ? "polska" : loc.Vibe);

    private static PartyGameConfig SanitizeConfig(PartyGameConfig? config)
    {
        if (config is null)
        {
            return new PartyGameConfig();
        }

        var clone = config.Clone();
        if (!double.IsFinite(clone.TimerMultiplier) || clone.TimerMultiplier <= 0.25)
        {
            clone.TimerMultiplier = 1.0;
        }
        else if (clone.TimerMultiplier > 3.0)
        {
            clone.TimerMultiplier = 3.0;
        }

        return clone;
    }

    private static string? ReadStringProperty(JsonElement payload, string propertyName)
    {
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (payload.TryGetProperty(propertyName, out var exact) && exact.ValueKind == JsonValueKind.String)
        {
            return exact.GetString()?.Trim();
        }

        foreach (var prop in payload.EnumerateObject())
        {
            if (string.Equals(prop.Name, propertyName, StringComparison.OrdinalIgnoreCase) &&
                prop.Value.ValueKind == JsonValueKind.String)
            {
                return prop.Value.GetString()?.Trim();
            }
        }

        return null;
    }

    private sealed record PlayerSlot(
        string Id,
        string Name,
        string Avatar,
        string Color,
        PartyPlayer Source);

    private sealed record CandidateLocationDto(
        [property: JsonPropertyName("id")] string Id,
        [property: JsonPropertyName("name")] string Name,
        [property: JsonPropertyName("vibe")] string Vibe);

    private sealed record RevealRoleDto(
        [property: JsonPropertyName("playerId")] string PlayerId,
        [property: JsonPropertyName("playerName")] string PlayerName,
        [property: JsonPropertyName("avatar")] string Avatar,
        [property: JsonPropertyName("color")] string Color,
        [property: JsonPropertyName("role")] string Role,
        [property: JsonPropertyName("isRat")] bool IsRat,
        [property: JsonPropertyName("delta")] int Delta,
        [property: JsonPropertyName("totalScore")] int TotalScore);

    private sealed record RevealVoteDto(
        [property: JsonPropertyName("voterId")] string VoterId,
        [property: JsonPropertyName("voterName")] string VoterName,
        [property: JsonPropertyName("targetPlayerId")] string TargetPlayerId,
        [property: JsonPropertyName("targetPlayerName")] string TargetPlayerName,
        [property: JsonPropertyName("hitRat")] bool HitRat);

    private sealed record RoundRevealDto(
        [property: JsonPropertyName("roundNumber")] int RoundNumber,
        [property: JsonPropertyName("outcome")] string Outcome,
        [property: JsonPropertyName("outcomeLabel")] string OutcomeLabel,
        [property: JsonPropertyName("outcomeDetail")] string OutcomeDetail,
        [property: JsonPropertyName("ratPlayerId")] string RatPlayerId,
        [property: JsonPropertyName("ratPlayerName")] string RatPlayerName,
        [property: JsonPropertyName("secretLocationId")] string SecretLocationId,
        [property: JsonPropertyName("secretLocationName")] string SecretLocationName,
        [property: JsonPropertyName("secretLocationVibe")] string SecretLocationVibe,
        [property: JsonPropertyName("guessedLocationId")] string? GuessedLocationId,
        [property: JsonPropertyName("guessedLocationName")] string? GuessedLocationName,
        [property: JsonPropertyName("accusedPlayerId")] string? AccusedPlayerId,
        [property: JsonPropertyName("accusedPlayerName")] string? AccusedPlayerName,
        [property: JsonPropertyName("roles")] List<RevealRoleDto> Roles,
        [property: JsonPropertyName("votes")] List<RevealVoteDto> Votes,
        [property: JsonPropertyName("voteCounts")] Dictionary<string, int> VoteCounts,
        [property: JsonPropertyName("deltas")] Dictionary<string, int> Deltas);
}
