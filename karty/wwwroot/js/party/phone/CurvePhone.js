import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { partyStore, sendCurveInput } from '../partyStore.js';

const HEARTBEAT_MS = 120;

const EFFECT_STYLES = {
  'ODWRÓCONE STEROWANIE!': { icon: '🍺', bg: 'rgba(239, 68, 68, 0.28)', border: '#ef4444', color: '#fecaca' },
  'L4 GHOST': { icon: '👻', bg: 'rgba(6, 182, 212, 0.24)', border: '#06b6d4', color: '#cffafe' },
  'GRUBY ŚLAD': { icon: '🥙', bg: 'rgba(249, 115, 22, 0.24)', border: '#f97316', color: '#ffedd5' },
  'KAWA + RED BULL': { icon: '⚡', bg: 'rgba(250, 204, 21, 0.24)', border: '#facc15', color: '#fef9c3' },
  'KOREK NA S7': { icon: '🐌', bg: 'rgba(168, 85, 247, 0.24)', border: '#a855f7', color: '#f3e8ff' },
};

function getEffectStyle(label) {
  return EFFECT_STYLES[label] || {
    icon: '✨',
    bg: 'rgba(255, 255, 255, 0.1)',
    border: 'rgba(255, 255, 255, 0.35)',
    color: '#f7f4ec',
  };
}

