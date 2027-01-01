import { ref, computed, watch } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const STYLE_ID = 'roast-phone-styles';
const MAX_LEN = 140;

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .roast-ph-wrap {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .roast-ph-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .roast-ph-round {
      font-weight: 900;
      font-size: 0.85rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .roast-ph-timer {
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 0.95rem;
      padding: 4px 10px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
    }
    .roast-ph-timer.is-urgent {
      background: rgba(239, 68, 68, 0.86);
      border-color: #f87171;
      color: #fff;
      animation: pulseUrgent 0.7s ease-in-out infinite alternate;
    }
    .roast-ph-personal-badge {
      padding: 10px 14px;
      border-radius: 14px;
      background: linear-gradient(135deg, rgba(239, 68, 68, 0.28), rgba(249, 115, 22, 0.28));
      border: 2px solid #f97316;
      color: #fff7ed;
      font-weight: 900;
      font-size: 0.96rem;
      text-align: center;
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }
    .roast-ph-final-badge {
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(250, 204, 21, 0.2);
      border: 1.5px solid var(--p-gold);
      color: var(--p-gold);
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.06em;
    }
    .roast-ph-prompt {
      padding: 14px;
      border-radius: 16px;
      background: rgba(10, 11, 18, 0.8);
      border: 1.5px solid rgba(236, 72, 153, 0.35);
      font-size: 1.08rem;
      font-weight: 900;
      line-height: 1.32;
      text-align: center;
    }
    .roast-ph-prompt.is-personal {
      border-color: rgba(249, 115, 22, 0.65);
    }
    .roast-ph-target {
      color: var(--p-gold);
      text-decoration: underline;
      text-decoration-color: var(--p-pink);
      text-decoration-thickness: 2px;
      text-underline-offset: 3px;
    }
    .roast-ph-textarea {
      min-height: 118px;
      font-size: 1.05rem;
      font-weight: 700;
      border-color: rgba(255, 255, 255, 0.22);
    }
    .roast-ph-counter-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.8rem;
      color: var(--p-muted);
    }
    .roast-ph-counter {
      font-family: var(--font-mono);
      font-weight: 900;
    }
    .roast-ph-counter.is-near {
      color: var(--p-amber);
    }
    .roast-ph-counter.is-max {
      color: var(--p-red);
    }
    .roast-ph-submitted-box {
      padding: 16px;
      border-radius: 16px;
      background: rgba(132, 204, 22, 0.14);
      border: 2px solid var(--p-lime);
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: center;
    }
    .roast-ph-quote {
      font-size: 1.06rem;
      font-weight: 900;
      color: #fff;
      word-break: break-word;
    }
    .roast-ph-slots {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .roast-ph-slots.is-single {
      grid-template-columns: 1fr;
    }
    .roast-ph-slot {
      padding: 8px 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.05);
      border: 1.5px dashed rgba(255, 255, 255, 0.2);
      font-size: 0.78rem;
      font-weight: 800;
      color: var(--p-muted);
      text-align: center;
    }
    .roast-ph-slot.is-gold {
      border-style: solid;
      border-color: var(--p-gold);
      background: rgba(250, 204, 21, 0.16);
      color: #fef08a;
    }
    .roast-ph-slot.is-silver {
      border-style: solid;
      border-color: #cbd5e1;
      background: rgba(203, 213, 225, 0.14);
      color: #f1f5f9;
    }
    .roast-ph-options {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .roast-ph-opt {
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: transform 0.08s ease, border-color 0.15s ease, background 0.15s ease;
      word-break: break-word;
    }
    .roast-ph-opt-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .roast-ph-opt-tag {
      font-size: 0.74rem;
      font-weight: 900;
      letter-spacing: 0.06em;
      padding: 3px 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.1);
    }
    .roast-ph-opt.is-gold .roast-ph-opt-tag {
      background: rgba(250, 204, 21, 0.28);
      color: #fef08a;
    }
    .roast-ph-opt.is-silver .roast-ph-opt-tag {
      background: rgba(203, 213, 225, 0.26);
      color: #f8fafc;
    }
    .roast-ph-opt.is-mine .roast-ph-opt-tag {
      background: rgba(236, 72, 153, 0.2);
      color: #f9a8d4;
    }
    .roast-ph-opt-text {
      font-size: 1rem;
      font-weight: 800;
      line-height: 1.32;
    }
    .roast-ph-delta-card {
      padding: 20px 16px;
      border-radius: 20px;
      text-align: center;
      background: linear-gradient(155deg, rgba(250, 204, 21, 0.16), rgba(236, 72, 153, 0.14));
      border: 2px solid var(--p-gold);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .roast-ph-delta-card.is-zero {
      background: rgba(255, 255, 255, 0.04);
      border-color: rgba(255, 255, 255, 0.18);
    }
    .roast-ph-delta-num {
      font-family: var(--font-mono);
      font-size: clamp(2.2rem, 11vw, 3.1rem);
      font-weight: 900;
      line-height: 1;
      color: var(--p-gold);
    }
    .roast-ph-delta-card.is-zero .roast-ph-delta-num {
      color: var(--p-muted);
    }
    .roast-ph-total {
      font-size: 1rem;
      font-weight: 800;
      color: var(--p-ink);
    }
    .roast-ph-total strong {
      font-family: var(--font-mono);
      color: var(--p-lime);
    }
    .roast-ph-fooled {
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(245, 158, 11, 0.18);
      border: 1.5px solid var(--p-amber);
      color: #fde68a;
      font-size: 0.9rem;
      font-weight: 900;
      text-align: center;
    }
    .roast-ph-my-card {
      padding: 14px;
      border-radius: 16px;
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.16);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .roast-ph-my-card.is-bot {
      border-color: var(--p-amber);
      background: rgba(245, 158, 11, 0.14);
    }
    .roast-ph-muted {
      font-size: 0.84rem;
      color: var(--p-muted);
      text-align: center;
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
  name: 'RoastPhone',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    ensureStyles();

    const draft = ref('');
    const isEditing = ref(false);
    const awaitingEditAck = ref(false);
    const goldId = ref(null);
    const silverId = ref(null);

    const phase = computed(() => props.game?.phase || 'writing');
    const round = computed(() => props.game?.round || 1);
    const totalRounds = computed(() => props.game?.totalRounds || 4);
    const multiplier = computed(() => (props.game?.multiplier === 2 ? 2 : 1));
    const isPersonalRoast = computed(() => Boolean(props.game?.isPersonalRoast));
    const isFinal = computed(() => Boolean(props.game?.isFinal));
    const roastTargetName = computed(() => props.game?.roastTargetName || '');
    const timerRemaining = computed(() => Math.max(0, Number(props.game?.timerRemaining) || 0));
    const isUrgent = computed(() => phase.value !== 'finished' && timerRemaining.value > 0 && timerRemaining.value <= 10);
    const botEnabled = computed(() => Boolean(props.game?.botEnabled));
    const players = computed(() => (Array.isArray(props.game?.players) ? props.game.players : []));
    const answers = computed(() => (Array.isArray(props.game?.answers) ? props.game.answers : []));
    const myPlayerId = computed(() => props.game?.myPlayerId || '');
    const hasSubmitted = computed(() => Boolean(props.game?.hasSubmitted));
    const mySubmission = computed(() => props.game?.mySubmission || '');
    const hasVoted = computed(() => Boolean(props.game?.hasVoted));
    const myGoldId = computed(() => props.game?.myGoldId || null);
    const mySilverId = computed(() => props.game?.mySilverId || null);
    const myScore = computed(() => Number(props.game?.myScore) || 0);
    const myLastDelta = computed(() => Number(props.game?.myLastDelta) || 0);

    const myPlayer = computed(() => players.value.find((p) => p.id === myPlayerId.value) || null);
    const amIRoastTarget = computed(() =>
      Boolean(isPersonalRoast.value && roastTargetName.value && myPlayer.value?.name === roastTargetName.value)
    );

    const promptSegments = computed(() =>
      splitPromptSegments(props.game?.prompt || '', isPersonalRoast.value ? roastTargetName.value : '')
    );

    const submittedCount = computed(() => players.value.filter((p) => p.hasSubmitted).length);
    const votedCount = computed(() => players.value.filter((p) => p.hasVoted).length);

    const otherAnswers = computed(() => answers.value.filter((a) => !a.isMine));
    const needsSilver = computed(() => otherAnswers.value.length >= 2);

    const cleanedDraft = computed(() =>
      draft.value
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, MAX_LEN)
    );
    const draftLength = computed(() => draft.value.length);
    const canSubmitAnswer = computed(() => cleanedDraft.value.length > 0);

    const canSubmitVote = computed(() => {
      if (hasVoted.value) return false;
      if (!goldId.value) return false;
      if (needsSilver.value) {
        return Boolean(silverId.value) && silverId.value !== goldId.value;
      }
      return true;
    });

    const goldPts = computed(() => 1000 * multiplier.value);
    const silverPts = computed(() => 500 * multiplier.value);

    const answerById = (id) => answers.value.find((a) => a.id === id) || null;

    const myAnswer = computed(() => answers.value.find((a) => a.isMine) || null);
    const botAnswer = computed(() => answers.value.find((a) => a.isBot) || null);
    const topAnswer = computed(() => (answers.value.length > 0 ? answers.value[0] : null));

    const wasFooledByBot = computed(() => {
      const name = myPlayer.value?.name;
      if (!name) return false;
      const fooled = props.game?.fooledByBotNames;
      return Array.isArray(fooled) && fooled.includes(name);
    });

    const myRank = computed(() => {
      if (!myPlayerId.value) return null;
      const sorted = [...players.value].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
      const idx = sorted.findIndex((p) => p.id === myPlayerId.value);
      return idx >= 0 ? idx + 1 : null;
    });

    const deltaFlavor = computed(() => {
      if (myLastDelta.value > 0) {
        return isFinal.value ? 'Finałowe żniwo — rozjechałeś stół!' : 'Stół zapłonął od tej riposty!';
      }
      return 'Zero punktów. Następną rundę dowal mocniej!';
    });

    watch(
      () => [round.value, phase.value],
      ([, newPhase], prev) => {
        if (!prev || prev[0] !== round.value) {
          draft.value = '';
          isEditing.value = false;
          awaitingEditAck.value = false;
        }
        if (newPhase === 'voting') {
          goldId.value = null;
          silverId.value = null;
        }
      },
      { immediate: true }
    );

    watch(
      () => [hasSubmitted.value, mySubmission.value],
      ([submitted]) => {
        if (submitted && awaitingEditAck.value) {
          isEditing.value = false;
          awaitingEditAck.value = false;
        }
      }
    );

    const submitAnswer = () => {
      const text = cleanedDraft.value;
      if (!text) return;
      if (hasSubmitted.value && text === mySubmission.value) {
        isEditing.value = false;
        awaitingEditAck.value = false;
        return;
      }
      awaitingEditAck.value = true;
      const sent = sendGameAction('submit_answer', { text });
      if (sent) {
        playSfx('submit');
      } else {
        awaitingEditAck.value = false;
      }
    };

    const startEdit = () => {
      draft.value = mySubmission.value || '';
      isEditing.value = true;
      awaitingEditAck.value = false;
    };

    const cancelEdit = () => {
      isEditing.value = false;
      awaitingEditAck.value = false;
    };

    const togglePick = (ans) => {
      if (!ans || ans.isMine || hasVoted.value) return;
      playSfx('click');

      if (goldId.value === ans.id) {
        goldId.value = null;
        return;
      }
      if (silverId.value === ans.id) {
        silverId.value = null;
        return;
      }

      if (!goldId.value) {
        goldId.value = ans.id;
        return;
      }

      if (needsSilver.value) {
        silverId.value = ans.id;
      } else {
        goldId.value = ans.id;
      }
    };

    const clearVotes = () => {
      playSfx('click');
      goldId.value = null;
      silverId.value = null;
    };

    const submitVote = () => {
      if (!canSubmitVote.value) return;
      const payload = {
        goldId: goldId.value,
        silverId: needsSilver.value ? silverId.value : null,
      };
      if (sendGameAction('vote', payload)) {
        playSfx('submit');
      }
    };

    const slotSnippet = (id) => {
      const a = answerById(id);
      if (!a) return '';
      return a.text.length > 34 ? a.text.slice(0, 34) + '…' : a.text;
    };

    return {
      MAX_LEN,
      phase,
      round,
      totalRounds,
      isPersonalRoast,
      isFinal,
      roastTargetName,
      amIRoastTarget,
      timerRemaining,
      isUrgent,
      botEnabled,
      players,
      answers,
      hasSubmitted,
      mySubmission,
      hasVoted,
      myGoldId,
      mySilverId,
      myScore,
      myLastDelta,
      promptSegments,
      submittedCount,
      votedCount,
      otherAnswers,
      needsSilver,
      draft,
      isEditing,
      draftLength,
      canSubmitAnswer,
      goldId,
      silverId,
      canSubmitVote,
      goldPts,
      silverPts,
      myAnswer,
      botAnswer,
      topAnswer,
      wasFooledByBot,
      myRank,
      deltaFlavor,
      answerById,
      slotSnippet,
      submitAnswer,
      startEdit,
      cancelEdit,
      togglePick,
      clearVotes,
      submitVote,
    };
  },
  template: `
    <div class="party-phone-card roast-ph-wrap" aria-label="Trybunał Chamstwa — Kontroler">
      <div class="roast-ph-head">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="roast-ph-round">RUNDA {{ round }} / {{ totalRounds }}</span>
          <span v-if="isFinal" class="roast-ph-final-badge">⚡ FINAŁ 2×</span>
        </div>
        <span
          v-if="phase !== 'finished'"
          class="roast-ph-timer"
          :class="{ 'is-urgent': isUrgent }"
        >
          {{ timerRemaining }}s
        </span>
      </div>

      <div v-if="isPersonalRoast && roastTargetName" class="roast-ph-personal-badge">
        <template v-if="amIRoastTarget">
          🔥 PERSONAL ROAST: TO O TOBIE! (Trzymaj gardę)
        </template>
        <template v-else>
          🔥 PERSONAL ROAST: {{ roastTargetName }}
        </template>
      </div>

      <div class="roast-ph-prompt" :class="{ 'is-personal': isPersonalRoast }">
        <template v-for="(seg, idx) in promptSegments" :key="idx">
          <span v-if="seg.isTarget" class="roast-ph-target">{{ seg.text }}</span>
          <template v-else>{{ seg.text }}</template>
        </template>
      </div>

      <!-- WRITING -->
      <template v-if="phase === 'writing'">
        <div v-if="hasSubmitted && !isEditing" class="roast-ph-submitted-box">
          <div style="font-weight:900; color:#bef264;">✅ Riposta poszła na salę!</div>
          <div class="roast-ph-quote">„{{ mySubmission }}”</div>
          <div class="roast-ph-muted">
            Gotowych: {{ submittedCount }} / {{ players.length }}
            <span v-if="botEnabled"> · Janusz Bot też już coś knuje…</span>
          </div>
          <button type="button" class="phone-btn btn-secondary" @click="startEdit">
            Popraw ripostę
          </button>
        </div>

        <template v-else>
          <textarea
            v-model="draft"
            class="textarea roast-ph-textarea"
            :maxlength="MAX_LEN"
            rows="4"
            placeholder="Walnij ostrą ripostę bez litości…"
            aria-label="Twoja riposta"
          ></textarea>

          <div class="roast-ph-counter-row">
            <span>{{ botEnabled ? '🤖 Janusz Bot czai się w puli' : 'Bez bota — sami swoi' }}</span>
            <span
              class="roast-ph-counter"
              :class="{ 'is-near': draftLength >= 115 && draftLength < MAX_LEN, 'is-max': draftLength >= MAX_LEN }"
            >
              {{ draftLength }} / {{ MAX_LEN }}
            </span>
          </div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!canSubmitAnswer"
            @click="submitAnswer"
          >
            WYŚLIJ RIPOSTĘ
          </button>

          <button
            v-if="hasSubmitted && isEditing"
            type="button"
            class="btn btn-ghost btn-sm"
            @click="cancelEdit"
          >
            Anuluj poprawkę
          </button>
        </template>
      </template>

      <!-- VOTING -->
      <template v-else-if="phase === 'voting'">
        <div v-if="hasVoted" class="roast-ph-submitted-box">
          <div style="font-weight:900; color:#bef264;">✅ Głosy zatwierdzone!</div>
          <div v-if="myGoldId && answerById(myGoldId)" class="roast-ph-quote" style="color:#fef08a;">
            🥇 „{{ answerById(myGoldId).text }}”
          </div>
          <div v-if="mySilverId && answerById(mySilverId)" class="roast-ph-quote" style="color:#e2e8f0; font-size:0.95rem;">
            🥈 „{{ answerById(mySilverId).text }}”
          </div>
          <div class="roast-ph-muted">
            Zagłosowało: {{ votedCount }} / {{ players.length }} — patrz na TV!
          </div>
        </div>

        <template v-else>
          <div class="roast-ph-slots" :class="{ 'is-single': !needsSilver }">
            <div class="roast-ph-slot" :class="{ 'is-gold': Boolean(goldId) }">
              🥇 ZŁOTO (+{{ goldPts }}):
              <div style="margin-top:2px;">{{ goldId ? slotSnippet(goldId) : 'kliknij 1. kartę' }}</div>
            </div>
            <div v-if="needsSilver" class="roast-ph-slot" :class="{ 'is-silver': Boolean(silverId) }">
              🥈 SREBRO (+{{ silverPts }}):
              <div style="margin-top:2px;">{{ silverId ? slotSnippet(silverId) : 'kliknij 2. kartę' }}</div>
            </div>
          </div>

          <div v-if="!needsSilver && otherAnswers.length === 1" class="roast-ph-muted">
            Jest tylko 1 cudza riposta — wystarczy wskazać samo 🥇 ZŁOTO!
          </div>

          <div class="roast-ph-options">
            <button
              v-for="(ans, idx) in answers"
              :key="ans.id"
              type="button"
              class="phone-option-btn roast-ph-opt"
              :class="{
                'is-mine': ans.isMine,
                'is-gold': !ans.isMine && goldId === ans.id,
                'is-silver': !ans.isMine && silverId === ans.id,
              }"
              :disabled="ans.isMine"
              @click="togglePick(ans)"
            >
              <div class="roast-ph-opt-top">
                <span class="roast-ph-opt-tag">#{{ idx + 1 }}</span>
                <span v-if="ans.isMine" class="roast-ph-opt-tag">🔒 TWOJA RIPOSTA</span>
                <span v-else-if="goldId === ans.id" class="roast-ph-opt-tag">🥇 ZŁOTO</span>
                <span v-else-if="silverId === ans.id" class="roast-ph-opt-tag">🥈 SREBRO</span>
              </div>
              <div class="roast-ph-opt-text">„{{ ans.text }}”</div>
            </button>
          </div>

          <button
            type="button"
            class="phone-btn btn-gold"
            :disabled="!canSubmitVote"
            @click="submitVote"
          >
            ZATWIERDŹ GŁOSY
          </button>

          <button
            v-if="goldId || silverId"
            type="button"
            class="btn btn-ghost btn-sm"
            @click="clearVotes"
          >
            Wyczyść wybór
          </button>
        </template>
      </template>

      <!-- REVEAL -->
      <template v-else-if="phase === 'reveal'">
        <div class="roast-ph-delta-card" :class="{ 'is-zero': !(myLastDelta > 0) }">
          <div style="font-size:0.82rem; font-weight:900; letter-spacing:0.08em; text-transform:uppercase; color:var(--p-muted);">
            Zysk rundy
          </div>
          <div class="roast-ph-delta-num">
            {{ myLastDelta > 0 ? '+' + myLastDelta : '0' }} pkt
          </div>
          <div style="font-size:0.9rem; font-weight:800;">{{ deltaFlavor }}</div>
          <div class="roast-ph-total">
            Twój wynik: <strong>{{ myScore }} pkt</strong>
            <span v-if="myRank" style="color:var(--p-muted);"> · #{{ myRank }}</span>
          </div>
        </div>

        <div v-if="wasFooledByBot" class="roast-ph-fooled">
          🤡 Dałeś się nabrać Janusz Botowi! Klasyka gatunku.
        </div>

        <div v-if="myAnswer" class="roast-ph-my-card">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; font-size:0.82rem; font-weight:900; color:var(--p-muted);">
            <span>TWOJA RIPOSTA</span>
            <span style="color:var(--p-lime); font-family:var(--font-mono);">
              +{{ myAnswer.pointsEarned || 0 }} pkt
            </span>
          </div>
          <div class="roast-ph-quote">„{{ myAnswer.text }}”</div>
          <div style="font-size:0.82rem; color:var(--p-muted); font-weight:800;">
            {{ myAnswer.goldVotes || 0 }}× 🥇 · {{ myAnswer.silverVotes || 0 }}× 🥈
            <span v-if="myAnswer.goldenTongue" style="color:#fbcfe8;"> · ✨ Złoty Język (+{{ myAnswer.bonusPoints }})</span>
          </div>
        </div>

        <div v-if="botAnswer && botAnswer.isBot" class="roast-ph-my-card is-bot">
          <div style="font-size:0.82rem; font-weight:900; color:#fef08a;">
            🤖 JANUSZ BOT WRZUCIŁ:
          </div>
          <div class="roast-ph-quote">„{{ botAnswer.text }}”</div>
        </div>

        <div v-else-if="topAnswer && !topAnswer.isMine && topAnswer.pointsEarned > 0" class="roast-ph-my-card">
          <div style="font-size:0.82rem; font-weight:900; color:var(--p-gold);">
            👑 LIDER RUNDY: {{ topAnswer.authorName }} (+{{ topAnswer.pointsEarned }} pkt)
          </div>
          <div class="roast-ph-quote">„{{ topAnswer.text }}”</div>
        </div>

        <div class="roast-ph-muted">Patrz na TV — zaraz kolejna runda!</div>
      </template>

      <!-- FINISHED -->
      <div v-else class="roast-ph-delta-card">
        <div style="font-size:0.85rem; font-weight:900; letter-spacing:0.08em; text-transform:uppercase; color:var(--p-muted);">
          Koniec gry
        </div>
        <div class="roast-ph-delta-num">{{ myScore }} pkt</div>
        <div v-if="myRank" class="roast-ph-total">Twoje miejsce: <strong>#{{ myRank }}</strong></div>
        <div class="roast-ph-muted">Sprawdź podium i nagrody na ekranie TV!</div>
      </div>
    </div>
  `,
};
