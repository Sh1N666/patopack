using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Karty.Party.Games;

namespace Karty.Party;

public sealed class PartySocketClient
{
    public string ConnectionId { get; } = Guid.NewGuid().ToString("N");
    public WebSocket Socket { get; }
    public string Token { get; }
    public string Role { get; }
    public bool IsHost { get; }
    public string? PlayerId { get; set; }
    public bool IsTvViewer => IsHost && string.IsNullOrEmpty(PlayerId);
    public SemaphoreSlim SendLock { get; } = new(1, 1);

    public PartySocketClient(WebSocket socket, string token, string role, bool isHost, string? playerId)
    {
        Socket = socket;
        Token = token;
        Role = role;
        IsHost = isHost;
        PlayerId = playerId;
    }
}

public sealed class ManagedPartyRoom
{
    public string RoomCode { get; }
    public string HostToken { get; }
    public object SyncLock { get; } = new();
    public ConcurrentDictionary<string, PartySocketClient> Clients { get; } = new();
    public PartyHubPhase Phase { get; set; } = PartyHubPhase.Lobby;
    public List<PartyPlayer> Players { get; } = new();
    public IPartyGameEngine? ActiveGame { get; set; }
    public string? ActiveGameId { get; set; }
    public string? ActiveGameName { get; set; }
    public PartyRouletteDto? Roulette { get; set; }
    public PartyPostGameDto? PostGame { get; set; }
    public List<PartyHistoryEntryDto> GamesPlayedHistory { get; } = new();
    public DateTimeOffset CreatedAt { get; } = DateTimeOffset.UtcNow;
    public DateTimeOffset LastActivityAt { get; set; } = DateTimeOffset.UtcNow;
    public double CurveHudTickAccumulator { get; set; }

    public ManagedPartyRoom(string roomCode, string hostToken)
    {
        RoomCode = roomCode;
        HostToken = hostToken;
    }

    public void Touch() => LastActivityAt = DateTimeOffset.UtcNow;
}

public sealed class PartyRoomManager
{
    private const string CodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 4;
    private const int MaxPlayerNameLength = 20;
    private const int MaxAvatarLength = 12;
    private const double CurveHudIntervalSeconds = 0.2;
    private static readonly TimeSpan InactiveRoomLifetime = TimeSpan.FromHours(6);

    private static readonly string[] NeonPalette =
    [
        "#ec4899",
        "#06b6d4",
        "#84cc16",
        "#facc15",
        "#f97316",
        "#a855f7"
    ];

