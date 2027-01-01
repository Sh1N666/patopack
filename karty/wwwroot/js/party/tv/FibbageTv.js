import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const STYLE_ID = 'fibbage-tv-styles';

const CATEGORY_LABELS = {
  biznes: 'BIZNES',
  historia: 'HISTORIA',
  jedzenie: 'JEDZENIE',
  kolej: 'KOLEJ',
  kryminal: 'KRYMINAŁ',
  media: 'MEDIA',
  nauka: 'NAUKA',
  polska: 'POLSKA',
  popkultura: 'POPKULTURA',
  prawo: 'PRAWO',
  prl: 'PRL',
  przekret: 'PRZEKRĘT',
  sport: 'SPORT',
  swiat: 'ŚWIAT',
  zbrodnia: 'ZBRODNIA',
};

const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'];

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .fib-tv-stage {
      background:
        radial-gradient(ellipse 900px 420px at 12% 0%, rgba(236, 72, 153, 0.14), transparent 62%),
        radial-gradient(ellipse 840px 420px at 88% 100%, rgba(6, 182, 212, 0.14), transparent 60%),
        rgba(15, 17, 26, 0.94);
    }

    .fib-tv-meta-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .fib-tv-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 14px;
      border-radius: 999px;
      font-size: 0.9rem;
      font-weight: 900;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: var(--p-ink);
    }

    .fib-tv-badge-brand {
      background: linear-gradient(135deg, rgba(236, 72, 153, 0.25), rgba(168, 85, 247, 0.25));
      border-color: rgba(236, 72, 153, 0.55);
      color: #fbcfe8;
    }

    .fib-tv-badge-cat {
      background: rgba(6, 182, 212, 0.18);
      border-color: rgba(6, 182, 212, 0.48);
      color: #67e8f9;
    }

    .fib-tv-badge-mult {
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.28), rgba(236, 72, 153, 0.34));
      border-color: var(--p-gold);
      color: var(--p-gold);
      box-shadow: 0 0 22px rgba(250, 204, 21, 0.35);
      animation: fibTvPulseMult 0.9s ease-in-out infinite alternate;
    }

    .fib-tv-badge-phase {
      background: rgba(168, 85, 247, 0.18);
      border-color: rgba(168, 85, 247, 0.45);
      color: #e9d5ff;
    }

    @keyframes fibTvPulseMult {
      from { transform: scale(1); filter: brightness(1); }
      to { transform: scale(1.05); filter: brightness(1.18); }
    }

    .fib-tv-prompt {
      position: relative;
      border-color: rgba(236, 72, 153, 0.28);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.08);
    }

    .fib-tv-blank-truth {
      border-bottom-color: var(--p-lime);
      color: #bef264;
      text-shadow: 0 0 18px rgba(132, 204, 22, 0.55);
      animation: fibTvRevealPop 0.48s cubic-bezier(0.2, 1.35, 0.35, 1) both;
    }

    .fib-tv-subline {
      text-align: center;
      color: var(--p-muted);
      font-size: clamp(1.02rem, 1.45vw, 1.35rem);
      font-weight: 700;
    }

    .fib-tv-subline strong {
      color: var(--p-ink);
    }

    .fib-tv-writing-zone {
      flex: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 24px;
      padding: 18px 12px;
    }

    .fib-tv-counter-ring {
      display: inline-flex;
      align-items: baseline;
      gap: 10px;
      padding: 14px 28px;
      border-radius: 20px;
      background: rgba(6, 182, 212, 0.12);
      border: 2px solid rgba(6, 182, 212, 0.45);
      box-shadow: 0 0 28px rgba(6, 182, 212, 0.18);
      font-family: var(--font-mono);
    }

    .fib-tv-counter-num {
      font-size: clamp(2rem, 3.5vw, 3rem);
      font-weight: 900;
      color: #67e8f9;
      line-height: 1;
    }

    .fib-tv-counter-label {
      font-family: var(--font-sans);
      font-size: 1.05rem;
      font-weight: 800;
      color: var(--p-muted);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }

    .fib-tv-chip {
      transition: transform 0.18s ease, border-color 0.2s ease, background 0.2s ease;
    }

    .fib-tv-chip.is-ready {
      box-shadow: 0 0 20px rgba(132, 204, 22, 0.28);
      transform: translateY(-2px);
    }

    .fib-tv-chip.is-offline {
      opacity: 0.45;
      border-style: dashed;
    }

    .fib-tv-avatar {
      font-size: 1.45rem;
      line-height: 1;
    }

    .fib-tv-chip-status {
      font-size: 1.1rem;
    }

    .fib-tv-options-grid {
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 16px;
    }

    .fib-tv-option {
      justify-content: space-between;
      align-items: center;
      min-height: 132px;
      padding: 20px 20px 18px;
      border-width: 2.5px;
      transition: transform 0.2s ease, box-shadow 0.2s ease;
      background: linear-gradient(155deg, rgba(30, 34, 52, 0.92), rgba(16, 18, 28, 0.92));
    }

    .fib-tv-option-vote {
      animation: fibTvCardIn 0.35s ease both;
    }

    .fib-tv-option-reveal {
      animation: fibTvRevealPop 0.46s cubic-bezier(0.2, 1.15, 0.35, 1) both;
    }

    .fib-tv-option.is-truth {
      background: linear-gradient(155deg, rgba(132, 204, 22, 0.26), rgba(18, 30, 14, 0.94));
      box-shadow: 0 0 36px rgba(132, 204, 22, 0.42), inset 0 0 0 1px rgba(190, 242, 100, 0.35);
      transform: scale(1.02);
      z-index: 2;
    }

    .fib-tv-option.is-bot {
      background: linear-gradient(155deg, rgba(245, 158, 11, 0.22), rgba(32, 22, 10, 0.94));
      box-shadow: 0 0 26px rgba(245, 158, 11, 0.25);
    }

    .fib-tv-option.is-player-lie {
      background: linear-gradient(155deg, rgba(236, 72, 153, 0.16), rgba(20, 18, 30, 0.94));
      border-color: rgba(236, 72, 153, 0.5);
    }

    .fib-tv-opt-top {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }

    .fib-tv-letter {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 1rem;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: var(--p-gold);
      flex-shrink: 0;
    }

    .fib-tv-opt-tag {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 12px;
      border-radius: 999px;
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }

    .fib-tv-tag-truth {
      background: var(--p-lime);
      color: #0b1407;
    }

    .fib-tv-tag-bot {
      background: var(--p-amber);
      color: #161005;
    }

    .fib-tv-tag-author {
      background: rgba(236, 72, 153, 0.28);
      border: 1px solid rgba(236, 72, 153, 0.65);
      color: #fbcfe8;
    }

    .fib-tv-tag-funny {
      background: rgba(250, 204, 21, 0.24);
      border: 1px solid rgba(250, 204, 21, 0.7);
      color: var(--p-gold);
    }

    .fib-tv-opt-text {
      font-size: clamp(1.25rem, 1.95vw, 1.75rem);
      font-weight: 900;
      line-height: 1.22;
      word-break: break-word;
      margin: 4px 0;
    }

    .fib-tv-opt-foot {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      font-size: 0.88rem;
      font-weight: 700;
    }

    .fib-tv-fooled-list {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
    }

    .fib-tv-fooled-pill {
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 800;
      background: rgba(239, 68, 68, 0.2);
      border: 1px solid rgba(239, 68, 68, 0.5);
      color: #fecaca;
    }

    .fib-tv-note-muted {
      color: var(--p-muted);
      font-size: 0.84rem;
      font-weight: 700;
    }

    .fib-tv-note-truth {
      color: #bef264;
      font-size: 0.9rem;
      font-weight: 800;
    }

    .fib-tv-note-bot {
      color: #fcd34d;
      font-size: 0.88rem;
      font-weight: 800;
    }

    .fib-tv-fact-box {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 16px 20px;
      border-radius: 18px;
      background: rgba(6, 182, 212, 0.12);
      border: 1.5px solid rgba(6, 182, 212, 0.42);
      font-size: clamp(1rem, 1.35vw, 1.24rem);
      line-height: 1.4;
    }

    .fib-tv-fact-label {
      flex-shrink: 0;
      padding: 4px 10px;
      border-radius: 8px;
      background: var(--p-cyan);
      color: #06131a;
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-top: 2px;
    }

    .fib-tv-results-grid {
      display: grid;
      grid-template-columns: 1.35fr 1fr;
      gap: 16px;
      align-items: start;
    }

    .fib-tv-panel {
      padding: 16px 18px;
      border-radius: 18px;
      background: rgba(10, 12, 20, 0.65);
      border: 1px solid rgba(255, 255, 255, 0.12);
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .fib-tv-panel-title {
      font-size: 0.88rem;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--p-gold);
      margin: 0;
    }

    .fib-tv-delta-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.96rem;
    }

    .fib-tv-delta-table td {
      padding: 8px 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      vertical-align: middle;
    }

    .fib-tv-delta-table tr:last-child td {
      border-bottom: none;
    }

    .fib-tv-delta-name {
      font-weight: 900;
      white-space: nowrap;
      padding-right: 12px !important;
    }

    .fib-tv-delta-reasons {
      color: var(--p-muted);
      font-size: 0.86rem;
      line-height: 1.35;
    }

    .fib-tv-delta-val {
      text-align: right;
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 1.08rem;
      white-space: nowrap;
    }

    .fib-tv-delta-val.is-pos { color: #a3e635; }
    .fib-tv-delta-val.is-neg { color: #f87171; }
    .fib-tv-delta-val.is-zero { color: var(--p-muted); }

    .fib-tv-lb-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 7px 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.08);
      font-weight: 800;
    }

    .fib-tv-lb-row.is-first {
      border-color: rgba(250, 204, 21, 0.55);
      background: rgba(250, 204, 21, 0.12);
    }

    .fib-tv-lb-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .fib-tv-lb-rank {
      font-family: var(--font-mono);
      font-weight: 900;
      color: var(--p-gold);
      min-width: 24px;
    }

    .fib-tv-lb-score {
      font-family: var(--font-mono);
      font-weight: 900;
      color: #67e8f9;
      white-space: nowrap;
    }

    .fib-tv-footer {
      margin-top: auto;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 12px;
      padding-top: 6px;
    }

    .fib-tv-host-btn {
      padding: 12px 22px;
      border-radius: 14px;
      font-size: 1rem;
      font-weight: 900;
      cursor: pointer;
    }

    @keyframes fibTvRevealPop {
      0% { opacity: 0; transform: translateY(16px) scale(0.95); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }

    @keyframes fibTvCardIn {
      0% { opacity: 0; transform: translateY(10px); }
      100% { opacity: 1; transform: translateY(0); }
    }

    @media (max-width: 1020px) {
      .fib-tv-results-grid {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

export default {
  name: 'FibbageTv',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    ensureStyles();

    const maxTimer = ref(45);
    const hostBusy = ref(false);
    let busyTimer = null;

    const phase = computed(() => String(props.game?.phase || 'idle'));
    const round = computed(() => Number(props.game?.round || 1));
    const totalRounds = computed(() => Number(props.game?.totalRounds || 5));
    const multiplier = computed(() => Number(props.game?.multiplier || 1));
    const timerRemaining = computed(() => Math.max(0, Number(props.game?.timerRemaining || 0)));
    const categoryLabel = computed(() => {
      const raw = String(props.game?.category || '').trim().toLowerCase();
      if (!raw) return 'CIEKAWOSTKA';
      return CATEGORY_LABELS[raw] || raw.toUpperCase();
    });

    const isReveal = computed(() => phase.value === 'reveal' || phase.value === 'finished');
    const isUrgent = computed(() => !isReveal.value && timerRemaining.value > 0 && timerRemaining.value <= 5);

    const players = computed(() => (Array.isArray(props.game?.players) ? props.game.players : []));
    const submittedIds = computed(() => new Set(Array.isArray(props.game?.submittedPlayerIds) ? props.game.submittedPlayerIds : []));
    const votedIds = computed(() => new Set(Array.isArray(props.game?.votedPlayerIds) ? props.game.votedPlayerIds : []));

    const submittedCount = computed(() =>
      players.value.filter((p) => submittedIds.value.has(p.id) || p.hasSubmitted).length,
    );
    const votedCount = computed(() =>
      players.value.filter((p) => votedIds.value.has(p.id) || p.hasVoted).length,
    );

    const options = computed(() => (Array.isArray(props.game?.options) ? props.game.options : []));
    const truthText = computed(() => String(props.game?.truthText || ''));
    const factNote = computed(() => String(props.game?.factNote || ''));
    const roundDeltas = computed(() => (Array.isArray(props.game?.roundDeltas) ? props.game.roundDeltas : []));
    const leaderboard = computed(() => (Array.isArray(props.game?.leaderboard) ? props.game.leaderboard : []));

    const promptSegments = computed(() => {
      const raw = String(props.game?.prompt || '');
      if (!raw) return [];
      const parts = raw.split(/(____+)/g);
      return parts
        .filter((part) => part.length > 0)
        .map((part) => ({
          isBlank: /^____+$/.test(part),
          text: part,
        }));
    });

    const phaseLabel = computed(() => {
      switch (phase.value) {
        case 'writing': return 'Wrzucanie ściem';
        case 'voting': return 'Głosowanie';
        case 'reveal': return 'Odsłonięcie prawdy';
        case 'finished': return 'Koniec rundy finałowej';
        default: return 'Rozgrzewka…';
      }
    });

    const timerPercent = computed(() => {
      const max = Math.max(1, maxTimer.value);
      return Math.max(0, Math.min(100, (timerRemaining.value / max) * 100));
    });

    const truthPointsLabel = computed(() => `+${1000 * multiplier.value} pkt`);
    const decoyPenaltyLabel = computed(() => `-${200 * multiplier.value} pkt`);
    const funnyBonusLabel = computed(() => `+${300 * multiplier.value} pkt`);

    function defaultDurationFor(p) {
      if (p === 'writing') return 45;
      if (p === 'voting') return 30;
      if (p === 'reveal') return 14;
      return 1;
    }

    watch(
      () => `${round.value}|${phase.value}`,
      () => {
        const cur = timerRemaining.value;
        maxTimer.value = Math.max(cur, defaultDurationFor(phase.value));
      },
      { immediate: true },
    );

    watch(timerRemaining, (val, prev) => {
      if (val > maxTimer.value) {
        maxTimer.value = val;
      }
      if (
        prev !== undefined &&
        val !== prev &&
        val > 0 &&
        val <= 5 &&
        (phase.value === 'writing' || phase.value === 'voting')
      ) {
        playSfx('countdown');
      }
    });

    watch(submittedCount, (val, prev) => {
      if (phase.value === 'writing' && prev !== undefined && val > prev) {
        playSfx('submit');
      }
    });

    watch(votedCount, (val, prev) => {
      if (phase.value === 'voting' && prev !== undefined && val > prev) {
        playSfx('submit');
      }
    });

    function letterAt(index) {
      return OPTION_LETTERS[index] || String(index + 1);
    }

    function isPlayerReady(p) {
      if (phase.value === 'writing') {
        return submittedIds.value.has(p.id) || Boolean(p.hasSubmitted);
      }
      if (phase.value === 'voting') {
        return votedIds.value.has(p.id) || Boolean(p.hasVoted);
      }
      return false;
    }

    function formatDelta(delta) {
      const num = Number(delta || 0);
      if (num > 0) return `+${num}`;
      return String(num);
    }

    function deltaClass(delta) {
      const num = Number(delta || 0);
      if (num > 0) return 'is-pos';
      if (num < 0) return 'is-neg';
      return 'is-zero';
    }

    function triggerHostAction(action) {
      if (hostBusy.value) return;
      hostBusy.value = true;
      playSfx('click');
      sendGameAction(action, {});
      if (busyTimer !== null) window.clearTimeout(busyTimer);
      busyTimer = window.setTimeout(() => {
        hostBusy.value = false;
      }, 450);
    }

    onBeforeUnmount(() => {
      if (busyTimer !== null) window.clearTimeout(busyTimer);
    });

    return {
      phase,
      round,
      totalRounds,
      multiplier,
      timerRemaining,
      categoryLabel,
      isReveal,
      isUrgent,
      players,
      submittedCount,
      votedCount,
      options,
      truthText,
      factNote,
      roundDeltas,
      leaderboard,
      promptSegments,
      phaseLabel,
      timerPercent,
      truthPointsLabel,
      decoyPenaltyLabel,
      funnyBonusLabel,
      hostBusy,
      letterAt,
      isPlayerReady,
      formatDelta,
      deltaClass,
      triggerHostAction,
    };
  },
  template: `
    <section class="tv-stage fib-tv-stage" aria-live="polite">
      <header class="tv-stage-head">
        <div class="fib-tv-meta-row">
          <span class="fib-tv-badge fib-tv-badge-brand">🤥 ŚCIEMA TOTALNA</span>
          <span class="fib-tv-badge">RUNDA {{ round }}/{{ totalRounds }}</span>
          <span v-if="multiplier > 1" class="fib-tv-badge fib-tv-badge-mult">
            🔥 {{ multiplier }}× FINAŁ!
          </span>
          <span class="fib-tv-badge fib-tv-badge-cat">{{ categoryLabel }}</span>
          <span class="fib-tv-badge fib-tv-badge-phase">{{ phaseLabel }}</span>
        </div>

        <div
          v-if="phase !== 'finished' && phase !== 'idle'"
          class="tv-timer-pill"
          :class="{ 'is-urgent': isUrgent }"
        >
          ⏱ {{ timerRemaining }}s
        </div>
      </header>

      <div v-if="phase !== 'finished' && phase !== 'idle'" class="tv-timer-bar" aria-hidden="true">
        <div class="tv-timer-fill" :style="{ width: timerPercent + '%' }"></div>
      </div>

      <div v-if="phase === 'idle'" class="fib-tv-writing-zone">
        <div class="tv-prompt-box fib-tv-prompt">
          Ładowanie pierwszej bezczelnej ściemy…
        </div>
      </div>

      <template v-else>
        <div class="tv-prompt-box fib-tv-prompt">
          <template v-for="(seg, idx) in promptSegments" :key="idx">
            <span v-if="seg.isBlank && isReveal && truthText" class="tv-blank fib-tv-blank-truth">
              {{ truthText }}
            </span>
            <span v-else-if="seg.isBlank" class="tv-blank">…</span>
            <span v-else>{{ seg.text }}</span>
          </template>
        </div>

        <!-- WRITING PHASE -->
        <div v-if="phase === 'writing'" class="fib-tv-writing-zone">
          <div class="fib-tv-subline">
            Łapcie telefony i wrzućcie ściemę tak dobrą, żeby reszta łyknęła ją bez popitki.
          </div>

          <div class="fib-tv-counter-ring">
            <span class="fib-tv-counter-num">{{ submittedCount }}/{{ players.length }}</span>
            <span class="fib-tv-counter-label">ściem w puli</span>
          </div>

          <div class="tv-players-strip">
            <div
              v-for="p in players"
              :key="p.id"
              class="tv-player-chip fib-tv-chip"
              :class="{ 'is-ready': isPlayerReady(p), 'is-offline': !p.isConnected }"
              :style="!isPlayerReady(p) && p.color ? { borderColor: p.color + '66' } : null"
            >
              <span class="fib-tv-avatar">{{ p.avatar || '💀' }}</span>
              <span>{{ p.name }}</span>
              <span class="fib-tv-chip-status">
                {{ isPlayerReady(p) ? '✅' : (p.isConnected ? '✍️' : '💤') }}
              </span>
            </div>
          </div>
        </div>

        <!-- VOTING PHASE -->
        <template v-else-if="phase === 'voting'">
          <div class="fib-tv-subline">
            Znajdźcie <strong>prawdę</strong> (reszta to Wasze ściemy i zmyłki systemu) + opcjonalnie wskażcie <strong>😂 najśmieszniejszą</strong>.
          </div>

          <div v-if="options.length > 0" class="tv-options-grid fib-tv-options-grid">
            <div
              v-for="(opt, idx) in options"
              :key="opt.id"
              class="tv-option-card fib-tv-option fib-tv-option-vote"
              :style="{ animationDelay: (idx * 60) + 'ms' }"
            >
              <div class="fib-tv-opt-top">
                <span class="fib-tv-letter">{{ letterAt(idx) }}</span>
              </div>
              <div class="fib-tv-opt-text">{{ opt.text }}</div>
              <div class="fib-tv-opt-foot"></div>
            </div>
          </div>
          <div v-else class="fib-tv-subline">Mieszanie opcji na ekranie…</div>

          <div class="fib-tv-subline">
            Zagłosowało: <strong>{{ votedCount }}/{{ players.length }}</strong>
          </div>

          <div class="tv-players-strip">
            <div
              v-for="p in players"
              :key="p.id"
              class="tv-player-chip fib-tv-chip"
              :class="{ 'is-ready': isPlayerReady(p), 'is-offline': !p.isConnected }"
              :style="!isPlayerReady(p) && p.color ? { borderColor: p.color + '66' } : null"
            >
              <span class="fib-tv-avatar">{{ p.avatar || '💀' }}</span>
              <span>{{ p.name }}</span>
              <span class="fib-tv-chip-status">
                {{ isPlayerReady(p) ? '✅' : (p.isConnected ? '🤔' : '💤') }}
              </span>
            </div>
          </div>
        </template>

        <!-- REVEAL / FINISHED PHASE -->
        <template v-else-if="isReveal">
          <div class="tv-options-grid fib-tv-options-grid">
            <div
              v-for="(opt, idx) in options"
              :key="opt.id"
              class="tv-option-card fib-tv-option fib-tv-option-reveal"
              :class="{
                'is-truth': opt.isTruth,
                'is-bot': opt.isDecoy && !opt.isTruth,
                'is-player-lie': !opt.isTruth && !opt.isDecoy,
              }"
              :style="{ animationDelay: (idx * 110) + 'ms' }"
            >
              <div class="fib-tv-opt-top">
                <span class="fib-tv-letter">{{ letterAt(idx) }}</span>

                <span v-if="opt.isTruth" class="fib-tv-opt-tag fib-tv-tag-truth">
                  ✅ PRAWDA
                </span>
                <span v-else-if="opt.isDecoy" class="fib-tv-opt-tag fib-tv-tag-bot">
                  🤖 ZMYŁKA SYSTEMU
                </span>
                <span v-else class="fib-tv-opt-tag fib-tv-tag-author">
                  ✍️ {{ opt.authorName || 'Bajerant' }}
                </span>

                <span v-if="opt.funnyVoteCount > 0" class="fib-tv-opt-tag fib-tv-tag-funny">
                  😂 ×{{ opt.funnyVoteCount }}
                </span>
              </div>

              <div class="fib-tv-opt-text">{{ opt.text }}</div>

              <div class="fib-tv-opt-foot">
                <span v-if="opt.isTruth" class="fib-tv-note-truth">
                  {{ truthPointsLabel }} za trafienie prawdy
                </span>
                <span v-else-if="opt.isDecoy" class="fib-tv-note-bot">
                  Pułapka komputera ({{ decoyPenaltyLabel }})
                </span>
                <template v-else>
                  <div v-if="opt.fooledByNames && opt.fooledByNames.length > 0" class="fib-tv-fooled-list">
                    <span class="fib-tv-note-muted">🎣 Nabrali się:</span>
                    <span
                      v-for="(fooled, fi) in opt.fooledByNames"
                      :key="fi"
                      class="fib-tv-fooled-pill"
                    >
                      {{ fooled }}
                    </span>
                  </div>
                  <span v-else class="fib-tv-note-muted">
                    Nikt nie łyknął tej ściemy.
                  </span>
                  <span v-if="opt.funnyVoteCount > 0" class="fib-tv-note-muted">
                    Bonus za śmiech: {{ funnyBonusLabel }} / głos
                  </span>
                </template>
              </div>
            </div>
          </div>

          <div v-if="factNote" class="fib-tv-fact-box">
            <span class="fib-tv-fact-label">Fakt</span>
            <span>{{ factNote }}</span>
          </div>

          <div class="fib-tv-results-grid">
            <div class="fib-tv-panel">
              <h3 class="fib-tv-panel-title">📊 Bilans rundy {{ round }}</h3>
              <table v-if="roundDeltas.length > 0" class="fib-tv-delta-table">
                <tbody>
                  <tr v-for="entry in roundDeltas" :key="entry.playerId">
                    <td class="fib-tv-delta-name">{{ entry.playerName }}</td>
                    <td class="fib-tv-delta-reasons">
                      <span v-if="entry.reasons && entry.reasons.length > 0">
                        {{ entry.reasons.join(' · ') }}
                      </span>
                      <span v-else>Puste przeloty w tej rundzie.</span>
                    </td>
                    <td class="fib-tv-delta-val" :class="deltaClass(entry.delta)">
                      {{ formatDelta(entry.delta) }}
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-else class="fib-tv-note-muted">Brak zmian punktów.</div>
            </div>

            <div class="fib-tv-panel">
              <h3 class="fib-tv-panel-title">🏆 Tabela ogólna</h3>
              <div
                v-for="row in leaderboard"
                :key="row.playerId"
                class="fib-tv-lb-row"
                :class="{ 'is-first': row.rank === 1 }"
              >
                <div class="fib-tv-lb-left">
                  <span class="fib-tv-lb-rank">{{ row.rank }}.</span>
                  <span class="fib-tv-avatar">{{ row.avatar || '💀' }}</span>
                  <span>{{ row.playerName }}</span>
                </div>
                <span class="fib-tv-lb-score">{{ row.score }} pkt</span>
              </div>
            </div>
          </div>
        </template>

        <!-- HOST CONTROLS -->
        <footer class="fib-tv-footer" v-if="phase !== 'finished'">
          <button
            v-if="phase === 'writing' || phase === 'voting'"
            type="button"
            class="btn btn-secondary fib-tv-host-btn"
            :disabled="hostBusy"
            @click="triggerHostAction('skip_timer')"
          >
            ⏭️ Pomiń czas
          </button>
          <button
            v-else-if="phase === 'reveal'"
            type="button"
            class="btn btn-neon fib-tv-host-btn"
            :disabled="hostBusy"
            @click="triggerHostAction('next')"
          >
            {{ round >= totalRounds ? '🏁 Zobacz podium' : '➡️ Następna runda' }}
          </button>
        </footer>
      </template>
    </section>
  `,
};
