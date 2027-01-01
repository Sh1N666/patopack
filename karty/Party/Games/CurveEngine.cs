using System.Text.Json;

namespace Karty.Party.Games;

public sealed class CurveEngine : IPartyGameEngine
{
    public const double ArenaWidth = 1200.0;
    public const double ArenaHeight = 760.0;
    public const double PowerUpRadius = 20.0;

    private const double WallMargin = 5.0;
    private const double BaseSpeed = 175.0;
    private const double TurnRate = 3.1;
    private const double HeadRadius = 5.0;
    private const double TrailRadius = 3.5;
    private const double FatTrailRadius = 7.5;
    private const double BoostSpeedMultiplier = 1.45;
    private const double BoostDrainPerSec = 42.0;
    private const double BoostRegenPerSec = 18.0;
    private const double BoostMinEnergy = 2.0;
    private const double MaxEnergy = 100.0;

    private const double PreviewDuration = 3.0;
    private const double RoundOverDuration = 4.0;
    private const double MaxTickDt = 0.1;
    private const double MaxSubStepDt = 0.02;

    private const double GapIntervalMin = 2.6;
    private const double GapIntervalMax = 4.2;
    private const double GapDuration = 0.32;

    private const double SelfGraceSeconds = 0.35;
    private const int SelfGraceTailSegments = 8;

    private const double PowerUpSpawnInterval = 4.5;
    private const int MaxPowerUps = 4;
    private const double PowerUpPickupRadius = 26.0;
    private const double PowerUpPickupRadiusSq = PowerUpPickupRadius * PowerUpPickupRadius;
    private const double PowerUpMargin = 90.0;

    private const double SpawnMinX = 180.0;
    private const double SpawnMaxX = 1020.0;
    private const double SpawnMinY = 150.0;
    private const double SpawnMaxY = 610.0;

    private const double CellSize = 40.0;
    private const int GridCols = 30; // 1200 / 40
    private const int GridRows = 19; // 760 / 40
    private const int MaxKillFeedEntries = 5;

    private const string PhasePreview = "preview";
    private const string PhasePlaying = "playing";
    private const string PhaseRoundOver = "round_over";
    private const string PhaseFinished = "finished";

    private static readonly double TwoPi = Math.PI * 2.0;

    private static readonly string[] FallbackColors =
    [
        "#84cc16", "#ec4899", "#06b6d4", "#facc15",
        "#a855f7", "#f97316", "#38bdf8", "#ef4444"
    ];

    private static readonly PowerUpDef[] PowerUpDefs =
    [
        new("invert_others", "Bimber z metanolem"),
        new("fat_self", "Po trzech kebabach"),
        new("ghost_self", "L4 od psychiatry"),
        new("speed_self", "Kawa z Red Bullem"),
        new("clear_trails", "Amnestia"),
        new("slow_others", "Korek na S7")
    ];

    private static readonly string[] WallDeathMessages =
    [
        "{0} zajebał w ścianę jak pijany na rondzie",
        "{0} sprawdził, czy ściana jest z betonu — kurwa, jest",
        "{0} przyjebał czołówkę w bandę i tyle z jazdy",
        "{0} pojechał prosto w mur, bo GPS zjebał trasę",
        "{0} zaliczył bliskie spotkanie ze ścianą na pełnej kurwie",
        "{0} zapomniał, że to nie Mario Kart i przywalił w bandę"
    ];

    private static readonly string[] SelfDeathMessages =
    [
        "{0} zginął przez własną głupotę",
        "{0} wjebał się we własny ogon — brawo, zjebie",
        "{0} sam się wyeliminował, ja pierdolę",
        "{0} zamknął się we własnej pętli jak w robocie na etacie",
        "{0} pokonał jedynego godnego rywala: samego siebie"
    ];

    private static readonly string[] KillMessages =
    [
        "{0} wjebał się w ślad {1}",
        "{0} połknął gówno zostawione przez {1}",
        "{1} bezlitośnie zajechał drogę dla {0}",
        "{0} nadział się na linię {1} jak na mandat za prędkość",
        "{1} wysłał {0} do rowu z prędkością światła",
        "{0} próbował wyprzedzić {1} — no i chuj, nie wyszło"
    ];

    private readonly List<SnakeState> _snakes = new(8);
    private readonly Dictionary<string, SnakeState> _snakesById = new(StringComparer.Ordinal);
    private readonly List<TrailSegment> _segments = new(2048);
    private readonly List<SegmentDto> _pendingSegments = new(64);
    private readonly List<CurveEventDto> _pendingEvents = new(16);
    private readonly List<ActivePowerUp> _powerUps = new(MaxPowerUps);
    private readonly List<string> _killFeed = new(MaxKillFeedEntries + 1);
    private readonly List<SnakeState> _pendingDeaths = new(8);
    private readonly List<int>[] _grid = new List<int>[GridCols * GridRows];

    private Random _rng = new();
    private string _phase = PhasePreview;
    private int _round;
    private int _targetScore = 10;
    private long _tick;
    private double _simTime;
    private double _phaseTimer;
    private double _nextPowerUpTimer = PowerUpSpawnInterval;
    private int _nextPowerUpId = 1;
    private bool _pendingClear;
    private string? _roundWinnerName;
    private string _lastKill = "";

    public CurveEngine()
    {
        for (var i = 0; i < _grid.Length; i++)
        {
            _grid[i] = new List<int>(8);
        }
    }

    public string GameId => "curve";
    public string DisplayName => "Krzywa Jazda";
    public bool IsRealtime => true;
    public bool IsFinished => _phase == PhaseFinished;