export default {
  name: 'CurvePhone',
  props: {
    hub: { type: Object, default: null },
    game: { type: Object, default: null },
  },
  setup(props) {
    const isLeftPressed = ref(false);
    const isRightPressed = ref(false);
    const isBoostPressed = ref(false);

    // Multi-touch pointer state: pointerId -> { role: 'left' | 'right' | 'boost', seq: number }
    const activePointers = new Map();
    let pointerSeq = 0;

    // Keyboard fallback state for desktop testing
    const keyHeld = { left: false, right: false, boost: false };
    let lastKeyDir = 0;

    let lastSentDir = 0;
    let lastSentBoost = false;
    let heartbeatTimer = null;

    const hud = computed(() => partyStore.curveHud || props.game || null);

    const phase = computed(() => hud.value?.phase || props.game?.phase || 'preview');
    const round = computed(() => hud.value?.round ?? props.game?.round ?? 1);
    const countdown = computed(() => Math.max(0, Math.ceil(Number(hud.value?.countdown ?? props.game?.countdown ?? 0))));
    const alive = computed(() => (hud.value?.alive ?? props.game?.alive) !== false);
    const score = computed(() => Number(hud.value?.score ?? props.game?.score ?? 0));
    const targetScore = computed(() => Number(hud.value?.targetScore ?? props.game?.targetScore ?? 10));
    const boostEnergy = computed(() => {
      const val = Number(hud.value?.boostEnergy ?? props.game?.boostEnergy ?? 100);
      if (!Number.isFinite(val)) return 0;
      return Math.max(0, Math.min(100, Math.round(val)));
    });
    const snakeColor = computed(() => hud.value?.color || props.game?.color || '#84cc16');
    const lastKill = computed(() => hud.value?.lastKill || props.game?.lastKill || '');
    const roundWinnerName = computed(() => props.game?.roundWinnerName || '');

    const activeEffects = computed(() => {
      const raw = hud.value?.activeEffects ?? props.game?.activeEffects;
      return Array.isArray(raw) ? raw : [];
    });

    const isInverted = computed(() => {
      if (activeEffects.value.some((e) => String(e).toUpperCase().includes('ODWRÓCONE'))) {
        return true;
      }
      return Boolean(!partyStore.curveHud && props.game?.inverted);
    });

    const otherEffects = computed(() =>
      activeEffects.value
        .filter((e) => !String(e).toUpperCase().includes('ODWRÓCONE'))
        .map((label) => ({ label, style: getEffectStyle(label) })),
    );

    const statusBadge = computed(() => {
      if (phase.value === 'finished') return '🏁 KONIEC';
      if (phase.value === 'preview') return `⏱ START ZA ${Math.max(1, countdown.value)}`;
      if (!alive.value) return '💀 ZGON';
      return 'ŻYJESZ';
    });

    const padHint = computed(() => {
      if (phase.value === 'finished') return 'Koniec jazdy — patrz na podium na TV.';
      if (phase.value === 'round_over') {
        return roundWinnerName.value
          ? `Runda dla: ${roundWinnerName.value}. Zaraz kolejna rzeź!`
          : 'Koniec rundy — zaraz lecimy dalej!';
      }
      if (!alive.value) return 'Rozwaliłeś się — czekaj aż reszta się rozpierdoli.';
      if (phase.value === 'preview') return 'Patrz na swoją strzałkę na TV!';
      return '';
    });

    // Subtle haptic buzz when dying
    watch(alive, (next, prev) => {
      if (prev === true && next === false && phase.value === 'playing') {
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([70, 40, 120]);
          }
        } catch {
          // ignore
        }
      }
    });

    function computeInput() {
      let leftSeq = 0;
      let rightSeq = 0;
      let ptrBoost = false;

      for (const entry of activePointers.values()) {
        if (entry.role === 'left' && entry.seq > leftSeq) leftSeq = entry.seq;
        else if (entry.role === 'right' && entry.seq > rightSeq) rightSeq = entry.seq;
        else if (entry.role === 'boost') ptrBoost = true;
      }

      let ptrDir = 0;
      if (leftSeq > 0 && rightSeq === 0) ptrDir = -1;
      else if (rightSeq > 0 && leftSeq === 0) ptrDir = 1;
      else if (leftSeq > 0 && rightSeq > 0) ptrDir = leftSeq > rightSeq ? -1 : 1;

      let kbDir = 0;
      if (keyHeld.left && !keyHeld.right) kbDir = -1;
      else if (keyHeld.right && !keyHeld.left) kbDir = 1;
      else if (keyHeld.left && keyHeld.right) kbDir = lastKeyDir || 1;

      const dir = ptrDir !== 0 ? ptrDir : kbDir;
      const boost = ptrBoost || keyHeld.boost;
      return { dir, boost };
    }

    function stopHeartbeat() {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    }

    function ensureHeartbeat() {
      if (heartbeatTimer !== null) return;
      heartbeatTimer = window.setInterval(() => {
        if (lastSentDir !== 0 || lastSentBoost) {
          sendCurveInput(lastSentDir, lastSentBoost);
        } else {
          stopHeartbeat();
        }
      }, HEARTBEAT_MS);
    }

    function syncInput(forceSend = false) {
      const { dir, boost } = computeInput();

      const nextLeft = dir === -1;
      const nextRight = dir === 1;
      if (isLeftPressed.value !== nextLeft) isLeftPressed.value = nextLeft;
      if (isRightPressed.value !== nextRight) isRightPressed.value = nextRight;
      if (isBoostPressed.value !== boost) isBoostPressed.value = boost;

      if (forceSend || dir !== lastSentDir || boost !== lastSentBoost) {
        lastSentDir = dir;
        lastSentBoost = boost;
        sendCurveInput(dir, boost);
      }

      if (dir !== 0 || boost) {
        ensureHeartbeat();
      } else {
        stopHeartbeat();
      }
    }

    function onPadDown(e, role) {
      e.preventDefault();
      try {
        if (e.currentTarget && typeof e.currentTarget.setPointerCapture === 'function') {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      } catch {
        // ignore capture errors on unsupported browsers
      }
      activePointers.set(e.pointerId, { role, seq: ++pointerSeq });
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      } catch {
        // ignore
      }
      syncInput();
    }

    function onPadUp(e) {
      if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      if (e && activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
        syncInput();
      }
    }

    function onWindowPointerRelease(e) {
      if (activePointers.has(e.pointerId)) {
        activePointers.delete(e.pointerId);
        syncInput();
      }
    }

    function clearAllInputs() {
      const hadAny =
        activePointers.size > 0 ||
        keyHeld.left ||
        keyHeld.right ||
        keyHeld.boost ||
        lastSentDir !== 0 ||
        lastSentBoost;
      activePointers.clear();
      keyHeld.left = false;
      keyHeld.right = false;
      keyHeld.boost = false;
      lastKeyDir = 0;
      if (hadAny) {
        syncInput(true);
      } else {
        stopHeartbeat();
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') {
        clearAllInputs();
      }
    }

    function onKeyDown(e) {
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (!keyHeld.left) {
          keyHeld.left = true;
          lastKeyDir = -1;
          syncInput();
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (!keyHeld.right) {
          keyHeld.right = true;
          lastKeyDir = 1;
          syncInput();
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!keyHeld.boost) {
          keyHeld.boost = true;
          syncInput();
        }
      }
    }

    function onKeyUp(e) {
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (keyHeld.left) {
          keyHeld.left = false;
          if (keyHeld.right) lastKeyDir = 1;
          syncInput();
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (keyHeld.right) {
          keyHeld.right = false;
          if (keyHeld.left) lastKeyDir = -1;
          syncInput();
        }
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (keyHeld.boost) {
          keyHeld.boost = false;
          syncInput();
        }
      }
    }

    onMounted(() => {
      window.addEventListener('pointerup', onWindowPointerRelease, { passive: true });
      window.addEventListener('pointercancel', onWindowPointerRelease, { passive: true });
      window.addEventListener('keydown', onKeyDown, { passive: false });
      window.addEventListener('keyup', onKeyUp, { passive: false });
      window.addEventListener('blur', clearAllInputs);
      document.addEventListener('visibilitychange', onVisibilityChange);
    });

    onBeforeUnmount(() => {
      stopHeartbeat();
      activePointers.clear();
      keyHeld.left = false;
      keyHeld.right = false;
      keyHeld.boost = false;
      window.removeEventListener('pointerup', onWindowPointerRelease);
      window.removeEventListener('pointercancel', onWindowPointerRelease);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sendCurveInput(0, false);
    });

    return {
      isLeftPressed,
      isRightPressed,
      isBoostPressed,
      phase,
      round,
      alive,
      score,
      targetScore,
      boostEnergy,
      snakeColor,
      lastKill,
      isInverted,
      otherEffects,
      statusBadge,
      padHint,
      onPadDown,
      onPadUp,
    };
  },
  template: `
    <div
      class="curve-pad-shell"
      @contextmenu.prevent
      style="touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;"
    >
      <!-- Top Player HUD -->
      <div
        class="party-phone-topbar"
        :style="{
          borderColor: alive ? snakeColor : '#ef4444',
          borderWidth: '2px',
          boxShadow: alive ? '0 0 18px ' + snakeColor + '44' : '0 0 18px rgba(239,68,68,0.35)',
        }"
      >
        <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
          <span
            :style="{
              width: '18px',
              height: '18px',
              borderRadius: '999px',
              background: snakeColor,
              boxShadow: '0 0 12px ' + snakeColor,
              flexShrink: 0,
              border: '2px solid #fff',
            }"
          ></span>
          <div style="display: flex; flex-direction: column; line-height: 1.15;">
            <span style="font-size: 0.7rem; color: var(--p-muted); font-weight: 800; letter-spacing: 0.08em;">
              RUNDA {{ round }}
            </span>
            <span style="font-family: var(--font-mono); font-size: 1.15rem; font-weight: 900; color: var(--p-gold);">
              {{ score }} / {{ targetScore }}
            </span>
          </div>
        </div>

        <div
          class="party-game-badge"
          :style="{
            fontSize: '0.88rem',
            padding: '6px 12px',
            color: alive && phase !== 'finished' ? '#84cc16' : (phase === 'finished' ? '#facc15' : '#fecaca'),
            background: alive && phase !== 'finished' ? 'rgba(132,204,22,0.18)' : (phase === 'finished' ? 'rgba(250,204,21,0.18)' : 'rgba(239,68,68,0.28)'),
            borderColor: alive && phase !== 'finished' ? 'rgba(132,204,22,0.6)' : (phase === 'finished' ? 'rgba(250,204,21,0.6)' : 'rgba(239,68,68,0.75)'),
          }"
        >
          {{ statusBadge }}
        </div>
      </div>

      <!-- Screaming Red Warning Banner for Inverted Controls -->
      <div
        v-if="isInverted && alive"
        style="
          padding: 12px 14px;
          border-radius: 16px;
          background: linear-gradient(135deg, rgba(239,68,68,0.92), rgba(236,72,153,0.9));
          border: 2px solid #fecaca;
          color: #fff;
          font-weight: 900;
          font-size: 1rem;
          text-align: center;
          letter-spacing: 0.04em;
          box-shadow: 0 0 26px rgba(239,68,68,0.55);
          animation: pulseUrgent 0.55s ease-in-out infinite alternate;
        "
      >
        ⚠️ ODWRÓCONE STEROWANIE! 🍺
      </div>

      <!-- Other Active Effects Pills -->
      <div
        v-if="otherEffects.length > 0 && alive"
        style="display: flex; flex-wrap: wrap; gap: 6px; justify-content: center;"
      >
        <div
          v-for="fx in otherEffects"
          :key="fx.label"
          :style="{
            padding: '5px 11px',
            borderRadius: '999px',
            background: fx.style.bg,
            border: '1.5px solid ' + fx.style.border,
            color: fx.style.color,
            fontSize: '0.82rem',
            font-weight: 900,
          }"
        >
          {{ fx.style.icon }} {{ fx.label }}
        </div>
      </div>

      <!-- Status / Last Kill Ticker -->
      <div
        v-if="padHint || lastKill"
        style="
          padding: 8px 12px;
          border-radius: 12px;
          background: rgba(255,255,255,0.05);
          border: 1px solid rgba(255,255,255,0.12);
          text-align: center;
          font-size: 0.86rem;
          font-weight: 800;
          color: var(--p-ink);
        "
        :style="!alive && phase === 'playing' ? { borderColor: 'rgba(239,68,68,0.55)', background: 'rgba(239,68,68,0.16)', color: '#fecaca' } : {}"
      >
        <span v-if="padHint">{{ padHint }}</span>
        <span v-else>💀 {{ lastKill }}</span>
      </div>

      <!-- Giant NITRO Button with Energy Fill Bar -->
      <button
        type="button"
        class="curve-nitro-btn"
        :class="{ 'is-pressed': isBoostPressed }"
        :style="{
          opacity: alive ? 1 : 0.45,
          borderColor: isBoostPressed ? '#facc15' : (boostEnergy > 15 ? '#06b6d4' : '#ef4444'),
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
        }"
        @pointerdown="(e) => onPadDown(e, 'boost')"
        @pointerup="onPadUp"
        @pointercancel="onPadUp"
        @lostpointercapture="onPadUp"
        @contextmenu.prevent
      >
        <span
          class="curve-nitro-fill"
          :style="{
            width: boostEnergy + '%',
            transition: 'width 0.12s linear',
            background: boostEnergy > 20
              ? 'linear-gradient(90deg, rgba(6,182,212,0.42), rgba(250,204,21,0.55))'
              : 'linear-gradient(90deg, rgba(239,68,68,0.5), rgba(249,115,22,0.45))',
          }"
        ></span>
        <span style="position: relative; z-index: 1; display: inline-flex; align-items: center; gap: 10px;">
          <span>⚡ NITRO</span>
          <span style="font-family: var(--font-mono); font-size: 1rem; color: var(--p-gold);">
            {{ boostEnergy }}%
          </span>
        </span>
      </button>

      <!-- Two Giant Left / Right Steering Pads -->
      <div class="curve-pad-row" :style="{ opacity: alive ? 1 : 0.42 }">
        <button
          type="button"
          class="curve-pad"
          :class="{ 'is-pressed': isLeftPressed }"
          :style="{
            borderColor: isLeftPressed ? '#facc15' : (isInverted ? '#ec4899' : snakeColor + '99'),
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
          }"
          @pointerdown="(e) => onPadDown(e, 'left')"
          @pointerup="onPadUp"
          @pointercancel="onPadUp"
          @lostpointercapture="onPadUp"
          @contextmenu.prevent
        >
          <span style="font-size: clamp(2rem, 9vw, 3.2rem); line-height: 1;">◀</span>
          <span>LEWO</span>
          <span v-if="isInverted" style="font-size: 0.78rem; color: #fecaca; font-weight: 800;">
            ⇄ (idzie w prawo!)
          </span>
        </button>

        <button
          type="button"
          class="curve-pad"
          :class="{ 'is-pressed': isRightPressed }"
          :style="{
            borderColor: isRightPressed ? '#facc15' : (isInverted ? '#ec4899' : snakeColor + '99'),
            touchAction: 'none',
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
          }"
          @pointerdown="(e) => onPadDown(e, 'right')"
          @pointerup="onPadUp"
          @pointercancel="onPadUp"
          @lostpointercapture="onPadUp"
          @contextmenu.prevent
        >
          <span style="font-size: clamp(2rem, 9vw, 3.2rem); line-height: 1;">▶</span>
          <span>PRAWO</span>
          <span v-if="isInverted" style="font-size: 0.78rem; color: #fecaca; font-weight: 800;">
            ⇄ (idzie w lewo!)
          </span>
        </button>
      </div>
    </div>
  `,
};
