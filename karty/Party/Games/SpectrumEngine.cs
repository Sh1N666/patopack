using System.Globalization;
using System.Text;
using System.Text.Json;

namespace Karty.Party.Games;

public sealed class SpectrumEngine : IPartyGameEngine
{
    private const string PhaseClue = "clue";
    private const string PhaseGuessing = "guessing";
    private const string PhaseReveal = "reveal";
    private const string PhaseFinished = "finished";

    private const double ClueDurationSeconds = 45.0;
    private const double GuessingDurationSeconds = 35.0;
    private const double RevealDurationSeconds = 14.0;
    private const int MaxClueLength = 60;
    private const string TimeoutClue = "[brak sygnału — strzelajcie!]";

    private static readonly CultureInfo PolishCulture = CultureInfo.GetCultureInfo("pl-PL");

    private static readonly SpectrumScaleItem[] FallbackScales =
    [
        new() { Id = "fb-1", Left = "Nudny wtorek", Right = "Ostateczna apokalipsa", Vibe = "chaos" },
        new() { Id = "fb-2", Left = "Lekki przypał", Right = "Dożywocie i wstyd na całą wieś", Vibe = "polska" },
        new() { Id = "fb-3", Left = "Normalne hobby", Right = "Trafiasz na listę służb", Vibe = "dark" },
        new() { Id = "fb-4", Left = "Zwykła kłótnia", Right = "Spalenie mostów i zmiana nazwiska", Vibe = "chaos" },
        new() { Id = "fb-5", Left = "Smaczne gówno", Right = "Arcydzieło z Żabki", Vibe = "polska" },
        new() { Id = "fb-6", Left = "Niezręczna cisza", Right = "Ja pierdolę, wezwijcie egzorcystę", Vibe = "dark" },
        new() { Id = "fb-7", Left = "Bezpieczny żart", Right = "Ban w rodzinie na trzy pokolenia", Vibe = "chaos" },
        new() { Id = "fb-8", Left = "Słaby pomysł", Right = "Plan godny zjeba roku", Vibe = "dark" },
        new() { Id = "fb-9", Left = "Drobny koszt", Right = "Kredyt do końca życia i w piekle", Vibe = "polska" },
        new() { Id = "fb-10", Left = "Da się uratować", Right = "Tylko benzyna i zapałki", Vibe = "chaos" },
        new() { Id = "fb-11", Left = "Spokojna impreza", Right = "Budzisz się w innym województwie", Vibe = "chaos" },
        new() { Id = "fb-12", Left = "Minimalny wysiłek", Right = "Poświęcenie godne męczennika", Vibe = "polska" }
    ];

    private sealed class PlayerState
    {
        public required string Id { get; init; }
        public required string Name { get; init; }
        public required string Avatar { get; init; }
        public required string Color { get; init; }
        public int Score { get; set; }
        public int GuessesSubmitted { get; set; }
        public int TotalDiff { get; set; }
        public int Bullseyes { get; set; }
        public int ClueGiverRounds { get; set; }
        public int ClueGiverPoints { get; set; }
    }

    private sealed record PlayerView(
        string id,
        string name,
        string avatar,
        string color,
        int score,
        bool isClueGiver,
        bool hasGuessed);

    private sealed record GuessRevealView(
        string playerId,
        string playerName,
        string color,
        string avatar,
        int value,
        int diff,
        int points,
        string label);

    private readonly Lock _gate = new();
    private readonly PartyContentRepository _content;

    private Random _rng = new();
    private readonly List<PlayerState> _players = [];
    private readonly Dictionary<string, PlayerState> _playerById = new(StringComparer.Ordinal);
    private readonly List<SpectrumScaleItem> _scaleDeck = [];
    private int _scaleCursor;

    private readonly Dictionary<string, int> _guesses = new(StringComparer.Ordinal);
    private readonly List<GuessRevealView> _revealGuesses = [];
    private readonly Dictionary<string, int> _lastPlayerDeltas = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _lastPlayerLabels = new(StringComparer.Ordinal);

    private string _phase = PhaseFinished;
    private int _round;
    private int _totalRounds;
    private int _clueGiverIndex = -1;
    private double _timerMultiplier = 1.0;
    private double _timerRemaining;
    private SpectrumScaleItem _currentScale = FallbackScales[0];
    private int _target = 50;
    private string _clue = "";
    private int _clueGiverDelta;

