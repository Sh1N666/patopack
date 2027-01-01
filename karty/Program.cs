using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;
using Karty.Models;
using Karty.Party;
using Karty.Services;
using Karty.Simulation;

if (HandleCliModes(args))
{
    return;
}

var port = ResolvePort(args);

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    options.SerializerOptions.PropertyNameCaseInsensitive = true;
    options.SerializerOptions.Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping;
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
});

builder.Services.AddSingleton(new DeckRepository(builder.Environment.ContentRootPath));
builder.Services.AddSingleton(new PartyContentRepository(builder.Environment.ContentRootPath));
builder.Services.AddSingleton(new NetworkService(port));
builder.Services.AddSingleton<RoomManager>();
builder.Services.AddSingleton<PartyRoomManager>();
builder.Services.AddHostedService<RoomTickService>();
builder.Services.AddHostedService<PartyTickService>();
builder.Services.AddSingleton<WebSocketHandler>();
builder.Services.AddSingleton<PartyWebSocketHandler>();

var app = builder.Build();

app.UseWebSockets(new WebSocketOptions
{
    KeepAliveInterval = TimeSpan.FromSeconds(15)
});

app.UseDefaultFiles();
app.UseStaticFiles();

app.MapGet("/api/network", (NetworkService networkService) =>
    Results.Ok(networkService.GetNetworkInfo()));

app.MapGet("/api/qr", (string? text, NetworkService networkService) =>
{
    var payload = string.IsNullOrWhiteSpace(text)
        ? networkService.GetNetworkInfo().JoinBaseUrl
        : text;
    var svg = networkService.GenerateQrSvg(payload);
    return Results.Content(svg, "image/svg+xml; charset=utf-8");
});

app.MapGet("/api/decks", (DeckRepository deckRepo) =>
    Results.Ok(deckRepo.GetDeckSummaryResponse()));

app.MapPost("/api/decks/cards/black", (AddBlackCardRequest req, DeckRepository deckRepo) =>
{
    if (string.IsNullOrWhiteSpace(req.Text))
    {
        return Results.BadRequest(new { error = "Tekst karty nie może być pusty." });
    }

    try
    {
        var created = deckRepo.AddCustomBlackCard(req);
        return Results.Created($"/api/decks/cards/black/{created.Id}", created);
    }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
    {
        return Results.BadRequest(new { error = ex.Message });
    }
});

app.MapPost("/api/decks/cards/white", (AddWhiteCardRequest req, DeckRepository deckRepo) =>
{
    if (string.IsNullOrWhiteSpace(req.Text))
    {
        return Results.BadRequest(new { error = "Tekst karty nie może być pusty." });
    }

    try
    {
        var created = deckRepo.AddCustomWhiteCard(req);
        return Results.Created($"/api/decks/cards/white/{created.Id}", created);
    }
    catch (Exception ex) when (ex is ArgumentException or InvalidOperationException)
    {
        return Results.BadRequest(new { error = ex.Message });
    }
});

app.MapDelete("/api/decks/cards/{type}/{id}", (string type, string id, DeckRepository deckRepo) =>
{
    var deleted = deckRepo.DeleteCustomCard(type, id);
    return deleted
        ? Results.Ok(new { ok = true })
        : Results.NotFound(new { ok = false, error = "Nie znaleziono karty użytkownika." });
});

app.MapDelete("/api/decks/packs/{packId}", (string packId, DeckRepository deckRepo) =>
{
    var deleted = deckRepo.DeleteCustomPack(packId);
    return deleted
        ? Results.Ok(new { ok = true })
        : Results.NotFound(new { ok = false, error = "Nie znaleziono talii użytkownika." });
});

