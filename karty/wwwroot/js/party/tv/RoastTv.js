import { ref, computed, watch } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const STYLE_ID = 'roast-tv-styles';

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .roast-tv-stage {
      background:
        radial-gradient(ellipse 760px 380px at 12% 0%, rgba(236, 72, 153, 0.16), transparent 62%),
        radial-gradient(ellipse 720px 360px at 88% 100%, rgba(250, 204, 21, 0.12), transparent 60%),
        var(--p-surface);
      border-color: rgba(236, 72, 153, 0.28);
    }
    .roast-tv-meta {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .roast-tv-round-pill {
      padding: 8px 16px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.2);
      font-weight: 900;
      font-size: 1.05rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .roast-tv-phase-pill {
      padding: 8px 14px;
      border-radius: 999px;
      background: rgba(6, 182, 212, 0.14);
      border: 1px solid rgba(6, 182, 212, 0.45);
      color: #67e8f9;
      font-weight: 800;
      font-size: 0.92rem;
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .roast-tv-final-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 16px;
      border-radius: 999px;
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.26), rgba(239, 68, 68, 0.26));
      border: 2px solid var(--p-gold);
      color: var(--p-gold);
      font-weight: 900;
      font-size: 1.08rem;
      letter-spacing: 0.08em;
      box-shadow: var(--p-glow-gold);
      animation: roastFinalPulse 1.1s ease-in-out infinite alternate;
    }
    .roast-tv-personal-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      padding: 14px 26px;
      border-radius: 20px;
      background: linear-gradient(135deg, rgba(239, 68, 68, 0.28), rgba(236, 72, 153, 0.28), rgba(245, 158, 11, 0.24));
      border: 3px solid #f97316;
      color: #fff7ed;
      font-size: clamp(1.35rem, 2.7vw, 2.3rem);
      font-weight: 900;
      letter-spacing: 0.04em;
      text-align: center;
      text-transform: uppercase;
      box-shadow: 0 0 36px rgba(249, 115, 22, 0.38);
      animation: roastFirePulse 1.2s ease-in-out infinite alternate;
    }
    .roast-tv-prompt-target {
      color: var(--p-gold);
      text-shadow: 0 0 22px rgba(250, 204, 21, 0.45);
      text-decoration: underline;
      text-decoration-color: var(--p-pink);
      text-decoration-thickness: 4px;
      text-underline-offset: 6px;
    }
    .roast-tv-prompt-box {
      border-color: rgba(236, 72, 153, 0.42);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.42), inset 0 0 40px rgba(236, 72, 153, 0.06);
    }
    .roast-tv-prompt-box.is-personal {
      border-color: rgba(249, 115, 22, 0.72);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.5), 0 0 34px rgba(249, 115, 22, 0.22);
    }
    .roast-tv-writing-center {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 20px;
      padding: 10px 0;
    }
    .roast-tv-status-line {
      text-align: center;
      font-size: clamp(1.1rem, 1.8vw, 1.45rem);
      font-weight: 800;
      color: var(--p-muted);
    }
    .roast-tv-status-line strong {
      color: var(--p-lime);
    }
    .roast-tv-player-chip {
      position: relative;
      transition: transform 0.2s ease, border-color 0.2s ease, background 0.2s ease;
    }
    .roast-tv-player-chip.is-ready {
      transform: translateY(-2px);
      box-shadow: 0 0 20px rgba(132, 204, 22, 0.2);
    }
    .roast-tv-avatar-dot {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 1.25rem;
      flex-shrink: 0;
      border: 1px solid rgba(255, 255, 255, 0.22);
    }
    .roast-tv-chip-status {
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.05em;
      padding: 3px 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      color: var(--p-muted);
    }
    .roast-tv-player-chip.is-ready .roast-tv-chip-status {
      background: rgba(132, 204, 22, 0.22);
      color: #bef264;
    }
    .roast-tv-bot-lurk {
      align-self: center;
      display: inline-flex;
      align-items: center;
      gap: 12px;
      padding: 12px 22px;
      border-radius: 16px;
      background: rgba(245, 158, 11, 0.12);
      border: 1.5px dashed rgba(245, 158, 11, 0.55);
      color: #fde68a;
      font-weight: 800;
      font-size: clamp(0.95rem, 1.4vw, 1.15rem);
      text-align: center;
    }
    .roast-tv-bot-lurk.is-off {
      background: rgba(255, 255, 255, 0.04);
      border-color: rgba(255, 255, 255, 0.18);
      color: var(--p-muted);
    }
    .roast-tv-subhead {
      text-align: center;
      font-size: clamp(1rem, 1.5vw, 1.25rem);
      font-weight: 800;
      color: #fde68a;
      letter-spacing: 0.02em;
    }
    .roast-tv-vote-card {
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      min-height: 150px;
      padding: 24px 22px;
      background: linear-gradient(160deg, rgba(30, 34, 52, 0.92), rgba(14, 16, 26, 0.94));
      border-color: rgba(255, 255, 255, 0.18);
    }
    .roast-tv-card-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 4px 12px;
      border-radius: 999px;
      background: rgba(236, 72, 153, 0.18);
      border: 1px solid rgba(236, 72, 153, 0.5);
      color: #f9a8d4;
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 0.9rem;
      letter-spacing: 0.08em;
    }
    .roast-tv-answer-text {
      font-size: clamp(1.18rem, 2vw, 1.62rem);
      font-weight: 900;
      line-height: 1.26;
      color: var(--p-ink);
      word-break: break-word;
    }
    .roast-tv-fooled-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      flex-wrap: wrap;
      padding: 12px 20px;
      border-radius: 18px;
      background: rgba(245, 158, 11, 0.18);
      border: 2px solid var(--p-amber);
      color: #fef3c7;
      font-size: clamp(1rem, 1.6vw, 1.32rem);
      font-weight: 900;
      text-align: center;
      box-shadow: 0 0 28px rgba(245, 158, 11, 0.24);
    }
    .roast-tv-reveal-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
      align-items: stretch;
    }
    .roast-tv-reveal-card {
      justify-content: space-between;
      align-items: stretch;
      text-align: left;
      gap: 12px;
      min-height: 196px;
      padding: 18px 20px;
      animation: roastRevealPop 0.36s cubic-bezier(0.2, 0.9, 0.3, 1.05) both;
    }
    .roast-tv-reveal-card.is-bot.is-gold {
      border-color: var(--p-gold);
      background: linear-gradient(150deg, rgba(245, 158, 11, 0.28), rgba(250, 204, 21, 0.18));
      box-shadow: var(--p-glow-gold), inset 0 0 0 2px rgba(245, 158, 11, 0.6);
    }
    .roast-tv-reveal-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .roast-tv-author-pill {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.2);
      font-size: 0.9rem;
      font-weight: 900;
      letter-spacing: 0.02em;
    }
    .roast-tv-author-pill.is-bot {
      background: rgba(245, 158, 11, 0.28);
      border-color: var(--p-amber);
      color: #fef08a;
    }
    .roast-tv-leader-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(250, 204, 21, 0.24);
      border: 1px solid var(--p-gold);
      color: var(--p-gold);
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.06em;
    }
    .roast-tv-tongue-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(236, 72, 153, 0.22);
      border: 1px solid rgba(236, 72, 153, 0.65);
      color: #fbcfe8;
      font-size: 0.78rem;
      font-weight: 900;
    }
    .roast-tv-points-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
    }
    .roast-tv-pts {
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 1.38rem;
      color: var(--p-lime);
    }
    .roast-tv-pts.is-zero {
      color: var(--p-muted);
    }
    .roast-tv-votes-block {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 0.88rem;
      font-weight: 800;
    }
    .roast-tv-voter-row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
    }
    .roast-tv-voter-chip {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 0.8rem;
      font-weight: 800;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .roast-tv-voter-chip.is-gold {
      background: rgba(250, 204, 21, 0.2);
      border-color: rgba(250, 204, 21, 0.6);
      color: #fef08a;
    }
    .roast-tv-voter-chip.is-silver {
      background: rgba(203, 213, 225, 0.16);
      border-color: rgba(203, 213, 225, 0.5);
      color: #e2e8f0;
    }
    .roast-tv-bot-fooled {
      padding: 7px 10px;
      border-radius: 10px;
      background: rgba(245, 158, 11, 0.2);
      border: 1px solid rgba(245, 158, 11, 0.55);
      color: #fde68a;
      font-size: 0.86rem;
      font-weight: 900;
    }
    .roast-tv-standings {
      margin-top: auto;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
      padding-top: 12px;
      border-top: 1px solid rgba(255, 255, 255, 0.1);
    }
    .roast-tv-score-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 14px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      font-weight: 800;
      font-size: 0.94rem;
    }
    .roast-tv-score-pill.is-bot {
      border-color: rgba(245, 158, 11, 0.55);
      background: rgba(245, 158, 11, 0.12);
      color: #fde68a;
    }
    .roast-tv-score-num {
      font-family: var(--font-mono);
      font-weight: 900;
      color: var(--p-gold);
    }
    .roast-tv-host-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    @keyframes roastFirePulse {
      from { transform: scale(1); filter: brightness(1); }
      to { transform: scale(1.018); filter: brightness(1.12); }
    }
    @keyframes roastFinalPulse {
      from { transform: scale(1); }
      to { transform: scale(1.05); }
    }
    @keyframes roastRevealPop {
      from { opacity: 0; transform: translateY(14px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
  `;
  document.head.appendChild(style);
}

function splitPromptSegments(prompt, targetName) {
  const text = String(prompt || '');
  const target = String(targetName || '').trim();
  if (!target) return [{ text, isTarget: false }];
  const parts = text.split(target);
  if (parts.length <= 1) return [{ text, isTarget: false }];
  const out = [];
  parts.forEach((part, idx) => {
    if (part) out.push({ text: part, isTarget: false });
    if (idx < parts.length - 1) out.push({ text: target, isTarget: true });
  });
  return out;
}

export default {
  name: 'RoastTv',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    ensureStyles();

    const maxTimerForPhase = ref(50);
    let lastPhaseKey = '';
    let lastUrgentSecond = -1;

    const phase = computed(() => props.game?.phase || 'writing');
    const round = computed(() => props.game?.round || 1);
    const totalRounds = computed(() => props.game?.totalRounds || 4);
    const multiplier = computed(() => (props.game?.multiplier === 2 ? 2 : 1));
    const isPersonalRoast = computed(() => Boolean(props.game?.isPersonalRoast));
    const isFinal = computed(() => Boolean(props.game?.isFinal));
    const roastTargetName = computed(() => props.game?.roastTargetName || '');
    const timerRemaining = computed(() => Math.max(0, Number(props.game?.timerRemaining) || 0));
    const botEnabled = computed(() => Boolean(props.game?.botEnabled));
    const botScore = computed(() => Number(props.game?.botScore) || 0);
    const players = computed(() => (Array.isArray(props.game?.players) ? props.game.players : []));
    const answers = computed(() => (Array.isArray(props.game?.answers) ? props.game.answers : []));
    const fooledByBotNames = computed(() =>
      Array.isArray(props.game?.fooledByBotNames) ? props.game.fooledByBotNames : []
    );

    const defaultDurationForPhase = (ph) => {
      if (ph === 'voting') return 35;
      if (ph === 'reveal') return 14;
      return 50;
    };

    watch(
      () => [round.value, phase.value, timerRemaining.value],
      ([r, ph, sec]) => {
        const key = `${r}|${ph}`;
        if (key !== lastPhaseKey) {
          lastPhaseKey = key;
          lastUrgentSecond = -1;
          maxTimerForPhase.value = Math.max(sec, defaultDurationForPhase(ph), 1);
        } else if (sec > maxTimerForPhase.value) {
          maxTimerForPhase.value = sec;
        }

        if (ph !== 'finished' && sec > 0 && sec <= 5 && sec !== lastUrgentSecond) {
          lastUrgentSecond = sec;
          playSfx('countdown');
        }
      },
      { immediate: true }
    );

    const timerPercent = computed(() => {
      if (phase.value === 'finished') return 0;
      const max = Math.max(1, maxTimerForPhase.value);
      return Math.max(0, Math.min(100, (timerRemaining.value / max) * 100));
    });

    const isUrgent = computed(() => phase.value !== 'finished' && timerRemaining.value > 0 && timerRemaining.value <= 10);

    const phaseLabel = computed(() => {
      switch (phase.value) {
        case 'writing':
          return 'Pisanie ripost';
        case 'voting':
          return 'Głosowanie na ślepo';
        case 'reveal':
          return 'Odsłona prawdy';
        case 'finished':
          return 'Koniec rozprawy';
        default:
          return '';
      }
    });

    const promptSegments = computed(() =>
      splitPromptSegments(props.game?.prompt || '', isPersonalRoast.value ? roastTargetName.value : '')
    );

    const submittedCount = computed(() => players.value.filter((p) => p.hasSubmitted).length);
    const votedCount = computed(() => players.value.filter((p) => p.hasVoted).length);

    const topPoints = computed(() => {
      let best = 0;
      for (const a of answers.value) {
        const pts = Number(a.pointsEarned) || 0;
        if (pts > best) best = pts;
      }
      return best;
    });

    const isLeader = (ans) => {
      const pts = Number(ans?.pointsEarned) || 0;
      return topPoints.value > 0 && pts === topPoints.value;
    };

    const playerColorById = computed(() => {
      const map = new Map();
      for (const p of players.value) {
        map.set(p.id, p.color || '#ec4899');
      }
      return map;
    });

    const getAuthorColor = (ans) => {
      if (ans?.isBot) return '#f59e0b';
      return playerColorById.value.get(ans?.authorId) || '#ec4899';
    };

    const getBotFooledNames = (ans) => {
      const seen = new Set();
      const out = [];
      for (const n of Array.isArray(ans?.goldVoterNames) ? ans.goldVoterNames : []) {
        if (!seen.has(n)) {
          seen.add(n);
          out.push(n);
        }
      }
      for (const n of Array.isArray(ans?.silverVoterNames) ? ans.silverVoterNames : []) {
        if (!seen.has(n)) {
          seen.add(n);
          out.push(n);
        }
      }
      return out;
    };

    const sortedStandings = computed(() =>
      [...players.value].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
    );

    const goldPts = computed(() => 1000 * multiplier.value);
    const silverPts = computed(() => 500 * multiplier.value);

    const skipTimer = () => {
      playSfx('click');
      sendGameAction('skip_timer');
    };

    const goNext = () => {
      playSfx('click');
      sendGameAction('next');
    };

    return {
      phase,
      round,
      totalRounds,
      isPersonalRoast,
      isFinal,
      roastTargetName,
      timerRemaining,
      timerPercent,
      isUrgent,
      phaseLabel,
      promptSegments,
      botEnabled,
      botScore,
      players,
      answers,
      fooledByBotNames,
      submittedCount,
      votedCount,
      isLeader,
      getAuthorColor,
      getBotFooledNames,
      sortedStandings,
      goldPts,
      silverPts,
      skipTimer,
      goNext,
    };
  },
  template: `
    <section class="tv-stage roast-tv-stage" aria-label="Trybunał Chamstwa — Ekran TV">
      <div class="tv-stage-head">
        <div class="roast-tv-meta">
          <span class="roast-tv-round-pill">RUNDA {{ round }} / {{ totalRounds }}</span>
          <span v-if="phaseLabel" class="roast-tv-phase-pill">{{ phaseLabel }}</span>
          <span v-if="isFinal" class="roast-tv-final-badge">⚡ FINAŁ 2×</span>
        </div>

        <div class="roast-tv-host-actions">
          <span
            v-if="phase !== 'finished'"
            class="tv-timer-pill"
            :class="{ 'is-urgent': isUrgent }"
          >
            {{ timerRemaining }}s
          </span>
          <button
            v-if="phase === 'writing' || phase === 'voting'"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="skipTimer"
          >
            Pomiń czas
          </button>
          <button
            v-else-if="phase === 'reveal'"
            type="button"
            class="btn btn-gold btn-sm"
            @click="goNext"
          >
            Dalej
          </button>
        </div>
      </div>

      <div v-if="phase !== 'finished'" class="tv-timer-bar" role="progressbar" :aria-valuenow="timerRemaining">
        <div class="tv-timer-fill" :style="{ width: timerPercent + '%' }"></div>
      </div>

      <div v-if="isPersonalRoast && roastTargetName" class="roast-tv-personal-banner">
        <span>🔥 PERSONAL ROAST: {{ roastTargetName }}</span>
      </div>

      <div class="tv-prompt-box roast-tv-prompt-box" :class="{ 'is-personal': isPersonalRoast }">
        <template v-for="(seg, idx) in promptSegments" :key="idx">
          <span v-if="seg.isTarget" class="roast-tv-prompt-target">{{ seg.text }}</span>
          <template v-else>{{ seg.text }}</template>
        </template>
      </div>

      <!-- WRITING -->
      <div v-if="phase === 'writing'" class="roast-tv-writing-center">
        <div class="roast-tv-status-line">
          Wrzucajcie riposty na telefonach — gotowych:
          <strong>{{ submittedCount }} / {{ players.length }}</strong>
        </div>

        <div class="tv-players-strip">
          <div
            v-for="p in players"
            :key="p.id"
            class="tv-player-chip roast-tv-player-chip"
            :class="{ 'is-ready': p.hasSubmitted }"
          >
            <span class="roast-tv-avatar-dot" :style="{ background: p.color || '#ec4899' }">
              {{ p.avatar || '💀' }}
            </span>
            <span>{{ p.name }}</span>
            <span class="roast-tv-chip-status">
              {{ p.hasSubmitted ? '🔥 RIPOSTA!' : '⌨️ PISZE…' }}
            </span>
          </div>
        </div>

        <div v-if="botEnabled" class="roast-tv-bot-lurk">
          <span>🤖</span>
          <span>
            W tle czai się anonimowy <strong>Janusz Bot</strong> — dorzuci swoją jadowitą ripostę do puli.
            Nie dajcie się zrobić w chuja przy głosowaniu!
          </span>
        </div>
        <div v-else class="roast-tv-bot-lurk is-off">
          <span>🤖</span>
          <span>Janusz Bot ma dziś wolne — wszystkie riposty pochodzą od ludzi przy stole.</span>
        </div>
      </div>

      <!-- VOTING -->
      <template v-else-if="phase === 'voting'">
        <div class="roast-tv-subhead">
          Wybierzcie na telefonach: 🥇 ZŁOTO (+{{ goldPts }} pkt) i 🥈 SREBRO (+{{ silverPts }} pkt) · Zero autorów, zero litości!
        </div>

        <div class="tv-options-grid">
          <article
            v-for="(ans, idx) in answers"
            :key="ans.id"
            class="tv-option-card roast-tv-vote-card"
          >
            <span class="roast-tv-card-num">RIPOSTA #{{ idx + 1 }}</span>
            <div class="roast-tv-answer-text">„{{ ans.text }}”</div>
          </article>
        </div>

        <div class="roast-tv-status-line">
          Zagłosowało: <strong>{{ votedCount }} / {{ players.length }}</strong>
        </div>

        <div class="tv-players-strip">
          <div
            v-for="p in players"
            :key="p.id"
            class="tv-player-chip roast-tv-player-chip"
            :class="{ 'is-ready': p.hasVoted }"
          >
            <span class="roast-tv-avatar-dot" :style="{ background: p.color || '#ec4899' }">
              {{ p.avatar || '💀' }}
            </span>
            <span>{{ p.name }}</span>
            <span class="roast-tv-chip-status">
              {{ p.hasVoted ? '✅ GŁOS' : '🤔 MYŚLI…' }}
            </span>
          </div>
        </div>
      </template>

      <!-- REVEAL -->
      <template v-else-if="phase === 'reveal'">
        <div v-if="fooledByBotNames.length" class="roast-tv-fooled-banner">
          <span>🤖 JANUSZ BOT WKRĘCIŁ:</span>
          <span>{{ fooledByBotNames.join(', ') }}</span>
          <span>🤡</span>
        </div>

        <div class="tv-options-grid roast-tv-reveal-grid">
          <article
            v-for="(ans, idx) in answers"
            :key="ans.id"
            class="tv-option-card roast-tv-reveal-card"
            :class="{ 'is-bot': ans.isBot, 'is-gold': isLeader(ans) }"
            :style="{ animationDelay: (idx * 70) + 'ms' }"
          >
            <div class="roast-tv-reveal-top">
              <span v-if="ans.isBot" class="roast-tv-author-pill is-bot">
                🤖 JANUSZ BOT
              </span>
              <span v-else class="roast-tv-author-pill">
                <span
                  :style="{
                    width: '10px',
                    height: '10px',
                    borderRadius: '999px',
                    background: getAuthorColor(ans),
                    display: 'inline-block'
                  }"
                ></span>
                {{ ans.authorName }}
              </span>

              <div style="display:flex; gap:6px; flex-wrap:wrap;">
                <span v-if="isLeader(ans)" class="roast-tv-leader-pill">👑 LIDER</span>
                <span v-if="ans.goldenTongue" class="roast-tv-tongue-pill">
                  ✨ Złoty Język +{{ ans.bonusPoints }}
                </span>
              </div>
            </div>

            <div class="roast-tv-answer-text">„{{ ans.text }}”</div>

            <div v-if="ans.isBot" class="roast-tv-bot-fooled">
              <template v-if="getBotFooledNames(ans).length">
                🤡 Nabrał: {{ getBotFooledNames(ans).join(', ') }}!
              </template>
              <template v-else>
                Tym razem nikt nie łyknął przynęty bota.
              </template>
            </div>

            <div class="roast-tv-votes-block">
              <div v-if="ans.goldVoterNames && ans.goldVoterNames.length" class="roast-tv-voter-row">
                <span>🥇</span>
                <span
                  v-for="(voter, vi) in ans.goldVoterNames"
                  :key="'g-' + vi"
                  class="roast-tv-voter-chip is-gold"
                >
                  {{ voter }}
                </span>
              </div>
              <div v-if="ans.silverVoterNames && ans.silverVoterNames.length" class="roast-tv-voter-row">
                <span>🥈</span>
                <span
                  v-for="(voter, vi) in ans.silverVoterNames"
                  :key="'s-' + vi"
                  class="roast-tv-voter-chip is-silver"
                >
                  {{ voter }}
                </span>
              </div>
              <div
                v-if="(!ans.goldVoterNames || !ans.goldVoterNames.length) && (!ans.silverVoterNames || !ans.silverVoterNames.length)"
                style="color: var(--p-muted); font-size: 0.84rem;"
              >
                Zero głosów — kompletna cisza na sali.
              </div>
            </div>

            <div class="roast-tv-points-row">
              <span style="color: var(--p-muted); font-size: 0.82rem; font-weight: 800;">
                {{ ans.goldVotes || 0 }}× 🥇 · {{ ans.silverVotes || 0 }}× 🥈
              </span>
              <span class="roast-tv-pts" :class="{ 'is-zero': !(ans.pointsEarned > 0) }">
                {{ ans.pointsEarned > 0 ? '+' + ans.pointsEarned : '0' }} pkt
              </span>
            </div>
          </article>
        </div>

        <div class="roast-tv-standings">
          <div
            v-for="p in sortedStandings"
            :key="p.id"
            class="roast-tv-score-pill"
          >
            <span>{{ p.avatar || '💀' }}</span>
            <span>{{ p.name }}</span>
            <span class="roast-tv-score-num">{{ p.score || 0 }}</span>
          </div>
          <div v-if="botEnabled" class="roast-tv-score-pill is-bot">
            <span>🤖</span>
            <span>Janusz Bot</span>
            <span class="roast-tv-score-num">{{ botScore }}</span>
          </div>
        </div>
      </template>

      <!-- FINISHED FALLBACK -->
      <div v-else class="roast-tv-writing-center">
        <div class="roast-tv-status-line">
          Trybunał Chamstwa zakończył obrady — zaraz wchodzi podium!
        </div>
        <div class="roast-tv-standings">
          <div
            v-for="p in sortedStandings"
            :key="p.id"
            class="roast-tv-score-pill"
          >
            <span>{{ p.avatar || '💀' }}</span>
            <span>{{ p.name }}</span>
            <span class="roast-tv-score-num">{{ p.score || 0 }} pkt</span>
          </div>
          <div v-if="botEnabled" class="roast-tv-score-pill is-bot">
            <span>🤖</span>
            <span>Janusz Bot</span>
            <span class="roast-tv-score-num">{{ botScore }} pkt</span>
          </div>
        </div>
      </div>
    </section>
  `,
};
