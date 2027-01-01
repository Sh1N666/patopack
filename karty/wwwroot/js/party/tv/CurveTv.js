import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { sendGameAction, onCurveFrame } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const ARENA_W = 1200;
const ARENA_H = 760;
const WALL_MARGIN = 5;
const GRID_STEP = 40;
const HEAD_RADIUS = 5.5;
const POWERUP_RADIUS = 20;
const UI_SYNC_INTERVAL_MS = 250;

const POWERUP_META = {
  invert_others: { emoji: '🍺', color: '#ec4899', short: 'BIMBER' },
  fat_self: { emoji: '🥙', color: '#f97316', short: 'KEBAB' },
  ghost_self: { emoji: '👻', color: '#06b6d4', short: 'L4' },
  speed_self: { emoji: '⚡', color: '#facc15', short: 'TURBO' },
  clear_trails: { emoji: '💥', color: '#84cc16', short: 'AMNESTIA' },
  slow_others: { emoji: '🐌', color: '#a855f7', short: 'KOREK' },
};

const LEGEND_ITEMS = [
  { emoji: '🍺', label: 'Bimber: odwrotka', color: '#ec4899' },
  { emoji: '🥙', label: 'Kebab: gruby ślad', color: '#f97316' },
  { emoji: '👻', label: 'L4: duch + ściany', color: '#06b6d4' },
  { emoji: '⚡', label: 'Turbo: +50%', color: '#facc15' },
  { emoji: '💥', label: 'Amnestia: czyści', color: '#84cc16' },
  { emoji: '🐌', label: 'Korek: spowalnia', color: '#a855f7' },
];

function getPowerUpMeta(type) {
  return POWERUP_META[type] || { emoji: '✨', color: '#facc15', short: 'BONUS' };
}

