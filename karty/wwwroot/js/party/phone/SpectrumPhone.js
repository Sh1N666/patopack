import { ref, computed, watch, onMounted } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const CX = 200;
const CY = 198;
const R = 160;
const MAX_CLUE_LEN = 60;

function clampPercent(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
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
  const v1 = Math.max(0, Math.min(100, fromVal));
  const v2 = Math.max(0, Math.min(100, toVal));
  if (v2 <= v1) return '';
  const p1 = polarPoint(radius, v1);
  const p2 = polarPoint(radius, v2);
  return `M ${CX} ${CY} L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} Z`;
}

function ensurePhoneStyles() {
  if (typeof document === 'undefined' || document.getElementById('spectrum-phone-styles')) return;
  const style = document.createElement('style');
  style.id = 'spectrum-phone-styles';
  style.textContent = `
    .sp-ph-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .sp-ph-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .sp-ph-round {
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 0.84rem;
      letter-spacing: 0.08em;
      color: var(--p-muted);
    }

    .sp-ph-timer {
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 1rem;
      padding: 4px 10px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
    }

    .sp-ph-timer.is-urgent {
      background: rgba(239, 68, 68, 0.88);
      color: #fff;
      animation: pulseUrgent 0.7s ease-in-out infinite alternate;
    }

    .sp-ph-dial {
      width: 100%;
      max-width: 400px;
      margin: 0 auto;
      display: block;
      overflow: visible;
    }

    .sp-ph-scales {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      font-size: 0.92rem;
      font-weight: 900;
      line-height: 1.22;
    }

    .sp-ph-scale-item {
      padding: 9px 11px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
    }

    .sp-ph-scale-item.is-left {
      border-left: 4px solid var(--p-pink);
      text-align: left;
    }

    .sp-ph-scale-item.is-right {
      border-right: 4px solid var(--p-cyan);
      text-align: right;
    }

    .sp-ph-scale-cap {
      display: block;
      font-family: var(--font-mono);
      font-size: 0.68rem;
      color: var(--p-muted);
      margin-bottom: 2px;
    }

    .sp-ph-clue-box {
      padding: 12px 14px;
      border-radius: 14px;
      background: linear-gradient(145deg, rgba(6, 182, 212, 0.16), rgba(236, 72, 153, 0.12));
      border: 1px solid rgba(6, 182, 212, 0.45);
      text-align: center;
    }

    .sp-ph-clue-kicker {
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--p-muted);
      margin-bottom: 3px;
    }

    .sp-ph-clue-val {
      font-size: 1.28rem;
      font-weight: 900;
      color: #fff;
      word-break: break-word;
    }

    .sp-ph-secret-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      align-self: center;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(250, 204, 21, 0.18);
      border: 1px solid rgba(250, 204, 21, 0.55);
      color: var(--p-gold);
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.06em;
    }

    .sp-ph-slider-block {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 8px 4px 2px;
    }

    .sp-ph-slider-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .sp-ph-nudge {
      min-width: 44px;
      min-height: 44px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #fff;
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 0.9rem;
      cursor: pointer;
    }

    .sp-ph-nudge:active {
      transform: scale(0.95);
    }

    .sp-ph-slider {
      flex: 1;
      height: 44px;
      -webkit-appearance: none;
      appearance: none;
      background: linear-gradient(90deg, #ec4899 0%, #facc15 50%, #06b6d4 100%);
      border-radius: 999px;
      padding: 0 2px;
      outline: none;
      touch-action: pan-x;
    }

    .sp-ph-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 34px;
      height: 34px;
      border-radius: 999px;
      background: #0e1018;
      border: 4px solid #facc15;
      box-shadow: 0 0 16px rgba(250, 204, 21, 0.65);
      cursor: pointer;
    }

    .sp-ph-slider::-moz-range-thumb {
      width: 34px;
      height: 34px;
      border-radius: 999px;
      background: #0e1018;
      border: 4px solid #facc15;
      box-shadow: 0 0 16px rgba(250, 204, 21, 0.65);
      cursor: pointer;
    }

    .sp-ph-char-row {
      display: flex;
      justify-content: space-between;
      font-size: 0.78rem;
      color: var(--p-muted);
      font-family: var(--font-mono);
    }

    .sp-ph-wait-card {
      text-align: center;
      padding: 24px 16px;
      gap: 10px;
    }

    .sp-ph-wait-emoji {
      font-size: 2.8rem;
      line-height: 1;
    }

    .sp-ph-chips {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
    }

    .sp-ph-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      font-size: 0.82rem;
      font-weight: 800;
    }

    .sp-ph-chip.is-ready {
      border-color: var(--p-lime);
      background: rgba(132, 204, 22, 0.18);
    }

    .sp-ph-delta {
      font-family: var(--font-mono);
      font-size: 2.4rem;
      font-weight: 900;
      line-height: 1.05;
      color: var(--p-gold);
      text-shadow: 0 0 22px rgba(250, 204, 21, 0.35);
    }

    .sp-ph-delta.is-zero {
      color: #f87171;
      text-shadow: none;
    }

    .sp-ph-reveal-label {
      font-size: 1.18rem;
      font-weight: 900;
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }

    .sp-ph-stats-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }

    .sp-ph-stat {
      padding: 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.12);
      text-align: center;
    }

    .sp-ph-stat-label {
      display: block;
      font-size: 0.7rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--p-muted);
    }

    .sp-ph-stat-val {
      font-family: var(--font-mono);
      font-size: 1.25rem;
      font-weight: 900;
      color: #fff;
    }
  `;
  document.head.appendChild(style);
}

