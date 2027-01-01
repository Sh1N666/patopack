using Karty.Models;

namespace Karty.Services;

public sealed class GameEngine
{
    private const string RandoId = "rando-bot";
    private const string RandoName = "Rando Cardrissian";
    private const string BlankCardPlaceholderText = "[Pusta karta — wpisz własny]";
    private const string EmptyBlankFallback = "(pusta odpowiedź)";
    private const int MaxBlankTextLength = 140;
    private const int MaxPlayerNameLength = 24;

    private readonly object _sync = new();
    private readonly Random _rng;
    private readonly string _roomCode;

    private List<BlackCard> _allBlackCards = new();
    private List<WhiteCard> _allWhiteCards = new();
    private List<CardPack> _availablePacks = new();

    private List<BlackCard> _blackDrawPile = new();
    private List<WhiteCard> _whiteDrawPile = new();
    private int _blackReshuffleCount;
    private int _whiteReshuffleCount;

    private readonly HashSet<string> _blackCardsSeen = new(StringComparer.Ordinal);
    private readonly HashSet<string> _whiteCardsSeen = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _blackCardDrawCounts = new(StringComparer.Ordinal);
    private readonly Dictionary<string, int> _whiteCardDrawCounts = new(StringComparer.Ordinal);

    private RoomSettings _settings;
    private GamePhase _phase = GamePhase.Lobby;
    private int _roundNumber;
    private int _timerRemaining;

    private readonly List<PlayerState> _players = new();
    private int _czarIndex;
    private string? _currentCzarId;

    private BlackCard? _currentBlackCard;
    private readonly List<SubmittedPlay> _currentSubmissions = new();
    private readonly Dictionary<string, List<string>> _submittedCardIdsByPlayer = new(StringComparer.Ordinal);

    private RoundWinnerDto? _roundWinner;
    private GameWinnerDto? _gameWinner;
    private string? _winnerPlayerId;
    private readonly List<RoundHistoryItem> _roundHistory = new();

    public GameEngine(
        string roomCode,
        IReadOnlyList<BlackCard> blackCards,
        IReadOnlyList<WhiteCard> whiteCards,
        RoomSettings? settings = null,
        Random? rng = null)
    {
        _roomCode = roomCode;
        _rng = rng ?? new Random();
        _settings = SanitizeSettings(settings ?? new RoomSettings());

        SetDeckUnlocked(blackCards, whiteCards);
    }

    public string RoomCode => _roomCode;

    public GamePhase Phase
    {
        get { lock (_sync) return _phase; }
    }

    public int RoundNumber
    {
        get { lock (_sync) return _roundNumber; }
    }

    public int TimerRemaining
    {
        get { lock (_sync) return _timerRemaining; }
    }

    public RoomSettings Settings
    {
        get { lock (_sync) return _settings.Clone(); }
    }

    public IReadOnlyList<PlayerState> Players
    {
        get { lock (_sync) return _players.Select(ClonePlayer).ToList(); }
    }

    public BlackCard? CurrentBlackCard
    {
        get { lock (_sync) return _currentBlackCard is null ? null : CloneBlack(_currentBlackCard); }
    }

    public IReadOnlyList<SubmittedPlay> CurrentSubmissions
    {
        get { lock (_sync) return _currentSubmissions.Select(CloneSubmission).ToList(); }
    }

    public string? CurrentCzarId
    {
        get { lock (_sync) return _currentCzarId; }
    }

    public string? WinnerPlayerId
    {
        get { lock (_sync) return _winnerPlayerId; }
    }

    public int BlackDrawPileCount
    {
        get { lock (_sync) return _blackDrawPile.Count; }
    }

    public int WhiteDrawPileCount
    {
        get { lock (_sync) return _whiteDrawPile.Count; }
    }

    public int BlackReshuffleCount
    {
        get { lock (_sync) return _blackReshuffleCount; }
    }

    public int WhiteReshuffleCount
    {
        get { lock (_sync) return _whiteReshuffleCount; }
    }

    public IReadOnlyList<RoundHistoryItem> RoundHistory
    {
        get { lock (_sync) return _roundHistory.Select(CloneHistory).ToList(); }
    }

    public IReadOnlySet<string> BlackCardsSeen
    {
        get { lock (_sync) return new HashSet<string>(_blackCardsSeen, StringComparer.Ordinal); }
    }

    public IReadOnlySet<string> WhiteCardsSeen
    {
        get { lock (_sync) return new HashSet<string>(_whiteCardsSeen, StringComparer.Ordinal); }
    }

    public IReadOnlyDictionary<string, int> WhiteCardDrawCounts
    {
        get { lock (_sync) return new Dictionary<string, int>(_whiteCardDrawCounts, StringComparer.Ordinal); }
    }

    public IReadOnlyDictionary<string, int> BlackCardDrawCounts
    {
        get { lock (_sync) return new Dictionary<string, int>(_blackCardDrawCounts, StringComparer.Ordinal); }
    }

    public void SetDeck(IReadOnlyList<BlackCard> blackCards, IReadOnlyList<WhiteCard> whiteCards)
    {
        lock (_sync)
        {
            SetDeckUnlocked(blackCards, whiteCards);
        }
    }

    public void SetAvailablePacks(IReadOnlyList<CardPack> packs)
    {
        lock (_sync)
        {
            _availablePacks = packs is null
                ? new List<CardPack>()
                : packs.Select(ClonePack).ToList();
        }
    }

    public PlayerState AddPlayer(string name, string? token = null, bool isHost = false)
    {
        lock (_sync)
        {
            if (!string.IsNullOrWhiteSpace(token))
            {
                var trimmedToken = token.Trim();
                var existing = _players.FirstOrDefault(p => !p.IsBot && p.Token == trimmedToken);
                if (existing is not null)
                {
                    existing.IsConnected = true;
                    existing.IsAfk = false;
                    return ClonePlayer(existing);
                }
            }

            var cleanName = string.IsNullOrWhiteSpace(name) ? "Gracz" : name.Trim();
            if (cleanName.Length > MaxPlayerNameLength)
                cleanName = cleanName[..MaxPlayerNameLength].TrimEnd();

            var player = new PlayerState
            {
                Id = "p-" + Guid.NewGuid().ToString("N")[..8],
                Token = string.IsNullOrWhiteSpace(token) ? Guid.NewGuid().ToString("N") : token.Trim(),
                Name = cleanName,
                Score = 0,
                IsHost = isHost,
                IsBot = false,
                IsConnected = true,
                IsAfk = false,
                MulligansUsed = 0,
                Hand = new List<HandCard>(),
                BlankCardsGiven = 0
            };

            _players.Add(player);

            if (_phase is GamePhase.Playing or GamePhase.Judging or GamePhase.RoundResult)
            {
                TopUpPlayerHandUnlocked(player, giveBonusForPick3: _phase == GamePhase.Playing && _currentBlackCard?.Pick == 3);
            }

            return ClonePlayer(player);
        }
    }

