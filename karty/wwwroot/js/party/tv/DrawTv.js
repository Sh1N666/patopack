import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const CANVAS_W = 960;
const CANVAS_H = 600;
const CANVAS_BG = '#141720';
const SAFE_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function sanitizeColor(raw) {
  if (typeof raw !== 'string') return '#f7f4ec';
  const trimmed = raw.trim();
  return SAFE_HEX_RE.test(trimmed) ? trimmed.toLowerCase() : '#f7f4ec';
}

function sanitizeWidth(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 5;
  return clamp(n, 1, 18);
}

function normalizeStrokes(rawStrokes) {
  if (!Array.isArray(rawStrokes)) return [];
  const out = [];
  for (const s of rawStrokes) {
    if (!s || !Array.isArray(s.pts) || s.pts.length === 0) continue;
    const pts = [];
    for (const pt of s.pts) {
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push([clamp(x, 0, 1) * CANVAS_W, clamp(y, 0, 1) * CANVAS_H]);
    }
    if (pts.length > 0) {
      out.push({
        color: sanitizeColor(s.color),
        width: sanitizeWidth(s.width),
        pts,
      });
    }
  }
  return out;
}

function fillCanvasBg(ctx) {
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

function drawFullStroke(ctx, stroke) {
  const pts = stroke.pts;
  if (!pts.length) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0][0], pts[0][1], stroke.width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function renderStrokesStatic(canvas, rawStrokes) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  fillCanvasBg(ctx);
  const strokes = normalizeStrokes(rawStrokes);
  for (const stroke of strokes) {
    drawFullStroke(ctx, stroke);
  }
}

function startStrokeReplay(canvas, rawStrokes, { onProgress, onDone } = {}) {
  if (!canvas) {
    if (onProgress) onProgress(1);
    if (onDone) onDone();
    return () => {};
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (onProgress) onProgress(1);
    if (onDone) onDone();
    return () => {};
  }

  const strokes = normalizeStrokes(rawStrokes);
  const stepCounts = strokes.map((s) => Math.max(1, s.pts.length - 1));
  const totalSteps = stepCounts.reduce((acc, n) => acc + n, 0);

  if (totalSteps === 0) {
    fillCanvasBg(ctx);
    if (onProgress) onProgress(1);
    if (onDone) onDone();
    return () => {};
  }

  const durationMs = clamp(totalSteps * 18, 1100, 4800);
  let rafId = null;
  let cancelled = false;
  let startTs = null;

  function renderAt(cursor) {
    fillCanvasBg(ctx);
    let remaining = cursor;
    let tip = null;
    let tipColor = '#f7f4ec';
    let tipRadius = 4;

    for (let i = 0; i < strokes.length; i++) {
      const stroke = strokes[i];
      const count = stepCounts[i];

      if (remaining >= count) {
        drawFullStroke(ctx, stroke);
        remaining -= count;
        continue;
      }

      if (remaining <= 0) break;

      const pts = stroke.pts;
      tipColor = stroke.color;
      tipRadius = Math.max(3, stroke.width * 0.65);

      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], stroke.width / 2, 0, Math.PI * 2);
        ctx.fill();
        tip = pts[0];
      } else {
        const segIdx = Math.min(pts.length - 2, Math.floor(remaining));
        const frac = clamp(remaining - segIdx, 0, 1);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j <= segIdx; j++) {
          ctx.lineTo(pts[j][0], pts[j][1]);
        }
        const a = pts[segIdx];
        const b = pts[segIdx + 1];
        const px = a[0] + (b[0] - a[0]) * frac;
        const py = a[1] + (b[1] - a[1]) * frac;
        ctx.lineTo(px, py);
        ctx.stroke();
        tip = [px, py];
      }
      ctx.restore();
      break;
    }

    if (tip) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(tip[0], tip[1], tipRadius + 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tip[0], tip[1], tipRadius, 0, Math.PI * 2);
      ctx.fillStyle = tipColor;
      ctx.strokeStyle = '#0b0c12';
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function frame(ts) {
    if (cancelled) return;
    if (startTs === null) startTs = ts;
    const elapsed = ts - startTs;
    const t = clamp(elapsed / durationMs, 0, 1);

    if (t >= 1) {
      fillCanvasBg(ctx);
      for (const stroke of strokes) {
        drawFullStroke(ctx, stroke);
      }
      if (onProgress) onProgress(1);
      if (onDone) onDone();
      rafId = null;
      return;
    }

    renderAt(t * totalSteps);
    if (onProgress) onProgress(t);
    rafId = window.requestAnimationFrame(frame);
  }

  fillCanvasBg(ctx);
  rafId = window.requestAnimationFrame(frame);

  return () => {
    cancelled = true;
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}

function defaultPhaseDuration(mode, phase) {
  if (mode === 'battle') {
    if (phase === 'draw') return 50;
    if (phase === 'voting') return 35;
    if (phase === 'reveal') return 14;
    return 0;
  }
  if (phase === 'write_prompt') return 30;
  if (phase === 'draw') return 55;
  if (phase === 'caption') return 35;
  if (phase === 'voting') return 35;
  return 0;
}

