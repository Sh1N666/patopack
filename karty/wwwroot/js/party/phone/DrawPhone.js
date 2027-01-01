import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { sendGameAction } from '../partyStore.js';
import { playSfx } from '../partySound.js';

const CANVAS_W = 960;
const CANVAS_H = 600;
const CANVAS_BG = '#141720';

const PALETTE = [
  '#f7f4ec',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#facc15',
  '#f97316',
  '#ef4444',
  '#a855f7',
];

const BRUSH_SIZES = [4, 8, 14];
const MIN_POINT_DIST = 0.006;
const MAX_STROKES = 250;
const MAX_POINTS = 1150;
const MAX_PAYLOAD_BYTES = 19500;
const MAX_TEXT_LENGTH = 100;

const SAFE_HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function sanitizeColor(raw) {
  if (typeof raw !== 'string') return '#f7f4ec';
  const trimmed = raw.trim();
  return SAFE_HEX_RE.test(trimmed) ? trimmed.toLowerCase() : '#f7f4ec';
}

function sanitizeWidth(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 8;
  return clamp(n, 1, 18);
}

function fillCanvasBg(ctx) {
  ctx.fillStyle = CANVAS_BG;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
}

function drawStrokeOnCtx(ctx, stroke) {
  if (!stroke || !Array.isArray(stroke.pts) || stroke.pts.length === 0) return;
  const color = sanitizeColor(stroke.color);
  const width = sanitizeWidth(stroke.width);
  const pts = stroke.pts;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    const p = pts[0];
    if (Array.isArray(p) && p.length >= 2) {
      ctx.beginPath();
      ctx.arc(clamp(Number(p[0]) || 0, 0, 1) * CANVAS_W, clamp(Number(p[1]) || 0, 0, 1) * CANVAS_H, width / 2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const x = clamp(Number(p[0]) || 0, 0, 1) * CANVAS_W;
      const y = clamp(Number(p[1]) || 0, 0, 1) * CANVAS_H;
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    if (started) ctx.stroke();
  }
  ctx.restore();
}

function renderStrokes(canvas, strokes) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  fillCanvasBg(ctx);
  if (!Array.isArray(strokes)) return;
  for (const s of strokes) {
    drawStrokeOnCtx(ctx, s);
  }
}

function drawSegment(ctx, color, width, a, b) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (!b) {
    ctx.beginPath();
    ctx.arc(a[0] * CANVAS_W, a[1] * CANVAS_H, width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(a[0] * CANVAS_W, a[1] * CANVAS_H);
    ctx.lineTo(b[0] * CANVAS_W, b[1] * CANVAS_H);
    ctx.stroke();
  }
  ctx.restore();
}