    public void Start(IReadOnlyList<PartyPlayer> players, PartyGameConfig config, Random rng)
    {
        _rng = rng;
        _snakes.Clear();
        _snakesById.Clear();
        _killFeed.Clear();
        _lastKill = "";
        _round = 0;
        _tick = 0;
        _roundWinnerName = null;
        _nextPowerUpId = 1;
        ClearArenaTrails(emitClearFlag: false);
        _pendingEvents.Clear();
        _powerUps.Clear();

        var count = players.Count;
        _targetScore = config.Rounds is > 0
            ? Math.Clamp(config.Rounds.Value, 5, 40)
            : count switch
            {
                <= 2 => 10,
                3 => 15,
                _ => 20
            };

        for (var i = 0; i < count; i++)
        {
            var p = players[i];
            var color = string.IsNullOrWhiteSpace(p.Color)
                ? FallbackColors[i % FallbackColors.Length]
                : p.Color;
            var name = string.IsNullOrWhiteSpace(p.Name)
                ? $"Gracz {i + 1}"
                : p.Name;

            var snake = new SnakeState(i, p.Id, name, color);
            _snakes.Add(snake);
            _snakesById[p.Id] = snake;
        }

        if (_snakes.Count == 0)
        {
            _phase = PhaseFinished;
            _phaseTimer = 0.0;
            return;
        }

        StartRound();
    }

    public void HandleFastInput(string playerId, int dir, bool boost)
    {
        if (string.IsNullOrEmpty(playerId)) return;
        if (!_snakesById.TryGetValue(playerId, out var snake)) return;

        var clamped = dir < -1 ? -1 : (dir > 1 ? 1 : dir);
        Volatile.Write(ref snake.InputDir, clamped);
        Volatile.Write(ref snake.InputBoost, boost);
    }