export default {
  name: 'SpectrumPhone',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    const g = computed(() => props.game || {});
    const phase = computed(() => g.value.phase || 'clue');
    const isClueGiver = computed(() => Boolean(g.value.isClueGiver));
    const hasGuessed = computed(() => Boolean(g.value.hasGuessed));
    const timerRemaining = computed(() => Math.max(0, Number(g.value.timerRemaining ?? 0)));
    const isUrgent = computed(() => phase.value !== 'reveal' && timerRemaining.value > 0 && timerRemaining.value <= 5);

    const clueText = ref('');
    const sliderValue = ref(50);
    const submitting = ref(false);

    const baseArcPath = computed(() => buildWedgePath(R, 0, 100));
    const hasTarget = computed(() => typeof g.value.target === 'number' && Number.isFinite(g.value.target));
    const targetVal = computed(() => (hasTarget.value ? clampPercent(g.value.target) : 50));

    const outerWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 20, targetVal.value + 20) : ''));
    const midWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 12, targetVal.value + 12) : ''));
    const bullWedgePath = computed(() => (hasTarget.value ? buildWedgePath(R, targetVal.value - 5, targetVal.value + 5) : ''));
    const targetEnd = computed(() => polarPoint(R + 5, targetVal.value));

    const activeGuessVal = computed(() => {
      if (hasGuessed.value && typeof g.value.myGuess === 'number') {
        return clampPercent(g.value.myGuess);
      }
      return clampPercent(sliderValue.value);
    });
    const guessEnd = computed(() => polarPoint(R + 4, activeGuessVal.value));

    const myRevealGuess = computed(() => {
      if (phase.value !== 'reveal' || isClueGiver.value) return null;
      const list = Array.isArray(g.value.guesses) ? g.value.guesses : [];
      const found = list.find((x) => x.playerId === g.value.myPlayerId);
      if (found) return found;
      if (typeof g.value.myGuess === 'number') {
        return { value: g.value.myGuess };
      }
      return null;
    });
    const myRevealEnd = computed(() =>
      myRevealGuess.value ? polarPoint(R + 2, clampPercent(myRevealGuess.value.value)) : null
    );

    const players = computed(() => (Array.isArray(g.value.players) ? g.value.players : []));
    const guessers = computed(() => players.value.filter((p) => !p.isClueGiver && p.id !== g.value.clueGiverId));
    const guessedCount = computed(() => guessers.value.filter((p) => p.hasGuessed).length);

    const myDelta = computed(() => Number(g.value.myLastDelta ?? 0));
    const myDeltaFormatted = computed(() => (myDelta.value > 0 ? `+${myDelta.value}` : `${myDelta.value}`));
    const myLabel = computed(() => g.value.myLastLabel || (myDelta.value > 0 ? 'NIEZŁY STRZAŁ' : 'TOTALNE PUDŁO'));
    const myScore = computed(() => Number(g.value.myScore ?? 0));

    const trimmedClue = computed(() => clueText.value.trim().slice(0, MAX_CLUE_LEN));

    function nudgeSlider(delta) {
      sliderValue.value = clampPercent(Number(sliderValue.value) + delta);
    }

    function submitClue() {
      const cleaned = trimmedClue.value;
      if (!cleaned || submitting.value) return;
      submitting.value = true;
      const ok = sendGameAction('submit_clue', { clue: cleaned });
      if (ok) {
        playSfx('submit');
      } else {
        submitting.value = false;
      }
    }

    function submitGuess() {
      if (submitting.value || hasGuessed.value) return;
      const value = clampPercent(sliderValue.value);
      submitting.value = true;
      const ok = sendGameAction('submit_guess', { value });
      if (ok) {
        playSfx('submit');
      } else {
        submitting.value = false;
      }
    }

    watch(
      () => [phase.value, g.value.round],
      ([nextPhase], prev) => {
        submitting.value = false;
        const roundChanged = !prev || g.value.round !== prev[1];
        if (nextPhase === 'clue' && roundChanged) {
          clueText.value = '';
          sliderValue.value = 50;
        }
        if (nextPhase === 'guessing' && hasGuessed.value && typeof g.value.myGuess === 'number') {
          sliderValue.value = clampPercent(g.value.myGuess);
        }
      },
      { immediate: true }
    );

    watch(
      () => g.value.hasGuessed,
      (locked) => {
        if (locked) {
          submitting.value = false;
          if (typeof g.value.myGuess === 'number') {
            sliderValue.value = clampPercent(g.value.myGuess);
          }
        }
      }
    );

    onMounted(() => {
      ensurePhoneStyles();
    });

    return {
      CX,
      CY,
      R,
      MAX_CLUE_LEN,
      g,
      phase,
      isClueGiver,
      hasGuessed,
      timerRemaining,
      isUrgent,
      clueText,
      trimmedClue,
      sliderValue,
      submitting,
      baseArcPath,
      hasTarget,
      targetVal,
      outerWedgePath,
      midWedgePath,
      bullWedgePath,
      targetEnd,
      activeGuessVal,
      guessEnd,
      myRevealGuess,
      myRevealEnd,
      guessers,
      guessedCount,
      myDelta,
      myDeltaFormatted,
      myLabel,
      myScore,
      nudgeSlider,
      submitClue,
      submitGuess,
    };
  },
  template: `
    <div class="sp-ph-wrap">
      <div class="sp-ph-head">
        <span class="sp-ph-round">RUNDA {{ g.round || 1 }}/{{ g.totalRounds || 1 }} · {{ isClueGiver ? 'NADAWCA' : 'STRZELEC' }}</span>
        <span class="sp-ph-timer" :class="{ 'is-urgent': isUrgent }">{{ timerRemaining }}s</span>
      </div>

      <!-- ===== PSYCHOPATA (clueGiver) ===== -->
      <template v-if="isClueGiver">
        <!-- Faza clue -->
        <div v-if="phase === 'clue'" class="party-phone-card">
          <div class="sp-ph-secret-pill">🔒 TYLKO TY WIDZISZ CEL: {{ targetVal }}%</div>

          <svg viewBox="0 0 400 230" class="sp-ph-dial" aria-label="Mini-tarcza celu">
            <defs>
              <linearGradient id="spPhBullGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#fef08a" />
                <stop offset="60%" stop-color="#facc15" />
                <stop offset="100%" stop-color="#d97706" />
              </linearGradient>
              <clipPath id="spPhClueClip">
                <path :d="baseArcPath" />
              </clipPath>
            </defs>
            <path :d="baseArcPath" fill="#10131f" stroke="rgba(255,255,255,0.16)" stroke-width="2" />
            <g v-if="hasTarget" clip-path="url(#spPhClueClip)">
              <path :d="outerWedgePath" fill="#fde047" fill-opacity="0.72" />
              <path :d="midWedgePath" fill="#f97316" fill-opacity="0.88" />
              <path :d="bullWedgePath" fill="url(#spPhBullGrad)" stroke="#fffbeb" stroke-width="1.5" />
            </g>
            <path
              :d="'M ' + (CX - R) + ' ' + CY + ' A ' + R + ' ' + R + ' 0 0 1 ' + (CX + R) + ' ' + CY"
              fill="none"
              stroke="rgba(255,255,255,0.4)"
              stroke-width="4"
            />
            <line v-if="hasTarget" :x1="CX" :y1="CY" :x2="targetEnd.x" :y2="targetEnd.y" stroke="#0b0c12" stroke-width="6" stroke-linecap="round" />
            <line v-if="hasTarget" :x1="CX" :y1="CY" :x2="targetEnd.x" :y2="targetEnd.y" stroke="#ffffff" stroke-width="3" stroke-linecap="round" />
            <text :x="CX - R" :y="CY + 20" text-anchor="middle" fill="#f9a8d4" font-size="12" font-weight="900">0%</text>
            <text :x="CX" y="22" text-anchor="middle" fill="rgba(255,255,255,0.68)" font-size="12" font-weight="900">50%</text>
            <text :x="CX + R" :y="CY + 20" text-anchor="middle" fill="#67e8f9" font-size="12" font-weight="900">100%</text>
            <rect :x="CX - 40" :y="CY - 18" width="80" height="34" rx="17" fill="#0b0d15" stroke="#facc15" stroke-width="2.5" />
            <text :x="CX" :y="CY + 6" text-anchor="middle" fill="#fde047" font-size="16" font-weight="900" font-family="monospace">{{ targetVal }}%</text>
          </svg>

          <div class="sp-ph-scales">
            <div class="sp-ph-scale-item is-left">
              <span class="sp-ph-scale-cap">0%</span>
              {{ g.scaleLeft }}
            </div>
            <div class="sp-ph-scale-item is-right">
              <span class="sp-ph-scale-cap">100%</span>
              {{ g.scaleRight }}
            </div>
          </div>

          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label" for="sp-clue-input">Podaj jedno hasło, żeby trafili w {{ targetVal }}%</label>
            <input
              id="sp-clue-input"
              v-model="clueText"
              type="text"
              class="input"
              :maxlength="MAX_CLUE_LEN"
              placeholder="Np. Ketchup na serniku…"
              autocomplete="off"
              @keyup.enter="submitClue"
            />
            <div class="sp-ph-char-row">
              <span>Bez zdradzania liczb!</span>
              <span>{{ clueText.length }}/{{ MAX_CLUE_LEN }}</span>
            </div>
          </div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!trimmedClue || submitting"
            @click="submitClue"
          >
            {{ submitting ? 'WYSYŁANIE…' : 'WYŚLIJ PODPOWIEDŹ' }}
          </button>
        </div>

        <!-- Faza guessing -->
        <div v-else-if="phase === 'guessing'" class="party-phone-card sp-ph-wait-card">
          <div class="sp-ph-wait-emoji">😈</div>
          <div style="font-size:1.3rem;font-weight:900;line-height:1.25;">
            Ekipa kombinuje, nie rób głupiej miny!
          </div>
          <div class="sp-ph-clue-box" style="width:100%;">
            <div class="sp-ph-clue-kicker">TWOJE HASŁO</div>
            <div class="sp-ph-clue-val">„{{ g.clue || '—' }}”</div>
          </div>
          <div v-if="hasTarget" class="sp-ph-secret-pill">CEL NA TARCZY: {{ targetVal }}%</div>
          <div class="sp-ph-round" style="margin-top:4px;">
            ZABLOKOWANE: {{ guessedCount }} / {{ guessers.length }}
          </div>
          <div class="sp-ph-chips">
            <span
              v-for="p in guessers"
              :key="p.id"
              class="sp-ph-chip"
              :class="{ 'is-ready': p.hasGuessed }"
            >
              <span>{{ p.avatar }}</span>
              <span>{{ p.name }}</span>
              <span v-if="p.hasGuessed">✓</span>
            </span>
          </div>
        </div>
      </template>

      <!-- ===== STRZELEC (NIE clueGiver) ===== -->
      <template v-else>
        <!-- Faza clue -->
        <div v-if="phase === 'clue'" class="party-phone-card sp-ph-wait-card">
          <div class="sp-ph-wait-emoji">🧠</div>
          <div style="font-size:1.25rem;font-weight:900;">
            Czekasz, aż <span style="color:var(--p-gold);">{{ g.clueGiverName || 'Psychopata' }}</span> wymyśli hasło…
          </div>
          <div style="color:var(--p-muted);font-size:0.9rem;">
            Nie podglądaj ekranu obok — zaraz będziesz kręcić suwakiem.
          </div>
          <div class="sp-ph-scales" style="width:100%;margin-top:6px;">
            <div class="sp-ph-scale-item is-left">
              <span class="sp-ph-scale-cap">0%</span>
              {{ g.scaleLeft }}
            </div>
            <div class="sp-ph-scale-item is-right">
              <span class="sp-ph-scale-cap">100%</span>
              {{ g.scaleRight }}
            </div>
          </div>
        </div>

        <!-- Faza guessing -->
        <div v-else-if="phase === 'guessing'" class="party-phone-card">
          <div class="sp-ph-clue-box">
            <div class="sp-ph-clue-kicker">HASŁO OD {{ g.clueGiverName || 'NADAWCY' }}</div>
            <div class="sp-ph-clue-val">„{{ g.clue || '...' }}”</div>
          </div>

          <svg viewBox="0 0 400 230" class="sp-ph-dial" aria-label="Interaktywna mini-tarcza">
            <defs>
              <linearGradient id="spPhDialRim" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#ec4899" />
                <stop offset="50%" stop-color="#facc15" />
                <stop offset="100%" stop-color="#06b6d4" />
              </linearGradient>
            </defs>
            <path :d="baseArcPath" fill="#10131f" stroke="rgba(255,255,255,0.14)" stroke-width="2" />
            <path
              d="M 88 198 A 112 112 0 0 1 312 198"
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              stroke-width="2"
              stroke-dasharray="6 6"
            />
            <path
              :d="'M ' + (CX - R) + ' ' + CY + ' A ' + R + ' ' + R + ' 0 0 1 ' + (CX + R) + ' ' + CY"
              fill="none"
              stroke="url(#spPhDialRim)"
              stroke-width="6"
              stroke-linecap="round"
            />
            <line
              :x1="CX"
              :y1="CY"
              :x2="guessEnd.x"
              :y2="guessEnd.y"
              stroke="#080a10"
              stroke-width="9"
              stroke-linecap="round"
            />
            <line
              :x1="CX"
              :y1="CY"
              :x2="guessEnd.x"
              :y2="guessEnd.y"
              :stroke="hasGuessed ? '#84cc16' : '#facc15'"
              stroke-width="4.5"
              stroke-linecap="round"
            />
            <circle
              :cx="guessEnd.x"
              :cy="guessEnd.y"
              r="7"
              :fill="hasGuessed ? '#84cc16' : '#facc15'"
              stroke="#090b12"
              stroke-width="2"
            />
            <text :x="CX - R" :y="CY + 20" text-anchor="middle" fill="#f9a8d4" font-size="12" font-weight="900">0%</text>
            <text :x="CX" y="22" text-anchor="middle" fill="rgba(255,255,255,0.68)" font-size="12" font-weight="900">50%</text>
            <text :x="CX + R" :y="CY + 20" text-anchor="middle" fill="#67e8f9" font-size="12" font-weight="900">100%</text>
            <rect
              :x="CX - 42"
              :y="CY - 19"
              width="84"
              height="36"
              rx="18"
              fill="#0b0d15"
              :stroke="hasGuessed ? '#84cc16' : '#facc15'"
              stroke-width="2.5"
            />
            <text
              :x="CX"
              :y="CY + 6"
              text-anchor="middle"
              :fill="hasGuessed ? '#a3e635' : '#fde047'"
              font-size="18"
              font-weight="900"
              font-family="monospace"
            >{{ activeGuessVal }}%</text>
          </svg>

          <div class="sp-ph-scales">
            <div class="sp-ph-scale-item is-left">
              <span class="sp-ph-scale-cap">0%</span>
              {{ g.scaleLeft }}
            </div>
            <div class="sp-ph-scale-item is-right">
              <span class="sp-ph-scale-cap">100%</span>
              {{ g.scaleRight }}
            </div>
          </div>

          <template v-if="!hasGuessed">
            <div class="sp-ph-slider-block">
              <div class="sp-ph-slider-row">
                <button type="button" class="sp-ph-nudge" @click="nudgeSlider(-5)">-5</button>
                <input
                  v-model.number="sliderValue"
                  type="range"
                  min="0"
                  max="100"
                  class="spectrum-slider sp-ph-slider"
                  aria-label="Twoja pozycja na skali"
                />
                <button type="button" class="sp-ph-nudge" @click="nudgeSlider(5)">+5</button>
              </div>
            </div>

            <button
              type="button"
              class="phone-btn btn-gold"
              :disabled="submitting"
              @click="submitGuess"
            >
              {{ submitting ? 'BLOKOWANIE…' : 'ZABLOKUJ TYP (' + sliderValue + '%)' }}
            </button>
          </template>

          <div v-else style="text-align:center;padding:10px 4px;display:flex;flex-direction:column;gap:6px;">
            <div style="font-size:1.15rem;font-weight:900;color:#a3e635;">
              ✓ TYP ZABLOKOWANY ({{ activeGuessVal }}%)
            </div>
            <div style="font-size:0.86rem;color:var(--p-muted);">
              Czekamy na resztę niedobitków ({{ guessedCount }}/{{ guessers.length }})…
            </div>
          </div>
        </div>
      </template>

      <!-- ===== REVEAL (wszyscy) ===== -->
      <div v-if="phase === 'reveal'" class="party-phone-card" style="text-align:center;">
        <div class="sp-ph-clue-kicker">
          {{ isClueGiver ? 'PREMIA PSYCHOPATY' : 'TWÓJ WYNIK RUNDY' }}
        </div>
        <div class="sp-ph-delta" :class="{ 'is-zero': myDelta <= 0 }">
          {{ myDeltaFormatted }} pkt
        </div>
        <div class="sp-ph-reveal-label">{{ myLabel }}</div>

        <svg v-if="hasTarget" viewBox="0 0 400 230" class="sp-ph-dial" aria-label="Wynik na tarczy">
          <defs>
            <linearGradient id="spPhRevBull" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#fef08a" />
              <stop offset="60%" stop-color="#facc15" />
              <stop offset="100%" stop-color="#d97706" />
            </linearGradient>
            <clipPath id="spPhRevClip">
              <path :d="baseArcPath" />
            </clipPath>
          </defs>
          <path :d="baseArcPath" fill="#10131f" stroke="rgba(255,255,255,0.16)" stroke-width="2" />
          <g clip-path="url(#spPhRevClip)">
            <path :d="outerWedgePath" fill="#fde047" fill-opacity="0.72" />
            <path :d="midWedgePath" fill="#f97316" fill-opacity="0.88" />
            <path :d="bullWedgePath" fill="url(#spPhRevBull)" stroke="#fffbeb" stroke-width="1.5" />
          </g>
          <path
            :d="'M ' + (CX - R) + ' ' + CY + ' A ' + R + ' ' + R + ' 0 0 1 ' + (CX + R) + ' ' + CY"
            fill="none"
            stroke="rgba(255,255,255,0.4)"
            stroke-width="4"
          />
          <line :x1="CX" :y1="CY" :x2="targetEnd.x" :y2="targetEnd.y" stroke="#090a10" stroke-width="7" stroke-linecap="round" />
          <line :x1="CX" :y1="CY" :x2="targetEnd.x" :y2="targetEnd.y" stroke="#ffffff" stroke-width="3.5" stroke-linecap="round" />
          <template v-if="myRevealEnd">
            <line :x1="CX" :y1="CY" :x2="myRevealEnd.x" :y2="myRevealEnd.y" stroke="#090a10" stroke-width="7" stroke-linecap="round" />
            <line :x1="CX" :y1="CY" :x2="myRevealEnd.x" :y2="myRevealEnd.y" stroke="#06b6d4" stroke-width="3.8" stroke-linecap="round" />
            <circle :cx="myRevealEnd.x" :cy="myRevealEnd.y" r="6" fill="#06b6d4" stroke="#090a10" stroke-width="2" />
          </template>
          <rect :x="CX - 42" :y="CY - 18" width="84" height="34" rx="17" fill="#0b0d15" stroke="#facc15" stroke-width="2.5" />
          <text :x="CX" :y="CY + 6" text-anchor="middle" fill="#fde047" font-size="16" font-weight="900" font-family="monospace">{{ targetVal }}%</text>
        </svg>

        <div class="sp-ph-stats-row">
          <div class="sp-ph-stat">
            <span class="sp-ph-stat-label">CEL</span>
            <span class="sp-ph-stat-val" style="color:var(--p-gold);">{{ hasTarget ? targetVal + '%' : '—' }}</span>
          </div>
          <div class="sp-ph-stat">
            <span class="sp-ph-stat-label">TWÓJ WYNIK</span>
            <span class="sp-ph-stat-val" style="color:var(--p-cyan);">{{ myScore }} pkt</span>
          </div>
        </div>

        <div style="font-size:0.84rem;color:var(--p-muted);">
          Spójrz na TV — zaraz lecimy z następną rundą!
        </div>
      </div>

      <div v-else-if="phase === 'finished'" class="party-phone-card sp-ph-wait-card">
        <div class="sp-ph-wait-emoji">🏆</div>
        <div style="font-size:1.25rem;font-weight:900;">Koniec Skali Pojebania!</div>
        <div class="sp-ph-stat-val" style="color:var(--p-gold);">{{ myScore }} pkt</div>
      </div>
    </div>
  `,
};
