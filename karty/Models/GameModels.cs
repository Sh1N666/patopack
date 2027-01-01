using System.Text.Json;
using System.Text.Json.Serialization;

namespace Karty.Models;

public sealed class GamePhaseCamelCaseConverter()
    : JsonStringEnumConverter<GamePhase>(JsonNamingPolicy.CamelCase);

[JsonConverter(typeof(GamePhaseCamelCaseConverter))]
public enum GamePhase
{
    Lobby,
    Playing,
    Judging,
    RoundResult,
    GameOver
}

public sealed class RoomSettings
{
    public List<string> EnabledPacks { get; set; } = new() { "neutral", "funny", "unhinged", "jp2_jkm" };
    public List<string> AllowedSpices { get; set; } = new() { "neutral", "funny", "unhinged" };
    public int TargetScore { get; set; } = 7;
    public int HandSize { get; set; } = 10;
    public int RoundTimerSeconds { get; set; } = 60;
    public bool EnableRando { get; set; } = false;
    public bool EnablePick2And3 { get; set; } = true;
    public int BlankCardsPerPlayer { get; set; } = 1;
    public string MulliganMode { get; set; } = "free_once";
    public string JudgingMode { get; set; } = "czar";
    public bool AutoRevealOnTv { get; set; } = false;

    public RoomSettings Clone() => new()
    {
        EnabledPacks = EnabledPacks is null ? new() : new List<string>(EnabledPacks),
        AllowedSpices = AllowedSpices is null ? new() : new List<string>(AllowedSpices),
        TargetScore = TargetScore,
        HandSize = HandSize,
        RoundTimerSeconds = RoundTimerSeconds,
        EnableRando = EnableRando,
        EnablePick2And3 = EnablePick2And3,
        BlankCardsPerPlayer = BlankCardsPerPlayer,
        MulliganMode = MulliganMode,
        JudgingMode = JudgingMode,
        AutoRevealOnTv = AutoRevealOnTv
    };
}

public sealed class PlayerState
{
    public string Id { get; set; } = "";
    public string Token { get; set; } = "";
    public string Name { get; set; } = "";
    public int Score { get; set; }
    public bool IsHost { get; set; }
    public bool IsBot { get; set; }
    public bool IsConnected { get; set; } = true;
    public bool IsAfk { get; set; }
    public int MulligansUsed { get; set; }
    public List<HandCard> Hand { get; set; } = new();
    public int BlankCardsGiven { get; set; }
}

public sealed class SubmittedCardItem
{
    public string Text { get; set; } = "";
    public bool IsBlank { get; set; }
    public string Spice { get; set; } = "neutral";
    public string Pack { get; set; } = "neutral";
}

public sealed class SubmittedPlay
{
    public string Id { get; set; } = "";
    public string PlayerId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public bool IsRando { get; set; }
    public List<SubmittedCardItem> Cards { get; set; } = new();
    public bool Revealed { get; set; }
    public HashSet<string> Votes { get; set; } = new();
    public bool IsWinner { get; set; }
}

public sealed class RoundHistoryItem
{
    public int RoundNumber { get; set; }
    public string BlackText { get; set; } = "";
    public List<string> WhiteTexts { get; set; } = new();
    public string WinnerName { get; set; } = "";
    public bool IsRando { get; set; }
    public string BlackSpice { get; set; } = "neutral";
    public string BlackPack { get; set; } = "neutral";
    public List<string> WhiteSpices { get; set; } = new();
    public List<string> WhitePacks { get; set; } = new();
}