    private static readonly string[] DefaultAvatars =
    [
        "💀", "🐀", "🔥", "🐍", "🤡", "👻", "😈", "🦖", "💣", "⚡", "🍕", "🫠"
    ];

    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };

    private readonly PartyContentRepository _content;
    private readonly ConcurrentDictionary<string, ManagedPartyRoom> _rooms = new(StringComparer.OrdinalIgnoreCase);

    public PartyRoomManager(PartyContentRepository content)
    {
        _content = content ?? throw new ArgumentNullException(nameof(content));
    }

    public (ManagedPartyRoom Room, string HostToken) CreateRoom(string? hostName = null)
    {
        _ = hostName;
        var hostToken = GenerateToken();
        var code = GenerateUniqueRoomCode();
        var room = new ManagedPartyRoom(code, hostToken);

        while (!_rooms.TryAdd(room.RoomCode, room))
        {
            code = GenerateUniqueRoomCode();
            room = new ManagedPartyRoom(code, hostToken);
        }

        return (room, hostToken);
    }

    public ManagedPartyRoom? GetRoom(string? code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        var normalized = code.Trim().ToUpperInvariant();
        return _rooms.TryGetValue(normalized, out var room) ? room : null;
    }

    public bool RemoveRoom(string code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return false;
        }

        return _rooms.TryRemove(code.Trim().ToUpperInvariant(), out _);
    }

    public IReadOnlyCollection<ManagedPartyRoom> GetAllRooms() => _rooms.Values.ToArray();

    public bool IsExpired(ManagedPartyRoom room, DateTimeOffset now)
    {
        return room.Clients.IsEmpty && (now - room.LastActivityAt) > InactiveRoomLifetime;
    }

    public IPartyGameEngine CreateEngine(string gameId)
    {
        var normalized = gameId?.Trim().ToLowerInvariant() ?? string.Empty;
        return normalized switch
        {
            "fibbage" => new FibbageEngine(_content),
            "roast" => new RoastEngine(_content),
            "draw" => new DrawEngine(_content),
            "spectrum" => new SpectrumEngine(_content),
            "rat" => new RatEngine(_content),
            "curve" => new CurveEngine(),
            _ => throw new ArgumentException($"Nieznana gra imprezowa: '{gameId}'.", nameof(gameId))
        };
    }

    public PartyPlayer AddOrReconnectPlayer(
        ManagedPartyRoom room,
        string token,
        string? name,
        string? avatar = null,
        string? color = null)
    {
        ArgumentNullException.ThrowIfNull(room);

        lock (room.SyncLock)
        {
            var safeToken = string.IsNullOrWhiteSpace(token) ? GenerateToken() : token.Trim();
            var existing = room.Players.FirstOrDefault(p => string.Equals(p.Token, safeToken, StringComparison.Ordinal));
            if (existing is not null)
            {
                existing.IsConnected = true;

                if (!string.IsNullOrWhiteSpace(name))
                {
                    existing.Name = DeduplicateName(
                        SanitizeName(name, existing.Name),
                        room.Players,
                        excludePlayerId: existing.Id);
                }

                if (!string.IsNullOrWhiteSpace(avatar))
                {
                    existing.Avatar = SanitizeAvatar(avatar, existing.Avatar);
                }

                if (TryNormalizeHexColor(color, out var normalizedColor))
                {
                    var takenByOther = room.Players.Any(p =>
                        !string.Equals(p.Id, existing.Id, StringComparison.Ordinal) &&
                        string.Equals(p.Color, normalizedColor, StringComparison.OrdinalIgnoreCase));

                    if (!takenByOther)
                    {
                        existing.Color = normalizedColor;
                    }
                }

                room.Touch();
                return existing;
            }

            var fallbackName = $"Gracz {room.Players.Count + 1}";
            var safeName = DeduplicateName(
                SanitizeName(name, fallbackName),
                room.Players,
                excludePlayerId: null);
            var safeAvatar = SanitizeAvatar(avatar, PickUniqueAvatar(room.Players));
            var safeColor = PickColor(color, room.Players);

            string playerId;
            do
            {
                playerId = Guid.NewGuid().ToString("N")[..12];
            } while (room.Players.Any(p => string.Equals(p.Id, playerId, StringComparison.Ordinal)));

            var player = new PartyPlayer
            {
                Id = playerId,
                Token = safeToken,
                Name = safeName,
                Avatar = safeAvatar,
                Color = safeColor,
                IsConnected = true
            };

            room.Players.Add(player);
            room.Touch();
            return player;
        }
    }

    public (bool Ok, string? Error) StartGame(ManagedPartyRoom room, string gameId, PartyGameConfig? config = null)
    {
        ArgumentNullException.ThrowIfNull(room);

        var catalogItem = _content.GetCatalogItem(gameId);
        if (catalogItem is null)
        {
            return (false, $"Nieznana gra: {gameId}.");
        }

        lock (room.SyncLock)
        {
            if (room.Players.Count < catalogItem.MinPlayers)
            {
                return (
                    false,
                    $"Do gry „{catalogItem.Name}” potrzeba co najmniej {catalogItem.MinPlayers} graczy (obecnie: {room.Players.Count}).");
            }

            IPartyGameEngine engine;
            try
            {
                engine = CreateEngine(catalogItem.Id);
                var gameConfig = config?.Clone() ?? new PartyGameConfig();
                engine.Start(room.Players, gameConfig, Random.Shared);
            }
            catch (Exception ex) when (ex is InvalidOperationException or ArgumentException)
            {
                return (false, ex.Message);
            }

            room.ActiveGame = engine;
            room.ActiveGameId = catalogItem.Id;
            room.ActiveGameName = catalogItem.Name;
            room.Phase = PartyHubPhase.InGame;
            room.Roulette = null;
            room.PostGame = null;
            room.CurveHudTickAccumulator = 0;
            room.Touch();
            return (true, null);
        }
    }

    public PartyRouletteDto SpinRoulette(ManagedPartyRoom room)
    {
        ArgumentNullException.ThrowIfNull(room);

        lock (room.SyncLock)
        {
            var eligible = _content.Catalog
                .Where(c => room.Players.Count >= c.MinPlayers)
                .ToList();

            var candidateBase = eligible.Count > 0 ? eligible : _content.Catalog.ToList();
            if (candidateBase.Count == 0)
            {
                throw new InvalidOperationException("Katalog gier imprezowych jest pusty.");
            }

            var playedIds = room.GamesPlayedHistory
                .Select(h => h.GameId)
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

            var unplayed = candidateBase
                .Where(c => !playedIds.Contains(c.Id))
                .ToList();

            var pool = unplayed.Count > 0 ? unplayed : candidateBase;
            var chosen = pool[Random.Shared.Next(pool.Count)];

            var roulette = new PartyRouletteDto
            {
                SpinId = Guid.NewGuid().ToString("N")[..12],
                TargetGameId = chosen.Id,
                TargetGameName = chosen.Name,
                StartedAtUtc = DateTimeOffset.UtcNow.ToString("O")
            };

            room.Roulette = roulette;
            room.Touch();
            return roulette;
        }
    }

    public PartyPostGameDto? CompleteActiveGame(ManagedPartyRoom room)
    {
        ArgumentNullException.ThrowIfNull(room);

        lock (room.SyncLock)
        {
            if (room.Phase == PartyHubPhase.PostGame)
            {
                return room.PostGame;
            }

            var engine = room.ActiveGame;
            if (engine is null)
            {
                return null;
            }

            var gameId = room.ActiveGameId ?? engine.GameId;
            var gameName = room.ActiveGameName ?? engine.DisplayName;

            var scores = engine.GetFinalScores();
            var awards = engine.GetAwards();

            var awardCounts = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var award in awards)
            {
                if (!string.IsNullOrEmpty(award.PlayerId))
                {
                    awardCounts[award.PlayerId] = awardCounts.GetValueOrDefault(award.PlayerId) + 1;
                }
            }

            var orderedPlayers = room.Players
                .Select(p => (Player: p, Score: scores.TryGetValue(p.Id, out var s) ? s : 0))
                .OrderByDescending(x => x.Score)
                .ThenBy(x => x.Player.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var standings = new List<PartyStandingDto>(orderedPlayers.Count);
            var winners = new List<string>();
            var currentRank = 0;
            int? previousScore = null;

            for (var i = 0; i < orderedPlayers.Count; i++)
            {
                var (player, gameScore) = orderedPlayers[i];
                if (previousScore is null || gameScore < previousScore.Value)
                {
                    currentRank = i + 1;
                    previousScore = gameScore;
                }

                var placementBonus = PlacementBonusForRank(currentRank);
                var awardBonus = awardCounts.GetValueOrDefault(player.Id) * 50;
                var metaDelta = placementBonus + awardBonus;

                player.MetaScore += metaDelta;
                if (currentRank == 1)
                {
                    player.GamesWon++;
                    winners.Add(player.Name);
                }

                standings.Add(new PartyStandingDto
                {
                    PlayerId = player.Id,
                    PlayerName = player.Name,
                    Avatar = player.Avatar,
                    Color = player.Color,
                    GameScore = gameScore,
                    MetaDelta = metaDelta,
                    TotalMetaScore = player.MetaScore,
                    Rank = currentRank
                });
            }

            var winnerName = winners.Count switch
            {
                0 => "Brak zwycięzcy",
                1 => winners[0],
                _ => string.Join(" & ", winners)
            };

            var postGame = new PartyPostGameDto
            {
                GameId = gameId,
                GameName = gameName,
                Standings = standings,
                Awards = awards,
                WinnerName = winnerName
            };

            room.GamesPlayedHistory.Add(new PartyHistoryEntryDto
            {
                GameId = gameId,
                GameName = gameName,
                WinnerName = winnerName,
                PlayedAtUtc = DateTimeOffset.UtcNow.ToString("O")
            });

            room.PostGame = postGame;
            room.Phase = PartyHubPhase.PostGame;
            room.Touch();
            return postGame;
        }
    }

    public void ReturnToHub(ManagedPartyRoom room)
    {
        ArgumentNullException.ThrowIfNull(room);

        lock (room.SyncLock)
        {
            room.ActiveGame = null;
            room.ActiveGameId = null;
            room.ActiveGameName = null;
            room.Roulette = null;
            room.PostGame = null;
            room.CurveHudTickAccumulator = 0;
            room.Phase = PartyHubPhase.Lobby;
            room.Touch();
        }
    }

    public object BuildSnapshot(ManagedPartyRoom room, bool isHost, string? playerId)
    {
        ArgumentNullException.ThrowIfNull(room);

        lock (room.SyncLock)
        {
            var (hub, game) = BuildSnapshotPartsLocked(room, isHost, playerId);
            return new { hub, game };
        }
    }

    public async Task SendJsonAsync(PartySocketClient client, object payload, CancellationToken ct = default)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions);
        await SendBytesAsync(client, bytes, ct);
    }

    public async Task SendStateAsync(ManagedPartyRoom room, PartySocketClient client, CancellationToken ct = default)
    {
        byte[] bytes;
        lock (room.SyncLock)
        {
            var (hub, game) = BuildSnapshotPartsLocked(room, client.IsHost, client.PlayerId);
            bytes = JsonSerializer.SerializeToUtf8Bytes(new { type = "party_state", hub, game }, JsonOptions);
        }

        await SendBytesAsync(client, bytes, ct);
    }

    public async Task BroadcastStateAsync(ManagedPartyRoom room, CancellationToken ct = default)
    {
        var clients = room.Clients.Values.ToArray();
        if (clients.Length == 0)
        {
            return;
        }

        var payloads = new List<(PartySocketClient Client, byte[] Bytes)>(clients.Length);
        lock (room.SyncLock)
        {
            foreach (var client in clients)
            {
                if (client.Socket.State != WebSocketState.Open)
                {
                    continue;
                }

                var (hub, game) = BuildSnapshotPartsLocked(room, client.IsHost, client.PlayerId);
                var bytes = JsonSerializer.SerializeToUtf8Bytes(
                    new { type = "party_state", hub, game },
                    JsonOptions);
                payloads.Add((client, bytes));
            }
        }

        if (payloads.Count == 0)
        {
            return;
        }

        await Task.WhenAll(payloads.Select(p => SendBytesAsync(p.Client, p.Bytes, ct)));
    }

    public async Task BroadcastCurveFrameAsync(
        ManagedPartyRoom room,
        double dtSeconds = 0,
        CancellationToken ct = default)
    {
        var clients = room.Clients.Values
            .Where(c => c.Socket.State == WebSocketState.Open)
            .ToArray();

        if (clients.Length == 0)
        {
            return;
        }

        var payloads = new List<(PartySocketClient Client, byte[] Bytes)>(clients.Length);
        lock (room.SyncLock)
        {
            var engine = room.ActiveGame;
            if (engine is null || !engine.IsRealtime)
            {
                return;
            }

            var tvClients = clients.Where(c => c.IsHost || c.IsTvViewer).ToArray();
            if (tvClients.Length > 0)
            {
                var frame = engine.BuildRealtimeTvFrame();
                if (frame is not null)
                {
                    var frameBytes = JsonSerializer.SerializeToUtf8Bytes(
                        new { type = "curve_frame", frame },
                        JsonOptions);
                    foreach (var tv in tvClients)
                    {
                        payloads.Add((tv, frameBytes));
                    }
                }
            }

            if (dtSeconds > 0 && double.IsFinite(dtSeconds))
            {
                room.CurveHudTickAccumulator += dtSeconds;
            }

            if (room.CurveHudTickAccumulator >= CurveHudIntervalSeconds)
            {
                room.CurveHudTickAccumulator = room.CurveHudTickAccumulator >= CurveHudIntervalSeconds * 2.0
                    ? 0.0
                    : room.CurveHudTickAccumulator - CurveHudIntervalSeconds;

                foreach (var client in clients)
                {
                    if (client.IsHost || string.IsNullOrEmpty(client.PlayerId))
                    {
                        continue;
                    }

                    var hud = engine.BuildRealtimePlayerHud(client.PlayerId);
                    if (hud is null)
                    {
                        continue;
                    }

                    var hudBytes = JsonSerializer.SerializeToUtf8Bytes(
                        new { type = "curve_hud", hud },
                        JsonOptions);
                    payloads.Add((client, hudBytes));
                }
            }
        }

        if (payloads.Count == 0)
        {
            return;
        }

        await Task.WhenAll(payloads.Select(p => SendBytesAsync(p.Client, p.Bytes, ct)));
    }

    public Task BroadcastReactionAsync(
        ManagedPartyRoom room,
        string playerId,
        string playerName,
        string emoji,
        string? color = null,
        string? label = null,
        CancellationToken ct = default)
    {
        return BroadcastToAllOpenAsync(
            room,
            new
            {
                type = "reaction",
                id = Guid.NewGuid().ToString("N")[..8],
                playerId,
                playerName,
                emoji,
                label,
                color
            },
            ct);
    }

    public Task BroadcastSoundAsync(
        ManagedPartyRoom room,
        string sound,
        string? playerId = null,
        string? playerName = null,
        CancellationToken ct = default)
    {
        return BroadcastToAllOpenAsync(
            room,
            new
            {
                type = "sound",
                id = Guid.NewGuid().ToString("N")[..8],
                sound,
                playerId,
                playerName
            },
            ct);
    }

    public Task BroadcastToastAsync(
        ManagedPartyRoom room,
        string message,
        string level = "info",
        CancellationToken ct = default)
    {
        return BroadcastToAllOpenAsync(room, new { type = "toast", message, level }, ct);
    }

    public Task SendErrorAsync(PartySocketClient client, string message, CancellationToken ct = default)
    {
        return SendJsonAsync(client, new { type = "error", message }, ct);
    }

    private (PartyHubSnapshotDto Hub, object? Game) BuildSnapshotPartsLocked(
        ManagedPartyRoom room,
        bool isHost,
        string? playerId)
    {
        var hub = new PartyHubSnapshotDto
        {
            RoomCode = room.RoomCode,
            Phase = room.Phase,
            ActiveGameId = room.ActiveGameId,
            ActiveGameName = room.ActiveGameName,
            IsHost = isHost,
            MyPlayerId = playerId,
            Players = room.Players.Select(p => p.ToDto()).ToList(),
            Catalog = _content.Catalog.ToList(),
            Roulette = room.Roulette,
            PostGame = room.PostGame,
            GamesPlayedHistory = room.GamesPlayedHistory.ToList()
        };

        object? game = null;
        if (room.ActiveGame is not null)
        {
            game = isHost
                ? room.ActiveGame.BuildTvState()
                : !string.IsNullOrEmpty(playerId)
                    ? room.ActiveGame.BuildPlayerState(playerId)
                    : null;
        }

        return (hub, game);
    }

    private async Task BroadcastToAllOpenAsync(ManagedPartyRoom room, object payload, CancellationToken ct)
    {
        var clients = room.Clients.Values
            .Where(c => c.Socket.State == WebSocketState.Open)
            .ToArray();

        if (clients.Length == 0)
        {
            return;
        }

        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions);
        await Task.WhenAll(clients.Select(c => SendBytesAsync(c, bytes, ct)));
    }

    private static async Task SendBytesAsync(PartySocketClient client, byte[] bytes, CancellationToken ct)
    {
        if (client.Socket.State != WebSocketState.Open)
        {
            return;
        }

        var acquired = false;
        try
        {
            await client.SendLock.WaitAsync(ct);
            acquired = true;

            if (client.Socket.State != WebSocketState.Open)
            {
                return;
            }

            await client.Socket.SendAsync(bytes, WebSocketMessageType.Text, endOfMessage: true, ct);
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // Socket closed or request cancelled while sending.
        }
        finally
        {
            if (acquired)
            {
                try
                {
                    client.SendLock.Release();
                }
                catch (ObjectDisposedException)
                {
                    // Client disconnected and disposed its semaphore.
                }
            }
        }
    }

    private static int PlacementBonusForRank(int rank) => rank switch
    {
        1 => 300,
        2 => 200,
        3 => 120,
        4 => 80,
        _ => 0
    };

    private static string SanitizeName(string? raw, string fallback)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return fallback;
        }

        var sb = new StringBuilder(raw.Length);
        foreach (var ch in raw.Trim())
        {
            if (!char.IsControl(ch))
            {
                sb.Append(ch);
            }
        }

        var cleaned = sb.ToString().Trim();
        if (cleaned.Length == 0)
        {
            return fallback;
        }

        return TruncateSafe(cleaned, MaxPlayerNameLength);
    }

    private static string DeduplicateName(string desired, List<PartyPlayer> players, string? excludePlayerId)
    {
        bool Exists(string candidate) => players.Any(p =>
            !string.Equals(p.Id, excludePlayerId, StringComparison.Ordinal) &&
            string.Equals(p.Name, candidate, StringComparison.OrdinalIgnoreCase));

        if (!Exists(desired))
        {
            return desired;
        }

        for (var suffixNum = 2; suffixNum < 100; suffixNum++)
        {
            var suffix = $" {suffixNum}";
            var trimmedBase = TruncateSafe(desired, Math.Max(1, MaxPlayerNameLength - suffix.Length)).TrimEnd();
            var candidate = trimmedBase + suffix;
            if (!Exists(candidate))
            {
                return candidate;
            }
        }

        return desired;
    }

    private static string SanitizeAvatar(string? raw, string fallback)
    {
        if (string.IsNullOrWhiteSpace(raw))
        {
            return fallback;
        }

        var trimmed = raw.Trim();
        if (trimmed.Length == 0 || trimmed.Length > MaxAvatarLength || trimmed.Any(char.IsControl))
        {
            return fallback;
        }

        return trimmed;
    }

    private static string PickUniqueAvatar(List<PartyPlayer> players)
    {
        var used = players
            .Select(p => p.Avatar)
            .ToHashSet(StringComparer.Ordinal);

        foreach (var avatar in DefaultAvatars)
        {
            if (!used.Contains(avatar))
            {
                return avatar;
            }
        }

        return DefaultAvatars[players.Count % DefaultAvatars.Length];
    }

    private static string PickColor(string? requested, List<PartyPlayer> players)
    {
        var usedCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var player in players)
        {
            if (!string.IsNullOrWhiteSpace(player.Color))
            {
                usedCounts[player.Color] = usedCounts.GetValueOrDefault(player.Color) + 1;
            }
        }

        if (TryNormalizeHexColor(requested, out var normalized) && !usedCounts.ContainsKey(normalized))
        {
            return normalized;
        }

        foreach (var color in NeonPalette)
        {
            if (!usedCounts.ContainsKey(color))
            {
                return color;
            }
        }

        var bestColor = NeonPalette[0];
        var bestCount = int.MaxValue;
        foreach (var color in NeonPalette)
        {
            var count = usedCounts.GetValueOrDefault(color);
            if (count < bestCount)
            {
                bestCount = count;
                bestColor = color;
            }
        }

        return bestColor;
    }

    private static bool TryNormalizeHexColor(string? raw, out string normalized)
    {
        normalized = string.Empty;
        if (string.IsNullOrWhiteSpace(raw))
        {
            return false;
        }

        var trimmed = raw.Trim();
        if (trimmed.Length != 7 || trimmed[0] != '#')
        {
            return false;
        }

        for (var i = 1; i < 7; i++)
        {
            if (!Uri.IsHexDigit(trimmed[i]))
            {
                return false;
            }
        }

        normalized = trimmed.ToLowerInvariant();
        return true;
    }

    private static string TruncateSafe(string value, int maxLength)
    {
        if (value.Length <= maxLength)
        {
            return value;
        }

        var cut = maxLength;
        if (cut > 0 && char.IsHighSurrogate(value[cut - 1]))
        {
            cut--;
        }

        return value[..cut];
    }

    private string GenerateUniqueRoomCode()
    {
        for (var attempt = 0; attempt < 256; attempt++)
        {
            var code = GenerateRoomCode();
            if (!_rooms.ContainsKey(code))
            {
                return code;
            }
        }

        return GenerateRoomCode();
    }

    private static string GenerateRoomCode()
    {
        Span<char> chars = stackalloc char[CodeLength];
        for (var i = 0; i < CodeLength; i++)
        {
            chars[i] = CodeAlphabet[RandomNumberGenerator.GetInt32(CodeAlphabet.Length)];
        }

        return new string(chars);
    }

    private static string GenerateToken()
    {
        return Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
    }
}

