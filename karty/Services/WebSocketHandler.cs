using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Karty.Models;

namespace Karty.Services;

public sealed class WebSocketHandler
{
    private const int MaxMessageBytes = 64 * 1024;
    private const int MaxPlayerNameLength = 24;

    private readonly RoomManager _roomManager;
    private readonly DeckRepository _deckRepo;
    private readonly ILogger<WebSocketHandler> _logger;

    public WebSocketHandler(
        RoomManager roomManager,
        DeckRepository deckRepo,
        ILogger<WebSocketHandler> logger)
    {
        _roomManager = roomManager;
        _deckRepo = deckRepo;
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
        var token = context.Request.Query["token"].ToString().Trim();
        var role = context.Request.Query["role"].ToString().Trim().ToLowerInvariant();
        var name = context.Request.Query["name"].ToString().Trim();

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
        bool stateChanged = false;

        lock (room.SyncLock)
        {
            var existing = room.Engine.ReconnectPlayer(token);
            if (existing is not null)
            {
                playerId = existing.Id;
                room.Engine.SetPlayerConnected(existing.Id, true);
                stateChanged = true;
            }
            else if (!isHost && !string.IsNullOrWhiteSpace(name))
            {
                var safeName = SanitizeName(name);
                var added = room.Engine.AddPlayer(safeName, token, isHost: false);
                playerId = added.Id;
                joinedToastName = safeName;
                stateChanged = true;
            }

            room.Touch();
        }

        var client = new SocketClient(socket, token, role, isHost, playerId);
        room.Clients[client.ConnectionId] = client;

        try
        {
            if (stateChanged)
            {
                await _roomManager.BroadcastStateAsync(room, context.RequestAborted);
                if (joinedToastName is not null)
                {
                    await _roomManager.BroadcastToastAsync(room, $"{joinedToastName} dołączył(a) do gry.", "info", context.RequestAborted);
                }
            }
            else
            {
                await _roomManager.SendStateAsync(room, client, context.RequestAborted);
            }

            var buffer = new byte[4096];
            using var ms = new MemoryStream();

            while (socket.State == WebSocketState.Open && !context.RequestAborted.IsCancellationRequested)
            {
                ms.SetLength(0);
                WebSocketReceiveResult result;
                var tooLarge = false;

                do
                {
                    result = await socket.ReceiveAsync(buffer, context.RequestAborted);
                    if (result.MessageType == WebSocketMessageType.Close)
                    {
                        break;
                    }

                    if (ms.Length + result.Count > MaxMessageBytes)
                    {
                        tooLarge = true;
                    }
                    else if (result.Count > 0)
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
                    await _roomManager.SendErrorAsync(client, "Wiadomość przekracza dozwolony rozmiar.", context.RequestAborted);
                    continue;
                }

                if (result.MessageType != WebSocketMessageType.Text || ms.Length == 0)
                {
                    continue;
                }

                var rawJson = Encoding.UTF8.GetString(ms.GetBuffer(), 0, (int)ms.Length);
                await HandleMessageAsync(room, client, rawJson);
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
            _logger.LogError(ex, "WebSocket error in room {RoomCode}", room.RoomCode);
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
                    lock (room.SyncLock)
                    {
                        room.Engine.SetPlayerConnected(disconnectedPlayerId, false);
                        room.Touch();
                    }

                    await _roomManager.BroadcastStateAsync(room, CancellationToken.None);
                }
            }

            await TryCloseGracefullyAsync(socket);
            client.SendLock.Dispose();
        }
    }

    private async Task HandleMessageAsync(ManagedRoom room, SocketClient client, string rawJson)
    {
        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(rawJson);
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

                case "update_settings":
                    await HandleUpdateSettingsAsync(room, client, root);
                    break;

                case "start_game":
                    await HandleStartGameAsync(room, client);
                    break;

                case "submit_play":
                    await HandleSubmitPlayAsync(room, client, root);
                    break;

                case "mulligan":
                    await HandleMulliganAsync(room, client);
                    break;

                case "reveal_next":
                    await HandleRevealNextAsync(room, client);
                    break;

                case "reveal_all":
                    await HandleRevealAllAsync(room, client);
                    break;

                case "pick_winner":
                    await HandlePickWinnerAsync(room, client, root);
                    break;

                case "cast_vote":
                    await HandleCastVoteAsync(room, client, root);
                    break;

                case "next_round":
                    await HandleNextRoundAsync(room, client);
                    break;

                case "restart_game":
                    await HandleRestartGameAsync(room, client);
                    break;

                case "kick_player":
                    await HandleKickPlayerAsync(room, client, root);
                    break;

                case "skip_waiting":
                    await HandleSkipWaitingAsync(room, client);
                    break;

                case "leave":
                    await HandleLeaveAsync(room, client);
                    break;

                default:
                    await _roomManager.SendErrorAsync(client, $"Nieznana komenda: {type}");
                    break;
            }
        }
    }

    private async Task HandleJoinAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        if (client.IsTvViewer)
        {
            await _roomManager.SendErrorAsync(client, "Host w trybie TV nie może dołączyć jako gracz.");
            return;
        }

        var rawName = GetStringProperty(root, "name");
        if (string.IsNullOrWhiteSpace(rawName))
        {
            await _roomManager.SendErrorAsync(client, "Podaj poprawny nick.");
            return;
        }

        var safeName = SanitizeName(rawName);
        var addedNew = false;

        lock (room.SyncLock)
        {
            var existing = room.Engine.ReconnectPlayer(client.Token);
            if (existing is not null)
            {
                client.PlayerId = existing.Id;
                room.Engine.SetPlayerConnected(existing.Id, true);
            }
            else if (string.IsNullOrEmpty(client.PlayerId))
            {
                var added = room.Engine.AddPlayer(safeName, client.Token, isHost: client.IsHost);
                client.PlayerId = added.Id;
                addedNew = true;
            }

            room.Touch();
        }

        await _roomManager.BroadcastStateAsync(room);
        if (addedNew)
        {
            await _roomManager.BroadcastToastAsync(room, $"{safeName} dołączył(a) do gry.", "info");
        }
    }

    private async Task HandleUpdateSettingsAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może zmieniać ustawienia pokoju.");
            return;
        }

        if (!TryGetPropertyIgnoreCase(root, "settings", out var settingsEl) ||
            settingsEl.ValueKind != JsonValueKind.Object)
        {
            await _roomManager.SendErrorAsync(client, "Brak poprawnego obiektu 'settings'.");
            return;
        }

        RoomSettings? settings;
        try
        {
            settings = settingsEl.Deserialize<RoomSettings>(RoomManager.JsonOptions);
        }
        catch (JsonException)
        {
            await _roomManager.SendErrorAsync(client, "Nieprawidłowe ustawienia pokoju.");
            return;
        }

        if (settings is null)
        {
            await _roomManager.SendErrorAsync(client, "Nieprawidłowe ustawienia pokoju.");
            return;
        }

        var (black, white) = _deckRepo.FilterCards(
            settings.EnabledPacks,
            settings.AllowedSpices,
            settings.EnablePick2And3);
        var allPacks = _deckRepo.GetAllPacks();

        if (black.Count == 0 || white.Count == 0)
        {
            await _roomManager.SendErrorAsync(
                client,
                "Wybrane talie i poziomy ostrości nie zawierają kart czarnych i białych.");
            return;
        }

        bool ok;
        lock (room.SyncLock)
        {
            ok = room.Engine.UpdateSettings(settings);
            if (ok)
            {
                room.Engine.SetDeck(black, white);
                room.Engine.SetAvailablePacks(allPacks);
                room.Touch();
            }
        }

        if (!ok)
        {
            await _roomManager.SendErrorAsync(client, "Nie można zmienić ustawień w trakcie gry.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleStartGameAsync(ManagedRoom room, SocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może rozpocząć grę.");
            return;
        }

        RoomSettings currentSettings;
        lock (room.SyncLock)
        {
            currentSettings = room.Engine.Settings.Clone();
        }

        var (black, white) = _deckRepo.FilterCards(
            currentSettings.EnabledPacks,
            currentSettings.AllowedSpices,
            currentSettings.EnablePick2And3);
        var allPacks = _deckRepo.GetAllPacks();

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            room.Engine.SetDeck(black, white);
            room.Engine.SetAvailablePacks(allPacks);
            result = room.Engine.StartGame();
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie udało się rozpocząć gry.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleSubmitPlayAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        if (string.IsNullOrEmpty(client.PlayerId))
        {
            await _roomManager.SendErrorAsync(client, "Najpierw dołącz do pokoju jako gracz.");
            return;
        }

        var cardIds = new List<string>();
        if (TryGetPropertyIgnoreCase(root, "cardIds", out var cardIdsEl) &&
            cardIdsEl.ValueKind == JsonValueKind.Array)
        {
            foreach (var item in cardIdsEl.EnumerateArray())
            {
                if (item.ValueKind == JsonValueKind.String)
                {
                    var id = item.GetString();
                    if (!string.IsNullOrWhiteSpace(id))
                    {
                        cardIds.Add(id);
                    }
                }
            }
        }

        Dictionary<string, string>? blankTexts = null;
        if (TryGetPropertyIgnoreCase(root, "blankTexts", out var blankEl) &&
            blankEl.ValueKind == JsonValueKind.Object)
        {
            blankTexts = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var prop in blankEl.EnumerateObject())
            {
                if (prop.Value.ValueKind == JsonValueKind.String)
                {
                    blankTexts[prop.Name] = prop.Value.GetString() ?? string.Empty;
                }
            }
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.SubmitPlay(client.PlayerId, cardIds, blankTexts);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można zagrać tych kart.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleMulliganAsync(ManagedRoom room, SocketClient client)
    {
        if (string.IsNullOrEmpty(client.PlayerId))
        {
            await _roomManager.SendErrorAsync(client, "Najpierw dołącz do pokoju jako gracz.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.Mulligan(client.PlayerId);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można wymienić ręki.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleRevealNextAsync(ManagedRoom room, SocketClient client)
    {
        var actorId = client.PlayerId ?? (client.IsHost ? "host" : null);
        if (string.IsNullOrEmpty(actorId))
        {
            await _roomManager.SendErrorAsync(client, "Brak uprawnień do odsłaniania kart.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.RevealNext(actorId, allowHostOverride: client.IsHost);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można odsłonić kolejnej karty.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleRevealAllAsync(ManagedRoom room, SocketClient client)
    {
        var actorId = client.PlayerId ?? (client.IsHost ? "host" : null);
        if (string.IsNullOrEmpty(actorId))
        {
            await _roomManager.SendErrorAsync(client, "Brak uprawnień do odsłaniania kart.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.RevealAll(actorId, allowHostOverride: client.IsHost);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można odsłonić kart.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandlePickWinnerAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        var actorId = client.PlayerId ?? (client.IsHost ? "host" : null);
        if (string.IsNullOrEmpty(actorId))
        {
            await _roomManager.SendErrorAsync(client, "Brak uprawnień do wyboru zwycięzcy.");
            return;
        }

        var submissionId = GetStringProperty(root, "submissionId");
        if (string.IsNullOrWhiteSpace(submissionId))
        {
            await _roomManager.SendErrorAsync(client, "Brak pola 'submissionId'.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.PickWinner(actorId, submissionId, allowHostOverride: client.IsHost);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można wybrać zwycięzcy.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleCastVoteAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        if (string.IsNullOrEmpty(client.PlayerId))
        {
            await _roomManager.SendErrorAsync(client, "Najpierw dołącz do pokoju jako gracz.");
            return;
        }

        var submissionId = GetStringProperty(root, "submissionId");
        if (string.IsNullOrWhiteSpace(submissionId))
        {
            await _roomManager.SendErrorAsync(client, "Brak pola 'submissionId'.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.CastVote(client.PlayerId, submissionId);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można oddać głosu.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleNextRoundAsync(ManagedRoom room, SocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może przejść do kolejnej rundy.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.NextRound();
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można rozpocząć kolejnej rundy.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleRestartGameAsync(ManagedRoom room, SocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może zrestartować grę.");
            return;
        }

        RoomSettings currentSettings;
        lock (room.SyncLock)
        {
            currentSettings = room.Engine.Settings.Clone();
        }

        var (black, white) = _deckRepo.FilterCards(
            currentSettings.EnabledPacks,
            currentSettings.AllowedSpices,
            currentSettings.EnablePick2And3);
        var allPacks = _deckRepo.GetAllPacks();

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            if (black.Count > 0 && white.Count > 0)
            {
                room.Engine.SetDeck(black, white);
                room.Engine.SetAvailablePacks(allPacks);
            }

            result = room.Engine.RestartGame();
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie udało się zrestartować gry.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleKickPlayerAsync(ManagedRoom room, SocketClient client, JsonElement root)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może wyrzucić gracza.");
            return;
        }

        var targetPlayerId = GetStringProperty(root, "playerId");
        if (string.IsNullOrWhiteSpace(targetPlayerId))
        {
            await _roomManager.SendErrorAsync(client, "Brak pola 'playerId'.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.KickPlayer(targetPlayerId);
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie udało się wyrzucić gracza.");
            return;
        }

        var kickedSockets = room.Clients.Values
            .Where(c => c.PlayerId == targetPlayerId)
            .ToArray();

        foreach (var kicked in kickedSockets)
        {
            kicked.PlayerId = null;
            await _roomManager.SendErrorAsync(kicked, "Zostałeś wyrzucony z pokoju przez hosta.");
            await TryCloseGracefullyAsync(kicked.Socket);
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleSkipWaitingAsync(ManagedRoom room, SocketClient client)
    {
        if (!client.IsHost)
        {
            await _roomManager.SendErrorAsync(client, "Tylko host może pominąć oczekiwanie.");
            return;
        }

        (bool Ok, string? Error) result;
        lock (room.SyncLock)
        {
            result = room.Engine.SkipWaiting();
            room.Touch();
        }

        if (!result.Ok)
        {
            await _roomManager.SendErrorAsync(client, result.Error ?? "Nie można teraz pominąć oczekiwania.");
            return;
        }

        await _roomManager.BroadcastStateAsync(room);
    }

    private async Task HandleLeaveAsync(ManagedRoom room, SocketClient client)
    {
        var leavingPlayerId = client.PlayerId;
        if (string.IsNullOrEmpty(leavingPlayerId))
        {
            return;
        }

        var removed = false;
        lock (room.SyncLock)
        {
            removed = room.Engine.RemovePlayer(leavingPlayerId);
            room.Touch();
        }

        client.PlayerId = null;

        if (removed)
        {
            await _roomManager.BroadcastStateAsync(room);
        }
    }

    private static string SanitizeName(string name)
    {
        var trimmed = name.Trim();
        return trimmed.Length > MaxPlayerNameLength ? trimmed[..MaxPlayerNameLength] : trimmed;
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
                    RoomManager.JsonOptions);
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
