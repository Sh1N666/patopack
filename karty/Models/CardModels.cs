namespace Karty.Models;

public sealed class BlackCard
{
    public string Id { get; set; } = "";
    public string Text { get; set; } = "";
    public int Pick { get; set; } = 1;
    public string Spice { get; set; } = "neutral";
    public string Pack { get; set; } = "neutral";
    public List<string> Context { get; set; } = new();
    public string SlotType { get; set; } = "question";
}

public sealed class WhiteCard
{
    public string Id { get; set; } = "";
    public string Text { get; set; } = "";
    public string Spice { get; set; } = "neutral";
    public string Pack { get; set; } = "neutral";
    public List<string> Context { get; set; } = new();
    public string Form { get; set; } = "noun_phrase";
}

public sealed class CardPack
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public bool IsCustom { get; set; }
}

public sealed class DeckFile
{
    public List<CardPack> Packs { get; set; } = new();
    public List<BlackCard> Black { get; set; } = new();
    public List<WhiteCard> White { get; set; } = new();
}

public sealed class HandCard
{
    public string Id { get; set; } = "";
    public string Text { get; set; } = "";
    public bool IsBlank { get; set; }
    public string Spice { get; set; } = "neutral";
    public string Pack { get; set; } = "neutral";
}
