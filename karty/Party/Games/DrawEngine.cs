using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Karty.Party.Games;

public sealed class DrawStroke
{
    [JsonPropertyName("color")]
    public string Color { get; set; } = "#f7f4ec";

    [JsonPropertyName("width")]
    public double Width { get; set; } = 5.0;

    [JsonPropertyName("pts")]
    public List<double[]> Pts { get; set; } = new();

    public DrawStroke Clone() => new()
    {
        Color = Color,
        Width = Width,
        Pts = ClonePoints(Pts)
    };

    private static List<double[]> ClonePoints(List<double[]> source)
    {
        var copy = new List<double[]>(source.Count);
        foreach (var pt in source)
        {
            if (pt.Length >= 2)
            {
                copy.Add([pt[0], pt[1]]);
            }
        }
        return copy;
    }
}

public sealed class DrawEngine : IPartyGameEngine
{
    private const string ModeChain = "chain";
    private const string ModeBattle = "battle";

    private const string PhaseWritePrompt = "write_prompt";
    private const string PhaseDraw = "draw";
    private const string PhaseCaption = "caption";
    private const string PhaseShowcase = "showcase";
    private const string PhaseVoting = "voting";
    private const string PhaseReveal = "reveal";
    private const string PhaseFinished = "finished";

    private const string StepKindPrompt = "prompt";
    private const string StepKindDraw = "draw";
    private const string StepKindCaption = "caption";

    private const int MaxStrokes = 250;
    private const int MaxTotalPoints = 1200;
    private const double MinStrokeWidth = 1.0;
    private const double MaxStrokeWidth = 18.0;
    private const double DefaultStrokeWidth = 5.0;
    private const string DefaultStrokeColor = "#f7f4ec";
    private const int MaxTextLength = 100;

    private const double ChainPromptSeconds = 30.0;
    private const double ChainCaptionSeconds = 35.0;
    private const double ChainDrawSeconds = 55.0;
    private const double ChainVotingSeconds = 35.0;
    private const double BattleDrawSeconds = 50.0;
    private const double BattleVotingSeconds = 35.0;
    private const double BattleRevealSeconds = 14.0;

    private static readonly Regex SafeHexColorRegex = new(
        @"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$",
        RegexOptions.Compiled);

    private static readonly string[] FallbackPrompts =
    [
        "Janusz walczący z grillem podczas burzy z piorunami",
        "Gołąb odbierający mandat od straży miejskiej",
        "Pies jako prezes banku na zebraniu online",
        "Kebab o trzeciej w nocy ratujący cywilizację",
        "Sąsiad wiercący w ścianę w niedzielę o szóstej rano",
        "Ziemniak w garniturze broniący pracy magisterskiej",
        "Wózek z Biedronki w pościgu policyjnym",
        "Babcia hakująca Pentagon z mikrofalówki",
        "Kot próbujący złożyć szafę bez instrukcji",
        "Bocian zgubiony w warszawskim metrze",
        "Duch w bloku narzekający na wysokość czynszu",
        "Pingwin na kasie w monopolowym",
        "Żaba ucząca kuriera jak trafić pod zły adres",
        "Kosmita w kolejce do NFZ na 2047 rok",
        "Ślimak z nitro wyprzedzający autobus miejski",
        "Smok przypalający pierogi na patelni"
    ];

    private readonly PartyContentRepository _content;
    private readonly Lock _sync = new();

    private bool _started;
    private bool _isFinished;
    private string _mode = ModeChain;
    private string _phase = PhaseFinished;
    private double _timerRemaining;
    private double _timerMultiplier = 1.0;

    private Random _rng = new();
    private List<string> _promptDeck = new();
    private int _promptCursor;

    private List<PlayerSlot> _players = new();
    private Dictionary<string, int> _playerIndexById = new(StringComparer.Ordinal);

    // Chain mode state
    private List<BookState> _books = new();
    private int _stepIndex;
    private int _totalSteps;
    private int _showcaseBookIndex;
    private int _showcaseStepIndex;
    private Dictionary<string, string> _chainVotesByVoter = new(StringComparer.Ordinal);

    // Battle mode state
    private int _round = 1;
    private int _totalRounds = 2;
    private string _currentPrompt = "";
    private List<BattleEntryState> _battleEntries = new();
    private Dictionary<string, List<DrawStroke>> _battleDrafts = new(StringComparer.Ordinal);
    private Dictionary<string, BattleVoteState> _battleVotesByVoter = new(StringComparer.Ordinal);

    public string GameId => "draw";
    public string DisplayName => "Bazgroły po Promilach";
    public bool IsRealtime => false;

    public bool IsFinished
    {
        get
        {
            using (_sync.EnterScope())
            {
                return _isFinished;
            }
        }
    }

    public DrawEngine(PartyContentRepository content)
    {
        ArgumentNullException.ThrowIfNull(content);
        _content = content;
    }

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        ArgumentNullException.ThrowIfNull(players);

        // Snapshot external content before acquiring _sync to avoid nested lock ordering issues.
        var promptSnapshot = LoadPromptSnapshot();
        var clonedConfig = config?.Clone() ?? new PartyGameConfig();
        var seed = (rng ?? Random.Shared).Next();

