import { computed, watch } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const VIBE_LABELS = {
  polska: { text: 'PL', emoji: '🇵🇱', color: '#facc15', bg: 'rgba(250, 204, 21, 0.14)', border: 'rgba(250, 204, 21, 0.38)' },
  melanz: { text: 'MELANŻ', emoji: '🍻', color: '#f472b6', bg: 'rgba(236, 72, 153, 0.16)', border: 'rgba(236, 72, 153, 0.42)' },
  chaos: { text: 'CHAOS', emoji: '💥', color: '#f87171', bg: 'rgba(239, 68, 68, 0.16)', border: 'rgba(239, 68, 68, 0.42)' },
};

const OUTCOME_META = {
  rat_panic_win: {
    winner: 'rat',
    badge: 'PANIC GUESS — TRAFIONY',
    fallbackLabel: 'SZCZUR ROZJEBAŁ SYSTEM!',
    accent: '#ef4444',
    glow: '0 0 42px rgba(239, 68, 68, 0.48)',
    bg: 'linear-gradient(145deg, rgba(127, 29, 29, 0.56), rgba(11, 16, 38, 0.94))',
  },
  rat_last_chance_win: {
    winner: 'rat',
    badge: 'OSTATNIA SZANSA — TRAFIONA',
    fallbackLabel: 'CUD Z KANALIZACJI!',
    accent: '#f59e0b',
    glow: '0 0 42px rgba(245, 158, 11, 0.42)',
    bg: 'linear-gradient(145deg, rgba(120, 53, 15, 0.52), rgba(11, 16, 38, 0.94))',
  },
  rat_escaped: {
    winner: 'rat',
    badge: 'ZŁY WYROK / REMIS',
    fallbackLabel: 'SZCZUR WYŚLIZGAŁ SIĘ Z PUŁAPKI!',
    accent: '#ef4444',
    glow: '0 0 42px rgba(239, 68, 68, 0.42)',
    bg: 'linear-gradient(145deg, rgba(127, 29, 29, 0.46), rgba(11, 16, 38, 0.94))',
  },
  rat_panic_fail: {
    winner: 'locals',
    badge: 'PANIC GUESS — PUDŁO',
    fallbackLabel: 'SZCZUR SIĘ SAM WYSPRZĘGLIŁ!',
    accent: '#06b6d4',
    glow: '0 0 42px rgba(6, 182, 212, 0.42)',
    bg: 'linear-gradient(145deg, rgba(8, 51, 68, 0.62), rgba(11, 16, 38, 0.94))',
  },
  rat_caught: {
    winner: 'locals',
    badge: 'ZŁAPANY NA GORĄCYM',
    fallbackLabel: 'SZCZUR UDUPIONY!',
    accent: '#84cc16',
    glow: '0 0 42px rgba(132, 204, 22, 0.42)',
    bg: 'linear-gradient(145deg, rgba(26, 46, 5, 0.62), rgba(11, 16, 38, 0.94))',
  },
};