    public SpectrumEngine(PartyContentRepository content)
    {
        ArgumentNullException.ThrowIfNull(content);
        _content = content;
    }

    public string GameId => "spectrum";
    public string DisplayName => "Skala Pojebania";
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

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        ArgumentNullException.ThrowIfNull(players);
        ArgumentNullException.ThrowIfNull(config);
        ArgumentNullException.ThrowIfNull(rng);

        var sourceScales = BuildScalePool();

        lock (_gate)
        {
            _rng = new Random(rng.Next());
            _players.Clear();
            _playerById.Clear();
            _guesses.Clear();
            _revealGuesses.Clear();
            _lastPlayerDeltas.Clear();
            _lastPlayerLabels.Clear();
            _scaleDeck.Clear();
            _scaleDeck.AddRange(sourceScales);
            ShuffleLocked(_scaleDeck);
            _scaleCursor = 0;

            foreach (var p in players)
            {
                if (p is null || string.IsNullOrWhiteSpace(p.Id) || _playerById.ContainsKey(p.Id))
                {
                    continue;
                }

                var ps = new PlayerState
                {
                    Id = p.Id,
                    Name = string.IsNullOrWhiteSpace(p.Name) ? "Gracz" : p.Name,
                    Avatar = string.IsNullOrWhiteSpace(p.Avatar) ? "💀" : p.Avatar,
                    Color = string.IsNullOrWhiteSpace(p.Color) ? "#ec4899" : p.Color
                };
                _players.Add(ps);
                _playerById[ps.Id] = ps;
            }

            _timerMultiplier = double.IsFinite(config.TimerMultiplier) && config.TimerMultiplier > 0.25
                ? Math.Min(3.0, config.TimerMultiplier)
                : 1.0;

            _round = 0;
            _clueGiverIndex = -1;
            _clue = "";
            _clueGiverDelta = 0;
            _currentScale = _scaleDeck[0];
            _target = 50;

            if (_players.Count == 0)
            {
                _totalRounds = 0;
                _phase = PhaseFinished;
                _timerRemaining = 0;
                return;
            }

            _totalRounds = config.Rounds.HasValue
                ? Math.Clamp(config.Rounds.Value, 2, 12)
                : GetDefaultRoundCount(_players.Count);

            BeginNextRoundLocked();
        }
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        var normalizedAction = action?.Trim().ToLowerInvariant() ?? "";