    public bool RemovePlayer(string playerId)
    {
        lock (_sync)
        {
            return RemovePlayerUnlocked(playerId);
        }
    }

    public PlayerState? ReconnectPlayer(string token)
    {
        if (string.IsNullOrWhiteSpace(token))
            return null;

        lock (_sync)
        {
            var player = _players.FirstOrDefault(p => !p.IsBot && p.Token == token.Trim());
            if (player is null)
                return null;

            player.IsConnected = true;
            player.IsAfk = false;
            return ClonePlayer(player);
        }
    }

    public void SetPlayerConnected(string playerId, bool connected)
    {
        lock (_sync)
        {
            var player = _players.FirstOrDefault(p => p.Id == playerId);
            if (player is null || player.IsBot)
                return;

            player.IsConnected = connected;
            if (connected)
                player.IsAfk = false;
        }
    }

    public bool UpdateSettings(RoomSettings settings)
    {
        if (settings is null)
            return false;

        lock (_sync)
        {
            if (_phase != GamePhase.Lobby)
                return false;

            _settings = SanitizeSettings(settings);
            return true;
        }
    }

    public (bool Ok, string? Error) StartGame()
    {
        lock (_sync)
        {
            if (_phase == GamePhase.GameOver)
                return (false, "Gra już się zakończyła. Zrestartuj pokój, aby zagrać ponownie.");

            if (_phase != GamePhase.Lobby)
                return (false, "Gra już trwa.");

            var humans = GetHumanPlayersUnlocked();
            if (humans.Count < 2)
                return (false, "Potrzeba co najmniej 2 graczy, aby rozpocząć grę.");

            if (_allBlackCards.Count == 0)
                return (false, "Brak czarnych kart w wybranych paczkach.");

            if (_allWhiteCards.Count < 3)
                return (false, "Za mało białych kart w wybranych paczkach.");

            ResetGameDataUnlocked();

            foreach (var p in humans)
            {
                p.Score = 0;
                p.MulligansUsed = 0;
                p.IsAfk = false;
                p.Hand.Clear();
                p.BlankCardsGiven = 0;
            }

            if (_settings.EnableRando)
            {
                _players.Add(new PlayerState
                {
                    Id = RandoId,
                    Token = "",
                    Name = RandoName,
                    Score = 0,
                    IsHost = false,
                    IsBot = true,
                    IsConnected = true,
                    IsAfk = false
                });
            }

            _blackDrawPile = _allBlackCards.Select(CloneBlack).ToList();
            Shuffle(_blackDrawPile);

            _whiteDrawPile = _allWhiteCards.Select(CloneWhite).ToList();
            Shuffle(_whiteDrawPile);

            _czarIndex = _rng.Next(humans.Count);
            _currentCzarId = IsDemocraticMode() ? null : humans[_czarIndex].Id;

            return StartNewRoundUnlocked(isFirstRound: true);
        }
    }