    public (bool Ok, string? Error) HandleCommand(string? playerId, bool isHost, string action, JsonElement payload)
    {
        if (string.IsNullOrWhiteSpace(action))
            return (false, "Brak akcji.");

        var act = action.Trim();
        if (string.Equals(act, "next", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(act, "skip_timer", StringComparison.OrdinalIgnoreCase))
        {
            if (!isHost)
                return (false, "Tylko host może pominąć odliczanie.");

            if (_phase == PhasePreview)
            {
                EnterPlayingPhase();
                return (true, null);
            }

            if (_phase == PhaseRoundOver)
            {
                StartRound();
                return (true, null);
            }

            return (false, "Nie można teraz pominąć timera.");
        }

        if (string.Equals(act, "input", StringComparison.OrdinalIgnoreCase))
        {
            if (string.IsNullOrEmpty(playerId) || !_snakesById.ContainsKey(playerId))
                return (false, "Nieznany gracz.");

            var dir = 0;
            var boost = false;
            if (payload.ValueKind == JsonValueKind.Object)
            {
                if (payload.TryGetProperty("dir", out var dirProp))
                {
                    if (dirProp.ValueKind == JsonValueKind.Number)
                    {
                        if (dirProp.TryGetInt32(out var intDir))
                            dir = intDir;
                        else if (dirProp.TryGetDouble(out var dblDir))
                            dir = (int)Math.Round(dblDir);
                    }
                }

                if (payload.TryGetProperty("boost", out var boostProp))
                {
                    boost = boostProp.ValueKind == JsonValueKind.True;
                }
            }

            HandleFastInput(playerId, dir, boost);
            return (true, null);
        }

        return (false, $"Nieznana akcja: {action}");
    }

    public bool Tick(double dtSeconds)
    {
        if (_phase == PhaseFinished) return false;
        if (double.IsNaN(dtSeconds) || double.IsInfinity(dtSeconds) || dtSeconds <= 0.0)
            return false;

        var dt = Math.Min(dtSeconds, MaxTickDt);
        _tick++;

        if (_phase == PhasePreview)
        {
            _phaseTimer -= dt;
            if (_phaseTimer <= 0.0)
            {
                EnterPlayingPhase();
                return true;
            }
            return false;
        }

        if (_phase == PhaseRoundOver)
        {
            _phaseTimer -= dt;
            if (_phaseTimer <= 0.0)
            {
                StartRound();
                return true;
            }
            return false;
        }

        // PhasePlaying
        var steps = dt > MaxSubStepDt ? (int)Math.Ceiling(dt / MaxSubStepDt) : 1;
        if (steps > 5) steps = 5;
        var subDt = dt / steps;

        var changed = false;
        for (var s = 0; s < steps; s++)
        {
            if (StepPlaying(subDt))
            {
                changed = true;
                if (_phase != PhasePlaying)
                    break;
            }
        }

        return changed;
    }

    private bool StepPlaying(double dt)
    {
        _simTime += dt;
        var stateChanged = false;

        // Spawn power-ups periodically
        _nextPowerUpTimer -= dt;
        if (_nextPowerUpTimer <= 0.0)
        {
            _nextPowerUpTimer = PowerUpSpawnInterval;
            if (_powerUps.Count < MaxPowerUps)
            {
                SpawnPowerUp();
            }
        }

        var count = _snakes.Count;

        // 1. Move all alive snakes (computing next positions before collision checks)
        for (var i = 0; i < count; i++)
        {
            var snake = _snakes[i];
            if (!snake.Alive) continue;

            var inputDir = Volatile.Read(ref snake.InputDir);
            var inputBoost = Volatile.Read(ref snake.InputBoost);

            var effectiveDir = snake.InvertTimer > 0.0 ? -inputDir : inputDir;
            if (effectiveDir != 0)
            {
                snake.Angle = NormalizeAngle(snake.Angle + effectiveDir * TurnRate * dt);
            }

            var isBoosting = inputBoost && snake.BoostEnergy > BoostMinEnergy;
            if (isBoosting)
            {
                snake.BoostEnergy = Math.Max(0.0, snake.BoostEnergy - BoostDrainPerSec * dt);
            }
            else
            {
                snake.BoostEnergy = Math.Min(MaxEnergy, snake.BoostEnergy + BoostRegenPerSec * dt);
            }
            snake.IsBoosting = isBoosting;

            var speed = BaseSpeed;
            if (isBoosting) speed *= BoostSpeedMultiplier;
            if (snake.SpeedTimer > 0.0) speed *= 1.5;
            if (snake.SlowTimer > 0.0) speed *= 0.6;

            snake.NextX = snake.X + Math.Cos(snake.Angle) * speed * dt;
            snake.NextY = snake.Y + Math.Sin(snake.Angle) * speed * dt;
            snake.WrappedThisStep = false;

            // Update gap state
            if (snake.Drawing)
            {
                snake.GapTimer -= dt;
                if (snake.GapTimer <= 0.0)
                {
                    snake.Drawing = false;
                    snake.GapRemaining = GapDuration;
                }
            }
            else
            {
                snake.GapRemaining -= dt;
                if (snake.GapRemaining <= 0.0)
                {
                    snake.Drawing = true;
                    snake.GapTimer = NextRange(GapIntervalMin, GapIntervalMax);
                }
            }
        }

        // 2. Power-up pickups (before trail collisions so Amnestia can save you at the last moment)
        for (var i = 0; i < count; i++)
        {
            var snake = _snakes[i];
            if (!snake.Alive || _powerUps.Count == 0) continue;

            for (var p = _powerUps.Count - 1; p >= 0; p--)
            {
                var pu = _powerUps[p];
                var dSq = DistancePointToSegmentSq(pu.X, pu.Y, snake.X, snake.Y, snake.NextX, snake.NextY);
                if (dSq < PowerUpPickupRadiusSq)
                {
                    _powerUps.RemoveAt(p);
                    ApplyPowerUp(snake, pu);
                }
            }
        }

        // 3. Wall & trail collisions (collect all deaths first so simultaneous crashes are fair)
        _pendingDeaths.Clear();
        const double usableW = ArenaWidth - 2.0 * WallMargin;
        const double usableH = ArenaHeight - 2.0 * WallMargin;

        for (var i = 0; i < count; i++)
        {
            var snake = _snakes[i];
            if (!snake.Alive) continue;

            var nx = snake.NextX;
            var ny = snake.NextY;
            var hitWall = nx < WallMargin || nx > ArenaWidth - WallMargin ||
                          ny < WallMargin || ny > ArenaHeight - WallMargin;

            if (hitWall)
            {
                if (snake.GhostTimer > 0.0)
                {
                    if (nx < WallMargin)
                        nx = ArenaWidth - WallMargin - ((WallMargin - nx) % usableW);
                    else if (nx > ArenaWidth - WallMargin)
                        nx = WallMargin + ((nx - (ArenaWidth - WallMargin)) % usableW);

                    if (ny < WallMargin)
                        ny = ArenaHeight - WallMargin - ((WallMargin - ny) % usableH);
                    else if (ny > ArenaHeight - WallMargin)
                        ny = WallMargin + ((ny - (ArenaHeight - WallMargin)) % usableH);

                    snake.NextX = nx;
                    snake.NextY = ny;
                    snake.WrappedThisStep = true;
                }
                else
                {
                    snake.PendingDeath = DeathReason.Wall;
                    snake.PendingKiller = null;
                    snake.X = Math.Clamp(nx, WallMargin, ArenaWidth - WallMargin);
                    snake.Y = Math.Clamp(ny, WallMargin, ArenaHeight - WallMargin);
                    _pendingDeaths.Add(snake);
                    continue;
                }
            }

            if (snake.GhostTimer <= 0.0)
            {
                var killer = CheckTrailCollision(snake, nx, ny);
                if (killer is not null)
                {
                    snake.PendingDeath = killer.Index == snake.Index ? DeathReason.SelfTrail : DeathReason.OtherTrail;
                    snake.PendingKiller = killer;
                    snake.X = nx;
                    snake.Y = ny;
                    _pendingDeaths.Add(snake);
                }
            }
        }

        // 4. Process deaths & award +1 to all OTHER still-alive snakes
        if (_pendingDeaths.Count > 0)
        {
            for (var d = 0; d < _pendingDeaths.Count; d++)
            {
                _pendingDeaths[d].Alive = false;
                _pendingDeaths[d].IsBoosting = false;
            }

            for (var d = 0; d < _pendingDeaths.Count; d++)
            {
                var dead = _pendingDeaths[d];
                dead.Deaths++;

                for (var i = 0; i < count; i++)
                {
                    var other = _snakes[i];
                    if (other.Alive && other.Index != dead.Index)
                    {
                        other.Score++;
                        stateChanged = true;
                    }
                }

                string msg;
                if (dead.PendingDeath == DeathReason.Wall)
                {
                    dead.WallSuicides++;
                    msg = string.Format(PickRandom(WallDeathMessages), dead.Name);
                }
                else if (dead.PendingDeath == DeathReason.SelfTrail || dead.PendingKiller is null)
                {
                    dead.SelfTrailDeaths++;
                    msg = string.Format(PickRandom(SelfDeathMessages), dead.Name);
                }
                else
                {
                    dead.PendingKiller.Kills++;
                    msg = string.Format(PickRandom(KillMessages), dead.Name, dead.PendingKiller.Name);
                }

                PushKillFeed(msg);
                _pendingEvents.Add(new CurveEventDto(
                    "crash",
                    Round1(dead.X),
                    Round1(dead.Y),
                    dead.Id,
                    msg,
                    dead.Color));
            }
        }

        // 5. Commit positions, add trail segments, decrement active effect timers
        for (var i = 0; i < count; i++)
        {
            var snake = _snakes[i];
            if (!snake.Alive) continue;

            var oldX = snake.X;
            var oldY = snake.Y;
            var newX = snake.NextX;
            var newY = snake.NextY;
            snake.X = newX;
            snake.Y = newY;

            if (snake.Drawing && !snake.WrappedThisStep)
            {
                var dx = newX - oldX;
                var dy = newY - oldY;
                if (dx * dx + dy * dy > 1e-6)
                {
                    var radius = snake.FatTimer > 0.0 ? FatTrailRadius : TrailRadius;
                    AddTrailSegment(snake, oldX, oldY, newX, newY, radius);
                }
            }

            if (snake.InvertTimer > 0.0) snake.InvertTimer = Math.Max(0.0, snake.InvertTimer - dt);
            if (snake.FatTimer > 0.0) snake.FatTimer = Math.Max(0.0, snake.FatTimer - dt);
            if (snake.GhostTimer > 0.0) snake.GhostTimer = Math.Max(0.0, snake.GhostTimer - dt);
            if (snake.SpeedTimer > 0.0) snake.SpeedTimer = Math.Max(0.0, snake.SpeedTimer - dt);
            if (snake.SlowTimer > 0.0) snake.SlowTimer = Math.Max(0.0, snake.SlowTimer - dt);
        }

        // 6. Check end-of-round condition
        var aliveCount = 0;
        SnakeState? lastAlive = null;
        for (var i = 0; i < count; i++)
        {
            if (_snakes[i].Alive)
            {
                aliveCount++;
                lastAlive = _snakes[i];
            }
        }

        var roundEnded = count <= 1 ? aliveCount == 0 : aliveCount <= 1;
        if (roundEnded)
        {
            FinishRound(lastAlive, count);
            stateChanged = true;
        }

        return stateChanged;
    }

    private void FinishRound(SnakeState? lastAlive, int playerCount)
    {
        if (lastAlive is not null)
        {
            lastAlive.RoundsWon++;
            _roundWinnerName = lastAlive.Name;
        }
        else
        {
            _roundWinnerName = playerCount <= 1 ? "Koniec jazdy" : "Wszyscy martwi — remis";
        }

        var reachedTarget = false;
        for (var i = 0; i < _snakes.Count; i++)
        {
            if (_snakes[i].Score >= _targetScore)
            {
                reachedTarget = true;
                break;
            }
        }

        if (reachedTarget)
        {
            _phase = PhaseFinished;
            _phaseTimer = 0.0;
        }
        else
        {
            _phase = PhaseRoundOver;
            _phaseTimer = RoundOverDuration;
        }
    }

    private SnakeState? CheckTrailCollision(SnakeState snake, double px, double py)
    {
        var minCx = Math.Clamp((int)((px - HeadRadius) / CellSize), 0, GridCols - 1);
        var maxCx = Math.Clamp((int)((px + HeadRadius) / CellSize), 0, GridCols - 1);
        var minCy = Math.Clamp((int)((py - HeadRadius) / CellSize), 0, GridRows - 1);
        var maxCy = Math.Clamp((int)((py + HeadRadius) / CellSize), 0, GridRows - 1);

        var bestDistSq = double.MaxValue;
        SnakeState? bestKiller = null;

        for (var cy = minCy; cy <= maxCy; cy++)
        {
            var rowOffset = cy * GridCols;
            for (var cx = minCx; cx <= maxCx; cx++)
            {
                var bucket = _grid[rowOffset + cx];
                for (var i = 0; i < bucket.Count; i++)
                {
                    var seg = _segments[bucket[i]];
                    if (seg.SnakeIndex == snake.Index)
                    {
                        if (_simTime - seg.CreatedAt < SelfGraceSeconds) continue;
                        if (seg.Seq > snake.TrailSeq - SelfGraceTailSegments) continue;
                    }

                    var hitRadius = HeadRadius + seg.Radius;
                    var hitRadiusSq = hitRadius * hitRadius;
                    var distSq = DistancePointToSegmentSq(px, py, seg.X1, seg.Y1, seg.X2, seg.Y2);
                    if (distSq <= hitRadiusSq && distSq < bestDistSq)
                    {
                        bestDistSq = distSq;
                        bestKiller = _snakes[seg.SnakeIndex];
                    }
                }
            }
        }

        return bestKiller;
    }

    private void AddTrailSegment(SnakeState snake, double x1, double y1, double x2, double y2, double radius)
    {
        snake.TrailSeq++;
        var segIdx = _segments.Count;
        _segments.Add(new TrailSegment(
            x1, y1, x2, y2,
            radius,
            snake.Index,
            snake.TrailSeq,
            _simTime,
            snake.Color));

        var minCx = Math.Clamp((int)((Math.Min(x1, x2) - radius) / CellSize), 0, GridCols - 1);
        var maxCx = Math.Clamp((int)((Math.Max(x1, x2) + radius) / CellSize), 0, GridCols - 1);
        var minCy = Math.Clamp((int)((Math.Min(y1, y2) - radius) / CellSize), 0, GridRows - 1);
        var maxCy = Math.Clamp((int)((Math.Max(y1, y2) + radius) / CellSize), 0, GridRows - 1);

        for (var cy = minCy; cy <= maxCy; cy++)
        {
            var rowOffset = cy * GridCols;
            for (var cx = minCx; cx <= maxCx; cx++)
            {
                _grid[rowOffset + cx].Add(segIdx);
            }
        }

        _pendingSegments.Add(new SegmentDto(
            Round1(x1),
            Round1(y1),
            Round1(x2),
            Round1(y2),
            snake.Color,
            Round1(radius * 2.0),
            snake.Id));
    }

    private void SpawnPowerUp()
    {
        var def = PowerUpDefs[_rng.Next(PowerUpDefs.Length)];
        double bestX = ArenaWidth * 0.5;
        double bestY = ArenaHeight * 0.5;
        double bestMinDistSq = -1.0;

        for (var attempt = 0; attempt < 40; attempt++)
        {
            var x = NextRange(PowerUpMargin, ArenaWidth - PowerUpMargin);
            var y = NextRange(PowerUpMargin, ArenaHeight - PowerUpMargin);

            var minDistSq = double.MaxValue;
            for (var i = 0; i < _powerUps.Count; i++)
            {
                var d = DistSq(x, y, _powerUps[i].X, _powerUps[i].Y);
                if (d < minDistSq) minDistSq = d;
            }
            for (var i = 0; i < _snakes.Count; i++)
            {
                if (!_snakes[i].Alive) continue;
                var d = DistSq(x, y, _snakes[i].X, _snakes[i].Y);
                if (d < minDistSq) minDistSq = d;
            }

            if (minDistSq >= 60.0 * 60.0)
            {
                bestX = x;
                bestY = y;
                break;
            }

            if (minDistSq > bestMinDistSq)
            {
                bestMinDistSq = minDistSq;
                bestX = x;
                bestY = y;
            }
        }

        _powerUps.Add(new ActivePowerUp(_nextPowerUpId++, def.Type, def.Label, bestX, bestY));
    }

    private void ApplyPowerUp(SnakeState collector, ActivePowerUp pu)
    {
        collector.PowerUpsCollected++;

        switch (pu.Type)
        {
            case "invert_others":
                for (var i = 0; i < _snakes.Count; i++)
                {
                    var s = _snakes[i];
                    if (s.Alive && s.Index != collector.Index)
                        s.InvertTimer = Math.Max(s.InvertTimer, 4.5);
                }
                break;

            case "fat_self":
                collector.FatTimer = Math.Max(collector.FatTimer, 5.0);
                break;

            case "ghost_self":
                collector.GhostTimer = Math.Max(collector.GhostTimer, 4.0);
                break;

            case "speed_self":
                collector.SpeedTimer = Math.Max(collector.SpeedTimer, 4.0);
                break;

            case "clear_trails":
                ClearArenaTrails(emitClearFlag: true);
                _pendingEvents.Add(new CurveEventDto(
                    "clear",
                    Round1(pu.X),
                    Round1(pu.Y),
                    collector.Id,
                    pu.Label,
                    collector.Color));
                break;

            case "slow_others":
                for (var i = 0; i < _snakes.Count; i++)
                {
                    var s = _snakes[i];
                    if (s.Alive && s.Index != collector.Index)
                        s.SlowTimer = Math.Max(s.SlowTimer, 4.5);
                }
                break;
        }

        _pendingEvents.Add(new CurveEventDto(
            "powerup",
            Round1(pu.X),
            Round1(pu.Y),
            collector.Id,
            pu.Label,
            collector.Color));
    }

    private void StartRound()
    {
        _round++;
        _simTime = 0.0;
        _phase = PhasePreview;
        _phaseTimer = PreviewDuration;
        _nextPowerUpTimer = PowerUpSpawnInterval;
        _roundWinnerName = null;

        _powerUps.Clear();
        ClearArenaTrails(emitClearFlag: true);
        PlaceSnakesSafely();
    }

    private void EnterPlayingPhase()
    {
        _phase = PhasePlaying;
        _phaseTimer = 0.0;
        _simTime = 0.0;
        _nextPowerUpTimer = PowerUpSpawnInterval;
        _pendingEvents.Add(new CurveEventDto(
            "round_start",
            ArenaWidth * 0.5,
            ArenaHeight * 0.5,
            null,
            $"Runda {_round}",
            null));
    }

    private void PlaceSnakesSafely()
    {
        double[] minDistances = [220.0, 160.0, 110.0, 70.0];
        var centerX = ArenaWidth * 0.5;
        var centerY = ArenaHeight * 0.5;

        for (var i = 0; i < _snakes.Count; i++)
        {
            var snake = _snakes[i];
            double chosenX = centerX;
            double chosenY = centerY;
            var placed = false;

            for (var t = 0; t < minDistances.Length && !placed; t++)
            {
                var reqSq = minDistances[t] * minDistances[t];
                for (var attempt = 0; attempt < 120; attempt++)
                {
                    var x = NextRange(SpawnMinX, SpawnMaxX);
                    var y = NextRange(SpawnMinY, SpawnMaxY);
                    var ok = true;
                    for (var j = 0; j < i; j++)
                    {
                        if (DistSq(x, y, _snakes[j].X, _snakes[j].Y) < reqSq)
                        {
                            ok = false;
                            break;
                        }
                    }

                    if (ok)
                    {
                        chosenX = x;
                        chosenY = y;
                        placed = true;
                        break;
                    }
                }
            }

            if (!placed)
            {
                var bestMinSq = -1.0;
                for (var attempt = 0; attempt < 40; attempt++)
                {
                    var x = NextRange(SpawnMinX, SpawnMaxX);
                    var y = NextRange(SpawnMinY, SpawnMaxY);
                    var minSq = double.MaxValue;
                    for (var j = 0; j < i; j++)
                    {
                        var d = DistSq(x, y, _snakes[j].X, _snakes[j].Y);
                        if (d < minSq) minSq = d;
                    }

                    if (minSq > bestMinSq)
                    {
                        bestMinSq = minSq;
                        chosenX = x;
                        chosenY = y;
                    }
                }
            }

            var toCenter = Math.Atan2(centerY - chosenY, centerX - chosenX);
            var angle = NormalizeAngle(toCenter + NextRange(-0.55, 0.55));

            snake.X = chosenX;
            snake.Y = chosenY;
            snake.NextX = chosenX;
            snake.NextY = chosenY;
            snake.Angle = angle;
            snake.Alive = true;
            snake.Drawing = true;
            snake.WrappedThisStep = false;
            snake.IsBoosting = false;
            snake.BoostEnergy = MaxEnergy;
            snake.GapTimer = NextRange(GapIntervalMin, GapIntervalMax);
            snake.GapRemaining = 0.0;
            snake.TrailSeq = 0;
            snake.InvertTimer = 0.0;
            snake.FatTimer = 0.0;
            snake.GhostTimer = 0.0;
            snake.SpeedTimer = 0.0;
            snake.SlowTimer = 0.0;
            snake.PendingDeath = DeathReason.None;
            snake.PendingKiller = null;
        }
    }

    private void ClearArenaTrails(bool emitClearFlag)
    {
        _segments.Clear();
        _pendingSegments.Clear();
        for (var i = 0; i < _grid.Length; i++)
        {
            _grid[i].Clear();
        }
        if (emitClearFlag)
        {
            _pendingClear = true;
        }
    }

    private void PushKillFeed(string message)
    {
        _lastKill = message;
        _killFeed.Add(message);
        if (_killFeed.Count > MaxKillFeedEntries)
        {
            _killFeed.RemoveAt(0);
        }
    }

    public object? BuildRealtimeTvFrame()
    {
        var snakeDtos = new List<SnakeFrameDto>(_snakes.Count);
        for (var i = 0; i < _snakes.Count; i++)
        {
            snakeDtos.Add(ToSnakeFrameDto(_snakes[i]));
        }

        var powerUpDtos = BuildPowerUpDtos();
        var newSegments = _pendingSegments.Count > 0 ? _pendingSegments.ToArray() : [];
        var events = _pendingEvents.Count > 0 ? _pendingEvents.ToArray() : [];
        var killFeed = _killFeed.Count > 0 ? _killFeed.ToArray() : [];
        var clearFlag = _pendingClear;

        _pendingSegments.Clear();
        _pendingEvents.Clear();
        _pendingClear = false;

        return new RealtimeTvFrameDto(
            _tick,
            _phase,
            _round,
            _targetScore,
            Round1(Math.Max(0.0, _phaseTimer)),
            ArenaWidth,
            ArenaHeight,
            clearFlag,
            snakeDtos,
            newSegments,
            powerUpDtos,
            killFeed,
            events,
            _roundWinnerName);
    }

    public object? BuildRealtimePlayerHud(string playerId)
    {
        if (string.IsNullOrEmpty(playerId) || !_snakesById.TryGetValue(playerId, out var snake))
            return null;

        return new RealtimePlayerHudDto(
            _phase,
            _round,
            Round1(Math.Max(0.0, _phaseTimer)),
            snake.Alive,
            snake.Score,
            _targetScore,
            Round1(snake.BoostEnergy),
            BuildActiveEffects(snake),
            _lastKill,
            snake.Color);
    }

    public object BuildTvState()
    {
        var snakeDtos = new List<SnakeFrameDto>(_snakes.Count);
        for (var i = 0; i < _snakes.Count; i++)
        {
            snakeDtos.Add(ToSnakeFrameDto(_snakes[i]));
        }

        var fullTrails = new SegmentDto[_segments.Count];
        for (var i = 0; i < _segments.Count; i++)
        {
            var seg = _segments[i];
            fullTrails[i] = new SegmentDto(
                Round1(seg.X1),
                Round1(seg.Y1),
                Round1(seg.X2),
                Round1(seg.Y2),
                seg.Color,
                Round1(seg.Radius * 2.0),
                _snakes[seg.SnakeIndex].Id);
        }

        return new TvStateDto(
            GameId,
            DisplayName,
            _tick,
            _phase,
            _round,
            _targetScore,
            Round1(Math.Max(0.0, _phaseTimer)),
            ArenaWidth,
            ArenaHeight,
            snakeDtos,
            fullTrails,
            BuildPowerUpDtos(),
            _killFeed.Count > 0 ? _killFeed.ToArray() : [],
            _roundWinnerName);
    }

    public object BuildPlayerState(string playerId)
    {
        if (string.IsNullOrEmpty(playerId) || !_snakesById.TryGetValue(playerId, out var snake))
        {
            return new PlayerStateDto(
                GameId,
                DisplayName,
                playerId ?? "",
                "",
                _phase,
                _round,
                Round1(Math.Max(0.0, _phaseTimer)),
                false,
                0,
                _targetScore,
                0.0,
                [],
                _lastKill,
                "#84cc16",
                false,
                false,
                false,
                false,
                false,
                false,
                _roundWinnerName);
        }

        return new PlayerStateDto(
            GameId,
            DisplayName,
            snake.Id,
            snake.Name,
            _phase,
            _round,
            Round1(Math.Max(0.0, _phaseTimer)),
            snake.Alive,
            snake.Score,
            _targetScore,
            Round1(snake.BoostEnergy),
            BuildActiveEffects(snake),
            _lastKill,
            snake.Color,
            snake.IsBoosting,
            snake.InvertTimer > 0.0,
            snake.GhostTimer > 0.0,
            snake.FatTimer > 0.0,
            snake.SpeedTimer > 0.0,
            snake.SlowTimer > 0.0,
            _roundWinnerName);
    }

    public Dictionary<string, int> GetFinalScores()
    {
        var scores = new Dictionary<string, int>(_snakes.Count, StringComparer.Ordinal);
        for (var i = 0; i < _snakes.Count; i++)
        {
            scores[_snakes[i].Id] = _snakes[i].Score;
        }
        return scores;
    }

    public List<PartyAwardDto> GetAwards()
    {
        var awards = new List<PartyAwardDto>();
        if (_snakes.Count == 0) return awards;

        var wallKing = FindMax(static s => s.WallSuicides);
        if (wallKing is not null && wallKing.WallSuicides > 0)
        {
            awards.Add(new PartyAwardDto
            {
                PlayerId = wallKing.Id,
                PlayerName = wallKing.Name,
                Title = "Król Ściany",
                Subtitle = $"Zajebał w bandę {wallKing.WallSuicides}×",
                Icon = "🧱"
            });
        }

        var kebabKing = FindMax(static s => s.PowerUpsCollected);
        if (kebabKing is not null && kebabKing.PowerUpsCollected > 0)
        {
            awards.Add(new PartyAwardDto
            {
                PlayerId = kebabKing.Id,
                PlayerName = kebabKing.Name,
                Title = "Koneser Kebaba",
                Subtitle = $"Zebrał {kebabKing.PowerUpsCollected} power-upów",
                Icon = "🥙"
            });
        }

        var killer = FindMax(static s => s.Kills);
        if (killer is not null && killer.Kills > 0)
        {
            awards.Add(new PartyAwardDto
            {
                PlayerId = killer.Id,
                PlayerName = killer.Name,
                Title = "Masowy Morderca",
                Subtitle = $"{killer.Kills} typów wjebało się w jego ślad",
                Icon = "💀"
            });
        }

        var selfKiller = FindMax(static s => s.SelfTrailDeaths);
        if (selfKiller is not null && selfKiller.SelfTrailDeaths > 0)
        {
            awards.Add(new PartyAwardDto
            {
                PlayerId = selfKiller.Id,
                PlayerName = selfKiller.Name,
                Title = "Sabotażysta Roku",
                Subtitle = $"Własny ogon zabił go {selfKiller.SelfTrailDeaths}×",
                Icon = "🤡"
            });
        }

        if (awards.Count == 0)
        {
            var survivor = FindMax(static s => s.RoundsWon);
            if (survivor is not null && survivor.RoundsWon > 0)
            {
                awards.Add(new PartyAwardDto
                {
                    PlayerId = survivor.Id,
                    PlayerName = survivor.Name,
                    Title = "Mistrz Kierownicy",
                    Subtitle = $"Wygrał {survivor.RoundsWon} rund bez dramatu",
                    Icon = "🏆"
                });
            }
        }

        return awards;
    }

    private SnakeState? FindMax(Func<SnakeState, int> selector)
    {
        SnakeState? best = null;
        var bestVal = 0;
        for (var i = 0; i < _snakes.Count; i++)
        {
            var val = selector(_snakes[i]);
            if (val > bestVal)
            {
                bestVal = val;
                best = _snakes[i];
            }
        }
        return best;
    }

    private PowerUpDto[] BuildPowerUpDtos()
    {
        if (_powerUps.Count == 0) return [];
        var result = new PowerUpDto[_powerUps.Count];
        for (var i = 0; i < _powerUps.Count; i++)
        {
            var pu = _powerUps[i];
            result[i] = new PowerUpDto(pu.Id, pu.Type, pu.Label, Round1(pu.X), Round1(pu.Y));
        }
        return result;
    }

    private static SnakeFrameDto ToSnakeFrameDto(SnakeState s) => new(
        s.Id,
        s.Name,
        s.Color,
        Round1(s.X),
        Round1(s.Y),
        Math.Round(s.Angle, 3),
        s.Alive,
        s.Drawing,
        s.GhostTimer > 0.0,
        s.FatTimer > 0.0,
        s.InvertTimer > 0.0,
        s.SpeedTimer > 0.0,
        s.SlowTimer > 0.0,
        s.IsBoosting,
        Round1(s.BoostEnergy),
        s.Score);

    private static string[] BuildActiveEffects(SnakeState s)
    {
        var count = 0;
        if (s.InvertTimer > 0.0) count++;
        if (s.GhostTimer > 0.0) count++;
        if (s.FatTimer > 0.0) count++;
        if (s.SpeedTimer > 0.0) count++;
        if (s.SlowTimer > 0.0) count++;
        if (count == 0) return [];

        var effects = new string[count];
        var idx = 0;
        if (s.InvertTimer > 0.0) effects[idx++] = "ODWRÓCONE STEROWANIE!";
        if (s.GhostTimer > 0.0) effects[idx++] = "L4 GHOST";
        if (s.FatTimer > 0.0) effects[idx++] = "GRUBY ŚLAD";
        if (s.SpeedTimer > 0.0) effects[idx++] = "KAWA + RED BULL";
        if (s.SlowTimer > 0.0) effects[idx++] = "KOREK NA S7";
        return effects;
    }

    private string PickRandom(string[] items) => items[_rng.Next(items.Length)];

    private double NextRange(double min, double max) => min + _rng.NextDouble() * (max - min);

    private static double NormalizeAngle(double angle)
    {
        if (angle > Math.PI) return angle - TwoPi;
        if (angle < -Math.PI) return angle + TwoPi;
        return angle;
    }

    private static double Round1(double value) => Math.Round(value, 1);

    private static double DistSq(double x1, double y1, double x2, double y2)
    {
        var dx = x2 - x1;
        var dy = y2 - y1;
        return dx * dx + dy * dy;
    }

    private static double DistancePointToSegmentSq(
        double px, double py,
        double x1, double y1,
        double x2, double y2)
    {
        var dx = x2 - x1;
        var dy = y2 - y1;
        var lenSq = dx * dx + dy * dy;
        if (lenSq <= 1e-12)
        {
            var ex = px - x1;
            var ey = py - y1;
            return ex * ex + ey * ey;
        }

        var t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
        if (t < 0.0) t = 0.0;
        else if (t > 1.0) t = 1.0;

        var cx = x1 + t * dx;
        var cy = y1 + t * dy;
        var rx = px - cx;
        var ry = py - cy;
        return rx * rx + ry * ry;
    }

    private enum DeathReason
    {
        None = 0,
        Wall = 1,
        SelfTrail = 2,
        OtherTrail = 3
    }

    private readonly record struct PowerUpDef(string Type, string Label);

    private readonly record struct ActivePowerUp(int Id, string Type, string Label, double X, double Y);

    private readonly record struct TrailSegment(
        double X1,
        double Y1,
        double X2,
        double Y2,
        double Radius,
        int SnakeIndex,
        int Seq,
        double CreatedAt,
        string Color);

    private sealed class SnakeState(int index, string id, string name, string color)
    {
        public int Index { get; } = index;
        public string Id { get; } = id;
        public string Name { get; } = name;
        public string Color { get; } = color;

        public double X;
        public double Y;
        public double NextX;
        public double NextY;
        public double Angle;
        public bool Alive = true;
        public bool Drawing = true;
        public bool WrappedThisStep;
        public bool IsBoosting;
        public double BoostEnergy = MaxEnergy;

        public int InputDir;
        public bool InputBoost;

        public double GapTimer;
        public double GapRemaining;
        public int TrailSeq;

        public double InvertTimer;
        public double FatTimer;
        public double GhostTimer;
        public double SpeedTimer;
        public double SlowTimer;

        public DeathReason PendingDeath;
        public SnakeState? PendingKiller;

        public int Score;
        public int Deaths;
        public int WallSuicides;
        public int SelfTrailDeaths;
        public int Kills;
        public int PowerUpsCollected;
        public int RoundsWon;
    }

    private sealed record SegmentDto(
        double X1,
        double Y1,
        double X2,
        double Y2,
        string Color,
        double Width,
        string SnakeId);

    private sealed record PowerUpDto(
        int Id,
        string Type,
        string Label,
        double X,
        double Y);

    private sealed record CurveEventDto(
        string Type,
        double X,
        double Y,
        string? SnakeId,
        string? Label,
        string? Color);

    private sealed record SnakeFrameDto(
        string Id,
        string Name,
        string Color,
        double X,
        double Y,
        double Angle,
        bool Alive,
        bool Drawing,
        bool Ghost,
        bool Fat,
        bool Inverted,
        bool Speed,
        bool Slow,
        bool Boost,
        double BoostEnergy,
        int Score);

    private sealed record RealtimeTvFrameDto(
        long Tick,
        string Phase,
        int Round,
        int TargetScore,
        double Countdown,
        double ArenaWidth,
        double ArenaHeight,
        bool ClearFlag,
        List<SnakeFrameDto> Snakes,
        SegmentDto[] NewSegments,
        PowerUpDto[] PowerUps,
        string[] KillFeed,
        CurveEventDto[] Events,
        string? RoundWinnerName);

    private sealed record RealtimePlayerHudDto(
        string Phase,
        int Round,
        double Countdown,
        bool Alive,
        int Score,
        int TargetScore,
        double BoostEnergy,
        string[] ActiveEffects,
        string LastKill,
        string Color);

    private sealed record TvStateDto(
        string GameId,
        string DisplayName,
        long Tick,
        string Phase,
        int Round,
        int TargetScore,
        double Countdown,
        double ArenaWidth,
        double ArenaHeight,
        List<SnakeFrameDto> Snakes,
        SegmentDto[] FullTrails,
        PowerUpDto[] PowerUps,
        string[] KillFeed,
        string? RoundWinnerName);

    private sealed record PlayerStateDto(
        string GameId,
        string DisplayName,
        string PlayerId,
        string Name,
        string Phase,
        int Round,
        double Countdown,
        bool Alive,
        int Score,
        int TargetScore,
        double BoostEnergy,
        string[] ActiveEffects,
        string LastKill,
        string Color,
        bool Boost,
        bool Inverted,
        bool Ghost,
        bool Fat,
        bool Speed,
        bool Slow,
        string? RoundWinnerName);
}