function slugify(text) {
  return String(text || 'bazgrol')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'bazgrol';
}

export default {
  name: 'DrawTv',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    const replayCanvasRef = ref(null);
    const replayProgress = ref(0);
    const isReplaying = ref(false);
    const saveFlash = ref('');
    const maxTimerSeen = ref(50);

    const entryCanvasEls = new Map();
    const summaryCanvasEls = new Map();
    let cancelReplay = null;
    let saveFlashTimer = null;
    let lastCountdownSec = null;

    const g = computed(() => props.game || {});
    const mode = computed(() => (g.value.mode === 'battle' ? 'battle' : 'chain'));
    const phase = computed(() => String(g.value.phase || ''));
    const players = computed(() => (Array.isArray(g.value.players) ? g.value.players : []));
    const timerRemaining = computed(() => {
      const n = Number(g.value.timerRemaining);
      return Number.isFinite(n) && n > 0 ? n : 0;
    });
    const timerSecondsLabel = computed(() => Math.ceil(timerRemaining.value));
    const isTimedPhase = computed(() =>
      phase.value === 'write_prompt' ||
      phase.value === 'draw' ||
      phase.value === 'caption' ||
      phase.value === 'voting' ||
      phase.value === 'reveal'
    );
    const timerPct = computed(() => {
      const max = Math.max(1, maxTimerSeen.value);
      return clamp((timerRemaining.value / max) * 100, 0, 100);
    });
    const isUrgent = computed(() => isTimedPhase.value && timerRemaining.value > 0 && timerRemaining.value <= 10);

    const playerById = computed(() => {
      const map = new Map();
      for (const p of players.value) {
        if (p && p.id) map.set(p.id, p);
      }
      return map;
    });

    const sortedPlayersByScore = computed(() =>
      [...players.value].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))
    );

    const submittedCount = computed(() =>
      players.value.filter((p) => (phase.value === 'voting' ? p.hasVoted : p.hasSubmitted)).length
    );

    const isWaitingPhase = computed(() =>
      phase.value === 'write_prompt' || phase.value === 'draw' || phase.value === 'caption'
    );

    const stageHeadline = computed(() => {
      if (mode.value === 'battle') {
        if (phase.value === 'draw') return 'BITWA RYSUNKOWA — RYSUJCIE TO!';
        if (phase.value === 'voting') return 'ANONIMOWE GŁOSOWANIE — KTO TO ROZJEBAŁ?';
        if (phase.value === 'reveal') return 'DEMASKOWANIE ARTYSTÓW!';
        return 'KONIEC BITWY — PODSUMOWANIE';
      }
      if (phase.value === 'write_prompt') return 'WYMYŚLCIE POJEBANE HASŁO';
      if (phase.value === 'draw') return 'CZAS NA BAZGROŁY — BEZ ŚCIEMY';
      if (phase.value === 'caption') return 'CO TO KURWA MA BYĆ? OPISZCIE!';
      if (phase.value === 'showcase') return 'GŁUCHY TELEFON — POKAZ ZBRODNI';
      if (phase.value === 'voting') return 'GŁOSOWANIE — WYBIERZCIE NAJLEPSZĄ KSIĄŻKĘ';
      return 'WYNIKI KSIĄŻEK';
    });

    const stageSubtitle = computed(() => {
      if (mode.value === 'battle') {
        if (phase.value === 'draw') return 'Macie czas na telefonach. Jak nie zdążycie, leci puste płótno!';
        if (phase.value === 'voting') return 'Na telefonach wskażcie najlepszy rysunek i opcjonalnie najbardziej przeklęty.';
        if (phase.value === 'reveal') return 'Za chwilę kolejna runda albo końcowe podium.';
        return 'Dziękujemy za te zbrodnie na ekranie.';
      }
      if (phase.value === 'write_prompt') return 'Każdy zaczyna swoją książkę. Jak braknie weny, jest podpowiedź.';
      if (phase.value === 'draw') return 'Dostaliście cudze hasło albo opis — narysujcie to na telefonie!';
      if (phase.value === 'caption') return 'Dostaliście cudzy bazgroł. Zgadnijcie, co artysta miał we łbie.';
      if (phase.value === 'showcase') return 'Host przewija kolejne kroki. Śmiejcie się, płaczcie i zapisujcie PNG!';
      if (phase.value === 'voting') return 'Nie możecie głosować na własną książkę, cwaniaki.';
      return 'Głosy policzone. Godność utracona.';
    });

    // Chain state
    const activeBook = computed(() => g.value.activeBook || null);
    const activeSteps = computed(() =>
      activeBook.value && Array.isArray(activeBook.value.stepsUpToCurrent)
        ? activeBook.value.stepsUpToCurrent
        : []
    );
    const currentStep = computed(() =>
      activeSteps.value.length > 0 ? activeSteps.value[activeSteps.value.length - 1] : null
    );
    const currentStepAuthor = computed(() =>
      currentStep.value ? playerById.value.get(currentStep.value.authorId) || null : null
    );
    const totalBooks = computed(() => Number(g.value.totalBooks) || 0);
    const showcaseBookIndex = computed(() => Number(g.value.showcaseBookIndex) || 0);
    const showcaseStepIndex = computed(() => Number(g.value.showcaseStepIndex) || 0);
    const isAtFirstShowcaseSlide = computed(
      () => showcaseBookIndex.value <= 0 && showcaseStepIndex.value <= 0
    );
    const currentStepStrokesCount = computed(() =>
      currentStep.value && Array.isArray(currentStep.value.strokes) ? currentStep.value.strokes.length : 0
    );
    const currentStepPointsCount = computed(() => {
      if (!currentStep.value || !Array.isArray(currentStep.value.strokes)) return 0;
      let total = 0;
      for (const s of currentStep.value.strokes) {
        if (s && Array.isArray(s.pts)) total += s.pts.length;
      }
      return total;
    });

    const booksSummary = computed(() => {
      const list = Array.isArray(g.value.booksSummary) ? g.value.booksSummary : [];
      if (phase.value === 'finished') {
        return [...list].sort((a, b) => (Number(b.votes) || 0) - (Number(a.votes) || 0));
      }
      return list;
    });
    const maxBookVotes = computed(() =>
      booksSummary.value.reduce((m, b) => Math.max(m, Number(b.votes) || 0), 0)
    );

    // Battle state
    const battleEntries = computed(() => (Array.isArray(g.value.entries) ? g.value.entries : []));
    const maxBestVotes = computed(() =>
      battleEntries.value.reduce((m, e) => Math.max(m, Number(e.bestVotes) || 0), 0)
    );
    const maxCursedVotes = computed(() =>
      battleEntries.value.reduce((m, e) => Math.max(m, Number(e.cursedVotes) || 0), 0)
    );

    const progressBadgeText = computed(() => {
      if (mode.value === 'battle') {
        return `Runda ${g.value.round || 1} / ${g.value.totalRounds || 1}`;
      }
      if (phase.value === 'showcase') {
        return `Książka ${showcaseBookIndex.value + 1}/${Math.max(1, totalBooks.value)} · Krok ${showcaseStepIndex.value + 1}`;
      }
      if (phase.value === 'voting') return 'Głosowanie';
      if (phase.value === 'finished') return 'Finał';
      return `Krok ${(Number(g.value.stepIndex) || 0) + 1} / ${Math.max(1, Number(g.value.totalSteps) || 1)}`;
    });

    const showcaseSlideKey = computed(() => {
      if (mode.value !== 'chain' || phase.value !== 'showcase') return '';
      const step = currentStep.value;
      return `${showcaseBookIndex.value}:${showcaseStepIndex.value}:${step ? step.kind : ''}:${step ? step.authorId : ''}:${currentStepPointsCount.value}`;
    });

    const entryRenderKey = computed(() => {
      if (mode.value !== 'battle' || (phase.value !== 'voting' && phase.value !== 'reveal' && phase.value !== 'finished')) {
        return '';
      }
      return `${phase.value}:${g.value.round}:${battleEntries.value.map((e) => `${e.id}:${Array.isArray(e.strokes) ? e.strokes.length : 0}`).join(',')}`;
    });

    const summaryRenderKey = computed(() => {
      if (mode.value !== 'chain' || (phase.value !== 'voting' && phase.value !== 'finished')) {
        return '';
      }
      return `${phase.value}:${booksSummary.value.map((b) => `${b.ownerId}:${b.votes || 0}:${Array.isArray(b.previewStrokes) ? b.previewStrokes.length : 0}`).join(',')}`;
    });

    function stopReplay() {
      if (cancelReplay) {
        cancelReplay();
        cancelReplay = null;
      }
      isReplaying.value = false;
    }

    async function runShowcaseReplay() {
      stopReplay();
      if (mode.value !== 'chain' || phase.value !== 'showcase') return;
      const step = currentStep.value;
      if (!step || step.kind !== 'draw') return;
      await nextTick();
      if (!replayCanvasRef.value) return;

      const strokes = Array.isArray(step.strokes) ? step.strokes : [];
      if (strokes.length === 0) {
        renderStrokesStatic(replayCanvasRef.value, []);
        replayProgress.value = 1;
        isReplaying.value = false;
        return;
      }

      replayProgress.value = 0;
      isReplaying.value = true;
      cancelReplay = startStrokeReplay(replayCanvasRef.value, strokes, {
        onProgress: (p) => {
          replayProgress.value = p;
        },
        onDone: () => {
          isReplaying.value = false;
          replayProgress.value = 1;
          cancelReplay = null;
        },
      });
    }

    function showFullShowcaseFrame() {
      stopReplay();
      const step = currentStep.value;
      if (replayCanvasRef.value && step && step.kind === 'draw') {
        renderStrokesStatic(replayCanvasRef.value, step.strokes || []);
        replayProgress.value = 1;
      }
    }

    async function drawBattleCanvases() {
      await nextTick();
      for (const entry of battleEntries.value) {
        const el = entryCanvasEls.get(entry.id);
        if (el) {
          renderStrokesStatic(el, entry.strokes || []);
        }
      }
    }

    async function drawSummaryCanvases() {
      await nextTick();
      for (const book of booksSummary.value) {
        const el = summaryCanvasEls.get(book.ownerId);
        if (el) {
          renderStrokesStatic(el, book.previewStrokes || []);
        }
      }
    }

    function setEntryCanvasRef(id, el) {
      if (el) {
        entryCanvasEls.set(id, el);
      } else {
        entryCanvasEls.delete(id);
      }
    }

    function setSummaryCanvasRef(id, el) {
      if (el) {
        summaryCanvasEls.set(id, el);
      } else {
        summaryCanvasEls.delete(id);
      }
    }

    function setSaveFlash(msg) {
      saveFlash.value = msg;
      if (saveFlashTimer) window.clearTimeout(saveFlashTimer);
      saveFlashTimer = window.setTimeout(() => {
        saveFlash.value = '';
        saveFlashTimer = null;
      }, 1800);
    }

    function exportCanvasPng(canvas, label) {
      if (!canvas) {
        setSaveFlash('Brak płótna do zapisu.');
        return;
      }
      try {
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `bazgroly-${slugify(label)}-${Date.now().toString(36)}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        playSfx('click');
        setSaveFlash('💾 Zapisano PNG!');
      } catch {
        setSaveFlash('Nie udało się zapisać PNG.');
      }
    }

    function saveActivePng() {
      const author = currentStep.value ? currentStep.value.authorName : 'dzielo';
      exportCanvasPng(replayCanvasRef.value, author);
    }

    function saveEntryPng(entry, idx) {
      const el = entryCanvasEls.get(entry.id);
      const label = entry.authorName || `bazgrol-${idx + 1}`;
      exportCanvasPng(el, label);
    }

    function saveBookPng(book) {
      const el = summaryCanvasEls.get(book.ownerId);
      exportCanvasPng(el, `ksiazka-${book.ownerName || 'gracz'}`);
    }

    function showcasePrev() {
      playSfx('click');
      sendGameAction('showcase_prev', {});
    }

    function showcaseNext() {
      playSfx('click');
      sendGameAction('showcase_next', {});
    }

    function skipTimer() {
      playSfx('click');
      sendGameAction('skip_timer', {});
    }

    function stepKindLabel(kind) {
      if (kind === 'prompt') return 'Hasło';
      if (kind === 'draw') return 'Rysunek';
      if (kind === 'caption') return 'Opis';
      return kind || 'Krok';
    }

    function stepKindIcon(kind) {
      if (kind === 'prompt') return '💬';
      if (kind === 'draw') return '🎨';
      if (kind === 'caption') return '✍️';
      return '•';
    }

    function onKeyDown(e) {
      if (mode.value !== 'chain' || phase.value !== 'showcase') return;
      const tag = e.target && e.target.tagName ? e.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isAtFirstShowcaseSlide.value) showcasePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        showcaseNext();
      }
    }

    watch(
      [mode, phase, () => g.value.round, () => g.value.stepIndex],
      ([nextMode, nextPhase]) => {
        const base = defaultPhaseDuration(nextMode, nextPhase);
        maxTimerSeen.value = Math.max(1, base, timerRemaining.value);
        lastCountdownSec = null;
        if (nextPhase !== 'showcase') {
          stopReplay();
        }
      },
      { immediate: true }
    );

    watch(timerRemaining, (val) => {
      if (val > maxTimerSeen.value) {
        maxTimerSeen.value = val;
      }
      if (!isTimedPhase.value || val <= 0 || val > 3.1) return;
      const sec = Math.ceil(val);
      if (sec >= 1 && sec <= 3 && sec !== lastCountdownSec) {
        lastCountdownSec = sec;
        playSfx('countdown');
      }
    });

    watch(showcaseSlideKey, () => {
      if (showcaseSlideKey.value) {
        runShowcaseReplay();
      } else {
        stopReplay();
      }
    });

    watch(entryRenderKey, () => {
      if (entryRenderKey.value) drawBattleCanvases();
    });

    watch(summaryRenderKey, () => {
      if (summaryRenderKey.value) drawSummaryCanvases();
    });

    onMounted(() => {
      window.addEventListener('keydown', onKeyDown);
      if (showcaseSlideKey.value) runShowcaseReplay();
      if (entryRenderKey.value) drawBattleCanvases();
      if (summaryRenderKey.value) drawSummaryCanvases();
    });

    onBeforeUnmount(() => {
      window.removeEventListener('keydown', onKeyDown);
      stopReplay();
      if (saveFlashTimer) window.clearTimeout(saveFlashTimer);
      entryCanvasEls.clear();
      summaryCanvasEls.clear();
    });

    return {
      CANVAS_W,
      CANVAS_H,
      g,
      mode,
      phase,
      players,
      sortedPlayersByScore,
      playerById,
      timerRemaining,
      timerSecondsLabel,
      timerPct,
      isTimedPhase,
      isUrgent,
      isWaitingPhase,
      submittedCount,
      stageHeadline,
      stageSubtitle,
      progressBadgeText,
      activeBook,
      activeSteps,
      currentStep,
      currentStepAuthor,
      totalBooks,
      showcaseBookIndex,
      showcaseStepIndex,
      isAtFirstShowcaseSlide,
      currentStepStrokesCount,
      currentStepPointsCount,
      booksSummary,
      maxBookVotes,
      battleEntries,
      maxBestVotes,
      maxCursedVotes,
      replayCanvasRef,
      replayProgress,
      isReplaying,
      saveFlash,
      runShowcaseReplay,
      showFullShowcaseFrame,
      saveActivePng,
      saveEntryPng,
      saveBookPng,
      setEntryCanvasRef,
      setSummaryCanvasRef,
      showcasePrev,
      showcaseNext,
      skipTimer,
      stepKindLabel,
      stepKindIcon,
    };
  },
  template: `
    <div class="tv-stage" style="gap: 16px;">
      <!-- Top Stage Header -->
      <div class="tv-stage-head">
        <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
          <span class="badge badge-jp2" style="font-size: 0.92rem; padding: 6px 14px;">
            🎨 Bazgroły po Promilach
          </span>
          <span class="badge" :class="mode === 'battle' ? 'badge-unhinged' : 'badge-neutral'" style="font-size: 0.85rem; padding: 6px 12px;">
            {{ mode === 'battle' ? '⚔️ BITWA RYSUNKOWA' : '📞 GŁUCHY TELEFON' }}
          </span>
          <span class="badge badge-custom" style="font-size: 0.85rem; padding: 6px 12px;">
            {{ progressBadgeText }}
          </span>
        </div>

        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
          <span v-if="saveFlash" class="badge badge-success" style="font-size: 0.86rem; padding: 6px 12px;">
            {{ saveFlash }}
          </span>
          <div v-if="isTimedPhase" class="tv-timer-pill" :class="{ 'is-urgent': isUrgent }">
            ⏱ {{ timerSecondsLabel }}s
          </div>
          <button
            v-if="isTimedPhase"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="skipTimer"
          >
            ⏭️ Dalej
          </button>
        </div>
      </div>

      <!-- Countdown Progress Bar -->
      <div v-if="isTimedPhase" class="tv-timer-bar">
        <div class="tv-timer-fill" :style="{ width: timerPct + '%' }"></div>
      </div>

      <!-- WAIT / INPUT PHASES: write_prompt, draw, caption -->
      <template v-if="isWaitingPhase">
        <div style="flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 22px; padding: 8px 0;">
          <div style="text-align: center;">
            <h2 style="margin: 0 0 8px; font-size: clamp(1.9rem, 3.6vw, 3.1rem); font-weight: 900; letter-spacing: -0.025em;">
              {{ stageHeadline }}
            </h2>
            <p style="margin: 0; color: var(--p-muted); font-size: clamp(1rem, 1.6vw, 1.3rem); font-weight: 600;">
              {{ stageSubtitle }}
            </p>
          </div>

          <!-- Battle prompt -->
          <div v-if="mode === 'battle' && g.currentPrompt" class="tv-prompt-box" style="max-width: 1120px; width: 100%; margin: 0 auto; border-color: rgba(236, 72, 153, 0.55); box-shadow: var(--p-glow-pink);">
            <div style="font-size: 0.85rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--p-pink); margin-bottom: 10px;">
              Rysujecie hasło
            </div>
            „{{ g.currentPrompt }}”
          </div>

          <!-- Chain progress hint -->
          <div v-else class="tv-prompt-box" style="max-width: 900px; width: 100%; margin: 0 auto; border-color: rgba(6, 182, 212, 0.45); box-shadow: var(--p-glow-cyan); font-size: clamp(1.4rem, 2.4vw, 2.1rem);">
            <span v-if="phase === 'write_prompt'">📱 Chwytajcie za telefony i odpalcie wyobraźnię!</span>
            <span v-else-if="phase === 'draw'">🖌️ Kreska po kresce — macie limit 250 kresek, nie zamulajcie!</span>
            <span v-else>🧐 Zgadnijcie co to za abominacja i walnijcie krótki opis!</span>
          </div>

          <div style="text-align: center; font-size: 1.25rem; font-weight: 900; color: var(--p-gold);">
            Oddało: {{ submittedCount }} / {{ players.length }}
          </div>

          <div class="tv-players-strip">
            <div
              v-for="p in players"
              :key="p.id"
              class="tv-player-chip"
              :class="{ 'is-ready': p.hasSubmitted }"
              :style="{ borderColor: p.hasSubmitted ? 'var(--p-lime)' : (p.color || 'rgba(255,255,255,0.16)') }"
            >
              <span style="font-size: 1.35rem;">{{ p.avatar || '💀' }}</span>
              <span>{{ p.name }}</span>
              <span style="font-size: 1.15rem;">{{ p.hasSubmitted ? '✅' : '⏳' }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- CHAIN SHOWCASE -->
      <template v-else-if="mode === 'chain' && phase === 'showcase'">
        <div v-if="activeBook" style="flex: 1; display: flex; flex-direction: column; gap: 14px; min-height: 0;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
            <div>
              <div style="font-size: 0.8rem; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--p-cyan);">
                Książka {{ showcaseBookIndex + 1 }} z {{ totalBooks }}
              </div>
              <div style="font-size: clamp(1.35rem, 2.3vw, 2rem); font-weight: 900;">
                Właściciel: <span style="color: var(--p-gold);">{{ activeBook.ownerName }}</span>
              </div>
            </div>

            <!-- Timeline strip -->
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; max-width: 100%;">
              <div
                v-for="(st, idx) in activeSteps"
                :key="'tl-' + showcaseBookIndex + '-' + idx"
                class="tv-player-chip"
                :style="{
                  padding: '6px 12px',
                  fontSize: '0.88rem',
                  borderColor: idx === activeSteps.length - 1 ? 'var(--p-gold)' : 'rgba(255,255,255,0.16)',
                  background: idx === activeSteps.length - 1 ? 'rgba(250, 204, 21, 0.18)' : 'rgba(255,255,255,0.05)',
                  opacity: idx === activeSteps.length - 1 ? 1 : 0.72,
                }"
              >
                <span>{{ stepKindIcon(st.kind) }}</span>
                <span>{{ idx + 1 }}. {{ stepKindLabel(st.kind) }}</span>
                <span style="color: var(--p-muted); font-weight: 700;">· {{ st.authorName }}</span>
              </div>
            </div>
          </div>

          <!-- Active Slide -->
          <div v-if="currentStep" style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; min-height: 0;">
            <!-- Author label -->
            <div class="badge" style="font-size: 1rem; padding: 7px 16px; border-width: 2px;" :style="{ borderColor: currentStepAuthor?.color || 'var(--p-pink)' }">
              <span>{{ currentStepAuthor?.avatar || stepKindIcon(currentStep.kind) }}</span>
              <span>{{ stepKindLabel(currentStep.kind) }} — <strong>{{ currentStep.authorName }}</strong></span>
            </div>

            <!-- Prompt or Caption Slide -->
            <div
              v-if="currentStep.kind === 'prompt' || currentStep.kind === 'caption'"
              class="tv-prompt-box"
              style="width: min(1040px, 100%); padding: clamp(32px, 5vw, 60px);"
              :style="{
                borderColor: currentStep.kind === 'prompt' ? 'rgba(250, 204, 21, 0.65)' : 'rgba(6, 182, 212, 0.65)',
                boxShadow: currentStep.kind === 'prompt' ? 'var(--p-glow-gold)' : 'var(--p-glow-cyan)',
              }"
            >
              <div style="font-size: 0.9rem; letter-spacing: 0.16em; text-transform: uppercase; margin-bottom: 14px;"
                :style="{ color: currentStep.kind === 'prompt' ? 'var(--p-gold)' : 'var(--p-cyan)' }">
                {{ currentStep.kind === 'prompt' ? 'HASŁO STARTOWE' : 'OPIS BAZGROŁA' }}
              </div>
              <div style="font-size: clamp(1.9rem, 4vw, 3.6rem); line-height: 1.15;">
                „{{ currentStep.text || '[Brak słów]' }}”
              </div>
            </div>

            <!-- Drawing Slide with Stroke-by-Stroke Replay -->
            <div
              v-else-if="currentStep.kind === 'draw'"
              style="width: min(960px, 100%); display: flex; flex-direction: column; gap: 10px;"
            >
              <div class="draw-canvas-wrap" style="border-color: rgba(236, 72, 153, 0.6); box-shadow: 0 20px 56px rgba(0,0,0,0.6), var(--p-glow-pink);">
                <canvas
                  ref="replayCanvasRef"
                  :width="CANVAS_W"
                  :height="CANVAS_H"
                  class="draw-canvas"
                  style="cursor: default;"
                ></canvas>
                <div
                  v-if="currentStepStrokesCount === 0"
                  style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 8px; pointer-events: none; background: rgba(11,12,18,0.6);"
                >
                  <span style="font-size: 3rem;">💀</span>
                  <span style="font-size: 1.4rem; font-weight: 900; color: var(--p-muted);">Puste płótno — artysta zgonował</span>
                </div>
                <div
                  v-if="isReplaying && currentStepStrokesCount > 0"
                  style="position: absolute; right: 12px; bottom: 12px; padding: 4px 10px; border-radius: 999px; background: rgba(11,12,18,0.8); border: 1px solid rgba(236,72,153,0.6); font-size: 0.78rem; font-weight: 800; color: var(--p-pink); pointer-events: none;"
                >
                  ▶ Odtwarzanie {{ Math.round(replayProgress * 100) }}%
                </div>
              </div>

              <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                <span style="font-size: 0.85rem; color: var(--p-muted); font-weight: 700;">
                  {{ currentStepStrokesCount }} kresek · {{ currentStepPointsCount }} pkt
                </span>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                  <button
                    v-if="currentStepStrokesCount > 0 && isReplaying"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="showFullShowcaseFrame"
                  >
                    ⏩ Pokaż całość
                  </button>
                  <button
                    v-if="currentStepStrokesCount > 0"
                    type="button"
                    class="btn btn-secondary btn-sm"
                    @click="runShowcaseReplay"
                  >
                    🔁 Powtórz animację
                  </button>
                  <button
                    type="button"
                    class="btn btn-cyan btn-sm"
                    @click="saveActivePng"
                  >
                    💾 Zapisz PNG
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Previous Steps Context Strip (compact history) -->
          <div
            v-if="activeSteps.length > 1"
            style="display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; padding: 8px 12px; border-radius: 14px; background: rgba(255,255,255,0.03); border: 1px solid var(--p-border);"
          >
            <span style="font-size: 0.78rem; font-weight: 800; color: var(--p-muted); align-self: center;">Historia:</span>
            <span
              v-for="(st, idx) in activeSteps.slice(0, -1)"
              :key="'hist-' + idx"
              style="font-size: 0.82rem; font-weight: 700; color: var(--p-ink); background: rgba(255,255,255,0.06); padding: 4px 10px; border-radius: 999px; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
            >
              {{ stepKindIcon(st.kind) }}
              <template v-if="st.kind === 'draw'">Rysunek ({{ st.authorName }})</template>
              <template v-else>„{{ st.text }}”</template>
            </span>
          </div>

          <!-- Showcase Controls -->
          <div style="display: flex; align-items: center; justify-content: center; gap: 14px; flex-wrap: wrap; padding-top: 6px;">
            <button
              type="button"
              class="btn btn-secondary btn-lg"
              :disabled="isAtFirstShowcaseSlide"
              @click="showcasePrev"
            >
              ◀ Poprzedni
            </button>
            <button
              v-if="currentStep && currentStep.kind === 'draw'"
              type="button"
              class="btn btn-cyan btn-lg"
              @click="saveActivePng"
            >
              💾 Zapisz PNG
            </button>
            <button
              type="button"
              class="btn btn-neon btn-lg"
              @click="showcaseNext"
            >
              Następny ▶
            </button>
          </div>
        </div>
        <div v-else class="tv-prompt-box" style="margin: auto;">
          Brak książek do pokazania.
        </div>
      </template>

      <!-- CHAIN VOTING / FINISHED -->
      <template v-else-if="mode === 'chain' && (phase === 'voting' || phase === 'finished')">
        <div style="text-align: center;">
          <h2 style="margin: 0 0 6px; font-size: clamp(1.7rem, 3vw, 2.5rem); font-weight: 900;">
            {{ stageHeadline }}
          </h2>
          <p style="margin: 0; color: var(--p-muted); font-size: 1.05rem;">
            {{ stageSubtitle }}
          </p>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; flex: 1; align-content: start;">
          <div
            v-for="book in booksSummary"
            :key="book.ownerId"
            class="tv-option-card"
            :class="{ 'is-gold': phase === 'finished' && maxBookVotes > 0 && book.votes === maxBookVotes }"
            style="text-align: left; justify-content: flex-start; padding: 14px;"
          >
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
              <div style="font-weight: 900; font-size: 1.12rem;">
                📖 {{ book.ownerName }}
              </div>
              <span v-if="phase === 'finished'" class="badge badge-jp2" style="font-size: 0.9rem;">
                {{ book.votes }} gł.
              </span>
            </div>

            <div class="draw-canvas-wrap" style="border-width: 1px;">
              <canvas
                :ref="(el) => setSummaryCanvasRef(book.ownerId, el)"
                :width="CANVAS_W"
                :height="CANVAS_H"
                class="draw-canvas"
              ></canvas>
              <div
                v-if="!book.previewStrokes || book.previewStrokes.length === 0"
                style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 0.9rem; color: var(--p-muted); font-weight: 800;"
              >
                Brak rysunku
              </div>
            </div>

            <div style="font-size: 0.94rem; color: var(--p-ink); font-weight: 700; line-height: 1.3;">
              „{{ book.starterPrompt || 'Brak hasła startowego' }}”
            </div>

            <div style="display: flex; justify-content: flex-end; margin-top: auto;">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="!book.previewStrokes || book.previewStrokes.length === 0"
                @click="saveBookPng(book)"
              >
                💾 Zapisz PNG
              </button>
            </div>
          </div>
        </div>

        <div v-if="phase === 'voting'" class="tv-players-strip">
          <div
            v-for="p in players"
            :key="p.id"
            class="tv-player-chip"
            :class="{ 'is-ready': p.hasVoted }"
          >
            <span>{{ p.avatar || '💀' }}</span>
            <span>{{ p.name }}</span>
            <span>{{ p.hasVoted ? '✅' : '⏳' }}</span>
          </div>
        </div>
        <div v-else class="tv-players-strip">
          <div
            v-for="(p, i) in sortedPlayersByScore"
            :key="p.id"
            class="tv-player-chip"
            :style="{ borderColor: i === 0 ? 'var(--p-gold)' : (p.color || 'rgba(255,255,255,0.16)') }"
          >
            <span>{{ i === 0 ? '👑' : (p.avatar || '💀') }}</span>
            <span>{{ p.name }}</span>
            <span style="color: var(--p-gold);">{{ p.score }} pkt</span>
          </div>
        </div>
      </template>

      <!-- BATTLE VOTING / REVEAL / FINISHED -->
      <template v-else-if="mode === 'battle' && (phase === 'voting' || phase === 'reveal' || phase === 'finished')">
        <div style="display: flex; flex-direction: column; gap: 10px; align-items: center; text-align: center;">
          <h2 style="margin: 0; font-size: clamp(1.6rem, 2.8vw, 2.4rem); font-weight: 900;">
            {{ stageHeadline }}
          </h2>
          <div v-if="g.currentPrompt" class="tv-prompt-box" style="width: min(1060px, 100%); padding: 14px 22px; font-size: clamp(1.2rem, 2vw, 1.75rem); border-color: rgba(236, 72, 153, 0.45);">
            „{{ g.currentPrompt }}”
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 16px; flex: 1; align-content: start;">
          <div
            v-for="(entry, idx) in battleEntries"
            :key="entry.id"
            class="tv-option-card"
            :class="{ 'is-gold': (phase === 'reveal' || phase === 'finished') && maxBestVotes > 0 && entry.bestVotes === maxBestVotes }"
            style="text-align: left; justify-content: flex-start; padding: 14px; gap: 10px;"
          >
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;">
              <template v-if="phase === 'voting'">
                <span class="badge badge-neutral" style="font-size: 0.92rem;">Bazgroł #{{ idx + 1 }}</span>
                <span style="font-size: 0.78rem; color: var(--p-muted); font-weight: 700;">Autor ukryty</span>
              </template>
              <template v-else>
                <div style="display: flex; align-items: center; gap: 8px; font-weight: 900; font-size: 1.08rem;">
                  <span style="font-size: 1.3rem;">{{ playerById.get(entry.authorId)?.avatar || '💀' }}</span>
                  <span :style="{ color: playerById.get(entry.authorId)?.color || 'var(--p-ink)' }">
                    {{ entry.authorName }}
                  </span>
                </div>
                <span class="badge badge-jp2" style="font-size: 0.9rem;">
                  +{{ entry.pointsEarned || 0 }} pkt
                </span>
              </template>
            </div>

            <div class="draw-canvas-wrap" style="border-width: 1px;">
              <canvas
                :ref="(el) => setEntryCanvasRef(entry.id, el)"
                :width="CANVAS_W"
                :height="CANVAS_H"
                class="draw-canvas"
              ></canvas>
              <div
                v-if="!entry.strokes || entry.strokes.length === 0"
                style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 4px; color: var(--p-muted); font-weight: 800; font-size: 0.95rem;"
              >
                <span style="font-size: 2rem;">💀</span>
                <span>Puste płótno</span>
              </div>
            </div>

            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: auto;">
              <div v-if="phase !== 'voting'" style="display: flex; gap: 6px; flex-wrap: wrap;">
                <span class="badge badge-jp2" style="font-size: 0.84rem;">
                  🏆 {{ entry.bestVotes || 0 }}
                </span>
                <span
                  class="badge badge-unhinged"
                  style="font-size: 0.84rem;"
                  :style="(maxCursedVotes > 0 && entry.cursedVotes === maxCursedVotes) ? { boxShadow: '0 0 14px rgba(239,68,68,0.5)' } : {}"
                >
                  💀 {{ entry.cursedVotes || 0 }}
                </span>
              </div>
              <span v-else style="font-size: 0.8rem; color: var(--p-muted); font-weight: 700;">
                Głosuj na telefonie
              </span>

              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="saveEntryPng(entry, idx)"
              >
                💾 Zapisz PNG
              </button>
            </div>
          </div>
        </div>

        <div v-if="phase === 'voting'" class="tv-players-strip">
          <div
            v-for="p in players"
            :key="p.id"
            class="tv-player-chip"
            :class="{ 'is-ready': p.hasVoted }"
          >
            <span>{{ p.avatar || '💀' }}</span>
            <span>{{ p.name }}</span>
            <span>{{ p.hasVoted ? '✅' : '⏳' }}</span>
          </div>
        </div>
        <div v-else class="tv-players-strip">
          <div
            v-for="(p, i) in sortedPlayersByScore"
            :key="p.id"
            class="tv-player-chip"
            :style="{ borderColor: i === 0 ? 'var(--p-gold)' : (p.color || 'rgba(255,255,255,0.16)') }"
          >
            <span>{{ i === 0 ? '👑' : (p.avatar || '💀') }}</span>
            <span>{{ p.name }}</span>
            <span style="color: var(--p-gold);">{{ p.score }} pkt</span>
          </div>
        </div>
      </template>

      <!-- Fallback -->
      <template v-else>
        <div class="tv-prompt-box" style="margin: auto;">
          Przygotowywanie sztalug…
        </div>
      </template>
    </div>
  `,
};