app.MapPost("/api/decks/import-pyx", async (HttpRequest request, DeckRepository deckRepo) =>
{
    string rawBody;
    using (var reader = new StreamReader(request.Body, Encoding.UTF8))
    {
        rawBody = await reader.ReadToEndAsync();
    }

    if (string.IsNullOrWhiteSpace(rawBody))
    {
        return Results.BadRequest(new { ok = false, error = "Treść żądania jest pusta." });
    }

    string pyxJson = rawBody;
    string? packName = null;
    string? packId = null;
    string? spice = null;

    try
    {
        using var doc = JsonDocument.Parse(rawBody);
        var root = doc.RootElement;
        if (root.ValueKind == JsonValueKind.Object &&
            TryGetPropertyIgnoreCase(root, "json", out var jsonEl) &&
            jsonEl.ValueKind == JsonValueKind.String)
        {
            pyxJson = jsonEl.GetString() ?? string.Empty;
            packName = GetOptionalString(root, "packName");
            packId = GetOptionalString(root, "packId");
            spice = GetOptionalString(root, "spice");
        }
    }
    catch (JsonException)
    {
        return Results.BadRequest(new { ok = false, error = "Nieprawidłowy format JSON." });
    }

    if (string.IsNullOrWhiteSpace(pyxJson))
    {
        return Results.BadRequest(new { ok = false, error = "Brak danych JSON talii PYX." });
    }

    var result = deckRepo.ImportPyxJson(pyxJson, packName, packId, spice);
    if (!result.Ok)
    {
        return Results.BadRequest(new { ok = false, error = result.Error ?? "Import PYX nie powiódł się." });
    }

    return Results.Ok(new
    {
        ok = true,
        pack = result.Pack,
        blackAdded = result.BlackAdded,
        whiteAdded = result.WhiteAdded
    });
});