public sealed class PartyTickService : BackgroundService
{
    private const double TurnBasedTickIntervalSeconds = 0.5;
    private const double CleanupIntervalSeconds = 30.0;
    private const double MaxRealtimeStepSeconds = 0.1;
    private const double MaxTurnBasedStepSeconds = 2.0;

    private readonly PartyRoomManager _roomManager;
    private readonly ILogger<PartyTickService> _logger;
    private readonly Dictionary<string, double> _turnBasedAccumulators = new(StringComparer.OrdinalIgnoreCase);

    public PartyTickService(PartyRoomManager roomManager, ILogger<PartyTickService> logger)
    {
        _roomManager = roomManager;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(33));
        var lastTimestamp = Stopwatch.GetTimestamp();
        var cleanupAccumulator = 0.0;

        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                var nowTimestamp = Stopwatch.GetTimestamp();
                var rawDt = Stopwatch.GetElapsedTime(lastTimestamp, nowTimestamp).TotalSeconds;
                lastTimestamp = nowTimestamp;

                if (!double.IsFinite(rawDt) || rawDt <= 0.0)
                {
                    rawDt = 0.033;
                }

                var realtimeDt = Math.Min(rawDt, MaxRealtimeStepSeconds);
                var turnBasedDt = Math.Min(rawDt, MaxTurnBasedStepSeconds);
                cleanupAccumulator += rawDt;

