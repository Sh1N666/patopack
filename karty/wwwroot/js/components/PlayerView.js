import { ref, computed, watch, onMounted } from 'vue';
import {
  store,
  connectWs,
  sendCmd,
  addToast,
  saveSession,
  loadSession,
  navigate,
} from '../store.js';
import { playSubmit, playWin } from '../sound.js';

const STYLE_ID = 'player-view-styles';

function injectStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .pv-root {
      min-height: 100vh;
      background:
        radial-gradient(circle at 50% -10%, rgba(250, 204, 21, 0.08), transparent 40%),
        var(--bg, #0c0c10);
      color: var(--text, #f5f5f7);
      font-family: var(--font-sans, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif);
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
    }
    .pv-root--embedded {
      min-height: 100%;
      background: var(--bg, #0c0c10);
    }
    .pv-root *, .pv-root *::before, .pv-root *::after {
      box-sizing: border-box;
    }

    .pv-header {
      position: sticky;
      top: 0;
      z-index: 25;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.65rem 0.9rem;
      background: rgba(16, 16, 22, 0.94);
      border-bottom: 1px solid var(--border, #2a2a36);
      backdrop-filter: blur(10px);
    }
    .pv-header-group {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }
    .pv-code-pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 900;
      letter-spacing: 0.14em;
      font-size: 0.88rem;
      padding: 0.28rem 0.6rem;
      border-radius: 9px;
      background: #050507;
      color: var(--accent, #facc15);
      border: 1px solid rgba(250, 204, 21, 0.4);
    }
    .pv-score-pill {
      padding: 0.28rem 0.65rem;
      border-radius: 999px;
      font-size: 0.84rem;
      font-weight: 800;
      background: var(--surface-2, #1f1f2a);
      border: 1px solid var(--border, #2f2f3f);
      color: #f4f4f5;
      white-space: nowrap;
    }
    .pv-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #71717a;
      flex-shrink: 0;
    }
    .pv-dot--ok { background: var(--success, #22c55e); }
    .pv-dot--warn { background: #f59e0b; animation: pv-pulse 1.1s ease-in-out infinite; }
    .pv-dot--off { background: var(--danger, #ef4444); }

    .pv-reconnect-bar {
      background: rgba(245, 158, 11, 0.18);
      border-bottom: 1px solid rgba(245, 158, 11, 0.4);
      color: #fde68a;
      text-align: center;
      font-size: 0.82rem;
      font-weight: 700;
      padding: 0.4rem 0.8rem;
    }

    .pv-body {
      flex: 1;
      width: 100%;
      max-width: 560px;
      margin: 0 auto;
      padding: 0.9rem 0.9rem 1.4rem 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }
    .pv-body--sticky-bottom {
      padding-bottom: 6.4rem;
    }

    .pv-btn {
      appearance: none;
      border: 1px solid var(--border, #353547);
      background: var(--surface-2, #1e1e28);
      color: var(--text, #f5f5f7);
      font-family: inherit;
      font-weight: 800;
      font-size: 0.95rem;
      padding: 0.72rem 1rem;
      border-radius: 13px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      transition: transform 0.1s ease, background 0.14s ease, opacity 0.14s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .pv-btn:active:not(:disabled) { transform: scale(0.98); }
    .pv-btn:disabled { opacity: 0.42; cursor: not-allowed; }
    .pv-btn--primary {
      background: var(--accent, #facc15);
      border-color: #eab308;
      color: #09090b;
    }
    .pv-btn--success {
      background: var(--success, #22c55e);
      border-color: #16a34a;
      color: #052e16;
    }
    .pv-btn--danger {
      background: rgba(239, 68, 68, 0.16);
      border-color: rgba(239, 68, 68, 0.45);
      color: #fca5a5;
    }
    .pv-btn--sm {
      padding: 0.36rem 0.65rem;
      font-size: 0.8rem;
      border-radius: 9px;
    }
    .pv-btn--full { width: 100%; }
    .pv-btn--xl {
      padding: 0.95rem 1.2rem;
      font-size: 1.12rem;
      border-radius: 15px;
      letter-spacing: 0.03em;
    }

    .pv-panel {
      background: var(--surface, #15151c);
      border: 1px solid var(--border, #292935);
      border-radius: 18px;
      padding: 1rem 1.05rem;
      display: flex;
      flex-direction: column;
      gap: 0.7rem;
    }
    .pv-panel-title {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted, #a1a1aa);
    }

    /* Join form */
    .pv-join-wrap {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 1.5rem 1rem;
      max-width: 440px;
      width: 100%;
      margin: 0 auto;
    }
    .pv-join-card {
      background: var(--surface, #15151c);
      border: 1px solid var(--border, #2d2d3b);
      border-radius: 22px;
      padding: 1.6rem 1.35rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
      text-align: center;
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45);
    }
    .pv-join-title {
      margin: 0;
      font-size: 2rem;
      font-weight: 900;
    }
    .pv-join-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 2.1rem;
      font-weight: 900;
      letter-spacing: 0.2em;
      padding-left: 0.2em;
      color: var(--accent, #facc15);
    }
    .pv-input, .pv-textarea {
      width: 100%;
      border: 2px solid var(--border, #353547);
      background: #0c0c12;
      color: var(--text, #f5f5f7);
      border-radius: 13px;
      padding: 0.85rem 0.95rem;
      font-family: inherit;
      font-size: 1.05rem;
      font-weight: 700;
    }
    .pv-input:focus, .pv-textarea:focus {
      outline: none;
      border-color: var(--accent, #facc15);
    }
    .pv-textarea {
      min-height: 112px;
      resize: vertical;
      font-size: 1rem;
      font-weight: 600;
    }

    /* Badges & lists */
    .pv-mini-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.14rem 0.42rem;
      border-radius: 6px;
      font-size: 0.68rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      background: #272734;
      color: #d4d4d8;
      white-space: nowrap;
    }
    .pv-mini-badge--host { background: rgba(250, 204, 21, 0.2); color: #fde047; }
    .pv-mini-badge--bot { background: rgba(168, 85, 247, 0.22); color: #d8b4fe; }
    .pv-mini-badge--me { background: rgba(34, 197, 94, 0.2); color: #86efac; }
    .pv-mini-badge--czar { background: rgba(56, 189, 248, 0.22); color: #7dd3fc; }
    .pv-mini-badge--done { background: rgba(34, 197, 94, 0.2); color: #86efac; }

    .pv-list {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .pv-list-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.55rem 0.75rem;
      border-radius: 12px;
      background: #0e0e14;
      border: 1px solid var(--border, #282834);
      font-size: 0.92rem;
      font-weight: 700;
    }
    .pv-list-row--me {
      border-color: rgba(250, 204, 21, 0.55);
      background: rgba(250, 204, 21, 0.08);
    }
    .pv-list-meta {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      min-width: 0;
    }
    .pv-ellipsis {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pv-settings-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.5rem;
    }
    .pv-stat-box {
      background: #0e0e14;
      border: 1px solid var(--border, #282834);
      border-radius: 11px;
      padding: 0.5rem 0.7rem;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
    }
    .pv-stat-k {
      font-size: 0.7rem;
      color: var(--muted, #a1a1aa);
      text-transform: uppercase;
      font-weight: 700;
    }
    .pv-stat-v {
      font-size: 0.9rem;
      font-weight: 800;
      color: #f4f4f5;
    }

    /* Sticky compact black card with live preview */
    .pv-black-sticky {
      position: sticky;
      top: 52px;
      z-index: 15;
      background: linear-gradient(155deg, #16161c 0%, #050507 100%);
      border: 2px solid #2e2e3b;
      border-radius: 18px;
      padding: 0.95rem 1rem;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.55);
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }
    .pv-root--embedded .pv-black-sticky {
      top: 0.5rem;
    }
    .pv-black-text {
      font-size: 1.06rem;
      font-weight: 800;
      line-height: 1.38;
      color: #fafafa;
      overflow-wrap: anywhere;
    }
    .pv-root .fill-highlight {
      background: var(--accent, #facc15);
      color: #09090b;
      padding: 0.04em 0.28em;
      border-radius: 5px;
      font-weight: 900;
    }
    .pv-root .fill-pending {
      display: inline-block;
      padding: 0 0.35em;
      border-bottom: 2px dashed rgba(250, 204, 21, 0.75);
      color: #fde047;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.88em;
    }
    .pv-black-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      font-size: 0.76rem;
    }
    .pv-pick-chip {
      padding: 0.22rem 0.55rem;
      border-radius: 7px;
      font-weight: 900;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      background: #fafafa;
      color: #09090b;
    }
    .pv-pick-chip--multi {
      background: var(--accent, #facc15);
      color: #09090b;
    }
    .pv-timer-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-weight: 900;
      padding: 0.22rem 0.55rem;
      border-radius: 7px;
      background: #232330;
      color: #fafafa;
    }
    .pv-timer-chip--urgent {
      background: rgba(239, 68, 68, 0.25);
      color: #fecaca;
      animation: pv-pulse 0.85s ease-in-out infinite;
    }

    /* Hand grid */
    .pv-hand-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.65rem;
    }
    @media (max-width: 360px) {
      .pv-hand-grid {
        grid-template-columns: 1fr;
      }
    }
    .pv-white-card {
      position: relative;
      appearance: none;
      text-align: left;
      width: 100%;
      min-height: 122px;
      background: #f8f8f4;
      color: #09090b;
      border: 3px solid transparent;
      border-radius: 15px;
      padding: 0.85rem 0.85rem 0.75rem 0.85rem;
      font-family: inherit;
      font-size: 0.94rem;
      font-weight: 800;
      line-height: 1.28;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 0.55rem;
      cursor: pointer;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
      overflow-wrap: anywhere;
      transition: transform 0.1s ease, border-color 0.14s ease, box-shadow 0.14s ease;
      -webkit-tap-highlight-color: transparent;
    }
    .pv-white-card:active {
      transform: scale(0.97);
    }
    .pv-white-card--selected {
      border-color: var(--accent, #facc15);
      background: #fffef2;
      box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.4), 0 8px 20px rgba(0, 0, 0, 0.35);
      transform: translateY(-2px);
    }
    .pv-white-card--blank {
      background: linear-gradient(155deg, #ffffff 0%, #f1f5f9 100%);
      border-style: dashed;
      border-color: #94a3b8;
    }
    .pv-white-card--blank.pv-white-card--selected {
      border-style: solid;
      border-color: var(--accent, #facc15);
    }
    .pv-order-badge {
      position: absolute;
      top: 7px;
      right: 7px;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #09090b;
      color: var(--accent, #facc15);
      font-size: 0.85rem;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
    }
    .pv-card-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.35rem;
      font-size: 0.68rem;
      font-weight: 800;
      color: #52525b;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .pv-mulligan-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .pv-bottom-cta {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 30;
      padding: 0.7rem 0.9rem calc(0.7rem + env(safe-area-inset-bottom, 0px)) 0.9rem;
      background: rgba(12, 12, 16, 0.94);
      border-top: 1px solid var(--border, #2a2a36);
      backdrop-filter: blur(10px);
    }
    .pv-root--embedded .pv-bottom-cta {
      position: sticky;
      bottom: 0;
    }
    .pv-bottom-cta-inner {
      max-width: 560px;
      margin: 0 auto;
    }

    /* Judging cards */
    .pv-hero-box {
      text-align: center;
      background: linear-gradient(135deg, rgba(56, 189, 248, 0.16), rgba(20, 20, 28, 0.96));
      border: 2px solid rgba(56, 189, 248, 0.5);
      border-radius: 20px;
      padding: 1.25rem 1rem;
    }
    .pv-hero-box--winner {
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.2), rgba(34, 197, 94, 0.12), rgba(20, 20, 28, 0.96));
      border-color: rgba(250, 204, 21, 0.75);
    }
    .pv-hero-box--submitted {
      background: linear-gradient(135deg, rgba(34, 197, 94, 0.18), rgba(20, 20, 28, 0.96));
      border-color: rgba(34, 197, 94, 0.55);
    }
    .pv-hero-title {
      margin: 0.25rem 0 0.4rem 0;
      font-size: 1.45rem;
      font-weight: 900;
    }
    .pv-sub-card {
      width: 100%;
      text-align: left;
      appearance: none;
      background: #f8f8f4;
      color: #09090b;
      border: 3px solid #e4e4e7;
      border-radius: 16px;
      padding: 0.95rem 1rem;
      font-family: inherit;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      overflow-wrap: anywhere;
      cursor: default;
    }
    .pv-sub-card--tappable {
      cursor: pointer;
    }
    .pv-sub-card--selected {
      border-color: var(--accent, #facc15);
      background: #fffef2;
      box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.4);
    }
    .pv-sub-card--mine {
      opacity: 0.7;
      border-style: dashed;
      border-color: #71717a;
    }
    .pv-sub-card--hidden {
      background: #1a1a24;
      color: #a1a1aa;
      border-color: #343446;
      align-items: center;
      text-align: center;
      padding: 1.25rem 1rem;
    }
    .pv-sub-card--winner {
      border-color: var(--accent, #facc15);
      box-shadow: 0 0 20px rgba(250, 204, 21, 0.24);
    }
    .pv-sub-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      flex-wrap: wrap;
      padding-top: 0.4rem;
      border-top: 1px solid rgba(9, 9, 11, 0.1);
      font-size: 0.78rem;
      font-weight: 800;
    }
    .pv-vote-badge {
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      background: #09090b;
      color: #fde047;
      font-size: 0.76rem;
      font-weight: 900;
    }

    /* Modals */
    .pv-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 90;
      background: rgba(0, 0, 0, 0.74);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .pv-modal {
      width: 100%;
      max-width: 420px;
      background: #15151e;
      border: 1px solid var(--border, #353547);
      border-radius: 20px;
      padding: 1.2rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
    }
    .pv-modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .pv-modal-title {
      margin: 0;
      font-size: 1.12rem;
      font-weight: 900;
    }
    .pv-qr-box {
      background: #ffffff;
      border-radius: 16px;
      padding: 14px;
      display: inline-flex;
      margin: 0 auto;
    }
    .pv-qr-img {
      width: min(240px, 65vw);
      height: min(240px, 65vw);
      display: block;
    }
    .pv-modal-actions {
      display: flex;
      gap: 0.55rem;
      flex-wrap: wrap;
    }
    .pv-blank-preview {
      background: #0c0c12;
      border: 1px solid #2b2b38;
      border-radius: 12px;
      padding: 0.65rem 0.75rem;
      font-size: 0.88rem;
      line-height: 1.38;
      color: #e4e4e7;
    }

    @keyframes pv-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.65; }
    }
  `;
  document.head.appendChild(style);
}

function generateToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return 'tok-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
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

function pluralPl(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  if (abs === 1) return one;
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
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

function getMulliganStatus(settings, player) {
  const mode = String(
    settings?.mulliganMode ?? settings?.mulligans ?? settings?.mulligan ?? 'free_once'
  ).toLowerCase();
  const used = Number(player?.mulligansUsed || 0);
  const score = Number(player?.score || 0);
  const maxFree =
    settings?.freeMulligans !== undefined
      ? Number(settings.freeMulligans)
      : settings?.maxMulligans !== undefined
        ? Number(settings.maxMulligans)
        : null;
  const cost =
    settings?.mulliganCost !== undefined ? Number(settings.mulliganCost) : null;

  if (
    mode === 'cost_point' ||
    mode === 'paid' ||
    mode === 'point' ||
    mode === 'cost1' ||
    mode === '1pt' ||
    (cost !== null && cost > 0)
  ) {
    const ptCost = cost && cost > 0 ? cost : 1;
    if (score < ptCost) {
      return { enabled: false, label: `Wymień rękę (-${ptCost} pkt — za mało pkt)` };
    }
    return { enabled: true, label: `Wymień rękę (-${ptCost} pkt)` };
  }

  if (
    mode === 'off' ||
    mode === 'disabled' ||
    mode === 'none' ||
    mode === '0' ||
    maxFree === 0
  ) {
    return { enabled: false, label: 'Wymiana wyłączona' };
  }

  if (mode === 'unlimited' || mode === 'free_unlimited') {
    return { enabled: true, label: 'Wymień rękę (darmowa)' };
  }

  const limit = maxFree !== null && maxFree > 0 ? maxFree : 1;
  const left = limit - used;
  if (left <= 0) {
    return { enabled: false, label: 'Wymiana zużyta' };
  }
  return {
    enabled: true,
    label: limit === 1 ? 'Wymień rękę (1 darmowa)' : `Wymień rękę (darmowych: ${left})`,
  };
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
  name: 'PlayerView',
  props: {
    code: {
      type: String,
      required: true,
    },
    embedded: {
      type: Boolean,
      default: false,
    },
  },
  setup(props) {
    injectStyles();

    const nickInput = ref('');
    const joining = ref(false);
    const roomLookup = ref(null);
    const qrModalOpen = ref(false);

    // Playing state
    const selectedCardIds = ref([]);
    const blankTexts = ref({});
    const blankModalCardId = ref(null);
    const blankDraft = ref('');
    const confirmMulligan = ref(false);
    const submittedPreviewTexts = ref([]);
    const submittedSignature = ref('');

    // Judging state
    const candidateSubId = ref(null);

    const upperCode = computed(() => String(props.code || '').toUpperCase().trim());

    const activeSession = computed(() => {
      const fromStore = store.session;
      if (fromStore && String(fromStore.roomCode || '').toUpperCase() === upperCode.value && fromStore.token) {
        return fromStore;
      }
      if (typeof loadSession === 'function') {
        try {
          const loaded = loadSession();
          if (loaded && String(loaded.roomCode || '').toUpperCase() === upperCode.value && loaded.token) {
            return loaded;
          }
        } catch {
          // ignore storage errors
        }
      }
      return null;
    });

    const room = computed(() => {
      if (!store.room) return null;
      if (store.room.roomCode && store.room.roomCode.toUpperCase() !== upperCode.value) {
        return null;
      }
      return store.room;
    });

    const players = computed(() => (Array.isArray(room.value?.players) ? room.value.players : []));
    const myHand = computed(() => (Array.isArray(room.value?.myHand) ? room.value.myHand : []));
    const submissions = computed(() =>
      Array.isArray(room.value?.submissions) ? room.value.submissions : []
    );
    const roundHistory = computed(() =>
      Array.isArray(room.value?.roundHistory) ? room.value.roundHistory : []
    );
    const blackCard = computed(() => room.value?.currentBlackCard || null);
    const requiredPick = computed(() => Math.max(1, Number(blackCard.value?.pick || 1)));

    const myPlayer = computed(
      () => players.value.find((p) => p.id === room.value?.myPlayerId) || null
    );
    const myScore = computed(() => Number(myPlayer.value?.score || 0));

    const judgeMode = computed(() => getJudgeMode(room.value?.settings));
    const isDemocratic = computed(() => judgeMode.value === 'democratic');

    const isMeCzar = computed(() => {
      if (isDemocratic.value) return false;
      if (myPlayer.value?.isCzar) return true;
      return Boolean(room.value?.myPlayerId && room.value.myPlayerId === room.value.currentCzarId);
    });

    const hasSubmitted = computed(() => {
      if (myPlayer.value?.hasSubmitted) return true;
      return Array.isArray(room.value?.mySubmittedCardIds) && room.value.mySubmittedCardIds.length > 0;
    });

    const activePlayersForRound = computed(() =>
      isDemocratic.value ? players.value : players.value.filter((p) => !p.isCzar)
    );

    const participantCount = computed(() => {
      const hasRandoPlayer = players.value.some((p) => p.isBot && /rando/i.test(p.name || ''));
      const extraRando = isRandoEnabled(room.value?.settings) && !hasRandoPlayer ? 1 : 0;
      return players.value.length + extraRando;
    });

    const canStartGame = computed(() => Boolean(room.value?.isHost) && participantCount.value >= 3);

    const myVoteId = computed(
      () => room.value?.myVotesSubmissionId ?? room.value?.myVoteSubmissionId ?? null
    );

    const revealedCount = computed(() => submissions.value.filter((s) => s.revealed).length);
    const allRevealed = computed(
      () =>
        Boolean(room.value?.allRevealed) ||
        (submissions.value.length > 0 && revealedCount.value === submissions.value.length)
    );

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

    const joinUrl = computed(() => {
      const base = store.network?.joinBaseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
      const cleanBase = String(base).replace(/\/+$/, '');
      if (cleanBase.endsWith('/join')) {
        return `${cleanBase}/${upperCode.value}`;
      }
      return `${cleanBase}/join/${upperCode.value}`;
    });

    const qrUrl = computed(() => `/api/qr?text=${encodeURIComponent(joinUrl.value)}`);

    const selectedWhiteTexts = computed(() => {
      return selectedCardIds.value.map((id) => {
        const card = myHand.value.find((c) => c.id === id);
        if (!card) return '';
        if (card.isBlank) {
          return String(blankTexts.value[id] || '').trim();
        }
        return String(card.text || '');
      });
    });

    const liveComboParts = computed(() => {
      if (!blackCard.value) return [];
      return formatComboParts(blackCard.value.text, selectedWhiteTexts.value);
    });

    const blankModalCard = computed(() => {
      if (blankModalCardId.value === null) return null;
      return myHand.value.find((c) => c.id === blankModalCardId.value) || null;
    });

    const blankModalPreviewParts = computed(() => {
      if (!blackCard.value || blankModalCardId.value === null) return [];
      const draft = blankDraft.value.trim();
      const idx = selectedCardIds.value.indexOf(blankModalCardId.value);
      const fills = [...selectedWhiteTexts.value];
      if (idx >= 0) {
        fills[idx] = draft || '…';
      } else if (fills.length < requiredPick.value) {
        fills.push(draft || '…');
      }
      return formatComboParts(blackCard.value.text, fills);
    });

    const canSubmitPlay = computed(() => {
      if (selectedCardIds.value.length !== requiredPick.value) return false;
      for (const id of selectedCardIds.value) {
        const card = myHand.value.find((c) => c.id === id);
        if (!card) return false;
        if (card.isBlank && !String(blankTexts.value[id] || '').trim()) return false;
      }
      return true;
    });

    const mulliganStatus = computed(() => getMulliganStatus(room.value?.settings, myPlayer.value));

    const sortedScoreboard = computed(() => {
      return [...players.value].sort((a, b) => {
        const diff = (b.score || 0) - (a.score || 0);
        if (diff !== 0) return diff;
        return String(a.name || '').localeCompare(String(b.name || ''), 'pl');
      });
    });

    const mySubmittedDisplayTexts = computed(() => {
      if (submittedPreviewTexts.value.length > 0) return submittedPreviewTexts.value;
      const ids = room.value?.mySubmittedCardIds;
      if (Array.isArray(ids) && ids.length > 0) {
        return ids.map((id) => {
          const found = myHand.value.find((c) => c.id === id);
          if (!found) return 'Wybrana karta';
          return found.isBlank ? String(blankTexts.value[id] || found.text || 'Własna karta') : found.text;
        });
      }
      return [];
    });

    const targetPointsLabel = computed(() => {
      const s = room.value?.settings;
      const val = s?.maxPoints ?? s?.pointsToWin ?? s?.scoreToWin ?? s?.targetScore ?? null;
      return val ? `${val} pkt` : '—';
    });

    const timerSettingLabel = computed(() => {
      const s = room.value?.settings;
      const val = s?.roundTimeSeconds ?? s?.timerSeconds ?? s?.roundTimerSeconds ?? s?.turnTimer ?? null;
      return val && Number(val) > 0 ? `${val}s` : 'Bez limitu';
    });

    function selectionOrder(cardId) {
      const idx = selectedCardIds.value.indexOf(cardId);
      return idx >= 0 ? idx + 1 : 0;
    }

    function isMySubmission(sub) {
      if (!sub) return false;
      if (typeof sub.isMine === 'boolean') return sub.isMine;
      if (sub.playerId && room.value?.myPlayerId) {
        return sub.playerId === room.value.myPlayerId;
      }
      if (submittedSignature.value && Array.isArray(sub.cards)) {
        const sig = sub.cards.map((c) => String(c.text || '').trim()).join('||');
        return sig !== '' && sig === submittedSignature.value;
      }
      return false;
    }

    function packLabel(packId) {
      if (!packId) return 'Biała karta';
      const packs = Array.isArray(room.value?.packs) ? room.value.packs : [];
      const found = packs.find((p) => p && (p.id === packId || p.name === packId));
      return found?.name || packId;
    }

    function resetSessionAndRetry() {
      saveSession(null);
      joining.value = false;
      checkRoomExists();
    }

    function resetSelection() {
      selectedCardIds.value = [];
      blankTexts.value = {};
      blankModalCardId.value = null;
      blankDraft.value = '';
      confirmMulligan.value = false;
    }

    function onCardTap(card) {
      if (!card || hasSubmitted.value) return;

      if (card.isBlank) {
        blankModalCardId.value = card.id;
        blankDraft.value = String(blankTexts.value[card.id] || '');
        return;
      }

      const existingIdx = selectedCardIds.value.indexOf(card.id);
      if (existingIdx >= 0) {
        selectedCardIds.value = selectedCardIds.value.filter((id) => id !== card.id);
        return;
      }

      if (requiredPick.value === 1) {
        selectedCardIds.value = [card.id];
      } else if (selectedCardIds.value.length < requiredPick.value) {
        selectedCardIds.value = [...selectedCardIds.value, card.id];
      } else {
        addToast(`Ta karta wymaga dokładnie ${requiredPick.value} odpowiedzi.`, 'info');
      }
    }

    function saveBlankCard() {
      const cardId = blankModalCardId.value;
      if (cardId === null) return;
      const cleaned = blankDraft.value.trim().slice(0, 140);
      if (!cleaned) {
        addToast('Wpisz treść własnej karty!', 'error');
        return;
      }

      blankTexts.value = { ...blankTexts.value, [cardId]: cleaned };
      if (!selectedCardIds.value.includes(cardId)) {
        if (requiredPick.value === 1) {
          selectedCardIds.value = [cardId];
        } else if (selectedCardIds.value.length < requiredPick.value) {
          selectedCardIds.value = [...selectedCardIds.value, cardId];
        } else {
          addToast(`Najpierw odznacz jedną kartę (PICK ${requiredPick.value}).`, 'info');
        }
      }
      blankModalCardId.value = null;
      blankDraft.value = '';
    }

    function removeBlankFromSelection() {
      const cardId = blankModalCardId.value;
      if (cardId !== null) {
        selectedCardIds.value = selectedCardIds.value.filter((id) => id !== cardId);
      }
      blankModalCardId.value = null;
      blankDraft.value = '';
    }

    function onSubmitPlay() {
      if (!canSubmitPlay.value) return;
      const cardIds = [...selectedCardIds.value];
      const blanksPayload = {};
      const preview = [];

      for (const id of cardIds) {
        const card = myHand.value.find((c) => c.id === id);
        if (card?.isBlank) {
          const text = String(blankTexts.value[id] || '').trim().slice(0, 140);
          blanksPayload[id] = text;
          preview.push(text);
        } else {
          preview.push(String(card?.text || ''));
        }
      }

      submittedPreviewTexts.value = preview;
      submittedSignature.value = preview.map((t) => t.trim()).join('||');
      sendCmd('submit_play', { cardIds, blankTexts: blanksPayload });
      playSubmit();
      confirmMulligan.value = false;
    }

    function onMulliganClick() {
      if (!mulliganStatus.value.enabled) return;
      if (!confirmMulligan.value) {
        confirmMulligan.value = true;
        return;
      }
      sendCmd('mulligan');
      resetSelection();
    }

    function onTapJudgeSubmission(sub) {
      if (!sub || !sub.revealed) return;
      if (isDemocratic.value) {
        if (isMySubmission(sub)) {
          addToast('Nie możesz głosować na własną kartę!', 'info');
          return;
        }
        sendCmd('cast_vote', { submissionId: sub.id });
        playSubmit();
        return;
      }

      if (isMeCzar.value) {
        candidateSubId.value = candidateSubId.value === sub.id ? null : sub.id;
      }
    }

    function onConfirmCzarWinner() {
      if (!candidateSubId.value) return;
      sendCmd('pick_winner', { submissionId: candidateSubId.value });
      candidateSubId.value = null;
    }

    async function checkRoomExists() {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(upperCode.value)}`);
        if (res.ok) {
          roomLookup.value = await res.json();
        }
      } catch {
        roomLookup.value = null;
      }
    }

    function tryReconnectIfSession() {
      if (props.embedded) return;
      const sess = activeSession.value;
      if (!sess) {
        checkRoomExists();
        return;
      }
      if (
        !store.connected ||
        !store.room ||
        String(store.room.roomCode || '').toUpperCase() !== upperCode.value
      ) {
        connectWs({
          roomCode: upperCode.value,
          token: sess.token,
          role: sess.role || 'player',
          name: sess.playerName || '',
        });
      }
    }

    function onJoinSubmit() {
      const name = nickInput.value.trim().slice(0, 24);
      if (!name) {
        addToast('Wpisz swój nick, żeby wejść do gry!', 'error');
        return;
      }
      joining.value = true;
      const token = generateToken();
      saveSession({
        roomCode: upperCode.value,
        token,
        role: 'player',
        playerName: name,
      });
      connectWs({
        roomCode: upperCode.value,
        token,
        role: 'player',
        name,
      });
      setTimeout(() => {
        joining.value = false;
      }, 1500);
    }

    async function copyJoinLink() {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(joinUrl.value);
          addToast('Skopiowano link do pokoju!', 'success');
          return;
        }
      } catch {
        // Fallback below
      }
      if (copyTextFallback(joinUrl.value)) {
        addToast('Skopiowano link do pokoju!', 'success');
      } else {
        addToast('Nie udało się skopiować linku.', 'error');
      }
    }

    watch(
      () => room.value?.roundNumber,
      () => {
        resetSelection();
        submittedPreviewTexts.value = [];
        submittedSignature.value = '';
        candidateSubId.value = null;
      }
    );

    watch(
      () => room.value?.phase,
      (nextPhase, prevPhase) => {
        if (nextPhase !== 'judging') candidateSubId.value = null;
        if (nextPhase === 'playing' && prevPhase !== 'playing') {
          confirmMulligan.value = false;
        }
      }
    );

    watch(
      myHand,
      (hand) => {
        const ids = new Set(hand.map((c) => c.id));
        if (selectedCardIds.value.some((id) => !ids.has(id))) {
          selectedCardIds.value = selectedCardIds.value.filter((id) => ids.has(id));
        }
      },
      { deep: true }
    );

    watch(
      () => props.code,
      () => {
        resetSelection();
        tryReconnectIfSession();
      }
    );

    onMounted(() => {
      if (activeSession.value?.playerName) {
        nickInput.value = activeSession.value.playerName;
      }
      tryReconnectIfSession();
    });

    return {
      store,
      upperCode,
      activeSession,
      room,
      players,
      myHand,
      submissions,
      roundHistory,
      blackCard,
      requiredPick,
      myPlayer,
      myScore,
      judgeMode,
      isDemocratic,
      isMeCzar,
      hasSubmitted,
      activePlayersForRound,
      participantCount,
      canStartGame,
      myVoteId,
      revealedCount,
      allRevealed,
      hasTimer,
      timerUrgent,
      joinUrl,
      qrUrl,
      nickInput,
      joining,
      roomLookup,
      qrModalOpen,
      selectedCardIds,
      blankTexts,
      blankModalCardId,
      blankModalCard,
      blankDraft,
      blankModalPreviewParts,
      confirmMulligan,
      liveComboParts,
      canSubmitPlay,
      mulliganStatus,
      sortedScoreboard,
      mySubmittedDisplayTexts,
      targetPointsLabel,
      timerSettingLabel,
      formatComboParts,
      pluralPl,
      selectionOrder,
      isMySubmission,
      packLabel,
      resetSessionAndRetry,
      playWin,
      onCardTap,
      saveBlankCard,
      removeBlankFromSelection,
      onSubmitPlay,
      onMulliganClick,
      onTapJudgeSubmission,
      onConfirmCzarWinner,
      onJoinSubmit,
      copyJoinLink,
      sendCmd,
      navigate,
    };
  },
  template: `
    <div class="pv-root" :class="{ 'pv-root--embedded': embedded }">
      <!-- Mobile header (hidden when embedded in Host TV drawer) -->
      <header v-if="!embedded" class="pv-header">
        <div class="pv-header-group">
          <span
            class="pv-dot"
            :class="{
              'pv-dot--ok': store.connected && !store.reconnecting,
              'pv-dot--warn': store.reconnecting,
              'pv-dot--off': !store.connected && !store.reconnecting
            }"
          ></span>
          <span class="pv-code-pill">{{ upperCode }}</span>
          <span v-if="room && myPlayer" style="font-size:0.84rem; font-weight:800; color:#d4d4d8;" class="pv-ellipsis">
            {{ myPlayer.name }}
          </span>
        </div>

        <div class="pv-header-group">
          <span v-if="room" class="pv-score-pill">
            {{ myScore }} {{ pluralPl(myScore, 'pkt', 'pkt', 'pkt') }}
          </span>
          <button
            type="button"
            class="pv-btn pv-btn--sm"
            @click="qrModalOpen = true"
            aria-label="Pokaż kod QR pokoju"
          >
            QR
          </button>
        </div>
      </header>

      <div v-if="!embedded && store.reconnecting" class="pv-reconnect-bar">
        Łączenie ponownie z pokojem...
      </div>

      <!-- Join Screen (no room & no saved session) -->
      <main v-if="!embedded && !room && !activeSession" class="pv-join-wrap">
        <form class="pv-join-card" @submit.prevent="onJoinSubmit">
          <div style="font-size:0.82rem; font-weight:800; text-transform:uppercase; letter-spacing:0.1em; color:#a1a1aa;">
            Pokój
          </div>
          <div class="pv-join-code">{{ upperCode }}</div>
          <h1 class="pv-join-title">Wbijam!</h1>

          <div
            v-if="roomLookup && roomLookup.exists === false"
            style="background:rgba(239,68,68,0.16); border:1px solid rgba(239,68,68,0.4); color:#fecaca; padding:0.55rem 0.7rem; border-radius:11px; font-size:0.86rem; font-weight:700;"
          >
            Ten pokój może jeszcze nie istnieć — sprawdź kod z ekranu TV.
          </div>
          <div
            v-else-if="roomLookup && roomLookup.exists"
            style="font-size:0.86rem; color:#a1a1aa; font-weight:700;"
          >
            Graczy w pokoju: {{ roomLookup.playerCount }}
          </div>

          <input
            v-model="nickInput"
            type="text"
            class="pv-input"
            maxlength="24"
            placeholder="Twój nick (np. Kasia)"
            autocomplete="nickname"
            enterkeyhint="go"
          />

          <button
            type="submit"
            class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
            :disabled="joining || !nickInput.trim()"
          >
            {{ joining ? 'Dołączam...' : 'Dołącz do gry!' }}
          </button>
        </form>
      </main>

      <!-- Connecting state when session exists -->
      <main v-else-if="!room" class="pv-join-wrap">
        <section class="pv-join-card">
          <div class="pv-join-code">{{ upperCode }}</div>
          <h2 style="margin:0;">
            {{ store.reconnecting ? 'Łączenie z pokojem...' : 'Nie udało się połączyć' }}
          </h2>
          <p style="margin:0; color:#a1a1aa; font-size:0.92rem;">
            <template v-if="store.reconnecting">
              Wracasz do stołu jako <strong>{{ activeSession?.playerName || 'gracz' }}</strong>.
            </template>
            <template v-else>
              Pokój mógł wygasnąć albo sesja jest nieaktualna.
            </template>
          </p>
          <div style="display:flex; gap:0.55rem; flex-wrap:wrap; margin-top:0.3rem;">
            <button
              type="button"
              class="pv-btn pv-btn--primary"
              style="flex:1;"
              @click="resetSessionAndRetry"
            >
              Dołącz ponownie
            </button>
            <button type="button" class="pv-btn" @click="navigate('/')">
              Menu
            </button>
          </div>
        </section>
      </main>

      <!-- LOBBY -->
      <main v-else-if="room.phase === 'lobby'" class="pv-body">
        <section class="pv-panel" style="text-align:center;">
          <div style="font-size:2rem;">🎉</div>
          <h2 style="margin:0; font-size:1.35rem; font-weight:900;">Jesteś w lobby!</h2>
          <p style="margin:0; color:#a1a1aa; font-size:0.9rem;">
            {{ room.isHost ? 'Możesz rozpocząć grę, gdy wszyscy dołączą.' : 'Czekamy, aż Host rozpocznie rozgrywkę.' }}
          </p>
        </section>

        <section class="pv-panel">
          <h3 class="pv-panel-title">Ustawienia gry</h3>
          <div class="pv-settings-grid">
            <div class="pv-stat-box">
              <span class="pv-stat-k">Tryb</span>
              <span class="pv-stat-v">{{ isDemocratic ? 'Demokratyczny' : 'Car Kart' }}</span>
            </div>
            <div class="pv-stat-box">
              <span class="pv-stat-k">Do wygranej</span>
              <span class="pv-stat-v">{{ targetPointsLabel }}</span>
            </div>
            <div class="pv-stat-box">
              <span class="pv-stat-k">Czas rundy</span>
              <span class="pv-stat-v">{{ timerSettingLabel }}</span>
            </div>
            <div class="pv-stat-box">
              <span class="pv-stat-k">Ręka / Boty</span>
              <span class="pv-stat-v">{{ myHand.length || room.settings?.handSize || 10 }} kart</span>
            </div>
          </div>
        </section>

        <section class="pv-panel">
          <h3 class="pv-panel-title">Gracze ({{ players.length }})</h3>
          <div class="pv-list">
            <div
              v-for="p in players"
              :key="p.id"
              class="pv-list-row"
              :class="{ 'pv-list-row--me': p.id === room.myPlayerId }"
            >
              <div class="pv-list-meta">
                <span
                  class="pv-dot"
                  :class="{
                    'pv-dot--ok': p.isConnected || p.isBot,
                    'pv-dot--off': !p.isConnected && !p.isBot
                  }"
                ></span>
                <span class="pv-ellipsis">{{ p.name }}</span>
                <span v-if="p.id === room.myPlayerId" class="pv-mini-badge pv-mini-badge--me">Ty</span>
                <span v-if="p.isHost" class="pv-mini-badge pv-mini-badge--host">Host</span>
                <span v-if="p.isBot" class="pv-mini-badge pv-mini-badge--bot">Bot</span>
              </div>
            </div>
          </div>
        </section>

        <button
          v-if="room.isHost"
          type="button"
          class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
          :disabled="!canStartGame"
          @click="sendCmd('start_game')"
        >
          {{ canStartGame ? 'START GRY' : ('Potrzeba min. 3 uczestników (' + participantCount + ')') }}
        </button>
      </main>

      <!-- PLAYING -->
      <main
        v-else-if="room.phase === 'playing'"
        class="pv-body"
        :class="{ 'pv-body--sticky-bottom': !isMeCzar && !hasSubmitted }"
      >
        <!-- I am the Czar -->
        <template v-if="isMeCzar">
          <section class="pv-hero-box">
            <div style="font-size:2.4rem;">👑</div>
            <h2 class="pv-hero-title">Jesteś Carem Kart!</h2>
            <p style="margin:0; font-size:0.9rem; color:#bae6fd;">
              W tej rundzie nie rzucasz karty — za chwilę wybierzesz najśmieszniejszą odpowiedź.
            </p>
          </section>

          <section v-if="blackCard" class="pv-black-sticky" style="position:static;">
            <div class="pv-black-text">{{ blackCard.text }}</div>
            <div class="pv-black-meta">
              <span class="pv-pick-chip" :class="{ 'pv-pick-chip--multi': requiredPick > 1 }">
                PICK {{ requiredPick }}
              </span>
              <span v-if="hasTimer" class="pv-timer-chip" :class="{ 'pv-timer-chip--urgent': timerUrgent }">
                ⏱ {{ room.timerRemaining }}s
              </span>
            </div>
          </section>

          <section class="pv-panel">
            <h3 class="pv-panel-title">Status graczy</h3>
            <div class="pv-list">
              <div v-for="p in activePlayersForRound" :key="p.id" class="pv-list-row">
                <div class="pv-list-meta">
                  <span
                    class="pv-dot"
                    :class="{ 'pv-dot--ok': p.isConnected || p.isBot, 'pv-dot--off': !p.isConnected && !p.isBot }"
                  ></span>
                  <span class="pv-ellipsis">{{ p.name }}</span>
                </div>
                <span v-if="p.hasSubmitted" class="pv-mini-badge pv-mini-badge--done">✓ Gotowe</span>
                <span v-else class="pv-mini-badge">Myśli…</span>
              </div>
            </div>
            <button
              v-if="room.isHost"
              type="button"
              class="pv-btn pv-btn--danger pv-btn--full"
              @click="sendCmd('skip_waiting')"
            >
              Pomiń czekanie
            </button>
          </section>
        </template>

        <!-- Already submitted -->
        <template v-else-if="hasSubmitted">
          <section class="pv-hero-box pv-hero-box--submitted">
            <div style="font-size:2.3rem;">✅</div>
            <h2 class="pv-hero-title">Karty na stole!</h2>
            <p style="margin:0; font-size:0.9rem; color:#bbf7d0;">
              Czekamy na pozostałych graczy. Spójrz na ekran TV, gdy zacznie się odkrywanie!
            </p>
          </section>

          <section v-if="blackCard" class="pv-black-sticky" style="position:static;">
            <div class="pv-black-text">
              <template
                v-for="(part, idx) in formatComboParts(blackCard.text, mySubmittedDisplayTexts)"
                :key="idx"
              >
                <br v-if="part.isBreak" />
                <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                <span v-else>{{ part.text }}</span>
              </template>
            </div>
            <div class="pv-black-meta">
              <span style="color:#a1a1aa; font-weight:700;">Twój zestaw</span>
              <span v-if="hasTimer" class="pv-timer-chip" :class="{ 'pv-timer-chip--urgent': timerUrgent }">
                ⏱ {{ room.timerRemaining }}s
              </span>
            </div>
          </section>

          <section class="pv-panel">
            <h3 class="pv-panel-title">Kto jeszcze myśli?</h3>
            <div class="pv-list">
              <div
                v-for="p in activePlayersForRound"
                :key="p.id"
                class="pv-list-row"
                :class="{ 'pv-list-row--me': p.id === room.myPlayerId }"
              >
                <div class="pv-list-meta">
                  <span
                    class="pv-dot"
                    :class="{ 'pv-dot--ok': p.isConnected || p.isBot, 'pv-dot--off': !p.isConnected && !p.isBot }"
                  ></span>
                  <span class="pv-ellipsis">{{ p.name }}</span>
                </div>
                <span v-if="p.hasSubmitted" class="pv-mini-badge pv-mini-badge--done">✓ Gotowe</span>
                <span v-else class="pv-mini-badge">Myśli…</span>
              </div>
            </div>
            <button
              v-if="room.isHost"
              type="button"
              class="pv-btn pv-btn--danger pv-btn--full"
              @click="sendCmd('skip_waiting')"
            >
              Pomiń czekanie
            </button>
          </section>
        </template>

        <!-- Picking cards -->
        <template v-else>
          <section v-if="blackCard" class="pv-black-sticky">
            <div class="pv-black-text">
              <template v-for="(part, idx) in liveComboParts" :key="idx">
                <br v-if="part.isBreak" />
                <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                <span v-else-if="part.isPending" class="fill-pending">{{ part.text }}</span>
                <span v-else>{{ part.text }}</span>
              </template>
            </div>
            <div class="pv-black-meta">
              <span class="pv-pick-chip" :class="{ 'pv-pick-chip--multi': requiredPick > 1 }">
                PICK {{ requiredPick }} · {{ selectedCardIds.length }}/{{ requiredPick }}
              </span>
              <span v-if="hasTimer" class="pv-timer-chip" :class="{ 'pv-timer-chip--urgent': timerUrgent }">
                ⏱ {{ room.timerRemaining }}s
              </span>
            </div>
          </section>

          <div class="pv-mulligan-bar">
            <span style="font-size:0.8rem; font-weight:800; color:#a1a1aa; text-transform:uppercase;">
              Twoje karty ({{ myHand.length }})
            </span>
            <div style="display:flex; gap:0.4rem;">
              <button
                v-if="confirmMulligan"
                type="button"
                class="pv-btn pv-btn--sm"
                @click="confirmMulligan = false"
              >
                Anuluj
              </button>
              <button
                type="button"
                class="pv-btn pv-btn--sm"
                :class="{ 'pv-btn--danger': confirmMulligan }"
                :disabled="!mulliganStatus.enabled"
                @click="onMulliganClick"
              >
                {{ confirmMulligan ? 'Potwierdź wymianę!' : ('🔄 ' + mulliganStatus.label) }}
              </button>
            </div>
          </div>

          <div class="pv-hand-grid">
            <button
              v-for="card in myHand"
              :key="card.id"
              type="button"
              class="pv-white-card"
              :class="{
                'pv-white-card--selected': selectionOrder(card.id) > 0,
                'pv-white-card--blank': card.isBlank
              }"
              @click="onCardTap(card)"
            >
              <span v-if="selectionOrder(card.id) > 0" class="pv-order-badge">
                {{ selectionOrder(card.id) }}
              </span>

              <div style="padding-right: 1.5rem;">
                <template v-if="card.isBlank && blankTexts[card.id]">
                  {{ blankTexts[card.id] }}
                </template>
                <template v-else-if="card.isBlank">
                  ✏️ Wpisz własną odpowiedź...
                </template>
                <template v-else>
                  {{ card.text }}
                </template>
              </div>

              <div class="pv-card-foot">
                <span v-if="card.isBlank">
                  {{ blankTexts[card.id] ? 'Kliknij, by edytować' : 'Pusta karta' }}
                </span>
                <span v-else>{{ packLabel(card.pack) }}</span>
                <span v-if="card.spice === 'unhinged'">🌶️</span>
              </div>
            </button>
          </div>

          <div class="pv-bottom-cta">
            <div class="pv-bottom-cta-inner">
              <button
                type="button"
                class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
                :disabled="!canSubmitPlay"
                @click="onSubmitPlay"
              >
                {{ canSubmitPlay ? 'ZAGRAJ!' : ('Wybierz ' + requiredPick + ' ' + pluralPl(requiredPick, 'kartę', 'karty', 'kart')) }}
              </button>
            </div>
          </div>
        </template>
      </main>

      <!-- JUDGING -->
      <main
        v-else-if="room.phase === 'judging'"
        class="pv-body"
        :class="{ 'pv-body--sticky-bottom': isMeCzar && candidateSubId !== null }"
      >
        <section v-if="blackCard" class="pv-black-sticky" style="position:static;">
          <div class="pv-black-text">{{ blackCard.text }}</div>
          <div class="pv-black-meta">
            <span class="pv-pick-chip" :class="{ 'pv-pick-chip--multi': requiredPick > 1 }">
              PICK {{ requiredPick }}
            </span>
            <span style="color:#d4d4d8; font-weight:700;">
              Odkryte: {{ revealedCount }}/{{ submissions.length }}
            </span>
          </div>
        </section>

        <section
          v-if="isMeCzar || room.isHost"
          class="pv-panel"
          style="flex-direction:row; gap:0.55rem;"
        >
          <button
            type="button"
            class="pv-btn pv-btn--primary"
            style="flex:1;"
            :disabled="allRevealed"
            @click="sendCmd('reveal_next')"
          >
            Odkryj następną
          </button>
          <button
            type="button"
            class="pv-btn"
            style="flex:1;"
            :disabled="allRevealed"
            @click="sendCmd('reveal_all')"
          >
            Odkryj wszystkie
          </button>
        </section>

        <div
          style="text-align:center; font-size:0.9rem; font-weight:800; color:#d4d4d8;"
        >
          <template v-if="isDemocratic">
            🗳️ Dotknij najlepszą odpowiedź, aby oddać głos (bez własnej!).
          </template>
          <template v-else-if="isMeCzar">
            👑 Wybierz najśmieszniejszą odpowiedź i zatwierdź!
          </template>
          <template v-else>
            Car Kart właśnie ocenia odpowiedzi...
          </template>
        </div>

        <div class="pv-list" style="gap:0.65rem;">
          <template v-for="(sub, idx) in submissions" :key="sub.id">
            <div v-if="!sub.revealed" class="pv-sub-card pv-sub-card--hidden">
              <strong style="font-size:1.25rem; color:#fafafa;">#{{ idx + 1 }}</strong>
              <span style="font-size:0.8rem;">Jeszcze nieodkryta</span>
            </div>

            <button
              v-else
              type="button"
              class="pv-sub-card"
              :class="{
                'pv-sub-card--tappable': (isMeCzar && !isDemocratic) || (isDemocratic && !isMySubmission(sub)),
                'pv-sub-card--selected': (!isDemocratic && candidateSubId === sub.id) || (isDemocratic && myVoteId === sub.id),
                'pv-sub-card--mine': isDemocratic && isMySubmission(sub)
              }"
              :disabled="isDemocratic && isMySubmission(sub)"
              @click="onTapJudgeSubmission(sub)"
            >
              <div style="font-size:1.05rem; font-weight:800; line-height:1.3;">
                <div v-for="(card, cIdx) in (sub.cards || [])" :key="cIdx">
                  <span v-if="(sub.cards || []).length > 1" style="color:#71717a; font-size:0.82rem; margin-right:0.25rem;">{{ cIdx + 1 }}.</span>
                  {{ card.text }}
                </div>
              </div>

              <div class="pv-sub-foot">
                <span style="color:#52525b;">
                  <template v-if="isDemocratic && isMySubmission(sub)">Twoja karta</template>
                  <template v-else-if="isDemocratic && myVoteId === sub.id">✓ Twój głos</template>
                  <template v-else-if="isMeCzar && candidateSubId === sub.id">✓ Zaznaczona</template>
                  <template v-else>Odpowiedź #{{ idx + 1 }}</template>
                </span>
                <span v-if="isDemocratic" class="pv-vote-badge">
                  {{ sub.voteCount || 0 }} {{ pluralPl(sub.voteCount || 0, 'głos', 'głosy', 'głosów') }}
                </span>
              </div>
            </button>
          </template>
        </div>

        <div v-if="isMeCzar && candidateSubId !== null" class="pv-bottom-cta">
          <div class="pv-bottom-cta-inner">
            <button
              type="button"
              class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
              @click="onConfirmCzarWinner"
            >
              Ta wygrywa! 🏆
            </button>
          </div>
        </div>
      </main>

      <!-- ROUND RESULT -->
      <main v-else-if="room.phase === 'roundResult'" class="pv-body">
        <section class="pv-hero-box pv-hero-box--winner">
          <div style="font-size:2.4rem;">
            {{ room.roundWinner?.isRando ? '🤖' : '🏆' }}
          </div>
          <h2 class="pv-hero-title">
            <template v-if="room.roundWinner?.playerId && room.roundWinner.playerId === room.myPlayerId">
              Wygrywasz rundę!
            </template>
            <template v-else-if="room.roundWinner?.isRando">
              {{ room.roundWinner.playerName || 'Rando Cardrissian' }} zgarnia punkt!
            </template>
            <template v-else>
              Wygrywa {{ room.roundWinner?.playerName || 'Zwycięzca' }}!
            </template>
          </h2>
          <div
            v-if="room.roundWinner"
            style="margin-top:0.65rem; font-size:1rem; line-height:1.4; font-weight:700; background:rgba(9,9,11,0.62); padding:0.75rem; border-radius:12px;"
          >
            <template
              v-for="(part, idx) in formatComboParts(room.roundWinner.blackText || blackCard?.text || '', room.roundWinner.whiteTexts || [])"
              :key="idx"
            >
              <br v-if="part.isBreak" />
              <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
              <span v-else>{{ part.text }}</span>
            </template>
          </div>
        </section>

        <section class="pv-panel">
          <h3 class="pv-panel-title">Wyniki rundy</h3>
          <div class="pv-list">
            <div
              v-for="sub in submissions"
              :key="sub.id"
              class="pv-sub-card"
              :class="{ 'pv-sub-card--winner': sub.isWinner || sub.id === room.roundWinner?.submissionId }"
              style="padding:0.75rem 0.85rem;"
            >
              <div style="font-weight:800; font-size:0.94rem;">
                <span v-for="(c, i) in (sub.cards || [])" :key="i">
                  <span v-if="i > 0"> • </span>{{ c.text }}
                </span>
              </div>
              <div class="pv-sub-foot">
                <span>
                  {{ (sub.isWinner || sub.id === room.roundWinner?.submissionId) ? '👑 ' : '' }}{{ sub.playerName || 'Nieznany' }}
                </span>
                <span v-if="isDemocratic" class="pv-vote-badge">
                  {{ sub.voteCount || 0 }} {{ pluralPl(sub.voteCount || 0, 'głos', 'głosy', 'głosów') }}
                </span>
              </div>
            </div>
          </div>
        </section>

        <section class="pv-panel">
          <h3 class="pv-panel-title">Ranking</h3>
          <div class="pv-list">
            <div
              v-for="(p, idx) in sortedScoreboard"
              :key="p.id"
              class="pv-list-row"
              :class="{ 'pv-list-row--me': p.id === room.myPlayerId }"
            >
              <div class="pv-list-meta">
                <span style="width:20px; color:#a1a1aa;">{{ idx + 1 }}.</span>
                <span class="pv-ellipsis">{{ p.name }}</span>
                <span v-if="p.isBot" class="pv-mini-badge pv-mini-badge--bot">Bot</span>
              </div>
              <strong style="color:#facc15;">{{ p.score || 0 }} pkt</strong>
            </div>
          </div>
        </section>

        <button
          v-if="room.isHost"
          type="button"
          class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
          @click="sendCmd('next_round')"
        >
          Następna runda →
        </button>
      </main>

      <!-- GAME OVER -->
      <main v-else-if="room.phase === 'gameOver'" class="pv-body">
        <section class="pv-hero-box pv-hero-box--winner">
          <div style="font-size:2.8rem;">
            {{ room.gameWinner?.isRando ? '🤖' : '🏆' }}
          </div>
          <h2 class="pv-hero-title">
            <template v-if="room.gameWinner?.playerId && room.gameWinner.playerId === room.myPlayerId">
              Gratulacje, wygrywasz całą grę!
            </template>
            <template v-else>
              Wygrywa {{ room.gameWinner?.playerName || sortedScoreboard[0]?.name || 'Zwycięzca' }}!
            </template>
          </h2>
          <p style="margin:0; color:#fde68a; font-weight:800;">
            {{ room.gameWinner?.score ?? sortedScoreboard[0]?.score ?? 0 }} pkt
          </p>
        </section>

        <section class="pv-panel">
          <h3 class="pv-panel-title">Końcowa tabela</h3>
          <div class="pv-list">
            <div
              v-for="(p, idx) in sortedScoreboard"
              :key="p.id"
              class="pv-list-row"
              :class="{ 'pv-list-row--me': p.id === room.myPlayerId }"
            >
              <div class="pv-list-meta">
                <span>{{ idx === 0 ? '🥇' : (idx === 1 ? '🥈' : (idx === 2 ? '🥉' : (idx + 1) + '.')) }}</span>
                <span class="pv-ellipsis">{{ p.name }}</span>
                <span v-if="p.isBot" class="pv-mini-badge pv-mini-badge--bot">Bot</span>
              </div>
              <strong style="color:#facc15;">{{ p.score || 0 }} pkt</strong>
            </div>
          </div>
        </section>

        <section v-if="roundHistory.length > 0" class="pv-panel">
          <h3 class="pv-panel-title">Hall of Fame ({{ roundHistory.length }})</h3>
          <div class="pv-list">
            <div v-for="item in roundHistory" :key="item.roundNumber" class="pv-list-row" style="flex-direction:column; align-items:flex-start; gap:0.35rem;">
              <div style="width:100%; display:flex; justify-content:space-between; font-size:0.75rem; color:#a1a1aa;">
                <span>Runda {{ item.roundNumber }}</span>
                <span style="color:#fde047;">{{ item.isRando ? '🤖 ' : '🏆 ' }}{{ item.winnerName }}</span>
              </div>
              <div style="font-size:0.88rem; line-height:1.38; font-weight:600; color:#f4f4f5;">
                <template
                  v-for="(part, idx) in formatComboParts(item.blackText, item.whiteTexts || [])"
                  :key="idx"
                >
                  <br v-if="part.isBreak" />
                  <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
                  <span v-else>{{ part.text }}</span>
                </template>
              </div>
            </div>
          </div>
        </section>

        <div style="display:flex; flex-direction:column; gap:0.6rem;">
          <button
            v-if="room.isHost"
            type="button"
            class="pv-btn pv-btn--primary pv-btn--xl pv-btn--full"
            @click="sendCmd('restart_game')"
          >
            Zagraj jeszcze raz
          </button>
          <button
            v-if="!embedded"
            type="button"
            class="pv-btn pv-btn--full"
            @click="navigate('/')"
          >
            Wróć do menu
          </button>
        </div>
      </main>

      <!-- Blank Card Custom Text Modal -->
      <div
        v-if="blankModalCard"
        class="pv-modal-backdrop"
        @click.self="blankModalCardId = null"
      >
        <div class="pv-modal" role="dialog" aria-modal="true" aria-label="Własna karta">
          <div class="pv-modal-head">
            <h3 class="pv-modal-title">✏️ Własna karta</h3>
            <button type="button" class="pv-btn pv-btn--sm" @click="blankModalCardId = null">✕</button>
          </div>

          <div v-if="blackCard" class="pv-blank-preview">
            <template v-for="(part, idx) in blankModalPreviewParts" :key="idx">
              <br v-if="part.isBreak" />
              <strong v-else-if="part.isFill" class="fill-highlight">{{ part.text }}</strong>
              <span v-else-if="part.isPending" class="fill-pending">{{ part.text }}</span>
              <span v-else>{{ part.text }}</span>
            </template>
          </div>

          <textarea
            v-model="blankDraft"
            class="pv-textarea"
            maxlength="140"
            placeholder="Wpisz najbardziej absurdalną odpowiedź..."
          ></textarea>
          <div style="text-align:right; font-size:0.78rem; color:#a1a1aa; font-weight:700;">
            {{ blankDraft.length }} / 140
          </div>

          <div class="pv-modal-actions">
            <button
              v-if="selectionOrder(blankModalCard.id) > 0"
              type="button"
              class="pv-btn pv-btn--danger"
              @click="removeBlankFromSelection"
            >
              Odznacz
            </button>
            <button
              type="button"
              class="pv-btn"
              style="flex:1;"
              @click="blankModalCardId = null"
            >
              Anuluj
            </button>
            <button
              type="button"
              class="pv-btn pv-btn--primary"
              style="flex:1.4;"
              :disabled="!blankDraft.trim()"
              @click="saveBlankCard"
            >
              Zapisz kartę
            </button>
          </div>
        </div>
      </div>

      <!-- QR Share Modal -->
      <div
        v-if="!embedded && qrModalOpen"
        class="pv-modal-backdrop"
        @click.self="qrModalOpen = false"
      >
        <div class="pv-modal" style="text-align:center;" role="dialog" aria-modal="true" aria-label="Kod QR pokoju">
          <div class="pv-modal-head">
            <h3 class="pv-modal-title">Dołącz do {{ upperCode }}</h3>
            <button type="button" class="pv-btn pv-btn--sm" @click="qrModalOpen = false">✕</button>
          </div>
          <div class="pv-qr-box">
            <img :src="qrUrl" :alt="'Kod QR pokoju ' + upperCode" class="pv-qr-img" />
          </div>
          <div style="font-family:ui-monospace,monospace; font-size:0.8rem; color:#d4d4d8; word-break:break-all;">
            {{ joinUrl }}
          </div>
          <div class="pv-modal-actions">
            <button type="button" class="pv-btn pv-btn--primary" style="flex:1;" @click="copyJoinLink">
              Kopiuj link
            </button>
            <button type="button" class="pv-btn" @click="navigate('/')">
              Wyjdź
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
};
