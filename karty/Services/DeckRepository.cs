using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.RegularExpressions;
using Karty.Models;

namespace Karty.Services;

public sealed class DeckRepository
{
    private static readonly UTF8Encoding Utf8NoBom = new(encoderShouldEmitUTF8Identifier: false);

    private static readonly JsonSerializerOptions ReadOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private static readonly JsonSerializerOptions WriteOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    private static readonly HashSet<string> ValidSpices = new(StringComparer.OrdinalIgnoreCase)
    {
        "neutral",
        "funny",
        "unhinged"
    };

    private static readonly Regex BlankSlotRegex = new(
        @"(?<![\p{L}\p{N}])_+(?![\p{L}\p{N}])",
        RegexOptions.Compiled);

    private static readonly Regex NonSlugCharsRegex = new(
        @"[^a-z0-9]+",
        RegexOptions.Compiled);

    private readonly object _sync = new();
    private readonly string _deckPath;
    private readonly string _customCardsPath;
    private readonly DeckFile _baseDeck = new();
    private readonly DeckFile _customDeck = new();

    public DeckRepository(string baseDirectory)
    {
        _deckPath = ResolveDeckPath(baseDirectory);
        var dataDir = Path.GetDirectoryName(_deckPath) ?? Path.Combine(baseDirectory, "Data");
        _customCardsPath = Path.Combine(dataDir, "custom-cards.json");

        LoadBaseDeck();
        LoadCustomDeck();
    }

    public IReadOnlyList<CardPack> GetAllPacks()
    {
        lock (_sync)
        {
            return GetAllPacksUnlocked();
        }
    }

    public IReadOnlyList<BlackCard> GetAllBlackCards()
    {
        lock (_sync)
        {
            return GetAllBlackCardsUnlocked();
        }
    }

    public IReadOnlyList<WhiteCard> GetAllWhiteCards()
    {
        lock (_sync)
        {
            return GetAllWhiteCardsUnlocked();
        }
    }