        using (_sync.EnterScope())
        {
            _rng = new Random(seed);
            _started = true;
            _isFinished = false;
            _timerRemaining = 0;
            _timerMultiplier = clonedConfig.TimerMultiplier;
            _mode = string.Equals(clonedConfig.Mode?.Trim(), ModeBattle, StringComparison.OrdinalIgnoreCase)
                ? ModeBattle
                : ModeChain;

            _players = BuildPlayerSlots(players);
            _playerIndexById = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
            for (var i = 0; i < _players.Count; i++)
            {
                _playerIndexById[_players[i].Id] = i;
            }

            _promptDeck = BuildShuffledPromptDeck(promptSnapshot);
            _promptCursor = 0;

            _books = new List<BookState>();
            _stepIndex = 0;
            _totalSteps = 0;
            _showcaseBookIndex = 0;
            _showcaseStepIndex = 0;
            _chainVotesByVoter = new Dictionary<string, string>(StringComparer.Ordinal);

            _round = 1;
            _totalRounds = clonedConfig.Rounds.HasValue
                ? Math.Clamp(clonedConfig.Rounds.Value, 1, 4)
                : 2;
            _currentPrompt = "";
            _battleEntries = new List<BattleEntryState>();
            _battleDrafts = new Dictionary<string, List<DrawStroke>>(StringComparer.Ordinal);
            _battleVotesByVoter = new Dictionary<string, BattleVoteState>(StringComparer.Ordinal);

            if (_players.Count == 0)
            {
                _phase = PhaseFinished;
                _isFinished = true;
                return;
            }

            if (_mode == ModeChain)
            {
                StartChainMode();
            }
            else
            {
                StartBattleMode();
            }
        }
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        var cmd = (action ?? "").Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(cmd))
        {
            return (false, "Pusta akcja.");
        }

        using (_sync.EnterScope())
        {
            if (!_started)
            {
                return (false, "Gra jeszcze się nie zaczęła.");
            }

            if (cmd is "next" or "skip_timer" or "showcase_next" or "showcase_prev")
            {
                if (!isHost)
                {
                    return (false, "Tylko host może sterować przebiegiem gry.");
                }

                return HandleHostCommand(cmd);
            }

            if (_isFinished)
            {
                return (false, "Gra już się zakończyła.");
            }

            if (string.IsNullOrWhiteSpace(playerId) || !_playerIndexById.TryGetValue(playerId, out var playerIndex))
            {
                return (false, "Nie rozpoznano gracza w tej rundzie.");
            }

            return cmd switch
            {
                "submit_prompt" => HandleSubmitPrompt(playerIndex, payload),
                "submit_caption" => HandleSubmitCaption(playerIndex, payload),
                "submit_drawing" => HandleSubmitDrawing(playerIndex, payload),
                "vote" => HandleVote(playerIndex, payload),
                _ => (false, $"Nieznana akcja: {cmd}")
            };
        }
    }

    public void HandleFastInput(string playerId, int dir, bool boost)
    {
    }

    public bool Tick(double dtSeconds)
    {
        if (!double.IsFinite(dtSeconds) || dtSeconds <= 0)
        {
            return false;
        }

        using (_sync.EnterScope())
        {
            if (!_started || _isFinished)
            {
                return false;
            }

            if (_phase is PhaseShowcase or PhaseFinished)
            {
                return false;
            }

            var prevSecond = (int)Math.Ceiling(_timerRemaining);
            _timerRemaining -= dtSeconds;

            if (_timerRemaining <= 0)
            {
                _timerRemaining = 0;
                AdvanceOnTimeout();
                return true;
            }

            var nextSecond = (int)Math.Ceiling(_timerRemaining);
            return nextSecond != prevSecond;
        }
    }

    public object? BuildRealtimeTvFrame() => null;

    public object? BuildRealtimePlayerHud(string playerId) => null;

    public object BuildTvState()
    {
        using (_sync.EnterScope())
        {
            var playersDto = BuildPlayersDto();
            var timer = RoundedTimer();
            var currentPrompt = _mode == ModeBattle ? _currentPrompt : null;

            if (_mode == ModeChain)
            {
                var showBooks = _phase is PhaseShowcase or PhaseVoting or PhaseFinished;
                ActiveBookDto? activeBook = null;
                var booksSummary = new List<BookSummaryDto>();

                if (showBooks && _books.Count > 0)
                {
                    var bookIdx = Math.Clamp(_showcaseBookIndex, 0, _books.Count - 1);
                    var book = _books[bookIdx];
                    var maxStepIdx = _phase == PhaseShowcase
                        ? Math.Clamp(_showcaseStepIndex, 0, Math.Max(0, book.Steps.Count - 1))
                        : Math.Max(0, book.Steps.Count - 1);

                    activeBook = BuildActiveBookDto(book, maxStepIdx);

                    var revealVotes = _phase == PhaseFinished;
                    foreach (var b in _books)
                    {
                        booksSummary.Add(new BookSummaryDto
                        {
                            OwnerId = b.OwnerId,
                            OwnerName = b.OwnerName,
                            StarterPrompt = GetStarterPrompt(b),
                            Votes = revealVotes ? b.Votes : 0,
                            PreviewStrokes = CloneStrokes(GetFirstDrawingStrokes(b))
                        });
                    }
                }

                return new ChainTvStateDto
                {
                    Mode = _mode,
                    Phase = _phase,
                    TimerRemaining = timer,
                    Players = playersDto,
                    StepIndex = _stepIndex,
                    TotalSteps = _totalSteps,
                    Round = 1,
                    TotalRounds = 1,
                    CurrentPrompt = null,
                    ShowcaseBookIndex = _books.Count > 0 ? Math.Clamp(_showcaseBookIndex, 0, _books.Count - 1) : 0,
                    ShowcaseStepIndex = showBooks ? _showcaseStepIndex : 0,
                    TotalBooks = _books.Count,
                    ActiveBook = activeBook,
                    BooksSummary = booksSummary
                };
            }

            object battleEntries = _phase == PhaseVoting
                ? BuildAnonymousBattleEntries()
                : _phase is PhaseReveal or PhaseFinished
                    ? BuildRevealedBattleEntries()
                    : Array.Empty<object>();

            return new BattleTvStateDto
            {
                Mode = _mode,
                Phase = _phase,
                TimerRemaining = timer,
                Players = playersDto,
                StepIndex = 0,
                TotalSteps = 0,
                Round = _round,
                TotalRounds = _totalRounds,
                CurrentPrompt = currentPrompt,
                Entries = battleEntries
            };
        }
    }

    public object BuildPlayerState(string playerId)
    {
        using (_sync.EnterScope())
        {
            var safePlayerId = playerId ?? "";
            var found = _playerIndexById.TryGetValue(safePlayerId, out var playerIndex);
            var slot = found ? _players[playerIndex] : null;

            string? suggestedPrompt = null;
            string? taskText = null;
            List<DrawStroke>? taskStrokes = null;
            var voteOptions = new List<VoteOptionDto>();
            string? myVoteTargetId = null;
            string? myCursedId = null;

            if (_mode == ModeChain)
            {
                if (found && _phase == PhaseWritePrompt)
                {
                    suggestedPrompt = slot!.SuggestedPrompt;
                }
                else if (found && _phase == PhaseDraw && _books.Count > 0 && _stepIndex > 0)
                {
                    var book = GetAssignedBook(playerIndex, _stepIndex);
                    if (book.Steps.Count >= _stepIndex)
                    {
                        taskText = book.Steps[_stepIndex - 1].Text;
                    }
                }
                else if (found && _phase == PhaseCaption && _books.Count > 0 && _stepIndex > 0)
                {
                    var book = GetAssignedBook(playerIndex, _stepIndex);
                    if (book.Steps.Count >= _stepIndex)
                    {
                        taskStrokes = CloneStrokes(book.Steps[_stepIndex - 1].Strokes);
                    }
                }
                else if (_phase == PhaseVoting)
                {
                    foreach (var book in _books)
                    {
                        var starter = GetStarterPrompt(book);
                        var label = string.IsNullOrWhiteSpace(starter)
                            ? book.OwnerName
                            : $"{book.OwnerName} — „{TruncateText(starter, 48)}”";

                        voteOptions.Add(new VoteOptionDto
                        {
                            Id = book.OwnerId,
                            Label = label,
                            IsMine = string.Equals(book.OwnerId, safePlayerId, StringComparison.Ordinal),
                            Strokes = CloneStrokes(GetFirstDrawingStrokes(book))
                        });
                    }

                    if (_chainVotesByVoter.TryGetValue(safePlayerId, out var votedBookOwner))
                    {
                        myVoteTargetId = votedBookOwner;
                    }
                }
            }
            else
            {
                if (_phase == PhaseDraw)
                {
                    taskText = _currentPrompt;
                }
                else if (_phase == PhaseVoting)
                {
                    for (var i = 0; i < _battleEntries.Count; i++)
                    {
                        var entry = _battleEntries[i];
                        voteOptions.Add(new VoteOptionDto
                        {
                            Id = entry.Id,
                            Label = $"Bazgroł #{i + 1}",
                            IsMine = string.Equals(entry.AuthorId, safePlayerId, StringComparison.Ordinal),
                            Strokes = CloneStrokes(entry.Strokes)
                        });
                    }

                    if (_battleVotesByVoter.TryGetValue(safePlayerId, out var vote))
                    {
                        myVoteTargetId = vote.TargetId;
                        myCursedId = vote.CursedId;
                    }
                }
                else if (_phase is PhaseReveal or PhaseFinished)
                {
                    if (_battleVotesByVoter.TryGetValue(safePlayerId, out var vote))
                    {
                        myVoteTargetId = vote.TargetId;
                        myCursedId = vote.CursedId;
                    }
                }
            }

            return new PlayerStateDto
            {
                Mode = _mode,
                Phase = _phase,
                TimerRemaining = RoundedTimer(),
                Players = BuildPlayersDto(),
                StepIndex = _mode == ModeChain ? _stepIndex : 0,
                TotalSteps = _mode == ModeChain ? _totalSteps : 0,
                Round = _mode == ModeBattle ? _round : 1,
                TotalRounds = _mode == ModeBattle ? _totalRounds : 1,
                CurrentPrompt = _mode == ModeBattle ? _currentPrompt : null,
                MyPlayerId = safePlayerId,
                HasSubmitted = slot?.HasSubmitted ?? false,
                HasVoted = slot?.HasVoted ?? false,
                MyScore = slot?.Score ?? 0,
                SuggestedPrompt = suggestedPrompt,
                TaskText = taskText,
                TaskStrokes = taskStrokes,
                VoteOptions = voteOptions,
                MyVoteTargetId = myVoteTargetId,
                MyCursedId = myCursedId
            };
        }
    }

    public Dictionary<string, int> GetFinalScores()
    {
        using (_sync.EnterScope())
        {
            var scores = new Dictionary<string, int>(_players.Count, StringComparer.Ordinal);
            foreach (var p in _players)
            {
                scores[p.Id] = p.Score;
            }
            return scores;
        }
    }

    public List<PartyAwardDto> GetAwards()
    {
        using (_sync.EnterScope())
        {
            var awards = new List<PartyAwardDto>();
            if (_players.Count == 0)
            {
                return awards;
            }

            var used = new HashSet<string>(StringComparer.Ordinal);

            // 1. Picasso po Promilach
            PlayerSlot picasso;
            string picassoSubtitle;
            if (_mode == ModeBattle && _players.Any(p => p.BattleBestVotes > 0))
            {
                picasso = _players
                    .OrderByDescending(p => p.BattleBestVotes)
                    .ThenByDescending(p => p.Score)
                    .ThenByDescending(p => p.TotalPointsDrawn)
                    .First();
                picassoSubtitle = $"{picasso.BattleBestVotes} głosów na najlepsze dzieło — kurwa, muzeum już dzwoni.";
            }
            else if (_mode == ModeChain && _players.Any(p => p.ChainBookVotes > 0))
            {
                picasso = _players
                    .OrderByDescending(p => p.ChainBookVotes)
                    .ThenByDescending(p => p.Score)
                    .ThenByDescending(p => p.TotalPointsDrawn)
                    .First();
                picassoSubtitle = $"{picasso.ChainBookVotes} głosów na książkę — pojebane arcydzieło z rynsztoka.";
            }
            else
            {
                picasso = _players
                    .OrderByDescending(p => p.Score)
                    .ThenByDescending(p => p.TotalPointsDrawn)
                    .First();
                picassoSubtitle = $"Zgarnął {picasso.Score} pkt. Reszta niech ćwiczy rysowanie patykiem na błocie.";
            }

            awards.Add(new PartyAwardDto
            {
                PlayerId = picasso.Id,
                PlayerName = picasso.Name,
                Title = "Picasso po Promilach",
                Subtitle = picassoSubtitle,
                Icon = "🎨"
            });
            used.Add(picasso.Id);

            // 2. Klątwa Kreski
            if (_mode == ModeBattle && _players.Any(p => p.BattleCursedVotes > 0))
            {
                var cursedCandidates = _players.Where(p => p.BattleCursedVotes > 0).ToList();
                var cursedWinner = cursedCandidates
                    .OrderByDescending(p => p.BattleCursedVotes)
                    .ThenBy(p => used.Contains(p.Id) ? 1 : 0)
                    .ThenBy(p => p.Score)
                    .First();

                awards.Add(new PartyAwardDto
                {
                    PlayerId = cursedWinner.Id,
                    PlayerName = cursedWinner.Name,
                    Title = "Klątwa Kreski",
                    Subtitle = $"{cursedWinner.BattleCursedVotes} głosów za najbardziej przeklęty bazgroł. Prawnik już pisze pozew.",
                    Icon = "💀"
                });
                used.Add(cursedWinner.Id);
            }
            else if (_players.Count >= 2 || _players[0].EmptyDrawings > 0 || _players[0].Timeouts > 0)
            {
                var cursedFallback = _players
                    .OrderBy(p => used.Contains(p.Id) ? 1 : 0)
                    .ThenByDescending(p => p.EmptyDrawings)
                    .ThenByDescending(p => p.Timeouts)
                    .ThenBy(p => p.TotalPointsDrawn)
                    .First();

                var subtitle = cursedFallback.EmptyDrawings > 0
                    ? "Puste płótno albo totalny zgon w łapie — nikt nie wie, co to gówno miało być."
                    : "Kreska tak krzywa, że nawet GPS traci zasięg. Czysty horror.";

                awards.Add(new PartyAwardDto
                {
                    PlayerId = cursedFallback.Id,
                    PlayerName = cursedFallback.Name,
                    Title = "Klątwa Kreski",
                    Subtitle = subtitle,
                    Icon = "💀"
                });
                used.Add(cursedFallback.Id);
            }

            // 3. Mistrz Opisu (chain) or Najwięcej Kresek (battle)
            if (_mode == ModeChain && _players.Any(p => p.CaptionsWritten > 0))
            {
                var captionWinner = _players
                    .Where(p => p.CaptionsWritten > 0)
                    .OrderBy(p => used.Contains(p.Id) ? 1 : 0)
                    .ThenByDescending(p => p.CaptionBookVotes)
                    .ThenByDescending(p => p.CaptionsWritten)
                    .ThenByDescending(p => p.LongestCaptionChars)
                    .First();

                awards.Add(new PartyAwardDto
                {
                    PlayerId = captionWinner.Id,
                    PlayerName = captionWinner.Name,
                    Title = "Mistrz Opisu",
                    Subtitle = "Tak opisał te zjebane bazgroły, że stół wył ze śmiechu.",
                    Icon = "✍️"
                });
                used.Add(captionWinner.Id);
            }
            else if (_mode == ModeBattle && _players.Any(p => p.TotalPointsDrawn > 0))
            {
                var grinder = _players
                    .Where(p => p.TotalPointsDrawn > 0)
                    .OrderBy(p => used.Contains(p.Id) ? 1 : 0)
                    .ThenByDescending(p => p.TotalPointsDrawn)
                    .ThenByDescending(p => p.TotalStrokesDrawn)
                    .First();

                awards.Add(new PartyAwardDto
                {
                    PlayerId = grinder.Id,
                    PlayerName = grinder.Name,
                    Title = "Wirtuoz Tabletu",
                    Subtitle = $"Nawalił {grinder.TotalPointsDrawn} punktów w kreskach. Ręka ledwo żyje.",
                    Icon = "🖌️"
                });
                used.Add(grinder.Id);
            }

            return awards;
        }
    }

    // --- Setup helpers ---

    private void StartChainMode()
    {
        var n = _players.Count;
        _totalSteps = n <= 2 ? 3 : n == 3 ? 4 : 5;
        _stepIndex = 0;
        _showcaseBookIndex = 0;
        _showcaseStepIndex = 0;
        _chainVotesByVoter.Clear();

        _books = new List<BookState>(n);
        foreach (var p in _players)
        {
            p.SuggestedPrompt = DrawNextPrompt();
            p.HasSubmitted = false;
            p.HasVoted = false;
            _books.Add(new BookState
            {
                OwnerId = p.Id,
                OwnerName = p.Name
            });
        }

        _phase = PhaseWritePrompt;
        _timerRemaining = ChainPromptSeconds * _timerMultiplier;
    }

    private void StartBattleMode()
    {
        _round = 1;
        _battleEntries.Clear();
        _battleDrafts.Clear();
        _battleVotesByVoter.Clear();
        StartBattleRound();
    }

    private void StartBattleRound()
    {
        _currentPrompt = DrawNextPrompt();
        _battleEntries.Clear();
        _battleDrafts.Clear();
        _battleVotesByVoter.Clear();
        ResetPlayerRoundFlags();
        _phase = PhaseDraw;
        _timerRemaining = BattleDrawSeconds * _timerMultiplier;
    }

    private void ResetPlayerRoundFlags()
    {
        foreach (var p in _players)
        {
            p.HasSubmitted = false;
            p.HasVoted = false;
        }
    }

    // --- Host commands ---

    private (bool Ok, string? Error) HandleHostCommand(string cmd)
    {
        switch (cmd)
        {
            case "showcase_next":
                if (_mode != ModeChain || _phase != PhaseShowcase)
                {
                    return (false, "Przewijanie prezentacji działa tylko w fazie showcase.");
                }
                AdvanceShowcaseStep();
                return (true, null);

            case "showcase_prev":
                if (_mode != ModeChain || _phase != PhaseShowcase)
                {
                    return (false, "Cofanie prezentacji działa tylko w fazie showcase.");
                }
                StepBackShowcase();
                return (true, null);

            case "next":
                if (_isFinished)
                {
                    return (true, null);
                }
                if (_mode == ModeChain && _phase == PhaseShowcase)
                {
                    AdvanceShowcaseStep();
                }
                else
                {
                    _timerRemaining = 0;
                    AdvanceOnTimeout();
                }
                return (true, null);

            case "skip_timer":
                if (_isFinished)
                {
                    return (true, null);
                }
                _timerRemaining = 0;
                AdvanceOnTimeout();
                return (true, null);

            default:
                return (false, $"Nieznana komenda hosta: {cmd}");
        }
    }

    private void AdvanceShowcaseStep()
    {
        if (_books.Count == 0)
        {
            EnterChainVoting();
            return;
        }

        _showcaseBookIndex = Math.Clamp(_showcaseBookIndex, 0, _books.Count - 1);
        var currentBook = _books[_showcaseBookIndex];
        var lastStepIdx = Math.Max(0, currentBook.Steps.Count - 1);

        if (_showcaseStepIndex < lastStepIdx)
        {
            _showcaseStepIndex++;
            return;
        }

        if (_showcaseBookIndex < _books.Count - 1)
        {
            _showcaseBookIndex++;
            _showcaseStepIndex = 0;
            return;
        }

        EnterChainVoting();
    }

    private void StepBackShowcase()
    {
        if (_books.Count == 0)
        {
            _showcaseBookIndex = 0;
            _showcaseStepIndex = 0;
            return;
        }

        _showcaseBookIndex = Math.Clamp(_showcaseBookIndex, 0, _books.Count - 1);

        if (_showcaseStepIndex > 0)
        {
            _showcaseStepIndex--;
            return;
        }

        if (_showcaseBookIndex > 0)
        {
            _showcaseBookIndex--;
            var prevBook = _books[_showcaseBookIndex];
            _showcaseStepIndex = Math.Max(0, prevBook.Steps.Count - 1);
        }
    }

    // --- Player commands ---

    private (bool Ok, string? Error) HandleSubmitPrompt(int playerIndex, JsonElement payload)
    {
        if (_mode != ModeChain || _phase != PhaseWritePrompt)
        {
            return (false, "Teraz nie wpisujemy haseł.");
        }

        var slot = _players[playerIndex];
        if (slot.HasSubmitted)
        {
            return (false, "Już wysłałeś swoje hasło.");
        }

        var raw = TryGetString(payload, "text");
        var text = SanitizeText(raw, MaxTextLength);
        if (string.IsNullOrWhiteSpace(text))
        {
            return (false, "Wpisz jakieś hasło, nie bój się!");
        }

        RecordChainStep(playerIndex, StepKindPrompt, text, new List<DrawStroke>(), isTimeout: false);
        CheckAllSubmittedChain();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleSubmitCaption(int playerIndex, JsonElement payload)
    {
        if (_mode != ModeChain || _phase != PhaseCaption)
        {
            return (false, "Teraz nie opisujemy bazgrołów.");
        }

        var slot = _players[playerIndex];
        if (slot.HasSubmitted)
        {
            return (false, "Już wysłałeś opis.");
        }

        var raw = TryGetString(payload, "text");
        var text = SanitizeText(raw, MaxTextLength);
        if (string.IsNullOrWhiteSpace(text))
        {
            return (false, "Opisz to gówno chociaż jednym słowem.");
        }

        slot.CaptionsWritten++;
        if (text.Length > slot.LongestCaptionChars)
        {
            slot.LongestCaptionChars = text.Length;
        }

        RecordChainStep(playerIndex, StepKindCaption, text, new List<DrawStroke>(), isTimeout: false);
        CheckAllSubmittedChain();
        return (true, null);
    }

    private (bool Ok, string? Error) HandleSubmitDrawing(int playerIndex, JsonElement payload)
    {
        if (_phase != PhaseDraw)
        {
            return (false, "Teraz nie pora na rysowanie.");
        }

        var slot = _players[playerIndex];
        if (slot.HasSubmitted)
        {
            return (false, "Już wysłałeś swój bazgroł.");
        }

        if (!TryParseStrokes(payload, out var strokes, out var error))
        {
            return (false, error);
        }

        TrackDrawingStats(slot, strokes, isTimeout: false);

        if (_mode == ModeChain)
        {
            RecordChainStep(playerIndex, StepKindDraw, "", strokes, isTimeout: false);
            CheckAllSubmittedChain();
        }
        else
        {
            _battleDrafts[slot.Id] = strokes;
            slot.HasSubmitted = true;
            if (_players.All(p => p.HasSubmitted))
            {
                EnterBattleVoting();
            }
        }

        return (true, null);
    }

    private (bool Ok, string? Error) HandleVote(int playerIndex, JsonElement payload)
    {
        if (_phase != PhaseVoting)
        {
            return (false, "Głosowanie nie jest teraz aktywne.");
        }

        var slot = _players[playerIndex];
        if (slot.HasVoted)
        {
            return (false, "Już oddałeś głos!");
        }

        var targetId = TryGetString(payload, "targetId")?.Trim();
        if (string.IsNullOrEmpty(targetId))
        {
            return (false, "Wybierz na kogo głosujesz.");
        }

        if (_mode == ModeChain)
        {
            var book = _books.FirstOrDefault(b => string.Equals(b.OwnerId, targetId, StringComparison.Ordinal));
            if (book is null)
            {
                return (false, "Nie ma takiej książki.");
            }

            if (_books.Count > 1 && string.Equals(book.OwnerId, slot.Id, StringComparison.Ordinal))
            {
                return (false, "Nie możesz głosować na własną książkę, cwaniaku!");
            }

            _chainVotesByVoter[slot.Id] = book.OwnerId;
            slot.HasVoted = true;

            if (_players.All(p => p.HasVoted))
            {
                FinalizeChainVoting();
            }

            return (true, null);
        }

        // Battle voting
        var targetEntry = _battleEntries.FirstOrDefault(e => string.Equals(e.Id, targetId, StringComparison.Ordinal));
        if (targetEntry is null)
        {
            return (false, "Nie ma takiego zgłoszenia.");
        }

        if (_battleEntries.Count > 1 && string.Equals(targetEntry.AuthorId, slot.Id, StringComparison.Ordinal))
        {
            return (false, "Nie głosuj na własny bazgroł, narcyzie!");
        }

        var rawCursedId = TryGetString(payload, "cursedId")?.Trim();
        string? cursedId = string.IsNullOrEmpty(rawCursedId) ? null : rawCursedId;
        if (cursedId is not null)
        {
            var cursedEntry = _battleEntries.FirstOrDefault(e => string.Equals(e.Id, cursedId, StringComparison.Ordinal));
            if (cursedEntry is null)
            {
                return (false, "Nie ma takiego przeklętego bazgroła.");
            }

            if (_battleEntries.Count > 1 && string.Equals(cursedEntry.AuthorId, slot.Id, StringComparison.Ordinal))
            {
                return (false, "Nie możesz przeklinać własnego dzieła!");
            }

            if (string.Equals(cursedId, targetId, StringComparison.Ordinal))
            {
                if (_battleEntries.Count > 2)
                {
                    return (false, "Ten sam bazgroł nie może być najlepszy i najbardziej przeklęty naraz!");
                }

                // In 2-player battles there is only one opponent entry; keep best vote only.
                cursedId = null;
            }
        }

        _battleVotesByVoter[slot.Id] = new BattleVoteState(targetId, cursedId);
        slot.HasVoted = true;

        if (_players.All(p => p.HasVoted))
        {
            FinalizeBattleVoting();
        }

        return (true, null);
    }

    // --- Phase transitions ---

    private void AdvanceOnTimeout()
    {
        if (_mode == ModeChain)
        {
            switch (_phase)
            {
                case PhaseWritePrompt:
                    for (var i = 0; i < _players.Count; i++)
                    {
                        if (!_players[i].HasSubmitted)
                        {
                            _players[i].Timeouts++;
                            var fallback = SanitizeText(_players[i].SuggestedPrompt, MaxTextLength);
                            if (string.IsNullOrWhiteSpace(fallback))
                            {
                                fallback = FallbackPrompts[0];
                            }
                            RecordChainStep(i, StepKindPrompt, fallback, new List<DrawStroke>(), isTimeout: true);
                        }
                    }
                    AdvanceChainStep();
                    break;

                case PhaseDraw:
                    for (var i = 0; i < _players.Count; i++)
                    {
                        if (!_players[i].HasSubmitted)
                        {
                            _players[i].Timeouts++;
                            var empty = new List<DrawStroke>();
                            TrackDrawingStats(_players[i], empty, isTimeout: true);
                            RecordChainStep(i, StepKindDraw, "", empty, isTimeout: true);
                        }
                    }
                    AdvanceChainStep();
                    break;

                case PhaseCaption:
                    for (var i = 0; i < _players.Count; i++)
                    {
                        if (!_players[i].HasSubmitted)
                        {
                            _players[i].Timeouts++;
                            RecordChainStep(i, StepKindCaption, "[Brak słów]", new List<DrawStroke>(), isTimeout: true);
                        }
                    }
                    AdvanceChainStep();
                    break;

                case PhaseShowcase:
                    EnterChainVoting();
                    break;

                case PhaseVoting:
                    FinalizeChainVoting();
                    break;
            }

            return;
        }

        // Battle mode
        switch (_phase)
        {
            case PhaseDraw:
                foreach (var p in _players)
                {
                    if (!p.HasSubmitted)
                    {
                        p.Timeouts++;
                        var empty = new List<DrawStroke>();
                        TrackDrawingStats(p, empty, isTimeout: true);
                        _battleDrafts[p.Id] = empty;
                        p.HasSubmitted = true;
                    }
                }
                EnterBattleVoting();
                break;

            case PhaseVoting:
                FinalizeBattleVoting();
                break;

            case PhaseReveal:
                if (_round < _totalRounds)
                {
                    _round++;
                    StartBattleRound();
                }
                else
                {
                    _phase = PhaseFinished;
                    _isFinished = true;
                    _timerRemaining = 0;
                }
                break;
        }
    }

    private void RecordChainStep(
        int playerIndex,
        string kind,
        string text,
        List<DrawStroke> strokes,
        bool isTimeout)
    {
        var slot = _players[playerIndex];
        var book = GetAssignedBook(playerIndex, _stepIndex);

        book.Steps.Add(new BookStepState
        {
            StepIndex = _stepIndex,
            Kind = kind,
            AuthorId = slot.Id,
            AuthorName = slot.Name,
            Text = text,
            Strokes = strokes,
            IsTimeout = isTimeout
        });

        slot.HasSubmitted = true;
    }

    private void CheckAllSubmittedChain()
    {
        if (_players.All(p => p.HasSubmitted))
        {
            AdvanceChainStep();
        }
    }

    private void AdvanceChainStep()
    {
        _stepIndex++;
        if (_stepIndex >= _totalSteps)
        {
            _stepIndex = Math.Max(0, _totalSteps - 1);
            ResetPlayerRoundFlags();
            _showcaseBookIndex = 0;
            _showcaseStepIndex = 0;
            _phase = PhaseShowcase;
            _timerRemaining = 0;
            return;
        }

        ResetPlayerRoundFlags();
        if (_stepIndex % 2 == 1)
        {
            _phase = PhaseDraw;
            _timerRemaining = ChainDrawSeconds * _timerMultiplier;
        }
        else
        {
            _phase = PhaseCaption;
            _timerRemaining = ChainCaptionSeconds * _timerMultiplier;
        }
    }

    private void EnterChainVoting()
    {
        ResetPlayerRoundFlags();
        _chainVotesByVoter.Clear();
        _phase = PhaseVoting;
        _timerRemaining = ChainVotingSeconds * _timerMultiplier;
    }

    private void FinalizeChainVoting()
    {
        foreach (var b in _books)
        {
            b.Votes = 0;
        }

        foreach (var votedOwnerId in _chainVotesByVoter.Values)
        {
            var book = _books.FirstOrDefault(b => string.Equals(b.OwnerId, votedOwnerId, StringComparison.Ordinal));
            if (book is null) continue;
            book.Votes++;
        }

        foreach (var book in _books)
        {
            if (book.Votes <= 0) continue;

            if (_playerIndexById.TryGetValue(book.OwnerId, out var ownerIdx))
            {
                _players[ownerIdx].Score += 1000 * book.Votes;
                _players[ownerIdx].ChainBookVotes += book.Votes;
            }

            var uniqueDrawers = book.Steps
                .Where(s => s.Kind == StepKindDraw)
                .Select(s => s.AuthorId)
                .Distinct(StringComparer.Ordinal);

            foreach (var drawerId in uniqueDrawers)
            {
                if (_playerIndexById.TryGetValue(drawerId, out var drawerIdx))
                {
                    _players[drawerIdx].Score += 250 * book.Votes;
                }
            }

            var uniqueCaptioners = book.Steps
                .Where(s => s.Kind == StepKindCaption && !s.IsTimeout)
                .Select(s => s.AuthorId)
                .Distinct(StringComparer.Ordinal);

            foreach (var captionerId in uniqueCaptioners)
            {
                if (_playerIndexById.TryGetValue(captionerId, out var capIdx))
                {
                    _players[capIdx].CaptionBookVotes += book.Votes;
                }
            }
        }

        _phase = PhaseFinished;
        _isFinished = true;
        _timerRemaining = 0;
    }

    private void EnterBattleVoting()
    {
        var order = _players.ToList();
        Shuffle(order);

        _battleEntries = new List<BattleEntryState>(order.Count);
        for (var i = 0; i < order.Count; i++)
        {
            var player = order[i];
            var strokes = _battleDrafts.TryGetValue(player.Id, out var saved)
                ? saved
                : new List<DrawStroke>();

            _battleEntries.Add(new BattleEntryState
            {
                Id = $"sub_{i + 1}",
                AuthorId = player.Id,
                AuthorName = player.Name,
                Strokes = strokes
            });
        }

        _battleVotesByVoter.Clear();
        foreach (var p in _players)
        {
            p.HasVoted = false;
        }

        _phase = PhaseVoting;
        _timerRemaining = BattleVotingSeconds * _timerMultiplier;
    }

    private void FinalizeBattleVoting()
    {
        foreach (var entry in _battleEntries)
        {
            entry.BestVotes = 0;
            entry.CursedVotes = 0;
            entry.PointsEarned = 0;
        }

        var entryById = _battleEntries.ToDictionary(e => e.Id, StringComparer.Ordinal);
        foreach (var vote in _battleVotesByVoter.Values)
        {
            if (entryById.TryGetValue(vote.TargetId, out var bestEntry))
            {
                bestEntry.BestVotes++;
            }

            if (vote.CursedId is not null && entryById.TryGetValue(vote.CursedId, out var cursedEntry))
            {
                cursedEntry.CursedVotes++;
            }
        }

        foreach (var entry in _battleEntries)
        {
            var earned = entry.BestVotes * 1000 * _round + entry.CursedVotes * 500 * _round;
            entry.PointsEarned = earned;

            if (_playerIndexById.TryGetValue(entry.AuthorId, out var authorIdx))
            {
                var slot = _players[authorIdx];
                slot.Score += earned;
                slot.BattleBestVotes += entry.BestVotes;
                slot.BattleCursedVotes += entry.CursedVotes;
            }
        }

        _phase = PhaseReveal;
        _timerRemaining = BattleRevealSeconds;
    }

    // --- DTO Builders ---

    private List<PlayerSnapshotDto> BuildPlayersDto()
    {
        var list = new List<PlayerSnapshotDto>(_players.Count);
        foreach (var p in _players)
        {
            list.Add(new PlayerSnapshotDto
            {
                Id = p.Id,
                Name = p.Name,
                Avatar = p.Avatar,
                Color = p.Color,
                Score = p.Score,
                HasSubmitted = p.HasSubmitted,
                HasVoted = p.HasVoted
            });
        }
        return list;
    }

    private static ActiveBookDto BuildActiveBookDto(BookState book, int maxStepIdx)
    {
        var steps = new List<BookStepDto>();
        for (var i = 0; i < book.Steps.Count && i <= maxStepIdx; i++)
        {
            var s = book.Steps[i];
            steps.Add(new BookStepDto
            {
                StepIndex = s.StepIndex,
                Kind = s.Kind,
                AuthorId = s.AuthorId,
                AuthorName = s.AuthorName,
                Text = s.Text,
                Strokes = CloneStrokes(s.Strokes)
            });
        }

        return new ActiveBookDto
        {
            OwnerId = book.OwnerId,
            OwnerName = book.OwnerName,
            StepsUpToCurrent = steps
        };
    }

    private List<BattleAnonymousEntryDto> BuildAnonymousBattleEntries()
    {
        var list = new List<BattleAnonymousEntryDto>(_battleEntries.Count);
        foreach (var entry in _battleEntries)
        {
            list.Add(new BattleAnonymousEntryDto
            {
                Id = entry.Id,
                Strokes = CloneStrokes(entry.Strokes)
            });
        }
        return list;
    }

    private List<BattleRevealedEntryDto> BuildRevealedBattleEntries()
    {
        var list = new List<BattleRevealedEntryDto>(_battleEntries.Count);
        foreach (var entry in _battleEntries)
        {
            list.Add(new BattleRevealedEntryDto
            {
                Id = entry.Id,
                AuthorId = entry.AuthorId,
                AuthorName = entry.AuthorName,
                Strokes = CloneStrokes(entry.Strokes),
                BestVotes = entry.BestVotes,
                CursedVotes = entry.CursedVotes,
                PointsEarned = entry.PointsEarned
            });
        }
        return list;
    }

    // --- Utility helpers ---

    private BookState GetAssignedBook(int playerIndex, int stepIndex)
    {
        var idx = (playerIndex + stepIndex) % _books.Count;
        return _books[idx];
    }

    private List<string> LoadPromptSnapshot()
    {
        var source = _content.DrawPrompts;
        var list = new List<string>(source?.Count ?? 0);
        if (source is not null)
        {
            foreach (var item in source)
            {
                var text = SanitizeText(item?.Text, MaxTextLength);
                if (!string.IsNullOrWhiteSpace(text))
                {
                    list.Add(text);
                }
            }
        }
        return list;
    }

    private List<string> BuildShuffledPromptDeck(List<string> source)
    {
        var deck = source.Count > 0
            ? new List<string>(source)
            : new List<string>(FallbackPrompts);
        Shuffle(deck);
        return deck;
    }

    private string DrawNextPrompt()
    {
        if (_promptDeck.Count == 0)
        {
            _promptDeck = new List<string>(FallbackPrompts);
            Shuffle(_promptDeck);
            _promptCursor = 0;
        }

        if (_promptCursor >= _promptDeck.Count)
        {
            Shuffle(_promptDeck);
            _promptCursor = 0;
        }

        return _promptDeck[_promptCursor++];
    }

    private void Shuffle<T>(List<T> list)
    {
        for (var i = list.Count - 1; i > 0; i--)
        {
            var j = _rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
    }

    private static List<PlayerSlot> BuildPlayerSlots(IReadOnlyList<PartyPlayer> players)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var list = new List<PlayerSlot>(players.Count);
        foreach (var p in players)
        {
            if (p is null || string.IsNullOrWhiteSpace(p.Id) || !seen.Add(p.Id))
            {
                continue;
            }

            list.Add(new PlayerSlot
            {
                Id = p.Id,
                Name = string.IsNullOrWhiteSpace(p.Name) ? "Gracz" : p.Name,
                Avatar = string.IsNullOrWhiteSpace(p.Avatar) ? "💀" : p.Avatar,
                Color = string.IsNullOrWhiteSpace(p.Color) ? "#a855f7" : p.Color
            });
        }
        return list;
    }

    private static void TrackDrawingStats(PlayerSlot slot, List<DrawStroke> strokes, bool isTimeout)
    {
        var ptsCount = 0;
        foreach (var s in strokes)
        {
            ptsCount += s.Pts.Count;
        }

        slot.TotalStrokesDrawn += strokes.Count;
        slot.TotalPointsDrawn += ptsCount;
        if (isTimeout || ptsCount == 0)
        {
            slot.EmptyDrawings++;
        }
    }

    private double RoundedTimer() => Math.Max(0.0, Math.Round(_timerRemaining, 1));

    private static string GetStarterPrompt(BookState book)
    {
        var first = book.Steps.FirstOrDefault(s => s.Kind == StepKindPrompt);
        return first?.Text ?? "";
    }

    private static List<DrawStroke> GetFirstDrawingStrokes(BookState book)
    {
        var firstDraw = book.Steps.FirstOrDefault(s => s.Kind == StepKindDraw);
        return firstDraw?.Strokes ?? new List<DrawStroke>();
    }

    private static List<DrawStroke> CloneStrokes(List<DrawStroke> source)
    {
        var copy = new List<DrawStroke>(source.Count);
        foreach (var stroke in source)
        {
            copy.Add(stroke.Clone());
        }
        return copy;
    }

    private static bool TryParseStrokes(JsonElement payload, out List<DrawStroke> sanitized, out string? error)
    {
        sanitized = new List<DrawStroke>();
        error = null;

        if (!TryGetPropertyIgnoreCase(payload, "strokes", out var strokesEl) ||
            strokesEl.ValueKind != JsonValueKind.Array)
        {
            error = "Brak poprawnej tablicy kresek (strokes).";
            return false;
        }

        var remainingPoints = MaxTotalPoints;
        foreach (var strokeEl in strokesEl.EnumerateArray())
        {
            if (sanitized.Count >= MaxStrokes || remainingPoints <= 0)
            {
                break;
            }

            if (strokeEl.ValueKind != JsonValueKind.Object)
            {
                continue;
            }

            if (!TryGetPropertyIgnoreCase(strokeEl, "pts", out var ptsEl) ||
                ptsEl.ValueKind != JsonValueKind.Array)
            {
                continue;
            }

            var colorRaw = TryGetString(strokeEl, "color");
            var color = SanitizeColor(colorRaw);
            var width = SanitizeWidth(strokeEl);

            var pts = new List<double[]>();
            foreach (var ptEl in ptsEl.EnumerateArray())
            {
                if (remainingPoints <= 0)
                {
                    break;
                }

                if (ptEl.ValueKind != JsonValueKind.Array)
                {
                    continue;
                }

                var coords = ptEl.EnumerateArray();
                if (!coords.MoveNext() || !TryReadFiniteDouble(coords.Current, out var x))
                {
                    continue;
                }

                if (!coords.MoveNext() || !TryReadFiniteDouble(coords.Current, out var y))
                {
                    continue;
                }

                var cx = Math.Round(Math.Clamp(x, 0.0, 1.0), 4);
                var cy = Math.Round(Math.Clamp(y, 0.0, 1.0), 4);
                pts.Add([cx, cy]);
                remainingPoints--;
            }

            if (pts.Count == 0)
            {
                continue;
            }

            sanitized.Add(new DrawStroke
            {
                Color = color,
                Width = width,
                Pts = pts
            });
        }

        return true;
    }

    private static string SanitizeColor(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return DefaultStrokeColor;
        }

        var trimmed = raw.Trim();
        return SafeHexColorRegex.IsMatch(trimmed)
            ? trimmed.ToLowerInvariant()
            : DefaultStrokeColor;
    }

    private static double SanitizeWidth(JsonElement strokeEl)
    {
        if (!TryGetPropertyIgnoreCase(strokeEl, "width", out var widthEl) ||
            !TryReadFiniteDouble(widthEl, out var width))
        {
            return DefaultStrokeWidth;
        }

        return Math.Round(Math.Clamp(width, MinStrokeWidth, MaxStrokeWidth), 2);
    }

    private static bool TryReadFiniteDouble(JsonElement el, out double value)
    {
        value = 0;
        if (el.ValueKind != JsonValueKind.Number || !el.TryGetDouble(out var parsed) || !double.IsFinite(parsed))
        {
            return false;
        }

        value = parsed;
        return true;
    }

    private static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
    {
        value = default;
        if (obj.ValueKind != JsonValueKind.Object)
        {
            return false;
        }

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

        return false;
    }

    private static string? TryGetString(JsonElement obj, string name)
    {
        if (!TryGetPropertyIgnoreCase(obj, name, out var el) || el.ValueKind != JsonValueKind.String)
        {
            return null;
        }

        return el.GetString();
    }

    private static string SanitizeText(string? raw, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return "";
        }

        var sb = new StringBuilder(Math.Min(raw.Length, maxLength + 16));
        var prevSpace = false;
        foreach (var ch in raw.Trim())
        {
            if (char.IsControl(ch) || char.IsWhiteSpace(ch))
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

        var result = sb.ToString().Trim();
        return result.Length > maxLength ? result[..maxLength].TrimEnd() : result;
    }

    private static string TruncateText(string text, int maxLength)
    {
        if (text.Length <= maxLength)
        {
            return text;
        }

        return text[..Math.Max(0, maxLength - 1)].TrimEnd() + "…";
    }

    // --- Internal state models ---

    private sealed class PlayerSlot
    {
        public string Id { get; init; } = "";
        public string Name { get; init; } = "";
        public string Avatar { get; init; } = "💀";
        public string Color { get; init; } = "#a855f7";
        public int Score { get; set; }
        public bool HasSubmitted { get; set; }
        public bool HasVoted { get; set; }
        public string SuggestedPrompt { get; set; } = "";

        // Award stats
        public int TotalStrokesDrawn { get; set; }
        public int TotalPointsDrawn { get; set; }
        public int EmptyDrawings { get; set; }
        public int Timeouts { get; set; }
        public int ChainBookVotes { get; set; }
        public int BattleBestVotes { get; set; }
        public int BattleCursedVotes { get; set; }
        public int CaptionsWritten { get; set; }
        public int CaptionBookVotes { get; set; }
        public int LongestCaptionChars { get; set; }
    }

    private sealed class BookState
    {
        public string OwnerId { get; init; } = "";
        public string OwnerName { get; init; } = "";
        public List<BookStepState> Steps { get; } = new();
        public int Votes { get; set; }
    }

    private sealed class BookStepState
    {
        public int StepIndex { get; init; }
        public string Kind { get; init; } = "";
        public string AuthorId { get; init; } = "";
        public string AuthorName { get; init; } = "";
        public string Text { get; init; } = "";
        public List<DrawStroke> Strokes { get; init; } = new();
        public bool IsTimeout { get; init; }
    }

    private sealed class BattleEntryState
    {
        public string Id { get; init; } = "";
        public string AuthorId { get; init; } = "";
        public string AuthorName { get; init; } = "";
        public List<DrawStroke> Strokes { get; init; } = new();
        public int BestVotes { get; set; }
        public int CursedVotes { get; set; }
        public int PointsEarned { get; set; }
    }

    private sealed record BattleVoteState(string TargetId, string? CursedId);

    // --- Serialized DTOs (strict camelCase) ---

    private sealed class PlayerSnapshotDto
    {
        [JsonPropertyName("id")]
        public string Id { get; init; } = "";

        [JsonPropertyName("name")]
        public string Name { get; init; } = "";

        [JsonPropertyName("avatar")]
        public string Avatar { get; init; } = "";

        [JsonPropertyName("color")]
        public string Color { get; init; } = "";

        [JsonPropertyName("score")]
        public int Score { get; init; }

        [JsonPropertyName("hasSubmitted")]
        public bool HasSubmitted { get; init; }

        [JsonPropertyName("hasVoted")]
        public bool HasVoted { get; init; }
    }

    private sealed class BookStepDto
    {
        [JsonPropertyName("stepIndex")]
        public int StepIndex { get; init; }

        [JsonPropertyName("kind")]
        public string Kind { get; init; } = "";

        [JsonPropertyName("authorId")]
        public string AuthorId { get; init; } = "";

        [JsonPropertyName("authorName")]
        public string AuthorName { get; init; } = "";

        [JsonPropertyName("text")]
        public string Text { get; init; } = "";

        [JsonPropertyName("strokes")]
        public List<DrawStroke> Strokes { get; init; } = new();
    }

    private sealed class ActiveBookDto
    {
        [JsonPropertyName("ownerId")]
        public string OwnerId { get; init; } = "";

        [JsonPropertyName("ownerName")]
        public string OwnerName { get; init; } = "";

        [JsonPropertyName("stepsUpToCurrent")]
        public List<BookStepDto> StepsUpToCurrent { get; init; } = new();
    }

    private sealed class BookSummaryDto
    {
        [JsonPropertyName("ownerId")]
        public string OwnerId { get; init; } = "";

        [JsonPropertyName("ownerName")]
        public string OwnerName { get; init; } = "";

        [JsonPropertyName("starterPrompt")]
        public string StarterPrompt { get; init; } = "";

        [JsonPropertyName("votes")]
        public int Votes { get; init; }

        [JsonPropertyName("previewStrokes")]
        public List<DrawStroke> PreviewStrokes { get; init; } = new();
    }

    private sealed class ChainTvStateDto
    {
        [JsonPropertyName("mode")]
        public string Mode { get; init; } = "";

        [JsonPropertyName("phase")]
        public string Phase { get; init; } = "";

        [JsonPropertyName("timerRemaining")]
        public double TimerRemaining { get; init; }

        [JsonPropertyName("players")]
        public List<PlayerSnapshotDto> Players { get; init; } = new();

        [JsonPropertyName("stepIndex")]
        public int StepIndex { get; init; }

        [JsonPropertyName("totalSteps")]
        public int TotalSteps { get; init; }

        [JsonPropertyName("round")]
        public int Round { get; init; }

        [JsonPropertyName("totalRounds")]
        public int TotalRounds { get; init; }

        [JsonPropertyName("currentPrompt")]
        public string? CurrentPrompt { get; init; }

        [JsonPropertyName("showcaseBookIndex")]
        public int ShowcaseBookIndex { get; init; }

        [JsonPropertyName("showcaseStepIndex")]
        public int ShowcaseStepIndex { get; init; }

        [JsonPropertyName("totalBooks")]
        public int TotalBooks { get; init; }

        [JsonPropertyName("activeBook")]
        public ActiveBookDto? ActiveBook { get; init; }

        [JsonPropertyName("booksSummary")]
        public List<BookSummaryDto> BooksSummary { get; init; } = new();
    }

    private sealed class BattleAnonymousEntryDto
    {
        [JsonPropertyName("id")]
        public string Id { get; init; } = "";

        [JsonPropertyName("strokes")]
        public List<DrawStroke> Strokes { get; init; } = new();
    }

    private sealed class BattleRevealedEntryDto
    {
        [JsonPropertyName("id")]
        public string Id { get; init; } = "";

        [JsonPropertyName("authorId")]
        public string AuthorId { get; init; } = "";

        [JsonPropertyName("authorName")]
        public string AuthorName { get; init; } = "";

        [JsonPropertyName("strokes")]
        public List<DrawStroke> Strokes { get; init; } = new();

        [JsonPropertyName("bestVotes")]
        public int BestVotes { get; init; }

        [JsonPropertyName("cursedVotes")]
        public int CursedVotes { get; init; }

        [JsonPropertyName("pointsEarned")]
        public int PointsEarned { get; init; }
    }

    private sealed class BattleTvStateDto
    {
        [JsonPropertyName("mode")]
        public string Mode { get; init; } = "";

        [JsonPropertyName("phase")]
        public string Phase { get; init; } = "";

        [JsonPropertyName("timerRemaining")]
        public double TimerRemaining { get; init; }

        [JsonPropertyName("players")]
        public List<PlayerSnapshotDto> Players { get; init; } = new();

        [JsonPropertyName("stepIndex")]
        public int StepIndex { get; init; }

        [JsonPropertyName("totalSteps")]
        public int TotalSteps { get; init; }

        [JsonPropertyName("round")]
        public int Round { get; init; }

        [JsonPropertyName("totalRounds")]
        public int TotalRounds { get; init; }

        [JsonPropertyName("currentPrompt")]
        public string? CurrentPrompt { get; init; }

        [JsonPropertyName("entries")]
        public object Entries { get; init; } = Array.Empty<object>();
    }

    private sealed class VoteOptionDto
    {
        [JsonPropertyName("id")]
        public string Id { get; init; } = "";

        [JsonPropertyName("label")]
        public string Label { get; init; } = "";

        [JsonPropertyName("isMine")]
        public bool IsMine { get; init; }

        [JsonPropertyName("strokes")]
        public List<DrawStroke> Strokes { get; init; } = new();
    }

    private sealed class PlayerStateDto
    {
        [JsonPropertyName("mode")]
        public string Mode { get; init; } = "";

        [JsonPropertyName("phase")]
        public string Phase { get; init; } = "";

        [JsonPropertyName("timerRemaining")]
        public double TimerRemaining { get; init; }

        [JsonPropertyName("players")]
        public List<PlayerSnapshotDto> Players { get; init; } = new();

        [JsonPropertyName("stepIndex")]
        public int StepIndex { get; init; }

        [JsonPropertyName("totalSteps")]
        public int TotalSteps { get; init; }

        [JsonPropertyName("round")]
        public int Round { get; init; }

        [JsonPropertyName("totalRounds")]
        public int TotalRounds { get; init; }

        [JsonPropertyName("currentPrompt")]
        public string? CurrentPrompt { get; init; }

        [JsonPropertyName("myPlayerId")]
        public string MyPlayerId { get; init; } = "";

        [JsonPropertyName("hasSubmitted")]
        public bool HasSubmitted { get; init; }

        [JsonPropertyName("hasVoted")]
        public bool HasVoted { get; init; }

        [JsonPropertyName("myScore")]
        public int MyScore { get; init; }

        [JsonPropertyName("suggestedPrompt")]
        public string? SuggestedPrompt { get; init; }

        [JsonPropertyName("taskText")]
        public string? TaskText { get; init; }

        [JsonPropertyName("taskStrokes")]
        public List<DrawStroke>? TaskStrokes { get; init; }

        [JsonPropertyName("voteOptions")]
        public List<VoteOptionDto> VoteOptions { get; init; } = new();

        [JsonPropertyName("myVoteTargetId")]
        public string? MyVoteTargetId { get; init; }

        [JsonPropertyName("myCursedId")]
        public string? MyCursedId { get; init; }
    }
}