                var rooms = _roomManager.GetAllRooms();
                var activeCodes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                foreach (var room in rooms)
                {
                    activeCodes.Add(room.RoomCode);
                    try
                    {
                        await TickRoomAsync(room, realtimeDt, turnBasedDt, stoppingToken);
                    }
                    catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                    {
                        return;
                    }
                    catch (Exception ex)
                    {
                        _logger.LogError(ex, "Error ticking party room {RoomCode}", room.RoomCode);
                    }
                }

                if (cleanupAccumulator >= CleanupIntervalSeconds)
                {
                    cleanupAccumulator = 0.0;
                    CleanupExpiredRooms(rooms, activeCodes);
                }
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Graceful shutdown.
        }
    }

    private async Task TickRoomAsync(
        ManagedPartyRoom room,
        double realtimeDt,
        double turnBasedDt,
        CancellationToken stoppingToken)
    {
        bool isRealtime;
        bool hasActiveGame;

        lock (room.SyncLock)
        {
            hasActiveGame = room.Phase == PartyHubPhase.InGame && room.ActiveGame is not null && !room.Clients.IsEmpty;
            isRealtime = hasActiveGame && room.ActiveGame!.IsRealtime;
        }

        if (!hasActiveGame)
        {
            _turnBasedAccumulators.Remove(room.RoomCode);
            return;
        }

        if (isRealtime)
        {
            _turnBasedAccumulators.Remove(room.RoomCode);

            var changed = false;
            var finished = false;
            var ticked = false;

            lock (room.SyncLock)
            {
                if (room.Phase == PartyHubPhase.InGame &&
                    room.ActiveGame is { IsRealtime: true } engine &&
                    !room.Clients.IsEmpty)
                {
                    ticked = true;
                    changed = engine.Tick(realtimeDt);
                    finished = engine.IsFinished;
                    if (finished)
                    {
                        _roomManager.CompleteActiveGame(room);
                    }
                    else if (changed)
                    {
                        room.Touch();
                    }
                }
            }

            if (!ticked)
            {
                return;
            }

            if (finished)
            {
                await _roomManager.BroadcastStateAsync(room, stoppingToken);
            }
            else
            {
                if (changed)
                {
                    await _roomManager.BroadcastStateAsync(room, stoppingToken);
                }

                await _roomManager.BroadcastCurveFrameAsync(room, realtimeDt, stoppingToken);
            }

            return;
        }

        var accumulated = _turnBasedAccumulators.GetValueOrDefault(room.RoomCode) + turnBasedDt;
        if (accumulated < TurnBasedTickIntervalSeconds)
        {
            _turnBasedAccumulators[room.RoomCode] = accumulated;
            return;
        }

        _turnBasedAccumulators[room.RoomCode] = 0.0;

        var turnChanged = false;
        var turnFinished = false;

        lock (room.SyncLock)
        {
            if (room.Phase == PartyHubPhase.InGame &&
                room.ActiveGame is { IsRealtime: false } engine &&
                !room.Clients.IsEmpty)
            {
                turnChanged = engine.Tick(accumulated);
                turnFinished = engine.IsFinished;
                if (turnFinished)
                {
                    _roomManager.CompleteActiveGame(room);
                }
                else if (turnChanged)
                {
                    room.Touch();
                }
            }
        }

        if (turnChanged || turnFinished)
        {
            await _roomManager.BroadcastStateAsync(room, stoppingToken);
        }
    }

    private void CleanupExpiredRooms(IReadOnlyCollection<ManagedPartyRoom> rooms, HashSet<string> activeCodes)
    {
        var now = DateTimeOffset.UtcNow;
        foreach (var room in rooms)
        {
            bool remove;
            lock (room.SyncLock)
            {
                remove = _roomManager.IsExpired(room, now);
            }

            if (remove)
            {
                _roomManager.RemoveRoom(room.RoomCode);
                _turnBasedAccumulators.Remove(room.RoomCode);
            }
        }

        if (_turnBasedAccumulators.Count > activeCodes.Count)
        {
            var staleCodes = _turnBasedAccumulators.Keys
                .Where(code => !activeCodes.Contains(code))
                .ToList();

            foreach (var staleCode in staleCodes)
            {
                _turnBasedAccumulators.Remove(staleCode);
            }
        }
    }
}
