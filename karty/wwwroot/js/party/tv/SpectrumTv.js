import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const CX = 300;
const CY = 300;
const R = 240;

const TIERS = [196, 154, 228, 118];

const VIBE_LABELS = {
  chaos: 'CHAOS',
  polska: 'POLSKA',
  dark: 'MROK',
};

function clampPercent(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

function valueToRad(val) {
  return Math.PI * (1 - clampPercent(val) / 100);
}

function polarPoint(radius, val) {
  const a = valueToRad(val);
  return {
    x: CX + radius * Math.cos(a),
    y: CY - radius * Math.sin(a),
  };
}

function buildWedgePath(radius, fromVal, toVal) {
  const v1 = clampPercent(fromVal);
  const v2 = clampPercent(toVal);
  if (v2 <= v1) return '';
  const p1 = polarPoint(radius, v1);
  const p2 = polarPoint(radius, v2);
  return `M ${CX} ${CY} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z`;
}

function ensureTvStyles() {
  if (typeof document === 'undefined' || document.getElementById('spectrum-tv-styles')) return;
  const style = document.createElement('style');
  style.id = 'spectrum-tv-styles';
  style.textContent = `
    .sp-tv-stage {
      justify-content: space-between;
      gap: 14px;
      background:
        radial-gradient(ellipse 760px 380px at 50% 42%, rgba(250, 204, 21, 0.08), transparent 65%),
        radial-gradient(ellipse 680px 320px at 12% 88%, rgba(236, 72, 153, 0.09), transparent 60%),
        radial-gradient(ellipse 680px 320px at 88% 88%, rgba(6, 182, 212, 0.09), transparent 60%),
        var(--p-surface);
    }

    .sp-tv-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .sp-tv-round-pill {
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
      font-weight: 900;
      font-size: 0.95rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }

    .sp-tv-vibe-pill {
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(236, 72, 153, 0.16);
      border: 1px solid rgba(236, 72, 153, 0.45);
      color: #f9a8d4;
      font-weight: 900;
      font-size: 0.82rem;
      letter-spacing: 0.1em;
    }

    .sp-tv-phase-banner {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 6px;
      padding: 14px 24px;
      border-radius: 20px;
      background: linear-gradient(145deg, rgba(24, 27, 44, 0.96), rgba(14, 16, 26, 0.94));
      border: 2px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
    }

    .sp-tv-phase-banner.is-guessing {
      border-color: rgba(6, 182, 212, 0.55);
      box-shadow: 0 0 28px rgba(6, 182, 212, 0.18), 0 12px 32px rgba(0, 0, 0, 0.4);
    }

    .sp-tv-phase-banner.is-reveal {
      border-color: rgba(250, 204, 21, 0.6);
      box-shadow: 0 0 32px rgba(250, 204, 21, 0.2), 0 12px 32px rgba(0, 0, 0, 0.42);
    }

    .sp-tv-kicker {
      font-size: clamp(0.86rem, 1.25vw, 1.05rem);
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--p-muted);
    }

    .sp-tv-kicker strong {
      color: var(--p-gold);
    }

    .sp-tv-clue-text {
      font-size: clamp(1.7rem, 3.2vw, 2.9rem);
      font-weight: 900;
      line-height: 1.12;
      letter-spacing: -0.02em;
      color: #fff;
      text-shadow: 0 0 24px rgba(6, 182, 212, 0.38);
      word-break: break-word;
    }

    .sp-tv-clue-wait {
      font-size: clamp(1.35rem, 2.5vw, 2.2rem);
      font-weight: 900;
      color: #f472b6;
      letter-spacing: -0.01em;
    }

    .sp-tv-dial-section {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      width: 100%;
    }

    .sp-tv-dial-wrap {
      width: min(820px, 100%);
      margin: 0 auto;
    }

    .sp-tv-svg {
      width: 100%;
      height: auto;
      display: block;
      overflow: visible;
      filter: drop-shadow(0 18px 36px rgba(0, 0, 0, 0.55));
    }

    .sp-tv-curtain-pulse {
      animation: spTvCurtainPulse 2.4s ease-in-out infinite alternate;
    }

    @keyframes spTvCurtainPulse {
      from { opacity: 0.52; }
      to { opacity: 0.92; }
    }

    .sp-tv-wedge-pop {
      transform-origin: 300px 300px;
      animation: spTvWedgePop 0.55s cubic-bezier(0.2, 0.9, 0.25, 1.15) both;
    }

    @keyframes spTvWedgePop {
      from { transform: scale(0.75); opacity: 0; }
      to { transform: scale(1); opacity: 1; }
    }

    .sp-tv-needle-enter {
      transform-origin: 300px 300px;
      animation: spTvNeedlePop 0.45s cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    @keyframes spTvNeedlePop {
      from { opacity: 0; transform: scale(0.88); }
      to { opacity: 1; transform: scale(1); }
    }

    .sp-tv-scales-row {
      width: min(860px, 100%);
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      gap: 14px;
    }

    .sp-tv-scale-box {
      padding: 12px 18px;
      border-radius: 16px;
      font-size: clamp(1.05rem, 1.9vw, 1.65rem);
      font-weight: 900;
      line-height: 1.18;
      border: 2px solid rgba(255, 255, 255, 0.14);
      background: rgba(16, 18, 28, 0.9);
    }

    .sp-tv-scale-box.is-left {
      text-align: left;
      border-left: 5px solid var(--p-pink);
      box-shadow: -6px 0 24px rgba(236, 72, 153, 0.18);
    }

    .sp-tv-scale-box.is-right {
      text-align: right;
      border-right: 5px solid var(--p-cyan);
      box-shadow: 6px 0 24px rgba(6, 182, 212, 0.18);
    }

    .sp-tv-scale-edge {
      display: block;
      font-family: var(--font-mono);
      font-size: 0.72rem;
      letter-spacing: 0.12em;
      color: var(--p-muted);
      margin-bottom: 3px;
    }

    .sp-tv-scale-arrow {
      font-size: 1.6rem;
      color: var(--p-gold);
      opacity: 0.85;
      font-weight: 900;
    }

    .sp-tv-zone-legend {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 0.9rem;
      font-weight: 800;
      color: var(--p-muted);
    }

    .sp-tv-zone-dot {
      display: inline-block;
      width: 12px;
      height: 12px;
      border-radius: 999px;
      margin-right: 6px;
      vertical-align: -1px;
    }

    .sp-tv-guessing-panel {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      padding: 12px 16px;
      border-radius: 18px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.1);
    }

    .sp-tv-reveal-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 12px;
    }

    .sp-tv-result-card {
      border-radius: 18px;
      padding: 14px 16px;
      background: rgba(18, 21, 32, 0.92);
      border: 2px solid rgba(255, 255, 255, 0.14);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .sp-tv-result-card.is-bullseye {
      border-color: #ffd700;
      background: linear-gradient(160deg, rgba(250, 204, 21, 0.22), rgba(20, 17, 10, 0.94));
      box-shadow: 0 0 28px rgba(250, 204, 21, 0.28);
    }

    .sp-tv-result-card.is-close {
      border-color: #f97316;
      background: linear-gradient(160deg, rgba(249, 115, 22, 0.18), rgba(20, 16, 18, 0.94));
    }

    .sp-tv-result-card.is-graze {
      border-color: #fde047;
      background: linear-gradient(160deg, rgba(234, 179, 8, 0.14), rgba(18, 19, 26, 0.94));
    }

    .sp-tv-result-card.is-miss {
      border-color: rgba(239, 68, 68, 0.45);
      background: rgba(28, 16, 22, 0.78);
    }

    .sp-tv-result-card.is-giver {
      border-color: var(--p-pink);
      background: linear-gradient(160deg, rgba(236, 72, 153, 0.2), rgba(18, 15, 28, 0.94));
      box-shadow: 0 0 24px rgba(236, 72, 153, 0.22);
    }

    .sp-tv-result-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .sp-tv-result-player {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 1.08rem;
      font-weight: 900;
      min-width: 0;
    }

    .sp-tv-result-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .sp-tv-result-points {
      font-family: var(--font-mono);
      font-size: 1.18rem;
      font-weight: 900;
      color: var(--p-gold);
      white-space: nowrap;
    }

    .sp-tv-result-stats {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-family: var(--font-mono);
      font-size: 0.9rem;
      color: #d6dae6;
    }

    .sp-tv-result-label {
      font-size: 0.85rem;
      font-weight: 900;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #f8fafc;
      opacity: 0.92;
    }

    .sp-tv-host-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.09);
    }

    .sp-tv-scores-mini {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }

    .sp-tv-score-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      font-size: 0.86rem;
      font-weight: 800;
    }

    .sp-tv-controls {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    @media (max-width: 720px) {
      .sp-tv-scales-row {
        grid-template-columns: 1fr;
      }
      .sp-tv-scale-arrow {
        display: none;
      }
      .sp-tv-scale-box.is-right {
        text-align: left;
        border-right-width: 2px;
        border-right-color: rgba(255, 255, 255, 0.14);
        border-left: 5px solid var(--p-cyan);
      }
    }
  `;
  document.head.appendChild(style);
}

export default {
  name: 'SpectrumTv',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    const g = computed(() => props.game || {});
    const phase = computed(() => g.value.phase || 'clue');
    const isReveal = computed(() => phase.value === 'reveal');
    const isGuessing = computed(() => phase.value === 'guessing');
    const isClue = computed(() => phase.value === 'clue');
    const timerRemaining = computed(() => Math.max(0, Number(g.value.timerRemaining ?? 0)));
    const phaseMaxTimer = ref(45);
    const pendingBullseyeTimer = ref(null);

    const vibeText = computed(() => {
      const key = String(g.value.vibe || '').toLowerCase();
      return VIBE_LABELS[key] || (key ? key.toUpperCase() : '');
    });

    const players = computed(() => (Array.isArray(g.value.players) ? g.value.players : []));
    const guessedSet = computed(() => {
      const ids = Array.isArray(g.value.guessedPlayerIds) ? g.value.guessedPlayerIds : [];
      const set = new Set(ids);
      for (const p of players.value) {
        if (p && p.hasGuessed) set.add(p.id);
      }
      return set;
    });

    const guessers = computed(() => players.value.filter((p) => !p.isClueGiver && p.id !== g.value.clueGiverId));
    const clueGiverPlayer = computed(() =>
      players.value.find((p) => p.isClueGiver || p.id === g.value.clueGiverId) || null
    );
    const sortedScores = computed(() => [...players.value].sort((a, b) => (b.score || 0) - (a.score || 0)));

    const guessedCount = computed(() => {
      let count = 0;
      for (const p of guessers.value) {
        if (guessedSet.value.has(p.id)) count += 1;
      }
      return count;
    });

    const timerPercent = computed(() => {
      const max = Math.max(1, phaseMaxTimer.value);
      return Math.max(0, Math.min(100, (timerRemaining.value / max) * 100));
    });

    const isUrgent = computed(() => !isReveal.value && timerRemaining.value > 0 && timerRemaining.value <= 5);

    const baseArcPath = computed(() => buildWedgePath(R, 0, 100));
    const hasTarget = computed(() => isReveal.value && typeof g.value.target === 'number' && Number.isFinite(g.value.target));
    const targetVal = computed(() => (hasTarget.value ? clampPercent(g.value.target) : 50));

    const outerWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 20, targetVal.value + 20) : ''));
    const midWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 12, targetVal.value + 12) : ''));
    const bullWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 5, targetVal.value + 5) : ''));

    const targetEnd = computed(() => polarPoint(R + 8, targetVal.value));
    const targetDiamond = computed(() => {
      const p = polarPoint(R + 6, targetVal.value);
      return `translate(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`;
    });

    const ticks = computed(() => {
      const list = [];
      for (let v = 0; v <= 100; v += 5) {
        const major = v % 25 === 0;
        const p1 = polarPoint(R - (major ? 4 : 0), v);
        const p2 = polarPoint(R + (major ? 12 : 6), v);
        list.push({ v, major, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
      }
      return list;
    });

    const revealGuesses = computed(() => (isReveal.value && Array.isArray(g.value.guesses) ? g.value.guesses : []));

    const needleItems = computed(() => {
      if (!isReveal.value) return [];
      const sorted = [...revealGuesses.value].sort((a, b) => (a.value ?? 0) - (b.value ?? 0));
      const placed = [];
      return sorted.map((item, idx) => {
        const val = clampPercent(item.value);
        let chosenRadius = TIERS[0];
        for (const r of TIERS) {
          const conflict = placed.some((p) => p.r === r && Math.abs(p.val - val) < 8.5);
          if (!conflict) {
            chosenRadius = r;
            break;
          }
        }
        placed.push({ val, r: chosenRadius });
        const tip = polarPoint(R + 2, val);
        const badge = polarPoint(chosenRadius, val);
        return {
          ...item,
          val,
          tipX: tip.x,
          tipY: tip.y,
          badgeX: badge.x,
          badgeY: badge.y,
          delayMs: idx * 90,
        };
      });
    });

    function accuracyClass(guess) {
      const d = Number(guess.diff ?? 999);
      if (d <= 5) return 'is-bullseye';
      if (d <= 12) return 'is-close';
      if (d <= 20) return 'is-graze';
      return 'is-miss';
    }

    function formatDelta(val) {
      const n = Number(val ?? 0);
      return n > 0 ? `+${n}` : `${n}`;
    }

    function clearBullseyeTimer() {
      if (pendingBullseyeTimer.value !== null) {
        window.clearTimeout(pendingBullseyeTimer.value);
        pendingBullseyeTimer.value = null;
      }
    }

    function skipTimer() {
      playSfx('click');
      sendGameAction('skip_timer', {});
    }

    function nextRound() {
      playSfx('click');
      sendGameAction('next', {});
    }

    watch(
      () => [phase.value, g.value.round],
      () => {
        clearBullseyeTimer();
        const t = Number(g.value.timerRemaining ?? 0);
        if (t > 0) {
          phaseMaxTimer.value = t;
        } else if (phase.value === 'clue') {
          phaseMaxTimer.value = 45;
        } else if (phase.value === 'guessing') {
          phaseMaxTimer.value = 35;
        } else {
          phaseMaxTimer.value = 14;
        }

        if (phase.value === 'reveal') {
          const list = Array.isArray(g.value.guesses) ? g.value.guesses : [];
          const hasBullseye = list.some((x) => Number(x.diff ?? 999) <= 5);
          const allMiss = list.length > 0 && list.every((x) => Number(x.points ?? 0) === 0);
          if (hasBullseye) {
            pendingBullseyeTimer.value = window.setTimeout(() => {
              playSfx('airhorn');
              pendingBullseyeTimer.value = null;
            }, 420);
          } else if (allMiss) {
            pendingBullseyeTimer.value = window.setTimeout(() => {
              playSfx('sadTrombone');
              pendingBullseyeTimer.value = null;
            }, 420);
          }
        }
      },
      { immediate: true }
    );

    watch(timerRemaining, (next, prev) => {
      if (isReveal.value || phase.value === 'finished') return;
      if (next > 0 && next <= 5 && next !== prev) {
        playSfx('countdown');
      }
    });

    onMounted(() => {
      ensureTvStyles();
    });

    onBeforeUnmount(() => {
      clearBullseyeTimer();
    });

    return {
      CX,
      CY,
      R,
      g,
      phase,
      isClue,
      isGuessing,
      isReveal,
      timerRemaining,
      timerPercent,
      isUrgent,
      vibeText,
      guessers,
      guessedSet,
      guessedCount,
      clueGiverPlayer,
      sortedScores,
      baseArcPath,
      hasTarget,
      targetVal,
      outerWedgePath,
      midWedgePath,
      bullWedgePath,
      targetEnd,
      targetDiamond,
      ticks,
      revealGuesses,
      needleItems,
      accuracyClass,
      formatDelta,
      skipTimer,
      nextRound,
    };
  },
  template: `
    <div class="tv-stage sp-tv-stage">
      <div class="tv-stage-head">
        <div class="sp-tv-meta">
          <span class="badge badge-unhinged">📡 SKALA POJEBANIA</span>
          <span class="sp-tv-round-pill">RUNDA {{ g.round || 1 }} / {{ g.totalRounds || 1 }}</span>
          <span v-if="vibeText" class="sp-tv-vibe-pill">{{ vibeText }}</span>
        </div>

        <div class="tv-timer-pill" :class="{ 'is-urgent': isUrgent }">
          {{ phase === 'finished' ? 'KONIEC' : timerRemaining + 's' }}
        </div>
      </div>

      <div class="tv-timer-bar">
        <div class="tv-timer-fill" :style="{ width: timerPercent + '%' }"></div>
      </div>

      <div
        class="sp-tv-phase-banner"
        :class="{ 'is-guessing': isGuessing, 'is-reveal': isReveal }"
      >
        <template v-if="isClue">
          <div class="sp-tv-kicker">
            PSYCHOPATA <strong>{{ clueGiverPlayer?.avatar }} {{ g.clueGiverName || 'Gracz' }}</strong> WYMYŚLA HASŁO
          </div>
          <div class="sp-tv-clue-wait">Patrzcie na swoje telefony i nie podglądać, cwaniaki!</div>
        </template>

        <template v-else-if="isGuessing">
          <div class="sp-tv-kicker">
            HASŁO OD <strong>{{ clueGiverPlayer?.avatar }} {{ g.clueGiverName || 'Gracz' }}</strong> — CELUJCIE NA SKALI!
          </div>
          <div class="sp-tv-clue-text">„{{ g.clue || '...' }}”</div>
        </template>

        <template v-else-if="isReveal">
          <div class="sp-tv-kicker">
            ODKRYCIE KART · HASŁO OD <strong>{{ clueGiverPlayer?.avatar }} {{ g.clueGiverName || 'Gracz' }}</strong>
          </div>
          <div class="sp-tv-clue-text">„{{ g.clue || '—' }}”</div>
        </template>

        <template v-else>
          <div class="sp-tv-kicker">SKALA POJEBANIA</div>
          <div class="sp-tv-clue-text">Koniec rund — podliczamy straty moralne!</div>
        </template>
      </div>

      <div class="sp-tv-dial-section">
        <div class="spectrum-dial-wrap sp-tv-dial-wrap">
          <svg
            viewBox="0 0 600 340"
            class="sp-tv-svg"
            role="img"
            aria-label="Tarcza Skali Pojebania"
          >
            <defs>
              <linearGradient id="spTvCurtainGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#3b0764" />
                <stop offset="50%" stop-color="#1e1b4b" />
                <stop offset="100%" stop-color="#083344" />
              </linearGradient>

              <pattern id="spTvCurtainStripes" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(32)">
                <rect width="10" height="22" fill="rgba(236,72,153,0.16)" />
                <rect x="10" width="12" height="22" fill="rgba(6,182,212,0.09)" />
              </pattern>

              <linearGradient id="spTvRimGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#ec4899" />
                <stop offset="50%" stop-color="#facc15" />
                <stop offset="100%" stop-color="#06b6d4" />
              </linearGradient>

              <linearGradient id="spTvBullGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#fef08a" />
                <stop offset="55%" stop-color="#facc15" />
                <stop offset="100%" stop-color="#d97706" />
              </linearGradient>

              <filter id="spTvGlow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="4" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <clipPath id="spTvArcClip">
                <path :d="baseArcPath" />
              </clipPath>
            </defs>

            <!-- Tło tarczy -->
            <path :d="baseArcPath" fill="#10131e" stroke="rgba(255,255,255,0.14)" stroke-width="2" />

            <!-- Tryb zakryty (clue & guessing: game.target === null) -->
            <g v-if="!hasTarget" clip-path="url(#spTvArcClip)">
              <path :d="baseArcPath" fill="url(#spTvCurtainGrad)" />
              <path :d="baseArcPath" fill="url(#spTvCurtainStripes)" class="sp-tv-curtain-pulse" />
              <path
                d="M 120 300 A 180 180 0 0 1 480 300"
                fill="none"
                stroke="rgba(255,255,255,0.10)"
                stroke-width="2"
                stroke-dasharray="8 8"
              />
              <path
                d="M 180 300 A 120 120 0 0 1 420 300"
                fill="none"
                stroke="rgba(250,204,21,0.18)"
                stroke-width="2"
                stroke-dasharray="4 10"
              />
              <text
                :x="CX"
                y="174"
                text-anchor="middle"
                fill="rgba(250,204,21,0.92)"
                font-size="56"
                font-weight="900"
                filter="url(#spTvGlow)"
              >?</text>
              <text
                :x="CX"
                y="214"
                text-anchor="middle"
                fill="rgba(247,244,236,0.82)"
                font-size="16"
                font-weight="900"
                letter-spacing="3"
              >{{ isClue ? 'UKRYTY CEL' : 'KURTYNA ZACIĄGNIĘTA' }}</text>
            </g>

            <!-- Tryb reveal: kolorowe kliny wokół game.target -->
            <g v-else clip-path="url(#spTvArcClip)">
              <path :d="baseArcPath" fill="#131624" />
              <path
                v-if="outerWedgePath"
                :d="outerWedgePath"
                fill="#fde047"
                fill-opacity="0.72"
                class="sp-tv-wedge-pop"
              />
              <path
                v-if="midWedgePath"
                :d="midWedgePath"
                fill="#f97316"
                fill-opacity="0.88"
                class="sp-tv-wedge-pop"
              />
              <path
                v-if="bullWedgePath"
                :d="bullWedgePath"
                fill="url(#spTvBullGrad)"
                stroke="#fffbeb"
                stroke-width="2"
                class="sp-tv-wedge-pop"
                filter="url(#spTvGlow)"
              />

              <!-- Subtelne pierścienie pomiarowe -->
              <path d="M 120 300 A 180 180 0 0 1 480 300" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5" />
              <path d="M 180 300 A 120 120 0 0 1 420 300" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1.5" />
              <path d="M 240 300 A 60 60 0 0 1 360 300" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="1.5" />
            </g>

            <!-- Neonowa ramka półokręgu -->
            <path
              :d="'M ' + (CX - R) + ' ' + CY + ' A ' + R + ' ' + R + ' 0 0 1 ' + (CX + R) + ' ' + CY"
              fill="none"
              stroke="url(#spTvRimGrad)"
              stroke-width="7"
              stroke-linecap="round"
            />
            <line
              :x1="CX - R - 4"
              :y1="CY"
              :x2="CX + R + 4"
              :y2="CY"
              stroke="rgba(255,255,255,0.34)"
              stroke-width="3"
            />

            <!-- Podziałka -->
            <g>
              <line
                v-for="t in ticks"
                :key="t.v"
                :x1="t.x1"
                :y1="t.y1"
                :x2="t.x2"
                :y2="t.y2"
                :stroke="t.major ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.32)'"
                :stroke-width="t.major ? 3 : 1.5"
                stroke-linecap="round"
              />
              <text :x="CX - R" :y="CY + 26" text-anchor="middle" fill="#f9a8d4" font-size="14" font-weight="900">0%</text>
              <text :x="CX" y="34" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-size="14" font-weight="900">50%</text>
              <text :x="CX + R" :y="CY + 26" text-anchor="middle" fill="#67e8f9" font-size="14" font-weight="900">100%</text>
            </g>

            <!-- Linia celu w reveal -->
            <g v-if="hasTarget" class="sp-tv-needle-enter">
              <line
                :x1="CX"
                :y1="CY"
                :x2="targetEnd.x"
                :y2="targetEnd.y"
                stroke="#090a10"
                stroke-width="9"
                stroke-linecap="round"
              />
              <line
                :x1="CX"
                :y1="CY"
                :x2="targetEnd.x"
                :y2="targetEnd.y"
                stroke="#ffffff"
                stroke-width="4"
                stroke-linecap="round"
                filter="url(#spTvGlow)"
              />
              <g :transform="targetDiamond">
                <polygon points="0,-11 9,0 0,11 -9,0" fill="#facc15" stroke="#0b0c12" stroke-width="2.5" />
              </g>
            </g>

            <!-- Igły i awatary graczy w reveal -->
            <g v-if="hasTarget">
              <g
                v-for="n in needleItems"
                :key="n.playerId"
                class="sp-tv-needle-enter"
                :style="{ animationDelay: n.delayMs + 'ms' }"
              >
                <line
                  :x1="CX"
                  :y1="CY"
                  :x2="n.tipX"
                  :y2="n.tipY"
                  stroke="#090a10"
                  stroke-width="7"
                  stroke-linecap="round"
                />
                <line
                  :x1="CX"
                  :y1="CY"
                  :x2="n.tipX"
                  :y2="n.tipY"
                  :stroke="n.color || '#ec4899'"
                  stroke-width="3.6"
                  stroke-linecap="round"
                />
                <circle
                  :cx="n.tipX"
                  :cy="n.tipY"
                  r="6"
                  :fill="n.color || '#ec4899'"
                  stroke="#0b0c12"
                  stroke-width="2"
                />
                <circle
                  :cx="n.badgeX"
                  :cy="n.badgeY"
                  r="17"
                  fill="#0b0d14"
                  :stroke="n.color || '#ec4899'"
                  stroke-width="3.5"
                />
                <text
                  :x="n.badgeX"
                  :y="n.badgeY + 6"
                  text-anchor="middle"
                  font-size="16"
                >{{ n.avatar || '💀' }}</text>
              </g>
            </g>

            <!-- Centralna piasta -->
            <g>
              <rect
                :x="CX - 56"
                :y="CY - 24"
                width="112"
                height="48"
                rx="24"
                fill="#0b0d15"
                :stroke="hasTarget ? '#facc15' : 'rgba(255,255,255,0.28)'"
                stroke-width="3.5"
              />
              <text
                v-if="hasTarget"
                :x="CX"
                :y="CY - 5"
                text-anchor="middle"
                fill="#fde047"
                font-size="10"
                font-weight="900"
                letter-spacing="1.6"
              >CEL</text>
              <text
                :x="CX"
                :y="hasTarget ? CY + 16 : CY + 8"
                text-anchor="middle"
                fill="#ffffff"
                :font-size="hasTarget ? 22 : 24"
                font-weight="900"
                font-family="monospace"
              >{{ hasTarget ? targetVal + '%' : '???' }}</text>
            </g>
          </svg>
        </div>

        <div class="sp-tv-scales-row">
          <div class="sp-tv-scale-box is-left">
            <span class="sp-tv-scale-edge">0% ← SKRAJNOŚĆ</span>
            {{ g.scaleLeft || '...' }}
          </div>
          <div class="sp-tv-scale-arrow">↔</div>
          <div class="sp-tv-scale-box is-right">
            <span class="sp-tv-scale-edge">SKRAJNOŚĆ → 100%</span>
            {{ g.scaleRight || '...' }}
          </div>
        </div>

        <div v-if="isReveal" class="sp-tv-zone-legend">
          <span><span class="sp-tv-zone-dot" style="background:#facc15;box-shadow:0 0 8px #facc15;"></span>±5 ZŁOTY STRZAŁ · 1000 pkt</span>
          <span><span class="sp-tv-zone-dot" style="background:#f97316;"></span>±12 POMARAŃCZ · 600 pkt</span>
          <span><span class="sp-tv-zone-dot" style="background:#fde047;"></span>±20 ŻÓŁTY · 250 pkt</span>
        </div>
      </div>

      <!-- Chipy graczy w fazie guessing (BEZ ich pozycji!) -->
      <div v-if="isGuessing" class="sp-tv-guessing-panel">
        <div class="sp-tv-kicker">
          ZABLOKOWANE TYPY: <strong>{{ guessedCount }} / {{ guessers.length }}</strong>
        </div>
        <div class="tv-players-strip">
          <div
            v-for="p in guessers"
            :key="p.id"
            class="tv-player-chip"
            :class="{ 'is-ready': guessedSet.has(p.id) }"
            :style="{ borderColor: guessedSet.has(p.id) ? undefined : p.color + '66' }"
          >
            <span>{{ p.avatar }}</span>
            <span>{{ p.name }}</span>
            <span v-if="guessedSet.has(p.id)" style="color:#a3e635;">✓ ZABLOKOWANY</span>
            <span v-else style="color:var(--p-muted);font-size:0.84rem;">…</span>
          </div>
        </div>
      </div>

      <!-- Wyniki rundy w fazie reveal -->
      <div v-if="isReveal" class="sp-tv-reveal-grid">
        <div class="sp-tv-result-card is-giver">
          <div class="sp-tv-result-top">
            <div class="sp-tv-result-player">
              <span>{{ clueGiverPlayer?.avatar || '😈' }}</span>
              <span class="sp-tv-result-name">{{ g.clueGiverName || 'Nadawca' }}</span>
            </div>
            <div class="sp-tv-result-points">{{ formatDelta(g.clueGiverDelta) }} pkt</div>
          </div>
          <div class="sp-tv-result-stats">
            <span>PREMIA NADAWCY</span>
            <span>{{ clueGiverPlayer ? clueGiverPlayer.score + ' pkt łącznie' : '' }}</span>
          </div>
          <div class="sp-tv-result-label">
            {{ (g.clueGiverDelta ?? 0) >= 700 ? 'TELEPATIA NA STERYDACH' : (g.clueGiverDelta ?? 0) > 0 ? 'JEDNAK SIĘ DOGADALIŚCIE' : 'ZERO ZROZUMIENIA' }}
          </div>
        </div>

        <div
          v-for="item in revealGuesses"
          :key="item.playerId"
          class="sp-tv-result-card"
          :class="accuracyClass(item)"
        >
          <div class="sp-tv-result-top">
            <div class="sp-tv-result-player">
              <span>{{ item.avatar || '💀' }}</span>
              <span class="sp-tv-result-name" :style="{ color: item.color }">{{ item.playerName }}</span>
            </div>
            <div class="sp-tv-result-points">{{ formatDelta(item.points) }} pkt</div>
          </div>
          <div class="sp-tv-result-stats">
            <span>TYP: {{ item.value }}%</span>
            <span>odchył ±{{ item.diff }}</span>
          </div>
          <div class="sp-tv-result-label">{{ item.label }}</div>
        </div>

        <div
          v-if="revealGuesses.length === 0"
          class="sp-tv-result-card is-miss"
          style="justify-content:center;text-align:center;"
        >
          <div class="sp-tv-result-label">Nikt nie zdążył strzelić. Totalna padaka.</div>
        </div>
      </div>

      <!-- Dolny pasek punktacji i przycisków hosta -->
      <div class="sp-tv-host-bar">
        <div class="sp-tv-scores-mini">
          <span
            v-for="p in sortedScores"
            :key="p.id"
            class="sp-tv-score-pill"
            :style="{ borderColor: p.color + '88' }"
          >
            <span>{{ p.avatar }}</span>
            <span>{{ p.name }}</span>
            <span style="color:var(--p-gold);font-family:var(--font-mono);">{{ p.score }}</span>
          </span>
        </div>

        <div class="sp-tv-controls">
          <button
            v-if="isClue || isGuessing"
            type="button"
            class="btn btn-secondary"
            @click="skipTimer"
          >
            ⏭ Pomiń czas
          </button>
          <button
            v-if="isReveal"
            type="button"
            class="btn btn-gold"
            @click="nextRound"
          >
            {{ g.totalRounds > 0 && g.round >= g.totalRounds ? 'Wyniki końcowe →' : 'Następna runda →' }}
          </button>
        </div>
      </div>
    </div>
  `,
};