    public (bool Ok, string? Error) SubmitPlay(
        string playerId,
        IReadOnlyList<string> cardIds,
        IReadOnlyDictionary<string, string>? blankTexts = null)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Playing)
                return (false, "Nie można teraz zagrywać kart.");

            var player = _players.FirstOrDefault(p => p.Id == playerId);
            if (player is null || player.IsBot)
                return (false, "Nieprawidłowy gracz.");

            if (!IsDemocraticMode() && playerId == _currentCzarId)
                return (false, "Car kart nie zagrywa kart w tej rundzie.");

            if (_submittedCardIdsByPlayer.ContainsKey(playerId))
                return (false, "Już zagrałeś karty w tej rundzie.");

            var requiredPick = _currentBlackCard?.Pick ?? 1;
            if (cardIds is null || cardIds.Count != requiredPick)
                return (false, $"Musisz wybrać dokładnie {requiredPick} kart(y).");

            var uniqueIds = new HashSet<string>(cardIds, StringComparer.Ordinal);
            if (uniqueIds.Count != cardIds.Count)
                return (false, "Nie możesz zagrać tej samej karty dwa razy.");

            var playedItems = new List<SubmittedCardItem>(requiredPick);
            var playedCards = new List<HandCard>(requiredPick);

            foreach (var cardId in cardIds)
            {
                var handCard = player.Hand.FirstOrDefault(c => c.Id == cardId);
                if (handCard is null)
                    return (false, "Wybrana karta nie znajduje się na Twojej ręce.");

                playedCards.Add(handCard);

                if (handCard.IsBlank)
                {
                    var raw = blankTexts is not null && blankTexts.TryGetValue(cardId, out var val) ? val : "";
                    var clean = (raw ?? "").Trim();
                    if (clean.Length > MaxBlankTextLength)
                        clean = clean[..MaxBlankTextLength].TrimEnd();
                    if (string.IsNullOrWhiteSpace(clean))
                        clean = EmptyBlankFallback;

                    playedItems.Add(new SubmittedCardItem
                    {
                        Text = clean,
                        IsBlank = true,
                        Spice = "neutral",
                        Pack = "custom"
                    });
                }
                else
                {
                    playedItems.Add(new SubmittedCardItem
                    {
                        Text = handCard.Text,
                        IsBlank = false,
                        Spice = handCard.Spice,
                        Pack = handCard.Pack
                    });
                }
            }

            var playedIdSet = new HashSet<string>(playedCards.Select(c => c.Id), StringComparer.Ordinal);
            player.Hand.RemoveAll(c => playedIdSet.Contains(c.Id));
            player.IsAfk = false;

            _submittedCardIdsByPlayer[playerId] = cardIds.ToList();
            _currentSubmissions.Add(new SubmittedPlay
            {
                Id = NewSubmissionId(),
                PlayerId = playerId,
                PlayerName = player.Name,
                IsRando = false,
                Cards = playedItems,
                Revealed = false,
                IsWinner = false
            });

            var requiredSubmitters = GetRequiredSubmittersUnlocked();
            if (requiredSubmitters.All(p => _submittedCardIdsByPlayer.ContainsKey(p.Id)))
            {
                EnterJudgingPhaseUnlocked();
            }

            return (true, null);
        }
    }

    public (bool Ok, string? Error) Mulligan(string playerId)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Playing)
                return (false, "Wymiana kart możliwa tylko podczas zagrywania.");

            var player = _players.FirstOrDefault(p => p.Id == playerId);
            if (player is null || player.IsBot)
                return (false, "Nieprawidłowy gracz.");

            if (!IsDemocraticMode() && playerId == _currentCzarId)
                return (false, "Car kart nie może wymienić ręki w tej rundzie.");

            if (_submittedCardIdsByPlayer.ContainsKey(playerId))
                return (false, "Nie możesz wymienić kart po zagraniu.");

            var mode = _settings.MulliganMode;
            if (mode == "off")
                return (false, "Wymiana kart jest wyłączona.");

            if (mode == "free_once" && player.MulligansUsed >= 1)
                return (false, "Wykorzystałeś już darmową wymianę kart.");

            if (mode == "cost_point" && player.Score < 1)
                return (false, "Potrzebujesz co najmniej 1 punktu, aby wymienić karty.");

            var nonBlanks = player.Hand.Where(c => !c.IsBlank).ToList();
            if (nonBlanks.Count == 0)
                return (false, "Nie masz kart do wymiany.");

            var oldIds = new HashSet<string>(nonBlanks.Select(c => c.Id), StringComparer.Ordinal);
            var keptBlanks = player.Hand.Where(c => c.IsBlank).ToList();
            player.Hand = keptBlanks;

            int drawnCount = 0;
            for (int i = 0; i < nonBlanks.Count; i++)
            {
                var next = DrawWhiteCardUnlocked(extraExcludedIds: oldIds);
                if (next is null)
                    break;

                player.Hand.Add(ToHandCard(next));
                drawnCount++;
            }

            if (drawnCount == 0)
            {
                player.Hand.AddRange(nonBlanks);
                return (false, "Brak innych kart w talii do wymiany.");
            }

            // If deck ran out while excluding old hand cards, return the remaining originals
            // so the player never ends up short on cards or with duplicates.
            if (drawnCount < nonBlanks.Count)
            {
                var missing = nonBlanks.Count - drawnCount;
                for (int i = 0; i < missing; i++)
                    player.Hand.Add(nonBlanks[i]);
            }

            player.MulligansUsed++;
            player.IsAfk = false;

            if (mode == "cost_point")
                player.Score -= 1;

            return (true, null);
        }
    }

    public (bool Ok, string? Error) RevealNext(string actorId, bool allowHostOverride = false)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Judging)
                return (false, "Odsłanianie kart możliwe tylko podczas oceniania.");

            if (!CanRevealUnlocked(actorId, allowHostOverride))
                return (false, "Tylko Car kart może odsłaniać zgłoszenia.");

            var next = _currentSubmissions.FirstOrDefault(s => !s.Revealed);
            if (next is null)
                return (false, "Wszystkie karty są już odsłonięte.");

            next.Revealed = true;
            return (true, null);
        }
    }

    public (bool Ok, string? Error) RevealAll(string actorId, bool allowHostOverride = false)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Judging)
                return (false, "Odsłanianie kart możliwe tylko podczas oceniania.");

            if (!CanRevealUnlocked(actorId, allowHostOverride))
                return (false, "Tylko Car kart może odsłaniać zgłoszenia.");

            foreach (var submission in _currentSubmissions)
                submission.Revealed = true;

            return (true, null);
        }
    }

    public (bool Ok, string? Error) PickWinner(string actorId, string submissionId, bool allowHostOverride = false)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Judging)
                return (false, "Wybór zwycięzcy możliwy tylko podczas oceniania.");

            if (IsDemocraticMode() && !allowHostOverride)
                return (false, "W trybie demokratycznym zwycięzcę wybiera głosowanie.");

            if (!IsDemocraticMode() && actorId != _currentCzarId && !allowHostOverride)
                return (false, "Tylko Car kart może wybrać zwycięzcę.");

            var submission = _currentSubmissions.FirstOrDefault(s => s.Id == submissionId);
            if (submission is null)
                return (false, "Nie znaleziono zgłoszenia.");

            if (submission.PlayerId == actorId && !allowHostOverride && _currentSubmissions.Count > 1)
                return (false, "Nie możesz wybrać własnego zgłoszenia.");

            FinalizeRoundWinnerUnlocked(submission);
            return (true, null);
        }
    }

    public (bool Ok, string? Error) CastVote(string playerId, string submissionId)
    {
        lock (_sync)
        {
            if (_phase != GamePhase.Judging)
                return (false, "Głosowanie możliwe tylko podczas oceniania.");

            if (!IsDemocraticMode())
                return (false, "Głosowanie dostępne tylko w trybie demokratycznym.");

            var voter = _players.FirstOrDefault(p => p.Id == playerId);
            if (voter is null || voter.IsBot)
                return (false, "Nieprawidłowy gracz.");

            var submission = _currentSubmissions.FirstOrDefault(s => s.Id == submissionId);
            if (submission is null)
                return (false, "Nie znaleziono zgłoszenia.");

            if (submission.PlayerId == playerId)
                return (false, "Nie możesz głosować na własne zgłoszenie.");

            foreach (var sub in _currentSubmissions)
                sub.Votes.Remove(playerId);

            submission.Votes.Add(playerId);
            voter.IsAfk = false;

            var eligibleVoters = GetEligibleVotersUnlocked();
            if (eligibleVoters.Count == 0 ||
                eligibleVoters.All(v => _currentSubmissions.Any(s => s.Votes.Contains(v.Id))))
            {
                ResolveDemocraticWinnerUnlocked();
            }

            return (true, null);
        }
    }

    public (bool Ok, string? Error) NextRound()
    {
        lock (_sync)
        {
            if (_phase == GamePhase.GameOver)
                return (false, "Gra już się zakończyła.");

            if (_phase != GamePhase.RoundResult)
                return (false, "Nie można przejść do kolejnej rundy z obecnej fazy.");

            if (GetHumanPlayersUnlocked().Count == 0)
            {
                _phase = GamePhase.GameOver;
                _timerRemaining = 0;
                return (false, "Brak graczy w pokoju.");
            }

            return StartNewRoundUnlocked(isFirstRound: false);
        }
    }

    public (bool Ok, string? Error) RestartGame()
    {
        lock (_sync)
        {
            ResetGameDataUnlocked();

            foreach (var p in _players)
            {
                p.Score = 0;
                p.MulligansUsed = 0;
                p.IsAfk = false;
                p.Hand.Clear();
                p.BlankCardsGiven = 0;
            }

            _blackDrawPile = _allBlackCards.Select(CloneBlack).ToList();
            Shuffle(_blackDrawPile);

            _whiteDrawPile = _allWhiteCards.Select(CloneWhite).ToList();
            Shuffle(_whiteDrawPile);

            _phase = GamePhase.Lobby;
            return (true, null);
        }
    }

    public (bool Ok, string? Error) KickPlayer(string playerId)
    {
        lock (_sync)
        {
            if (playerId == RandoId)
                return (false, "Nie można wyrzucić bota Rando — wyłącz go w ustawieniach.");

            return RemovePlayerUnlocked(playerId)
                ? (true, null)
                : (false, "Nie znaleziono gracza.");
        }
    }

    public (bool Ok, string? Error) SkipWaiting()
    {
        lock (_sync)
        {
            switch (_phase)
            {
                case GamePhase.Playing:
                    EnsureSubmissionsOrAdvanceUnlocked();
                    return (true, null);

                case GamePhase.Judging:
                    ResolveJudgingByFallbackUnlocked();
                    return (true, null);

                case GamePhase.RoundResult:
                    if (GetHumanPlayersUnlocked().Count == 0)
                    {
                        _phase = GamePhase.GameOver;
                        _timerRemaining = 0;
                        return (true, null);
                    }
                    return StartNewRoundUnlocked(isFirstRound: false);

                default:
                    return (false, "Brak oczekiwania do pominięcia.");
            }
        }
    }

    public (bool Ok, string? Action) HandleTimeout()
    {
        lock (_sync)
        {
            switch (_phase)
            {
                case GamePhase.Playing:
                {
                    foreach (var p in GetRequiredSubmittersUnlocked())
                    {
                        if (!_submittedCardIdsByPlayer.ContainsKey(p.Id))
                            p.IsAfk = true;
                    }

                    var hadSubmissions = _currentSubmissions.Count > 0;
                    var progressed = EnsureSubmissionsOrAdvanceUnlocked();
                    return progressed
                        ? (true, hadSubmissions || _phase == GamePhase.Judging ? "timeout_to_judging" : "timeout_skip_round")
                        : (false, null);
                }

                case GamePhase.Judging:
                {
                    if (IsDemocraticMode())
                    {
                        ResolveDemocraticWinnerUnlocked();
                        return (true, "timeout_democratic_pick");
                    }

                    if (_currentCzarId is not null)
                    {
                        var czar = _players.FirstOrDefault(p => p.Id == _currentCzarId);
                        if (czar is not null)
                            czar.IsAfk = true;
                    }

                    if (_currentSubmissions.Count == 0)
                    {
                        SkipEmptyRoundUnlocked();
                        return (true, "timeout_skip_round");
                    }

                    var winner = _currentSubmissions[_rng.Next(_currentSubmissions.Count)];
                    FinalizeRoundWinnerUnlocked(winner);
                    return (true, "timeout_random_winner");
                }

                case GamePhase.RoundResult:
                {
                    if (GetHumanPlayersUnlocked().Count == 0)
                    {
                        _phase = GamePhase.GameOver;
                        _timerRemaining = 0;
                        return (true, "timeout_game_over");
                    }

                    var (ok, _) = StartNewRoundUnlocked(isFirstRound: false);
                    return ok ? (true, "timeout_next_round") : (false, null);
                }

                default:
                    return (false, null);
            }
        }
    }

    public bool TickSecond()
    {
        lock (_sync)
        {
            if (_phase is GamePhase.Lobby or GamePhase.GameOver)
                return false;

            if (_timerRemaining <= 0)
                return false;

            _timerRemaining--;
            return _timerRemaining == 0;
        }
    }

    public RoomSnapshotDto GetSnapshot(string? viewerToken, bool isTvViewer = false)
    {
        lock (_sync)
        {
            PlayerState? viewer = !isTvViewer && !string.IsNullOrWhiteSpace(viewerToken)
                ? _players.FirstOrDefault(p => !p.IsBot && p.Token == viewerToken.Trim())
                : null;

            bool revealIdentities = _phase is GamePhase.RoundResult or GamePhase.GameOver;
            bool showSubmissions = _phase is GamePhase.Judging or GamePhase.RoundResult or GamePhase.GameOver;

            var submissions = showSubmissions
                ? _currentSubmissions.Select(s =>
                {
                    bool showCards = revealIdentities || s.Revealed;
                    return new SubmissionDto
                    {
                        Id = s.Id,
                        Cards = showCards
                            ? s.Cards.Select(c => new SubmissionCardDto { Text = c.Text, IsBlank = c.IsBlank }).ToList()
                            : new List<SubmissionCardDto>(),
                        Revealed = s.Revealed,
                        VoteCount = revealIdentities || IsDemocraticMode() ? s.Votes.Count : 0,
                        IsWinner = s.IsWinner,
                        PlayerId = revealIdentities ? s.PlayerId : null,
                        PlayerName = revealIdentities ? s.PlayerName : null
                    };
                }).ToList()
                : new List<SubmissionDto>();

            var mySubmittedIds = viewer is not null && _submittedCardIdsByPlayer.TryGetValue(viewer.Id, out var ids)
                ? new List<string>(ids)
                : new List<string>();

            var myVoteSubmissionId = viewer is not null
                ? _currentSubmissions.FirstOrDefault(s => s.Votes.Contains(viewer.Id))?.Id
                : null;

            return new RoomSnapshotDto
            {
                RoomCode = _roomCode,
                Phase = _phase,
                RoundNumber = _roundNumber,
                TimerRemaining = _timerRemaining,
                Settings = _settings.Clone(),
                IsHost = viewer?.IsHost == true,
                IsTvViewer = isTvViewer,
                MyPlayerId = viewer?.Id,
                CurrentCzarId = _currentCzarId,
                Players = _players.Select(p => new PlayerDto
                {
                    Id = p.Id,
                    Name = p.Name,
                    Score = p.Score,
                    IsHost = p.IsHost,
                    IsBot = p.IsBot,
                    IsCzar = p.Id == _currentCzarId,
                    IsConnected = p.IsConnected,
                    HasSubmitted = _submittedCardIdsByPlayer.ContainsKey(p.Id),
                    HasVoted = _currentSubmissions.Any(s => s.Votes.Contains(p.Id)),
                    MulligansUsed = p.MulligansUsed,
                    IsAfk = p.IsAfk
                }).ToList(),
                CurrentBlackCard = _currentBlackCard is null ? null : new BlackCardDto
                {
                    Id = _currentBlackCard.Id,
                    Text = _currentBlackCard.Text,
                    Pick = _currentBlackCard.Pick,
                    Spice = _currentBlackCard.Spice,
                    Pack = _currentBlackCard.Pack,
                    SlotType = _currentBlackCard.SlotType
                },
                MyHand = viewer is null ? new List<HandCard>() : viewer.Hand.Select(CloneHandCard).ToList(),
                MySubmittedCardIds = mySubmittedIds,
                Submissions = submissions,
                RoundWinner = revealIdentities && _roundWinner is not null ? CloneRoundWinner(_roundWinner) : null,
                GameWinner = _phase == GamePhase.GameOver && _gameWinner is not null ? CloneGameWinner(_gameWinner) : null,
                RoundHistory = _roundHistory.Select(CloneHistory).ToList(),
                BlackRemaining = _blackDrawPile.Count,
                WhiteRemaining = _whiteDrawPile.Count,
                BlackReshuffles = _blackReshuffleCount,
                WhiteReshuffles = _whiteReshuffleCount,
                Packs = _availablePacks.Select(ClonePack).ToList(),
                MyVotesSubmissionId = myVoteSubmissionId,
                AllRevealed = _currentSubmissions.Count > 0 && _currentSubmissions.All(s => s.Revealed)
            };
        }
    }

    private void SetDeckUnlocked(IReadOnlyList<BlackCard> blackCards, IReadOnlyList<WhiteCard> whiteCards)
    {
        _allBlackCards = DeduplicateBlack(blackCards ?? Array.Empty<BlackCard>());
        _allWhiteCards = DeduplicateWhite(whiteCards ?? Array.Empty<WhiteCard>());

        if (_phase is GamePhase.Lobby or GamePhase.GameOver)
        {
            _blackDrawPile = _allBlackCards.Select(CloneBlack).ToList();
            Shuffle(_blackDrawPile);

            _whiteDrawPile = _allWhiteCards.Select(CloneWhite).ToList();
            Shuffle(_whiteDrawPile);
        }
        else
        {
            var currentBlackId = _currentBlackCard?.Id;
            _blackDrawPile = _allBlackCards
                .Where(c => c.Id != currentBlackId)
                .Select(CloneBlack)
                .ToList();
            Shuffle(_blackDrawPile);

            var excludedWhite = GetCurrentlyHeldOrSubmittedWhiteIdsUnlocked();
            _whiteDrawPile = _allWhiteCards
                .Where(c => !excludedWhite.Contains(c.Id))
                .Select(CloneWhite)
                .ToList();
            Shuffle(_whiteDrawPile);
        }
    }

    private void ResetGameDataUnlocked()
    {
        _players.RemoveAll(p => p.Id == RandoId);
        _currentSubmissions.Clear();
        _submittedCardIdsByPlayer.Clear();
        _currentBlackCard = null;
        _currentCzarId = null;
        _czarIndex = 0;
        _roundWinner = null;
        _gameWinner = null;
        _winnerPlayerId = null;
        _roundHistory.Clear();
        _blackCardsSeen.Clear();
        _whiteCardsSeen.Clear();
        _blackCardDrawCounts.Clear();
        _whiteCardDrawCounts.Clear();
        _blackReshuffleCount = 0;
        _whiteReshuffleCount = 0;
        _roundNumber = 0;
        _timerRemaining = 0;
    }

    private (bool Ok, string? Error) StartNewRoundUnlocked(bool isFirstRound)
    {
        var humans = GetHumanPlayersUnlocked();
        if (humans.Count == 0)
        {
            _phase = GamePhase.GameOver;
            _timerRemaining = 0;
            return (false, "Brak graczy w pokoju.");
        }

        var black = DrawBlackCardUnlocked();
        if (black is null)
            return (false, "Brak czarnych kart w talii.");

        _roundNumber++;
        _currentBlackCard = black;
        _currentSubmissions.Clear();
        _submittedCardIdsByPlayer.Clear();
        _roundWinner = null;

        if (IsDemocraticMode())
        {
            _currentCzarId = null;
        }
        else if (!isFirstRound)
        {
            AdvanceCzarUnlocked();
        }
        else if (_currentCzarId is null || humans.All(h => h.Id != _currentCzarId))
        {
            _czarIndex = Math.Clamp(_czarIndex, 0, humans.Count - 1);
            _currentCzarId = humans[_czarIndex].Id;
        }

        // Top up every human player's hand to HandSize, give blank cards up to BlankCardsPerPlayer,
        // and deal +2 bonus white cards to active human players on Pick 3 ("Draw 2, Pick 3").
        bool isPick3 = black.Pick == 3;
        foreach (var player in humans)
        {
            bool isActive = player.IsConnected && !player.IsAfk;
            TopUpPlayerHandUnlocked(player, giveBonusForPick3: isPick3 && isActive);
        }

        // Rando Cardrissian auto-play
        if (_settings.EnableRando)
        {
            var rando = _players.FirstOrDefault(p => p.Id == RandoId);
            if (rando is null)
            {
                rando = new PlayerState
                {
                    Id = RandoId,
                    Token = "",
                    Name = RandoName,
                    Score = 0,
                    IsHost = false,
                    IsBot = true,
                    IsConnected = true,
                    IsAfk = false
                };
                _players.Add(rando);
            }

            var randoCards = new List<SubmittedCardItem>(black.Pick);
            var randoIds = new List<string>(black.Pick);

            for (int i = 0; i < black.Pick; i++)
            {
                var card = DrawWhiteCardUnlocked();
                if (card is null)
                    break;

                randoIds.Add(card.Id);
                randoCards.Add(new SubmittedCardItem
                {
                    Text = card.Text,
                    IsBlank = false,
                    Spice = card.Spice,
                    Pack = card.Pack
                });
            }

            if (randoCards.Count > 0)
            {
                _submittedCardIdsByPlayer[RandoId] = randoIds;
                _currentSubmissions.Add(new SubmittedPlay
                {
                    Id = NewSubmissionId(),
                    PlayerId = RandoId,
                    PlayerName = RandoName,
                    IsRando = true,
                    Cards = randoCards,
                    Revealed = false,
                    IsWinner = false
                });
            }
        }

        _phase = GamePhase.Playing;
        _timerRemaining = _settings.RoundTimerSeconds;
        return (true, null);
    }

    private void TopUpPlayerHandUnlocked(PlayerState player, bool giveBonusForPick3)
    {
        int nonBlankCount = player.Hand.Count(c => !c.IsBlank);
        while (nonBlankCount < _settings.HandSize)
        {
            var card = DrawWhiteCardUnlocked();
            if (card is null)
                break;

            player.Hand.Add(ToHandCard(card));
            nonBlankCount++;
        }

        while (player.BlankCardsGiven < _settings.BlankCardsPerPlayer)
        {
            player.Hand.Add(new HandCard
            {
                Id = "blank-" + Guid.NewGuid().ToString("N")[..8],
                Text = BlankCardPlaceholderText,
                IsBlank = true,
                Spice = "neutral",
                Pack = "custom"
            });
            player.BlankCardsGiven++;
        }

        if (giveBonusForPick3)
        {
            for (int i = 0; i < 2; i++)
            {
                var bonus = DrawWhiteCardUnlocked();
                if (bonus is null)
                    break;

                player.Hand.Add(ToHandCard(bonus));
            }
        }
    }

    private void AdvanceCzarUnlocked(int? startIndexOverride = null)
    {
        var humans = GetHumanPlayersUnlocked();
        if (humans.Count == 0)
        {
            _currentCzarId = null;
            _czarIndex = 0;
            return;
        }

        int startIdx;
        if (startIndexOverride.HasValue)
        {
            startIdx = startIndexOverride.Value % humans.Count;
        }
        else
        {
            int currentIdx = _currentCzarId is null
                ? _czarIndex
                : humans.FindIndex(p => p.Id == _currentCzarId);
            startIdx = currentIdx < 0 ? _czarIndex % humans.Count : (currentIdx + 1) % humans.Count;
        }

        for (int offset = 0; offset < humans.Count; offset++)
        {
            int idx = (startIdx + offset) % humans.Count;
            if (humans[idx].IsConnected && !humans[idx].IsAfk)
            {
                _czarIndex = idx;
                _currentCzarId = humans[idx].Id;
                return;
            }
        }

        // Fallback if all humans are disconnected/AFK.
        _czarIndex = startIdx;
        _currentCzarId = humans[startIdx].Id;
    }

    private bool RemovePlayerUnlocked(string playerId)
    {
        var humansBefore = GetHumanPlayersUnlocked();
        var oldHumanIdx = humansBefore.FindIndex(p => p.Id == playerId);

        var idx = _players.FindIndex(p => p.Id == playerId);
        if (idx < 0)
            return false;

        var removed = _players[idx];
        bool wasCzar = playerId == _currentCzarId;
        _players.RemoveAt(idx);

        if (removed.IsHost)
        {
            var nextHost = _players.FirstOrDefault(p => !p.IsBot && p.IsConnected)
                           ?? _players.FirstOrDefault(p => !p.IsBot);
            if (nextHost is not null)
                nextHost.IsHost = true;
        }

        if (_phase is GamePhase.Lobby or GamePhase.GameOver)
            return true;

        var remainingHumans = GetHumanPlayersUnlocked();
        if (remainingHumans.Count == 0)
        {
            _currentCzarId = null;
            _phase = GamePhase.GameOver;
            _timerRemaining = 0;
            return true;
        }

        foreach (var sub in _currentSubmissions)
            sub.Votes.Remove(playerId);

        _currentSubmissions.RemoveAll(s => s.PlayerId == playerId);
        _submittedCardIdsByPlayer.Remove(playerId);

        if (wasCzar && !IsDemocraticMode())
        {
            AdvanceCzarUnlocked(oldHumanIdx >= 0 ? oldHumanIdx : _czarIndex);
        }

        switch (_phase)
        {
            case GamePhase.Playing:
                if (wasCzar && !IsDemocraticMode() && _currentCzarId is not null)
                {
                    // Prevent the newly assigned Czar from judging their own submission.
                    _currentSubmissions.RemoveAll(s => s.PlayerId == _currentCzarId);
                    _submittedCardIdsByPlayer.Remove(_currentCzarId);
                }

                var required = GetRequiredSubmittersUnlocked();
                if (required.Count > 0 && required.All(p => _submittedCardIdsByPlayer.ContainsKey(p.Id)))
                {
                    EnterJudgingPhaseUnlocked();
                }
                else if (required.Count == 0)
                {
                    EnsureSubmissionsOrAdvanceUnlocked();
                }
                break;

            case GamePhase.Judging:
                if (_currentSubmissions.Count == 0)
                {
                    SkipEmptyRoundUnlocked();
                    break;
                }

                if (IsDemocraticMode())
                {
                    var voters = GetEligibleVotersUnlocked();
                    if (voters.Count == 0 ||
                        voters.All(v => _currentSubmissions.Any(s => s.Votes.Contains(v.Id))))
                    {
                        ResolveDemocraticWinnerUnlocked();
                    }
                }
                else if (wasCzar)
                {
                    // If the new Czar cannot fairly judge (only their own card left or no active Czar),
                    // resolve the round automatically to prevent deadlock.
                    var hasNonOwnSubmission = _currentSubmissions.Any(s => s.PlayerId != _currentCzarId);
                    var czarIsActive = _currentCzarId is not null &&
                                       _players.Any(p => p.Id == _currentCzarId && p.IsConnected && !p.IsAfk);
                    if (!hasNonOwnSubmission || !czarIsActive)
                    {
                        var winner = _currentSubmissions[_rng.Next(_currentSubmissions.Count)];
                        FinalizeRoundWinnerUnlocked(winner);
                    }
                }
                break;
        }

        return true;
    }

    private bool EnsureSubmissionsOrAdvanceUnlocked()
    {
        if (_currentSubmissions.Count == 0)
        {
            TryAutoSubmitRandomForPlayingUnlocked();
        }

        if (_currentSubmissions.Count > 0)
        {
            EnterJudgingPhaseUnlocked();
            return true;
        }

        SkipEmptyRoundUnlocked();
        return true;
    }

    private void TryAutoSubmitRandomForPlayingUnlocked()
    {
        var pick = _currentBlackCard?.Pick ?? 1;
        var candidates = _players
            .Where(p => !p.IsBot && (IsDemocraticMode() || p.Id != _currentCzarId))
            .Where(p => !_submittedCardIdsByPlayer.ContainsKey(p.Id))
            .ToList();

        foreach (var player in candidates)
        {
            var available = player.Hand.Where(c => !c.IsBlank).ToList();
            if (available.Count < pick)
                continue;

            Shuffle(available);
            var chosen = available.Take(pick).ToList();
            var chosenIdSet = new HashSet<string>(chosen.Select(c => c.Id), StringComparer.Ordinal);
            player.Hand.RemoveAll(c => chosenIdSet.Contains(c.Id));

            _submittedCardIdsByPlayer[player.Id] = chosen.Select(c => c.Id).ToList();
            _currentSubmissions.Add(new SubmittedPlay
            {
                Id = NewSubmissionId(),
                PlayerId = player.Id,
                PlayerName = player.Name,
                IsRando = false,
                Cards = chosen.Select(c => new SubmittedCardItem
                {
                    Text = c.Text,
                    IsBlank = false,
                    Spice = c.Spice,
                    Pack = c.Pack
                }).ToList(),
                Revealed = false,
                IsWinner = false
            });
        }

        // Last-resort: draw directly from the white pile if hands were somehow insufficient.
        if (_currentSubmissions.Count == 0 && candidates.Count > 0)
        {
            var fallbackPlayer = candidates[0];
            var cards = new List<SubmittedCardItem>(pick);
            var ids = new List<string>(pick);

            for (int i = 0; i < pick; i++)
            {
                var card = DrawWhiteCardUnlocked();
                if (card is null)
                    break;

                ids.Add(card.Id);
                cards.Add(new SubmittedCardItem
                {
                    Text = card.Text,
                    IsBlank = false,
                    Spice = card.Spice,
                    Pack = card.Pack
                });
            }

            if (cards.Count > 0)
            {
                _submittedCardIdsByPlayer[fallbackPlayer.Id] = ids;
                _currentSubmissions.Add(new SubmittedPlay
                {
                    Id = NewSubmissionId(),
                    PlayerId = fallbackPlayer.Id,
                    PlayerName = fallbackPlayer.Name,
                    IsRando = false,
                    Cards = cards,
                    Revealed = false,
                    IsWinner = false
                });
            }
        }
    }

    private void EnterJudgingPhaseUnlocked()
    {
        if (_currentSubmissions.Count == 0)
        {
            SkipEmptyRoundUnlocked();
            return;
        }

        Shuffle(_currentSubmissions);

        if (_settings.AutoRevealOnTv)
        {
            foreach (var submission in _currentSubmissions)
                submission.Revealed = true;
        }

        _phase = GamePhase.Judging;
        _timerRemaining = _settings.RoundTimerSeconds;

        // Avoid deadlock in democratic mode when no eligible voter can vote (e.g., sole submission).
        if (IsDemocraticMode() && GetEligibleVotersUnlocked().Count == 0)
        {
            ResolveDemocraticWinnerUnlocked();
        }
    }

    private void ResolveJudgingByFallbackUnlocked()
    {
        if (_currentSubmissions.Count == 0)
        {
            SkipEmptyRoundUnlocked();
            return;
        }

        if (IsDemocraticMode())
        {
            ResolveDemocraticWinnerUnlocked();
            return;
        }

        var winner = _currentSubmissions[_rng.Next(_currentSubmissions.Count)];
        FinalizeRoundWinnerUnlocked(winner);
    }

    private void ResolveDemocraticWinnerUnlocked()
    {
        if (_currentSubmissions.Count == 0)
        {
            SkipEmptyRoundUnlocked();
            return;
        }

        int maxVotes = _currentSubmissions.Max(s => s.Votes.Count);
        var tied = _currentSubmissions.Where(s => s.Votes.Count == maxVotes).ToList();
        var winner = tied[_rng.Next(tied.Count)];
        FinalizeRoundWinnerUnlocked(winner);
    }

    private void FinalizeRoundWinnerUnlocked(SubmittedPlay winningSubmission)
    {
        foreach (var submission in _currentSubmissions)
        {
            submission.Revealed = true;
            submission.IsWinner = submission.Id == winningSubmission.Id;
        }

        var winnerPlayer = _players.FirstOrDefault(p => p.Id == winningSubmission.PlayerId);
        if (winnerPlayer is not null)
            winnerPlayer.Score++;

        var blackText = _currentBlackCard?.Text ?? "";
        var whiteTexts = winningSubmission.Cards.Select(c => c.Text).ToList();

        _roundWinner = new RoundWinnerDto
        {
            PlayerId = winningSubmission.PlayerId,
            PlayerName = winningSubmission.PlayerName,
            SubmissionId = winningSubmission.Id,
            BlackText = blackText,
            WhiteTexts = whiteTexts,
            IsRando = winningSubmission.IsRando
        };

        _roundHistory.Add(new RoundHistoryItem
        {
            RoundNumber = _roundNumber,
            BlackText = blackText,
            WhiteTexts = new List<string>(whiteTexts),
            WinnerName = winningSubmission.PlayerName,
            IsRando = winningSubmission.IsRando,
            BlackSpice = _currentBlackCard?.Spice ?? "neutral",
            BlackPack = _currentBlackCard?.Pack ?? "neutral",
            WhiteSpices = winningSubmission.Cards.Select(c => c.Spice).ToList(),
            WhitePacks = winningSubmission.Cards.Select(c => c.Pack).ToList()
        });

        if (winnerPlayer is not null && winnerPlayer.Score >= _settings.TargetScore)
        {
            _winnerPlayerId = winnerPlayer.Id;
            _gameWinner = new GameWinnerDto
            {
                PlayerId = winnerPlayer.Id,
                PlayerName = winnerPlayer.Name,
                Score = winnerPlayer.Score,
                IsRando = winnerPlayer.IsBot
            };
            _phase = GamePhase.GameOver;
            _timerRemaining = 0;
        }
        else
        {
            _phase = GamePhase.RoundResult;
            _timerRemaining = _settings.RoundTimerSeconds > 0
                ? Math.Clamp(_settings.RoundTimerSeconds, 5, 15)
                : 0;
        }
    }

    private void SkipEmptyRoundUnlocked()
    {
        if (GetHumanPlayersUnlocked().Count == 0)
        {
            _phase = GamePhase.GameOver;
            _timerRemaining = 0;
            return;
        }

        StartNewRoundUnlocked(isFirstRound: false);
    }

    private BlackCard? DrawBlackCardUnlocked()
    {
        if (_allBlackCards.Count == 0)
            return null;

        if (_blackDrawPile.Count == 0)
        {
            var lastBlackId = _currentBlackCard?.Id;
            _blackDrawPile = _allBlackCards
                .Where(c => _allBlackCards.Count <= 1 || c.Id != lastBlackId)
                .Select(CloneBlack)
                .ToList();
            Shuffle(_blackDrawPile);
            _blackReshuffleCount++;
        }

        var card = _blackDrawPile[^1];
        _blackDrawPile.RemoveAt(_blackDrawPile.Count - 1);

        _blackCardsSeen.Add(card.Id);
        _blackCardDrawCounts[card.Id] = _blackCardDrawCounts.GetValueOrDefault(card.Id) + 1;
        return card;
    }

    private WhiteCard? DrawWhiteCardUnlocked(HashSet<string>? extraExcludedIds = null)
    {
        if (_allWhiteCards.Count == 0)
            return null;

        if (_whiteDrawPile.Count == 0)
        {
            ReshuffleWhitePileUnlocked(extraExcludedIds);
        }

        // Skip any card that happens to be in extraExcludedIds (e.g., during mulligan).
        if (extraExcludedIds is { Count: > 0 })
        {
            int idx = -1;
            for (int i = _whiteDrawPile.Count - 1; i >= 0; i--)
            {
                if (!extraExcludedIds.Contains(_whiteDrawPile[i].Id))
                {
                    idx = i;
                    break;
                }
            }

            if (idx < 0)
            {
                ReshuffleWhitePileUnlocked(extraExcludedIds);
                for (int i = _whiteDrawPile.Count - 1; i >= 0; i--)
                {
                    if (!extraExcludedIds.Contains(_whiteDrawPile[i].Id))
                    {
                        idx = i;
                        break;
                    }
                }
            }

            if (idx < 0)
                return null;

            var chosen = _whiteDrawPile[idx];
            _whiteDrawPile.RemoveAt(idx);
            RecordWhiteCardDrawUnlocked(chosen.Id);
            return chosen;
        }

        if (_whiteDrawPile.Count == 0)
            return null;

        var card = _whiteDrawPile[^1];
        _whiteDrawPile.RemoveAt(_whiteDrawPile.Count - 1);
        RecordWhiteCardDrawUnlocked(card.Id);
        return card;
    }

    private void ReshuffleWhitePileUnlocked(HashSet<string>? extraExcludedIds)
    {
        var excluded = GetCurrentlyHeldOrSubmittedWhiteIdsUnlocked();
        if (extraExcludedIds is not null)
            excluded.UnionWith(extraExcludedIds);

        var candidates = _allWhiteCards
            .Where(c => !excluded.Contains(c.Id))
            .Select(CloneWhite)
            .ToList();

        if (candidates.Count == 0)
            return;

        Shuffle(candidates);
        _whiteDrawPile = candidates;
        _whiteReshuffleCount++;
    }

    private void RecordWhiteCardDrawUnlocked(string cardId)
    {
        _whiteCardsSeen.Add(cardId);
        _whiteCardDrawCounts[cardId] = _whiteCardDrawCounts.GetValueOrDefault(cardId) + 1;
    }

    private HashSet<string> GetCurrentlyHeldOrSubmittedWhiteIdsUnlocked()
    {
        var excluded = new HashSet<string>(StringComparer.Ordinal);

        foreach (var player in _players)
        {
            foreach (var card in player.Hand)
            {
                if (!card.IsBlank)
                    excluded.Add(card.Id);
            }
        }

        foreach (var ids in _submittedCardIdsByPlayer.Values)
        {
            foreach (var id in ids)
            {
                if (!id.StartsWith("blank-", StringComparison.Ordinal))
                    excluded.Add(id);
            }
        }

        return excluded;
    }

    private List<PlayerState> GetHumanPlayersUnlocked() =>
        _players.Where(p => !p.IsBot).ToList();

    private List<PlayerState> GetActiveHumanPlayersUnlocked() =>
        _players.Where(p => !p.IsBot && p.IsConnected && !p.IsAfk).ToList();

    private List<PlayerState> GetRequiredSubmittersUnlocked() =>
        GetActiveHumanPlayersUnlocked()
            .Where(p => IsDemocraticMode() || p.Id != _currentCzarId)
            .ToList();

    private List<PlayerState> GetEligibleVotersUnlocked() =>
        GetActiveHumanPlayersUnlocked()
            .Where(p => _currentSubmissions.Any(s => s.PlayerId != p.Id))
            .ToList();

    private bool CanRevealUnlocked(string actorId, bool allowHostOverride)
    {
        if (allowHostOverride)
            return true;

        if (IsDemocraticMode())
            return _players.Any(p => !p.IsBot && p.Id == actorId);

        return actorId == _currentCzarId;
    }

    private bool IsDemocraticMode() =>
        string.Equals(_settings.JudgingMode, "democratic", StringComparison.OrdinalIgnoreCase);

    private void Shuffle<T>(List<T> list)
    {
        for (int i = list.Count - 1; i > 0; i--)
        {
            int j = _rng.Next(i + 1);
            (list[i], list[j]) = (list[j], list[i]);
        }
    }

    private static string NewSubmissionId() =>
        "sub-" + Guid.NewGuid().ToString("N")[..8];

    private static RoomSettings SanitizeSettings(RoomSettings raw)
    {
        var clone = raw.Clone();
        clone.TargetScore = Math.Clamp(clone.TargetScore, 1, 50);
        clone.HandSize = Math.Clamp(clone.HandSize, 3, 15);
        clone.RoundTimerSeconds = Math.Clamp(clone.RoundTimerSeconds, 0, 600);
        clone.BlankCardsPerPlayer = Math.Clamp(clone.BlankCardsPerPlayer, 0, 5);

        clone.MulliganMode = clone.MulliganMode?.Trim().ToLowerInvariant() switch
        {
            "free_once" => "free_once",
            "cost_point" => "cost_point",
            "off" => "off",
            _ => "free_once"
        };

        clone.JudgingMode = clone.JudgingMode?.Trim().ToLowerInvariant() switch
        {
            "czar" => "czar",
            "democratic" => "democratic",
            _ => "czar"
        };

        return clone;
    }

    private static List<BlackCard> DeduplicateBlack(IReadOnlyList<BlackCard> cards)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<BlackCard>(cards.Count);
        foreach (var card in cards)
        {
            if (seen.Add(card.Id))
                result.Add(CloneBlack(card));
        }

        return result;
    }

    private static List<WhiteCard> DeduplicateWhite(IReadOnlyList<WhiteCard> cards)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var result = new List<WhiteCard>(cards.Count);
        foreach (var card in cards)
        {
            if (seen.Add(card.Id))
                result.Add(CloneWhite(card));
        }

        return result;
    }

    private static HandCard ToHandCard(WhiteCard card) => new()
    {
        Id = card.Id,
        Text = card.Text,
        IsBlank = false,
        Spice = card.Spice,
        Pack = card.Pack
    };

    private static HandCard CloneHandCard(HandCard c) => new()
    {
        Id = c.Id,
        Text = c.Text,
        IsBlank = c.IsBlank,
        Spice = c.Spice,
        Pack = c.Pack
    };

    private static PlayerState ClonePlayer(PlayerState p) => new()
    {
        Id = p.Id,
        Token = p.Token,
        Name = p.Name,
        Score = p.Score,
        IsHost = p.IsHost,
        IsBot = p.IsBot,
        IsConnected = p.IsConnected,
        IsAfk = p.IsAfk,
        MulligansUsed = p.MulligansUsed,
        Hand = p.Hand.Select(CloneHandCard).ToList(),
        BlankCardsGiven = p.BlankCardsGiven
    };

    private static SubmittedPlay CloneSubmission(SubmittedPlay s) => new()
    {
        Id = s.Id,
        PlayerId = s.PlayerId,
        PlayerName = s.PlayerName,
        IsRando = s.IsRando,
        Cards = s.Cards.Select(c => new SubmittedCardItem
        {
            Text = c.Text,
            IsBlank = c.IsBlank,
            Spice = c.Spice,
            Pack = c.Pack
        }).ToList(),
        Revealed = s.Revealed,
        Votes = new HashSet<string>(s.Votes, StringComparer.Ordinal),
        IsWinner = s.IsWinner
    };

    private static RoundHistoryItem CloneHistory(RoundHistoryItem h) => new()
    {
        RoundNumber = h.RoundNumber,
        BlackText = h.BlackText,
        WhiteTexts = new List<string>(h.WhiteTexts),
        WinnerName = h.WinnerName,
        IsRando = h.IsRando,
        BlackSpice = h.BlackSpice,
        BlackPack = h.BlackPack,
        WhiteSpices = new List<string>(h.WhiteSpices),
        WhitePacks = new List<string>(h.WhitePacks)
    };

    private static RoundWinnerDto CloneRoundWinner(RoundWinnerDto w) => new()
    {
        PlayerId = w.PlayerId,
        PlayerName = w.PlayerName,
        SubmissionId = w.SubmissionId,
        BlackText = w.BlackText,
        WhiteTexts = new List<string>(w.WhiteTexts),
        IsRando = w.IsRando
    };

    private static GameWinnerDto CloneGameWinner(GameWinnerDto w) => new()
    {
        PlayerId = w.PlayerId,
        PlayerName = w.PlayerName,
        Score = w.Score,
        IsRando = w.IsRando
    };

    private static BlackCard CloneBlack(BlackCard c) => new()
    {
        Id = c.Id,
        Text = c.Text,
        Pick = c.Pick,
        Spice = c.Spice,
        Pack = c.Pack,
        Context = new List<string>(c.Context),
        SlotType = c.SlotType
    };

    private static WhiteCard CloneWhite(WhiteCard c) => new()
    {
        Id = c.Id,
        Text = c.Text,
        Spice = c.Spice,
        Pack = c.Pack,
        Context = new List<string>(c.Context),
        Form = c.Form
    };

    private static CardPack ClonePack(CardPack p) => new()
    {
        Id = p.Id,
        Name = p.Name,
        Description = p.Description,
        IsCustom = p.IsCustom
    };
}