        lock (_gate)
        {
            if (_phase == PhaseFinished)
            {
                return (false, "Gra już się zakończyła.");
            }

            return normalizedAction switch
            {
                "submit_clue" => HandleSubmitClueLocked(playerId, payload),
                "submit_guess" => HandleSubmitGuessLocked(playerId, payload),
                "next" => HandleHostAdvanceLocked(isHost),
                "skip_timer" => HandleHostAdvanceLocked(isHost),
                _ => (false, $"Nieznana akcja: {action}")
            };
        }
    }

    public void HandleFastInput(string playerId, int dir, bool boost) { }

    public bool Tick(double dtSeconds)
    {
        if (!double.IsFinite(dtSeconds) || dtSeconds <= 0.0)
        {
            return false;
        }

        lock (_gate)
        {
            if (_phase == PhaseFinished)
            {
                return false;
            }

            var prevSecond = ToDisplaySeconds(_timerRemaining);
            _timerRemaining -= dtSeconds;

            if (_timerRemaining <= 0.0)
            {
                AdvanceOnExpiryLocked();
                return true;
            }

            var nextSecond = ToDisplaySeconds(_timerRemaining);
            return nextSecond != prevSecond;
        }
    }

    public object? BuildRealtimeTvFrame() => null;

    public object? BuildRealtimePlayerHud(string playerId) => null;

    public object BuildTvState()
    {
        lock (_gate)
        {
            var isReveal = _phase == PhaseReveal;
            var clueGiver = GetCurrentClueGiverLocked();
            var clueGiverId = clueGiver?.Id ?? "";
            var clueGiverName = clueGiver?.Name ?? "";
            var players = BuildPlayerViewsLocked(clueGiverId);
            var guessedPlayerIds = BuildGuessedPlayerIdsLocked();

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                timerRemaining = ToDisplaySeconds(_timerRemaining),
                scaleLeft = _currentScale.Left,
                scaleRight = _currentScale.Right,
                vibe = _currentScale.Vibe,
                clueGiverId,
                clueGiverName,
                clue = _phase == PhaseClue ? "" : _clue,
                target = isReveal ? _target : (int?)null,
                guessedPlayerIds,
                guesses = isReveal ? _revealGuesses.ToList() : [],
                clueGiverDelta = isReveal ? _clueGiverDelta : (int?)null,
                players
            };
        }
    }

    public object BuildPlayerState(string playerId)
    {
        var safePlayerId = playerId ?? "";

        lock (_gate)
        {
            var isReveal = _phase == PhaseReveal;
            var clueGiver = GetCurrentClueGiverLocked();
            var clueGiverId = clueGiver?.Id ?? "";
            var clueGiverName = clueGiver?.Name ?? "";
            var isClueGiver = safePlayerId.Length > 0 && string.Equals(safePlayerId, clueGiverId, StringComparison.Ordinal);
            var canSeeTarget = isReveal || (isClueGiver && (_phase == PhaseClue || _phase == PhaseGuessing));
            var myGuessValue = 0;
            var hasGuessed = safePlayerId.Length > 0 && _guesses.TryGetValue(safePlayerId, out myGuessValue);
            int? myGuess = hasGuessed ? myGuessValue : null;
            int? myLastDelta = _lastPlayerDeltas.TryGetValue(safePlayerId, out var lastDelta)
                ? lastDelta
                : null;
            string? myLastLabel = _lastPlayerLabels.TryGetValue(safePlayerId, out var lastLabel)
                ? lastLabel
                : null;
            var myScore = _playerById.TryGetValue(safePlayerId, out var me) ? me.Score : 0;
            var players = BuildPlayerViewsLocked(clueGiverId);

            return new
            {
                phase = _phase,
                round = _round,
                totalRounds = _totalRounds,
                timerRemaining = ToDisplaySeconds(_timerRemaining),
                myPlayerId = safePlayerId,
                isClueGiver,
                clueGiverId,
                clueGiverName,
                scaleLeft = _currentScale.Left,
                scaleRight = _currentScale.Right,
                vibe = _currentScale.Vibe,
                clue = _phase == PhaseClue ? "" : _clue,
                target = canSeeTarget ? _target : (int?)null,
                hasGuessed,
                myGuess,
                myLastDelta,
                myLastLabel,
                guesses = isReveal ? _revealGuesses.ToList() : [],
                clueGiverDelta = isReveal ? _clueGiverDelta : (int?)null,
                myScore,
                players
            };
        }
    }

    public Dictionary<string, int> GetFinalScores()
    {
        lock (_gate)
        {
            var result = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
            foreach (var p in _players)
            {
                result[p.Id] = p.Score;
            }
            return result;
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

            var guessers = _players.Where(p => p.GuessesSubmitted > 0).ToList();

            PlayerState? mindReader = null;
            if (guessers.Count > 0)
            {
                mindReader = guessers
                    .OrderByDescending(p => p.Bullseyes)
                    .ThenBy(p => p.TotalDiff / (double)p.GuessesSubmitted)
                    .ThenByDescending(p => p.Score)
                    .First();

                var avgDiff = mindReader.TotalDiff / (double)mindReader.GuessesSubmitted;
                awards.Add(new PartyAwardDto
                {
                    PlayerId = mindReader.Id,
                    PlayerName = mindReader.Name,
                    Title = "Czytacz Myśli",
                    Subtitle = $"{mindReader.Bullseyes}× w punkt, śr. pomyłka {avgDiff.ToString("0.0", PolishCulture)}",
                    Icon = "🧠"
                });
            }

            var psychopats = _players.Where(p => p.ClueGiverRounds > 0).ToList();
            if (psychopats.Count > 0)
            {
                var bestPsychopath = psychopats
                    .OrderByDescending(p => p.ClueGiverPoints)
                    .ThenByDescending(p => p.ClueGiverPoints / (double)p.ClueGiverRounds)
                    .ThenByDescending(p => p.Score)
                    .First();

                var avgPts = bestPsychopath.ClueGiverPoints / (double)bestPsychopath.ClueGiverRounds;
                awards.Add(new PartyAwardDto
                {
                    PlayerId = bestPsychopath.Id,
                    PlayerName = bestPsychopath.Name,
                    Title = "Najlepszy Psychopata",
                    Subtitle = $"{bestPsychopath.ClueGiverPoints} pkt jako nadawca (śr. {avgPts.ToString("0", PolishCulture)})",
                    Icon = "😈"
                });
            }

            var blindPool = guessers.Count >= 2 && mindReader is not null
                ? guessers.Where(p => p.Id != mindReader.Id).ToList()
                : guessers;
            if (blindPool.Count > 0)
            {
                var blindChicken = blindPool
                    .OrderByDescending(p => p.TotalDiff / (double)p.GuessesSubmitted)
                    .ThenBy(p => p.Bullseyes)
                    .ThenBy(p => p.Score)
                    .First();

                var avgDiff = blindChicken.TotalDiff / (double)blindChicken.GuessesSubmitted;
                awards.Add(new PartyAwardDto
                {
                    PlayerId = blindChicken.Id,
                    PlayerName = blindChicken.Name,
                    Title = "Ślepa Kura",
                    Subtitle = $"Śr. pomyłka {avgDiff.ToString("0.0", PolishCulture)} — kurwa, nawet nie blisko",
                    Icon = "🐔"
                });
            }

            return awards;
        }
    }

    private (bool Ok, string? Error) HandleSubmitClueLocked(string? playerId, JsonElement payload)
    {
        if (_phase != PhaseClue)
        {
            return (false, "To nie jest faza podawania hasła.");
        }

        var clueGiver = GetCurrentClueGiverLocked();
        if (clueGiver is null || string.IsNullOrEmpty(playerId) || !string.Equals(playerId, clueGiver.Id, StringComparison.Ordinal))
        {
            return (false, "Tylko Psychopata podaje hasło w tej rundzie.");
        }

        if (!TryGetPropertyIgnoreCase(payload, "clue", out var clueProp) || clueProp.ValueKind != JsonValueKind.String)
        {
            return (false, "Brakuje hasła.");
        }

        var cleaned = SanitizeClue(clueProp.GetString());
        if (cleaned.Length == 0)
        {
            return (false, "Hasło nie może być puste.");
        }

        _clue = cleaned;
        EnterGuessingPhaseLocked();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleSubmitGuessLocked(string? playerId, JsonElement payload)
    {
        if (_phase != PhaseGuessing)
        {
            return (false, "Nie możesz teraz typować.");
        }

        if (string.IsNullOrEmpty(playerId) || !_playerById.ContainsKey(playerId))
        {
            return (false, "Nieznany gracz.");
        }

        var clueGiver = GetCurrentClueGiverLocked();
        if (clueGiver is not null && string.Equals(playerId, clueGiver.Id, StringComparison.Ordinal))
        {
            return (false, "Psychopata nie zgaduje własnego hasła.");
        }

        if (!TryGetPropertyIgnoreCase(payload, "value", out var valueProp) || !TryReadDouble(valueProp, out var rawValue) || !double.IsFinite(rawValue))
        {
            return (false, "Nieprawidłowa wartość na skali.");
        }

        var clamped = (int)Math.Round(Math.Clamp(rawValue, 0.0, 100.0), MidpointRounding.AwayFromZero);
        _guesses[playerId] = clamped;

        var expectedGuessers = _players.Count - (clueGiver is null ? 0 : 1);
        if (_guesses.Count >= expectedGuessers)
        {
            EnterRevealPhaseLocked();
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleHostAdvanceLocked(bool isHost)
    {
        if (!isHost)
        {
            return (false, "Tylko host może wykonać tę akcję.");
        }

        AdvanceOnExpiryLocked();
        return (true, null);
    }

    private void AdvanceOnExpiryLocked()
    {
        switch (_phase)
        {
            case PhaseClue:
                _clue = TimeoutClue;
                EnterGuessingPhaseLocked();
                break;
            case PhaseGuessing:
                EnterRevealPhaseLocked();
                break;
            case PhaseReveal:
                BeginNextRoundLocked();
                break;
        }
    }

    private void BeginNextRoundLocked()
    {
        _round++;
        if (_round > _totalRounds || _players.Count == 0)
        {
            _round = Math.Min(_round, _totalRounds);
            _phase = PhaseFinished;
            _timerRemaining = 0.0;
            _revealGuesses.Clear();
            _clueGiverDelta = 0;
            return;
        }

        _clueGiverIndex = (_round - 1) % _players.Count;
        _currentScale = DrawNextScaleLocked();
        _target = _rng.Next(5, 96);
        _clue = "";
        _guesses.Clear();
        _revealGuesses.Clear();
        _clueGiverDelta = 0;
        _phase = PhaseClue;
        _timerRemaining = ClueDurationSeconds * _timerMultiplier;
    }

    private void EnterGuessingPhaseLocked()
    {
        _guesses.Clear();
        _revealGuesses.Clear();
        _clueGiverDelta = 0;

        if (_players.Count <= 1)
        {
            EnterRevealPhaseLocked();
            return;
        }

        _phase = PhaseGuessing;
        _timerRemaining = GuessingDurationSeconds * _timerMultiplier;
    }

    private void EnterRevealPhaseLocked()
    {
        _revealGuesses.Clear();
        var clueGiver = GetCurrentClueGiverLocked();
        var guessPointsSum = 0;
        var submittedCount = 0;

        foreach (var player in _players)
        {
            if (clueGiver is not null && string.Equals(player.Id, clueGiver.Id, StringComparison.Ordinal))
            {
                continue;
            }

            if (_guesses.TryGetValue(player.Id, out var guessValue))
            {
                var diff = Math.Abs(guessValue - _target);
                var (points, label) = ScoreGuess(diff);

                player.Score += points;
                player.GuessesSubmitted++;
                player.TotalDiff += diff;
                if (diff <= 5)
                {
                    player.Bullseyes++;
                }

                guessPointsSum += points;
                submittedCount++;

                _lastPlayerDeltas[player.Id] = points;
                _lastPlayerLabels[player.Id] = label;

                _revealGuesses.Add(new GuessRevealView(
                    playerId: player.Id,
                    playerName: player.Name,
                    color: player.Color,
                    avatar: player.Avatar,
                    value: guessValue,
                    diff: diff,
                    points: points,
                    label: label));
            }
            else
            {
                _lastPlayerDeltas[player.Id] = 0;
                _lastPlayerLabels[player.Id] = "BRAK TYPU";
            }
        }

        _revealGuesses.Sort(static (a, b) =>
        {
            var cmp = a.diff.CompareTo(b.diff);
            return cmp != 0 ? cmp : string.Compare(a.playerName, b.playerName, StringComparison.OrdinalIgnoreCase);
        });

        _clueGiverDelta = submittedCount > 0
            ? (int)Math.Round(guessPointsSum / (double)submittedCount * 0.85, MidpointRounding.AwayFromZero)
            : 0;

        if (clueGiver is not null)
        {
            clueGiver.Score += _clueGiverDelta;
            clueGiver.ClueGiverRounds++;
            clueGiver.ClueGiverPoints += _clueGiverDelta;
            _lastPlayerDeltas[clueGiver.Id] = _clueGiverDelta;
            _lastPlayerLabels[clueGiver.Id] = GetClueGiverLabel(submittedCount, _clueGiverDelta);
        }

        _phase = PhaseReveal;
        _timerRemaining = RevealDurationSeconds;
    }

    private SpectrumScaleItem DrawNextScaleLocked()
    {
        if (_scaleDeck.Count == 0)
        {
            _scaleDeck.AddRange(FallbackScales);
            ShuffleLocked(_scaleDeck);
            _scaleCursor = 0;
        }

        if (_scaleCursor >= _scaleDeck.Count)
        {
            var lastId = _scaleDeck[^1].Id;
            ShuffleLocked(_scaleDeck);
            if (_scaleDeck.Count > 1 && string.Equals(_scaleDeck[0].Id, lastId, StringComparison.Ordinal))
            {
                (_scaleDeck[0], _scaleDeck[1]) = (_scaleDeck[1], _scaleDeck[0]);
            }
            _scaleCursor = 0;
        }

        return _scaleDeck[_scaleCursor++];
    }

    private List<SpectrumScaleItem> BuildScalePool()
    {
        var list = new List<SpectrumScaleItem>();
        foreach (var item in _content.SpectrumScales)
        {
            if (item is null || string.IsNullOrWhiteSpace(item.Left) || string.IsNullOrWhiteSpace(item.Right))
            {
                continue;
            }

            list.Add(item);
        }

        if (list.Count == 0)
        {
            list.AddRange(FallbackScales);
        }

        return list;
    }

    private PlayerState? GetCurrentClueGiverLocked()
    {
        if (_clueGiverIndex < 0 || _clueGiverIndex >= _players.Count)
        {
            return null;
        }
        return _players[_clueGiverIndex];
    }

    private List<PlayerView> BuildPlayerViewsLocked(string clueGiverId)
    {
        var list = new List<PlayerView>(_players.Count);
        foreach (var p in _players)
        {
            list.Add(new PlayerView(
                id: p.Id,
                name: p.Name,
                avatar: p.Avatar,
                color: p.Color,
                score: p.Score,
                isClueGiver: string.Equals(p.Id, clueGiverId, StringComparison.Ordinal),
                hasGuessed: _guesses.ContainsKey(p.Id)));
        }
        return list;
    }

    private List<string> BuildGuessedPlayerIdsLocked()
    {
        var list = new List<string>(_guesses.Count);
        foreach (var p in _players)
        {
            if (_guesses.ContainsKey(p.Id))
            {
                list.Add(p.Id);
            }
        }
        return list;
    }

    private void ShuffleLocked<T>(List<T> list)
    {
        for (var i = list.Count - 1; i > 0; i--)
        {
            var j = _rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
    }

    private static int GetDefaultRoundCount(int playerCount) => playerCount switch
    {
        2 => 4,
        3 => 6,
        4 => 4,
        _ => Math.Clamp(playerCount, 2, 12)
    };

    private static (int Points, string Label) ScoreGuess(int diff) => diff switch
    {
        <= 5 => (1000, "W PUNKT, POJEBIE!"),
        <= 12 => (600, "BARDZO BLISKO"),
        <= 20 => (250, "OTARŁ SIĘ"),
        _ => (0, "TOTALNE PUDŁO")
    };

    private static string GetClueGiverLabel(int submittedCount, int delta)
    {
        if (submittedCount == 0) return "NIKT NIE STRZELIŁ";
        if (delta >= 700) return "IDEALNA TELEPATIA";
        if (delta >= 400) return "NIEZŁE HASŁO";
        if (delta > 0) return "LEDWO SIĘ ZROZUMIELI";
        return "TOTALNY BEŁKOT";
    }

    private static int ToDisplaySeconds(double seconds)
    {
        if (!double.IsFinite(seconds) || seconds <= 0.0)
        {
            return 0;
        }
        return (int)Math.Ceiling(seconds);
    }

    private static string SanitizeClue(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return "";
        }

        var sb = new StringBuilder(Math.Min(raw.Length, MaxClueLength));
        var prevSpace = false;
        foreach (var ch in raw)
        {
            var normalized = char.IsControl(ch) || char.IsWhiteSpace(ch) ? ' ' : ch;
            if (normalized == ' ')
            {
                if (!prevSpace && sb.Length > 0)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }
            }
            else
            {
                sb.Append(normalized);
                prevSpace = false;
                if (sb.Length > MaxClueLength)
                {
                    break;
                }
            }
        }

        var cleaned = sb.ToString().Trim();
        if (cleaned.Length <= MaxClueLength)
        {
            return cleaned;
        }

        var cut = MaxClueLength;
        if (char.IsHighSurrogate(cleaned[cut - 1]))
        {
            cut--;
        }

        return cleaned[..cut].TrimEnd();
    }

    private static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
    {
        if (obj.ValueKind == JsonValueKind.Object)
        {
            if (obj.TryGetProperty(name, out value))
            {
                return true;
            }

            foreach (var prop in obj.EnumerateObject())
            {
                if (string.Equals(prop.Name, name, StringComparison.OrdinalIgnoreCase))
                {
                    value = prop.Value;
                    return true;
                }
            }
        }

        value = default;
        return false;
    }

    private static bool TryReadDouble(JsonElement element, out double value)
    {
        if (element.ValueKind == JsonValueKind.Number)
        {
            return element.TryGetDouble(out value);
        }

        if (element.ValueKind == JsonValueKind.String)
        {
            var text = element.GetString()?.Trim();
            if (!string.IsNullOrEmpty(text))
            {
                return double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out value)
                    || double.TryParse(text.Replace(',', '.'), NumberStyles.Float, CultureInfo.InvariantCulture, out value);
            }
        }

        value = 0.0;
        return false;
    }
}
