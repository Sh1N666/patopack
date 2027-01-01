using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Karty.Models;

namespace Karty.Services;

public sealed class SocketClient
{
    public string ConnectionId { get; } = Guid.NewGuid().ToString("N");
    public WebSocket Socket { get; }
    public string Token { get; }
    public string Role { get; }
    public bool IsHost { get; }
    public string? PlayerId { get; set; }
    public bool IsTvViewer => IsHost && string.IsNullOrEmpty(PlayerId);
    public SemaphoreSlim SendLock { get; } = new(1, 1);

    public SocketClient(WebSocket socket, string token, string role, bool isHost, string? playerId)
    {
        Socket = socket;
        Token = token;
        Role = role;
        IsHost = isHost;
        PlayerId = playerId;
    }
}

public sealed class ManagedRoom
{
    public string RoomCode { get; }
    public string HostToken { get; }
    public GameEngine Engine { get; }
    public ConcurrentDictionary<string, SocketClient> Clients { get; } = new();
    public object SyncLock { get; } = new();
    public DateTimeOffset CreatedAt { get; } = DateTimeOffset.UtcNow;
    public DateTimeOffset LastActivityAt { get; set; } = DateTimeOffset.UtcNow;

    public ManagedRoom(string roomCode, string hostToken, GameEngine engine)
    {
        RoomCode = roomCode;
        HostToken = hostToken;
        Engine = engine;
    }

    public void Touch() => LastActivityAt = DateTimeOffset.UtcNow;
}

public sealed class RoomManager
{
    private const string CodeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private const int CodeLength = 4;
    private static readonly TimeSpan InactiveRoomLifetime = TimeSpan.FromHours(6);

    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
    };

    private readonly ConcurrentDictionary<string, ManagedRoom> _rooms = new(StringComparer.OrdinalIgnoreCase);

    public (ManagedRoom Room, string HostToken, string? PlayerToken) CreateRoom(
        DeckRepository repo,
        string? hostName,
        bool hostPlays,
        RoomSettings? settings)
    {
        var roomSettings = settings?.Clone() ?? new RoomSettings();
        var (black, white) = repo.FilterCards(
            roomSettings.EnabledPacks,
            roomSettings.AllowedSpices,
            roomSettings.EnablePick2And3);

        var code = GenerateUniqueRoomCode();
        var engine = new GameEngine(code, black, white, roomSettings);
        engine.SetAvailablePacks(repo.GetAllPacks());

        var hostToken = GenerateToken();
        string? playerToken = null;

        if (hostPlays)
        {
            playerToken = hostToken;
            var safeHostName = string.IsNullOrWhiteSpace(hostName) ? "Host" : hostName.Trim();
            if (safeHostName.Length > 24)
            {
                safeHostName = safeHostName[..24];
            }

            engine.AddPlayer(safeHostName, playerToken, isHost: true);
        }

        var room = new ManagedRoom(code, hostToken, engine);
        while (!_rooms.TryAdd(room.RoomCode, room))
        {
            code = GenerateUniqueRoomCode();
            engine = new GameEngine(code, black, white, roomSettings.Clone());
            engine.SetAvailablePacks(repo.GetAllPacks());
            if (hostPlays && playerToken is not null)
            {
                var safeHostName = string.IsNullOrWhiteSpace(hostName) ? "Host" : hostName.Trim();
                if (safeHostName.Length > 24)
                {
                    safeHostName = safeHostName[..24];
                }

                engine.AddPlayer(safeHostName, playerToken, isHost: true);
            }

            room = new ManagedRoom(code, hostToken, engine);
        }

        return (room, hostToken, playerToken);
    }

    public ManagedRoom? GetRoom(string? code)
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

    public IReadOnlyCollection<ManagedRoom> GetAllRooms() => _rooms.Values.ToArray();

    public async Task SendJsonAsync(SocketClient client, object payload, CancellationToken ct = default)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(payload, JsonOptions);
        await SendBytesAsync(client, bytes, ct);
    }

    public async Task SendStateAsync(ManagedRoom room, SocketClient client, CancellationToken ct = default)
    {
        RoomSnapshotDto snapshot;
        lock (room.SyncLock)
        {
            snapshot = room.Engine.GetSnapshot(client.Token, client.IsTvViewer);
            snapshot.IsHost = client.IsHost || snapshot.IsHost;
        }

        await SendJsonAsync(client, new { type = "state", room = snapshot }, ct);
    }

    public async Task BroadcastStateAsync(ManagedRoom room, CancellationToken ct = default)
    {
        var clients = room.Clients.Values.ToArray();
        if (clients.Length == 0)
        {
            return;
        }

        var payloads = new List<(SocketClient Client, byte[] Bytes)>(clients.Length);
        lock (room.SyncLock)
        {
            foreach (var client in clients)
            {
                if (client.Socket.State != WebSocketState.Open)
                {
                    continue;
                }

                var snapshot = room.Engine.GetSnapshot(client.Token, client.IsTvViewer);
                snapshot.IsHost = client.IsHost || snapshot.IsHost;
                var bytes = JsonSerializer.SerializeToUtf8Bytes(
                    new { type = "state", room = snapshot },
                    JsonOptions);
                payloads.Add((client, bytes));
            }
        }

        if (payloads.Count == 0)
        {
            return;
        }

        var tasks = payloads.Select(p => SendBytesAsync(p.Client, p.Bytes, ct));
        await Task.WhenAll(tasks);
    }

    public async Task BroadcastToastAsync(
        ManagedRoom room,
        string message,
        string level = "info",
        CancellationToken ct = default)
    {
        var clients = room.Clients.Values
            .Where(c => c.Socket.State == WebSocketState.Open)
            .ToArray();

        if (clients.Length == 0)
        {
            return;
        }

        var bytes = JsonSerializer.SerializeToUtf8Bytes(
            new { type = "toast", message, level },
            JsonOptions);

        var tasks = clients.Select(c => SendBytesAsync(c, bytes, ct));
        await Task.WhenAll(tasks);
    }

    public Task SendErrorAsync(SocketClient client, string message, CancellationToken ct = default)
    {
        return SendJsonAsync(client, new { type = "error", message }, ct);
    }

    public bool IsExpired(ManagedRoom room, DateTimeOffset now)
    {
        return room.Clients.IsEmpty && (now - room.LastActivityAt) > InactiveRoomLifetime;
    }

    private static async Task SendBytesAsync(SocketClient client, byte[] bytes, CancellationToken ct)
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