app.MapGet("/api/decks/export-pyx", (HttpRequest request, DeckRepository deckRepo) =>
{
    var requestedPacks = request.Query["packs"]
        .SelectMany(v => (v ?? string.Empty).Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        .Distinct(StringComparer.OrdinalIgnoreCase)
        .ToArray();

    var json = deckRepo.ExportPyxJson(requestedPacks.Length > 0 ? requestedPacks : null);
    var bytes = Encoding.UTF8.GetBytes(json);
    return Results.File(bytes, "application/json; charset=utf-8", "karty-pyx-export.json");
});

app.MapPost("/api/rooms", async (
    HttpRequest request,
    DeckRepository deckRepo,
    NetworkService networkService,
    RoomManager roomManager) =>
{
    CreateRoomRequest? req = null;
    if (request.ContentLength is > 0 || request.Headers.ContainsKey("Transfer-Encoding"))
    {
        try
        {
            req = await request.ReadFromJsonAsync<CreateRoomRequest>(RoomManager.JsonOptions);
        }
        catch (JsonException)
        {
            return Results.BadRequest(new { error = "Nieprawidłowy format żądania." });
        }
    }

    var (room, hostToken, playerToken) = roomManager.CreateRoom(
        deckRepo,
        req?.HostName,
        req?.HostPlays ?? false,
        req?.Settings);

    var netInfo = networkService.GetNetworkInfo();
    var response = new CreateRoomResponse(
        RoomCode: room.RoomCode,
        HostToken: hostToken,
        PlayerToken: playerToken,
        JoinUrl: $"{netInfo.JoinBaseUrl}/join/{room.RoomCode}");

    return Results.Ok(response);
});

app.MapGet("/api/rooms/{code}", (string code, RoomManager roomManager) =>
{
    var normalized = code.Trim().ToUpperInvariant();
    var room = roomManager.GetRoom(normalized);
    if (room is null)
    {
        return Results.Ok(new RoomInfoResponse(
            Exists: false,
            RoomCode: normalized,
            Phase: null,
            PlayerCount: 0,
            Settings: null));
    }

    RoomInfoResponse response;
    lock (room.SyncLock)
    {
        var phaseStr = room.Engine.Phase switch
        {
            GamePhase.Lobby => "lobby",
            GamePhase.Playing => "playing",
            GamePhase.Judging => "judging",
            GamePhase.RoundResult => "roundResult",
            GamePhase.GameOver => "gameOver",
            _ => "lobby"
        };
        response = new RoomInfoResponse(
            Exists: true,
            RoomCode: room.RoomCode,
            Phase: phaseStr,
            PlayerCount: room.Engine.Players.Count,
            Settings: room.Engine.Settings.Clone());
    }

    return Results.Ok(response);
});

app.MapGet("/api/party/catalog", (PartyContentRepository partyRepo) =>
    Results.Ok(partyRepo.Catalog));

app.MapPost("/api/party/rooms", async (
    HttpRequest request,
    NetworkService networkService,
    PartyRoomManager partyRoomManager) =>
{
    CreatePartyRoomRequest? req = null;
    if (request.ContentLength is > 0 || request.Headers.ContainsKey("Transfer-Encoding"))
    {
        try
        {
            req = await request.ReadFromJsonAsync<CreatePartyRoomRequest>(PartyRoomManager.JsonOptions);
        }
        catch (JsonException)
        {
            return Results.BadRequest(new { error = "Nieprawidłowy format żądania." });
        }
    }

    var (room, hostToken) = partyRoomManager.CreateRoom(req?.HostName);
    var netInfo = networkService.GetNetworkInfo();
    return Results.Ok(new CreatePartyRoomResponse(
        RoomCode: room.RoomCode,
        HostToken: hostToken,
        JoinUrl: $"{netInfo.JoinBaseUrl}/party/join/{room.RoomCode}"));
});

app.MapGet("/api/party/rooms/{code}", (string code, PartyRoomManager partyRoomManager) =>
{
    var normalized = code.Trim().ToUpperInvariant();
    var room = partyRoomManager.GetRoom(normalized);
    if (room is null)
    {
        return Results.Ok(new PartyRoomInfoResponse(
            Exists: false,
            RoomCode: normalized,
            Phase: null,
            ActiveGameId: null,
            ActiveGameName: null,
            PlayerCount: 0));
    }

    PartyRoomInfoResponse response;
    lock (room.SyncLock)
    {
        var phaseStr = room.Phase switch
        {
            PartyHubPhase.Lobby => "lobby",
            PartyHubPhase.InGame => "inGame",
            PartyHubPhase.PostGame => "postGame",
            _ => "lobby"
        };
        response = new PartyRoomInfoResponse(
            Exists: true,
            RoomCode: room.RoomCode,
            Phase: phaseStr,
            ActiveGameId: room.ActiveGameId,
            ActiveGameName: room.ActiveGameName,
            PlayerCount: room.Players.Count);
    }

    return Results.Ok(response);
});

app.MapGet("/ws", (HttpContext context, WebSocketHandler wsHandler) =>
    wsHandler.HandleAsync(context));

app.MapGet("/ws/party", (HttpContext context, PartyWebSocketHandler partyWsHandler) =>
    partyWsHandler.HandleAsync(context));

app.MapFallbackToFile("index.html");

app.Lifetime.ApplicationStarted.Register(() =>
{
    var netService = app.Services.GetRequiredService<NetworkService>();
    var info = netService.GetNetworkInfo();
    PrintStartupBanner(info, netService.GenerateQrTerminal(info.JoinBaseUrl), port);
});

app.Run();

static bool HandleCliModes(string[] args)
{
    for (var i = 0; i < args.Length; i++)
    {
        if (string.Equals(args[i], "--validate-deck", StringComparison.OrdinalIgnoreCase))
        {
            var deckPath = ResolveDeckPath();
            if (deckPath is null)
            {
                Console.Error.WriteLine("Nie znaleziono pliku Data/cards.pl.json.");
                Environment.Exit(1);
            }

            Environment.Exit(DeckValidator.Run(deckPath));
            return true;
        }

        if (string.Equals(args[i], "--validate-party", StringComparison.OrdinalIgnoreCase))
        {
            var partyRoot = ResolvePartyContentRoot();
            Environment.Exit(PartySimulator.RunValidate(partyRoot));
            return true;
        }

        if (string.Equals(args[i], "--simulate-party", StringComparison.OrdinalIgnoreCase))
        {
            var partyRoot = ResolvePartyContentRoot();
            var reportPath = ResolvePartyReportPath();
            Environment.Exit(PartySimulator.RunSimulate(partyRoot, reportPath));
            return true;
        }

        if (string.Equals(args[i], "--simulate", StringComparison.OrdinalIgnoreCase))
        {
            var gameCount = 10000;
            if (i + 1 < args.Length && int.TryParse(args[i + 1], out var parsedCount) && parsedCount > 0)
            {
                gameCount = parsedCount;
            }

            var deckPath = ResolveDeckPath();
            if (deckPath is null)
            {
                Console.Error.WriteLine("Nie znaleziono pliku Data/cards.pl.json.");
                Environment.Exit(1);
            }

            var reportPath = ResolveSimulationReportPath();
            Environment.Exit(GameSimulator.Run(deckPath, gameCount, reportPath));
            return true;
        }
    }

    return false;
}

static int ResolvePort(string[] args)
{
    for (var i = 0; i < args.Length; i++)
    {
        var arg = args[i];
        if (string.Equals(arg, "--port", StringComparison.OrdinalIgnoreCase) &&
            i + 1 < args.Length &&
            int.TryParse(args[i + 1], out var parsedArgPort) &&
            parsedArgPort is > 0 and <= 65535)
        {
            return parsedArgPort;
        }

        if (arg.StartsWith("--port=", StringComparison.OrdinalIgnoreCase) &&
            int.TryParse(arg["--port=".Length..], out var parsedInlinePort) &&
            parsedInlinePort is > 0 and <= 65535)
        {
            return parsedInlinePort;
        }
    }

    var envPort = Environment.GetEnvironmentVariable("PORT");
    if (int.TryParse(envPort, out var parsedEnvPort) && parsedEnvPort is > 0 and <= 65535)
    {
        return parsedEnvPort;
    }

    return 5080;
}

static string? ResolveDeckPath()
{
    var cwd = Directory.GetCurrentDirectory();
    string[] candidates =
    [
        Path.Combine(cwd, "Data", "cards.pl.json"),
        Path.Combine(cwd, "karty", "Data", "cards.pl.json"),
        Path.Combine(AppContext.BaseDirectory, "Data", "cards.pl.json")
    ];

    foreach (var candidate in candidates)
    {
        if (File.Exists(candidate))
        {
            return Path.GetFullPath(candidate);
        }
    }

    return null;
}

static string ResolvePartyContentRoot()
{
    var cwd = Directory.GetCurrentDirectory();
    if (Directory.Exists(Path.Combine(cwd, "Data", "party")))
    {
        return cwd;
    }

    if (Directory.Exists(Path.Combine(cwd, "karty", "Data", "party")))
    {
        return Path.Combine(cwd, "karty");
    }

    return AppContext.BaseDirectory;
}

static string ResolvePartyReportPath()
{
    var cwd = Directory.GetCurrentDirectory();
    if (File.Exists(Path.Combine(cwd, "karty.slnx")) ||
        Directory.Exists(Path.Combine(cwd, "karty", "Data")))
    {
        return Path.Combine(cwd, "party-simulation-report.md");
    }

    var parent = Directory.GetParent(cwd);
    if (parent is not null &&
        (File.Exists(Path.Combine(parent.FullName, "karty.slnx")) ||
         Directory.Exists(Path.Combine(parent.FullName, "karty", "Data"))))
    {
        return Path.Combine(parent.FullName, "party-simulation-report.md");
    }

    return Path.Combine(cwd, "party-simulation-report.md");
}

static string ResolveSimulationReportPath()
{
    var cwd = Directory.GetCurrentDirectory();
    if (File.Exists(Path.Combine(cwd, "karty.slnx")) ||
        Directory.Exists(Path.Combine(cwd, "karty", "Data")))
    {
        return Path.Combine(cwd, "simulation-report.md");
    }

    var parent = Directory.GetParent(cwd);
    if (parent is not null &&
        (File.Exists(Path.Combine(parent.FullName, "karty.slnx")) ||
         Directory.Exists(Path.Combine(parent.FullName, "karty", "Data"))))
    {
        return Path.Combine(parent.FullName, "simulation-report.md");
    }

    return Path.Combine(cwd, "simulation-report.md");
}

static void PrintStartupBanner(NetworkInfoDto info, string terminalQr, int port)
{
    Console.WriteLine();
    Console.WriteLine("╔══════════════════════════════════════════════════════════╗");
    Console.WriteLine("║   PATOPACK 2027 · SYLWESTER PARTY PACK + KARTY (LAN)     ║");
    Console.WriteLine("╚══════════════════════════════════════════════════════════╝");
    Console.WriteLine($"  Adres LAN:  {info.JoinBaseUrl}");
    Console.WriteLine($"  Lokalnie:   http://localhost:{port}");
    Console.WriteLine("  PC = Ekran TV / Host (nie gra) · Telefony wbijają przez QR");

    if (info.Interfaces.Count > 1)
    {
        var others = info.Interfaces
            .Where(i => i.Ip != info.DefaultIp)
            .Select(i => $"{i.Name}: http://{i.Ip}:{port}");
        var othersText = string.Join(", ", others);
        if (!string.IsNullOrEmpty(othersText))
        {
            Console.WriteLine($"  Inne IF:    {othersText}");
        }
    }

    Console.WriteLine();
    Console.WriteLine("  Zeskanuj kod QR telefonem w tej samej sieci Wi-Fi:");
    Console.WriteLine();
    foreach (var line in terminalQr.Split('\n'))
    {
        Console.WriteLine($"  {line}");
    }

    Console.WriteLine();
    Console.WriteLine("  Firewall (Fedora / firewalld), jeśli telefony nie mogą się połączyć:");
    Console.WriteLine($"    sudo firewall-cmd --add-port={port}/tcp");
    Console.WriteLine($"    sudo firewall-cmd --permanent --add-port={port}/tcp");
    Console.WriteLine();
}

static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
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

static string? GetOptionalString(JsonElement obj, string name)
{
    return TryGetPropertyIgnoreCase(obj, name, out var prop) && prop.ValueKind == JsonValueKind.String
        ? prop.GetString()
        : null;
}