    public (List<BlackCard> Black, List<WhiteCard> White) FilterCards(
        IEnumerable<string>? enabledPacks,
        IEnumerable<string>? allowedSpices,
        bool enablePick2And3)
    {
        lock (_sync)
        {
            HashSet<string>? packFilter = enabledPacks is null
                ? null
                : new HashSet<string>(enabledPacks.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p.Trim()), StringComparer.OrdinalIgnoreCase);

            HashSet<string>? spiceFilter = allowedSpices is null
                ? null
                : new HashSet<string>(allowedSpices.Where(s => !string.IsNullOrWhiteSpace(s)).Select(s => s.Trim()), StringComparer.OrdinalIgnoreCase);

            var black = GetAllBlackCardsUnlocked()
                .Where(c => packFilter is null || packFilter.Contains(c.Pack))
                .Where(c => spiceFilter is null || spiceFilter.Contains(c.Spice))
                .Where(c => enablePick2And3 || c.Pick <= 1)
                .ToList();

            var white = GetAllWhiteCardsUnlocked()
                .Where(c => packFilter is null || packFilter.Contains(c.Pack))
                .Where(c => spiceFilter is null || spiceFilter.Contains(c.Spice))
                .ToList();

            return (black, white);
        }
    }

    public object GetDeckSummaryResponse()
    {
        lock (_sync)
        {
            var packs = GetAllPacksUnlocked();
            var black = GetAllBlackCardsUnlocked();
            var white = GetAllWhiteCardsUnlocked();

            return new DeckSummaryDto
            {
                Packs = packs,
                BlackCount = black.Count,
                WhiteCount = white.Count,
                Black = black,
                White = white,
                SpiceCounts = new SpiceCountsDto
                {
                    Black = CountSpices(black.Select(c => c.Spice)),
                    White = CountSpices(white.Select(c => c.Spice))
                }
            };
        }
    }

    public BlackCard AddCustomBlackCard(AddBlackCardRequest req)
    {
        if (req is null || string.IsNullOrWhiteSpace(req.Text))
            throw new ArgumentException("Treść czarnej karty nie może być pusta.", nameof(req));

        lock (_sync)
        {
            var text = req.Text.Trim();
            var pick = req.Pick <= 0 ? InferPick(text) : Math.Clamp(req.Pick, 1, 3);
            var spice = NormalizeSpice(req.Spice);
            var pack = string.IsNullOrWhiteSpace(req.Pack) ? "custom" : req.Pack.Trim();
            var slotType = string.IsNullOrWhiteSpace(req.SlotType)
                ? (text.Contains('_') ? "fill_blank" : "question")
                : req.SlotType.Trim();

            EnsureCustomPackExistsUnlocked(pack);

            var card = new BlackCard
            {
                Id = "cb_" + Guid.NewGuid().ToString("N")[..10],
                Text = text,
                Pick = pick,
                Spice = spice,
                Pack = pack,
                Context = NormalizeContext(req.Context),
                SlotType = slotType
            };

            _customDeck.Black.Add(card);
            SaveCustomDeckUnlocked();
            return CloneBlack(card);
        }
    }

    public WhiteCard AddCustomWhiteCard(AddWhiteCardRequest req)
    {
        if (req is null || string.IsNullOrWhiteSpace(req.Text))
            throw new ArgumentException("Treść białej karty nie może być pusta.", nameof(req));

        lock (_sync)
        {
            var text = req.Text.Trim();
            var spice = NormalizeSpice(req.Spice);
            var pack = string.IsNullOrWhiteSpace(req.Pack) ? "custom" : req.Pack.Trim();
            var form = string.IsNullOrWhiteSpace(req.Form) ? "noun_phrase" : req.Form.Trim();

            EnsureCustomPackExistsUnlocked(pack);

            var card = new WhiteCard
            {
                Id = "cw_" + Guid.NewGuid().ToString("N")[..10],
                Text = text,
                Spice = spice,
                Pack = pack,
                Context = NormalizeContext(req.Context),
                Form = form
            };

            _customDeck.White.Add(card);
            SaveCustomDeckUnlocked();
            return CloneWhite(card);
        }
    }

    public bool DeleteCustomCard(string type, string id)
    {
        if (string.IsNullOrWhiteSpace(id))
            return false;

        var normalizedType = (type ?? "").Trim().ToLowerInvariant();
        var targetId = id.Trim();

        lock (_sync)
        {
            int removed = normalizedType switch
            {
                "black" or "b" => _customDeck.Black.RemoveAll(c => c.Id.Equals(targetId, StringComparison.OrdinalIgnoreCase)),
                "white" or "w" => _customDeck.White.RemoveAll(c => c.Id.Equals(targetId, StringComparison.OrdinalIgnoreCase)),
                _ => 0
            };

            if (removed <= 0)
                return false;

            SaveCustomDeckUnlocked();
            return true;
        }
    }

    public bool DeleteCustomPack(string packId)
    {
        if (string.IsNullOrWhiteSpace(packId))
            return false;

        var targetPackId = packId.Trim();

        lock (_sync)
        {
            var removedPacks = _customDeck.Packs.RemoveAll(p => p.Id.Equals(targetPackId, StringComparison.OrdinalIgnoreCase));
            var removedBlack = _customDeck.Black.RemoveAll(c => c.Pack.Equals(targetPackId, StringComparison.OrdinalIgnoreCase));
            var removedWhite = _customDeck.White.RemoveAll(c => c.Pack.Equals(targetPackId, StringComparison.OrdinalIgnoreCase));

            if (removedPacks == 0 && removedBlack == 0 && removedWhite == 0)
                return false;

            SaveCustomDeckUnlocked();
            return true;
        }
    }

    public (bool Ok, string? Error, CardPack? Pack, int BlackAdded, int WhiteAdded) ImportPyxJson(
        string json,
        string? packName = null,
        string? packId = null,
        string? spice = null)
    {
        if (string.IsNullOrWhiteSpace(json))
            return (false, "Pusty plik JSON.", null, 0, 0);

        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                AllowTrailingCommas = true,
                CommentHandling = JsonCommentHandling.Skip
            });
        }
        catch (JsonException ex)
        {
            return (false, $"Nieprawidłowy format JSON: {ex.Message}", null, 0, 0);
        }

        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
                return (false, "Korzeń JSON musi być obiektem.", null, 0, 0);

            var rootName = TryGetString(root, "name") ?? TryGetString(root, "title");
            var author = TryGetString(root, "author");
            var rootDesc = TryGetString(root, "description")
                           ?? (!string.IsNullOrWhiteSpace(author)
                               ? $"Zaimportowana paczka (autor: {author})"
                               : "Zaimportowana paczka kart");

            var resolvedName = !string.IsNullOrWhiteSpace(packName)
                ? packName.Trim()
                : (!string.IsNullOrWhiteSpace(rootName) ? rootName.Trim() : "Zaimportowana paczka");

            var resolvedPackId = !string.IsNullOrWhiteSpace(packId)
                ? SlugifyPackId(packId)
                : SlugifyPackId(resolvedName);

            var defaultSpice = NormalizeSpice(spice);

            var parsedBlack = new List<(string Text, int Pick, string Spice, List<string> Context, string SlotType)>();
            var parsedWhite = new List<(string Text, string Spice, List<string> Context, string Form)>();

            // Format 1 & 2: "black" / "white" (PYX, Bloob.io / RottenApples)
            if (TryGetPropertyIgnoreCase(root, "black", out var blackProp) && blackProp.ValueKind == JsonValueKind.Array)
                ParseBlackArray(blackProp, defaultSpice, parsedBlack);

            if (TryGetPropertyIgnoreCase(root, "white", out var whiteProp) && whiteProp.ValueKind == JsonValueKind.Array)
                ParseWhiteArray(whiteProp, defaultSpice, parsedWhite);

            // Format 3: "calls" / "responses" (JSON Against Humanity)
            if (TryGetPropertyIgnoreCase(root, "calls", out var callsProp) && callsProp.ValueKind == JsonValueKind.Array)
                ParseBlackArray(callsProp, defaultSpice, parsedBlack);

            if (TryGetPropertyIgnoreCase(root, "responses", out var responsesProp) && responsesProp.ValueKind == JsonValueKind.Array)
                ParseWhiteArray(responsesProp, defaultSpice, parsedWhite);

            // Format 4: "blackCards" / "whiteCards" (custom format)
            if (TryGetPropertyIgnoreCase(root, "blackCards", out var blackCardsProp) && blackCardsProp.ValueKind == JsonValueKind.Array)
                ParseBlackArray(blackCardsProp, defaultSpice, parsedBlack);

            if (TryGetPropertyIgnoreCase(root, "whiteCards", out var whiteCardsProp) && whiteCardsProp.ValueKind == JsonValueKind.Array)
                ParseWhiteArray(whiteCardsProp, defaultSpice, parsedWhite);

            if (parsedBlack.Count == 0 && parsedWhite.Count == 0)
            {
                return (
                    false,
                    "Nie znaleziono żadnych kart w obsługiwanym formacie (PYX, Bloob.io/RottenApples, JSON Against Humanity, blackCards/whiteCards).",
                    null,
                    0,
                    0);
            }

            lock (_sync)
            {
                if (_baseDeck.Packs.Any(p => p.Id.Equals(resolvedPackId, StringComparison.OrdinalIgnoreCase)))
                {
                    resolvedPackId += "_custom";
                }

                var existingPack = _customDeck.Packs.FirstOrDefault(p =>
                    p.Id.Equals(resolvedPackId, StringComparison.OrdinalIgnoreCase));

                if (existingPack is null)
                {
                    existingPack = new CardPack
                    {
                        Id = resolvedPackId,
                        Name = resolvedName,
                        Description = rootDesc,
                        IsCustom = true
                    };
                    _customDeck.Packs.Add(existingPack);
                }

                var existingBlackTexts = new HashSet<string>(
                    _customDeck.Black
                        .Where(c => c.Pack.Equals(resolvedPackId, StringComparison.OrdinalIgnoreCase))
                        .Select(c => c.Text.Trim()),
                    StringComparer.OrdinalIgnoreCase);

                var existingWhiteTexts = new HashSet<string>(
                    _customDeck.White
                        .Where(c => c.Pack.Equals(resolvedPackId, StringComparison.OrdinalIgnoreCase))
                        .Select(c => c.Text.Trim()),
                    StringComparer.OrdinalIgnoreCase);

                int blackAdded = 0;
                foreach (var item in parsedBlack)
                {
                    if (!existingBlackTexts.Add(item.Text))
                        continue;

                    _customDeck.Black.Add(new BlackCard
                    {
                        Id = "ib_" + Guid.NewGuid().ToString("N")[..10],
                        Text = item.Text,
                        Pick = item.Pick,
                        Spice = item.Spice,
                        Pack = resolvedPackId,
                        Context = item.Context,
                        SlotType = item.SlotType
                    });
                    blackAdded++;
                }

                int whiteAdded = 0;
                foreach (var item in parsedWhite)
                {
                    if (!existingWhiteTexts.Add(item.Text))
                        continue;

                    _customDeck.White.Add(new WhiteCard
                    {
                        Id = "iw_" + Guid.NewGuid().ToString("N")[..10],
                        Text = item.Text,
                        Spice = item.Spice,
                        Pack = resolvedPackId,
                        Context = item.Context,
                        Form = item.Form
                    });
                    whiteAdded++;
                }

                SaveCustomDeckUnlocked();
                return (true, null, ClonePack(existingPack), blackAdded, whiteAdded);
            }
        }
    }

    public string ExportPyxJson(string[]? packs = null)
    {
        lock (_sync)
        {
            HashSet<string>? packFilter = packs is { Length: > 0 }
                ? new HashSet<string>(
                    packs.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p.Trim()),
                    StringComparer.OrdinalIgnoreCase)
                : null;

            var black = GetAllBlackCardsUnlocked()
                .Where(c => packFilter is null || packFilter.Contains(c.Pack))
                .Select(c => new
                {
                    text = c.Text,
                    pick = c.Pick,
                    spice = c.Spice,
                    pack = c.Pack
                })
                .ToList();

            var white = GetAllWhiteCardsUnlocked()
                .Where(c => packFilter is null || packFilter.Contains(c.Pack))
                .Select(c => c.Text)
                .ToList();

            var allPacks = GetAllPacksUnlocked();
            string exportName = "Karty Przeciwko Wszystkiemu";
            if (packFilter is { Count: 1 })
            {
                var onlyId = packFilter.First();
                var matched = allPacks.FirstOrDefault(p => p.Id.Equals(onlyId, StringComparison.OrdinalIgnoreCase));
                exportName = matched?.Name ?? onlyId;
            }

            var payload = new
            {
                name = exportName,
                black,
                white
            };

            return JsonSerializer.Serialize(payload, WriteOptions);
        }
    }

    private static string ResolveDeckPath(string baseDirectory)
    {
        var candidates = new[]
        {
            baseDirectory,
            AppContext.BaseDirectory,
            Directory.GetCurrentDirectory()
        };

        foreach (var dir in candidates)
        {
            if (string.IsNullOrWhiteSpace(dir))
                continue;

            var candidate = Path.Combine(dir, "Data", "cards.pl.json");
            if (File.Exists(candidate))
                return Path.GetFullPath(candidate);
        }

        return Path.GetFullPath(Path.Combine(baseDirectory, "Data", "cards.pl.json"));
    }

    private void LoadBaseDeck()
    {
        if (!File.Exists(_deckPath))
            return;

        var json = File.ReadAllText(_deckPath, Encoding.UTF8);
        var loaded = JsonSerializer.Deserialize<DeckFile>(json, ReadOptions);
        if (loaded is null)
            return;

        _baseDeck.Packs = loaded.Packs ?? new();
        _baseDeck.Black = loaded.Black ?? new();
        _baseDeck.White = loaded.White ?? new();
    }

    private void LoadCustomDeck()
    {
        if (!File.Exists(_customCardsPath))
            return;

        try
        {
            var json = File.ReadAllText(_customCardsPath, Encoding.UTF8);
            var loaded = JsonSerializer.Deserialize<DeckFile>(json, ReadOptions);
            if (loaded is null)
                return;

            _customDeck.Packs = (loaded.Packs ?? new())
                .Select(p =>
                {
                    p.IsCustom = true;
                    return p;
                })
                .ToList();
            _customDeck.Black = loaded.Black ?? new();
            _customDeck.White = loaded.White ?? new();
        }
        catch (JsonException)
        {
            _customDeck.Packs.Clear();
            _customDeck.Black.Clear();
            _customDeck.White.Clear();
        }
    }

    private void SaveCustomDeckUnlocked()
    {
        var directory = Path.GetDirectoryName(_customCardsPath);
        if (!string.IsNullOrWhiteSpace(directory))
            Directory.CreateDirectory(directory);

        var json = JsonSerializer.Serialize(_customDeck, WriteOptions);
        var tempPath = _customCardsPath + ".tmp";
        File.WriteAllText(tempPath, json, Utf8NoBom);
        File.Move(tempPath, _customCardsPath, overwrite: true);
    }

    private void EnsureCustomPackExistsUnlocked(string packId)
    {
        if (_baseDeck.Packs.Any(p => p.Id.Equals(packId, StringComparison.OrdinalIgnoreCase)))
            return;

        if (_customDeck.Packs.Any(p => p.Id.Equals(packId, StringComparison.OrdinalIgnoreCase)))
            return;

        _customDeck.Packs.Add(new CardPack
        {
            Id = packId,
            Name = packId.Equals("custom", StringComparison.OrdinalIgnoreCase) ? "Własne karty" : packId,
            Description = "Własna paczka kart",
            IsCustom = true
        });
    }

    private List<CardPack> GetAllPacksUnlocked()
    {
        var result = new List<CardPack>(_baseDeck.Packs.Count + _customDeck.Packs.Count);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var pack in _baseDeck.Packs)
        {
            if (seen.Add(pack.Id))
                result.Add(ClonePack(pack));
        }

        foreach (var pack in _customDeck.Packs)
        {
            if (seen.Add(pack.Id))
                result.Add(ClonePack(pack));
        }

        return result;
    }

    private List<BlackCard> GetAllBlackCardsUnlocked()
    {
        var result = new List<BlackCard>(_baseDeck.Black.Count + _customDeck.Black.Count);
        result.AddRange(_baseDeck.Black.Select(CloneBlack));
        result.AddRange(_customDeck.Black.Select(CloneBlack));
        return result;
    }

    private List<WhiteCard> GetAllWhiteCardsUnlocked()
    {
        var result = new List<WhiteCard>(_baseDeck.White.Count + _customDeck.White.Count);
        result.AddRange(_baseDeck.White.Select(CloneWhite));
        result.AddRange(_customDeck.White.Select(CloneWhite));
        return result;
    }

    private static void ParseBlackArray(
        JsonElement array,
        string defaultSpice,
        List<(string Text, int Pick, string Spice, List<string> Context, string SlotType)> output)
    {
        foreach (var element in array.EnumerateArray())
        {
            if (element.ValueKind == JsonValueKind.String)
            {
                var raw = element.GetString()?.Trim();
                if (string.IsNullOrEmpty(raw))
                    continue;

                output.Add((
                    raw,
                    InferPick(raw),
                    defaultSpice,
                    new List<string>(),
                    raw.Contains('_') ? "fill_blank" : "question"));
                continue;
            }

            if (element.ValueKind != JsonValueKind.Object)
                continue;

            string? text = null;
            int? inferredPick = null;

            if (TryGetPropertyIgnoreCase(element, "text", out var textProp))
            {
                if (textProp.ValueKind == JsonValueKind.String)
                {
                    text = textProp.GetString()?.Trim();
                }
                else if (textProp.ValueKind == JsonValueKind.Array)
                {
                    var parts = new List<string>();
                    foreach (var part in textProp.EnumerateArray())
                    {
                        if (part.ValueKind == JsonValueKind.String)
                            parts.Add(part.GetString() ?? "");
                    }

                    if (parts.Count > 0)
                    {
                        text = string.Join("____", parts).Trim();
                        inferredPick = Math.Clamp(parts.Count - 1, 1, 3);
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(text))
                continue;

            int pick = inferredPick ?? InferPick(text);
            if (TryGetPropertyIgnoreCase(element, "pick", out var pickProp) &&
                pickProp.ValueKind == JsonValueKind.Number &&
                pickProp.TryGetInt32(out var explicitPick))
            {
                pick = Math.Clamp(explicitPick, 1, 3);
            }

            var itemSpice = TryGetString(element, "spice");
            var slotType = TryGetString(element, "slotType")
                           ?? (text.Contains('_') ? "fill_blank" : "question");

            output.Add((
                text,
                pick,
                string.IsNullOrWhiteSpace(itemSpice) ? defaultSpice : NormalizeSpice(itemSpice),
                TryGetStringList(element, "context"),
                slotType));
        }
    }

    private static void ParseWhiteArray(
        JsonElement array,
        string defaultSpice,
        List<(string Text, string Spice, List<string> Context, string Form)> output)
    {
        foreach (var element in array.EnumerateArray())
        {
            if (element.ValueKind == JsonValueKind.String)
            {
                var raw = element.GetString()?.Trim();
                if (string.IsNullOrEmpty(raw))
                    continue;

                output.Add((raw, defaultSpice, new List<string>(), "noun_phrase"));
                continue;
            }

            if (element.ValueKind != JsonValueKind.Object)
                continue;

            string? text = null;
            if (TryGetPropertyIgnoreCase(element, "text", out var textProp))
            {
                if (textProp.ValueKind == JsonValueKind.String)
                {
                    text = textProp.GetString()?.Trim();
                }
                else if (textProp.ValueKind == JsonValueKind.Array)
                {
                    var parts = new List<string>();
                    foreach (var part in textProp.EnumerateArray())
                    {
                        if (part.ValueKind == JsonValueKind.String)
                            parts.Add(part.GetString() ?? "");
                    }

                    text = string.Join("", parts).Trim();
                }
            }

            if (string.IsNullOrWhiteSpace(text))
                continue;

            var itemSpice = TryGetString(element, "spice");
            var form = TryGetString(element, "form") ?? "noun_phrase";

            output.Add((
                text,
                string.IsNullOrWhiteSpace(itemSpice) ? defaultSpice : NormalizeSpice(itemSpice),
                TryGetStringList(element, "context"),
                form));
        }
    }

    private static bool TryGetPropertyIgnoreCase(JsonElement obj, string name, out JsonElement value)
    {
        if (obj.TryGetProperty(name, out value))
            return true;

        foreach (var prop in obj.EnumerateObject())
        {
            if (prop.Name.Equals(name, StringComparison.OrdinalIgnoreCase))
            {
                value = prop.Value;
                return true;
            }
        }

        value = default;
        return false;
    }

    private static string? TryGetString(JsonElement obj, string name)
    {
        if (TryGetPropertyIgnoreCase(obj, name, out var prop) && prop.ValueKind == JsonValueKind.String)
            return prop.GetString();

        return null;
    }

    private static List<string> TryGetStringList(JsonElement obj, string name)
    {
        if (!TryGetPropertyIgnoreCase(obj, name, out var prop) || prop.ValueKind != JsonValueKind.Array)
            return new List<string>();

        var result = new List<string>();
        foreach (var item in prop.EnumerateArray())
        {
            if (item.ValueKind == JsonValueKind.String)
            {
                var value = item.GetString()?.Trim();
                if (!string.IsNullOrEmpty(value))
                    result.Add(value);
            }
        }

        return result;
    }

    private static int InferPick(string text)
    {
        var matches = BlankSlotRegex.Matches(text).Count;
        return Math.Clamp(matches == 0 ? 1 : matches, 1, 3);
    }

    private static string NormalizeSpice(string? spice)
    {
        if (string.IsNullOrWhiteSpace(spice))
            return "neutral";

        var trimmed = spice.Trim().ToLowerInvariant();
        return ValidSpices.Contains(trimmed) ? trimmed : "neutral";
    }

    private static List<string> NormalizeContext(List<string>? context)
    {
        if (context is null || context.Count == 0)
            return new List<string>();

        return context
            .Where(x => !string.IsNullOrWhiteSpace(x))
            .Select(x => x.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static string SlugifyPackId(string input)
    {
        var sb = new StringBuilder(input.Length);
        foreach (var ch in input.Trim().ToLowerInvariant())
        {
            sb.Append(ch switch
            {
                'ą' => 'a',
                'ć' => 'c',
                'ę' => 'e',
                'ł' => 'l',
                'ń' => 'n',
                'ó' => 'o',
                'ś' => 's',
                'ź' or 'ż' => 'z',
                _ => ch
            });
        }

        var slug = NonSlugCharsRegex.Replace(sb.ToString(), "_").Trim('_');
        return string.IsNullOrEmpty(slug) ? "import_" + Guid.NewGuid().ToString("N")[..6] : slug;
    }

    private static SpiceCountBreakdown CountSpices(IEnumerable<string> spices)
    {
        var breakdown = new SpiceCountBreakdown();
        foreach (var spice in spices)
        {
            switch (spice.Trim().ToLowerInvariant())
            {
                case "neutral":
                    breakdown.Neutral++;
                    break;
                case "funny":
                    breakdown.Funny++;
                    break;
                case "unhinged":
                    breakdown.Unhinged++;
                    break;
            }
        }

        return breakdown;
    }

    private static CardPack ClonePack(CardPack p) => new()
    {
        Id = p.Id,
        Name = p.Name,
        Description = p.Description,
        IsCustom = p.IsCustom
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
}