public sealed class RoomTickService : BackgroundService
{
    private readonly RoomManager _roomManager;
    private readonly ILogger<RoomTickService> _logger;

    public RoomTickService(RoomManager roomManager, ILogger<RoomTickService> logger)
    {
        _roomManager = roomManager;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var now = DateTimeOffset.UtcNow;
            var rooms = _roomManager.GetAllRooms();

            foreach (var room in rooms)
            {
                try
                {
                    bool remove;
                    bool shouldBroadcast = false;

                    lock (room.SyncLock)
                    {
                        remove = _roomManager.IsExpired(room, now);
                        if (!remove && !room.Clients.IsEmpty)
                        {
                            var phaseBefore = room.Engine.Phase;
                            var timerBefore = room.Engine.TimerRemaining;
                            var hasCountdown = room.Engine.Settings.RoundTimerSeconds > 0;

                            var changed = room.Engine.TickSecond();

                            var phaseAfter = room.Engine.Phase;
                            var timerAfter = room.Engine.TimerRemaining;

                            if (phaseAfter != phaseBefore)
                            {
                                room.Touch();
                            }

                            shouldBroadcast =
                                changed ||
                                phaseAfter != phaseBefore ||
                                ((phaseAfter == GamePhase.Playing || phaseAfter == GamePhase.Judging) &&
                                 hasCountdown &&
                                 timerAfter != timerBefore);
                        }
                    }

                    if (remove)
                    {
                        _roomManager.RemoveRoom(room.RoomCode);
                        continue;
                    }

                    if (shouldBroadcast)
                    {
                        await _roomManager.BroadcastStateAsync(room, stoppingToken);
                    }
                }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
                {
                    return;
                }
                catch (Exception ex)
                {
                    _logger.LogError(ex, "Error ticking room {RoomCode}", room.RoomCode);
                }
            }
        }
    }
}
