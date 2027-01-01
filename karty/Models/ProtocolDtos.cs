namespace Karty.Models;

public sealed class RoomSnapshotDto
{
    public string RoomCode { get; set; } = "";
    public GamePhase Phase { get; set; } = GamePhase.Lobby;
    public int RoundNumber { get; set; }
    public int TimerRemaining { get; set; }
    public RoomSettings Settings { get; set; } = new();
    public bool IsHost { get; set; }
    public bool IsTvViewer { get; set; }
    public string? MyPlayerId { get; set; }
    public string? CurrentCzarId { get; set; }
    public List<PlayerDto> Players { get; set; } = new();
    public BlackCardDto? CurrentBlackCard { get; set; }
    public List<HandCard> MyHand { get; set; } = new();
    public List<string> MySubmittedCardIds { get; set; } = new();
    public List<SubmissionDto> Submissions { get; set; } = new();
    public RoundWinnerDto? RoundWinner { get; set; }
    public GameWinnerDto? GameWinner { get; set; }
    public List<RoundHistoryItem> RoundHistory { get; set; } = new();
    public int BlackRemaining { get; set; }
    public int WhiteRemaining { get; set; }
    public int BlackReshuffles { get; set; }
    public int WhiteReshuffles { get; set; }
    public List<CardPack> Packs { get; set; } = new();
    public string? MyVotesSubmissionId { get; set; }
    public bool AllRevealed { get; set; }
}

public sealed class PlayerDto
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public int Score { get; set; }
    public bool IsHost { get; set; }
    public bool IsBot { get; set; }
    public bool IsCzar { get; set; }
    public bool IsConnected { get; set; }
    public bool HasSubmitted { get; set; }
    public bool HasVoted { get; set; }
    public int MulligansUsed { get; set; }
    public bool IsAfk { get; set; }
}

public sealed class BlackCardDto
{
    public string Id { get; set; } = "";
    public string Text { get; set; } = "";
    public int Pick { get; set; } = 1;
    public string Spice { get; set; } = "neutral";
    public string Pack { get; set; } = "neutral";
    public string SlotType { get; set; } = "question";
}

public sealed class SubmissionCardDto
{
    public string Text { get; set; } = "";
    public bool IsBlank { get; set; }
}

public sealed class SubmissionDto
{
    public string Id { get; set; } = "";
    public List<SubmissionCardDto> Cards { get; set; } = new();
    public bool Revealed { get; set; }
    public int VoteCount { get; set; }
    public bool IsWinner { get; set; }
    public string? PlayerId { get; set; }
    public string? PlayerName { get; set; }
}

public sealed class RoundWinnerDto
{
    public string PlayerId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public string SubmissionId { get; set; } = "";
    public string BlackText { get; set; } = "";
    public List<string> WhiteTexts { get; set; } = new();
    public bool IsRando { get; set; }
}

public sealed class GameWinnerDto
{
    public string PlayerId { get; set; } = "";
    public string PlayerName { get; set; } = "";
    public int Score { get; set; }
    public bool IsRando { get; set; }
}

public sealed class SpiceCountBreakdown
{
    public int Neutral { get; set; }
    public int Funny { get; set; }
    public int Unhinged { get; set; }
}

public sealed class SpiceCountsDto
{
    public SpiceCountBreakdown Black { get; set; } = new();
    public SpiceCountBreakdown White { get; set; } = new();
}

public sealed class DeckSummaryDto
{
    public List<CardPack> Packs { get; set; } = new();
    public int BlackCount { get; set; }
    public int WhiteCount { get; set; }
    public List<BlackCard> Black { get; set; } = new();
    public List<WhiteCard> White { get; set; } = new();
    public SpiceCountsDto SpiceCounts { get; set; } = new();
}

public sealed record AddBlackCardRequest(
    string Text,
    int Pick,
    string? Spice,
    string? Pack,
    List<string>? Context,
    string? SlotType);

public sealed record AddWhiteCardRequest(
    string Text,
    string? Spice,
    string? Pack,
    List<string>? Context,
    string? Form);

public sealed record ImportPyxRequest(
    string? Json,
    string? PackName,
    string? PackId,
    string? Spice);

public sealed record CreateRoomRequest(
    string? HostName,
    bool HostPlays,
    RoomSettings? Settings);

public sealed record CreateRoomResponse(
    string RoomCode,
    string HostToken,
    string? PlayerToken,
    string JoinUrl);

public sealed record RoomInfoResponse(
    bool Exists,
    string RoomCode,
    string? Phase,
    int PlayerCount,
    RoomSettings? Settings);

public sealed record NetworkInterfaceDto(
    string Name,
    string Ip,
    string Url,
    bool IsPreferred);

public sealed record NetworkInfoDto(
    int Port,
    string DefaultIp,
    string JoinBaseUrl,
    List<NetworkInterfaceDto> Interfaces);
