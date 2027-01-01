using System.Text.Json;
using System.Text.Json.Serialization;

namespace Karty.Party;

public sealed class PartyHubPhaseConverter()
    : JsonStringEnumConverter<PartyHubPhase>(JsonNamingPolicy.CamelCase);

[JsonConverter(typeof(PartyHubPhaseConverter))]
public enum PartyHubPhase
{
    Lobby,
    InGame,
    PostGame
}

public sealed class PartyPlayer
{
    public string Id { get; set; } = "";
    public string Token { get; set; } = "";
    public string Name { get; set; } = "";
    public string Avatar { get; set; } = "💀";
    public string Color { get; set; } = "#ec4899";
    public int MetaScore { get; set; }
    public int GamesWon { get; set; }
    public bool IsConnected { get; set; } = true;
    public DateTimeOffset LastReactionAt { get; set; } = DateTimeOffset.MinValue;
    public DateTimeOffset LastSoundAt { get; set; } = DateTimeOffset.MinValue;

    public PartyPlayerDto ToDto() => new()
    {
        Id = Id,
        Name = Name,
        Avatar = Avatar,
        Color = Color,
        MetaScore = MetaScore,
        GamesWon = GamesWon,
        IsConnected = IsConnected
    };
}

public sealed class PartyPlayerDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Avatar { get; set; } = "💀";
    public string Color { get; set; } = "#ec4899";
    public int MetaScore { get; set; }
    public int GamesWon { get; set; }
    public bool IsConnected { get; set; }
}

public sealed record PartyModeOption(string Value, string Label);

public sealed record PartyGameCatalogItem(
    string Id,
    string Name,
    string Tagline,
    string Description,
    int MinPlayers,
    string RecommendedPlayers,
    string DurationLabel,
    string Accent,
    string Badge,
    string Icon,
    List<PartyModeOption> ModeOptions);

public sealed class PartyGameConfig
{
    public int? Rounds { get; set; }
    public string? Mode { get; set; }
    public bool EnableBot { get; set; } = true;
    public double TimerMultiplier { get; set; } = 1.0;

    public PartyGameConfig Clone() => new()
    {
        Rounds = Rounds,
        Mode = Mode,
        EnableBot = EnableBot,
        TimerMultiplier = TimerMultiplier <= 0.25 ? 1.0 : Math.Min(3.0, TimerMultiplier)
    };
}

public sealed class PartyAwardDto
{
    public string PlayerId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string Title { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string Icon { get; set; } = "🏆";
}

public sealed class PartyStandingDto
{
    public string PlayerId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string Avatar { get; set; } = "💀";
    public string Color { get; set; } = "#ec4899";
    public int GameScore { get; set; }
    public int MetaDelta { get; set; }
    public int TotalMetaScore { get; set; }
    public int Rank { get; set; }
}

public sealed class PartyPostGameDto
{
    public string GameId { get; set; } = "";
    public string GameName { get; set; } = "";
    public List<PartyStandingDto> Standings { get; set; } = new();
    public List<PartyAwardDto> Awards { get; set; } = new();
    public string WinnerName { get; set; } = "";
}

public sealed class PartyRouletteDto
{
    public string SpinId { get; set; } = "";
    public string TargetGameId { get; set; } = "";
    public string TargetGameName { get; set; } = "";
    public string StartedAtUtc { get; set; } = "";
}

public sealed class PartyHistoryEntryDto
{
    public string GameId { get; set; } = "";
    public string GameName { get; set; } = "";
    public string WinnerName { get; set; } = "";
    public string PlayedAtUtc { get; set; } = "";
}

public sealed class PartyHubSnapshotDto
{
    public string RoomCode { get; set; } = "";
    public PartyHubPhase Phase { get; set; } = PartyHubPhase.Lobby;
    public string? ActiveGameId { get; set; }
    public string? ActiveGameName { get; set; }
    public bool IsHost { get; set; }
    public string? MyPlayerId { get; set; }
    public List<PartyPlayerDto> Players { get; set; } = new();
    public List<PartyGameCatalogItem> Catalog { get; set; } = new();
    public PartyRouletteDto? Roulette { get; set; }
    public PartyPostGameDto? PostGame { get; set; }
    public List<PartyHistoryEntryDto> GamesPlayedHistory { get; set; } = new();
}

public sealed record CreatePartyRoomRequest(string? HostName);

public sealed record CreatePartyRoomResponse(
    string RoomCode,
    string HostToken,
    string JoinUrl);

public sealed record PartyRoomInfoResponse(
    bool Exists,
    string RoomCode,
    string? Phase,
    string? ActiveGameId,
    string? ActiveGameName,
    int PlayerCount);

// --- Content Datasets ---

public sealed class FibbageDataset
{
    public List<FibbageQuestion> Questions { get; set; } = new();
}

public sealed class FibbageQuestion
{
    public string Id { get; set; } = "";
    public string Category { get; set; } = "polska";
    public string Prompt { get; set; } = "";
    public string Answer { get; set; } = "";
    public List<string> AlternateAnswers { get; set; } = new();
    public List<string> Decoys { get; set; } = new();
    public string FactNote { get; set; } = "";
}

public sealed class RoastDataset
{
    public List<RoastPromptItem> GeneralPrompts { get; set; } = new();
    public List<RoastPromptItem> PlayerPrompts { get; set; } = new();
}

public sealed class RoastPromptItem
{
    public string Id { get; set; } = "";
    public string Category { get; set; } = "chaos";
    public string Prompt { get; set; } = "";
    public List<string> BotAnswers { get; set; } = new();
}

public sealed class DrawDataset
{
    public List<DrawPromptItem> Prompts { get; set; } = new();
}

public sealed class DrawPromptItem
{
    public string Id { get; set; } = "";
    public string Category { get; set; } = "chaos";
    public string Text { get; set; } = "";
}

public sealed class SpectrumDataset
{
    public List<SpectrumScaleItem> Scales { get; set; } = new();
}

public sealed class SpectrumScaleItem
{
    public string Id { get; set; } = "";
    public string Left { get; set; } = "";
    public string Right { get; set; } = "";
    public string Vibe { get; set; } = "chaos";
}

public sealed class RatDataset
{
    public List<RatLocationItem> Locations { get; set; } = new();
    public List<string> InterrogationQuestions { get; set; } = new();
}

public sealed class RatLocationItem
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Vibe { get; set; } = "polska";
    public List<string> Roles { get; set; } = new();
}

public sealed class PartyValidationReport
{
    public bool Passed { get; set; }
    public Dictionary<string, int> Counts { get; set; } = new();
    public List<string> Errors { get; set; } = new();
    public List<string> Warnings { get; set; } = new();
}
