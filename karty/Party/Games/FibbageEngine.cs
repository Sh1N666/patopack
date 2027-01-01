using System.Text;
using System.Text.Json;

namespace Karty.Party.Games;

public sealed class FibbageEngine : IPartyGameEngine
{
    private const string PhaseIdle = "idle";
    private const string PhaseWriting = "writing";
    private const string PhaseVoting = "voting";
    private const string PhaseReveal = "reveal";
    private const string PhaseFinished = "finished";

    private const double WritingDurationSeconds = 45.0;
    private const double VotingDurationSeconds = 30.0;
    private const double RevealDurationSeconds = 14.0;

    private const int MaxLieLength = 80;
    private const int MinOptionsCount = 4;
    private const int MinSystemDecoys = 2;

    private const int TruthPoints = 1000;
    private const int FoolPoints = 500;
    private const int DecoyPenalty = 200;
    private const int FunnyBonusPoints = 300;

    private readonly PartyContentRepository _content;
    private readonly Lock _gate = new();

    private Random _rng = Random.Shared;
    private double _timerMultiplier = 1.0;

    private readonly List<PlayerState> _players = [];
    private readonly Dictionary<string, PlayerState> _playersById = new(StringComparer.Ordinal);

    private readonly List<FibbageQuestion> _questionDeck = [];
    private int _nextDeckIndex;
    private FibbageQuestion? _currentQuestion;
    private readonly HashSet<string> _currentTruthNorms = new(StringComparer.Ordinal);
    private readonly List<string> _candidateDecoys = [];
    private readonly List<DecoyEntry> _reservedDecoys = [];
    private readonly HashSet<string> _reservedDecoyNorms = new(StringComparer.Ordinal);

    private readonly Dictionary<string, LieSubmission> _submissions = new(StringComparer.Ordinal);
    private readonly HashSet<string> _submissionNorms = new(StringComparer.Ordinal);
    private readonly List<OptionEntry> _options = [];
    private readonly Dictionary<string, OptionEntry> _optionsById = new(StringComparer.Ordinal);
    private readonly Dictionary<string, VoteEntry> _votes = new(StringComparer.Ordinal);
    private readonly List<RoundDeltaEntry> _roundDeltas = [];

    private string _phase = PhaseIdle;
    private int _round;
    private int _totalRounds = 5;
    private double _timerRemaining;

    public string GameId => "fibbage";
    public string DisplayName => "Ściema Totalna";
    public bool IsRealtime => false;

    public bool IsFinished
    {
        get
        {
            lock (_gate)
            {
                return _phase == PhaseFinished;
            }
        }
    }

    public FibbageEngine(PartyContentRepository content)
    {
        _content = content ?? throw new ArgumentNullException(nameof(content));
    }

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        ArgumentNullException.ThrowIfNull(players);

        if (_content.FibbageQuestions.Count == 0)
        {
            throw new InvalidOperationException(
                "Brak pytań do gry Ściema Totalna (fibbage.pl.json jest pusty albo nie został wczytany).");
        }

        if (players.Count == 0)
        {
            throw new ArgumentException("Gra Ściema Totalna wymaga co najmniej jednego gracza.", nameof(players));
        }

        var safeConfig = (config ?? new PartyGameConfig()).Clone();

        lock (_gate)
        {
            _rng = rng ?? Random.Shared;
            _timerMultiplier = safeConfig.TimerMultiplier;
            _totalRounds = Math.Clamp(safeConfig.Rounds ?? 5, 2, 10);

            _players.Clear();
            _playersById.Clear();
            foreach (var player in players)
            {
                if (string.IsNullOrWhiteSpace(player.Id))
                {
                    throw new ArgumentException("Gracz ma puste ID.", nameof(players));
                }

                var state = new PlayerState(player);
                if (!_playersById.TryAdd(player.Id, state))
                {
                    throw new ArgumentException($"Zduplikowane ID gracza: {player.Id}", nameof(players));
                }

                _players.Add(state);
            }

            _questionDeck.Clear();
            _questionDeck.AddRange(_content.FibbageQuestions);
            Shuffle(_questionDeck, _rng);
            _nextDeckIndex = 0;

            _round = 0;
            _currentQuestion = null;
            _currentTruthNorms.Clear();
            _candidateDecoys.Clear();
            _reservedDecoys.Clear();
            _reservedDecoyNorms.Clear();
            _submissions.Clear();
            _submissionNorms.Clear();
            _options.Clear();
            _optionsById.Clear();
            _votes.Clear();
            _roundDeltas.Clear();

            StartNextRoundLocked();
        }
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        if (string.IsNullOrWhiteSpace(action))
        {
            return (false, "Pusta akcja.");
        }