function clamp(v, min, max) {
  return v < min ? min : (v > max ? max : v);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export default {
  name: 'CurveTv',
  props: {
    hub: { type: Object, default: null },
    game: { type: Object, default: null },
  },
  setup(props) {
    const canvasEl = ref(null);

    // Low-frequency reactive UI state (updated at most ~4Hz or on phase/feed changes)
    const phase = ref('preview');
    const round = ref(1);
    const targetScore = ref(10);
    const countdownSec = ref(3);
    const roundWinnerName = ref('');
    const scoreboard = ref([]);
    const killFeed = ref([]);

    // Non-reactive canvas & high-frequency rendering state (ZERO Vue reactivity at 30Hz)
    let mainCtx = null;
    let trailCanvas = null;
    let trailCtx = null;
    let bgCanvas = null;
    let unsubFrame = null;
    let hasTrailsInitialized = false;
    let lastFrameTick = -1;
    let lastRound = 0;
    let lastPhase = '';
    let lastCountdownBeep = -1;
    let lastUiSyncAt = 0;
    let lastScoreboardKey = '';
    let lastKillFeedKey = '';
    let lastCrashSfxAt = 0;
    let screenShake = 0;
    let clearFlashAlpha = 0;
    let startBannerUntil = 0;
    let explosions = [];
    let floatingLabels = [];

    const isHost = computed(() => Boolean(props.hub?.isHost));
    const canSkip = computed(() => phase.value === 'preview' || phase.value === 'round_over');

    const phaseLabel = computed(() => {
      switch (phase.value) {
        case 'preview': return 'ODLICZANIE';
        case 'playing': return 'RZEŹ TRWA';
        case 'round_over': return 'KONIEC RUNDY';
        case 'finished': return 'FINAŁ';
        default: return 'KRZYWA JAZDA';
      }
    });

    const skipLabel = computed(() => (phase.value === 'preview' ? 'Start teraz ▶' : 'Dalej / Pomiń ▶'));

    const avatarMap = computed(() => {
      const map = new Map();
      const players = props.hub?.players;
      if (Array.isArray(players)) {
        for (const p of players) {
          if (p && p.id) map.set(p.id, p.avatar || '💀');
        }
      }
      return map;
    });

    function buildStaticBackground() {
      const off = document.createElement('canvas');
      off.width = ARENA_W;
      off.height = ARENA_H;
      const ctx = off.getContext('2d');
      if (!ctx) return off;

      // Deep dark neon radial gradient
      const bg = ctx.createRadialGradient(
        ARENA_W * 0.5, ARENA_H * 0.5, 80,
        ARENA_W * 0.5, ARENA_H * 0.5, ARENA_W * 0.65,
      );
      bg.addColorStop(0, '#0f1320');
      bg.addColorStop(0.65, '#090b12');
      bg.addColorStop(1, '#05060a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);

      // Subtle grid aligned with engine spatial cell size (40px)
      ctx.strokeStyle = 'rgba(132, 204, 22, 0.055)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = GRID_STEP; x < ARENA_W; x += GRID_STEP) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, ARENA_H);
      }
      for (let y = GRID_STEP; y < ARENA_H; y += GRID_STEP) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(ARENA_W, y + 0.5);
      }
      ctx.stroke();

      // Major crosshairs
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.08)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ARENA_W * 0.5, WALL_MARGIN);
      ctx.lineTo(ARENA_W * 0.5, ARENA_H - WALL_MARGIN);
      ctx.moveTo(WALL_MARGIN, ARENA_H * 0.5);
      ctx.lineTo(ARENA_W - WALL_MARGIN, ARENA_H * 0.5);
      ctx.stroke();

      // Subtle center ring
      ctx.strokeStyle = 'rgba(236, 72, 153, 0.075)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ARENA_W * 0.5, ARENA_H * 0.5, 110, 0, Math.PI * 2);
      ctx.stroke();

      // Lethal wall frame at exact WallMargin
      ctx.strokeStyle = 'rgba(132, 204, 22, 0.55)';
      ctx.lineWidth = 3;
      ctx.strokeRect(
        WALL_MARGIN - 1.5,
        WALL_MARGIN - 1.5,
        ARENA_W - WALL_MARGIN * 2 + 3,
        ARENA_H - WALL_MARGIN * 2 + 3,
      );

      return off;
    }

    function clearTrailLayer() {
      if (!trailCtx) return;
      trailCtx.save();
      trailCtx.setTransform(1, 0, 0, 1, 0, 0);
      trailCtx.clearRect(0, 0, ARENA_W, ARENA_H);
      trailCtx.restore();
    }

    function drawSegmentsOnTrail(segments) {
      if (!trailCtx || !Array.isArray(segments) || segments.length === 0) return;
      trailCtx.save();
      trailCtx.lineCap = 'round';
      trailCtx.lineJoin = 'round';
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (!seg) continue;
        const color = seg.color || '#84cc16';
        const width = Math.max(1, Number(seg.width) || 7);
        trailCtx.strokeStyle = color;
        trailCtx.lineWidth = width;
        trailCtx.shadowColor = color;
        trailCtx.shadowBlur = 5;
        trailCtx.beginPath();
        trailCtx.moveTo(seg.x1, seg.y1);
        trailCtx.lineTo(seg.x2, seg.y2);
        trailCtx.stroke();
      }
      trailCtx.shadowBlur = 0;
      trailCtx.restore();
    }

    function spawnCrashFx(x, y, color) {
      const c = color || '#ef4444';
      const now = performance.now();
      explosions.push({
        kind: 'ring',
        x,
        y,
        color: c,
        startAt: now,
        duration: 520,
        maxRadius: 58,
      });
      for (let i = 0; i < 14; i++) {
        const angle = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.35;
        const speed = 75 + Math.random() * 190;
        explosions.push({
          kind: 'spark',
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: i % 3 === 0 ? '#ffffff' : c,
          size: 2.5 + Math.random() * 3.5,
          startAt: now,
          duration: 380 + Math.random() * 280,
        });
      }
      floatingLabels.push({
        x: clamp(x, 80, ARENA_W - 80),
        y: clamp(y - 16, 40, ARENA_H - 40),
        text: '💀 ZGON',
        color: c,
        startAt: now,
        duration: 950,
      });
      screenShake = Math.min(12, Math.max(screenShake, 7.5));
    }

    function spawnPickupFx(x, y, color, label, isClear) {
      const now = performance.now();
      const c = isClear ? '#84cc16' : (color || '#facc15');
      explosions.push({
        kind: 'ring',
        x,
        y,
        color: c,
        startAt: now,
        duration: isClear ? 720 : 420,
        maxRadius: isClear ? 680 : 54,
      });
      if (isClear) {
        clearFlashAlpha = 0.28;
        screenShake = Math.max(screenShake, 5);
      }
      if (label) {
        floatingLabels.push({
          x: clamp(x, 120, ARENA_W - 120),
          y: clamp(y - 20, 40, ARENA_H - 40),
          text: isClear ? `💥 ${label.toUpperCase()}!` : label,
          color: c,
          startAt: now,
          duration: isClear ? 1350 : 1050,
        });
      }
    }

    function handleEvents(events, nowMs) {
      if (!Array.isArray(events) || events.length === 0) return;
      const clearedKeys = new Set();
      let playedPowerup = false;
      let playedCrash = false;

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        if (!ev) continue;
        if (ev.type === 'clear') {
          clearedKeys.add(`${ev.snakeId ?? ''}:${ev.x ?? ''}:${ev.y ?? ''}`);
          spawnPickupFx(ev.x ?? ARENA_W * 0.5, ev.y ?? ARENA_H * 0.5, ev.color, ev.label || 'AMNESTIA', true);
          playSfx('shatter');
        } else if (ev.type === 'crash') {
          spawnCrashFx(ev.x ?? ARENA_W * 0.5, ev.y ?? ARENA_H * 0.5, ev.color);
          if (!playedCrash && nowMs - lastCrashSfxAt > 90) {
            playSfx('crash');
            lastCrashSfxAt = nowMs;
            playedCrash = true;
          }
        } else if (ev.type === 'powerup') {
          const key = `${ev.snakeId ?? ''}:${ev.x ?? ''}:${ev.y ?? ''}`;
          if (!clearedKeys.has(key)) {
            spawnPickupFx(ev.x ?? ARENA_W * 0.5, ev.y ?? ARENA_H * 0.5, ev.color, ev.label, false);
            if (!playedPowerup) {
              playSfx('powerup');
              playedPowerup = true;
            }
          }
        } else if (ev.type === 'round_start') {
          startBannerUntil = nowMs + 850;
          playSfx('reveal');
        }
      }
    }

    function drawPowerUps(ctx, powerUps, nowMs) {
      if (!Array.isArray(powerUps) || powerUps.length === 0) return;
      const pulse = Math.sin(nowMs * 0.006);
      const r = POWERUP_RADIUS;

      for (let i = 0; i < powerUps.length; i++) {
        const pu = powerUps[i];
        if (!pu) continue;
        const meta = getPowerUpMeta(pu.type);
        const x = pu.x;
        const y = pu.y;

        ctx.save();
        // Outer pulsing ring
        ctx.strokeStyle = meta.color;
        ctx.globalAlpha = 0.35 + 0.25 * (pulse * 0.5 + 0.5);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, r + 5 + pulse * 3, 0, Math.PI * 2);
        ctx.stroke();

        // Main glowing disc
        ctx.globalAlpha = 1;
        ctx.shadowColor = meta.color;
        ctx.shadowBlur = 18;
        ctx.fillStyle = 'rgba(10, 12, 20, 0.92)';
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Emoji inside
        ctx.shadowBlur = 0;
        ctx.font = '20px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(meta.emoji, x, y + 1);

        // Short neon label pill below
        ctx.font = '900 10px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(meta.short).width;
        const pw = tw + 10;
        const ph = 15;
        const px = x - pw * 0.5;
        const py = y + r + 5;
        ctx.fillStyle = 'rgba(8, 10, 16, 0.88)';
        drawRoundedRect(ctx, px, py, pw, ph, 5);
        ctx.fill();
        ctx.strokeStyle = meta.color;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#f7f4ec';
        ctx.fillText(meta.short, x, py + ph * 0.5 + 0.5);
        ctx.restore();
      }
    }

    function drawSnakePreview(ctx, snake, nowMs) {
      const x = snake.x;
      const y = snake.y;
      const angle = snake.angle || 0;
      const color = snake.color || '#84cc16';
      const pulse = Math.sin(nowMs * 0.008) * 0.5 + 0.5;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      ctx.save();

      // Spawn halo ring
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.35 + pulse * 0.4;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x, y, 14 + pulse * 6, 0, Math.PI * 2);
      ctx.stroke();

      // Projected dashed direction guide
      ctx.globalAlpha = 0.45;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(x + cos * 16, y + sin * 16);
      ctx.lineTo(x + cos * 110, y + sin * 110);
      ctx.stroke();
      ctx.setLineDash([]);

      // Big neon direction arrow
      const shaftEnd = 58 + pulse * 10;
      const tipX = x + cos * (shaftEnd + 18);
      const tipY = y + sin * (shaftEnd + 18);
      const leftX = x + cos * shaftEnd - sin * 13;
      const leftY = y + sin * shaftEnd + cos * 13;
      const rightX = x + cos * shaftEnd + sin * 13;
      const rightY = y + sin * shaftEnd - cos * 13;

      ctx.globalAlpha = 1;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = color;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + cos * 10, y + sin * 10);
      ctx.lineTo(x + cos * shaftEnd, y + sin * shaftEnd);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(tipX, tipY);
      ctx.lineTo(leftX, leftY);
      ctx.lineTo(rightX, rightY);
      ctx.closePath();
      ctx.fill();

      // Head dot
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, HEAD_RADIUS + 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.stroke();

      // Nickname pill positioned slightly behind spawn point
      ctx.shadowBlur = 0;
      const name = String(snake.name || 'Gracz').slice(0, 16);
      ctx.font = '900 15px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(name).width;
      const pw = tw + 18;
      const ph = 26;
      const lx = clamp(x - cos * 38 - pw * 0.5, WALL_MARGIN + 8, ARENA_W - WALL_MARGIN - pw - 8);
      const ly = clamp(y - sin * 38 - ph * 0.5 - 10, WALL_MARGIN + 8, ARENA_H - WALL_MARGIN - ph - 8);

      ctx.fillStyle = 'rgba(10, 12, 20, 0.9)';
      drawRoundedRect(ctx, lx, ly, pw, ph, 8);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#f7f4ec';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(name, lx + pw * 0.5, ly + ph * 0.5 + 0.5);

      ctx.restore();
    }

    function drawSnakes(ctx, snakes, currentPhase, nowMs) {
      if (!Array.isArray(snakes) || snakes.length === 0) return;
      const pulse = Math.sin(nowMs * 0.012) * 0.5 + 0.5;

      for (let i = 0; i < snakes.length; i++) {
        const s = snakes[i];
        if (!s || !s.alive) continue;

        if (currentPhase === 'preview') {
          drawSnakePreview(ctx, s, nowMs);
          continue;
        }

        const x = s.x;
        const y = s.y;
        const angle = s.angle || 0;
        const color = s.color || '#84cc16';
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        ctx.save();

        // Boost / speed flare behind head
        if (s.boost || s.speed) {
          const flareLen = s.boost ? 20 + pulse * 8 : 14 + pulse * 5;
          ctx.strokeStyle = s.boost ? '#06b6d4' : '#facc15';
          ctx.shadowColor = ctx.strokeStyle;
          ctx.shadowBlur = 16;
          ctx.lineWidth = s.fat ? 8 : 5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x - cos * 4, y - sin * 4);
          ctx.lineTo(x - cos * flareLen, y - sin * flareLen);
          ctx.stroke();
        }

        // Ghost aura ring
        if (s.ghost) {
          ctx.globalAlpha = 0.65;
          ctx.strokeStyle = '#06b6d4';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.arc(x, y, HEAD_RADIUS + 8 + pulse * 2, nowMs * 0.005, nowMs * 0.005 + Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Inverted panic ring
        if (s.inverted) {
          ctx.strokeStyle = '#ec4899';
          ctx.lineWidth = 2.5;
          ctx.shadowColor = '#ec4899';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(x, y, HEAD_RADIUS + 11 + pulse * 3, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Slow ring
        if (s.slow) {
          ctx.strokeStyle = '#a855f7';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(x, y, HEAD_RADIUS + 7, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Snake head
        const headR = s.fat ? HEAD_RADIUS + 3.2 : HEAD_RADIUS + 0.8;
        ctx.shadowColor = color;
        ctx.shadowBlur = s.boost || s.speed ? 24 : 16;
        ctx.fillStyle = s.drawing ? '#ffffff' : color;
        ctx.strokeStyle = color;
        ctx.lineWidth = s.drawing ? 3 : 2;
        ctx.beginPath();
        ctx.arc(x, y, headR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Forward direction nose dot
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#0b0c12';
        ctx.beginPath();
        ctx.arc(x + cos * (headR * 0.45), y + sin * (headR * 0.45), 1.8, 0, Math.PI * 2);
        ctx.fill();

        // Status emoji indicators above head
        let badges = '';
        if (s.inverted) badges += '🍺';
        if (s.ghost) badges += '👻';
        if (s.fat) badges += '🥙';
        if (s.speed) badges += '⚡';
        if (s.slow) badges += '🐌';
        if (badges) {
          ctx.globalAlpha = 1;
          ctx.font = '14px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(badges, x, y - headR - 6);
        }

        ctx.restore();
      }
    }

    function drawFx(ctx, nowMs) {
      // Explosions / shockwaves
      if (explosions.length > 0) {
        const alive = [];
        for (let i = 0; i < explosions.length; i++) {
          const fx = explosions[i];
          const t = (nowMs - fx.startAt) / fx.duration;
          if (t >= 1) continue;
          alive.push(fx);

          ctx.save();
          if (fx.kind === 'ring') {
            const ease = 1 - Math.pow(1 - t, 3);
            ctx.globalAlpha = (1 - t) * 0.9;
            ctx.strokeStyle = fx.color;
            ctx.shadowColor = fx.color;
            ctx.shadowBlur = 16;
            ctx.lineWidth = 4 * (1 - t) + 1;
            ctx.beginPath();
            ctx.arc(fx.x, fx.y, 6 + ease * fx.maxRadius, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            const sec = (nowMs - fx.startAt) * 0.001;
            const drag = 1 - t * 0.45;
            const px = fx.x + fx.vx * sec * drag;
            const py = fx.y + fx.vy * sec * drag;
            ctx.globalAlpha = 1 - t;
            ctx.fillStyle = fx.color;
            ctx.shadowColor = fx.color;
            ctx.shadowBlur = 10;
            ctx.beginPath();
            ctx.arc(px, py, fx.size * (1 - t * 0.5), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        explosions = alive;
      }

      // Floating pickup / crash labels
      if (floatingLabels.length > 0) {
        const aliveLabels = [];
        for (let i = 0; i < floatingLabels.length; i++) {
          const fl = floatingLabels[i];
          const t = (nowMs - fl.startAt) / fl.duration;
          if (t >= 1) continue;
          aliveLabels.push(fl);

          ctx.save();
          ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
          ctx.font = '900 18px Inter, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 4;
          ctx.strokeStyle = 'rgba(0,0,0,0.85)';
          const ly = fl.y - t * 34;
          ctx.strokeText(fl.text, fl.x, ly);
          ctx.fillStyle = fl.color;
          ctx.fillText(fl.text, fl.x, ly);
          ctx.restore();
        }
        floatingLabels = aliveLabels;
      }
    }

    function drawPreviewCountdown(ctx, currentPhase, countdownVal, nowMs) {
      if (currentPhase === 'preview') {
        const num = Math.max(1, Math.ceil(Number(countdownVal) || 0));
        const frac = (Number(countdownVal) || 0) % 1;
        const scale = 1 + (frac > 0 ? frac * 0.25 : 0);

        ctx.save();
        ctx.translate(ARENA_W * 0.5, ARENA_H * 0.5);
        ctx.scale(scale, scale);
        ctx.font = '900 148px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = num === 1 ? '#ef4444' : '#facc15';
        ctx.shadowBlur = 40;
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
        ctx.strokeText(String(num), 0, 0);
        ctx.fillStyle = num === 1 ? '#ff4d6d' : '#facc15';
        ctx.fillText(String(num), 0, 0);
        ctx.restore();

        ctx.save();
        ctx.font = '900 26px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(247, 244, 236, 0.9)';
        ctx.shadowColor = '#06b6d4';
        ctx.shadowBlur = 14;
        ctx.fillText('SPRAWDŹ STRZAŁKĘ — ZARAZ RZEŹ!', ARENA_W * 0.5, ARENA_H * 0.5 + 106);
        ctx.restore();
      } else if (nowMs < startBannerUntil) {
        const left = (startBannerUntil - nowMs) / 850;
        ctx.save();
        ctx.globalAlpha = Math.min(1, left * 1.4);
        ctx.font = '900 112px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = '#84cc16';
        ctx.shadowBlur = 36;
        ctx.lineWidth = 8;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText('JAZDA!', ARENA_W * 0.5, ARENA_H * 0.5);
        ctx.fillStyle = '#84cc16';
        ctx.fillText('JAZDA!', ARENA_W * 0.5, ARENA_H * 0.5);
        ctx.restore();
      }
    }

    function syncLowFreqUi(data, nowMs, force = false) {
      const nextPhase = data.phase || 'preview';
      const nextRound = Number(data.round) || 1;
      const nextTarget = Number(data.targetScore) || 10;
      const nextCountdown = Math.max(0, Math.ceil(Number(data.countdown) || 0));
      const nextWinner = data.roundWinnerName || '';
      const phaseChanged = nextPhase !== phase.value || nextRound !== round.value || nextWinner !== roundWinnerName.value;

      if (!force && !phaseChanged && nowMs - lastUiSyncAt < UI_SYNC_INTERVAL_MS) {
        return;
      }
      lastUiSyncAt = nowMs;

      if (phase.value !== nextPhase) phase.value = nextPhase;
      if (round.value !== nextRound) round.value = nextRound;
      if (targetScore.value !== nextTarget) targetScore.value = nextTarget;
      if (countdownSec.value !== nextCountdown) countdownSec.value = nextCountdown;
      if (roundWinnerName.value !== nextWinner) roundWinnerName.value = nextWinner;

      const list = Array.isArray(data.snakes)
        ? data.snakes
        : (Array.isArray(data.players) ? data.players : null);
      if (list) {
        const keyParts = [];
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
          keyParts.push(`${s.id}:${s.score}:${s.alive ? 1 : 0}:${s.inverted ? 1 : 0}${s.ghost ? 1 : 0}${s.fat ? 1 : 0}${s.speed ? 1 : 0}${s.slow ? 1 : 0}`);
        }
        const key = keyParts.join('|');
        if (key !== lastScoreboardKey) {
          lastScoreboardKey = key;
          scoreboard.value = list
            .map((s) => ({
              id: s.id,
              name: s.name || 'Gracz',
              color: s.color || '#84cc16',
              score: Number(s.score) || 0,
              alive: s.alive !== false,
              inverted: Boolean(s.inverted),
              ghost: Boolean(s.ghost),
              fat: Boolean(s.fat),
              speed: Boolean(s.speed),
              slow: Boolean(s.slow),
            }))
            .sort((a, b) => b.score - a.score || (b.alive ? 1 : 0) - (a.alive ? 1 : 0));
        }
      }

      if (Array.isArray(data.killFeed)) {
        const kfKey = data.killFeed.join('||');
        if (kfKey !== lastKillFeedKey) {
          lastKillFeedKey = kfKey;
          killFeed.value = data.killFeed.slice(-5);
        }
      }
    }

    function renderScene(data, nowMs) {
      if (!mainCtx || !trailCanvas || !bgCanvas) return;

      mainCtx.save();
      if (screenShake > 0.2) {
        const ox = (Math.random() - 0.5) * screenShake * 2;
        const oy = (Math.random() - 0.5) * screenShake * 2;
        mainCtx.translate(ox, oy);
        screenShake *= 0.82;
      } else {
        screenShake = 0;
      }

      // 1. Static dark neon grid background
      mainCtx.drawImage(bgCanvas, 0, 0);

      // 2. Persistent trails offscreen layer
      mainCtx.drawImage(trailCanvas, 0, 0);

      // 3. Optional brief flash when Amnestia clears trails
      if (clearFlashAlpha > 0.01) {
        mainCtx.fillStyle = `rgba(132, 204, 22, ${clearFlashAlpha.toFixed(3)})`;
        mainCtx.fillRect(0, 0, ARENA_W, ARENA_H);
        clearFlashAlpha *= 0.86;
      } else {
        clearFlashAlpha = 0;
      }

      // 4. Power-ups
      drawPowerUps(mainCtx, data.powerUps, nowMs);

      // 5. Snakes (heads / preview arrows)
      drawSnakes(mainCtx, data.snakes, data.phase || 'preview', nowMs);

      // 6. Transient canvas FX (explosions / sparks / floating text)
      drawFx(mainCtx, nowMs);

      // 7. Big 3..2..1 countdown / JAZDA!
      drawPreviewCountdown(mainCtx, data.phase || 'preview', data.countdown, nowMs);

      mainCtx.restore();
    }

    function handleFrame(frame) {
      if (!frame || !mainCtx || !trailCtx) return;
      const nowMs = performance.now();

      const fPhase = frame.phase || 'preview';
      const fRound = Number(frame.round) || 1;
      const fTick = Number(frame.tick) || 0;

      // Clear offscreen trail layer on explicit flag, round change, or entering preview
      if (
        frame.clearFlag ||
        (lastRound !== 0 && fRound !== lastRound) ||
        (fPhase === 'preview' && lastPhase !== '' && lastPhase !== 'preview')
      ) {
        clearTrailLayer();
        explosions = [];
        floatingLabels = [];
        hasTrailsInitialized = true;
      }

      // Preview countdown beep (3..2..1)
      if (fPhase === 'preview') {
        const sec = Math.max(1, Math.ceil(Number(frame.countdown) || 0));
        if (sec >= 1 && sec <= 3 && sec !== lastCountdownBeep) {
          lastCountdownBeep = sec;
          playSfx('countdown');
        }
      } else {
        lastCountdownBeep = -1;
      }

      // Append new segments onto persistent trailCanvas
      if (Array.isArray(frame.newSegments) && frame.newSegments.length > 0) {
        drawSegmentsOnTrail(frame.newSegments);
        hasTrailsInitialized = true;
      }

      // Play SFX & spawn canvas particles for events
      handleEvents(frame.events, nowMs);

      lastFrameTick = fTick;
      lastRound = fRound;
      lastPhase = fPhase;

      // Render composite frame to main canvas
      renderScene(frame, nowMs);

      // Throttled low-frequency Vue UI update
      syncLowFreqUi(frame, nowMs, false);
    }

    function initFromPropsGame(g, forceRedrawTrails = false) {
      if (!g || !mainCtx || !trailCtx) return;
      const nowMs = performance.now();
      const gTick = Number(g.tick) || 0;
      const shouldRedraw =
        forceRedrawTrails ||
        !hasTrailsInitialized ||
        (Array.isArray(g.fullTrails) && gTick > lastFrameTick + 10);

      if (shouldRedraw) {
        clearTrailLayer();
        if (Array.isArray(g.fullTrails) && g.fullTrails.length > 0) {
          drawSegmentsOnTrail(g.fullTrails);
        }
        hasTrailsInitialized = true;
        lastFrameTick = gTick;
        lastRound = Number(g.round) || lastRound;
        lastPhase = g.phase || lastPhase;
      }

      renderScene(g, nowMs);
      syncLowFreqUi(g, nowMs, true);
    }

    function skipOrNext() {
      if (!canSkip.value) return;
      playSfx('click');
      sendGameAction('next');
    }

    onMounted(() => {
      const canvas = canvasEl.value;
      if (!canvas) return;
      mainCtx = canvas.getContext('2d');

      trailCanvas = document.createElement('canvas');
      trailCanvas.width = ARENA_W;
      trailCanvas.height = ARENA_H;
      trailCtx = trailCanvas.getContext('2d');

      bgCanvas = buildStaticBackground();

      if (props.game) {
        initFromPropsGame(props.game, true);
      } else if (mainCtx && bgCanvas) {
        mainCtx.drawImage(bgCanvas, 0, 0);
      }

      unsubFrame = onCurveFrame(handleFrame);
    });

    // Handles reconnect snapshots carrying fullTrails
    watch(
      () => props.game,
      (g) => {
        if (!g || !mainCtx || !trailCtx) return;
        const gTick = Number(g.tick) || 0;
        const needTrailSync =
          !hasTrailsInitialized ||
          (Array.isArray(g.fullTrails) && g.fullTrails.length > 0 && gTick > lastFrameTick + 10);
        if (needTrailSync) {
          initFromPropsGame(g, true);
        } else {
          syncLowFreqUi(g, performance.now(), true);
        }
      },
    );

    onBeforeUnmount(() => {
      if (typeof unsubFrame === 'function') {
        unsubFrame();
        unsubFrame = null;
      }
      mainCtx = null;
      trailCtx = null;
      trailCanvas = null;
      bgCanvas = null;
      explosions = [];
      floatingLabels = [];
    });

    return {
      canvasEl,
      phase,
      round,
      targetScore,
      countdownSec,
      roundWinnerName,
      scoreboard,
      killFeed,
      isHost,
      canSkip,
      phaseLabel,
      skipLabel,
      avatarMap,
      legendItems: LEGEND_ITEMS,
      skipOrNext,
    };
  },
  template: `
    <div class="curve-tv-wrap">
      <!-- Compact Top Scoreboard Bar (low-frequency updates only) -->
      <div
        class="party-tv-topbar"
        style="padding: 8px 14px; gap: 10px; flex-wrap: wrap;"
      >
        <div class="party-tv-topbar-left" style="gap: 8px;">
          <span
            style="font-weight: 900; font-size: 1.05rem; letter-spacing: 0.02em; color: var(--p-lime);"
          >
            🐍 KRZYWA JAZDA
          </span>
          <span class="party-game-badge" style="color: var(--p-gold); border-color: rgba(250,204,21,0.4);">
            RUNDA {{ round }}
          </span>
          <span class="party-game-badge" style="color: var(--p-cyan); border-color: rgba(6,182,212,0.4);">
            DO {{ targetScore }} PKT
          </span>
          <span
            class="party-game-badge"
            :style="{
              color: phase === 'playing' ? '#84cc16' : (phase === 'round_over' ? '#facc15' : '#ec4899'),
              borderColor: phase === 'playing' ? 'rgba(132,204,22,0.5)' : 'rgba(236,72,153,0.45)',
            }"
          >
            {{ phaseLabel }}
          </span>
        </div>

        <div
          style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; justify-content: center; flex: 1;"
        >
          <div
            v-for="p in scoreboard"
            :key="p.id"
            class="tv-player-chip"
            :style="{
              padding: '4px 10px',
              fontSize: '0.88rem',
              borderRadius: '10px',
              borderColor: p.alive ? p.color : 'rgba(255,255,255,0.12)',
              opacity: p.alive ? 1 : 0.48,
              background: p.alive ? 'rgba(255,255,255,0.06)' : 'rgba(239,68,68,0.08)',
            }"
          >
            <span
              :style="{
                width: '10px',
                height: '10px',
                borderRadius: '999px',
                background: p.color,
                boxShadow: p.alive ? '0 0 8px ' + p.color : 'none',
                flexShrink: 0,
              }"
            ></span>
            <span>{{ avatarMap.get(p.id) || (p.alive ? '🐍' : '💀') }}</span>
            <span :style="{ textDecoration: p.alive ? 'none' : 'line-through' }">{{ p.name }}</span>
            <span style="font-family: var(--font-mono); color: var(--p-gold); font-weight: 900;">
              {{ p.score }}
            </span>
            <span v-if="p.alive && (p.inverted || p.ghost || p.fat || p.speed || p.slow)" style="font-size: 0.9rem;">
              <template v-if="p.inverted">🍺</template>
              <template v-if="p.ghost">👻</template>
              <template v-if="p.fat">🥙</template>
              <template v-if="p.speed">⚡</template>
              <template v-if="p.slow">🐌</template>
            </span>
            <span v-else-if="!p.alive" style="font-size: 0.85rem;">💀</span>
          </div>
        </div>

        <div class="party-tv-topbar-right">
          <button
            v-if="isHost"
            type="button"
            class="btn btn-sm btn-lime"
            :disabled="!canSkip"
            @click="skipOrNext"
          >
            {{ skipLabel }}
          </button>
        </div>
      </div>

      <!-- Dual-layer 1200x760 Canvas Arena -->
      <div
        class="curve-canvas-shell"
        style="max-width: min(1680px, calc(100vw - 40px), calc((100vh - 185px) * 1.5789)); max-height: calc(100vh - 185px);"
      >
        <canvas
          ref="canvasEl"
          width="1200"
          height="760"
          class="curve-canvas"
        ></canvas>

        <!-- Lightweight Round Over / Finished Overlay -->
        <div
          v-if="phase === 'round_over' || phase === 'finished'"
          style="
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 12px;
            background: rgba(6, 7, 12, 0.62);
            backdrop-filter: blur(4px);
            pointer-events: none;
            text-align: center;
            padding: 20px;
          "
        >
          <div
            style="
              font-size: clamp(1rem, 2vw, 1.4rem);
              font-weight: 900;
              letter-spacing: 0.14em;
              color: var(--p-cyan);
            "
          >
            {{ phase === 'finished' ? 'KONIEC TEJ RZEŹNI' : 'RUNDA ' + round + ' ROZSTRZYGNIĘTA' }}
          </div>
          <div
            style="
              font-size: clamp(2rem, 4.8vw, 4rem);
              font-weight: 900;
              color: var(--p-gold);
              text-shadow: 0 0 32px rgba(250, 204, 21, 0.6);
              line-height: 1.05;
            "
          >
            {{ roundWinnerName || 'Wszyscy się rozjebali' }}
          </div>
          <div
            v-if="phase === 'round_over'"
            style="
              font-size: clamp(1.05rem, 2vw, 1.4rem);
              font-weight: 800;
              color: var(--p-ink);
              opacity: 0.9;
            "
          >
            Następna runda za {{ countdownSec }} s…
          </div>
          <div
            v-else
            style="
              font-size: clamp(1.05rem, 2vw, 1.4rem);
              font-weight: 800;
              color: var(--p-lime);
            "
          >
            Zaraz podium i rozdawanie odznak wstydu 🏆
          </div>
        </div>
      </div>

      <!-- Killfeed Ticker / Power-up Legend -->
      <div class="curve-killfeed">
        <template v-if="killFeed.length > 0">
          <div
            v-for="(entry, idx) in killFeed"
            :key="idx + '-' + entry"
            class="curve-kill-pill"
          >
            💀 {{ entry }}
          </div>
        </template>
        <template v-else>
          <div
            v-for="item in legendItems"
            :key="item.label"
            class="curve-kill-pill"
            :style="{
              background: 'rgba(255,255,255,0.05)',
              borderColor: item.color + '88',
              color: '#f7f4ec',
            }"
          >
            {{ item.emoji }} {{ item.label }}
          </div>
        </template>
      </div>
    </div>
  `,
};