function jsonByteLength(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

function packStrokesWithinBudget(strokes) {
  const payload = strokes
    .filter((s) => s && Array.isArray(s.pts) && s.pts.length > 0)
    .slice(0, MAX_STROKES)
    .map((s) => ({
      color: sanitizeColor(s.color),
      width: sanitizeWidth(s.width),
      pts: s.pts.map((p) => [round3(clamp(p[0], 0, 1)), round3(clamp(p[1], 0, 1))]),
    }));

  // Guarantee total points <= MAX_POINTS and JSON payload < 20 KB
  let totalPts = payload.reduce((acc, s) => acc + s.pts.length, 0);
  while (totalPts > MAX_POINTS && payload.length > 0) {
    const last = payload[payload.length - 1];
    last.pts.pop();
    totalPts--;
    if (last.pts.length === 0) payload.pop();
  }

  let encoded = JSON.stringify({ strokes: payload });
  while (jsonByteLength(encoded) > MAX_PAYLOAD_BYTES && payload.length > 0) {
    const last = payload[payload.length - 1];
    if (last.pts.length > 2) {
      last.pts.splice(last.pts.length - 2, 1);
    } else {
      payload.pop();
    }
    encoded = JSON.stringify({ strokes: payload });
  }
  return payload;
}

export default {
  name: 'DrawPhone',
  props: {
    hub: Object,
    game: Object,
  },
  setup(props) {
    const drawCanvasRef = ref(null);
    const captionCanvasRef = ref(null);
    const savedPreviewCanvasRef = ref(null);

    const promptText = ref('');
    const captionText = ref('');
    const selectedColor = ref(PALETTE[0]);
    const selectedWidth = ref(8);

    const strokeCount = ref(0);
    const pointCount = ref(0);
    const limitHit = ref(false);
    const localSubmitted = ref(false);
    const saveFlash = ref('');

    const selectedTargetId = ref('');
    const selectedCursedId = ref('');
    const voteSentLocal = ref(false);

    const lastMyDrawing = ref(null);
    const voteThumbEls = new Map();

    // Non-reactive stroke buffer for buttery pointer performance
    let strokes = [];
    let activePointerId = null;
    let currentStroke = null;
    let estimatedBytes = 16;

    let promptInitKey = '';
    let captionInitKey = '';
    let drawInitKey = '';
    let voteInitKey = '';
    let autoSubmittedDrawKey = '';
    let saveFlashTimer = null;

    const g = computed(() => props.game || {});
    const mode = computed(() => (g.value.mode === 'battle' ? 'battle' : 'chain'));
    const phase = computed(() => String(g.value.phase || ''));
    const timerRemaining = computed(() => {
      const n = Number(g.value.timerRemaining);
      return Number.isFinite(n) && n > 0 ? n : 0;
    });
    const timerSeconds = computed(() => Math.ceil(timerRemaining.value));
    const isUrgent = computed(() => timerRemaining.value > 0 && timerRemaining.value <= 10);
    const showTimer = computed(() =>
      phase.value === 'write_prompt' ||
      phase.value === 'draw' ||
      phase.value === 'caption' ||
      phase.value === 'voting' ||
      phase.value === 'reveal'
    );

    const hasSubmitted = computed(() => Boolean(g.value.hasSubmitted) || localSubmitted.value);
    const hasVoted = computed(() => Boolean(g.value.hasVoted) || voteSentLocal.value);
    const myScore = computed(() => Number(g.value.myScore) || 0);

    const drawPrompt = computed(() => {
      if (mode.value === 'battle') return g.value.currentPrompt || g.value.taskText || 'Narysuj coś pojebanego!';
      return g.value.taskText || 'Narysuj coś, co właśnie dostałeś!';
    });

    const currentDrawKey = computed(() => `${mode.value}|${g.value.round || 1}|${g.value.stepIndex || 0}|${phase.value}`);
    const taskStrokes = computed(() => (Array.isArray(g.value.taskStrokes) ? g.value.taskStrokes : []));
    const voteOptions = computed(() => (Array.isArray(g.value.voteOptions) ? g.value.voteOptions : []));
    const votableCount = computed(() => voteOptions.value.filter((o) => !o.isMine).length);
    const canPickCursed = computed(() => mode.value === 'battle' && votableCount.value >= 2);
    const allowSelfVoteFallback = computed(() => voteOptions.value.length <= 1);

    const inkPercent = computed(() =>
      Math.min(100, Math.round(Math.max(pointCount.value / MAX_POINTS, strokeCount.value / MAX_STROKES) * 100))
    );

    const myChosenTargetLabel = computed(() => {
      const id = g.value.myVoteTargetId || selectedTargetId.value;
      const opt = voteOptions.value.find((o) => o.id === id);
      return opt ? opt.label : '';
    });

    const myChosenCursedLabel = computed(() => {
      const id = g.value.myCursedId || selectedCursedId.value;
      const opt = voteOptions.value.find((o) => o.id === id);
      return opt ? opt.label : '';
    });

    function syncStats() {
      strokeCount.value = strokes.length;
      let pts = 0;
      let bytes = 16;
      for (const s of strokes) {
        pts += s.pts.length;
        bytes += 42 + s.pts.length * 14;
      }
      pointCount.value = pts;
      estimatedBytes = bytes;
      limitHit.value = strokes.length >= MAX_STROKES || pts >= MAX_POINTS || bytes >= MAX_PAYLOAD_BYTES - 120;
    }

    function clearCanvasBuffer() {
      strokes = [];
      currentStroke = null;
      activePointerId = null;
      estimatedBytes = 16;
      syncStats();
      if (drawCanvasRef.value) {
        renderStrokes(drawCanvasRef.value, []);
      }
    }

    function redrawActiveCanvas() {
      if (drawCanvasRef.value) {
        renderStrokes(drawCanvasRef.value, strokes);
      }
    }

    function getNormalizedPoint(e) {
      const canvas = drawCanvasRef.value;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const x = round3(clamp((e.clientX - rect.left) / rect.width, 0, 1));
      const y = round3(clamp((e.clientY - rect.top) / rect.height, 0, 1));
      return [x, y];
    }

    function releaseActivePointer(pointerId) {
      const canvas = drawCanvasRef.value;
      if (canvas && pointerId !== null && typeof canvas.releasePointerCapture === 'function') {
        try {
          if (canvas.hasPointerCapture && canvas.hasPointerCapture(pointerId)) {
            canvas.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
      }
      activePointerId = null;
      currentStroke = null;
    }

    function onPointerDown(e) {
      if (phase.value !== 'draw' || hasSubmitted.value) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (activePointerId !== null) return;
      e.preventDefault();

      if (strokes.length >= MAX_STROKES || pointCount.value >= MAX_POINTS || estimatedBytes >= MAX_PAYLOAD_BYTES - 120) {
        limitHit.value = true;
        return;
      }

      const pt = getNormalizedPoint(e);
      if (!pt) return;

      const canvas = drawCanvasRef.value;
      if (canvas && typeof canvas.setPointerCapture === 'function') {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      activePointerId = e.pointerId;
      const color = sanitizeColor(selectedColor.value);
      const width = sanitizeWidth(selectedWidth.value);
      currentStroke = { color, width, pts: [pt] };
      strokes.push(currentStroke);
      syncStats();

      const ctx = canvas ? canvas.getContext('2d') : null;
      if (ctx) {
        drawSegment(ctx, color, width, pt, null);
      }
    }

    function onPointerMove(e) {
      if (e.pointerId !== activePointerId || !currentStroke) return;
      e.preventDefault();

      if (pointCount.value >= MAX_POINTS || estimatedBytes >= MAX_PAYLOAD_BYTES - 120) {
        limitHit.value = true;
        return;
      }

      const pt = getNormalizedPoint(e);
      if (!pt) return;

      const prev = currentStroke.pts[currentStroke.pts.length - 1];
      const dx = pt[0] - prev[0];
      const dy = pt[1] - prev[1];
      if (Math.hypot(dx, dy) < MIN_POINT_DIST) return;

      currentStroke.pts.push(pt);
      pointCount.value += 1;
      estimatedBytes += 14;
      if (pointCount.value >= MAX_POINTS || estimatedBytes >= MAX_PAYLOAD_BYTES - 120) {
        limitHit.value = true;
      }

      const ctx = drawCanvasRef.value ? drawCanvasRef.value.getContext('2d') : null;
      if (ctx) {
        drawSegment(ctx, currentStroke.color, currentStroke.width, prev, pt);
      }
    }

    function onPointerUp(e) {
      if (e.pointerId !== activePointerId) return;
      e.preventDefault();
      releaseActivePointer(e.pointerId);
      syncStats();
    }

    function onPointerCancel(e) {
      if (e.pointerId !== activePointerId) return;
      releaseActivePointer(e.pointerId);
      syncStats();
    }

    function undoStroke() {
      if (phase.value !== 'draw' || hasSubmitted.value) return;
      if (activePointerId !== null) releaseActivePointer(activePointerId);
      if (strokes.length === 0) return;
      strokes.pop();
      syncStats();
      redrawActiveCanvas();
      playSfx('click');
    }

    function clearDrawing() {
      if (phase.value !== 'draw' || hasSubmitted.value) return;
      clearCanvasBuffer();
      playSfx('click');
    }

    function useSuggestion() {
      promptText.value = String(g.value.suggestedPrompt || '');
      playSfx('click');
    }

    function submitPrompt() {
      if (phase.value !== 'write_prompt' || hasSubmitted.value) return;
      const text = promptText.value.trim().slice(0, MAX_TEXT_LENGTH);
      if (!text) return;
      const ok = sendGameAction('submit_prompt', { text });
      if (ok) {
        localSubmitted.value = true;
        playSfx('submit');
      }
    }

    function submitCaption() {
      if (phase.value !== 'caption' || hasSubmitted.value) return;
      const text = captionText.value.trim().slice(0, MAX_TEXT_LENGTH);
      if (!text) return;
      const ok = sendGameAction('submit_caption', { text });
      if (ok) {
        localSubmitted.value = true;
        playSfx('submit');
      }
    }

    function submitDrawing(isAuto = false) {
      if (phase.value !== 'draw' || hasSubmitted.value) return;
      if (isAuto && autoSubmittedDrawKey === currentDrawKey.value) return;

      if (activePointerId !== null) {
        releaseActivePointer(activePointerId);
      }

      const packed = packStrokesWithinBudget(strokes);
      if (isAuto) {
        autoSubmittedDrawKey = currentDrawKey.value;
      }

      const ok = sendGameAction('submit_drawing', { strokes: packed });
      if (ok) {
        lastMyDrawing.value = packed.map((s) => ({
          color: s.color,
          width: s.width,
          pts: s.pts.map((p) => [p[0], p[1]]),
        }));
        localSubmitted.value = true;
        drawSavedPreview();
        playSfx('submit');
      } else if (isAuto) {
        autoSubmittedDrawKey = '';
      }
    }

    function pickBest(opt) {
      if (hasVoted.value) return;
      if (opt.isMine && !allowSelfVoteFallback.value) return;
      selectedTargetId.value = opt.id;
      if (selectedCursedId.value === opt.id) {
        selectedCursedId.value = '';
      }
      playSfx('click');
    }

    function pickCursed(opt) {
      if (hasVoted.value || !canPickCursed.value) return;
      if (opt.isMine && !allowSelfVoteFallback.value) return;
      if (selectedCursedId.value === opt.id) {
        selectedCursedId.value = '';
      } else {
        selectedCursedId.value = opt.id;
        if (selectedTargetId.value === opt.id) {
          selectedTargetId.value = '';
        }
      }
      playSfx('click');
    }

    function submitVote() {
      if (phase.value !== 'voting' || hasVoted.value || !selectedTargetId.value) return;
      const payload = { targetId: selectedTargetId.value };
      if (canPickCursed.value && selectedCursedId.value && selectedCursedId.value !== selectedTargetId.value) {
        payload.cursedId = selectedCursedId.value;
      }
      const ok = sendGameAction('vote', payload);
      if (ok) {
        voteSentLocal.value = true;
        playSfx('submit');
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

    function exportCanvasPng(canvas, tag) {
      if (!canvas) {
        setSaveFlash('Brak rysunku.');
        return;
      }
      try {
        const url = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `bazgroly-${tag}-${Date.now().toString(36)}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        playSfx('click');
        setSaveFlash('💾 Zapisano PNG!');
      } catch {
        setSaveFlash('Błąd zapisu.');
      }
    }

    function saveCaptionPng() {
      exportCanvasPng(captionCanvasRef.value, 'opis');
    }

    function saveMyDrawingPng() {
      if (!lastMyDrawing.value) return;
      if (savedPreviewCanvasRef.value) {
        renderStrokes(savedPreviewCanvasRef.value, lastMyDrawing.value);
        exportCanvasPng(savedPreviewCanvasRef.value, 'moj-bazgrol');
        return;
      }
      const temp = document.createElement('canvas');
      temp.width = CANVAS_W;
      temp.height = CANVAS_H;
      renderStrokes(temp, lastMyDrawing.value);
      exportCanvasPng(temp, 'moj-bazgrol');
    }

    function setVoteThumbRef(id, el) {
      if (el) voteThumbEls.set(id, el);
      else voteThumbEls.delete(id);
    }

    async function drawVoteThumbs() {
      await nextTick();
      for (const opt of voteOptions.value) {
        const el = voteThumbEls.get(opt.id);
        if (el) {
          renderStrokes(el, opt.strokes || []);
        }
      }
    }

    async function drawCaptionCanvas() {
      await nextTick();
      if (captionCanvasRef.value) {
        renderStrokes(captionCanvasRef.value, taskStrokes.value);
      }
    }

    async function drawSavedPreview() {
      await nextTick();
      if (savedPreviewCanvasRef.value && lastMyDrawing.value) {
        renderStrokes(savedPreviewCanvasRef.value, lastMyDrawing.value);
      }
    }

    // Watchers for phase transitions
    watch(
      [phase, () => g.value.round, () => g.value.stepIndex, () => g.value.suggestedPrompt],
      async () => {
        if (!g.value.hasSubmitted && (phase.value === 'write_prompt' || phase.value === 'draw' || phase.value === 'caption')) {
          localSubmitted.value = false;
        }
        if (!g.value.hasVoted && phase.value === 'voting') {
          voteSentLocal.value = false;
        }

        if (phase.value === 'write_prompt') {
          const key = `${g.value.stepIndex || 0}|${g.value.suggestedPrompt || ''}`;
          if (key !== promptInitKey) {
            promptInitKey = key;
            if (!promptText.value || !g.value.hasSubmitted) {
              promptText.value = String(g.value.suggestedPrompt || '');
            }
          }
        }

        if (phase.value === 'draw') {
          const dk = currentDrawKey.value;
          if (dk !== drawInitKey) {
            drawInitKey = dk;
            autoSubmittedDrawKey = '';
            localSubmitted.value = Boolean(g.value.hasSubmitted);
            clearCanvasBuffer();
          }
          await nextTick();
          if (drawCanvasRef.value && !hasSubmitted.value) {
            redrawActiveCanvas();
          }
        }

        if (phase.value === 'caption') {
          const ck = `${g.value.stepIndex || 0}|${taskStrokes.value.length}`;
          if (ck !== captionInitKey) {
            captionInitKey = ck;
            captionText.value = '';
          }
          drawCaptionCanvas();
        }

        if (phase.value === 'voting') {
          const vk = `${mode.value}|${g.value.round || 1}|${voteOptions.value.length}`;
          if (vk !== voteInitKey) {
            voteInitKey = vk;
            selectedTargetId.value = '';
            selectedCursedId.value = '';
            voteSentLocal.value = Boolean(g.value.hasVoted);
          }
          drawVoteThumbs();
        }

        if ((phase.value === 'showcase' || phase.value === 'reveal' || phase.value === 'finished' || hasSubmitted.value) && lastMyDrawing.value) {
          drawSavedPreview();
        }
      },
      { immediate: true }
    );

    watch(
      () => g.value.hasSubmitted,
      (val) => {
        if (val) {
          localSubmitted.value = true;
          if (lastMyDrawing.value) drawSavedPreview();
        }
      }
    );

    watch(
      () => g.value.hasVoted,
      (val) => {
        if (val) voteSentLocal.value = true;
      }
    );

    watch(
      () => g.value.timerRemaining,
      (val) => {
        if (val === null || val === undefined || val === '') return;
        const t = Number(val);
        if (
          phase.value === 'draw' &&
          !hasSubmitted.value &&
          Number.isFinite(t) &&
          t <= 1 &&
          t >= 0 &&
          autoSubmittedDrawKey !== currentDrawKey.value
        ) {
          submitDrawing(true);
        }
      }
    );

    onMounted(() => {
      if (phase.value === 'draw' && !hasSubmitted.value) {
        nextTick(() => redrawActiveCanvas());
      } else if (phase.value === 'caption') {
        drawCaptionCanvas();
      } else if (phase.value === 'voting') {
        drawVoteThumbs();
      }
      if (lastMyDrawing.value) {
        drawSavedPreview();
      }
    });

    onBeforeUnmount(() => {
      if (activePointerId !== null) releaseActivePointer(activePointerId);
      if (saveFlashTimer) window.clearTimeout(saveFlashTimer);
      voteThumbEls.clear();
    });

    return {
      CANVAS_W,
      CANVAS_H,
      PALETTE,
      BRUSH_SIZES,
      MAX_TEXT_LENGTH,
      g,
      mode,
      phase,
      timerSeconds,
      isUrgent,
      showTimer,
      hasSubmitted,
      hasVoted,
      myScore,
      drawPrompt,
      taskStrokes,
      voteOptions,
      canPickCursed,
      allowSelfVoteFallback,
      myChosenTargetLabel,
      myChosenCursedLabel,
      drawCanvasRef,
      captionCanvasRef,
      savedPreviewCanvasRef,
      promptText,
      captionText,
      selectedColor,
      selectedWidth,
      strokeCount,
      inkPercent,
      limitHit,
      saveFlash,
      selectedTargetId,
      selectedCursedId,
      lastMyDrawing,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      undoStroke,
      clearDrawing,
      useSuggestion,
      submitPrompt,
      submitCaption,
      submitDrawing,
      pickBest,
      pickCursed,
      submitVote,
      saveCaptionPng,
      saveMyDrawingPng,
      setVoteThumbRef,
    };
  },
  template: `
    <div class="party-phone-shell">
      <!-- Top Phone Bar -->
      <div class="party-phone-topbar">
        <div style="display: flex; align-items: center; gap: 8px;">
          <span class="badge badge-jp2">🎨 Bazgroły</span>
          <span class="badge" :class="mode === 'battle' ? 'badge-unhinged' : 'badge-neutral'">
            {{ mode === 'battle' ? 'Bitwa' : 'Telefon' }}
          </span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <span style="font-weight: 900; font-size: 0.88rem; color: var(--p-gold);">{{ myScore }} pkt</span>
          <span
            v-if="showTimer"
            class="tv-timer-pill"
            :class="{ 'is-urgent': isUrgent }"
            style="font-size: 0.92rem; padding: 3px 9px;"
          >
            {{ timerSeconds }}s
          </span>
        </div>
      </div>

      <div v-if="saveFlash" class="badge badge-success" style="align-self: center; font-size: 0.86rem; padding: 6px 14px;">
        {{ saveFlash }}
      </div>

      <!-- PHASE: write_prompt (chain) -->
      <div v-if="phase === 'write_prompt'" class="party-phone-card">
        <template v-if="hasSubmitted">
          <div style="text-align: center; padding: 18px 8px; display: flex; flex-direction: column; gap: 8px;">
            <span style="font-size: 2.6rem;">✅</span>
            <h3 style="margin: 0; font-size: 1.35rem; font-weight: 900;">Hasło poszło!</h3>
            <p style="margin: 0; color: var(--p-muted); font-size: 0.95rem;">
              Patrz na TV i czekaj, aż reszta ogarnie swoje zjebane pomysły.
            </p>
          </div>
        </template>
        <template v-else>
          <div>
            <div style="font-size: 0.78rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--p-gold);">
              Krok 1 · Start książki
            </div>
            <h3 style="margin: 4px 0 0; font-size: 1.25rem; font-weight: 900;">Wpisz hasło do narysowania</h3>
          </div>

          <input
            v-model="promptText"
            type="text"
            class="input"
            :maxlength="MAX_TEXT_LENGTH"
            placeholder="Np. Gołąb odbierający mandat…"
            @keyup.enter="submitPrompt"
          />

          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
            <span style="font-size: 0.78rem; color: var(--p-muted); font-weight: 700;">
              {{ promptText.length }} / {{ MAX_TEXT_LENGTH }}
            </span>
            <button
              v-if="g.suggestedPrompt"
              type="button"
              class="btn btn-secondary btn-sm"
              @click="useSuggestion"
            >
              🎲 Użyj propozycji
            </button>
          </div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!promptText.trim()"
            @click="submitPrompt"
          >
            WYŚLIJ HASŁO
          </button>
        </template>
      </div>

      <!-- PHASE: draw (chain & battle) -->
      <div v-else-if="phase === 'draw'" class="party-phone-card" style="gap: 10px;">
        <template v-if="hasSubmitted">
          <div style="text-align: center; padding: 14px 8px; display: flex; flex-direction: column; gap: 10px; align-items: center;">
            <span style="font-size: 2.5rem;">🎨</span>
            <h3 style="margin: 0; font-size: 1.3rem; font-weight: 900;">Arcydzieło wysłane!</h3>
            <p style="margin: 0; color: var(--p-muted); font-size: 0.92rem;">
              Teraz modlimy się, żeby ktokolwiek zgadł co to kurwa jest.
            </p>
            <div v-if="lastMyDrawing" class="draw-canvas-wrap" style="max-width: 360px;">
              <canvas
                ref="savedPreviewCanvasRef"
                :width="CANVAS_W"
                :height="CANVAS_H"
                class="draw-canvas"
              ></canvas>
            </div>
            <button
              v-if="lastMyDrawing"
              type="button"
              class="phone-btn btn-cyan"
              style="width: 100%;"
              @click="saveMyDrawingPng"
            >
              💾 Zapisz mój bazgroł (PNG)
            </button>
          </div>
        </template>
        <template v-else>
          <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;">
            <div style="min-width: 0;">
              <div style="font-size: 0.74rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--p-pink);">
                {{ mode === 'battle' ? 'Bitwa — narysuj:' : 'Narysuj:' }}
              </div>
              <div style="font-size: 1.08rem; font-weight: 900; line-height: 1.25; word-wrap: break-word;">
                {{ drawPrompt }}
              </div>
            </div>
            <span
              class="tv-timer-pill"
              :class="{ 'is-urgent': isUrgent }"
              style="font-size: 1.05rem; padding: 4px 10px; flex-shrink: 0;"
            >
              {{ timerSeconds }}s
            </span>
          </div>

          <div class="draw-canvas-wrap" @contextmenu.prevent>
            <canvas
              ref="drawCanvasRef"
              :width="CANVAS_W"
              :height="CANVAS_H"
              class="draw-canvas"
              draggable="false"
              style="touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerup="onPointerUp"
              @pointercancel="onPointerCancel"
            ></canvas>
          </div>

          <!-- Palette (8 colors) -->
          <div class="draw-palette" style="justify-content: space-between;">
            <div style="display: flex; gap: 7px; flex-wrap: wrap; align-items: center;">
              <button
                v-for="color in PALETTE"
                :key="color"
                type="button"
                class="draw-color-btn"
                :class="{ 'is-active': selectedColor === color }"
                :style="{ background: color }"
                :aria-label="'Kolor ' + color"
                @click="selectedColor = color"
              ></button>
            </div>
          </div>

          <!-- Brush sizes + ink meter -->
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 0.78rem; color: var(--p-muted); font-weight: 800;">Pędzel:</span>
              <button
                v-for="sz in BRUSH_SIZES"
                :key="sz"
                type="button"
                class="btn btn-secondary btn-sm"
                :style="selectedWidth === sz ? { borderColor: 'var(--p-gold)', background: 'rgba(250,204,21,0.18)' } : {}"
                style="min-width: 42px; height: 38px; padding: 0;"
                @click="selectedWidth = sz"
              >
                <span
                  :style="{
                    display: 'inline-block',
                    width: (sz + 4) + 'px',
                    height: (sz + 4) + 'px',
                    borderRadius: '999px',
                    background: selectedColor,
                  }"
                ></span>
              </button>
            </div>
            <span
              style="font-size: 0.76rem; font-weight: 800;"
              :style="{ color: limitHit ? 'var(--p-red)' : 'var(--p-muted)' }"
            >
              {{ limitHit ? 'LIMIT! Wyślij teraz!' : ('Tusz: ' + inkPercent + '% · ' + strokeCount + ' kr.') }}
            </span>
          </div>

          <!-- Actions -->
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <button
              type="button"
              class="phone-btn btn-secondary"
              style="min-height: 46px;"
              :disabled="strokeCount === 0"
              @click="undoStroke"
            >
              ↩️ Cofnij
            </button>
            <button
              type="button"
              class="phone-btn btn-secondary"
              style="min-height: 46px;"
              :disabled="strokeCount === 0"
              @click="clearDrawing"
            >
              🗑️ Wyczyść
            </button>
          </div>

          <button
            type="button"
            class="phone-btn btn-lime"
            style="min-height: 58px; font-size: 1.18rem; letter-spacing: 0.04em;"
            @click="submitDrawing(false)"
          >
            ✅ GOTOWE!
          </button>
        </template>
      </div>

      <!-- PHASE: caption (chain) -->
      <div v-else-if="phase === 'caption'" class="party-phone-card">
        <template v-if="hasSubmitted">
          <div style="text-align: center; padding: 18px 8px; display: flex; flex-direction: column; gap: 8px;">
            <span style="font-size: 2.5rem;">✍️</span>
            <h3 style="margin: 0; font-size: 1.3rem; font-weight: 900;">Opis wysłany!</h3>
            <p style="margin: 0; color: var(--p-muted); font-size: 0.94rem;">
              Patrz na TV i czekaj na kolejne dzieło zniszczenia.
            </p>
          </div>
        </template>
        <template v-else>
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
            <div>
              <div style="font-size: 0.75rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--p-cyan);">
                Opisz ten bazgroł
              </div>
              <h3 style="margin: 2px 0 0; font-size: 1.18rem; font-weight: 900;">Co to kurwa jest?</h3>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" @click="saveCaptionPng">
              💾 Zapisz
            </button>
          </div>

          <div class="draw-canvas-wrap">
            <canvas
              ref="captionCanvasRef"
              :width="CANVAS_W"
              :height="CANVAS_H"
              class="draw-canvas"
            ></canvas>
            <div
              v-if="taskStrokes.length === 0"
              style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-weight: 800; color: var(--p-muted); padding: 12px; text-align: center;"
            >
              💀 Puste płótno — wyobraź sobie ten dramat
            </div>
          </div>

          <input
            v-model="captionText"
            type="text"
            class="input"
            :maxlength="MAX_TEXT_LENGTH"
            placeholder="Wpisz swój opis…"
            @keyup.enter="submitCaption"
          />
          <div style="font-size: 0.78rem; color: var(--p-muted); font-weight: 700; text-align: right;">
            {{ captionText.length }} / {{ MAX_TEXT_LENGTH }}
          </div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!captionText.trim()"
            @click="submitCaption"
          >
            WYŚLIJ OPIS
          </button>
        </template>
      </div>

      <!-- PHASE: voting (chain & battle) -->
      <div v-else-if="phase === 'voting'" class="party-phone-card">
        <template v-if="hasVoted">
          <div style="text-align: center; padding: 18px 8px; display: flex; flex-direction: column; gap: 10px;">
            <span style="font-size: 2.5rem;">🗳️</span>
            <h3 style="margin: 0; font-size: 1.3rem; font-weight: 900;">Głos oddany!</h3>
            <p v-if="myChosenTargetLabel" style="margin: 0; color: var(--p-gold); font-weight: 800;">
              🏆 {{ myChosenTargetLabel }}
            </p>
            <p v-if="mode === 'battle' && myChosenCursedLabel" style="margin: 0; color: #f87171; font-weight: 800;">
              💀 {{ myChosenCursedLabel }}
            </p>
            <p style="margin: 0; color: var(--p-muted); font-size: 0.92rem;">
              Patrz na TV, zaraz wszystko się wyda!
            </p>
          </div>
        </template>
        <template v-else>
          <div>
            <div style="font-size: 0.75rem; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: var(--p-gold);">
              Głosowanie
            </div>
            <h3 style="margin: 2px 0 4px; font-size: 1.2rem; font-weight: 900;">
              {{ mode === 'battle' ? 'Wybierz najlepszy (i opcjonalnie przeklęty)' : 'Która książka rozjebała system?' }}
            </h3>
            <div v-if="mode === 'battle' && g.currentPrompt" style="font-size: 0.88rem; color: var(--p-muted); font-weight: 700;">
              Hasło: „{{ g.currentPrompt }}”
            </div>
          </div>

          <div style="display: flex; flex-direction: column; gap: 10px;">
            <template v-if="mode === 'chain'">
              <button
                v-for="opt in voteOptions"
                :key="opt.id"
                type="button"
                class="phone-option-btn"
                :class="{
                  'is-mine': opt.isMine && !allowSelfVoteFallback,
                  'is-gold': selectedTargetId === opt.id,
                }"
                :disabled="opt.isMine && !allowSelfVoteFallback"
                style="display: flex; flex-direction: column; gap: 8px;"
                @click="pickBest(opt)"
              >
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%;">
                  <span style="line-height: 1.25;">{{ opt.label }}</span>
                  <span v-if="opt.isMine && !allowSelfVoteFallback" class="badge badge-muted">Twoje</span>
                  <span v-else-if="selectedTargetId === opt.id" class="badge badge-jp2">Wybrano</span>
                </div>
                <div v-if="opt.strokes && opt.strokes.length > 0" class="draw-canvas-wrap" style="border-width: 1px;">
                  <canvas
                    :ref="(el) => setVoteThumbRef(opt.id, el)"
                    :width="CANVAS_W"
                    :height="CANVAS_H"
                    class="draw-canvas"
                  ></canvas>
                </div>
              </button>
            </template>

            <template v-else>
              <div
                v-for="opt in voteOptions"
                :key="opt.id"
                class="phone-option-btn"
                :class="{
                  'is-mine': opt.isMine && !allowSelfVoteFallback,
                  'is-gold': selectedTargetId === opt.id,
                  'is-selected': selectedCursedId === opt.id && selectedTargetId !== opt.id,
                }"
                style="cursor: default; display: flex; flex-direction: column; gap: 8px;"
              >
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                  <span style="font-weight: 900;">{{ opt.label }}</span>
                  <span v-if="opt.isMine && !allowSelfVoteFallback" class="badge badge-muted">Twój bazgroł</span>
                  <span v-else-if="selectedTargetId === opt.id" class="badge badge-jp2">🏆 Najlepszy</span>
                  <span v-else-if="selectedCursedId === opt.id" class="badge badge-unhinged">💀 Przeklęty</span>
                </div>

                <div class="draw-canvas-wrap" style="border-width: 1px;">
                  <canvas
                    :ref="(el) => setVoteThumbRef(opt.id, el)"
                    :width="CANVAS_W"
                    :height="CANVAS_H"
                    class="draw-canvas"
                  ></canvas>
                  <div
                    v-if="!opt.strokes || opt.strokes.length === 0"
                    style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 0.85rem; color: var(--p-muted); font-weight: 800;"
                  >
                    Puste płótno
                  </div>
                </div>

                <div v-if="!opt.isMine || allowSelfVoteFallback" style="display: flex; gap: 8px;">
                  <button
                    type="button"
                    class="phone-btn"
                    :class="selectedTargetId === opt.id ? 'btn-gold' : 'btn-secondary'"
                    style="flex: 1; min-height: 44px; font-size: 0.9rem; padding: 8px 10px;"
                    @click="pickBest(opt)"
                  >
                    🏆 Najlepszy
                  </button>
                  <button
                    v-if="canPickCursed"
                    type="button"
                    class="phone-btn"
                    :class="selectedCursedId === opt.id ? 'btn-danger-neon' : 'btn-secondary'"
                    style="flex: 1; min-height: 44px; font-size: 0.9rem; padding: 8px 10px;"
                    @click="pickCursed(opt)"
                  >
                    💀 Przeklęty
                  </button>
                </div>
              </div>
            </template>
          </div>

          <button
            type="button"
            class="phone-btn btn-neon"
            :disabled="!selectedTargetId"
            @click="submitVote"
          >
            GŁOSUJ
          </button>
        </template>
      </div>

      <!-- PHASE: showcase / reveal / finished -->
      <div v-else class="party-phone-card" style="text-align: center; align-items: center; padding: 24px 16px; gap: 14px;">
        <span style="font-size: 3rem;">
          {{ phase === 'showcase' ? '📺' : (phase === 'reveal' ? '🚨' : '🏆') }}
        </span>
        <h2 style="margin: 0; font-size: 1.65rem; font-weight: 900;">Patrz na TV!</h2>
        <p style="margin: 0; color: var(--p-muted); font-size: 0.98rem;">
          <template v-if="phase === 'showcase'">Na dużym ekranie właśnie lecą Wasze bazgroły — trzymajcie drinki!</template>
          <template v-else-if="phase === 'reveal'">Na TV właśnie wychodzi prawda, kto stworzył te abominacje.</template>
          <template v-else-if="phase === 'finished'">Koniec rysowania! Sprawdź wyniki i nagrody na TV.</template>
          <template v-else>Zaraz ruszamy dalej — miej oko na ekran!</template>
        </p>

        <template v-if="lastMyDrawing">
          <div class="draw-canvas-wrap" style="max-width: 340px;">
            <canvas
              ref="savedPreviewCanvasRef"
              :width="CANVAS_W"
              :height="CANVAS_H"
              class="draw-canvas"
            ></canvas>
          </div>
          <button
            type="button"
            class="phone-btn btn-cyan"
            style="width: 100%;"
            @click="saveMyDrawingPng"
          >
            💾 Zapisz mój ostatni bazgroł
          </button>
        </template>
      </div>
    </div>
  `,
};