        var normalizedAction = action.Trim().ToLowerInvariant();

        lock (_gate)
        {
            if (_phase == PhaseIdle)
            {
                return (false, "Gra nie została jeszcze uruchomiona.");
            }

            return normalizedAction switch
            {
                "submit_lie" => HandleSubmitLieLocked(playerId, payload),
                "vote" => HandleVoteLocked(playerId, payload),
                "next" => HandleNextLocked(isHost),
                "skip_timer" => HandleSkipTimerLocked(isHost),
                _ => (false, $"Nieznana akcja: {action}")
            };
        }
    }

    public void HandleFastInput(string playerId, int dir, bool boost)
    {
    }

    public bool Tick(double dtSeconds)
    {
        lock (_gate)
        {
            if (_phase is PhaseIdle or PhaseFinished)
            {
                return false;
            }

            if (dtSeconds <= 0 || double.IsNaN(dtSeconds) || double.IsInfinity(dtSeconds))
            {
                return false;
            }

            var prevWhole = (int)Math.Ceiling(Math.Max(0.0, _timerRemaining));
            _timerRemaining -= dtSeconds;

            if (_timerRemaining <= 0)
            {
                _timerRemaining = 0;
                HandleTimeoutLocked();
                return true;
            }

            var nextWhole = (int)Math.Ceiling(_timerRemaining);
            return nextWhole != prevWhole;
        }
    }

    public object? BuildRealtimeTvFrame() => null;

    public object? BuildRealtimePlayerHud(string playerId) => null;

    public object BuildTvState()
    {
        lock (_gate)
        {
            var isReveal = _phase is PhaseReveal or PhaseFinished;
            var playersDto = BuildPlayersDtoLocked();
            var submittedIds = _players.Where(p => _submissions.ContainsKey(p.Id)).Select(p => p.Id).ToList();
            var votedIds = _players.Where(p => _votes.ContainsKey(p.Id)).Select(p => p.Id).ToList();
            var timerSeconds = (int)Math.Ceiling(Math.Max(0.0, _timerRemaining));
            var multiplier = GetMultiplierLocked();
            var category = _currentQuestion?.Category ?? "";
            var prompt = _currentQuestion?.Prompt ?? "";

            if (!isReveal)
            {
                var hiddenOptions = _phase == PhaseVoting
                    ? _options.Select(o => new { id = o.Id, text = o.Text }).ToList()
                    : [];

                return new
                {
                    phase = _phase,
                    round = _round,
                    totalRounds = _totalRounds,
                    multiplier,
                    timerRemaining = timerSeconds,
                    category,
                    prompt,
                    submittedPlayerIds = submittedIds,
                    votedPlayerIds = votedIds,
                    players = playersDto,
                    options = hiddenOptions
                };
            }

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                multiplier,
                timerRemaining = timerSeconds,
                category,
                prompt,
                submittedPlayerIds = submittedIds,
                votedPlayerIds = votedIds,
                players = playersDto,
                options = BuildRevealOptionsDtoLocked(),
                truthText = _currentQuestion?.Answer.Trim() ?? "",
                factNote = _currentQuestion?.FactNote ?? "",
                roundDeltas = BuildRoundDeltasDtoLocked(),
                leaderboard = BuildLeaderboardDtoLocked()
            };
        }
    }

    public object BuildPlayerState(string playerId)
    {
        lock (_gate)
        {
            var isReveal = _phase is PhaseReveal or PhaseFinished;
            var playersDto = BuildPlayersDtoLocked();
            var submittedIds = _players.Where(p => _submissions.ContainsKey(p.Id)).Select(p => p.Id).ToList();
            var votedIds = _players.Where(p => _votes.ContainsKey(p.Id)).Select(p => p.Id).ToList();
            var timerSeconds = (int)Math.Ceiling(Math.Max(0.0, _timerRemaining));
            var multiplier = GetMultiplierLocked();
            var category = _currentQuestion?.Category ?? "";
            var prompt = _currentQuestion?.Prompt ?? "";

            _playersById.TryGetValue(playerId, out var me);
            var mySubmission = _submissions.TryGetValue(playerId, out var sub) ? sub.Text : null;
            _votes.TryGetValue(playerId, out var myVote);
            var hasSubmitted = sub is not null;
            var hasVoted = myVote is not null;
            var myScore = me?.Score ?? 0;
            var myLastDelta = me?.LastDelta ?? 0;
            var myLastReasons = me is not null ? me.LastReasons.ToList() : [];

            if (!isReveal)
            {
                var hiddenOptions = _phase == PhaseVoting
                    ? _options.Select(o => new
                    {
                        id = o.Id,
                        text = o.Text,
                        isMine = o.AuthorPlayerId is not null && o.AuthorPlayerId == playerId
                    }).ToList()
                    : [];

                return new
                {
                    phase = _phase,
                    round = _round,
                    totalRounds = _totalRounds,
                    multiplier,
                    timerRemaining = timerSeconds,
                    category,
                    prompt,
                    submittedPlayerIds = submittedIds,
                    votedPlayerIds = votedIds,
                    players = playersDto,
                    options = hiddenOptions,
                    myPlayerId = playerId,
                    mySubmission,
                    myVoteOptionId = myVote?.OptionId,
                    myFunnyOptionId = myVote?.FunnyOptionId,
                    hasSubmitted,
                    hasVoted,
                    myScore,
                    myLastDelta,
                    myLastReasons
                };
            }

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                multiplier,
                timerRemaining = timerSeconds,
                category,
                prompt,
                submittedPlayerIds = submittedIds,
                votedPlayerIds = votedIds,
                players = playersDto,
                options = BuildRevealOptionsDtoLocked(),
                truthText = _currentQuestion?.Answer.Trim() ?? "",
                factNote = _currentQuestion?.FactNote ?? "",
                roundDeltas = BuildRoundDeltasDtoLocked(),
                leaderboard = BuildLeaderboardDtoLocked(),
                myPlayerId = playerId,
                mySubmission,
                myVoteOptionId = myVote?.OptionId,
                myFunnyOptionId = myVote?.FunnyOptionId,
                hasSubmitted,
                hasVoted,
                myScore,
                myLastDelta,
                myLastReasons
            };
        }
    }

    public Dictionary<string, int> GetFinalScores()
    {
        lock (_gate)
        {
            var scores = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
            foreach (var player in _players)
            {
                scores[player.Id] = player.Score;
            }

            return scores;
        }
    }

    public List<PartyAwardDto> GetAwards()
    {
        lock (_gate)
        {
            var awards = new List<PartyAwardDto>();
            if (_players.Count == 0)
            {
                return awards;
            }

            var awardedIds = new HashSet<string>(StringComparer.Ordinal);

            var topFooler = _players
                .Where(p => p.PlayersFooled > 0)
                .OrderByDescending(p => p.PlayersFooled)
                .ThenBy(p => awardedIds.Contains(p.Id))
                .ThenByDescending(p => p.Score)
                .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();

            if (topFooler is not null)
            {
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topFooler.Id,
                    PlayerName = topFooler.Source.Name,
                    Title = "Król Ściemy",
                    Subtitle = $"Wkręcił innych {topFooler.PlayersFooled}× — temu zjebowi nie wierz nawet w prognozę pogody.",
                    Icon = "🤥"
                });
                awardedIds.Add(topFooler.Id);
            }

            var topDetective = _players
                .Where(p => p.TruthsGuessed > 0)
                .OrderByDescending(p => p.TruthsGuessed)
                .ThenBy(p => awardedIds.Contains(p.Id))
                .ThenByDescending(p => p.Score)
                .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();

            if (topDetective is not null)
            {
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topDetective.Id,
                    PlayerName = topDetective.Source.Name,
                    Title = "Detektyw Rutkowski",
                    Subtitle = $"Wyłapał prawdę {topDetective.TruthsGuessed}× — bez kwadratowej fryzury rozgryzł całe gówno.",
                    Icon = "🕵️"
                });
                awardedIds.Add(topDetective.Id);
            }

            var topBait = _players
                .Where(p => p.DecoysHit > 0)
                .OrderByDescending(p => p.DecoysHit)
                .ThenBy(p => awardedIds.Contains(p.Id))
                .ThenBy(p => p.Score)
                .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();

            if (topBait is not null)
            {
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topBait.Id,
                    PlayerName = topBait.Source.Name,
                    Title = "Łyknął Haczyk",
                    Subtitle = $"Wpadł na systemową zmyłkę {topBait.DecoysHit}× — połknął chujową ściemę razem z żyłką.",
                    Icon = "🎣"
                });
                awardedIds.Add(topBait.Id);
            }

            var topFunny = _players
                .Where(p => p.FunnyVotesReceived > 0)
                .OrderByDescending(p => p.FunnyVotesReceived)
                .ThenBy(p => awardedIds.Contains(p.Id))
                .ThenByDescending(p => p.Score)
                .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();

            if (topFunny is not null)
            {
                awards.Add(new PartyAwardDto
                {
                    PlayerId = topFunny.Id,
                    PlayerName = topFunny.Source.Name,
                    Title = "Złoty Język",
                    Subtitle = $"Zgarnął {topFunny.FunnyVotesReceived}× głos na Najlepszą Ściemę — pojebany humor wszedł idealnie.",
                    Icon = "😂"
                });
                awardedIds.Add(topFunny.Id);
            }

            if (awards.Count < 2)
            {
                var winner = _players
                    .OrderByDescending(p => p.Score)
                    .ThenByDescending(p => p.PlayersFooled)
                    .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                    .First();

                if (awards.All(a => a.Title != "Mistrz Stołu"))
                {
                    awards.Add(new PartyAwardDto
                    {
                        PlayerId = winner.Id,
                        PlayerName = winner.Source.Name,
                        Title = "Mistrz Stołu",
                        Subtitle = $"Ugrał {winner.Score} pkt. Najmniej się wyjebał na absurdach.",
                        Icon = "🏆"
                    });
                    awardedIds.Add(winner.Id);
                }
            }

            if (awards.Count < 2)
            {
                var fallback = _players
                    .OrderBy(p => awardedIds.Contains(p.Id))
                    .ThenBy(p => p.Score)
                    .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
                    .First();

                awards.Add(new PartyAwardDto
                {
                    PlayerId = fallback.Id,
                    PlayerName = fallback.Source.Name,
                    Title = _players.Count > 1 ? "Cichy Wspólnik" : "Samotny Bajerant",
                    Subtitle = _players.Count > 1
                        ? $"Zakończył z {fallback.Score} pkt. Ja pierdolę, nawet komputer nie nadążał za tym spokojem."
                        : $"Sam przeciwko maszynie z wynikiem {fallback.Score} pkt.",
                    Icon = "🛋️"
                });
            }

            return awards;
        }
    }

    private (bool Ok, string? Error) HandleSubmitLieLocked(string? playerId, JsonElement payload)
    {
        if (string.IsNullOrWhiteSpace(playerId) || !_playersById.TryGetValue(playerId, out var player))
        {
            return (false, "Nieznany gracz.");
        }

        if (_phase != PhaseWriting)
        {
            return (false, "Teraz nie trwa pisanie ściem.");
        }

        if (_submissions.ContainsKey(player.Id))
        {
            return (false, "Już wysłałeś swoją ściemę w tej rundzie.");
        }

        var rawText = TryGetStringProperty(payload, "text");
        var cleaned = CollapseWhitespace(rawText);
        if (string.IsNullOrEmpty(cleaned))
        {
            return (false, "Nie możesz wysłać pustej ściemy.");
        }

        if (cleaned.Length > MaxLieLength)
        {
            return (false, $"Ściema jest za długa (maks. {MaxLieLength} znaków).");
        }

        var normalized = PartyContentRepository.Normalize(cleaned);
        if (string.IsNullOrEmpty(normalized))
        {
            return (false, "Wpisz normalną ściemę, nie same znaczki.");
        }

        if (_currentTruthNorms.Contains(normalized))
        {
            return (false, "Wpisałeś prawdę, kurwa! Wymyśl ściemę!");
        }

        if (_submissionNorms.Contains(normalized) || _reservedDecoyNorms.Contains(normalized))
        {
            return (false, "Ktoś już wymyślił identyczną ściemę — kombinuj dalej!");
        }

        _submissions[player.Id] = new LieSubmission(player.Id, cleaned, normalized);
        _submissionNorms.Add(normalized);

        var eligible = GetEligiblePlayersLocked();
        if (eligible.All(p => _submissions.ContainsKey(p.Id)))
        {
            EnterVotingPhaseLocked();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleVoteLocked(string? playerId, JsonElement payload)
    {
        if (string.IsNullOrWhiteSpace(playerId) || !_playersById.TryGetValue(playerId, out var player))
        {
            return (false, "Nieznany gracz.");
        }

        if (_phase != PhaseVoting)
        {
            return (false, "Teraz nie trwa głosowanie.");
        }

        if (_votes.ContainsKey(player.Id))
        {
            return (false, "Już oddałeś głos w tej rundzie.");
        }

        var optionId = TryGetStringProperty(payload, "optionId")?.Trim();
        if (string.IsNullOrEmpty(optionId) || !_optionsById.TryGetValue(optionId, out var chosenOption))
        {
            return (false, "Wybierz poprawną odpowiedź z listy.");
        }

        if (chosenOption.AuthorPlayerId == player.Id)
        {
            return (false, "Nie możesz głosować na własną ściemę!");
        }

        string? funnyOptionId = null;
        var rawFunny = TryGetStringProperty(payload, "funnyOptionId")?.Trim();
        if (!string.IsNullOrEmpty(rawFunny))
        {
            if (!_optionsById.TryGetValue(rawFunny, out var funnyOption))
            {
                return (false, "Wybrana opcja dla Najlepszej Ściemy nie istnieje.");
            }

            if (funnyOption.AuthorPlayerId == player.Id)
            {
                return (false, "Nie możesz przyznać Najlepszej Ściemy samemu sobie!");
            }

            funnyOptionId = funnyOption.Id;
        }

        _votes[player.Id] = new VoteEntry(optionId, funnyOptionId);

        var eligible = GetEligiblePlayersLocked();
        if (eligible.All(p => _votes.ContainsKey(p.Id)))
        {
            EnterRevealPhaseLocked();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleNextLocked(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może przejść dalej.");
        }

        if (_phase != PhaseReveal)
        {
            return (false, "Przejście dalej jest dostępne tylko w fazie wyników rundy.");
        }

        AdvanceFromRevealLocked();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleSkipTimerLocked(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może pominąć licznik.");
        }

        switch (_phase)
        {
            case PhaseWriting:
                EnterVotingPhaseLocked();
                return (true, null);
            case PhaseVoting:
                EnterRevealPhaseLocked();
                return (true, null);
            case PhaseReveal:
                AdvanceFromRevealLocked();
                return (true, null);
            default:
                return (false, "Gra już się zakończyła.");
        }
    }

    private void HandleTimeoutLocked()
    {
        switch (_phase)
        {
            case PhaseWriting:
                EnterVotingPhaseLocked();
                break;
            case PhaseVoting:
                EnterRevealPhaseLocked();
                break;
            case PhaseReveal:
                AdvanceFromRevealLocked();
                break;
        }
    }

    private void StartNextRoundLocked()
    {
        _round++;
        _currentQuestion = DrawNextQuestionLocked();
        _currentTruthNorms.Clear();
        _candidateDecoys.Clear();
        _reservedDecoys.Clear();
        _reservedDecoyNorms.Clear();
        _submissions.Clear();
        _submissionNorms.Clear();
        _options.Clear();
        _optionsById.Clear();
        _votes.Clear();
        _roundDeltas.Clear();

        var answerNorm = PartyContentRepository.Normalize(_currentQuestion.Answer);
        if (!string.IsNullOrEmpty(answerNorm))
        {
            _currentTruthNorms.Add(answerNorm);
        }

        if (_currentQuestion.AlternateAnswers is not null)
        {
            foreach (var alt in _currentQuestion.AlternateAnswers)
            {
                var altNorm = PartyContentRepository.Normalize(alt);
                if (!string.IsNullOrEmpty(altNorm))
                {
                    _currentTruthNorms.Add(altNorm);
                }
            }
        }

        var seenDecoyNorms = new HashSet<string>(StringComparer.Ordinal);
        if (_currentQuestion.Decoys is not null)
        {
            foreach (var decoy in _currentQuestion.Decoys)
            {
                var cleaned = CollapseWhitespace(decoy);
                var norm = PartyContentRepository.Normalize(cleaned);
                if (string.IsNullOrEmpty(cleaned) || string.IsNullOrEmpty(norm))
                {
                    continue;
                }

                if (_currentTruthNorms.Contains(norm) || !seenDecoyNorms.Add(norm))
                {
                    continue;
                }

                _candidateDecoys.Add(cleaned);
            }
        }

        Shuffle(_candidateDecoys, _rng);

        foreach (var decoy in _candidateDecoys)
        {
            if (_reservedDecoys.Count >= MinSystemDecoys)
            {
                break;
            }

            var norm = PartyContentRepository.Normalize(decoy);
            _reservedDecoys.Add(new DecoyEntry(decoy, norm));
            _reservedDecoyNorms.Add(norm);
        }

        _phase = PhaseWriting;
        _timerRemaining = WritingDurationSeconds * _timerMultiplier;
    }

    private void EnterVotingPhaseLocked()
    {
        if (_phase != PhaseWriting || _currentQuestion is null)
        {
            return;
        }

        var pool = new List<OptionEntry>
        {
            new(
                Text: _currentQuestion.Answer.Trim(),
                IsTruth: true,
                IsDecoy: false,
                AuthorPlayerId: null,
                AuthorName: null)
        };

        var usedNorms = new HashSet<string>(_currentTruthNorms, StringComparer.Ordinal);

        foreach (var player in _players)
        {
            if (_submissions.TryGetValue(player.Id, out var submission))
            {
                usedNorms.Add(submission.Normalized);
                pool.Add(new OptionEntry(
                    Text: submission.Text,
                    IsTruth: false,
                    IsDecoy: false,
                    AuthorPlayerId: player.Id,
                    AuthorName: player.Source.Name));
            }
        }

        foreach (var decoy in _reservedDecoys)
        {
            if (usedNorms.Add(decoy.Normalized))
            {
                pool.Add(new OptionEntry(
                    Text: decoy.Text,
                    IsTruth: false,
                    IsDecoy: true,
                    AuthorPlayerId: null,
                    AuthorName: null));
            }
        }

        if (pool.Count < MinOptionsCount)
        {
            foreach (var decoy in _candidateDecoys)
            {
                if (pool.Count >= MinOptionsCount)
                {
                    break;
                }

                var norm = PartyContentRepository.Normalize(decoy);
                if (usedNorms.Add(norm))
                {
                    pool.Add(new OptionEntry(
                        Text: decoy,
                        IsTruth: false,
                        IsDecoy: true,
                        AuthorPlayerId: null,
                        AuthorName: null));
                }
            }
        }

        Shuffle(pool, _rng);

        _options.Clear();
        _optionsById.Clear();
        for (var i = 0; i < pool.Count; i++)
        {
            var entry = pool[i];
            entry.Id = $"o_{i + 1}";
            _options.Add(entry);
            _optionsById[entry.Id] = entry;
        }

        _votes.Clear();
        _phase = PhaseVoting;
        _timerRemaining = VotingDurationSeconds * _timerMultiplier;
    }

    private void EnterRevealPhaseLocked()
    {
        if (_phase != PhaseVoting)
        {
            return;
        }

        _phase = PhaseReveal;
        _timerRemaining = RevealDurationSeconds;

        var multiplier = GetMultiplierLocked();
        var rawDeltas = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
        var reasonsMap = new Dictionary<string, List<string>>(_players.Count, StringComparer.Ordinal);

        foreach (var player in _players)
        {
            rawDeltas[player.Id] = 0;
            reasonsMap[player.Id] = [];
        }

        foreach (var voter in _players)
        {
            if (!_votes.TryGetValue(voter.Id, out var vote))
            {
                continue;
            }

            if (_optionsById.TryGetValue(vote.OptionId, out var chosen))
            {
                if (chosen.IsTruth)
                {
                    var gain = TruthPoints * multiplier;
                    rawDeltas[voter.Id] += gain;
                    reasonsMap[voter.Id].Add($"+{gain} za trafienie prawdy");
                    voter.TruthsGuessed++;
                }
                else if (chosen.IsDecoy)
                {
                    var penalty = DecoyPenalty * multiplier;
                    rawDeltas[voter.Id] -= penalty;
                    reasonsMap[voter.Id].Add($"-{penalty} za łyknięcie systemowej zmyłki");
                    voter.DecoysHit++;
                }
                else if (chosen.AuthorPlayerId is not null &&
                         chosen.AuthorPlayerId != voter.Id &&
                         _playersById.TryGetValue(chosen.AuthorPlayerId, out var author))
                {
                    var gain = FoolPoints * multiplier;
                    chosen.FooledByNames.Add(voter.Source.Name);
                    rawDeltas[author.Id] += gain;
                    reasonsMap[author.Id].Add($"+{gain} za wkręcenie: {voter.Source.Name}");
                    author.PlayersFooled++;
                }
            }

            if (vote.FunnyOptionId is not null &&
                _optionsById.TryGetValue(vote.FunnyOptionId, out var funnyOption))
            {
                funnyOption.FunnyVoteCount++;
                if (!funnyOption.IsTruth &&
                    !funnyOption.IsDecoy &&
                    funnyOption.AuthorPlayerId is not null &&
                    funnyOption.AuthorPlayerId != voter.Id &&
                    _playersById.TryGetValue(funnyOption.AuthorPlayerId, out var funnyAuthor))
                {
                    var bonus = FunnyBonusPoints * multiplier;
                    rawDeltas[funnyAuthor.Id] += bonus;
                    reasonsMap[funnyAuthor.Id].Add($"+{bonus} Najlepsza Ściema (głos: {voter.Source.Name})");
                    funnyAuthor.FunnyVotesReceived++;
                }
            }
        }

        _roundDeltas.Clear();
        foreach (var player in _players)
        {
            var oldScore = player.Score;
            var rawDelta = rawDeltas[player.Id];
            var unclamped = oldScore + rawDelta;
            var newScore = Math.Max(0, unclamped);
            var actualDelta = newScore - oldScore;
            var reasons = reasonsMap[player.Id];

            if (newScore != unclamped)
            {
                reasons.Add("Wynik zatrzymany na 0");
            }

            player.Score = newScore;
            player.LastDelta = actualDelta;
            player.LastReasons = reasons;

            _roundDeltas.Add(new RoundDeltaEntry(player.Id, player.Source.Name, actualDelta, reasons));
        }

        _roundDeltas.Sort((a, b) =>
        {
            var cmp = b.Delta.CompareTo(a.Delta);
            return cmp != 0 ? cmp : StringComparer.OrdinalIgnoreCase.Compare(a.PlayerName, b.PlayerName);
        });
    }

    private void AdvanceFromRevealLocked()
    {
        if (_round < _totalRounds)
        {
            StartNextRoundLocked();
        }
        else
        {
            _phase = PhaseFinished;
            _timerRemaining = 0;
        }
    }

    private FibbageQuestion DrawNextQuestionLocked()
    {
        if (_nextDeckIndex >= _questionDeck.Count)
        {
            var previousId = _currentQuestion?.Id;
            Shuffle(_questionDeck, _rng);
            _nextDeckIndex = 0;

            if (_questionDeck.Count > 1 && previousId is not null && _questionDeck[0].Id == previousId)
            {
                var swapIdx = _rng.Next(1, _questionDeck.Count);
                (_questionDeck[0], _questionDeck[swapIdx]) = (_questionDeck[swapIdx], _questionDeck[0]);
            }
        }

        var question = _questionDeck[_nextDeckIndex];
        _nextDeckIndex++;
        return question;
    }

    private List<PlayerState> GetEligiblePlayersLocked()
    {
        var connected = _players.Where(p => p.Source.IsConnected).ToList();
        return connected.Count > 0 ? connected : _players;
    }

    private int GetMultiplierLocked() => _round == _totalRounds && _totalRounds > 0 ? 2 : 1;

    private List<object> BuildPlayersDtoLocked()
    {
        var list = new List<object>(_players.Count);
        foreach (var player in _players)
        {
            list.Add(new
            {
                id = player.Id,
                name = player.Source.Name,
                avatar = player.Source.Avatar,
                color = player.Source.Color,
                score = player.Score,
                hasSubmitted = _submissions.ContainsKey(player.Id),
                hasVoted = _votes.ContainsKey(player.Id),
                isConnected = player.Source.IsConnected
            });
        }

        return list;
    }

    private List<object> BuildRevealOptionsDtoLocked()
    {
        var list = new List<object>(_options.Count);
        foreach (var option in _options)
        {
            list.Add(new
            {
                id = option.Id,
                text = option.Text,
                isTruth = option.IsTruth,
                isDecoy = option.IsDecoy,
                authorName = option.AuthorName,
                authorPlayerId = option.AuthorPlayerId,
                fooledByNames = option.FooledByNames.ToList(),
                funnyVoteCount = option.FunnyVoteCount
            });
        }

        return list;
    }

    private List<object> BuildRoundDeltasDtoLocked()
    {
        var list = new List<object>(_roundDeltas.Count);
        foreach (var entry in _roundDeltas)
        {
            list.Add(new
            {
                playerId = entry.PlayerId,
                playerName = entry.PlayerName,
                delta = entry.Delta,
                reasons = entry.Reasons.ToList()
            });
        }

        return list;
    }

    private List<object> BuildLeaderboardDtoLocked()
    {
        var ordered = _players
            .OrderByDescending(p => p.Score)
            .ThenByDescending(p => p.PlayersFooled)
            .ThenByDescending(p => p.TruthsGuessed)
            .ThenBy(p => p.Source.Name, StringComparer.OrdinalIgnoreCase)
            .ToList();

        var result = new List<object>(ordered.Count);
        var rank = 0;
        var lastScore = int.MinValue;

        for (var i = 0; i < ordered.Count; i++)
        {
            var p = ordered[i];
            if (p.Score != lastScore)
            {
                rank = i + 1;
                lastScore = p.Score;
            }

            result.Add(new
            {
                playerId = p.Id,
                playerName = p.Source.Name,
                avatar = p.Source.Avatar,
                color = p.Source.Color,
                score = p.Score,
                rank
            });
        }

        return result;
    }

    private static string? TryGetStringProperty(JsonElement payload, string propertyName)
    {
        if (payload.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (payload.TryGetProperty(propertyName, out var exact))
        {
            return exact.ValueKind == JsonValueKind.String ? exact.GetString() : null;
        }

        foreach (var prop in payload.EnumerateObject())
        {
            if (string.Equals(prop.Name, propertyName, StringComparison.OrdinalIgnoreCase))
            {
                return prop.Value.ValueKind == JsonValueKind.String ? prop.Value.GetString() : null;
            }
        }

        return null;
    }

    private static string CollapseWhitespace(string? input)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return "";
        }

        var trimmed = input.Trim();
        var sb = new StringBuilder(trimmed.Length);
        var prevSpace = false;

        foreach (var ch in trimmed)
        {
            if (char.IsWhiteSpace(ch) || char.IsControl(ch))
            {
                if (!prevSpace && sb.Length > 0)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }
            }
            else
            {
                sb.Append(ch);
                prevSpace = false;
            }
        }

        return sb.ToString().Trim();
    }

    private static void Shuffle<T>(IList<T> items, Random rng)
    {
        for (var i = items.Count - 1; i > 0; i--)
        {
            var j = rng.Next(i + 1);
            (items[i], items[j]) = (items[j], items[i]);
        }
    }

    private sealed class PlayerState(PartyPlayer source)
    {
        public PartyPlayer Source { get; } = source;
        public string Id => Source.Id;
        public int Score { get; set; }
        public int LastDelta { get; set; }
        public List<string> LastReasons { get; set; } = [];
        public int PlayersFooled { get; set; }
        public int TruthsGuessed { get; set; }
        public int DecoysHit { get; set; }
        public int FunnyVotesReceived { get; set; }
    }

    private sealed record DecoyEntry(string Text, string Normalized);

    private sealed record LieSubmission(string PlayerId, string Text, string Normalized);

    private sealed record VoteEntry(string OptionId, string? FunnyOptionId);

    private sealed record RoundDeltaEntry(string PlayerId, string PlayerName, int Delta, List<string> Reasons);

    private sealed class OptionEntry(
        string Text,
        bool IsTruth,
        bool IsDecoy,
        string? AuthorPlayerId,
        string? AuthorName)
    {
        public string Id { get; set; } = "";
        public string Text { get; } = Text;
        public bool IsTruth { get; } = IsTruth;
        public bool IsDecoy { get; } = IsDecoy;
        public string? AuthorPlayerId { get; } = AuthorPlayerId;
        public string? AuthorName { get; } = AuthorName;
        public List<string> FooledByNames { get; } = [];
        public int FunnyVoteCount { get; set; }
    }
}
