import { ref, computed, watch } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const VIBE_EMOJI = {
  polska: '🇵🇱',
  melanz: '🍻',
  chaos: '💥',
};

const OUTCOME_WINNER_RAT = new Set(['rat_panic_win', 'rat_last_chance_win', 'rat_escaped']);

export default {
  name: 'RatPhone',
  props: {
    hub: { type: Object, default: null },
    game: { type: Object, default: null },
  },
  setup(props) {
    const revealedRole = ref(false);
    const crossedIds = ref({});
    const pickedGuessId = ref('');
    const confirmingGuess = ref(false);
    const guessSubmitting = ref(false);
    const votingSubmittingId = ref('');
    const callVoteSubmitting = ref(false);

    const phase = computed(() => props.game?.phase || 'discussion');
    const roundNumber = computed(() => Number(props.game?.roundNumber || 1));
    const totalRounds = computed(() => Number(props.game?.totalRounds || 3));
    const isRat = computed(() => Boolean(props.game?.isRat));
    const timeRemainingSec = computed(() => Math.max(0, Number(props.game?.timeRemainingSec ?? 0)));
    const candidateLocations = computed(() =>
      Array.isArray(props.game?.candidateLocations) ? props.game.candidateLocations : []
    );

    const pickedLocation = computed(() =>
      candidateLocations.value.find((loc) => loc.id === pickedGuessId.value) || null
    );

    const crossedCount = computed(() => Object.values(crossedIds.value).filter(Boolean).length);

    const canCallVote = computed(() => Boolean(props.game?.canCallVote));
    const callVoteCooldownSec = computed(() => Math.max(0, Number(props.game?.callVoteCooldownSec ?? 0)));

    const voteTargets = computed(() =>
      Array.isArray(props.game?.voteTargets) ? props.game.voteTargets : []
    );
    const hasVoted = computed(() => Boolean(props.game?.hasVoted));
    const myVoteTargetId = computed(() => props.game?.myVoteTargetId || '');
    const myVoteTargetName = computed(() => {
      const target = voteTargets.value.find((p) => p.id === myVoteTargetId.value);
      return target ? target.name : '';
    });

    const reveal = computed(() => props.game?.reveal || null);
    const outcome = computed(() => props.game?.outcome || reveal.value?.outcome || '');
    const outcomeLabel = computed(() => props.game?.outcomeLabel || reveal.value?.outcomeLabel || 'KONIEC RUNDY');
    const outcomeDetail = computed(() => props.game?.outcomeDetail || reveal.value?.outcomeDetail || '');
    const ratWon = computed(() => OUTCOME_WINNER_RAT.has(outcome.value));
    const ratPlayerName = computed(() => props.game?.ratPlayerName || reveal.value?.ratPlayerName || '???');
    const secretLocationName = computed(() => props.game?.secretLocationName || reveal.value?.secretLocationName || '???');
    const guessedLocationId = computed(() => reveal.value?.guessedLocationId || null);
    const guessedLocationName = computed(() => reveal.value?.guessedLocationName || null);
    const secretLocationId = computed(() => props.game?.secretLocationId || reveal.value?.secretLocationId || '');
    const guessWasRight = computed(() =>
      Boolean(guessedLocationId.value && secretLocationId.value && guessedLocationId.value === secretLocationId.value)
    );

    const myDelta = computed(() => Number(props.game?.myDelta ?? 0));
    const myScore = computed(() => Number(props.game?.myScore ?? 0));
    const revealRoles = computed(() => {
      const list = props.game?.roles || reveal.value?.roles;
      return Array.isArray(list) ? list : [];
    });
    const standings = computed(() => Array.isArray(props.game?.standings) ? props.game.standings : []);

    const vibeEmoji = (vibe) => VIBE_EMOJI[String(vibe || 'polska').toLowerCase()] || '📍';

    const formatDelta = (val) => {
      const n = Number(val || 0);
      return n > 0 ? `+${n} pkt` : `${n} pkt`;
    };

    const toggleReveal = () => {
      revealedRole.value = !revealedRole.value;
      playSfx('click');
    };

    const hideRole = () => {
      revealedRole.value = false;
      playSfx('click');
    };

    const toggleCross = (locationId) => {
      if (!locationId) return;
      const next = { ...crossedIds.value };
      next[locationId] = !next[locationId];
      crossedIds.value = next;
      playSfx('click');
    };

    const clearCrossed = () => {
      crossedIds.value = {};
      playSfx('click');
    };

    const selectPanicGuess = (locationId) => {
      if (!locationId || guessSubmitting.value) return;
      if (pickedGuessId.value === locationId) {
        pickedGuessId.value = '';
        confirmingGuess.value = false;
      } else {
        pickedGuessId.value = locationId;
        confirmingGuess.value = false;
      }
      playSfx('click');
    };

    const askConfirmPanic = () => {
      if (!pickedGuessId.value || guessSubmitting.value) return;
      confirmingGuess.value = true;
      playSfx('click');
    };

    const cancelPanicConfirm = () => {
      confirmingGuess.value = false;
      playSfx('click');
    };

    const submitRatGuess = (locationId) => {
      if (!locationId || guessSubmitting.value) return;
      guessSubmitting.value = true;
      pickedGuessId.value = locationId;
      playSfx('submit');
      const ok = sendGameAction('rat_guess', { locationId });
      if (!ok) {
        guessSubmitting.value = false;
      } else {
        window.setTimeout(() => {
          guessSubmitting.value = false;
        }, 1200);
      }
    };

    const triggerCallVote = () => {
      if (!canCallVote.value || callVoteSubmitting.value) return;
      callVoteSubmitting.value = true;
      playSfx('submit');
      const ok = sendGameAction('call_vote', {});
      window.setTimeout(() => {
        callVoteSubmitting.value = false;
      }, ok ? 1000 : 400);
    };

    const castVote = (targetPlayerId) => {
      if (!targetPlayerId) return;
      votingSubmittingId.value = targetPlayerId;
      playSfx('submit');
      sendGameAction('vote', { targetPlayerId });
      window.setTimeout(() => {
        votingSubmittingId.value = '';
      }, 600);
    };

    watch(roundNumber, () => {
      revealedRole.value = false;
      crossedIds.value = {};
      pickedGuessId.value = '';
      confirmingGuess.value = false;
      guessSubmitting.value = false;
      votingSubmittingId.value = '';
      callVoteSubmitting.value = false;
    });

    watch(phase, (next, prev) => {
      if (next === prev) return;
      revealedRole.value = false;
      confirmingGuess.value = false;
      guessSubmitting.value = false;
      callVoteSubmitting.value = false;
      if (next === 'voting' || next === 'rat_last_chance') {
        pickedGuessId.value = '';
      }
    });

    return {
      phase,
      roundNumber,
      totalRounds,
      isRat,
      timeRemainingSec,
      candidateLocations,
      revealedRole,
      crossedIds,
      crossedCount,
      pickedGuessId,
      pickedLocation,
      confirmingGuess,
      guessSubmitting,
      votingSubmittingId,
      callVoteSubmitting,
      canCallVote,
      callVoteCooldownSec,
      voteTargets,
      hasVoted,
      myVoteTargetId,
      myVoteTargetName,
      outcome,
      outcomeLabel,
      outcomeDetail,
      ratWon,
      ratPlayerName,
      secretLocationName,
      guessedLocationName,
      guessWasRight,
      myDelta,
      myScore,
      revealRoles,
      standings,
      vibeEmoji,
      formatDelta,
      toggleReveal,
      hideRole,
      toggleCross,
      clearCrossed,
      selectPanicGuess,
      askConfirmPanic,
      cancelPanicConfirm,
      submitRatGuess,
      triggerCallVote,
      castVote,
    };
  },
  template: `
    <div style="display:flex; flex-direction:column; gap:12px;">
      <!-- COMPACT ROUND / SCORE BAR -->
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; border-radius:14px; background:linear-gradient(145deg, rgba(14,18,40,0.95), rgba(28,10,18,0.92)); border:1px solid rgba(239,68,68,0.34);">
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:1.15rem;">🐀</span>
          <span style="font-weight:900; font-size:0.86rem; letter-spacing:0.06em; color:#fecaca;">
            RUNDA {{ roundNumber }}/{{ totalRounds }}
          </span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span v-if="phase !== 'finished'" style="font-family:var(--font-mono); font-size:0.88rem; font-weight:900; padding:3px 9px; border-radius:8px; background:rgba(239,68,68,0.2); border:1px solid rgba(239,68,68,0.45); color:#fca5a5;">
            {{ timeRemainingSec }}s
          </span>
          <span style="font-family:var(--font-mono); font-size:0.88rem; font-weight:900; color:#facc15;">
            {{ myScore }} pkt
          </span>
        </div>
      </div>

      <!-- ===================== PHASE: DISCUSSION ===================== -->
      <template v-if="phase === 'discussion'">
        <!-- TAP-TO-PEEK PRIVACY CARD -->
        <div
          class="rat-peek-card"
          :class="revealedRole ? (isRat ? 'is-rat' : 'is-local') : ''"
          role="button"
          tabindex="0"
          @click="toggleReveal"
          @keydown.enter.prevent="toggleReveal"
          @keydown.space.prevent="toggleReveal"
        >
          <template v-if="!revealedRole">
            <div style="font-size:2.6rem; line-height:1;">🙈</div>
            <div style="font-size:1.08rem; font-weight:900; letter-spacing:0.06em; color:#fecaca;">
              PRZYTRZYMAJ / DOTKNIJ, ŻEBY PODEJRZEĆ ROLĘ
            </div>
            <div style="font-size:0.82rem; font-weight:700; color:#94a3b8;">
              Zasłoń ekran przed sępami obok!
            </div>
          </template>

          <template v-else-if="isRat">
            <div style="font-size:2.8rem; line-height:1;">🐀</div>
            <div style="font-size:1.3rem; font-weight:900; color:#fca5a5; line-height:1.18;">
              JESTEŚ SZCZUREM!
            </div>
            <div style="font-size:1rem; font-weight:800; color:#f8fafc;">
              Udawaj, że wiesz gdzie jesteście.
            </div>
            <div style="font-size:0.8rem; font-weight:600; color:#cbd5e1; max-width:300px;">
              Słuchaj pytań, ściemniaj na chłodno i odpal Panic Guess, jak rozkminisz lokację.
            </div>
            <button
              type="button"
              class="phone-btn btn-secondary"
              style="min-height:42px; padding:8px 20px; margin-top:4px; border:1px solid rgba(255,255,255,0.28); font-size:0.88rem;"
              @click.stop="hideRole"
            >
              🙈 UKRYJ
            </button>
          </template>

          <template v-else>
            <div style="font-size:0.76rem; font-weight:900; letter-spacing:0.16em; color:#67e8f9;">
              JESTEŚ MIEJSCOWYM
            </div>
            <div style="font-size:1.48rem; font-weight:900; color:#f8fafc; line-height:1.15;">
              📍 {{ game?.locationName || '???' }}
            </div>
            <div style="padding:7px 14px; border-radius:12px; background:rgba(6,182,212,0.18); border:1px solid rgba(6,182,212,0.5); font-size:0.98rem; font-weight:800; color:#a5f3fc;">
              Rola: {{ game?.role || 'Świadek' }}
            </div>
            <button
              type="button"
              class="phone-btn btn-secondary"
              style="min-height:42px; padding:8px 20px; margin-top:4px; border:1px solid rgba(255,255,255,0.28); font-size:0.88rem;"
              @click.stop="hideRole"
            >
              🙈 UKRYJ
            </button>
          </template>
        </div>

        <!-- ACTIVE INTERROGATION QUESTION MINI-CARD -->
        <div class="party-phone-card" style="padding:12px 14px; gap:6px; background:rgba(10,15,34,0.92); border-color:rgba(239,68,68,0.34);">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <span style="font-size:0.72rem; font-weight:900; letter-spacing:0.12em; color:#fca5a5;">
              PYTANIE KONTROLNE
            </span>
            <span style="font-family:var(--font-mono); font-size:0.75rem; color:#94a3b8;">
              za {{ game?.nextQuestionInSec ?? 0 }}s nowe
            </span>
          </div>
          <div style="font-size:0.86rem; font-weight:800; color:#cbd5e1;">
            <span style="color:#67e8f9;">{{ game?.questionFromName || '?' }}</span>
            <span style="color:#ef4444; margin:0 5px;">→</span>
            <span style="color:#fca5a5;">{{ game?.questionToName || '?' }}</span>
          </div>
          <div style="font-size:0.98rem; font-weight:900; color:#f8fafc; line-height:1.25;">
            „{{ game?.activeQuestion || '' }}”
          </div>
        </div>

        <!-- CALL VOTE CTA -->
        <button
          type="button"
          class="phone-btn btn-danger-neon"
          style="width:100%; min-height:56px; font-size:1.05rem; letter-spacing:0.02em; box-shadow:0 8px 24px rgba(239,68,68,0.35);"
          :disabled="!canCallVote || callVoteSubmitting"
          @click="triggerCallVote"
        >
          <template v-if="canCallVote">🚨 OSKARŻAM! (Głosowanie)</template>
          <template v-else>🚨 OSKARŻAM! (za {{ callVoteCooldownSec }}s)</template>
        </button>

        <!-- INTERACTIVE CHECKLIST OF 12 LOCATIONS -->
        <div class="party-phone-card" style="padding:14px; background:rgba(10,15,34,0.92);">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
            <div>
              <div style="font-size:0.88rem; font-weight:900; letter-spacing:0.08em; color:#e2e8f0;">
                LISTA LOKACJI (wykreślaj)
              </div>
              <div style="font-size:0.75rem; font-weight:600; color:#94a3b8;">
                Klikaj, żeby odhaczać wykluczone miejsca
              </div>
            </div>
            <button
              v-if="crossedCount > 0"
              type="button"
              class="btn btn-ghost btn-sm"
              style="font-size:0.75rem; color:#fca5a5;"
              @click="clearCrossed"
            >
              Reset ({{ crossedCount }})
            </button>
          </div>

          <div class="rat-loc-grid">
            <button
              v-for="loc in candidateLocations"
              :key="loc.id"
              type="button"
              class="rat-loc-chip"
              :class="{ 'is-crossed': Boolean(crossedIds[loc.id]) }"
              style="color:#f8fafc; min-height:48px; display:flex; align-items:center; justify-content:center; gap:5px;"
              @click="toggleCross(loc.id)"
            >
              <span>{{ vibeEmoji(loc.vibe) }}</span>
              <span>{{ loc.name }}</span>
            </button>
          </div>
        </div>

        <!-- RAT ONLY: PANIC GUESS -->
        <div v-if="isRat" class="party-phone-card" style="padding:14px; background:linear-gradient(155deg, rgba(127,29,29,0.34), rgba(10,15,34,0.95)); border:2px solid rgba(239,68,68,0.62);">
          <div>
            <div style="font-size:0.96rem; font-weight:900; letter-spacing:0.08em; color:#fca5a5;">
              🎯 PANIC GUESS (TYLKO SZCZUR)
            </div>
            <div style="font-size:0.78rem; font-weight:700; color:#cbd5e1; margin-top:2px;">
              Trafisz = +1400 pkt. Pudło = kompromitacja i +800 pkt dla reszty.
            </div>
          </div>

          <div class="rat-loc-grid">
            <button
              v-for="loc in candidateLocations"
              :key="'panic_' + loc.id"
              type="button"
              class="rat-loc-chip"
              :class="{ 'is-picked': pickedGuessId === loc.id }"
              :style="{
                color: '#f8fafc',
                minHeight: '46px',
                opacity: crossedIds[loc.id] && pickedGuessId !== loc.id ? 0.55 : 1
              }"
              @click="selectPanicGuess(loc.id)"
            >
              {{ loc.name }}
            </button>
          </div>

          <template v-if="pickedLocation && !confirmingGuess">
            <button
              type="button"
              class="phone-btn btn-danger-neon"
              style="width:100%;"
              :disabled="guessSubmitting"
              @click="askConfirmPanic"
            >
              🎯 STRZELAM: {{ pickedLocation.name }}
            </button>
          </template>

          <template v-else-if="pickedLocation && confirmingGuess">
            <div style="padding:10px 12px; border-radius:12px; background:rgba(239,68,68,0.2); border:1px solid #ef4444; text-align:center; font-size:0.86rem; font-weight:800; color:#fecaca;">
              Na pewno „{{ pickedLocation.name }}”? Brak odwrotu!
            </div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
              <button
                type="button"
                class="phone-btn btn-secondary"
                :disabled="guessSubmitting"
                @click="cancelPanicConfirm"
              >
                Anuluj
              </button>
              <button
                type="button"
                class="phone-btn btn-danger-neon"
                :disabled="guessSubmitting"
                @click="submitRatGuess(pickedLocation.id)"
              >
                🔥 POTWIERDZAM
              </button>
            </div>
          </template>
        </div>
      </template>

      <!-- ===================== PHASE: VOTING ===================== -->
      <template v-else-if="phase === 'voting'">
        <div class="party-phone-card" style="text-align:center; background:linear-gradient(155deg, rgba(127,29,29,0.38), rgba(10,15,34,0.94)); border:2px solid rgba(239,68,68,0.58);">
          <div style="font-size:0.8rem; font-weight:900; letter-spacing:0.16em; color:#fca5a5;">
            🚨 GŁOSOWANIE
          </div>
          <div style="font-size:1.35rem; font-weight:900; color:#f8fafc;">
            Kto tu jest Szczurem?
          </div>
          <div style="font-size:0.86rem; font-weight:700; color:#cbd5e1;">
            Zagłosowało: {{ game?.votedCount ?? 0 }} / {{ game?.totalPlayers ?? (voteTargets.length + 1) }}
          </div>
          <div v-if="hasVoted && myVoteTargetName" style="padding:8px 12px; border-radius:10px; background:rgba(132,204,22,0.18); border:1px solid rgba(132,204,22,0.52); font-size:0.88rem; font-weight:800; color:#bef264;">
            ✓ Twój głos: {{ myVoteTargetName }} (możesz jeszcze zmienić)
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:10px;">
          <button
            v-for="p in voteTargets"
            :key="p.id"
            type="button"
            class="phone-option-btn"
            :class="{ 'is-selected': myVoteTargetId === p.id || votingSubmittingId === p.id }"
            style="display:flex; align-items:center; justify-content:space-between; gap:12px;"
            :style="{
              borderColor: myVoteTargetId === p.id ? '#ef4444' : undefined,
              background: myVoteTargetId === p.id ? 'rgba(239,68,68,0.24)' : undefined
            }"
            @click="castVote(p.id)"
          >
            <div style="display:flex; align-items:center; gap:12px; min-width:0;">
              <span
                class="party-player-avatar"
                :style="{ background: p.color || '#ef4444', width:'42px', height:'42px', fontSize:'1.4rem' }"
              >
                {{ p.avatar || '💀' }}
              </span>
              <span style="font-size:1.08rem; font-weight:900; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                {{ p.name }}
              </span>
            </div>
            <span style="font-size:0.82rem; font-weight:900; flex-shrink:0;" :style="{ color: myVoteTargetId === p.id ? '#fca5a5' : '#94a3b8' }">
              {{ myVoteTargetId === p.id ? '✓ TWÓJ GŁOS' : (p.isConnected === false ? 'offline' : 'WSKAŻ →') }}
            </span>
          </button>
        </div>

        <!-- COLLAPSED QUICK PEEK REMINDER -->
        <button
          type="button"
          class="phone-btn btn-secondary"
          style="width:100%; min-height:46px; font-size:0.86rem; border:1px dashed rgba(239,68,68,0.5); background:rgba(15,23,42,0.8);"
          @click="toggleReveal"
        >
          <template v-if="!revealedRole">👁️ Przypomnij mi moją rolę</template>
          <template v-else-if="isRat">🐀 JESTEŚ SZCZUREM! (dotknij, aby ukryć)</template>
          <template v-else>📍 {{ game?.locationName }} — {{ game?.role }} (ukryj)</template>
        </button>
      </template>

      <!-- ===================== PHASE: RAT LAST CHANCE ===================== -->
      <template v-else-if="phase === 'rat_last_chance'">
        <template v-if="isRat">
          <div style="padding:18px 16px; border-radius:20px; background:linear-gradient(155deg, rgba(153,27,27,0.72), rgba(20,8,14,0.96)); border:2px solid #ef4444; box-shadow:0 0 34px rgba(239,68,68,0.36); text-align:center;">
            <div style="font-size:0.78rem; font-weight:900; letter-spacing:0.16em; color:#fecaca;">
              🚨 PRZYCIŚNIĘTY DO ŚCIANY
            </div>
            <div style="font-size:1.36rem; font-weight:900; color:#fff; margin-top:4px; line-height:1.15;">
              OSTATNIA SZANSA — GDZIE JESTEŚMY?
            </div>
            <div style="font-family:var(--font-mono); font-size:2.2rem; font-weight:900; color:#fef08a; margin-top:6px;">
              {{ timeRemainingSec }}s
            </div>
            <div style="font-size:0.8rem; font-weight:700; color:#fecaca; margin-top:4px;">
              Jedno kliknięcie = strzał! Traf, to zgarniesz +900 pkt!
            </div>
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:9px;">
            <button
              v-for="loc in candidateLocations"
              :key="'last_' + loc.id"
              type="button"
              class="phone-btn"
              :style="{
                minHeight: '62px',
                padding: '10px 10px',
                fontSize: '0.92rem',
                lineHeight: '1.18',
                textAlign: 'center',
                background: pickedGuessId === loc.id ? 'rgba(239,68,68,0.55)' : 'rgba(15,23,42,0.92)',
                border: pickedGuessId === loc.id ? '2px solid #fef08a' : '2px solid rgba(239,68,68,0.52)',
                color: '#f8fafc',
                opacity: crossedIds[loc.id] && pickedGuessId !== loc.id ? 0.52 : 1
              }"
              :disabled="guessSubmitting"
              @click="submitRatGuess(loc.id)"
            >
              <span>{{ vibeEmoji(loc.vibe) }} {{ loc.name }}</span>
            </button>
          </div>
        </template>

        <template v-else>
          <div class="party-phone-card" style="min-height:280px; justify-content:center; align-items:center; text-align:center; background:linear-gradient(160deg, rgba(127,29,29,0.34), rgba(10,15,34,0.96)); border:2px solid rgba(239,68,68,0.62);">
            <div style="font-size:3rem; line-height:1;">🚨</div>
            <div style="font-size:1.3rem; font-weight:900; color:#fff; line-height:1.2;">
              {{ game?.accusedPlayerName || 'PODEJRZANY' }} STRZELA LOKACJĘ!
            </div>
            <div style="font-family:var(--font-mono); font-size:2.4rem; font-weight:900; color:#fef08a;">
              {{ timeRemainingSec }}s
            </div>
            <div style="font-size:0.9rem; font-weight:700; color:#cbd5e1; max-width:290px;">
              Morda w kubeł i zero podpowiedzi! Jak spudłuje — macie po +700 pkt (+300 bonus za celny głos).
            </div>
          </div>
        </template>
      </template>

      <!-- ===================== PHASE: ROUND RESULT ===================== -->
      <template v-else-if="phase === 'round_result'">
        <div
          class="party-phone-card"
          :style="{
            textAlign:'center',
            background: ratWon
              ? 'linear-gradient(155deg, rgba(127,29,29,0.52), rgba(10,15,34,0.95))'
              : 'linear-gradient(155deg, rgba(8,51,68,0.58), rgba(10,15,34,0.95))',
            border: ratWon ? '2px solid #ef4444' : '2px solid #06b6d4'
          }"
        >
          <div style="font-size:1.35rem; font-weight:900; color:#fff; line-height:1.15;">
            {{ outcomeLabel }}
          </div>
          <div v-if="outcomeDetail" style="font-size:0.88rem; font-weight:700; color:#e2e8f0; line-height:1.35;">
            {{ outcomeDetail }}
          </div>

          <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:4px;">
            <div style="padding:12px; border-radius:14px; background:rgba(239,68,68,0.18); border:1px solid rgba(239,68,68,0.5);">
              <div style="font-size:0.7rem; font-weight:900; letter-spacing:0.12em; color:#fca5a5;">SZCZUREM BYŁ</div>
              <div style="font-size:1.08rem; font-weight:900; color:#fff; margin-top:3px;">
                🐀 {{ ratPlayerName }}
              </div>
              <div v-if="isRat" style="font-size:0.72rem; font-weight:900; color:#fef08a; margin-top:2px;">(TO TY!)</div>
            </div>

            <div style="padding:12px; border-radius:14px; background:rgba(6,182,212,0.16); border:1px solid rgba(6,182,212,0.48);">
              <div style="font-size:0.7rem; font-weight:900; letter-spacing:0.12em; color:#67e8f9;">LOKACJA</div>
              <div style="font-size:1.02rem; font-weight:900; color:#fff; margin-top:3px;">
                📍 {{ secretLocationName }}
              </div>
            </div>
          </div>

          <div v-if="guessedLocationName" style="font-size:0.84rem; font-weight:800;" :style="{ color: guessWasRight ? '#bef264' : '#fca5a5' }">
            Strzał Szczura: „{{ guessedLocationName }}” ({{ guessWasRight ? 'TRAFIONY!' : 'PUDŁO!' }})
          </div>

          <!-- MY DELTA -->
          <div style="padding:14px; border-radius:16px; background:rgba(0,0,0,0.42); border:1px solid rgba(255,255,255,0.14); margin-top:4px;">
            <div style="font-size:0.74rem; font-weight:900; letter-spacing:0.14em; color:#94a3b8;">TWOJA DELTA PUNKTÓW</div>
            <div
              style="font-family:var(--font-mono); font-size:2rem; font-weight:900; line-height:1.15; margin-top:2px;"
              :style="{ color: myDelta > 0 ? '#bef264' : '#94a3b8' }"
            >
              {{ formatDelta(myDelta) }}
            </div>
            <div style="font-family:var(--font-mono); font-size:0.86rem; font-weight:800; color:#facc15;">
              Łącznie: {{ myScore }} pkt
            </div>
          </div>
        </div>

        <div v-if="revealRoles.length" class="party-phone-card" style="padding:12px 14px; gap:8px; background:rgba(10,15,34,0.92);">
          <div style="font-size:0.78rem; font-weight:900; letter-spacing:0.12em; color:#94a3b8;">ROLE GRACZY</div>
          <div
            v-for="r in revealRoles"
            :key="r.playerId"
            style="display:flex; align-items:center; justify-content:space-between; gap:8px; padding:7px 10px; border-radius:10px;"
            :style="{ background: r.isRat ? 'rgba(239,68,68,0.16)' : 'rgba(255,255,255,0.04)' }"
          >
            <span style="font-size:0.88rem; font-weight:800; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
              {{ r.isRat ? '🐀' : (r.avatar || '💀') }} {{ r.playerName }}
              <span style="color:#94a3b8; font-weight:600;">— {{ r.role }}</span>
            </span>
            <span style="font-family:var(--font-mono); font-size:0.84rem; font-weight:900; flex-shrink:0;" :style="{ color: (r.delta || 0) > 0 ? '#bef264' : '#64748b' }">
              {{ formatDelta(r.delta) }}
            </span>
          </div>
        </div>

        <div style="text-align:center; font-size:0.84rem; font-weight:700; color:#94a3b8;">
          {{ roundNumber >= totalRounds ? 'Koniec gry — patrz na podium na TV!' : 'Patrz na TV — zaraz kolejna runda.' }}
        </div>
      </template>

      <!-- ===================== PHASE: FINISHED (FALLBACK) ===================== -->
      <template v-else>
        <div class="party-phone-card" style="text-align:center; background:rgba(10,15,34,0.94);">
          <div style="font-size:2.4rem;">🏆</div>
          <div style="font-size:1.35rem; font-weight:900; color:#facc15;">Koniec śledztwa!</div>
          <div style="font-family:var(--font-mono); font-size:1.4rem; font-weight:900; color:#bef264;">
            Twój wynik: {{ myScore }} pkt
          </div>
          <div v-if="standings.length" style="display:flex; flex-direction:column; gap:6px; margin-top:8px; text-align:left;">
            <div
              v-for="s in standings"
              :key="s.playerId"
              style="display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border-radius:10px; background:rgba(255,255,255,0.05);"
            >
              <span style="font-weight:800;">#{{ s.rank }} {{ s.avatar || '💀' }} {{ s.playerName }}</span>
              <span style="font-family:var(--font-mono); font-weight:900; color:#facc15;">{{ s.score }}</span>
            </div>
          </div>
          <div style="font-size:0.84rem; color:#94a3b8; margin-top:4px;">Patrz na TV — wyniki i nagrody już czekają!</div>
        </div>
      </template>
    </div>
  `,
};
