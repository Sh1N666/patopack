using System.Globalization;
using System.Net.WebSockets;
using System.Runtime.CompilerServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Karty.Party;

public sealed class PartyWebSocketHandler
{
    private const int MaxMessageBytes = 512 * 1024;
    private const int FastCurveInputMaxBytes = 512;
    private const int ReceiveBufferBytes = 4096;
    private const int MaxPlayerNameLength = 20;
    private const int MaxAvatarLength = 12;
    private const int MaxReactionLabelLength = 20;
    private const string HostPlayerId = "host";
    private const string HostReactionColor = "#facc15";

    private static readonly TimeSpan ReactionCooldown = TimeSpan.FromMilliseconds(1500);
    private static readonly TimeSpan SoundCooldown = TimeSpan.FromMilliseconds(2000);

    private static readonly JsonElement EmptyObjectElement = CreateEmptyObjectElement();

    private static readonly Dictionary<string, string> AllowedSounds = new(StringComparer.OrdinalIgnoreCase)
    {
        ["airhorn"] = "airhorn",
        ["vineBoom"] = "vineBoom",
        ["sadTrombone"] = "sadTrombone",
        ["siren"] = "siren",
        ["shatter"] = "shatter",
        ["drumroll"] = "drumroll",
        ["rouletteTick"] = "rouletteTick",
        ["fanfare"] = "fanfare",
        ["crash"] = "crash",
        ["powerup"] = "powerup",
        ["countdown"] = "countdown",
        ["buzzer"] = "buzzer",
        ["organSting"] = "organSting"
    };

    private static readonly Dictionary<string, string> AllowedReactionEmojis = BuildAllowedReactionEmojiMap();

    private sealed record LastGameEntry(string GameId, PartyGameConfig? Config);

    private readonly PartyRoomManager _roomManager;
    private readonly ILogger<PartyWebSocketHandler> _logger;
    private readonly ConditionalWeakTable<ManagedPartyRoom, LastGameEntry> _lastGames = new();

    public PartyWebSocketHandler(
        PartyRoomManager roomManager,
        ILogger<PartyWebSocketHandler> logger)
    {
        _roomManager = roomManager;
        _logger = logger;
    }

