import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import {
  store,
  connectWs,
  disconnectWs,
  sendCmd,
  saveSession,
  addToast,
  navigate,
  refreshNetwork,
  clearSession,
} from '../store.js';
import LobbySettings from './LobbySettings.js';
import PlayerView from './PlayerView.js';
import { playReveal, playWin, playSubmit } from '../sound.js';

const STYLE_ID = 'host-tv-view-styles';

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .htv-root {
      min-height: 100vh;
      background:
        radial-gradient(circle at 12% 8%, rgba(250, 204, 21, 0.08), transparent 34%),
        radial-gradient(circle at 88% 92%, rgba(239, 68, 68, 0.06), transparent 32%),
        var(--bg, #0c0c10);
      color: var(--text, #f5f5f7);
      font-family: var(--font-sans, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
    }
    .htv-root *, .htv-root *::before, .htv-root *::after {
      box-sizing: border-box;
    }

    .htv-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 0.85rem 1.5rem;
      border-bottom: 1px solid var(--border, #2a2a36);
      background: rgba(16, 16, 22, 0.88);
      backdrop-filter: blur(10px);
      position: sticky;
      top: 0;
      z-index: 30;
      flex-wrap: wrap;
    }
    .htv-topbar-group {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .htv-brand {
      font-weight: 900;
      font-size: 1.05rem;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--text, #f5f5f7);
    }
    .htv-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      padding: 0.35rem 0.75rem;
      border-radius: 999px;
      font-size: 0.85rem;
      font-weight: 700;
      background: var(--surface-2, #1f1f2a);
      border: 1px solid var(--border, #2f2f3f);
      color: var(--text, #f5f5f7);
    }
    .htv-pill--code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      letter-spacing: 0.16em;
      background: #050507;
      border-color: rgba(250, 204, 21, 0.4);
      color: var(--accent, #facc15);
    }
    .htv-pill--phase {
      background: rgba(250, 204, 21, 0.14);
      border-color: rgba(250, 204, 21, 0.35);
      color: var(--accent, #facc15);
      text-transform: uppercase;
      letter-spacing: 0.06em;
      font-size: 0.75rem;
    }
    .htv-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--muted, #71717a);
      flex-shrink: 0;
    }
    .htv-dot--ok { background: var(--success, #22c55e); box-shadow: 0 0 8px rgba(34, 197, 94, 0.7); }
    .htv-dot--warn { background: #f59e0b; animation: htv-pulse 1.2s ease-in-out infinite; }
    .htv-dot--off { background: var(--danger, #ef4444); }

    .htv-reconnect-bar {
      background: rgba(245, 158, 11, 0.18);
      border-bottom: 1px solid rgba(245, 158, 11, 0.45);
      color: #fde68a;
      text-align: center;
      padding: 0.5rem 1rem;
      font-size: 0.9rem;
      font-weight: 700;
    }

    .htv-main {
      flex: 1;
      width: 100%;
      max-width: 1480px;
      margin: 0 auto;
      padding: 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 1.5rem;
    }
    .htv-main--drawer-pad {
      padding-bottom: 5.5rem;
    }

    .htv-btn {
      appearance: none;
      border: 1px solid var(--border, #353547);
      background: var(--surface-2, #1e1e28);
      color: var(--text, #f5f5f7);
      font-family: inherit;
      font-weight: 800;
      font-size: 0.95rem;
      padding: 0.65rem 1.2rem;
      border-radius: 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      transition: transform 0.12s ease, background 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
    }
    .htv-btn:hover:not(:disabled) {
      background: #2b2b39;
      border-color: #4f4f66;
      transform: translateY(-1px);
    }
    .htv-btn:active:not(:disabled) {
      transform: translateY(0);
    }
    .htv-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .htv-btn--primary {
      background: var(--accent, #facc15);
      border-color: #eab308;
      color: #09090b;
    }
    .htv-btn--primary:hover:not(:disabled) {
      background: #fde047;
      border-color: #facc15;
    }
    .htv-btn--success {
      background: var(--success, #22c55e);
      border-color: #16a34a;
      color: #052e16;
    }
    .htv-btn--success:hover:not(:disabled) {
      background: #4ade80;
    }
    .htv-btn--danger {
      background: rgba(239, 68, 68, 0.16);
      border-color: rgba(239, 68, 68, 0.45);
      color: #fca5a5;
    }
    .htv-btn--danger:hover:not(:disabled) {
      background: rgba(239, 68, 68, 0.28);
      color: #fecaca;
    }
    .htv-btn--ghost {
      background: transparent;
      border-color: transparent;
      color: var(--muted, #a1a1aa);
    }
    .htv-btn--ghost:hover:not(:disabled) {
      background: rgba(255, 255, 255, 0.08);
      color: var(--text, #f5f5f7);
    }
    .htv-btn--lg {
      padding: 1rem 2rem;
      font-size: 1.2rem;
      border-radius: 16px;
      letter-spacing: 0.03em;
    }
    .htv-btn--sm {
      padding: 0.4rem 0.75rem;
      font-size: 0.82rem;
      border-radius: 9px;
    }

    .htv-panel {
      background: var(--surface, #15151c);
      border: 1px solid var(--border, #292935);
      border-radius: 20px;
      padding: 1.25rem 1.4rem;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32);
    }
    .htv-panel-title {
      margin: 0 0 0.85rem 0;
      font-size: 1rem;
      font-weight: 800;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--muted, #a1a1aa);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    /* Missing session fallback */
    .htv-fallback {
      max-width: 560px;
      margin: 4rem auto;
      text-align: center;
    }
    .htv-fallback h2 {
      margin: 0 0 0.5rem 0;
      font-size: 1.75rem;
    }
    .htv-fallback p {
      color: var(--muted, #a1a1aa);
      margin: 0 0 1.25rem 0;
      line-height: 1.5;
    }
    .htv-fallback-form {
      display: flex;
      flex-direction: column;
      gap: 0.8rem;
      text-align: left;
      margin-top: 1.25rem;
      padding-top: 1.25rem;
      border-top: 1px solid var(--border, #292935);
    }
    .htv-input, .htv-select {
      width: 100%;
      padding: 0.7rem 0.9rem;
      border-radius: 12px;
      border: 1px solid var(--border, #353547);
      background: #0d0d13;
      color: var(--text, #f5f5f7);
      font-family: inherit;
      font-size: 0.95rem;
    }
    .htv-input:focus, .htv-select:focus {
      outline: 2px solid rgba(250, 204, 21, 0.55);
      border-color: var(--accent, #facc15);
    }
    .htv-checkbox-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      font-size: 0.95rem;
      color: var(--text, #f5f5f7);
      cursor: pointer;
    }

    /* Lobby layout */
    .htv-lobby-grid {
      display: grid;
      grid-template-columns: minmax(320px, 440px) minmax(0, 1fr);
      gap: 1.5rem;
      align-items: start;
    }
    @media (max-width: 960px) {
      .htv-lobby-grid {
        grid-template-columns: 1fr;
      }
    }
    .htv-qr-card {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      text-align: center;
    }
    .htv-qr-frame {
      background: #ffffff;
      padding: 18px;
      border-radius: 22px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45);
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .htv-qr-img {
      width: min(300px, 65vw);
      height: min(300px, 65vw);
      display: block;
      image-rendering: crisp-edges;
    }
    .htv-room-code-big {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: clamp(3.2rem, 7vw, 5.2rem);
      font-weight: 900;
      letter-spacing: 0.22em;
      line-height: 1;
      padding-left: 0.22em;
      color: var(--accent, #facc15);
      text-shadow: 0 6px 24px rgba(250, 204, 21, 0.25);
    }
    .htv-url-display {
      width: 100%;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.88rem;
      color: #d4d4d8;
      background: #0b0b10;
      border: 1px solid var(--border, #2a2a36);
      border-radius: 10px;
      padding: 0.55rem 0.75rem;
      word-break: break-all;
    }
    .htv-net-warn {
      width: 100%;
      background: rgba(245, 158, 11, 0.14);
      border: 1px solid rgba(245, 158, 11, 0.4);
      color: #fcd34d;
      border-radius: 10px;
      padding: 0.55rem 0.75rem;
      font-size: 0.84rem;
      text-align: left;
    }
    .htv-field {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      text-align: left;
    }
    .htv-label {
      font-size: 0.8rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted, #a1a1aa);
    }
    .htv-firewall {
      width: 100%;
      text-align: left;
      background: #0e0e14;
      border: 1px solid var(--border, #292935);
      border-radius: 12px;
      padding: 0.65rem 0.9rem;
    }
    .htv-firewall summary {
      cursor: pointer;
      font-weight: 700;
      font-size: 0.88rem;
      color: #d4d4d8;
      user-select: none;
    }
    .htv-cmd-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.6rem;
    }
    .htv-cmd-code {
      flex: 1;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.78rem;
      background: #050507;
      border: 1px solid #262632;
      border-radius: 8px;
      padding: 0.45rem 0.6rem;
      color: #a7f3d0;
      overflow-x: auto;
      white-space: nowrap;
    }

    .htv-lobby-right {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }
    .htv-players-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
      gap: 0.7rem;
    }
    .htv-player-chip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.7rem 0.9rem;
      border-radius: 14px;
      background: #0e0e14;
      border: 1px solid var(--border, #292935);
    }
    .htv-player-chip--off {
      opacity: 0.58;
    }
    .htv-player-meta {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      min-width: 0;
    }
    .htv-player-name {
      font-weight: 800;
      font-size: 1rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .htv-mini-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.14rem 0.45rem;
      border-radius: 6px;
      font-size: 0.68rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: #272734;
      color: #d4d4d8;
      white-space: nowrap;
    }
    .htv-mini-badge--host { background: rgba(250, 204, 21, 0.2); color: #fde047; }
    .htv-mini-badge--bot { background: rgba(168, 85, 247, 0.22); color: #d8b4fe; }
    .htv-mini-badge--czar { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; }
    .htv-mini-badge--ok { background: rgba(34, 197, 94, 0.2); color: #86efac; }
    .htv-mini-badge--afk { background: rgba(245, 158, 11, 0.2); color: #fcd34d; }
    .htv-mini-badge--off { background: rgba(239, 68, 68, 0.2); color: #fca5a5; }

    .htv-start-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .htv-start-hint {
      color: var(--muted, #a1a1aa);
      font-size: 0.92rem;
    }

    /* Black card (TV scale) */
    .htv-playing-stage {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.5rem;
    }
    .htv-stage-header {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
    }
    .htv-timer {
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.55rem 1.15rem;
      border-radius: 16px;
      background: #181822;
      border: 2px solid #323244;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: clamp(1.4rem, 2.8vw, 2.2rem);
      font-weight: 900;
      color: var(--text, #f5f5f7);
      min-width: 112px;
      justify-content: center;
    }
    .htv-timer--urgent {
      border-color: var(--danger, #ef4444);
      background: rgba(239, 68, 68, 0.18);
      color: #fecaca;
      box-shadow: 0 0 28px rgba(239, 68, 68, 0.4);
      animation: htv-pulse 0.85s ease-in-out infinite;
    }
    .htv-black-card {
      width: 100%;
      max-width: 820px;
      min-height: 290px;
      background: linear-gradient(155deg, #141418 0%, #050507 100%);
      color: #fafafa;
      border: 2px solid #2b2b35;
      border-radius: 26px;
      padding: clamp(1.6rem, 3.5vw, 2.8rem);
      box-shadow: 0 26px 65px rgba(0, 0, 0, 0.65);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 1.5rem;
    }
    .htv-black-card--compact {
      max-width: none;
      min-height: 200px;
      padding: 1.5rem 1.9rem;
      border-radius: 22px;
    }
    .htv-black-card-text {
      font-size: clamp(1.7rem, 3.5vw, 2.85rem);
      font-weight: 800;
      line-height: 1.24;
      letter-spacing: -0.015em;
      overflow-wrap: anywhere;
    }
    .htv-black-card--compact .htv-black-card-text {
      font-size: clamp(1.35rem, 2.6vw, 2.05rem);
    }
    .htv-blank-line {
      display: inline-block;
      min-width: 3.4em;
      border-bottom: 4px solid #fafafa;
      margin: 0 0.14em;
      transform: translateY(-0.1em);
    }
    .htv-black-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }
    .htv-pack-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.36rem 0.85rem;
      border-radius: 999px;
      font-size: 0.84rem;
      font-weight: 800;
      background: rgba(255, 255, 255, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.2);
      color: #e4e4e7;
    }
    .htv-pack-badge--special {
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.26), rgba(217, 119, 6, 0.26));
      border-color: rgba(250, 204, 21, 0.85);
      color: #fde047;
      box-shadow: 0 0 18px rgba(250, 204, 21, 0.22);
    }
    .htv-spice-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.32rem 0.7rem;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 800;
      background: rgba(239, 68, 68, 0.16);
      border: 1px solid rgba(239, 68, 68, 0.4);
      color: #fca5a5;
    }
    .htv-spice-badge--funny {
      background: rgba(56, 189, 248, 0.15);
      border-color: rgba(56, 189, 248, 0.38);
      color: #7dd3fc;
    }
    .htv-spice-badge--neutral {
      background: rgba(161, 161, 170, 0.12);
      border-color: rgba(161, 161, 170, 0.3);
      color: #d4d4d8;
    }
    .htv-pick-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.42rem 0.95rem;
      border-radius: 10px;
      font-size: 0.9rem;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      background: #fafafa;
      color: #09090b;
    }
    .htv-pick-badge--multi {
      background: var(--accent, #facc15);
      color: #09090b;
      box-shadow: 0 0 18px rgba(250, 204, 21, 0.35);
    }

    .htv-status-strip {
      width: 100%;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.7rem;
    }
    .htv-status-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.55rem 0.95rem;
      border-radius: 14px;
      background: #14141c;
      border: 1px solid var(--border, #2c2c3a);
      font-weight: 700;
      font-size: 0.95rem;
    }
    .htv-status-chip--done {
      border-color: rgba(34, 197, 94, 0.65);
      background: rgba(34, 197, 94, 0.14);
      color: #bbf7d0;
    }
    .htv-status-chip--czar {
      border-color: rgba(56, 189, 248, 0.65);
      background: rgba(56, 189, 248, 0.12);
      color: #bae6fd;
    }
    .htv-status-chip--off {
      opacity: 0.52;
      border-style: dashed;
    }
    .htv-deck-bar {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      padding: 0.85rem 1.2rem;
      border-radius: 16px;
      background: var(--surface, #15151c);
      border: 1px solid var(--border, #292935);
      font-size: 0.9rem;
      color: var(--muted, #a1a1aa);
    }

    /* Judging grid & 3D card flip */
    .htv-judging-layout {
      display: flex;
      flex-direction: column;
      gap: 1.4rem;
    }
    .htv-judging-controls {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.9rem;
      flex-wrap: wrap;
    }
    .htv-submissions-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: 1.25rem;
    }
    .htv-flip-scene {
      perspective: 1200px;
    }
    .htv-flip-card.card-flip {
      display: grid;
      transform-style: preserve-3d;
      transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1);
      min-height: 230px;
    }
    .htv-flip-card.card-flip.is-revealed {
      transform: rotateY(180deg);
    }
    .htv-flip-card.card-flip .htv-flip-front {
      pointer-events: none;
    }
    .htv-flip-card.card-flip.is-revealed .htv-flip-front {
      pointer-events: auto;
    }
    .htv-flip-card.card-flip.is-revealed .htv-flip-back {
      pointer-events: none;
    }
    .htv-flip-face {
      grid-area: 1 / 1;
      backface-visibility: hidden;
      -webkit-backface-visibility: hidden;
      border-radius: 20px;
      padding: 1.35rem;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 1rem;
      min-height: 230px;
      overflow-wrap: anywhere;
    }
    .htv-flip-back {
      background: linear-gradient(155deg, #1b1b24 0%, #0d0d13 100%);
      border: 2px solid #353548;
      color: #a1a1aa;
      align-items: center;
      justify-content: center;
      text-align: center;
      cursor: pointer;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.4);
    }
    .htv-flip-back:hover {
      border-color: var(--accent, #facc15);
      color: #f5f5f7;
    }
    .htv-flip-back-num {
      font-size: 3rem;
      font-weight: 900;
      color: #f4f4f5;
      line-height: 1;
    }
    .htv-flip-front {
      transform: rotateY(180deg);
      background: #f8f8f4;
      color: #09090b;
      border: 2px solid #e4e4e7;
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.42);
    }
    .htv-flip-front--winner {
      border: 3px solid var(--accent, #facc15);
      box-shadow: 0 0 0 4px rgba(250, 204, 21, 0.25), 0 18px 42px rgba(0, 0, 0, 0.5);
    }
    .htv-sub-answers {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .htv-sub-answer-text {
      font-size: 1.25rem;
      font-weight: 800;
      line-height: 1.28;
      color: #09090b;
    }
    .htv-sub-combo-preview {
      font-size: 0.92rem;
      line-height: 1.42;
      color: #3f3f46;
      background: rgba(9, 9, 11, 0.06);
      border-radius: 11px;
      padding: 0.65rem 0.75rem;
    }
    .htv-root .fill-highlight {
      color: #09090b;
      background: #fde047;
      padding: 0.05em 0.3em;
      border-radius: 5px;
      font-weight: 900;
    }
    .htv-sub-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding-top: 0.55rem;
      border-top: 1px solid rgba(9, 9, 11, 0.1);
      font-size: 0.82rem;
      font-weight: 800;
    }
    .htv-vote-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.28rem 0.65rem;
      border-radius: 999px;
      background: #09090b;
      color: #fde047;
      font-size: 0.8rem;
      font-weight: 900;
    }
    .htv-override-box {
      width: 100%;
      background: #fef3c7;
      color: #451a03;
      border: 1px solid #f59e0b;
      border-radius: 10px;
      padding: 0.55rem;
      font-size: 0.82rem;
      font-weight: 700;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .htv-override-actions {
      display: flex;
      gap: 0.45rem;
    }

    /* Round Result */
    .htv-winner-banner {
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.2), rgba(34, 197, 94, 0.12), rgba(20, 20, 28, 0.96));
      border: 2px solid rgba(250, 204, 21, 0.72);
      border-radius: 24px;
      padding: 1.75rem 2rem;
      text-align: center;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    .htv-winner-eyebrow {
      text-transform: uppercase;
      letter-spacing: 0.12em;
      font-weight: 900;
      font-size: 0.85rem;
      color: var(--accent, #facc15);
      margin-bottom: 0.35rem;
    }
    .htv-winner-title {
      margin: 0 0 1rem 0;
      font-size: clamp(2rem, 4.2vw, 3.2rem);
      font-weight: 900;
      color: #fafafa;
    }
    .htv-winner-combo {
      max-width: 820px;
      margin: 0 auto;
      font-size: clamp(1.25rem, 2.5vw, 1.85rem);
      line-height: 1.42;
      font-weight: 700;
      color: #fafafa;
      background: rgba(9, 9, 11, 0.65);
      padding: 1rem 1.35rem;
      border-radius: 16px;
      border: 1px solid rgba(255, 255, 255, 0.14);
    }
    .htv-result-split {
      display: grid;
      grid-template-columns: minmax(0, 1.7fr) minmax(280px, 1fr);
      gap: 1.25rem;
      align-items: start;
    }
    @media (max-width: 960px) {
      .htv-result-split {
        grid-template-columns: 1fr;
      }
    }
    .htv-revealed-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
      gap: 0.9rem;
    }
    .htv-revealed-card {
      background: #f8f8f4;
      color: #09090b;
      border-radius: 16px;
      padding: 1.1rem;
      border: 2px solid #d4d4d8;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 0.7rem;
      overflow-wrap: anywhere;
    }
    .htv-revealed-card--winner {
      border: 3px solid var(--accent, #facc15);
      box-shadow: 0 0 26px rgba(250, 204, 21, 0.25);
    }
    .htv-author-tag {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      font-size: 0.84rem;
      font-weight: 800;
      color: #27272a;
      background: rgba(9, 9, 11, 0.08);
      padding: 0.25rem 0.6rem;
      border-radius: 999px;
    }
    .htv-author-tag--winner {
      background: #09090b;
      color: #fde047;
    }

    /* Scoreboard */
    .htv-scoreboard {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .htv-score-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.65rem 0.9rem;
      border-radius: 12px;
      background: #0e0e14;
      border: 1px solid var(--border, #292935);
    }
    .htv-score-row--top {
      border-color: rgba(250, 204, 21, 0.6);
      background: rgba(250, 204, 21, 0.09);
    }
    .htv-score-rank {
      font-weight: 900;
      width: 28px;
      color: var(--muted, #a1a1aa);
      text-align: center;
    }
    .htv-score-pts {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 900;
      font-size: 1.08rem;
      color: var(--accent, #facc15);
      white-space: nowrap;
    }

    /* Game Over Podium + Hall of Fame */
    .htv-podium {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 1rem;
      align-items: end;
      max-width: 820px;
      margin: 0 auto 0.5rem auto;
      width: 100%;
    }
    @media (max-width: 640px) {
      .htv-podium {
        grid-template-columns: 1fr;
      }
    }
    .htv-podium-slot {
      background: var(--surface, #15151c);
      border: 2px solid var(--border, #2f2f3f);
      border-radius: 20px;
      padding: 1.25rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.4rem;
    }
    .htv-podium-slot--1 {
      min-height: 220px;
      justify-content: center;
      border-color: #facc15;
      background: linear-gradient(180deg, rgba(250, 204, 21, 0.22), #15151c);
      box-shadow: 0 18px 46px rgba(250, 204, 21, 0.18);
    }
    .htv-podium-slot--2 {
      min-height: 175px;
      justify-content: center;
      border-color: #cbd5e1;
      background: linear-gradient(180deg, rgba(203, 213, 225, 0.16), #15151c);
    }
    .htv-podium-slot--3 {
      min-height: 150px;
      justify-content: center;
      border-color: #d97706;
      background: linear-gradient(180deg, rgba(217, 119, 6, 0.18), #15151c);
    }
    .htv-podium-medal {
      font-size: 2.3rem;
      line-height: 1;
    }
    .htv-podium-name {
      font-size: 1.25rem;
      font-weight: 900;
      overflow-wrap: anywhere;
    }
    .htv-hof-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
      gap: 0.9rem;
    }
    .htv-hof-item {
      background: #0e0e14;
      border: 1px solid var(--border, #292935);
      border-radius: 15px;
      padding: 1rem 1.1rem;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      overflow-wrap: anywhere;
    }
    .htv-hof-combo {
      font-size: 1rem;
      line-height: 1.42;
      color: #f4f4f5;
    }
    .htv-hof-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.82rem;
      color: var(--muted, #a1a1aa);
      font-weight: 700;
    }

    /* Host player drawer */
    .htv-drawer-fab {
      position: fixed;
      right: 1.35rem;
      bottom: 1.35rem;
      z-index: 60;
      padding: 0.9rem 1.45rem;
      border-radius: 999px;
      border: 2px solid var(--accent, #facc15);
      background: #09090b;
      color: var(--accent, #facc15);
      font-family: inherit;
      font-weight: 900;
      font-size: 1rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 0.55rem;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65), 0 0 20px rgba(250, 204, 21, 0.22);
      transition: transform 0.14s ease, background 0.14s ease;
    }
    .htv-drawer-fab:hover {
      background: #18181f;
      transform: translateY(-2px);
    }
    .htv-drawer-fab--alert {
      background: var(--accent, #facc15);
      color: #09090b;
      animation: htv-pulse 1.5s ease-in-out infinite;
    }
    .htv-drawer-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.68);
      backdrop-filter: blur(4px);
      z-index: 70;
      display: flex;
      justify-content: flex-end;
    }
    .htv-drawer-panel {
      width: min(460px, 100vw);
      height: 100%;
      background: var(--bg, #0c0c10);
      border-left: 1px solid var(--border, #2e2e3d);
      display: flex;
      flex-direction: column;
      box-shadow: -20px 0 60px rgba(0, 0, 0, 0.65);
    }
    .htv-drawer-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.85rem 1.15rem;
      border-bottom: 1px solid var(--border, #2a2a36);
      background: #14141c;
    }
    .htv-drawer-body {
      flex: 1;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
    }

    @keyframes htv-pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.03); }
    }
  `;
  document.head.appendChild(style);
}

function formatComboParts(blackText, whiteTexts) {
  const source = String(blackText ?? '');
  const fills = Array.isArray(whiteTexts) ? whiteTexts : [];
  const blankRegex = /_+/g;
  const parts = [];
  let lastIndex = 0;
  let fillIndex = 0;
  let match;

  while ((match = blankRegex.exec(source)) !== null) {
    if (match[0].length === 1) {
      const prevCh = match.index > 0 ? source[match.index - 1] : '';
      const nextCh = match.index + 1 < source.length ? source[match.index + 1] : '';
      if (/\w/.test(prevCh) || /\w/.test(nextCh)) continue;
    }
    if (match.index > lastIndex) {
      parts.push({ text: source.slice(lastIndex, match.index), isFill: false });
    }
    const val = fills[fillIndex];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      parts.push({ text: String(val).trim(), isFill: true });
    } else {
      parts.push({ text: `[ ${fillIndex + 1} ]`, isFill: false, isPending: true });
    }
    fillIndex += 1;
    lastIndex = match.index + match[0].length;
  }

  if (fillIndex > 0) {
    if (lastIndex < source.length) {
      parts.push({ text: source.slice(lastIndex), isFill: false });
    }
    if (fillIndex < fills.length) {
      parts.push({ text: '', isFill: false, isBreak: true });
      for (let i = fillIndex; i < fills.length; i += 1) {
        if (i > fillIndex) parts.push({ text: '  •  ', isFill: false });
        parts.push({ text: String(fills[i] ?? '').trim(), isFill: true });
      }
    }
    return parts;
  }

  parts.push({ text: source, isFill: false });
  const nonEmpty = fills.filter((v) => v !== undefined && v !== null && String(v).trim() !== '');
  if (nonEmpty.length > 0) {
    parts.push({ text: '', isFill: false, isBreak: true });
    nonEmpty.forEach((val, idx) => {
      if (idx > 0) parts.push({ text: '  •  ', isFill: false });
      parts.push({ text: String(val).trim(), isFill: true });
    });
  }
  return parts;
}

function splitBlankCard(text) {
  const source = String(text ?? '');
  const blankRegex = /_+/g;
  const parts = [];
  let lastIndex = 0;
  let match;
  while ((match = blankRegex.exec(source)) !== null) {
    if (match[0].length === 1) {
      const prevCh = match.index > 0 ? source[match.index - 1] : '';
      const nextCh = match.index + 1 < source.length ? source[match.index + 1] : '';
      if (/\w/.test(prevCh) || /\w/.test(nextCh)) continue;
    }
    if (match.index > lastIndex) {
      parts.push({ text: source.slice(lastIndex, match.index), isBlank: false });
    }
    parts.push({ text: '', isBlank: true });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < source.length) {
    parts.push({ text: source.slice(lastIndex), isBlank: false });
  }
  return parts.length > 0 ? parts : [{ text: source, isBlank: false }];
}

function pluralPl(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  if (abs === 1) return one;
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
}

function isSpecialPackName(label) {
  const s = String(label || '').toLowerCase();
  return (
    s.includes('specja') ||
    s.includes('special') ||
    s.includes('jp2') ||
    s.includes('papie') ||
    s.includes('jkm') ||
    s.includes('korwin') ||
    s.includes('vip') ||
    s.includes('gold')
  );
}

function getJudgeMode(settings) {
  const raw = String(
    settings?.judgeMode ?? settings?.judgingMode ?? settings?.mode ?? 'czar'
  ).toLowerCase();
  return raw === 'democratic' || raw === 'vote' || raw === 'democracy' ? 'democratic' : 'czar';
}

function isRandoEnabled(settings) {
  return Boolean(
    settings?.randoEnabled ??
      settings?.useRando ??
      settings?.includeRando ??
      settings?.randoCardrissian ??
      settings?.enableRando ??
      false
  );
}

function copyTextFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export default {
  name: 'HostTvView',
  components: { LobbySettings, PlayerView },
  props: {
    code: {
      type: String,
      required: true,
    },
  },
  setup(props) {
    injectStyles();

    const selectedIp = ref('');
    const drawerOpen = ref(false);
    const pendingOverrideId = ref(null);
    const roomLookup = ref(null);
    const noHostSession = ref(false);
    const quickHostName = ref('Host');
    const quickHostPlays = ref(true);
    const creatingRoom = ref(false);

    const upperCode = computed(() => String(props.code || '').toUpperCase().trim());

    const room = computed(() => {
      if (!store.room) return null;
      if (store.room.roomCode && store.room.roomCode.toUpperCase() !== upperCode.value) {
        return null;
      }
      return store.room;
    });

    const players = computed(() => (Array.isArray(room.value?.players) ? room.value.players : []));
    const submissions = computed(() =>
      Array.isArray(room.value?.submissions) ? room.value.submissions : []
    );
    const roundHistory = computed(() =>
      Array.isArray(room.value?.roundHistory) ? room.value.roundHistory : []
    );
    const blackCard = computed(() => room.value?.currentBlackCard || null);
    const judgeMode = computed(() => getJudgeMode(room.value?.settings));
    const isDemocratic = computed(() => judgeMode.value === 'democratic');

    const phaseLabel = computed(() => {
      switch (room.value?.phase) {
        case 'lobby': return 'Lobby';
        case 'playing': return 'Wybieranie kart';
        case 'judging': return isDemocratic.value ? 'Głosowanie' : 'Werdykt Cara';
        case 'roundResult': return 'Wynik rundy';
        case 'gameOver': return 'Koniec gry';
        default: return 'Łączenie';
      }
    });

    const networkInterfaces = computed(() => {
      const list = store.network?.interfaces;
      return Array.isArray(list) ? list : [];
    });

    const networkPort = computed(() => {
      if (store.network?.port) return store.network.port;
      if (typeof window !== 'undefined' && window.location.port) return window.location.port;
      return typeof window !== 'undefined' && window.location.protocol === 'https:' ? 443 : 80;
    });

    const activeIp = computed(() => {
      if (selectedIp.value) return selectedIp.value;
      if (store.network?.defaultIp) return store.network.defaultIp;
      const preferred = networkInterfaces.value.find((i) => i.isPreferred);
      if (preferred?.ip) return preferred.ip;
      if (networkInterfaces.value[0]?.ip) return networkInterfaces.value[0].ip;
      return typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    });

    const joinUrl = computed(() => {
      const rawIp = String(activeIp.value || 'localhost').trim();
      const host = rawIp.includes(':') && !rawIp.startsWith('[') ? `[${rawIp}]` : rawIp;
      return `http://${host}:${networkPort.value}/join/${upperCode.value}`;
    });

    const qrUrl = computed(() => `/api/qr?text=${encodeURIComponent(joinUrl.value)}`);

    const ipWarning = computed(() => {
      const ip = String(activeIp.value || '');
      if (ip.startsWith('127.')) {
        return 'Wybrano localhost (127.x.x.x) — telefony w sieci Wi-Fi nie otworzą tego linku. Zmień interfejs powyżej.';
      }
      if (ip.startsWith('172.17.') || ip.startsWith('172.18.') || ip.startsWith('172.19.')) {
        return 'Ten adres wygląda na sieć Dockera. Jeśli znajomi nie mogą się połączyć, przełącz na kartę Wi-Fi / LAN.';
      }
      return '';
    });

    const firewallCmdTemp = computed(() => `sudo firewall-cmd --add-port=${networkPort.value}/tcp`);
    const firewallCmdPerm = computed(
      () => `sudo firewall-cmd --permanent --add-port=${networkPort.value}/tcp && sudo firewall-cmd --reload`
    );

    const participantCount = computed(() => {
      const hasRandoPlayer = players.value.some((p) => p.isBot && /rando/i.test(p.name || ''));
      const extraRando = isRandoEnabled(room.value?.settings) && !hasRandoPlayer ? 1 : 0;
      return players.value.length + extraRando;
    });

    const canStartGame = computed(() => {
      if (!room.value?.isHost) return false;
      return participantCount.value >= 3;
    });

    const activePlayersForRound = computed(() => {
      if (isDemocratic.value) return players.value;
      return players.value.filter((p) => !p.isCzar);
    });

    const submittedCount = computed(
      () => activePlayersForRound.value.filter((p) => p.hasSubmitted).length
    );

    const czarPlayer = computed(
      () => players.value.find((p) => p.isCzar || p.id === room.value?.currentCzarId) || null
    );

    const myPlayer = computed(
      () => players.value.find((p) => p.id === room.value?.myPlayerId) || null
    );

    const hostNeedsAction = computed(() => {
      if (!room.value || room.value.isTvViewer) return false;
      if (room.value.phase === 'playing') {
        if (!isDemocratic.value && myPlayer.value?.isCzar) return false;
        return !myPlayer.value?.hasSubmitted;
      }
      if (room.value.phase === 'judging') {
        if (isDemocratic.value) {
          return !(room.value.myVotesSubmissionId ?? room.value.myVoteSubmissionId);
        }
        return Boolean(myPlayer.value?.isCzar);
      }
      return false;
    });

    const sortedScoreboard = computed(() => {
      return [...players.value].sort((a, b) => {
        const diff = (b.score || 0) - (a.score || 0);
        if (diff !== 0) return diff;
        return String(a.name || '').localeCompare(String(b.name || ''), 'pl');
      });
    });

    const podiumSlots = computed(() => {
      const list = sortedScoreboard.value;
      const ordered = [];
      if (list[1]) ordered.push({ place: 2, medal: '🥈', player: list[1], css: 'htv-podium-slot--2' });
      if (list[0]) ordered.push({ place: 1, medal: '🏆', player: list[0], css: 'htv-podium-slot--1' });
      if (list[2]) ordered.push({ place: 3, medal: '🥉', player: list[2], css: 'htv-podium-slot--3' });
      return ordered;
    });

    const currentPackDisplay = computed(() => {
      const packRef = blackCard.value?.pack;
      if (!packRef) return '';
      const packs = Array.isArray(room.value?.packs) ? room.value.packs : [];
      const found = packs.find(
        (p) => p && (p.id === packRef || p.packId === packRef || p.name === packRef)
      );
      return found?.name || found?.title || String(packRef);
    });

    const isCurrentPackSpecial = computed(() => isSpecialPackName(currentPackDisplay.value));

    const spiceBadgeInfo = computed(() => {
      const raw = String(blackCard.value?.spice || '').toLowerCase();
      if (!raw) return null;
      if (raw === 'unhinged' || raw === 'spicy' || raw === '3') {
        return { label: '🌶️ Bez hamulców', cls: 'htv-spice-badge' };
      }
      if (raw === 'funny' || raw === '2') {
        return { label: '😄 Śmieszna', cls: 'htv-spice-badge htv-spice-badge--funny' };
      }
      return { label: 'Klasyczna', cls: 'htv-spice-badge htv-spice-badge--neutral' };
    });

    const hasTimer = computed(
      () =>
        Number(room.value?.settings?.roundTimerSeconds) > 0 &&
        room.value?.timerRemaining !== null &&
        room.value?.timerRemaining !== undefined &&
        Number(room.value.timerRemaining) >= 0
    );

    const timerUrgent = computed(
      () => hasTimer.value && Number(room.value.timerRemaining) < 10 && Number(room.value.timerRemaining) > 0
    );

    const revealedCount = computed(() => submissions.value.filter((s) => s.revealed).length);
    const allRevealed = computed(
      () =>
        Boolean(room.value?.allRevealed) ||
        (submissions.value.length > 0 && revealedCount.value === submissions.value.length)
    );

    function syncPreferredIp() {
      if (selectedIp.value && networkInterfaces.value.some((i) => i.ip === selectedIp.value)) {
        return;
      }
      const preferred = networkInterfaces.value.find((i) => i.isPreferred);
      selectedIp.value =
        preferred?.ip || store.network?.defaultIp || networkInterfaces.value[0]?.ip || '';
    }

    async function copyToClipboard(text, successMsg) {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          addToast(successMsg, 'success');
          return;
        }
      } catch {
        // Fallback below for LAN HTTP origins
      }
      if (copyTextFallback(text)) {
        addToast(successMsg, 'success');
      } else {
        addToast('Nie udało się skopiować — zaznacz tekst ręcznie.', 'error');
      }
    }

    async function checkRoomExists(code) {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
        if (res.ok) {
          roomLookup.value = await res.json();
        }
      } catch {
        roomLookup.value = null;
      }
    }

    function initConnection() {
      noHostSession.value = false;
      pendingOverrideId.value = null;
      drawerOpen.value = false;

      const sess = store.session;
      const matchesCode =
        sess && String(sess.roomCode || '').toUpperCase() === upperCode.value && Boolean(sess.token);

      if (matchesCode && sess.role === 'host') {
        if (
          !store.connected ||
          !store.room ||
          String(store.room.roomCode || '').toUpperCase() !== upperCode.value
        ) {
          connectWs({
            roomCode: upperCode.value,
            token: sess.token,
            role: 'host',
            name: sess.playerName || 'Host TV',
          });
        }
        return;
      }

      if (
        store.room &&
        String(store.room.roomCode || '').toUpperCase() === upperCode.value &&
        store.room.isHost
      ) {
        return;
      }

      noHostSession.value = true;
      checkRoomExists(upperCode.value);
    }

    async function createFreshRoom() {
      const name = quickHostName.value.trim() || 'Host';
      creatingRoom.value = true;
      try {
        const res = await fetch('/api/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hostName: name,
            hostPlays: quickHostPlays.value,
            settings: {},
          }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const data = await res.json();
        const newCode = String(data.roomCode || '').toUpperCase();
        saveSession({
          roomCode: newCode,
          token: data.hostToken,
          role: 'host',
          playerName: name,
        });
        connectWs({
          roomCode: newCode,
          token: data.hostToken,
          role: 'host',
          name,
        });
        navigate(`/host/${newCode}`);
      } catch (err) {
        addToast('Nie udało się utworzyć pokoju.', 'error');
      } finally {
        creatingRoom.value = false;
      }
    }

    function onUpdateSettings(nextSettings) {
      sendCmd('update_settings', { settings: nextSettings });
    }

    function onKickPlayer(player) {
      if (!player || player.isHost) return;
      sendCmd('kick_player', { playerId: player.id });
    }

    function onStartGame() {
      if (!canStartGame.value) return;
      sendCmd('start_game');
    }

    function onSkipWaiting() {
      sendCmd('skip_waiting');
    }

    function onRevealNext() {
      if (allRevealed.value) return;
      sendCmd('reveal_next');
    }

    function onRevealAll() {
      if (allRevealed.value) return;
      sendCmd('reveal_all');
    }

    function onBackCardClick() {
      if (!allRevealed.value) {
        sendCmd('reveal_next');
      }
    }

    function requestOverrideWinner(subId) {
      pendingOverrideId.value = subId;
    }

    function confirmOverrideWinner(subId) {
      sendCmd('pick_winner', { submissionId: subId });
      pendingOverrideId.value = null;
    }

    function onNextRound() {
      pendingOverrideId.value = null;
      sendCmd('next_round');
    }

    function onRestartGame() {
      pendingOverrideId.value = null;
      drawerOpen.value = false;
      sendCmd('restart_game');
    }

    function onExitToMenu() {
      drawerOpen.value = false;
      disconnectWs();
      clearSession();
      navigate('/');
    }

    function onKeydown(e) {
      if (e.key === 'Escape') {
        if (pendingOverrideId.value !== null) {
          pendingOverrideId.value = null;
        } else if (drawerOpen.value) {
          drawerOpen.value = false;
        }
        return;
      }

      if (drawerOpen.value || pendingOverrideId.value !== null) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      if (e.target?.isContentEditable) return;

      if (room.value?.phase === 'roundResult' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onNextRound();
      } else if (
        room.value?.phase === 'judging' &&
        e.key === ' ' &&
        !allRevealed.value
      ) {
        e.preventDefault();
        onRevealNext();
      }
    }

    watch(
      () => store.network,
      () => syncPreferredIp(),
      { deep: true, immediate: true }
    );

    watch(
      () => props.code,
      () => initConnection()
    );

    watch(
      () => room.value?.phase,
      (nextPhase) => {
        if (nextPhase !== 'judging') pendingOverrideId.value = null;
      }
    );

    watch(submittedCount, (nextCount, prevCount) => {
      if (
        room.value?.phase === 'playing' &&
        typeof prevCount === 'number' &&
        nextCount > prevCount
      ) {
        playSubmit();
      }
    });

    onMounted(() => {
      refreshNetwork();
      initConnection();
      window.addEventListener('keydown', onKeydown);
    });

    onUnmounted(() => {
      window.removeEventListener('keydown', onKeydown);
    });

    return {
      store,
      playReveal,
      playWin,
      upperCode,
      room,
      players,
      submissions,
      roundHistory,
      blackCard,
      judgeMode,
      isDemocratic,
      phaseLabel,
      networkInterfaces,
      networkPort,
      selectedIp,
      activeIp,
      joinUrl,
      qrUrl,
      ipWarning,
      firewallCmdTemp,
      firewallCmdPerm,
      participantCount,
      canStartGame,
      activePlayersForRound,
      submittedCount,
      czarPlayer,
      myPlayer,
      hostNeedsAction,
      sortedScoreboard,
      podiumSlots,
      currentPackDisplay,
      isCurrentPackSpecial,
      spiceBadgeInfo,
      hasTimer,
      timerUrgent,
      revealedCount,
      allRevealed,
      drawerOpen,
      pendingOverrideId,
      roomLookup,
      noHostSession,
      quickHostName,
      quickHostPlays,
      creatingRoom,
      formatComboParts,
      splitBlankCard,
      pluralPl,
      copyToClipboard,
      createFreshRoom,
      onUpdateSettings,
      onKickPlayer,
      onStartGame,
      onSkipWaiting,
      onRevealNext,
      onRevealAll,
      onBackCardClick,
      requestOverrideWinner,
      confirmOverrideWinner,
      onNextRound,
      onRestartGame,
      onExitToMenu,
      navigate,
    };
  },
  template: `
    <div class="htv-root">
      <header class="htv-topbar">
        <div class="htv-topbar-group">
          <span class="htv-brand">Karty Przeciwko Wszystkim</span>
          <span class="htv-pill htv-pill--code">{{ upperCode }}</span>
          <span v-if="room" class="htv-pill htv-pill--phase">{{ phaseLabel }}</span>
          <span v-if="room && room.roundNumber > 0 && room.phase !== 'lobby'" class="htv-pill">
            Runda {{ room.roundNumber }}
          </span>
        </div>

        <div class="htv-topbar-group">
          <span class="htv-pill">
            <span
              class="htv-dot"
              :class="{
                'htv-dot--ok': store.connected && !store.reconnecting,
                'htv-dot--warn': store.reconnecting,
                'htv-dot--off': !store.connected && !store.reconnecting
              }"
            ></span>
            {{ store.reconnecting ? 'Ponowne łączenie...' : (store.connected ? 'Połączono' : 'Rozłączono') }}
          </span>
          <button
            v-if="room && !room.isTvViewer"
            type="button"
            class="htv-btn htv-btn--sm"
            :class="{ 'htv-btn--primary': hostNeedsAction }"
            @click="drawerOpen = true"
          >
            🃏 Moja ręka
          </button>
          <button type="button" class="htv-btn htv-btn--ghost htv-btn--sm" @click="onExitToMenu">
            Menu
          </button>
        </div>
      </header>

      <div v-if="store.reconnecting" class="htv-reconnect-bar">
        Utracono połączenie z serwerem pokoju — próbuję połączyć ponownie...
      </div>

      <!-- Fallback when no host session matches room code -->
      <main v-if="noHostSession && !room" class="htv-main">
        <section class="htv-panel htv-fallback">
          <h2>Brak sesji Hosta</h2>
          <p>
            Nie znaleziono zapisanego tokenu Hosta dla pokoju
            <strong>{{ upperCode }}</strong>.
            <span v-if="roomLookup && roomLookup.exists">
              Pokój istnieje (graczy: {{ roomLookup.playerCount }}). Możesz dołączyć jako gracz.
            </span>
          </p>
          <div style="display:flex; gap:0.75rem; justify-content:center; flex-wrap:wrap;">
            <button
              v-if="roomLookup && roomLookup.exists"
              type="button"
              class="htv-btn htv-btn--primary"
              @click="navigate('/join/' + upperCode)"
            >
              Dołącz jako gracz
            </button>
            <button type="button" class="htv-btn" @click="navigate('/')">
              Wróć do strony głównej
            </button>
          </div>

          <form class="htv-fallback-form" @submit.prevent="createFreshRoom">
            <div class="htv-label">Lub utwórz nowy pokój TV</div>
            <input
              v-model="quickHostName"
              class="htv-input"
              maxlength="24"
              placeholder="Twoja nazwa Hosta"
            />
            <label class="htv-checkbox-row">
              <input type="checkbox" v-model="quickHostPlays" />
              <span>Chcę też grać (karty w drawerze „Moja ręka”)</span>
            </label>
            <button type="submit" class="htv-btn htv-btn--primary" :disabled="creatingRoom">
              {{ creatingRoom ? 'Tworzę pokój...' : 'Utwórz nowy pokój' }}
            </button>
          </form>
        </section>
      </main>

      <!-- Loading state -->
      <main v-else-if="!room" class="htv-main">
        <section class="htv-panel htv-fallback">
          <h2>Łączenie z pokojem {{ upperCode }}...</h2>
          <p>Pobieram stan stołu i konfigurację sieci.</p>
        </section>
      </main>

      <!-- Main TV content -->
      <main v-else class="htv-main" :class="{ 'htv-main--drawer-pad': !room.isTvViewer }">
        <!-- LOBBY -->
        <template v-if="room.phase === 'lobby'">
          <div class="htv-lobby-grid">
            <section class="htv-panel htv-qr-card">
              <div class="htv-label">Zeskanuj telefonem, aby dołączyć</div>
              <div class="htv-qr-frame">
                <img :src="qrUrl" :alt="'Kod QR do pokoju ' + upperCode" class="htv-qr-img" />
              </div>

              <div class="htv-label">Kod pokoju</div>
              <div class="htv-room-code-big">{{ upperCode }}</div>

              <div class="htv-url-display">{{ joinUrl }}</div>

              <button
                type="button"
                class="htv-btn htv-btn--primary"
                style="width:100%;"
                @click="copyToClipboard(joinUrl, 'Skopiowano link do pokoju!')"
              >
                Kopiuj link
              </button>

              <div v-if="networkInterfaces.length > 0" class="htv-field">
                <label class="htv-label" for="htv-net-select">Interfejs sieciowy (Wi-Fi / LAN)</label>
                <select id="htv-net-select" v-model="selectedIp" class="htv-select">
                  <option
                    v-for="iface in networkInterfaces"
                    :key="iface.name + '-' + iface.ip"
                    :value="iface.ip"
                  >
                    {{ iface.name }} — {{ iface.ip }}{{ iface.isPreferred ? ' (zalecany)' : '' }}
                  </option>
                </select>
              </div>

              <div v-if="ipWarning" class="htv-net-warn">
                {{ ipWarning }}
              </div>

              <details class="htv-firewall">
                <summary>Firewall (Fedora) — telefony nie widzą serwera?</summary>
                <div class="htv-cmd-row">
                  <code class="htv-cmd-code">{{ firewallCmdTemp }}</code>
                  <button
                    type="button"
                    class="htv-btn htv-btn--sm"
                    @click="copyToClipboard(firewallCmdTemp, 'Skopiowano komendę firewall-cmd!')"
                  >
                    Kopiuj
                  </button>
                </div>
                <div class="htv-cmd-row">
                  <code class="htv-cmd-code">{{ firewallCmdPerm }}</code>
                  <button
                    type="button"
                    class="htv-btn htv-btn--sm"
                    @click="copyToClipboard(firewallCmdPerm, 'Skopiowano stałą regułę firewall-cmd!')"
                  >
                    Kopiuj
                  </button>
                </div>
              </details>
            </section>

            <div class="htv-lobby-right">
              <section class="htv-panel">
                <h2 class="htv-panel-title">
                  <span>Gracze przy stole ({{ players.length }})</span>
                  <span>Uczestników z botami: {{ participantCount }}</span>
                </h2>

                <div v-if="players.length === 0" class="htv-start-hint">
                  Czekamy na pierwszych śmiałków. Zeskanujcie kod QR po lewej!
                </div>

                <div v-else class="htv-players-grid">
                  <div
                    v-for="p in players"
                    :key="p.id"
                    class="htv-player-chip"
                    :class="{ 'htv-player-chip--off': !p.isConnected && !p.isBot }"
                  >
                    <div class="htv-player-meta">
                      <span
                        class="htv-dot"
                        :class="{
                          'htv-dot--ok': p.isConnected || p.isBot,
                          'htv-dot--off': !p.isConnected && !p.isBot
                        }"
                        :title="p.isConnected || p.isBot ? 'Połączony' : 'Rozłączony'"
                      ></span>
                      <span class="htv-player-name">{{ p.name }}</span>
                      <span v-if="p.isHost" class="htv-mini-badge htv-mini-badge--host">Host</span>
                      <span v-if="p.isBot" class="htv-mini-badge htv-mini-badge--bot">Bot</span>
                    </div>
                    <button
                      v-if="room.isHost && !p.isHost && p.id !== room.myPlayerId"
                      type="button"
                      class="htv-btn htv-btn--danger htv-btn--sm"
                      :title="'Wyrzuć ' + p.name"
                      @click="onKickPlayer(p)"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              </section>

              <section class="htv-panel">
                <h2 class="htv-panel-title">
                  <span>Ustawienia rozgrywki</span>
                  <span>{{ isDemocratic ? 'Tryb demokratyczny' : 'Tryb Cara Kart' }}</span>
                </h2>
                <lobby-settings
                  :settings="room.settings || {}"
                  :packs="room.packs || []"
                  :editable="Boolean(room.isHost)"
                  @update="onUpdateSettings"
                />
              </section>

              <section class="htv-panel htv-start-bar">
                <div class="htv-start-hint">
                  <template v-if="canStartGame">
                    Wszystko gotowe — startujemy! ({{ participantCount }} uczestników)
                  </template>
                  <template v-else>
                    Potrzeba min. 3 uczestników (w tym Rando lub 2 graczy + Rando). Obecnie: {{ participantCount }}.
                  </template>
                </div>
                <button
                  type="button"
                  class="htv-btn htv-btn--primary htv-btn--lg"
                  :disabled="!canStartGame"
                  @click="onStartGame"
                >
                  START GRY
                </button>
              </section>
            </div>
          </div>
        </template>

        <!-- PLAYING -->
        <template v-else-if="room.phase === 'playing'">
          <div class="htv-playing-stage">
            <div class="htv-stage-header">
              <div class="htv-topbar-group">
                <span class="htv-pill">
                  {{ isDemocratic ? '🗳️ Wszyscy rzucają karty' : ('👑 Car Kart: ' + (czarPlayer ? czarPlayer.name : '—')) }}
                </span>
                <span class="htv-pill">
                  Gotowe: {{ submittedCount }} / {{ activePlayersForRound.length }}
                </span>
              </div>
              <div v-if="hasTimer" class="htv-timer" :class="{ 'htv-timer--urgent': timerUrgent }">
                ⏱ {{ room.timerRemaining }}s
              </div>
            </div>

            <article v-if="blackCard" class="htv-black-card">
              <div class="htv-black-card-text">
                <template v-for="(seg, idx) in splitBlankCard(blackCard.text)" :key="idx">
                  <span v-if="seg.isBlank" class="htv-blank-line" aria-label="puste miejsce"></span>
                  <span v-else>{{ seg.text }}</span>
                </template>
              </div>
              <div class="htv-black-footer">
                <div class="htv-topbar-group">
                  <span
                    v-if="currentPackDisplay"
                    class="htv-pack-badge"
                    :class="{ 'htv-pack-badge--special': isCurrentPackSpecial }"
                  >
                    <span v-if="isCurrentPackSpecial">★</span>
                    {{ currentPackDisplay }}
                  </span>
                  <span v-if="spiceBadgeInfo" :class="spiceBadgeInfo.cls">
                    {{ spiceBadgeInfo.label }}
                  </span>
                </div>
                <span
                  class="htv-pick-badge"
                  :class="{ 'htv-pick-badge--multi': (blackCard.pick || 1) > 1 }"
                >
                  PICK {{ blackCard.pick || 1 }}
                </span>
              </div>
            </article>

            <div class="htv-status-strip">
              <div
                v-for="p in players"
                :key="p.id"
                class="htv-status-chip"
                :class="{
                  'htv-status-chip--czar': !isDemocratic && p.isCzar,
                  'htv-status-chip--done': (isDemocratic || !p.isCzar) && p.hasSubmitted,
                  'htv-status-chip--off': !p.isConnected && !p.isBot
                }"
              >
                <span
                  class="htv-dot"
                  :class="{
                    'htv-dot--ok': p.isConnected || p.isBot,
                    'htv-dot--off': !p.isConnected && !p.isBot
                  }"
                ></span>
                <span>{{ p.name }}</span>
                <span v-if="p.isBot" class="htv-mini-badge htv-mini-badge--bot">Bot</span>
                <span v-if="!isDemocratic && p.isCzar" class="htv-mini-badge htv-mini-badge--czar">Car</span>
                <span v-else-if="p.hasSubmitted" class="htv-mini-badge htv-mini-badge--ok">✓ Gotowe</span>
                <span v-else-if="p.isAfk" class="htv-mini-badge htv-mini-badge--afk">AFK</span>
                <span v-else-if="!p.isConnected && !p.isBot" class="htv-mini-badge htv-mini-badge--off">Offline</span>
                <span v-else class="htv-mini-badge">Myśli…</span>
              </div>
            </div>

            <div class="htv-deck-bar">
              <div class="htv-topbar-group">
                <span>
                  ⬛ Czarne: <strong>{{ room.blackRemaining ?? '—' }}</strong>
                  <template v-if="room.blackReshuffles">
                    ({{ room.blackReshuffles }} {{ pluralPl(room.blackReshuffles, 'przetasowanie', 'przetasowania', 'przetasowań') }})
                  </template>
                </span>
                <span>
                  ⬜ Białe: <strong>{{ room.whiteRemaining ?? '—' }}</strong>
                  <template v-if="room.whiteReshuffles">
                    ({{ room.whiteReshuffles }} {{ pluralPl(room.whiteReshuffles, 'przetasowanie', 'przetasowania', 'przetasowań') }})
                  </template>
                </span>
              </div>
              <button
                type="button"
                class="htv-btn htv-btn--danger htv-btn--sm"
                @click="onSkipWaiting"
              >
                Pomiń czekanie
              </button>
            </div>
          </div>
        </template>

        <!-- JUDGING -->
        <template v-else-if="room.phase === 'judging'">
          <div class="htv-judging-layout">
            <article v-if="blackCard" class="htv-black-card htv-black-card--compact">
              <div class="htv-black-card-text">
                <template v-for="(seg, idx) in splitBlankCard(blackCard.text)" :key="idx">
                  <span v-if="seg.isBlank" class="htv-blank-line"></span>
                  <span v-else>{{ seg.text }}</span>
                </template>
              </div>
              <div class="htv-black-footer">
                <div class="htv-topbar-group">
                  <span
                    v-if="currentPackDisplay"
                    class="htv-pack-badge"
                    :class="{ 'htv-pack-badge--special': isCurrentPackSpecial }"
                  >
                    <span v-if="isCurrentPackSpecial">★</span>
                    {{ currentPackDisplay }}
                  </span>
                  <span class="htv-pill">
                    {{ isDemocratic ? '🗳️ Głosowanie graczy na telefonach' : ('👑 Wybiera Car: ' + (czarPlayer ? czarPlayer.name : '—')) }}
                  </span>
                </div>
                <span
                  class="htv-pick-badge"
                  :class="{ 'htv-pick-badge--multi': (blackCard.pick || 1) > 1 }"
                >
                  PICK {{ blackCard.pick || 1 }}
                </span>
              </div>
            </article>

            <div class="htv-judging-controls">
              <div class="htv-topbar-group">
                <span class="htv-pill">
                  Odkryte: {{ revealedCount }} / {{ submissions.length }}
                </span>
                <span v-if="hasTimer" class="htv-timer" :class="{ 'htv-timer--urgent': timerUrgent }" style="font-size:1.25rem; min-width:90px; padding:0.4rem 0.9rem;">
                  ⏱ {{ room.timerRemaining }}s
                </span>
              </div>
              <div class="htv-topbar-group">
                <button
                  type="button"
                  class="htv-btn htv-btn--primary"
                  :disabled="allRevealed"
                  @click="onRevealNext"
                >
                  Odkryj następną
                </button>
                <button
                  type="button"
                  class="htv-btn"
                  :disabled="allRevealed"
                  @click="onRevealAll"
                >
                  Odkryj wszystkie
                </button>
              </div>
            </div>

            <div class="htv-submissions-grid">
              <div
                v-for="(sub, idx) in submissions"
                :key="sub.id"
                class="htv-flip-scene"
              >
                <div class="htv-flip-card card-flip" :class="{ 'is-revealed': sub.revealed }">
                  <!-- Back face -->
                  <div class="htv-flip-face htv-flip-back" @click="onBackCardClick">
                    <span class="htv-label">Odpowiedź</span>
                    <span class="htv-flip-back-num">#{{ idx + 1 }}</span>
                    <span style="font-size:0.86rem; font-weight:700;">Kliknij lub naciśnij Spację</span>
                  </div>

                  <!-- Front face (NO author reveal during judging!) -->
                  <div class="htv-flip-face htv-flip-front">
                    <div class="htv-sub-answers">
                      <div
                        v-for="(card, cIdx) in (sub.cards || [])"
                        :key="cIdx"
                        class="htv-sub-answer-text"
                      >
                        <span v-if="(sub.cards || []).length > 1" style="color:#71717a; font-size:0.9rem; margin-right:0.3rem;">{{ cIdx + 1 }}.</span>
                        {{ card.text }}
                      </div>
                    </div>

                    <div v-if="blackCard" class="htv-sub-combo-preview">
                      <template
                        v-for="(part, pIdx) in formatComboParts(blackCard.text, (sub.cards || []).map(c => c.text))"
                        :key="pIdx"
                      >
                        <br v-if="part.isBreak" />
                        <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                        <span v-else>{{ part.text }}</span>
                      </template>
                    </div>

                    <div class="htv-sub-footer">
                      <span style="color:#52525b;">Odpowiedź #{{ idx + 1 }}</span>
                      <span v-if="isDemocratic" class="htv-vote-pill">
                        🗳 {{ sub.voteCount || 0 }} {{ pluralPl(sub.voteCount || 0, 'głos', 'głosy', 'głosów') }}
                      </span>
                      <button
                        v-if="sub.revealed && pendingOverrideId !== sub.id && room.isHost"
                        type="button"
                        class="htv-btn htv-btn--sm"
                        style="background:#18181b; color:#fafafa; border-color:#18181b;"
                        @click="requestOverrideWinner(sub.id)"
                      >
                        Wybierz zwycięzcę
                      </button>
                    </div>

                    <div v-if="pendingOverrideId === sub.id" class="htv-override-box">
                      <span>Awaryjnie wskazać tę odpowiedź jako zwycięską (override)?</span>
                      <div class="htv-override-actions">
                        <button
                          type="button"
                          class="htv-btn htv-btn--success htv-btn--sm"
                          style="flex:1;"
                          @click="confirmOverrideWinner(sub.id)"
                        >
                          Tak, wygrywa
                        </button>
                        <button
                          type="button"
                          class="htv-btn htv-btn--sm"
                          @click="pendingOverrideId = null"
                        >
                          Anuluj
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- ROUND RESULT -->
        <template v-else-if="room.phase === 'roundResult'">
          <section class="htv-winner-banner">
            <div class="htv-winner-eyebrow">Zwycięzca rundy {{ room.roundNumber }}</div>
            <h1 class="htv-winner-title">
              <template v-if="room.roundWinner?.isRando">
                🤖 {{ room.roundWinner.playerName || 'Rando Cardrissian' }} kradnie punkt!
              </template>
              <template v-else>
                🏆 {{ room.roundWinner?.playerName || 'Zwycięzca' }}
              </template>
            </h1>
            <div v-if="room.roundWinner" class="htv-winner-combo">
              <template
                v-for="(part, pIdx) in formatComboParts(room.roundWinner.blackText || blackCard?.text || '', room.roundWinner.whiteTexts || [])"
                :key="pIdx"
              >
                <br v-if="part.isBreak" />
                <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                <span v-else>{{ part.text }}</span>
              </template>
            </div>
            <div style="margin-top:1.35rem; display:flex; justify-content:center; gap:0.8rem; flex-wrap:wrap;">
              <button
                type="button"
                class="htv-btn htv-btn--primary htv-btn--lg"
                @click="onNextRound"
              >
                Następna runda →
              </button>
            </div>
            <div style="margin-top:0.45rem; font-size:0.8rem; color:#d4d4d8;">
              Skrót na klawiaturze: Enter lub Spacja
            </div>
          </section>

          <div class="htv-result-split">
            <section class="htv-panel">
              <h2 class="htv-panel-title">Wszystkie odpowiedzi i autorzy</h2>
              <div class="htv-revealed-list">
                <div
                  v-for="(sub, idx) in submissions"
                  :key="sub.id"
                  class="htv-revealed-card"
                  :class="{ 'htv-revealed-card--winner': sub.isWinner || sub.id === room.roundWinner?.submissionId }"
                >
                  <div class="htv-sub-answers">
                    <div
                      v-for="(card, cIdx) in (sub.cards || [])"
                      :key="cIdx"
                      class="htv-sub-answer-text"
                      style="font-size:1.1rem;"
                    >
                      {{ card.text }}
                    </div>
                  </div>
                  <div class="htv-sub-footer">
                    <span
                      class="htv-author-tag"
                      :class="{ 'htv-author-tag--winner': sub.isWinner || sub.id === room.roundWinner?.submissionId }"
                    >
                      <span v-if="sub.isWinner || sub.id === room.roundWinner?.submissionId">👑</span>
                      {{ sub.playerName || 'Nieznany' }}
                    </span>
                    <span v-if="isDemocratic" class="htv-vote-pill">
                      {{ sub.voteCount || 0 }} {{ pluralPl(sub.voteCount || 0, 'głos', 'głosy', 'głosów') }}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section class="htv-panel">
              <h2 class="htv-panel-title">Tabela wyników</h2>
              <div class="htv-scoreboard">
                <div
                  v-for="(p, idx) in sortedScoreboard"
                  :key="p.id"
                  class="htv-score-row"
                  :class="{ 'htv-score-row--top': idx === 0 }"
                >
                  <div class="htv-player-meta">
                    <span class="htv-score-rank">{{ idx + 1 }}.</span>
                    <span class="htv-player-name">{{ p.name }}</span>
                    <span v-if="p.isBot" class="htv-mini-badge htv-mini-badge--bot">Bot</span>
                  </div>
                  <span class="htv-score-pts">
                    {{ p.score || 0 }} {{ pluralPl(p.score || 0, 'pkt', 'pkt', 'pkt') }}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </template>

        <!-- GAME OVER -->
        <template v-else-if="room.phase === 'gameOver'">
          <section class="htv-winner-banner">
            <div class="htv-winner-eyebrow">Koniec gry</div>
            <h1 class="htv-winner-title">
              <template v-if="room.gameWinner?.isRando">
                🤖 Wygrywa {{ room.gameWinner.playerName || 'Rando Cardrissian' }}! Wstyd dla ludzi!
              </template>
              <template v-else>
                🏆 Triumfuje {{ room.gameWinner?.playerName || sortedScoreboard[0]?.name || 'Zwycięzca' }}!
              </template>
            </h1>
            <div style="display:flex; justify-content:center; gap:0.85rem; flex-wrap:wrap; margin-top:1.1rem;">
              <button type="button" class="htv-btn htv-btn--primary htv-btn--lg" @click="onRestartGame">
                Zagraj jeszcze raz
              </button>
              <button type="button" class="htv-btn htv-btn--lg" @click="onExitToMenu">
                Wróć do menu
              </button>
            </div>
          </section>

          <section v-if="podiumSlots.length > 0" class="htv-podium">
            <div
              v-for="slot in podiumSlots"
              :key="slot.place"
              class="htv-podium-slot"
              :class="slot.css"
            >
              <span class="htv-podium-medal">{{ slot.medal }}</span>
              <span class="htv-podium-name">{{ slot.player.name }}</span>
              <span v-if="slot.player.isBot" class="htv-mini-badge htv-mini-badge--bot">Bot</span>
              <span class="htv-score-pts" style="font-size:1.35rem;">
                {{ slot.player.score || 0 }} pkt
              </span>
            </div>
          </section>

          <section class="htv-panel">
            <h2 class="htv-panel-title">Pełna tabela wyników</h2>
            <div class="htv-scoreboard">
              <div
                v-for="(p, idx) in sortedScoreboard"
                :key="p.id"
                class="htv-score-row"
                :class="{ 'htv-score-row--top': idx === 0 }"
              >
                <div class="htv-player-meta">
                  <span class="htv-score-rank">{{ idx + 1 }}.</span>
                  <span class="htv-player-name">{{ p.name }}</span>
                  <span v-if="p.isBot" class="htv-mini-badge htv-mini-badge--bot">Bot / Rando</span>
                </div>
                <span class="htv-score-pts">
                  {{ p.score || 0 }} {{ pluralPl(p.score || 0, 'punkt', 'punkty', 'punktów') }}
                </span>
              </div>
            </div>
          </section>

          <section class="htv-panel">
            <h2 class="htv-panel-title">
              <span>Hall of Fame — Zwycięskie kombinacje</span>
              <span>{{ roundHistory.length }} {{ pluralPl(roundHistory.length, 'runda', 'rundy', 'rund') }}</span>
            </h2>
            <div v-if="roundHistory.length === 0" class="htv-start-hint">
              Brak zapisanych rund w historii.
            </div>
            <div v-else class="htv-hof-list">
              <article v-for="item in roundHistory" :key="item.roundNumber" class="htv-hof-item">
                <div class="htv-hof-meta">
                  <span>Runda {{ item.roundNumber }}</span>
                  <span style="color:#fde047;">
                    {{ item.isRando ? '🤖 ' : '🏆 ' }}{{ item.winnerName }}
                  </span>
                </div>
                <div class="htv-hof-combo">
                  <template
                    v-for="(part, pIdx) in formatComboParts(item.blackText, item.whiteTexts || [])"
                    :key="pIdx"
                  >
                    <br v-if="part.isBreak" />
                    <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                    <span v-else>{{ part.text }}</span>
                  </template>
                </div>
              </article>
            </div>
          </section>
        </template>
      </main>

      <!-- Floating tab / drawer for playing host -->
      <button
        v-if="room && !room.isTvViewer"
        type="button"
        class="htv-drawer-fab"
        :class="{ 'htv-drawer-fab--alert': hostNeedsAction }"
        @click="drawerOpen = true"
      >
        <span>🃏 Moja ręka</span>
        <span v-if="hostNeedsAction" class="htv-mini-badge" style="background:#09090b; color:#fde047;">
          Twój ruch!
        </span>
      </button>

      <div
        v-if="drawerOpen && room && !room.isTvViewer"
        class="htv-drawer-backdrop"
        @click.self="drawerOpen = false"
      >
        <aside class="htv-drawer-panel" aria-label="Ręka Hosta">
          <div class="htv-drawer-head">
            <strong>Twoje karty (Host)</strong>
            <button type="button" class="htv-btn htv-btn--sm" @click="drawerOpen = false">
              Zamknij ✕
            </button>
          </div>
          <div class="htv-drawer-body">
            <player-view :code="upperCode" :embedded="true" />
          </div>
        </aside>
      </div>
    </div>
  `,
};
