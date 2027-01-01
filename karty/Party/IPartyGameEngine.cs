using System.Text.Json;

namespace Karty.Party;

public interface IPartyGameEngine
{
    string GameId { get; }
    string DisplayName { get; }
    bool IsRealtime { get; }
    bool IsFinished { get; }

    void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng);
    (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload);
    void HandleFastInput(string playerId, int dir, bool boost);
    bool Tick(double dtSeconds);
    object? BuildRealtimeTvFrame();
    object? BuildRealtimePlayerHud(string playerId);
    object BuildTvState();
    object BuildPlayerState(string playerId);
    Dictionary<string, int> GetFinalScores();
    List<PartyAwardDto> GetAwards();
}