    public async Task HandleAsync(HttpContext context)
    {
        if (!context.WebSockets.IsWebSocketRequest)
        {
            context.Response.StatusCode = StatusCodes.Status400BadRequest;
            await context.Response.WriteAsync("WebSocket request required.");
            return;
        }

        var roomCode = context.Request.Query["room"].ToString().Trim().ToUpperInvariant();
        var role = context.Request.Query["role"].ToString().Trim().ToLowerInvariant();
        var token = context.Request.Query["token"].ToString().Trim();
        var name = context.Request.Query["name"].ToString().Trim();
        var avatar = context.Request.Query["avatar"].ToString().Trim();
        var color = context.Request.Query["color"].ToString().Trim();

        if (string.IsNullOrEmpty(role))
        {
            role = "player";
        }

        var socket = await context.WebSockets.AcceptWebSocketAsync();
        var room = _roomManager.GetRoom(roomCode);
        if (room is null)
        {
            await SendRawErrorAndCloseAsync(socket, "Pokój nie istnieje lub wygasł.", WebSocketCloseStatus.PolicyViolation);
            return;
        }

        bool isHost;
        if (role == "host")
        {
            if (string.IsNullOrEmpty(token) || !TokensEqual(token, room.HostToken))
            {
                await SendRawErrorAndCloseAsync(socket, "Nieprawidłowy token hosta.", WebSocketCloseStatus.PolicyViolation);
                return;
            }

            isHost = true;
        }
        else
        {
            role = "player";
            isHost = false;
            if (string.IsNullOrEmpty(token))
            {
                token = Guid.NewGuid().ToString("N");
            }
        }

        string? playerId = null;
        string? joinedToastName = null;
        var stateChanged = false;

        if (!isHost)
        {
            var safeAvatar = SanitizeAvatar(avatar);
            var safeColor = SanitizeColor(color);

            lock (room.SyncLock)
            {
                var existing = FindPlayerByToken(room, token);
                if (existing is not null)
                {
                    var reconnected = _roomManager.AddOrReconnectPlayer(
                        room,
                        token,
                        existing.Name,
                        existing.Avatar,
                        existing.Color);
                    playerId = reconnected.Id;
                    stateChanged = true;
                }
                else if (!string.IsNullOrWhiteSpace(name))
                {
                    var safeName = SanitizeName(name);
                    if (!string.IsNullOrEmpty(safeName))
                    {
                        var added = _roomManager.AddOrReconnectPlayer(room, token, safeName, safeAvatar, safeColor);
                        playerId = added.Id;
                        joinedToastName = added.Name;
                        stateChanged = true;
                    }
                }

                room.Touch();
            }
        }
        else
        {
            lock (room.SyncLock)
            {
                room.Touch();
            }
        }

        var client = new PartySocketClient(socket, token, role, isHost, playerId);
        room.Clients[client.ConnectionId] = client;

        try
        {
            if (stateChanged)
            {
                await _roomManager.BroadcastStateAsync(room, context.RequestAborted);
                if (joinedToastName is not null)
                {
                    await _roomManager.BroadcastToastAsync(
                        room,
                        $"{joinedToastName} wbił(a) do pokoju.",
                        "info",
                        context.RequestAborted);
                }
            }
            else
            {
                await _roomManager.SendStateAsync(room, client, context.RequestAborted);
            }

            var buffer = new byte[ReceiveBufferBytes];
            using var ms = new MemoryStream();

            while (socket.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
            {
                var result = await socket.ReceiveAsync(buffer.AsMemory(), context.RequestAborted);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    break;
                }

                if (result.EndOfMessage)
                {
                    if (result.MessageType != WebSocketMessageType.Text || result.Count == 0)
                    {
                        continue;
                    }

                    if (TryHandleFastCurveInput(room, client, buffer.AsSpan(0, result.Count)))
                    {
                        continue;
                    }

                    await HandleMessageAsync(room, client, buffer.AsMemory(0, result.Count));
                    continue;
                }

                ms.SetLength(0);
                var tooLarge = result.Count > MaxMessageBytes;
                if (!tooLarge && result.Count > 0)
                {
                    ms.Write(buffer, 0, result.Count);
                }

                do
                {
                    result = await socket.ReceiveAsync(buffer.AsMemory(), context.RequestAborted);
                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        break;
                    }

                    if (ms.Length + result.Count > MaxMessageBytes)
                    {
                        tooLarge = true;
                    }
                    else if (!tooLarge && result.Count > 0)
                    {
                        ms.Write(buffer, 0, result.Count);
                    }
                } while (!result.EndOfMessage);

                if (result.MessageType == WebSocketMessageType.Close)
                {
                    break;
                }

                if (tooLarge)
                {
                    await _roomManager.SendErrorAsync(
                        client,
                        "Wiadomość przekracza dozwolony rozmiar (512 KB).",
                        context.RequestAborted);
                    continue;
                }

                if (result.MessageType != WebSocketMessageType.Text || ms.Length == 0)
                {
                    continue;
                }

                var payloadMemory = ms.GetBuffer().AsMemory(0, (int)ms.Length);
                if (TryHandleFastCurveInput(room, client, payloadMemory.Span))
                {
                    continue;
                }

                await HandleMessageAsync(room, client, payloadMemory);
            }
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            // Normal shutdown or client abort.
        }
        catch (WebSocketException)
        {
            // Abrupt client disconnect.
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Party WebSocket error in room {RoomCode}", room.RoomCode);
        }
        finally
        {
            room.Clients.TryRemove(client.ConnectionId, out _);

            var disconnectedPlayerId = client.PlayerId;
            if (!string.IsNullOrEmpty(disconnectedPlayerId))
            {
                var stillConnectedElsewhere = room.Clients.Values.Any(c =>
                    c.PlayerId == disconnectedPlayerId &&
                    c.Socket.State == WebSocketState.Open);

                if (!stillConnectedElsewhere)
                {
                    var markedOffline = false;
                    lock (room.SyncLock)
                    {
                        var player = room.Players.FirstOrDefault(p => p.Id == disconnectedPlayerId);
                        if (player is not null && player.IsConnected)
                        {
                            player.IsConnected = false;
                            markedOffline = true;
                        }

                        room.Touch();
                    }

                    if (markedOffline)
                    {
                        await _roomManager.BroadcastStateAsync(room, CancellationToken.None);
                    }
                }
            }

            await TryCloseGracefullyAsync(socket);
            client.SendLock.Dispose();
        }
    }

    private static bool TryHandleFastCurveInput(
        ManagedPartyRoom room,
        PartySocketClient client,
        ReadOnlySpan<byte> utf8Bytes)
    {
        if (utf8Bytes.Length > FastCurveInputMaxBytes || utf8Bytes.IndexOf("curve_input"u8) < 0)
        {
            return false;
        }

        var isCurveInput = false;
        var dir = 0;
        var boost = false;

        try
        {
            var reader = new Utf8JsonReader(utf8Bytes);
            if (!reader.Read() || reader.TokenType != JsonTokenType.StartObject)
            {
                return false;
            }

            while (reader.Read())
            {
                if (reader.TokenType == JsonTokenType.EndObject)
                {
                    break;
                }

                if (reader.TokenType != JsonTokenType.PropertyName)
                {
                    return false;
                }

                if (reader.ValueTextEquals("type"u8))
                {
                    if (!reader.Read() || reader.TokenType != JsonTokenType.String || !reader.ValueTextEquals("curve_input"u8))
                    {
                        return false;
                    }

                    isCurveInput = true;
                }
                else if (reader.ValueTextEquals("dir"u8))
                {
                    if (!reader.Read())
                    {
                        return false;
                    }

                    if (reader.TokenType == JsonTokenType.Number)
                    {
                        if (reader.TryGetInt32(out var intDir))
                        {
                            dir = intDir;
                        }
                        else if (reader.TryGetDouble(out var dblDir) && double.IsFinite(dblDir))
                        {
                            dir = dblDir < -1 ? -1 : (dblDir > 1 ? 1 : (int)Math.Round(dblDir));
                        }
                    }
                    else if (reader.TokenType is JsonTokenType.StartObject or JsonTokenType.StartArray)
                    {
                        reader.Skip();
                    }
                }
                else if (reader.ValueTextEquals("boost"u8))
                {
                    if (!reader.Read())
                    {
                        return false;
                    }

                    boost = reader.TokenType == JsonTokenType.True;
                    if (reader.TokenType is JsonTokenType.StartObject or JsonTokenType.StartArray)
                    {
                        reader.Skip();
                    }
                }
                else
                {
                    if (!reader.Read())
                    {
                        return false;
                    }

                    if (reader.TokenType is JsonTokenType.StartObject or JsonTokenType.StartArray)
                    {
                        reader.Skip();
                    }
                }
            }
        }
        catch (JsonException)
        {
            return false;
        }

        if (!isCurveInput)
        {
            return false;
        }

        DispatchCurveInput(room, client, dir, boost);
        return true;
    }

    private static void DispatchCurveInput(ManagedPartyRoom room, PartySocketClient client, int dir, bool boost)
    {
        var playerId = client.PlayerId;
        var game = room.ActiveGame;
        if (playerId is null || game is not { IsRealtime: true })
        {
            return;
        }

        var clampedDir = dir < -1 ? -1 : (dir > 1 ? 1 : dir);
        game.HandleFastInput(playerId, clampedDir, boost);
    }

    private async Task HandleMessageAsync(ManagedPartyRoom room, PartySocketClient client, ReadOnlyMemory<byte> utf8Bytes)
    {
        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(utf8Bytes);
        }
        catch (JsonException)
        {
            await _roomManager.SendErrorAsync(client, "Nieprawidłowy format JSON.");
            return;
        }

        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                await _roomManager.SendErrorAsync(client, "Oczekiwano obiektu JSON.");
                return;
            }

            if (!TryGetPropertyIgnoreCase(root, "type", out var typeProp) ||
                typeProp.ValueKind != JsonValueKind.String)
            {
                await _roomManager.SendErrorAsync(client, "Brak wymaganego pola 'type'.");
                return;
            }

            var type = (typeProp.GetString() ?? string.Empty).Trim().ToLowerInvariant();
            switch (type)
            {
                case "ping":
                    await _roomManager.SendJsonAsync(client, new { type = "pong" });
                    break;

                case "join":
                    await HandleJoinAsync(room, client, root);
                    break;

                case "start_game":
                    await HandleStartGameAsync(room, client, root);
                    break;

                case "spin_roulette":
                    await HandleSpinRouletteAsync(room, client);
                    break;

                case "rematch":
                    await HandleRematchAsync(room, client);
                    break;

                case "return_to_hub":
                    await HandleReturnToHubAsync(room, client);
                    break;

                case "kick_player":
                    await HandleKickPlayerAsync(room, client, root);
                    break;

                case "game_action":
                    await HandleGameActionAsync(room, client, root);
                    break;

                case "curve_input":
                    HandleCurveInputFallback(room, client, root);
                    break;

                case "reaction":
                    await HandleReactionAsync(room, client, root);
                    break;

                case "soundboard":
                    await HandleSoundboardAsync(room, client, root);
                    break;

                default:
                    await _roomManager.SendErrorAsync(client, $"Nieznana komenda: {type}");
                    break;
            }
        }
    }

    private async Task HandleJoinAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        if (client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Host TV nie może dołączyć jako gracz.");
            return;
        }

        var rawName = GetStringProperty(root, "name");
        var safeName = SanitizeName(rawName);
        if (string.IsNullOrWhiteSpace(safeName))
        {
            await _roomManager.SendErrorAsync(client, "Podaj poprawny nick.");
            return;
        }

        var safeAvatar = SanitizeAvatar(GetStringProperty(root, "avatar"));
        var safeColor = SanitizeColor(GetStringProperty(root, "color"));

        var addedNew = false;
        string displayName;

        lock (room.SyncLock)
        {
            var existing = FindPlayerByToken(room, client.Token);
            var player = _roomManager.AddOrReconnectPlayer(
                room,
                client.Token,
                safeName,
                safeAvatar ?? existing?.Avatar,
                safeColor ?? existing?.Color);

            client.PlayerId = player.Id;
            displayName = player.Name;
            addedNew = existing is null;
            room.Touch();
        }

        await _roomManager.BroadcastStateAsync(room);
        if (addedNew)
        {
            await _roomManager.BroadcastToastAsync(room, $"{displayName} wbił(a) do pokoju.", "info");
        }
    }

    private async Task HandleStartGameAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może uruchomić grę.");
            return;
        }

        var gameId = GetStringProperty(root, "gameId");
        if (string.IsNullOrWhiteSpace(gameId))
        {
            await _roomManager.SendErrorAsync(client, "Brak wymaganego pola 'gameId'.");
            return;
        }

        PartyGameConfig? config = null;
        if (TryGetPropertyIgnoreCase(root, "config", out var configEl) &&
            configEl.ValueKind != JsonValueKind.Null &&
            configEl.ValueKind != JsonValueKind.Undefined)
        {
            if (configEl.ValueKind != JsonValueKind.Object)
            {
                await _roomManager.SendErrorAsync(client, "Nieprawidłowa konfiguracja gry.");
                return;
            }

            try
            {
                config = configEl.Deserialize<PartyGameConfig>(PartyRoomManager.JsonOptions);
            }
            catch (JsonException)
            {
                await _roomManager.SendErrorAsync(client, "Nieprawidłowa konfiguracja gry.");
                return;
            }
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            var trimmedGameId = gameId.Trim();
            result = _roomManager.StartGame(room, trimmedGameId, config);
            if (result.Ok)
            {
                var canonicalGameId = room.ActiveGameId ?? trimmedGameId;
                _lastGames.AddOrUpdate(room, new LastGameEntry(canonicalGameId, config?.Clone()));
                room.Touch();
            }
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie udało się uruchomić gry.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleSpinRouletteAsync(ManagedPartyRoom room, PartySocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może zakręcić ruletką.");
            return;
        }

        PartyRouletteDto? roulette;
        lock (room.SyncLock)
        {
            roulette = _roomManager.SpinRoulette(room);
            if (roulette is not null)
            {
                room.Touch();
            }
        }

        if (roulette is null)
        {
            await _roomManager.SendErrorAsync(client, "Nie można teraz zakręcić ruletką.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
        await _roomManager.BroadcastSoundAsync(room, "drumroll");
        await _roomManager.BroadcastToastAsync(room, "Koło fortuny się kręci! Zaraz będzie rozpierdol...", "info");
    }

    private async Task HandleRematchAsync(ManagedPartyRoom room, PartySocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może uruchomić rewanż.");
            return;
        }

        (bool Ok, string? Error) result;

        lock (room.SyncLock)
        {
            string? lastGameId;
            PartyGameConfig? lastConfig = null;

            if (_lastGames.TryGetValue(room, out var lastEntry))
            {
                lastGameId = lastEntry.GameId;
                lastConfig = lastEntry.Config?.Clone();
            }
            else
            {
                lastGameId = room.ActiveGameId ?? room.GamesPlayedHistory.LastOrDefault()?.GameId;
            }

            if (string.IsNullOrWhiteSpace(lastGameId))
            {
                result = (false, "Brak ostatniej gry do rewanżu.");
            }
            else
            {
                result = _roomManager.StartGame(room, lastGameId, lastConfig);
                if (result.Ok)
                {
                    var canonicalGameId = room.ActiveGameId ?? lastGameId;
                    _lastGames.AddOrUpdate(room, new LastGameEntry(canonicalGameId, lastConfig?.Clone()));
                    room.Touch();
                }
            }
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie udało się uruchomić rewanżu.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
        await _roomManager.BroadcastToastAsync(room, "Rewanż odpalony! Tym razem się nie zesrajcie.", "info");
    }

    private async Task HandleReturnToHubAsync(ManagedPartyRoom room, PartySocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może wrócić do lobby.");
            return;
        }

        lock (room.SyncLock)
        {
            _roomManager.ReturnToHub(room);
            room.Touch();
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleKickPlayerAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może wyrzucić gracza.");
            return;
        }

        var targetPlayerId = GetStringProperty(root, "playerId");
        if (string.IsNullOrWhiteSpace(targetPlayerId))
        {
            await _roomManager.SendErrorAsync(client, "Brak wymaganego pola 'playerId'.");
            return;
        }

        string? kickedName = null;
        var found = false;

        lock (room.SyncLock)
        {
            var idx = room.Players.FindIndex(p => p.Id == targetPlayerId);
            if (idx >= 0)
            {
                kickedName = room.Players[idx].Name;
                room.Players.RemoveAt(idx);
                found = true;
                room.Touch();
            }
        }

        if (!found)
        {
            await _roomManager.SendErrorAsync(client, "Nie znaleziono takiego gracza.");
            return;
        }

        var kickedSockets = room.Clients.Values
            .Where(c => c.PlayerId == targetPlayerId)
            .ToArray();

        foreach (var kicked in kickedSockets)
        {
            kicked.PlayerId = null;
            await _roomManager.SendErrorAsync(kicked, "Zostałeś wyjebany z pokoju przez hosta.");
            await TryCloseGracefullyAsync(kicked.Socket);
        }

        await _roomManager.BroadcastStateAsync(room);
        if (kickedName is not null)
        {
            await _roomManager.BroadcastToastAsync(room, $"{kickedName} wyleciał(a) z pokoju.", "warning");
        }
    }

    private async Task HandleGameActionAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        var action = GetStringProperty(root, "action");
        if (string.IsNullOrWhiteSpace(action))
        {
            await _roomManager.SendErrorAsync(client, "Brak wymaganego pola 'action'.");
            return;
        }

        var payloadEl = TryGetPropertyIgnoreCase(root, "payload", out var rawPayload) &&
                        rawPayload.ValueKind != JsonValueKind.Null &&
                        rawPayload.ValueKind != JsonValueKind.Undefined
            ? rawPayload
            : EmptyObjectElement;

        (bool Ok, string? Error) result;

        lock (room.SyncLock)
        {
            var game = room.ActiveGame;
            if (game is not null && room.Phase == PartyHubPhase.InGame)
            {
                result = game.HandleCommand(client.PlayerId, client.IsHost, action.Trim(), payloadEl);
                if (result.Ok)
                {
                    if (game.IsFinished)
                    {
                        _roomManager.CompleteActiveGame(room);
                    }

                    room.Touch();
                }
            }
            else
            {
                result = (false, "Brak aktywnej gry.");
            }
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można wykonać tej akcji.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private static void HandleCurveInputFallback(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        var dir = 0;
        if (TryGetPropertyIgnoreCase(root, "dir", out var dirProp) && dirProp.ValueKind == JsonValueKind.Number)
        {
            if (dirProp.TryGetInt32(out var intDir))
            {
                dir = intDir;
            }
            else if (dirProp.TryGetDouble(out var dblDir) && double.IsFinite(dblDir))
            {
                dir = dblDir < -1 ? -1 : (dblDir > 1 ? 1 : (int)Math.Round(dblDir));
            }
        }

        var boost = TryGetPropertyIgnoreCase(root, "boost", out var boostProp) &&
                    boostProp.ValueKind == JsonValueKind.True;

        DispatchCurveInput(room, client, dir, boost);
    }

    private async Task HandleReactionAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        var rawEmoji = GetStringProperty(root, "emoji")?.Trim();
        if (!TryResolveReactionEmoji(rawEmoji, out var canonicalEmoji))
        {
            await _roomManager.SendErrorAsync(client, "Nieprawidłowa reakcja emoji.");
            return;
        }

        var label = SanitizeReactionLabel(GetStringProperty(root, "label"));
        var now = DateTimeOffset.UtcNow;
        var senderId = HostPlayerId;
        var senderName = "TV";
        var senderColor = HostReactionColor;
        string? error = null;

        lock (room.SyncLock)
        {
            if (client.IsHost && string.IsNullOrEmpty(client.PlayerId))
            {
                room.Touch();
            }
            else if (!string.IsNullOrEmpty(client.PlayerId))
            {
                var player = room.Players.FirstOrDefault(p => p.Id == client.PlayerId);
                if (player is null)
                {
                    error = "Nie znaleziono gracza.";
                }
                else if (now - player.LastReactionAt < ReactionCooldown)
                {
                    error = "Zwolnij trochę — reakcje mają cooldown 1,5 s.";
                }
                else
                {
                    player.LastReactionAt = now;
                    senderId = player.Id;
                    senderName = player.Name;
                    senderColor = player.Color;
                    room.Touch();
                }
            }
            else
            {
                error = "Najpierw dołącz do pokoju jako gracz.";
            }
        }

        if (error is not null)
        {
            await _roomManager.SendErrorAsync(client, error);
            return;
        }

        await _roomManager.BroadcastReactionAsync(room, senderId, senderName, canonicalEmoji, senderColor, label);
    }

    private async Task HandleSoundboardAsync(ManagedPartyRoom room, PartySocketClient client, JsonElement root)
    {
        var rawSound = GetStringProperty(root, "sound")?.Trim();
        if (string.IsNullOrEmpty(rawSound) || !AllowedSounds.TryGetValue(rawSound, out var canonicalSound))
        {
            await _roomManager.SendErrorAsync(client, "Nieznany dźwięk soundboardu.");
            return;
        }

        var now = DateTimeOffset.UtcNow;
        string? senderId = HostPlayerId;
        string? senderName = "TV";
        string? error = null;

        lock (room.SyncLock)
        {
            if (client.IsHost && string.IsNullOrEmpty(client.PlayerId))
            {
                room.Touch();
            }
            else if (!string.IsNullOrEmpty(client.PlayerId))
            {
                var player = room.Players.FirstOrDefault(p => p.Id == client.PlayerId);
                if (player is null)
                {
                    error = "Nie znaleziono gracza.";
                }
                else if (now - player.LastSoundAt < SoundCooldown)
                {
                    error = "Zwolnij trochę — soundboard ma cooldown 2 s.";
                }
                else
                {
                    player.LastSoundAt = now;
                    senderId = player.Id;
                    senderName = player.Name;
                    room.Touch();
                }
            }
            else
            {
                error = "Najpierw dołącz do pokoju jako gracz.";
            }
        }

        if (error is not null)
        {
            await _roomManager.SendErrorAsync(client, error);
            return;
        }

        await _roomManager.BroadcastSoundAsync(room, canonicalSound, senderId, senderName);
    }

    private static PartyPlayer? FindPlayerByToken(ManagedPartyRoom room, string token)
    {
        if (string.IsNullOrEmpty(token))
        {
            return null;
        }

        foreach (var player in room.Players)
        {
            if (!string.IsNullOrEmpty(player.Token) && TokensEqual(player.Token, token))
            {
                return player;
            }
        }

        return null;
    }

    private static bool TryResolveReactionEmoji(string? rawEmoji, out string canonicalEmoji)
    {
        if (string.IsNullOrEmpty(rawEmoji))
        {
            canonicalEmoji = string.Empty;
            return false;
        }

        if (AllowedReactionEmojis.TryGetValue(rawEmoji, out var found))
        {
            canonicalEmoji = found;
            return true;
        }

        var stripped = rawEmoji.Replace("\uFE0F", string.Empty, StringComparison.Ordinal);
        if (AllowedReactionEmojis.TryGetValue(stripped, out found))
        {
            canonicalEmoji = found;
            return true;
        }

        canonicalEmoji = string.Empty;
        return false;
    }

    private static Dictionary<string, string> BuildAllowedReactionEmojiMap()
    {
        string[] emojis =
        [
            "😂", "🤣", "💀", "☠️", "🔥", "💩", "🤡", "🤮", "🤢", "😭",
            "😱", "🤯", "😈", "👀", "🫡", "👏", "🙌", "🍻", "🍺", "🥂",
            "🥃", "🎉", "🎊", "💣", "💥", "⚡", "💯", "👑", "🏆", "🥇",
            "💔", "❤️", "❤️‍🔥", "🖤", "🖕", "👎", "👍", "🤝", "🙏", "🤨",
            "🫠", "😬", "😤", "😡", "🤬", "🥶", "🐀", "🐍", "🎯", "🎨",
            "🤥", "⚠️", "🚨", "🍿", "🧠", "🧻", "🪦", "🚀", "😅", "🙄",
            "🤭", "🫣", "🧐", "😎", "🤠", "🥳", "🥴", "😵", "😵‍💫", "👻",
            "👺", "👹", "🎭", "🤌", "🙃", "😐", "😑", "🥱", "😴", "🤔",
            "😮", "😲", "😩", "😫", "🤑", "🧂", "🪓", "🗡️", "🧯", "🚑",
            "🚒", "🚔", "🔔", "📢", "📣", "🎵", "🥁", "🎺", "🎻", "⭐",
            "✨", "❌", "✅"
        ];

        var map = new Dictionary<string, string>(emojis.Length * 2, StringComparer.Ordinal);
        foreach (var emoji in emojis)
        {
            map.TryAdd(emoji, emoji);
            var stripped = emoji.Replace("\uFE0F", string.Empty, StringComparison.Ordinal);
            map.TryAdd(stripped, emoji);
        }

        return map;
    }

    private static string SanitizeName(string? name) => SanitizeText(name, MaxPlayerNameLength);

    private static string? SanitizeAvatar(string? avatar)
    {
        var cleaned = SanitizeText(avatar, MaxAvatarLength);
        if (string.IsNullOrEmpty(cleaned))
        {
            return null;
        }

        if (cleaned.IndexOfAny(['<', '>', '"', '\'', '&']) >= 0)
        {
            return null;
        }

        return cleaned;
    }

    private static string? SanitizeColor(string? color)
    {
        if (string.IsNullOrWhiteSpace(color))
        {
            return null;
        }

        var trimmed = color.Trim();
        if ((trimmed.Length == 4 || trimmed.Length == 7) && trimmed[0] == '#')
        {
            for (var i = 1; i < trimmed.Length; i++)
            {
                if (!char.IsAsciiHexDigit(trimmed[i]))
                {
                    return null;
                }
            }

            return trimmed.ToLowerInvariant();
        }

        return null;
    }

    private static string? SanitizeReactionLabel(string? label)
    {
        var cleaned = SanitizeText(label, MaxReactionLabelLength);
        return string.IsNullOrEmpty(cleaned) ? null : cleaned;
    }

    private static string SanitizeText(string? input, int maxLength)
    {
        if (string.IsNullOrWhiteSpace(input))
        {
            return string.Empty;
        }

        var sb = new StringBuilder(Math.Min(input.Length, maxLength * 2));
        var prevSpace = false;

        foreach (var ch in input.Trim())
        {
            if (char.IsControl(ch))
            {
                if (ch is '\r' or '\n' or '\t' && !prevSpace && sb.Length > 0)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }

                continue;
            }

            if (char.IsWhiteSpace(ch))
            {
                if (!prevSpace && sb.Length > 0)
                {
                    sb.Append(' ');
                    prevSpace = true;
                }

                continue;
            }

            sb.Append(ch);
            prevSpace = false;
        }

        var cleaned = sb.ToString().Trim();
        if (cleaned.Length <= maxLength)
        {
            return cleaned;
        }

        var enumerator = StringInfo.GetTextElementEnumerator(cleaned);
        var resultLen = 0;
        while (enumerator.MoveNext())
        {
            var element = enumerator.GetTextElement();
            if (resultLen + element.Length > maxLength)
            {
                break;
            }

            resultLen += element.Length;
        }

        return resultLen > 0 ? cleaned[..resultLen].TrimEnd() : string.Empty;
    }

    private static JsonElement CreateEmptyObjectElement()
    {
        using var doc = JsonDocument.Parse("{}");
        return doc.RootElement.Clone();
    }

    private static bool TokensEqual(string a, string b)
    {
        var bytesA = Encoding.UTF8.GetBytes(a);
        var bytesB = Encoding.UTF8.GetBytes(b);
        return CryptographicOperations.FixedTimeEquals(bytesA, bytesB);
    }

    private static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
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

        value = default;
        return false;
    }

    private static string? GetStringProperty(JsonElement obj, string name)
    {
        return TryGetPropertyIgnoreCase(obj, name, out var prop) && prop.ValueKind == JsonValueKind.String
            ? prop.GetString()
            : null;
    }

    private static async Task SendRawErrorAndCloseAsync(
        WebSocket socket,
        string message,
        WebSocketCloseStatus closeStatus)
    {
        try
        {
            if (socket.State == WebSocketState.Open)
            {
                var bytes = JsonSerializer.SerializeToUtf8Bytes(
                    new { type = "error", message },
                    PartyRoomManager.JsonOptions);
                await socket.SendAsync(bytes, WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);
                await socket.CloseAsync(closeStatus, message, CancellationToken.None);
            }
        }
        catch
        {
            // Ignore close errors.
        }
    }

    private static async Task TryCloseGracefullyAsync(WebSocket socket)
    {
        try
        {
            if (socket.State == WebSocketState.Open || socket.State == WebSocketState.CloseReceived)
            {
                await socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "Closed", CancellationToken.None);
            }
        }
        catch
        {
            // Ignore close errors.
        }
    }
}
