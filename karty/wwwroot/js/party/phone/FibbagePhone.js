import { ref, computed, watch, onBeforeUnmount } from 'vue';
import { partyStore, sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const STYLE_ID = 'fibbage-phone-styles';
const MAX_LIE_LEN = 80;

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
    .fib-ph-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
      width: 100%;
    }

    .fib-ph-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }

    .fib-ph-pills {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .fib-ph-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.75rem;
      font-weight: 900;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      background: rgba(255, 255, 255, 0.07);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: var(--p-ink);
    }

    .fib-ph-pill-cat {
      background: rgba(6, 182, 212, 0.18);
      border-color: rgba(6, 182, 212, 0.45);
      color: #67e8f9;
    }

    .fib-ph-pill-mult {
      background: rgba(250, 204, 21, 0.2);
      border-color: var(--p-gold);
      color: var(--p-gold);
    }

    .fib-ph-score {
      font-family: var(--font-mono);
      font-size: 0.85rem;
      font-weight: 900;
      color: #67e8f9;
    }

    .fib-ph-timer {
      font-size: 0.95rem;
      padding: 4px 10px;
      border-radius: 10px;
    }

    .fib-ph-prompt {
      margin: 0;
      font-size: 1rem;
      font-weight: 800;
      line-height: 1.38;
      color: var(--p-ink);
    }

    .fib-ph-blank {
      display: inline-block;
      padding: 0 8px;
      border-bottom: 3px solid var(--p-gold);
      color: var(--p-gold);
      font-weight: 900;
    }

    .fib-ph-blank.is-truth {
      border-bottom-color: var(--p-lime);
      color: #bef264;
    }

    .fib-ph-label {
      margin: 0;
      font-size: 0.98rem;
      font-weight: 900;
      color: #fbcfe8;
    }

    .fib-ph-hint {
      margin: 0;
      font-size: 0.84rem;
      color: var(--p-muted);
      line-height: 1.35;
    }

    .fib-ph-input {
      min-height: 92px;
      font-size: 1.08rem;
      font-weight: 700;
      resize: none;
      line-height: 1.35;
      border-radius: 14px;
    }

    .fib-ph-input-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.8rem;
      font-weight: 800;
    }

    .fib-ph-counter {
      font-family: var(--font-mono);
      color: var(--p-muted);
    }

    .fib-ph-counter.is-warn { color: var(--p-amber); }
    .fib-ph-counter.is-full { color: #f87171; }

    .fib-ph-error {
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(239, 68, 68, 0.16);
      border: 1px solid rgba(239, 68, 68, 0.5);
      color: #fecaca;
      font-size: 0.86rem;
      font-weight: 800;
    }

    .fib-ph-wait-box {
      align-items: center;
      text-align: center;
      padding: 22px 16px;
      border-color: rgba(132, 204, 22, 0.45);
      background: linear-gradient(160deg, rgba(24, 34, 22, 0.92), rgba(16, 18, 28, 0.94));
    }

    .fib-ph-wait-emoji {
      font-size: 2.3rem;
      line-height: 1;
    }

    .fib-ph-wait-title {
      margin: 0;
      font-size: 1.18rem;
      font-weight: 900;
      color: #bef264;
    }

    .fib-ph-quote {
      width: 100%;
      padding: 12px 14px;
      border-radius: 14px;
      background: rgba(0, 0, 0, 0.35);
      border: 1px dashed rgba(255, 255, 255, 0.24);
      font-size: 1.05rem;
      font-weight: 800;
      word-break: break-word;
    }

    .fib-ph-opt-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }

    .fib-ph-opt-row {
      display: flex;
      align-items: stretch;
      gap: 8px;
    }

    .fib-ph-opt-main {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      padding: 12px 13px;
      line-height: 1.28;
      transition: transform 0.08s ease, border-color 0.14s ease, background 0.14s ease;
    }

    .fib-ph-opt-main.is-selected {
      box-shadow: 0 0 18px rgba(6, 182, 212, 0.28);
    }

    .fib-ph-letter {
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-family: var(--font-mono);
      font-size: 0.88rem;
      font-weight: 900;
      background: rgba(255, 255, 255, 0.08);
      color: var(--p-gold);
      flex-shrink: 0;
    }

    .fib-ph-opt-body {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
      flex: 1;
    }

    .fib-ph-opt-text {
      word-break: break-word;
      font-size: 0.98rem;
    }

    .fib-ph-opt-tag {
      font-size: 0.7rem;
      font-weight: 900;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #67e8f9;
    }

    .fib-ph-opt-tag.is-mine-tag {
      color: var(--p-amber);
    }

    .fib-ph-funny-btn {
      width: 64px;
      flex-shrink: 0;
      padding: 6px 4px;
      border-radius: 16px;
      border: 2px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.05);
      color: var(--p-muted);
      font-size: 0.65rem;
      font-weight: 900;
      letter-spacing: 0.03em;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      cursor: pointer;
      transition: transform 0.08s ease, border-color 0.14s ease, background 0.14s ease;
    }

    .fib-ph-funny-btn span:first-child {
      font-size: 1.35rem;
      line-height: 1;
    }

    .fib-ph-funny-btn.is-active {
      border-color: var(--p-gold);
      background: rgba(250, 204, 21, 0.24);
      color: var(--p-gold);
      box-shadow: 0 0 16px rgba(250, 204, 21, 0.28);
    }

    .fib-ph-funny-btn:disabled {
      opacity: 0.28;
      cursor: not-allowed;
    }

    .fib-ph-summary {
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.84rem;
      font-weight: 700;
    }

    .fib-ph-summary-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .fib-ph-delta-card {
      text-align: center;
      align-items: center;
      border-width: 2px;
    }

    .fib-ph-delta-card.is-pos {
      border-color: var(--p-lime);
      background: linear-gradient(160deg, rgba(132, 204, 22, 0.22), rgba(14, 18, 22, 0.95));
    }

    .fib-ph-delta-card.is-neg {
      border-color: var(--p-red);
      background: linear-gradient(160deg, rgba(239, 68, 68, 0.22), rgba(18, 14, 20, 0.95));
    }

    .fib-ph-delta-num {
      font-family: var(--font-mono);
      font-size: 2.2rem;
      font-weight: 900;
      line-height: 1.05;
    }

    .fib-ph-delta-num.is-pos { color: #bef264; }
    .fib-ph-delta-num.is-neg { color: #fca5a5; }
    .fib-ph-delta-num.is-zero { color: var(--p-muted); }

    .fib-ph-reasons {
      width: 100%;
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 5px;
      font-size: 0.88rem;
      font-weight: 700;
    }

    .fib-ph-reason-item {
      padding: 6px 10px;
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.28);
    }

    .fib-ph-truth-box {
      width: 100%;
      border-color: rgba(132, 204, 22, 0.55);
      background: rgba(132, 204, 22, 0.14);
    }

    .fib-ph-truth-label {
      font-size: 0.74rem;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #bef264;
    }

    .fib-ph-truth-val {
      font-size: 1.2rem;
      font-weight: 900;
      color: #fff;
    }

    .fib-ph-total-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      width: 100%;
      font-weight: 900;
      font-size: 0.96rem;
    }

    .fib-ph-progress-chips {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 6px;
    }

    .fib-ph-mini-chip {
      padding: 4px 9px;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 800;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
    }

    .fib-ph-mini-chip.is-ready {
      border-color: var(--p-lime);
      background: rgba(132, 204, 22, 0.18);
      color: #bef264;
    }
  `;
  document.head.appendChild(style);
}

export default {
  name: 'FibbagePhone',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    ensureStyles();

    const lieText = ref('');
    const selectedOptionId = ref('');
    const selectedFunnyId = ref('');
    const isSending = ref(false);
    const localError = ref('');
    let sendUnlockTimer = null;

    const phase = computed(() => String(props.game?.phase || 'idle'));
    const round = computed(() => Number(props.game?.round || 1));
    const totalRounds = computed(() => Number(props.game?.totalRounds || 5));
    const multiplier = computed(() => Number(props.game?.multiplier || 1));
    const timerRemaining = computed(() => Math.max(0, Number(props.game?.timerRemaining || 0)));
    const isUrgent = computed(() => (phase.value === 'writing' || phase.value === 'voting') && timerRemaining.value > 0 && timerRemaining.value <= 5);
    const isReveal = computed(() => phase.value === 'reveal' || phase.value === 'finished');

    const categoryLabel = computed(() => {
      const raw = String(props.game?.category || '').trim().toLowerCase();
      if (!raw) return 'CIEKAWOSTKA';
      return CATEGORY_LABELS[raw] || raw.toUpperCase();
    });

    const players = computed(() => (Array.isArray(props.game?.players) ? props.game.players : []));
    const submittedIds = computed(() => new Set(Array.isArray(props.game?.submittedPlayerIds) ? props.game.submittedPlayerIds : []));
    const votedIds = computed(() => new Set(Array.isArray(props.game?.votedPlayerIds) ? props.game.votedPlayerIds : []));
    const options = computed(() => (Array.isArray(props.game?.options) ? props.game.options : []));

    const hasSubmitted = computed(() => Boolean(props.game?.hasSubmitted));
    const hasVoted = computed(() => Boolean(props.game?.hasVoted));
    const mySubmission = computed(() => String(props.game?.mySubmission || ''));
    const myVoteOptionId = computed(() => String(props.game?.myVoteOptionId || ''));
    const myFunnyOptionId = computed(() => String(props.game?.myFunnyOptionId || ''));
    const myPlayerId = computed(() => String(props.game?.myPlayerId || ''));
    const myScore = computed(() => Number(props.game?.myScore || 0));
    const myLastDelta = computed(() => Number(props.game?.myLastDelta || 0));
    const myLastReasons = computed(() => (Array.isArray(props.game?.myLastReasons) ? props.game.myLastReasons : []));
    const truthText = computed(() => String(props.game?.truthText || ''));
    const factNote = computed(() => String(props.game?.factNote || ''));

    const myRank = computed(() => {
      const lb = Array.isArray(props.game?.leaderboard) ? props.game.leaderboard : [];
      const row = lb.find((item) => item.playerId === myPlayerId.value);
      return row ? row.rank : null;
    });

    const submittedCount = computed(() =>
      players.value.filter((p) => submittedIds.value.has(p.id) || p.hasSubmitted).length,
    );
    const votedCount = computed(() =>
      players.value.filter((p) => votedIds.value.has(p.id) || p.hasVoted).length,
    );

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

    const lieLen = computed(() => lieText.value.length);
    const canSubmitLie = computed(() => !isSending.value && lieText.value.trim().length > 0 && lieLen.value <= MAX_LIE_LEN);
    const canSubmitVote = computed(() => !isSending.value && Boolean(selectedOptionId.value));

    const selectedOptionText = computed(() => {
      const found = options.value.find((o) => o.id === selectedOptionId.value);
      return found ? found.text : '';
    });

    const selectedFunnyText = computed(() => {
      if (!selectedFunnyId.value) return '';
      const found = options.value.find((o) => o.id === selectedFunnyId.value);
      return found ? found.text : '';
    });

    const myVotedOptionText = computed(() => {
      const found = options.value.find((o) => o.id === myVoteOptionId.value);
      return found ? found.text : '';
    });

    const myFunnyVotedOptionText = computed(() => {
      if (!myFunnyOptionId.value) return '';
      const found = options.value.find((o) => o.id === myFunnyOptionId.value);
      return found ? found.text : '';
    });

    const myVoteOutcome = computed(() => {
      if (!isReveal.value || !myVoteOptionId.value) return '';
      const chosen = options.value.find((o) => o.id === myVoteOptionId.value);
      if (!chosen) return '';
      if (chosen.isTruth) return '✅ Trafiłeś w prawdę! Ładnie rozgryzione.';
      if (chosen.isDecoy) return '🎣 Łyknąłeś zmyłkę systemu. No cóż…';
      return `🤡 Nabrałeś się na ściemę: ${chosen.authorName || 'kogoś ze stołu'}.`;
    });

    const deltaClass = computed(() => {
      if (myLastDelta.value > 0) return 'is-pos';
      if (myLastDelta.value < 0) return 'is-neg';
      return 'is-zero';
    });

    const formattedDelta = computed(() => {
      if (myLastDelta.value > 0) return `+${myLastDelta.value} pkt`;
      return `${myLastDelta.value} pkt`;
    });

    function clearUnlockTimer() {
      if (sendUnlockTimer !== null) {
        window.clearTimeout(sendUnlockTimer);
        sendUnlockTimer = null;
      }
    }

    function armSendLock() {
      isSending.value = true;
      clearUnlockTimer();
      sendUnlockTimer = window.setTimeout(() => {
        isSending.value = false;
      }, 2500);
    }

    watch(
      () => `${round.value}|${phase.value}`,
      () => {
        lieText.value = '';
        selectedOptionId.value = '';
        selectedFunnyId.value = '';
        localError.value = '';
        isSending.value = false;
        clearUnlockTimer();
      },
    );

    watch([hasSubmitted, hasVoted], ([sub, vot]) => {
      if (sub || vot) {
        isSending.value = false;
        localError.value = '';
        clearUnlockTimer();
      }
    });

    watch(
      () => partyStore.error,
      (err) => {
        if (err && isSending.value) {
          localError.value = err;
          isSending.value = false;
          clearUnlockTimer();
          playSfx('buzzer');
        }
      },
    );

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

    function onLieInput() {
      if (localError.value) localError.value = '';
    }

    function onLieKeydown(ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        submitLie();
      }
    }

    function submitLie() {
      const cleaned = lieText.value.replace(/\s+/g, ' ').trim();
      if (!cleaned || isSending.value) return;
      if (cleaned.length > MAX_LIE_LEN) {
        localError.value = `Za długa ściema (maks. ${MAX_LIE_LEN} znaków).`;
        return;
      }
      localError.value = '';
      armSendLock();
      const ok = sendGameAction('submit_lie', { text: cleaned });
      if (ok) {
        playSfx('submit');
      } else {
        isSending.value = false;
        clearUnlockTimer();
      }
    }

    function selectMain(opt) {
      if (opt.isMine || isSending.value || hasVoted.value) return;
      selectedOptionId.value = opt.id;
      localError.value = '';
      playSfx('click');
    }

    function toggleFunny(opt) {
      if (opt.isMine || isSending.value || hasVoted.value) return;
      selectedFunnyId.value = selectedFunnyId.value === opt.id ? '' : opt.id;
      playSfx('click');
    }

    function submitVote() {
      if (!selectedOptionId.value || isSending.value) return;
      localError.value = '';
      armSendLock();
      const payload = {
        optionId: selectedOptionId.value,
        funnyOptionId: selectedFunnyId.value || null,
      };
      const ok = sendGameAction('vote', payload);
      if (ok) {
        playSfx('submit');
      } else {
        isSending.value = false;
        clearUnlockTimer();
      }
    }

    onBeforeUnmount(() => {
      clearUnlockTimer();
    });

    return {
      MAX_LIE_LEN,
      lieText,
      selectedOptionId,
      selectedFunnyId,
      isSending,
      localError,
      phase,
      round,
      totalRounds,
      multiplier,
      timerRemaining,
      isUrgent,
      isReveal,
      categoryLabel,
      players,
      options,
      hasSubmitted,
      hasVoted,
      mySubmission,
      myRank,
      myScore,
      myLastReasons,
      truthText,
      factNote,
      submittedCount,
      votedCount,
      promptSegments,
      lieLen,
      canSubmitLie,
      canSubmitVote,
      selectedOptionText,
      selectedFunnyText,
      myVotedOptionText,
      myFunnyVotedOptionText,
      myVoteOutcome,
      deltaClass,
      formattedDelta,
      letterAt,
      isPlayerReady,
      onLieInput,
      onLieKeydown,
      submitLie,
      selectMain,
      toggleFunny,
      submitVote,
    };
  },
  template: `
    <div class="fib-ph-wrap">
      <!-- Top info card -->
      <div class="party-phone-card">
        <div class="fib-ph-head">
          <div class="fib-ph-pills">
            <span class="fib-ph-pill">R{{ round }}/{{ totalRounds }}</span>
            <span v-if="multiplier > 1" class="fib-ph-pill fib-ph-pill-mult">🔥 {{ multiplier }}×</span>
            <span class="fib-ph-pill fib-ph-pill-cat">{{ categoryLabel }}</span>
          </div>

          <div style="display:flex;align-items:center;gap:8px;">
            <span class="fib-ph-score">{{ myScore }} pkt</span>
            <span
              v-if="phase === 'writing' || phase === 'voting'"
              class="tv-timer-pill fib-ph-timer"
              :class="{ 'is-urgent': isUrgent }"
            >
              {{ timerRemaining }}s
            </span>
          </div>
        </div>

        <p v-if="promptSegments.length > 0" class="fib-ph-prompt">
          <template v-for="(seg, idx) in promptSegments" :key="idx">
            <span v-if="seg.isBlank && isReveal && truthText" class="fib-ph-blank is-truth">
              {{ truthText }}
            </span>
            <span v-else-if="seg.isBlank" class="fib-ph-blank">____</span>
            <span v-else>{{ seg.text }}</span>
          </template>
        </p>
      </div>

      <!-- WRITING PHASE -->
      <template v-if="phase === 'writing'">
        <div v-if="!hasSubmitted" class="party-phone-card">
          <p class="fib-ph-label">Wymyśl ściemę, która przejdzie jako fakt:</p>

          <textarea
            v-model="lieText"
            class="textarea fib-ph-input"
            :maxlength="MAX_LIE_LEN"
            rows="3"
            placeholder="Wpisz swoją bezczelną ściemę…"
            autocomplete="off"
            autocapitalize="sentences"
            enterkeyhint="send"
            :disabled="isSending"
            @input="onLieInput"
            @keydown="onLieKeydown"
          ></textarea>

          <div class="fib-ph-input-meta">
            <span class="fib-ph-hint">Bez prawdy — system ją wyłapie!</span>
            <span
              class="fib-ph-counter"
              :class="{ 'is-warn': lieLen >= 65 && lieLen < MAX_LIE_LEN, 'is-full': lieLen >= MAX_LIE_LEN }"
            >
              {{ lieLen }}/{{ MAX_LIE_LEN }}
            </span>
          </div>

          <div v-if="localError" class="fib-ph-error">{{ localError }}</div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!canSubmitLie"
            @click="submitLie"
          >
            {{ isSending ? 'WYSYŁANIE…' : 'WRZUĆ ŚCIEMĘ' }}
          </button>
        </div>

        <div v-else class="party-phone-card fib-ph-wait-box">
          <div class="fib-ph-wait-emoji">🔒</div>
          <h3 class="fib-ph-wait-title">Ściema siedzi w puli!</h3>
          <div v-if="mySubmission" class="fib-ph-quote">„{{ mySubmission }}”</div>
          <p class="fib-ph-hint">Czekamy na resztę bajerantów: {{ submittedCount }}/{{ players.length }}</p>

          <div class="fib-ph-progress-chips">
            <span
              v-for="p in players"
              :key="p.id"
              class="fib-ph-mini-chip"
              :class="{ 'is-ready': isPlayerReady(p) }"
            >
              {{ isPlayerReady(p) ? '✅' : '⏳' }} {{ p.name }}
            </span>
          </div>
        </div>
      </template>

      <!-- VOTING PHASE -->
      <template v-else-if="phase === 'voting'">
        <div v-if="!hasVoted" class="party-phone-card">
          <p class="fib-ph-label">Która opcja to prawda?</p>
          <p class="fib-ph-hint">
            Tapnij opcję jako swój typ. Opcjonalnie kliknij <strong>😂</strong> obok najśmieszniejszej ściemy.
          </p>

          <div class="fib-ph-opt-list">
            <div v-for="(opt, idx) in options" :key="opt.id" class="fib-ph-opt-row">
              <button
                type="button"
                class="phone-option-btn fib-ph-opt-main"
                :class="{ 'is-selected': selectedOptionId === opt.id, 'is-mine': opt.isMine }"
                :disabled="opt.isMine || isSending"
                @click="selectMain(opt)"
              >
                <span class="fib-ph-letter">{{ letterAt(idx) }}</span>
                <span class="fib-ph-opt-body">
                  <span class="fib-ph-opt-text">{{ opt.text }}</span>
                  <span v-if="opt.isMine" class="fib-ph-opt-tag is-mine-tag">Twoja ściema</span>
                  <span v-else-if="selectedOptionId === opt.id" class="fib-ph-opt-tag">Twój typ na prawdę</span>
                </span>
              </button>

              <button
                type="button"
                class="fib-ph-funny-btn"
                :class="{ 'is-active': selectedFunnyId === opt.id }"
                :disabled="opt.isMine || isSending"
                :aria-label="opt.isMine ? 'Nie głosuj na siebie' : 'Najśmieszniejsza ściema'"
                :title="opt.isMine ? 'Nie głosuj na siebie' : 'Najśmieszniejsza ściema'"
                @click="toggleFunny(opt)"
              >
                <span>😂</span>
                <span>{{ selectedFunnyId === opt.id ? '✓ HIT' : 'BONUS' }}</span>
              </button>
            </div>
          </div>

          <div v-if="selectedOptionText || selectedFunnyText" class="fib-ph-summary">
            <div v-if="selectedOptionText" class="fib-ph-summary-line">
              <span>🎯 Typ: <strong>{{ selectedOptionText }}</strong></span>
            </div>
            <div v-if="selectedFunnyText" class="fib-ph-summary-line">
              <span>😂 Śmieszne: <strong>{{ selectedFunnyText }}</strong></span>
            </div>
          </div>

          <div v-if="localError" class="fib-ph-error">{{ localError }}</div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!canSubmitVote"
            @click="submitVote"
          >
            {{ isSending ? 'BLOKOWANIE…' : 'ZABLOKUJ GŁOS' }}
          </button>
        </div>

        <div v-else class="party-phone-card fib-ph-wait-box">
          <div class="fib-ph-wait-emoji">🗳️</div>
          <h3 class="fib-ph-wait-title">Głos zablokowany!</h3>
          <div v-if="myVotedOptionText" class="fib-ph-quote">🎯 {{ myVotedOptionText }}</div>
          <div v-if="myFunnyVotedOptionText" class="fib-ph-hint">😂 Najśmieszniejsza: <strong>{{ myFunnyVotedOptionText }}</strong></div>
          <p class="fib-ph-hint">Czekamy na resztę: {{ votedCount }}/{{ players.length }}</p>

          <div class="fib-ph-progress-chips">
            <span
              v-for="p in players"
              :key="p.id"
              class="fib-ph-mini-chip"
              :class="{ 'is-ready': isPlayerReady(p) }"
            >
              {{ isPlayerReady(p) ? '✅' : '⏳' }} {{ p.name }}
            </span>
          </div>
        </div>
      </template>

      <!-- REVEAL / FINISHED PHASE -->
      <template v-else-if="isReveal">
        <div class="party-phone-card fib-ph-delta-card" :class="deltaClass">
          <div class="fib-ph-truth-label">Twój wynik rundy {{ round }}</div>
          <div class="fib-ph-delta-num" :class="deltaClass">{{ formattedDelta }}</div>

          <ul v-if="myLastReasons.length > 0" class="fib-ph-reasons">
            <li v-for="(r, idx) in myLastReasons" :key="idx" class="fib-ph-reason-item">{{ r }}</li>
          </ul>
          <p v-else class="fib-ph-hint">Zero punktów w tej rundzie. Czas się ogarnąć.</p>

          <p v-if="myVoteOutcome" class="fib-ph-hint" style="color:var(--p-ink);font-weight:800;">
            {{ myVoteOutcome }}
          </p>

          <div class="fib-ph-total-row">
            <span>Łącznie{{ myRank ? ' (#' + myRank + ')' : '' }}</span>
            <span class="fib-ph-score" style="font-size:1.1rem;">{{ myScore }} pkt</span>
          </div>
        </div>

        <div v-if="truthText" class="party-phone-card fib-ph-truth-box">
          <div class="fib-ph-truth-label">✅ Prawda</div>
          <div class="fib-ph-truth-val">{{ truthText }}</div>
          <p v-if="factNote" class="fib-ph-hint" style="color:#e5e7eb;">{{ factNote }}</p>
        </div>

        <div class="party-phone-card" style="text-align:center;">
          <p class="fib-ph-hint">
            {{ phase === 'finished' ? 'Koniec gry! Patrz na TV po wyniki i nagrody.' : 'Patrz na TV — zaraz kolejna runda.' }}
          </p>
        </div>
      </template>

      <!-- IDLE -->
      <div v-else class="party-phone-card" style="text-align:center;">
        <p class="fib-ph-hint">Ładowanie Ściemy Totalnej…</p>
      </div>
    </div>
  `,
};