function formatClock(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export default {
  name: 'RatTv',
  props: {
    hub: { type: Object, default: null },
    game: { type: Object, default: null },
  },
  setup(props) {
    const phase = computed(() => props.game?.phase || 'discussion');
    const roundNumber = computed(() => Number(props.game?.roundNumber || 1));
    const totalRounds = computed(() => Number(props.game?.totalRounds || 3));
    const isLastRound = computed(() => roundNumber.value >= totalRounds.value);

    const timeRemainingSec = computed(() => Math.max(0, Number(props.game?.timeRemainingSec ?? 0)));
    const phaseDurationSec = computed(() => Math.max(0.1, Number(props.game?.phaseDurationSec || 1)));
    const lastChanceTotalSec = computed(() => Math.max(1, Math.round(Number(props.game?.phaseDurationSec || 15))));

    const timerText = computed(() => formatClock(timeRemainingSec.value));
    const timerPercent = computed(() => Math.max(0, Math.min(100, (timeRemainingSec.value / phaseDurationSec.value) * 100)));
    const isUrgent = computed(() => {
      if (phase.value === 'rat_last_chance') return true;
      if (phase.value === 'voting') return timeRemainingSec.value <= 8;
      if (phase.value === 'discussion') return timeRemainingSec.value <= 20;
      return false;
    });

    const players = computed(() => Array.isArray(props.game?.players) ? props.game.players : []);
    const playersById = computed(() => {
      const map = new Map();
      for (const p of players.value) {
        if (p && p.id) map.set(p.id, p);
      }
      return map;
    });

    const candidateLocations = computed(() =>
      Array.isArray(props.game?.candidateLocations) ? props.game.candidateLocations : []
    );

    const fromPlayer = computed(() => playersById.value.get(props.game?.questionFromId) || null);
    const toPlayer = computed(() => playersById.value.get(props.game?.questionToId) || null);

    const votedIdsSet = computed(() => {
      const set = new Set();
      if (Array.isArray(props.game?.votedPlayerIds)) {
        for (const id of props.game.votedPlayerIds) set.add(id);
      }
      for (const p of players.value) {
        if (p && p.hasVoted) set.add(p.id);
      }
      return set;
    });

    const votedCount = computed(() => {
      if (typeof props.game?.votedCount === 'number') return props.game.votedCount;
      return votedIdsSet.value.size;
    });

    const totalPlayers = computed(() => {
      if (typeof props.game?.totalPlayers === 'number') return props.game.totalPlayers;
      return players.value.length;
    });

    const reveal = computed(() => props.game?.reveal || null);
    const outcome = computed(() => props.game?.outcome || reveal.value?.outcome || '');
    const outcomeLabel = computed(() =>
      props.game?.outcomeLabel || reveal.value?.outcomeLabel || outcomeMeta.value.fallbackLabel
    );
    const outcomeDetail = computed(() =>
      props.game?.outcomeDetail || reveal.value?.outcomeDetail || ''
    );
    const outcomeMeta = computed(() => OUTCOME_META[outcome.value] || OUTCOME_META.rat_escaped);

    const ratPlayerId = computed(() => props.game?.ratPlayerId || reveal.value?.ratPlayerId || '');
    const ratPlayerName = computed(() => props.game?.ratPlayerName || reveal.value?.ratPlayerName || '???');
    const ratPlayer = computed(() => playersById.value.get(ratPlayerId.value) || null);

    const secretLocationId = computed(() => props.game?.secretLocationId || reveal.value?.secretLocationId || '');
    const secretLocationName = computed(() => props.game?.secretLocationName || reveal.value?.secretLocationName || '???');
    const secretLocationVibe = computed(() => reveal.value?.secretLocationVibe || '');
    const guessedLocationId = computed(() => reveal.value?.guessedLocationId || null);
    const guessedLocationName = computed(() => reveal.value?.guessedLocationName || null);
    const guessWasRight = computed(() =>
      Boolean(guessedLocationId.value && secretLocationId.value && guessedLocationId.value === secretLocationId.value)
    );

    const revealRoles = computed(() => {
      const list = props.game?.roles || reveal.value?.roles;
      return Array.isArray(list) ? list : [];
    });

    const revealVotes = computed(() => {
      const list = props.game?.votes || reveal.value?.votes;
      return Array.isArray(list) ? list : [];
    });

    const voteCounts = computed(() => props.game?.voteCounts || reveal.value?.voteCounts || {});
    const deltas = computed(() => props.game?.deltas || reveal.value?.deltas || {});

    const standings = computed(() => Array.isArray(props.game?.standings) ? props.game.standings : []);
    const awards = computed(() => Array.isArray(props.game?.awards) ? props.game.awards : []);

    const phaseLabel = computed(() => {
      switch (phase.value) {
        case 'discussion': return 'POKÓJ PRZESŁUCHAŃ';
        case 'voting': return 'GŁOSOWANIE';
        case 'rat_last_chance': return 'OSTATNIA SZANSA';
        case 'round_result': return 'UJAWNIENIE RUNDY';
        case 'finished': return 'KONIEC ŚLEDZTWA';
        default: return 'PRZESŁUCHANIE';
      }
    });

    const stageStyle = computed(() => ({
      background:
        phase.value === 'rat_last_chance'
          ? 'radial-gradient(ellipse 1000px 560px at 50% 0%, rgba(239, 68, 68, 0.36), transparent 64%), radial-gradient(ellipse 800px 520px at 50% 100%, rgba(127, 29, 29, 0.28), transparent 65%), linear-gradient(165deg, #16060b 0%, #0a0e20 55%, #1d070f 100%)'
          : 'radial-gradient(ellipse 980px 440px at 50% -6%, rgba(239, 68, 68, 0.24), transparent 64%), radial-gradient(ellipse 840px 520px at 100% 100%, rgba(23, 37, 84, 0.62), transparent 60%), linear-gradient(165deg, #060916 0%, #0a1026 54%, #150912 100%)',
      border:
        phase.value === 'rat_last_chance'
          ? '2px solid rgba(239, 68, 68, 0.78)'
          : '1px solid rgba(239, 68, 68, 0.36)',
      boxShadow:
        phase.value === 'rat_last_chance'
          ? '0 24px 80px rgba(0, 0, 0, 0.72), 0 0 60px rgba(239, 68, 68, 0.28), inset 0 0 80px rgba(239, 68, 68, 0.14)'
          : '0 22px 64px rgba(0, 0, 0, 0.62), inset 0 1px 0 rgba(239, 68, 68, 0.18)',
      gap: '18px',
      padding: '22px 26px',
    }));

    const vibeInfo = (vibe) => VIBE_LABELS[String(vibe || 'polska').toLowerCase()] || {
      text: String(vibe || 'PL').toUpperCase(),
      emoji: '📍',
      color: '#cbd5e1',
      bg: 'rgba(148, 163, 184, 0.14)',
      border: 'rgba(148, 163, 184, 0.32)',
    };

    const hasVoted = (playerId) => votedIdsSet.value.has(playerId);

    const voteCountFor = (playerId) => Number(voteCounts.value?.[playerId] || 0);

    const formatDelta = (val) => {
      const n = Number(val || 0);
      return n > 0 ? `+${n} pkt` : `${n} pkt`;
    };

    const triggerNextQuestion = () => {
      playSfx('click');
      sendGameAction('next_question', {});
    };

    const triggerStartVoting = () => {
      playSfx('click');
      sendGameAction('skip_timer', {});
    };

    const triggerSkipTimer = () => {
      playSfx('click');
      sendGameAction('skip_timer', {});
    };

    const triggerNextRound = () => {
      playSfx('click');
      sendGameAction('next', {});
    };

    watch(
      () => props.game?.phase,
      (next, prev) => {
        if (!next || next === prev) return;
        if (next === 'voting') {
          playSfx('siren');
        } else if (next === 'rat_last_chance') {
          playSfx('organSting');
        } else if (next === 'round_result') {
          const out = props.game?.outcome || props.game?.reveal?.outcome || '';
          if (out === 'rat_caught' || out === 'rat_panic_fail') {
            playSfx('fanfare');
          } else {
            playSfx('vineBoom');
          }
        }
      }
    );

    watch(
      () => props.game?.timeRemainingSec,
      (sec, prev) => {
        if (typeof sec !== 'number' || sec === prev) return;
        if (sec > 0 && sec <= 5 && (phase.value === 'rat_last_chance' || phase.value === 'voting')) {
          playSfx('countdown');
        }
      }
    );

    return {
      phase,
      phaseLabel,
      roundNumber,
      totalRounds,
      isLastRound,
      timeRemainingSec,
      lastChanceTotalSec,
      timerText,
      timerPercent,
      isUrgent,
      players,
      candidateLocations,
      fromPlayer,
      toPlayer,
      votedCount,
      totalPlayers,
      reveal,
      outcome,
      outcomeLabel,
      outcomeDetail,
      outcomeMeta,
      ratPlayer,
      ratPlayerId,
      ratPlayerName,
      secretLocationId,
      secretLocationName,
      secretLocationVibe,
      guessedLocationName,
      guessWasRight,
      revealRoles,
      revealVotes,
      voteCounts,
      deltas,
      standings,
      awards,
      stageStyle,
      vibeInfo,
      hasVoted,
      voteCountFor,
      formatDelta,
      triggerNextQuestion,
      triggerStartVoting,
      triggerSkipTimer,
      triggerNextRound,
    };
  },
  template: `
    <div class="tv-stage" :style="stageStyle">
      <!-- TOP INTERROGATION HEADER -->
      <div class="tv-stage-head" style="align-items: center;">
        <div style="display:flex; align-items:center; gap:14px; flex-wrap:wrap;">
          <div style="display:inline-flex; align-items:center; gap:10px; padding:8px 16px; border-radius:14px; background:rgba(239,68,68,0.18); border:1.5px solid rgba(239,68,68,0.58); box-shadow:0 0 24px rgba(239,68,68,0.22);">
            <span style="font-size:1.65rem; line-height:1;">🐀</span>
            <span style="font-weight:900; font-size:1.25rem; letter-spacing:0.06em; color:#fecaca;">SZCZUR W POKOJU</span>
          </div>
          <span style="padding:7px 14px; border-radius:999px; background:rgba(15,23,42,0.88); border:1px solid rgba(255,255,255,0.16); font-weight:800; font-size:0.95rem; letter-spacing:0.08em; color:#e2e8f0;">
            RUNDA {{ roundNumber }} / {{ totalRounds }}
          </span>
          <span style="padding:7px 14px; border-radius:999px; background:rgba(239,68,68,0.12); border:1px solid rgba(239,68,68,0.36); font-weight:900; font-size:0.86rem; letter-spacing:0.12em; color:#fca5a5;">
            ● {{ phaseLabel }}
          </span>
        </div>

        <div v-if="phase !== 'finished'" style="display:flex; align-items:center; gap:12px;">
          <div
            class="tv-timer-pill"
            :class="{ 'is-urgent': isUrgent }"
            style="font-size: clamp(1.6rem, 2.8vw, 2.4rem); padding: 8px 20px; border-radius: 16px; font-variant-numeric: tabular-nums; min-width: 118px; text-align:center;"
          >
            {{ timerText }}
          </div>
        </div>
      </div>

      <!-- TIMER BAR -->
      <div v-if="phase !== 'finished'" class="tv-timer-bar" style="height:14px; background:rgba(15,23,42,0.9); border:1px solid rgba(255,255,255,0.08);">
        <div
          class="tv-timer-fill"
          :style="{
            width: timerPercent + '%',
            background: phase === 'rat_last_chance'
              ? 'linear-gradient(90deg, #991b1b, #ef4444, #f87171)'
              : 'linear-gradient(90deg, #06b6d4, #facc15, #ef4444)'
          }"
        ></div>
      </div>

      <!-- ===================== PHASE: DISCUSSION ===================== -->
      <template v-if="phase === 'discussion'">
        <div style="display:grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap:20px; flex:1; align-items:stretch;">
          <!-- LEFT: DRAMATIC INTERROGATION QUESTION CARD -->
          <div style="display:flex; flex-direction:column; gap:16px; justify-content:space-between;">
            <div style="position:relative; flex:1; border-radius:26px; padding:clamp(24px, 3vw, 40px); background:radial-gradient(ellipse 680px 300px at 50% 0%, rgba(239,68,68,0.22), transparent 65%), linear-gradient(160deg, rgba(12,18,40,0.96), rgba(20,10,20,0.96)); border:2px solid rgba(239,68,68,0.52); box-shadow:0 18px 48px rgba(0,0,0,0.55), 0 0 38px rgba(239,68,68,0.16); display:flex; flex-direction:column; justify-content:space-between; gap:22px;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                <span style="display:inline-flex; align-items:center; gap:8px; padding:6px 14px; border-radius:999px; background:rgba(239,68,68,0.24); border:1px solid rgba(239,68,68,0.62); color:#fecaca; font-weight:900; font-size:0.88rem; letter-spacing:0.14em;">
                  🔦 PYTANIE KONTROLNE #{{ game?.questionNumber || 1 }}
                </span>
                <span style="font-family:var(--font-mono); font-size:0.92rem; font-weight:800; color:#94a3b8; background:rgba(0,0,0,0.38); padding:6px 12px; border-radius:10px; border:1px solid rgba(255,255,255,0.1);">
                  Nowe za {{ game?.nextQuestionInSec ?? 0 }}s
                </span>
              </div>

              <!-- FROM -> TO SPOTLIGHT -->
              <div style="display:flex; align-items:center; justify-content:center; gap:18px; flex-wrap:wrap;">
                <div style="display:inline-flex; align-items:center; gap:12px; padding:12px 20px; border-radius:18px; background:rgba(6,182,212,0.14); border:2px solid rgba(6,182,212,0.52); max-width:100%;">
                  <span v-if="fromPlayer?.avatar" style="font-size:1.85rem; line-height:1;">{{ fromPlayer.avatar }}</span>
                  <div style="text-align:left;">
                    <div style="font-size:0.72rem; font-weight:900; letter-spacing:0.14em; color:#67e8f9;">PYTA</div>
                    <div style="font-size:clamp(1.25rem, 2.2vw, 1.85rem); font-weight:900; color:#f8fafc;">
                      {{ game?.questionFromName || 'Ktoś' }}
                    </div>
                  </div>
                </div>

                <span style="font-size:clamp(2rem, 3.4vw, 3rem); font-weight:900; color:#ef4444; text-shadow:0 0 22px rgba(239,68,68,0.65); line-height:1;">→</span>

                <div style="display:inline-flex; align-items:center; gap:12px; padding:12px 20px; border-radius:18px; background:rgba(239,68,68,0.16); border:2px solid rgba(239,68,68,0.62); max-width:100%;">
                  <span v-if="toPlayer?.avatar" style="font-size:1.85rem; line-height:1;">{{ toPlayer.avatar }}</span>
                  <div style="text-align:left;">
                    <div style="font-size:0.72rem; font-weight:900; letter-spacing:0.14em; color:#fca5a5;">POD ŚCIANĄ</div>
                    <div style="font-size:clamp(1.25rem, 2.2vw, 1.85rem); font-weight:900; color:#f8fafc;">
                      {{ game?.questionToName || 'Ktoś' }}
                    </div>
                  </div>
                </div>
              </div>

              <!-- ACTIVE QUESTION -->
              <div style="text-align:center; padding:18px 14px; border-radius:20px; background:rgba(4,7,18,0.58); border:1px solid rgba(255,255,255,0.12);">
                <div style="font-size:clamp(1.7rem, 3.1vw, 2.95rem); font-weight:900; line-height:1.18; letter-spacing:-0.02em; color:#f7f4ec;">
                  „{{ game?.activeQuestion || 'Kto tu ściemnia?' }}”
                </div>
              </div>

              <!-- HUGE CLOCK ECHO & STATUS -->
              <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
                <div style="display:flex; align-items:center; gap:12px;">
                  <span style="font-family:var(--font-mono); font-size:clamp(2.2rem, 3.6vw, 3.4rem); font-weight:900; line-height:1; font-variant-numeric:tabular-nums;" :style="{ color: isUrgent ? '#f87171' : '#facc15', textShadow: isUrgent ? '0 0 26px rgba(239,68,68,0.55)' : '0 0 22px rgba(250,204,21,0.32)' }">
                    {{ timerText }}
                  </span>
                  <div style="font-size:0.9rem; font-weight:700; color:#94a3b8; line-height:1.3;">
                    <div v-if="game?.canCallVote" style="color:#86efac;">Telefonowe „OSKARŻAM!” aktywne</div>
                    <div v-else style="color:#fca5a5;">Oskarżenie odblokuje się za {{ game?.callVoteCooldownSec ?? 0 }}s</div>
                    <div>Przesłuchujcie bez litości.</div>
                  </div>
                </div>

                <!-- HOST BUTTONS -->
                <div style="display:flex; gap:10px; flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-lg" @click="triggerNextQuestion" style="border:1.5px solid rgba(255,255,255,0.22); background:rgba(15,23,42,0.92); font-weight:800;">
                    🎲 Losuj inne pytanie
                  </button>
                  <button type="button" class="btn btn-danger-neon btn-lg" @click="triggerStartVoting" style="box-shadow:0 8px 26px rgba(239,68,68,0.38);">
                    🚨 Rozpocznij głosowanie
                  </button>
                </div>
              </div>
            </div>

            <!-- PLAYERS IN ROOM STRIP -->
            <div class="tv-players-strip" style="justify-content:flex-start;">
              <div
                v-for="p in players"
                :key="p.id"
                class="tv-player-chip"
                :style="{
                  borderColor: p.id === game?.questionToId ? '#ef4444' : (p.id === game?.questionFromId ? '#06b6d4' : 'rgba(255,255,255,0.14)'),
                  background: p.id === game?.questionToId ? 'rgba(239,68,68,0.16)' : (p.id === game?.questionFromId ? 'rgba(6,182,212,0.14)' : 'rgba(15,23,42,0.78)'),
                  opacity: p.isConnected === false ? 0.48 : 1
                }"
              >
                <span style="font-size:1.35rem; line-height:1;">{{ p.avatar || '💀' }}</span>
                <span>{{ p.name }}</span>
                <span style="font-family:var(--font-mono); font-size:0.86rem; color:#facc15;">{{ p.score ?? 0 }}</span>
              </div>
            </div>
          </div>

          <!-- RIGHT: 12 CANDIDATE LOCATIONS OVERVIEW -->
          <div style="border-radius:26px; padding:22px; background:rgba(9,14,32,0.88); border:1.5px solid rgba(148,163,184,0.2); display:flex; flex-direction:column; gap:14px;">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px;">
              <div style="font-size:1.1rem; font-weight:900; letter-spacing:0.08em; color:#e2e8f0;">
                📍 LISTA {{ candidateLocations.length }} LOKACJI
              </div>
              <span style="font-size:0.8rem; font-weight:700; color:#94a3b8;">Jedna z nich jest prawdziwa</span>
            </div>

            <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:10px; flex:1; align-content:start;">
              <div
                v-for="loc in candidateLocations"
                :key="loc.id"
                style="padding:14px 14px; border-radius:14px; background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.14); display:flex; flex-direction:column; gap:6px; justify-content:center; min-height:76px;"
              >
                <div style="font-size:clamp(1rem, 1.35vw, 1.24rem); font-weight:800; line-height:1.2; color:#f8fafc;">
                  {{ loc.name }}
                </div>
                <div>
                  <span
                    :style="{
                      display:'inline-flex',
                      alignItems:'center',
                      gap:'4px',
                      padding:'2px 8px',
                      borderRadius:'999px',
                      fontSize:'0.7rem',
                      fontWeight:'900',
                      letterSpacing:'0.08em',
                      color: vibeInfo(loc.vibe).color,
                      background: vibeInfo(loc.vibe).bg,
                      border: '1px solid ' + vibeInfo(loc.vibe).border
                    }"
                  >
                    {{ vibeInfo(loc.vibe).emoji }} {{ vibeInfo(loc.vibe).text }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- ===================== PHASE: VOTING ===================== -->
      <template v-else-if="phase === 'voting'">
        <div style="flex:1; display:flex; flex-direction:column; justify-content:space-between; gap:22px;">
          <div style="text-align:center; padding:26px 24px; border-radius:26px; background:radial-gradient(ellipse 680px 260px at 50% 0%, rgba(239,68,68,0.28), transparent 70%), rgba(10,15,34,0.92); border:2px solid rgba(239,68,68,0.58); box-shadow:0 0 38px rgba(239,68,68,0.2);">
            <div style="font-size:0.95rem; font-weight:900; letter-spacing:0.18em; color:#fca5a5; margin-bottom:8px;">
              🚨 CZAS NA WYROK
            </div>
            <div style="font-size:clamp(2rem, 3.8vw, 3.4rem); font-weight:900; line-height:1.1; letter-spacing:-0.02em; color:#f8fafc;">
              WSKAŻCIE SZCZURA NA TELEFONACH!
            </div>
            <div v-if="game?.voteCallerName" style="margin-top:10px; font-size:1.15rem; font-weight:800; color:#facc15;">
              Głosowanie wywołał: {{ game.voteCallerName }}
            </div>

            <div style="margin-top:18px; display:flex; align-items:center; justify-content:center; gap:18px; flex-wrap:wrap;">
              <div style="padding:10px 22px; border-radius:14px; background:rgba(0,0,0,0.45); border:1.5px solid rgba(132,204,22,0.55); font-size:1.35rem; font-weight:900; color:#bef264; font-variant-numeric:tabular-nums;">
                ZAGŁOSOWAŁO: {{ votedCount }} / {{ totalPlayers }}
              </div>
              <div style="font-family:var(--font-mono); font-size:1.5rem; font-weight:900; color:#f87171;">
                ⏱ {{ timerText }}
              </div>
            </div>
          </div>

          <!-- PLAYER VOTE STATUS GRID -->
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:16px;">
            <div
              v-for="p in players"
              :key="p.id"
              :style="{
                padding:'22px 20px',
                borderRadius:'20px',
                display:'flex',
                alignItems:'center',
                gap:'16px',
                background: hasVoted(p.id)
                  ? 'linear-gradient(145deg, rgba(26,46,5,0.68), rgba(10,15,34,0.92))'
                  : 'rgba(10,15,34,0.86)',
                border: hasVoted(p.id)
                  ? '2px solid #84cc16'
                  : '2px solid rgba(255,255,255,0.14)',
                boxShadow: hasVoted(p.id) ? '0 0 26px rgba(132,204,22,0.22)' : 'none',
                opacity: p.isConnected === false ? 0.5 : 1,
                transition: 'all 0.2s ease'
              }"
            >
              <div
                class="party-player-avatar"
                :style="{ width:'58px', height:'58px', fontSize:'2rem', borderRadius:'16px', background: p.color || '#ef4444' }"
              >
                {{ p.avatar || '💀' }}
              </div>
              <div style="min-width:0; flex:1;">
                <div style="font-size:1.35rem; font-weight:900; color:#f8fafc; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                  {{ p.name }}
                </div>
                <div
                  style="font-size:0.9rem; font-weight:900; letter-spacing:0.08em; margin-top:4px;"
                  :style="{ color: hasVoted(p.id) ? '#bef264' : '#94a3b8' }"
                >
                  {{ hasVoted(p.id) ? '✓ ZAGŁOSOWAŁ' : (p.isConnected === false ? 'OFFLINE' : '⏳ ZASTANAWIA SIĘ...') }}
                </div>
              </div>
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
            <span style="color:#94a3b8; font-weight:700; font-size:1rem;">
              Remis lub brak głosów = Szczur ucieka i kosi +1200 pkt!
            </span>
            <button type="button" class="btn btn-secondary" @click="triggerSkipTimer" style="border:1px solid rgba(255,255,255,0.2);">
              Zakończ głosowanie teraz →
            </button>
          </div>
        </div>
      </template>

      <!-- ===================== PHASE: RAT LAST CHANCE ===================== -->
      <template v-else-if="phase === 'rat_last_chance'">
        <div style="flex:1; display:flex; flex-direction:column; gap:22px; justify-content:space-between;">
          <div style="text-align:center; padding:clamp(26px, 3vw, 40px) 24px; border-radius:26px; background:linear-gradient(145deg, rgba(153,27,27,0.72), rgba(24,8,16,0.96)); border:3px solid #ef4444; box-shadow:0 0 60px rgba(239,68,68,0.48); animation:pulseUrgent 0.85s ease-in-out infinite alternate;">
            <div style="font-size:1rem; font-weight:900; letter-spacing:0.22em; color:#fecaca; margin-bottom:10px;">
              🚨 ALARM KANALIZACYJNY • OSTATNIA SZANSA
            </div>
            <div style="font-size:clamp(2rem, 4.2vw, 3.8rem); font-weight:900; line-height:1.08; color:#fff; text-shadow:0 4px 28px rgba(0,0,0,0.65);">
              {{ (game?.accusedPlayerName || 'PODEJRZANY').toUpperCase() }} MA {{ lastChanceTotalSec }} SEKUND NA STRZAŁ LOKACJI!
            </div>
            <div style="margin-top:14px; display:inline-flex; align-items:center; gap:14px; padding:10px 26px; border-radius:999px; background:rgba(0,0,0,0.52); border:2px solid #fca5a5;">
              <span style="font-family:var(--font-mono); font-size:clamp(2rem, 3.4vw, 3.1rem); font-weight:900; color:#fef08a; font-variant-numeric:tabular-nums;">
                {{ timeRemainingSec }}s
              </span>
              <span style="font-size:1rem; font-weight:800; color:#fecaca; text-align:left;">
                Trafi = +900 pkt dla Szczura<br>Pudło = +700 pkt dla Miejscowych
              </span>
            </div>
          </div>

          <div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:12px;">
            <div
              v-for="loc in candidateLocations"
              :key="loc.id"
              style="padding:18px 14px; border-radius:16px; background:rgba(12,16,32,0.92); border:1.5px solid rgba(239,68,68,0.44); text-align:center; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; min-height:88px;"
            >
              <div style="font-size:clamp(1.05rem, 1.55vw, 1.38rem); font-weight:900; color:#f8fafc; line-height:1.2;">
                {{ loc.name }}
              </div>
              <span style="font-size:0.72rem; font-weight:800; letter-spacing:0.1em;" :style="{ color: vibeInfo(loc.vibe).color }">
                {{ vibeInfo(loc.vibe).emoji }} {{ vibeInfo(loc.vibe).text }}
              </span>
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
            <span style="font-size:1.05rem; font-weight:800; color:#fca5a5;">
              Miejscowi, mordy w kubeł! Nie zdradźcie gdzie jesteście!
            </span>
            <button type="button" class="btn btn-secondary" @click="triggerSkipTimer" style="border:1px solid rgba(255,255,255,0.2);">
              Pomiń odliczanie →
            </button>
          </div>
        </div>
      </template>

      <!-- ===================== PHASE: ROUND RESULT ===================== -->
      <template v-else-if="phase === 'round_result'">
        <div style="flex:1; display:flex; flex-direction:column; gap:18px; justify-content:space-between;">
          <!-- OUTCOME BANNER -->
          <div
            :style="{
              padding:'22px 28px',
              borderRadius:'24px',
              background: outcomeMeta.bg,
              border: '2px solid ' + outcomeMeta.accent,
              boxShadow: outcomeMeta.glow,
              textAlign:'center'
            }"
          >
            <div style="font-size:0.86rem; font-weight:900; letter-spacing:0.18em; margin-bottom:6px;" :style="{ color: outcomeMeta.accent }">
              {{ outcomeMeta.badge }}
            </div>
            <div style="font-size:clamp(2rem, 3.8vw, 3.3rem); font-weight:900; color:#f8fafc; line-height:1.08;">
              {{ outcomeLabel }}
            </div>
            <div v-if="outcomeDetail" style="margin-top:8px; font-size:clamp(1.05rem, 1.5vw, 1.32rem); font-weight:700; color:#e2e8f0;">
              {{ outcomeDetail }}
            </div>
          </div>

          <!-- BIG REVEAL DUO: RAT + SECRET LOCATION -->
          <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:16px;">
            <div style="padding:22px 24px; border-radius:22px; background:linear-gradient(155deg, rgba(127,29,29,0.5), rgba(10,15,34,0.92)); border:2px solid #ef4444; display:flex; align-items:center; gap:18px;">
              <div style="width:74px; height:74px; border-radius:20px; display:flex; align-items:center; justify-content:center; font-size:2.7rem; background:rgba(239,68,68,0.24); border:2px solid rgba(239,68,68,0.65); flex-shrink:0;">
                {{ ratPlayer?.avatar || '🐀' }}
              </div>
              <div>
                <div style="font-size:0.85rem; font-weight:900; letter-spacing:0.16em; color:#fca5a5;">SZCZUREM BYŁ</div>
                <div style="font-size:clamp(1.7rem, 2.8vw, 2.5rem); font-weight:900; color:#fff; line-height:1.1;">
                  {{ ratPlayerName }}
                </div>
              </div>
            </div>

            <div style="padding:22px 24px; border-radius:22px; background:linear-gradient(155deg, rgba(8,51,68,0.58), rgba(10,15,34,0.92)); border:2px solid #06b6d4; display:flex; align-items:center; gap:18px;">
              <div style="width:74px; height:74px; border-radius:20px; display:flex; align-items:center; justify-content:center; font-size:2.5rem; background:rgba(6,182,212,0.22); border:2px solid rgba(6,182,212,0.6); flex-shrink:0;">
                📍
              </div>
              <div style="min-width:0;">
                <div style="font-size:0.85rem; font-weight:900; letter-spacing:0.16em; color:#67e8f9;">TAJNA LOKACJA</div>
                <div style="font-size:clamp(1.6rem, 2.5vw, 2.3rem); font-weight:900; color:#fff; line-height:1.1;">
                  {{ secretLocationName }}
                </div>
                <div v-if="guessedLocationName" style="margin-top:6px; font-size:0.95rem; font-weight:800;" :style="{ color: guessWasRight ? '#bef264' : '#fca5a5' }">
                  Strzał Szczura: „{{ guessedLocationName }}” ({{ guessWasRight ? 'TRAFIONY!' : 'PUDŁO!' }})
                </div>
              </div>
            </div>
          </div>

          <!-- ROLES + DELTAS AND VOTES -->
          <div style="display:grid; grid-template-columns:minmax(0, 1.45fr) minmax(0, 1fr); gap:16px; flex:1; align-items:start;">
            <div style="padding:18px; border-radius:20px; background:rgba(10,15,34,0.88); border:1px solid rgba(255,255,255,0.14);">
              <div style="font-size:0.9rem; font-weight:900; letter-spacing:0.14em; color:#cbd5e1; margin-bottom:12px;">
                ROLE I PUNKTY ZA RUNDĘ
              </div>
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
                <div
                  v-for="r in revealRoles"
                  :key="r.playerId"
                  :style="{
                    padding:'12px 14px',
                    borderRadius:'14px',
                    display:'flex',
                    alignItems:'center',
                    gap:'12px',
                    background: r.isRat ? 'rgba(127,29,29,0.42)' : 'rgba(6,182,212,0.12)',
                    border: r.isRat ? '1.5px solid #ef4444' : '1px solid rgba(6,182,212,0.34)'
                  }"
                >
                  <span style="font-size:1.65rem; line-height:1;">{{ r.isRat ? '🐀' : (r.avatar || '💀') }}</span>
                  <div style="min-width:0; flex:1;">
                    <div style="font-weight:900; font-size:1.08rem; color:#f8fafc; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                      {{ r.playerName }}
                      <span v-if="voteCountFor(r.playerId) > 0" style="font-size:0.75rem; color:#fca5a5; margin-left:4px;">({{ voteCountFor(r.playerId) }} gł.)</span>
                    </div>
                    <div style="font-size:0.84rem; font-weight:800;" :style="{ color: r.isRat ? '#fca5a5' : '#67e8f9' }">
                      {{ r.role }}
                    </div>
                  </div>
                  <div style="text-align:right; flex-shrink:0;">
                    <div style="font-family:var(--font-mono); font-weight:900; font-size:1.06rem;" :style="{ color: (r.delta || 0) > 0 ? '#bef264' : '#64748b' }">
                      {{ formatDelta(r.delta) }}
                    </div>
                    <div style="font-family:var(--font-mono); font-size:0.78rem; color:#facc15;">
                      {{ r.totalScore ?? 0 }} razem
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div style="padding:18px; border-radius:20px; background:rgba(10,15,34,0.88); border:1px solid rgba(255,255,255,0.14);">
              <div style="font-size:0.9rem; font-weight:900; letter-spacing:0.14em; color:#cbd5e1; margin-bottom:12px;">
                🗳️ KTO NA KOGO DONIÓSŁ
              </div>
              <div v-if="revealVotes.length === 0" style="color:#94a3b8; font-weight:700; padding:14px; border-radius:12px; background:rgba(255,255,255,0.04); text-align:center;">
                Brak głosów — nikt się nie wychylił.
              </div>
              <div v-else style="display:flex; flex-direction:column; gap:8px;">
                <div
                  v-for="(v, idx) in revealVotes"
                  :key="v.voterId + '_' + idx"
                  :style="{
                    display:'flex',
                    alignItems:'center',
                    justifyContent:'space-between',
                    gap:'10px',
                    padding:'10px 12px',
                    borderRadius:'12px',
                    background: v.hitRat ? 'rgba(132,204,22,0.14)' : 'rgba(255,255,255,0.04)',
                    border: v.hitRat ? '1px solid rgba(132,204,22,0.45)' : '1px solid rgba(255,255,255,0.1)',
                    fontSize:'0.96rem',
                    fontWeight:'800'
                  }"
                >
                  <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                    <span style="color:#e2e8f0;">{{ v.voterName }}</span>
                    <span style="color:#ef4444; margin:0 6px;">→</span>
                    <span :style="{ color: v.hitRat ? '#fca5a5' : '#cbd5e1' }">{{ v.targetPlayerName }}</span>
                  </span>
                  <span style="font-size:0.78rem; font-weight:900; flex-shrink:0;" :style="{ color: v.hitRat ? '#bef264' : '#94a3b8' }">
                    {{ v.hitRat ? '🎯 TRAFIŁ' : '❌ PUDŁO' }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style="display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap;">
            <span style="color:#94a3b8; font-weight:700;">
              {{ isLastRound ? 'Ostatnia runda zakończona!' : 'Kolejna runda wystartuje automatycznie po odliczaniu.' }}
            </span>
            <button type="button" class="btn btn-lime btn-lg" @click="triggerNextRound" style="padding:14px 28px; font-size:1.12rem;">
              {{ isLastRound ? 'Pokaż wyniki →' : 'Następna runda →' }}
            </button>
          </div>
        </div>
      </template>

      <!-- ===================== PHASE: FINISHED (FALLBACK) ===================== -->
      <template v-else>
        <div style="flex:1; display:flex; flex-direction:column; gap:20px; justify-content:center;">
          <div style="text-align:center;">
            <div style="font-size:0.95rem; font-weight:900; letter-spacing:0.18em; color:#fca5a5;">KONIEC PRZESŁUCHANIA</div>
            <div style="font-size:clamp(2.2rem, 4vw, 3.6rem); font-weight:900; color:#facc15;">🏆 WYNIKI: SZCZUR W POKOJU</div>
          </div>

          <div class="podium-grid">
            <div
              v-for="s in standings.slice(0, 4)"
              :key="s.playerId"
              class="podium-card"
              :class="{ 'rank-1': s.rank === 1 }"
            >
              <div style="font-size:1.4rem; font-weight:900; color:#facc15;">#{{ s.rank }}</div>
              <div style="font-size:2.6rem; line-height:1;">{{ s.avatar || '💀' }}</div>
              <div style="font-size:1.35rem; font-weight:900;">{{ s.playerName }}</div>
              <div style="font-family:var(--font-mono); font-size:1.5rem; font-weight:900; color:#bef264;">{{ s.score }} pkt</div>
            </div>
          </div>

          <div v-if="awards.length" class="awards-grid">
            <div v-for="(aw, i) in awards" :key="aw.title + '_' + i" class="award-card">
              <div style="font-size:1.6rem;">{{ aw.icon || '🏅' }}</div>
              <div style="font-weight:900; font-size:1.05rem; color:#f8fafc;">{{ aw.title }} — {{ aw.playerName }}</div>
              <div style="font-size:0.86rem; color:#cbd5e1; margin-top:2px;">{{ aw.subtitle }}</div>
            </div>
          </div>
        </div>
      </template>
    </div>
  `,
};
