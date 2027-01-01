import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { store, navigate, refreshNetwork, addToast, toggleSoundMute } from '../store.js';
import {
  partyStore,
  loadPartySession,
  savePartySession,
  connectPartyWs,
  disconnectPartyWs,
  sendPartyCmd,
  sendGameAction,
  sendSoundboard,
} from './partyStore.js';
import { SOUNDBOARD_ITEMS, playSfx } from './partySound.js';
import FibbageTv from './tv/FibbageTv.js';
import RoastTv from './tv/RoastTv.js';
import DrawTv from './tv/DrawTv.js';
import SpectrumTv from './tv/SpectrumTv.js';
import RatTv from './tv/RatTv.js';
import CurveTv from './tv/CurveTv.js';

const STYLE_ID = 'party-host-view-styles';
const ROULETTE_DURATION_MS = 2600;

const TV_COMPONENT_NAMES = {
  fibbage: 'FibbageTv',
  roast: 'RoastTv',
  draw: 'DrawTv',
  spectrum: 'SpectrumTv',
  rat: 'RatTv',
  curve: 'CurveTv',
};

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .phv-brand-btn {
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 1.18rem;
      font-weight: 900;
      letter-spacing: -0.02em;
      color: var(--p-ink);
    }

    .phv-brand-text {
      background: linear-gradient(90deg, #ec4899 0%, #facc15 52%, #06b6d4 100%);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }

    .phv-active-game-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
      font-size: 0.9rem;
      font-weight: 800;
      color: var(--p-ink);
    }

    .phv-conn-dot {
      width: 9px;
      height: 9px;
      border-radius: 999px;
      display: inline-block;
      background: #ef4444;
      flex-shrink: 0;
    }

    .phv-conn-dot.is-online { background: #84cc16; box-shadow: 0 0 8px rgba(132, 204, 22, 0.7); }
    .phv-conn-dot.is-reconnecting { background: #facc15; animation: phvPulse 0.9s ease-in-out infinite alternate; }

    @keyframes phvPulse {
      from { opacity: 0.45; }
      to { opacity: 1; }
    }

    .phv-rx-emoji { font-size: 1.45rem; line-height: 1; }
    .phv-rx-label { font-size: 0.9rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--p-ink); }
    .phv-rx-sender { font-size: 0.78rem; font-weight: 700; color: var(--p-muted); padding-left: 4px; border-left: 1px solid rgba(255,255,255,0.2); }

    .phv-auth-card {
      max-width: 560px;
      width: 100%;
      margin: auto;
      padding: 32px;
      border-radius: 26px;
      background: var(--p-surface);
      border: 2px solid rgba(236, 72, 153, 0.35);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.58);
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .phv-auth-title {
      margin: 0;
      font-size: clamp(1.45rem, 2.5vw, 2rem);
      font-weight: 900;
    }

    .phv-auth-desc {
      margin: 0;
      color: var(--p-muted);
      line-height: 1.5;
      font-size: 0.98rem;
    }

    .phv-auth-actions {
      display: flex;
      justify-content: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-top: 6px;
    }

    .phv-net-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .phv-net-label {
      font-size: 0.76rem;
      font-weight: 800;
      letter-spacing: 0.07em;
      text-transform: uppercase;
      color: var(--p-muted);
    }

    .phv-net-select {
      width: 100%;
      padding: 9px 11px;
      border-radius: 12px;
      background: rgba(10, 12, 20, 0.9);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: var(--p-ink);
      font-size: 0.86rem;
      font-weight: 700;
      font-family: var(--font-mono);
    }

    .phv-net-warn {
      padding: 8px 10px;
      border-radius: 10px;
      background: rgba(245, 158, 11, 0.14);
      border: 1px solid rgba(245, 158, 11, 0.45);
      color: #fde68a;
      font-size: 0.78rem;
      line-height: 1.35;
    }

    .phv-join-hint {
      text-align: center;
      font-size: 0.9rem;
      font-weight: 800;
      color: var(--p-ink);
      margin-top: -6px;
    }

    .phv-join-url-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 7px 10px;
      border-radius: 12px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.1);
    }

    .phv-join-url-text {
      font-family: var(--font-mono);
      font-size: 0.76rem;
      color: #67e8f9;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }

    .phv-players-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.84rem;
      font-weight: 900;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--p-muted);
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }

    .phv-player-main {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }

    .phv-player-meta {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .phv-player-name {
      font-weight: 900;
      font-size: 0.96rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .phv-player-sub {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.76rem;
      color: var(--p-muted);
      font-weight: 700;
      flex-wrap: wrap;
    }

    .phv-status-online { color: #a3e635; }
    .phv-status-offline { color: #f87171; }
    .phv-meta-pts { color: var(--p-gold); font-family: var(--font-mono); }

    .phv-kick-btn {
      width: 28px;
      height: 28px;
      border-radius: 9px;
      border: 1px solid rgba(239, 68, 68, 0.35);
      background: rgba(239, 68, 68, 0.14);
      color: #fca5a5;
      font-size: 1rem;
      font-weight: 900;
      line-height: 1;
      cursor: pointer;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .phv-kick-btn:hover {
      background: rgba(239, 68, 68, 0.35);
      color: #fff;
    }

    .phv-players-empty {
      padding: 16px 12px;
      border-radius: 14px;
      border: 1px dashed rgba(255, 255, 255, 0.16);
      text-align: center;
      color: var(--p-muted);
      font-size: 0.86rem;
      line-height: 1.4;
    }

    .phv-lobby-main {
      display: flex;
      flex-direction: column;
      min-width: 0;
      justify-content: space-between;
    }

    .phv-card-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    .phv-played-chip {
      padding: 4px 8px;
      border-radius: 999px;
      font-size: 0.68rem;
      font-weight: 900;
      letter-spacing: 0.06em;
      background: rgba(132, 204, 22, 0.16);
      border: 1px solid rgba(132, 204, 22, 0.45);
      color: #bef264;
    }

    .phv-card-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }

    .phv-meta-pill {
      padding: 3px 9px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 700;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: var(--p-ink);
    }

    .phv-meta-pill.is-warn {
      background: rgba(245, 158, 11, 0.16);
      border-color: rgba(245, 158, 11, 0.5);
      color: #fde68a;
    }

    .phv-mode-row {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .phv-mode-pills {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px;
    }

    .phv-mode-btn {
      padding: 7px 8px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.05);
      border: 1.5px solid rgba(255, 255, 255, 0.14);
      color: var(--p-ink);
      font-size: 0.74rem;
      font-weight: 800;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .phv-mode-btn.is-active {
      background: rgba(168, 85, 247, 0.24);
      border-color: var(--card-accent, #a855f7);
      color: #fff;
    }

    .phv-card-footer {
      display: flex;
      flex-direction: column;
      gap: 7px;
      margin-top: auto;
    }

    .phv-card-warn {
      font-size: 0.75rem;
      font-weight: 700;
      color: #fcd34d;
      text-align: center;
    }

    .phv-start-btn {
      width: 100%;
      padding: 12px 14px;
      border-radius: 14px;
      font-size: 0.96rem;
      font-weight: 900;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      cursor: pointer;
      border: none;
      color: #090a10;
      background: var(--card-accent, #ec4899);
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
      transition: transform 0.12s ease, filter 0.12s ease;
    }

    .phv-start-btn:hover:not(:disabled) {
      filter: brightness(1.08);
      transform: translateY(-1px);
    }

    .phv-start-btn:disabled {
      opacity: 0.38;
      cursor: not-allowed;
      filter: grayscale(0.4);
    }

    .phv-roulette-cta {
      padding: 15px 26px;
      border-radius: 16px;
      font-size: 1.08rem;
      font-weight: 900;
      letter-spacing: 0.02em;
      cursor: pointer;
      white-space: nowrap;
    }

    .phv-sb-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
      flex: 1;
      min-width: 260px;
    }

    .phv-sb-label {
      font-size: 0.7rem;
      font-weight: 900;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--p-muted);
    }

    .sb-btn.is-active {
      background: rgba(236, 72, 153, 0.38);
      border-color: var(--p-pink);
      transform: scale(1.05);
    }

    .phv-roulette-title {
      margin: 0;
      font-size: 1.35rem;
      font-weight: 900;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--p-gold);
    }

    .phv-roulette-slot {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      min-height: 170px;
      transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }

    .phv-roulette-slot.is-landed {
      border-color: var(--p-gold);
      box-shadow: 0 0 38px rgba(250, 204, 21, 0.35);
      animation: phvLandPop 0.45s cubic-bezier(0.2, 1.35, 0.35, 1) both;
    }

    @keyframes phvLandPop {
      0% { transform: scale(0.9); }
      100% { transform: scale(1); }
    }

    .phv-roulette-icon { font-size: 3.4rem; line-height: 1; }
    .phv-roulette-name { font-size: clamp(1.8rem, 4vw, 2.7rem); font-weight: 900; line-height: 1.08; }
    .phv-roulette-tagline { font-size: 0.96rem; font-weight: 700; color: var(--p-muted); max-width: 440px; }

    .phv-roulette-actions {
      display: flex;
      justify-content: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .phv-post-stage {
      justify-content: space-between;
      gap: 20px;
    }

    .phv-post-hero {
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px 10px 4px;
    }

    .phv-post-kicker {
      font-size: 0.86rem;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--p-cyan);
    }

    .phv-post-title {
      margin: 0;
      font-size: clamp(1.9rem, 3.8vw, 3rem);
      font-weight: 900;
    }

    .phv-post-winner {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 800;
      color: var(--p-gold);
    }

    .phv-podium-rank {
      font-size: 2rem;
      font-weight: 900;
      line-height: 1;
    }

    .phv-podium-avatar {
      width: 58px;
      height: 58px;
      border-radius: 18px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 2rem;
      margin: 4px auto;
    }

    .phv-podium-name {
      font-size: 1.25rem;
      font-weight: 900;
    }

    .phv-podium-score {
      font-family: var(--font-mono);
      font-size: 1.5rem;
      font-weight: 900;
      color: #67e8f9;
    }

    .phv-podium-meta {
      display: flex;
      justify-content: center;
      gap: 8px;
      flex-wrap: wrap;
      font-size: 0.86rem;
      font-weight: 800;
    }

    .phv-meta-delta {
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(132, 204, 22, 0.2);
      border: 1px solid rgba(132, 204, 22, 0.5);
      color: #bef264;
      font-family: var(--font-mono);
    }

    .phv-meta-total {
      padding: 3px 10px;
      border-radius: 999px;
      background: rgba(250, 204, 21, 0.16);
      border: 1px solid rgba(250, 204, 21, 0.45);
      color: var(--p-gold);
      font-family: var(--font-mono);
    }

    .phv-section-title {
      margin: 0 0 8px;
      font-size: 0.84rem;
      font-weight: 900;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: var(--p-pink);
    }

    .phv-award-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 4px;
    }

    .phv-award-icon { font-size: 1.7rem; line-height: 1; }
    .phv-award-title { font-weight: 900; font-size: 1.02rem; }
    .phv-award-player { font-size: 0.88rem; font-weight: 800; color: var(--p-gold); }
    .phv-award-sub { font-size: 0.82rem; color: var(--p-muted); line-height: 1.35; }

    .phv-post-actions {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
      flex-wrap: wrap;
      padding-top: 8px;
    }

    .phv-post-actions .btn {
      padding: 14px 24px;
      border-radius: 16px;
      font-size: 1rem;
      font-weight: 900;
    }

    @media (max-width: 1080px) {
      .party-lobby-grid {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

export default {
  name: 'PartyHostView',
  components: {
    FibbageTv,
    RoastTv,
    DrawTv,
    SpectrumTv,
    RatTv,
    CurveTv,
  },
  props: {
    code: String,
  },
  setup(props) {
    ensureStyles();

    const normalizedCode = computed(() => String(props.code || '').trim().toUpperCase());
    const missingHostSession = ref(false);
    const creatingNewRoom = ref(false);
    const selectedIp = ref('');
    const selectedModes = reactive({});
    const copiedLink = ref(false);
    let copyTimer = null;

    // Soundboard visual pulse
    const activeSoundId = ref('');
    let soundFlashTimer = null;

    // Roulette state
    const lastHandledSpinId = ref('');
    const rouletteVisible = ref(false);
    const rouletteSpinning = ref(false);
    const rouletteDisplayItem = ref(null);
    let rouletteTimer = null;

    const hub = computed(() => partyStore.hub);
    const game = computed(() => partyStore.game);
    const phase = computed(() => hub.value?.phase || 'lobby');
    const players = computed(() => (Array.isArray(hub.value?.players) ? hub.value.players : []));
    const catalog = computed(() => (Array.isArray(hub.value?.catalog) ? hub.value.catalog : []));
    const postGame = computed(() => hub.value?.postGame || null);
    const activeGameId = computed(() => hub.value?.activeGameId || '');
    const activeGameName = computed(() => hub.value?.activeGameName || '');
    const activeTvComponent = computed(() => TV_COMPONENT_NAMES[activeGameId.value] || null);

    const playedGameIds = computed(() => {
      const list = Array.isArray(hub.value?.gamesPlayedHistory) ? hub.value.gamesPlayedHistory : [];
      return new Set(list.map((h) => String(h.gameId || '').toLowerCase()));
    });

    const connDotClass = computed(() => {
      if (partyStore.connected) return 'is-online';
      if (partyStore.reconnecting) return 'is-reconnecting';
      return 'is-offline';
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

    function syncDefaultIp() {
      if (selectedIp.value && networkInterfaces.value.some((i) => i.ip === selectedIp.value)) {
        return;
      }
      const preferred = networkInterfaces.value.find((i) => i.isPreferred);
      selectedIp.value =
        preferred?.ip || store.network?.defaultIp || networkInterfaces.value[0]?.ip || '';
    }

    const activeInterface = computed(() =>
      networkInterfaces.value.find((i) => i.ip === selectedIp.value) || null,
    );

    const activeIp = computed(() => {
      if (selectedIp.value) return selectedIp.value;
      if (store.network?.defaultIp) return store.network.defaultIp;
      const preferred = networkInterfaces.value.find((i) => i.isPreferred);
      if (preferred?.ip) return preferred.ip;
      if (networkInterfaces.value[0]?.ip) return networkInterfaces.value[0].ip;
      return typeof window !== 'undefined' ? window.location.hostname : 'localhost';
    });

    const selectedBaseUrl = computed(() => {
      if (activeInterface.value?.url) {
        return String(activeInterface.value.url).replace(/\/+$/, '');
      }
      const rawIp = String(activeIp.value || '').trim();
      if (rawIp) {
        const host = rawIp.includes(':') && !rawIp.startsWith('[') ? `[${rawIp}]` : rawIp;
        const proto = typeof window !== 'undefined' && window.location.protocol === 'https:' ? 'https:' : 'http:';
        return `${proto}//${host}:${networkPort.value}`;
      }
      return typeof window !== 'undefined' ? window.location.origin : '';
    });

    const joinUrl = computed(() => `${selectedBaseUrl.value}/party/join/${normalizedCode.value}`);
    const qrUrl = computed(() => `/api/qr?text=${encodeURIComponent(joinUrl.value)}`);

    const ipWarning = computed(() => {
      const ip = String(activeIp.value || '');
      if (ip.startsWith('127.')) {
        return 'Wybrano localhost (127.x.x.x) — telefony w Wi-Fi nie otworzą tego linku. Zmień interfejs powyżej.';
      }
      if (ip.startsWith('172.17.') || ip.startsWith('172.18.') || ip.startsWith('172.19.')) {
        return 'Wygląda jak sieć Dockera. Jeśli telefony nie łączą się, przełącz na kartę Wi-Fi / LAN.';
      }
      return '';
    });

    function resolveHostSession() {
      const target = normalizedCode.value;
      if (!target) return null;

      const mem = partyStore.session;
      if (
        mem &&
        mem.role === 'host' &&
        mem.token &&
        String(mem.roomCode || '').toUpperCase() === target
      ) {
        return mem;
      }

      const loaded = loadPartySession();
      if (
        loaded &&
        loaded.role === 'host' &&
        loaded.token &&
        String(loaded.roomCode || '').toUpperCase() === target
      ) {
        return loaded;
      }

      return null;
    }

    function ensureModesInitialized(items) {
      for (const item of items) {
        if (
          item &&
          Array.isArray(item.modeOptions) &&
          item.modeOptions.length > 0 &&
          !selectedModes[item.id]
        ) {
          selectedModes[item.id] = item.modeOptions[0].value;
        }
      }
    }

    function getSelectedMode(item) {
      if (!item || !Array.isArray(item.modeOptions) || item.modeOptions.length === 0) {
        return '';
      }
      return selectedModes[item.id] || item.modeOptions[0].value;
    }

    function setSelectedMode(gameId, modeValue) {
      selectedModes[gameId] = modeValue;
      playSfx('click');
    }

    function buildConfigForGame(gameId) {
      const item = catalog.value.find((c) => c.id === gameId);
      const config = {};
      if (item && Array.isArray(item.modeOptions) && item.modeOptions.length > 0) {
        const picked = selectedModes[gameId] || item.modeOptions[0].value;
        if (picked) config.mode = picked;
      }
      return config;
    }

    function minPlayersFor(item) {
      return Math.max(1, Number(item?.minPlayers || 2));
    }

    function canStartGame(item) {
      return players.value.length >= minPlayersFor(item);
    }

    function startTooltip(item) {
      const minP = minPlayersFor(item);
      if (players.value.length < minP) {
        if (item?.id === 'rat') {
          return `Szczur w Pokoju wymaga min. ${minP} graczy (obecnie: ${players.value.length}).`;
        }
        return `Wymaga min. ${minP} graczy (obecnie: ${players.value.length}).`;
      }
      return `Uruchom ${item.name}`;
    }

    function startGame(item) {
      if (!item || !canStartGame(item)) {
        addToast(startTooltip(item), 'warning', 3200);
        return;
      }
      playSfx('click');
      closeRoulette();
      sendPartyCmd('start_game', {
        gameId: item.id,
        config: buildConfigForGame(item.id),
      });
    }

    function kickPlayer(player) {
      if (!player || !player.id) return;
      playSfx('click');
      sendPartyCmd('kick_player', { playerId: player.id });
    }

    function spinRoulette() {
      playSfx('click');
      sendPartyCmd('spin_roulette', {});
    }

    function triggerSoundboard(item) {
      if (!item || !item.id) return;
      const sent = sendSoundboard(item.id);
      if (!sent) {
        playSfx(item.id);
      }
      flashSound(item.id);
    }

    function flashSound(soundId) {
      activeSoundId.value = soundId;
      if (soundFlashTimer !== null) window.clearTimeout(soundFlashTimer);
      soundFlashTimer = window.setTimeout(() => {
        activeSoundId.value = '';
      }, 420);
    }

    function skipOrNext() {
      playSfx('click');
      const gPhase = String(game.value?.phase || '').toLowerCase();
      if (gPhase === 'reveal' || (activeGameId.value === 'draw' && gPhase === 'showcase')) {
        sendGameAction('next', {});
      } else {
        sendGameAction('skip_timer', {});
      }
    }

    function returnToHub() {
      playSfx('click');
      closeRoulette();
      sendPartyCmd('return_to_hub', {});
    }

    function rematchGame() {
      playSfx('click');
      closeRoulette();
      sendPartyCmd('rematch', {});
    }

    function goHome() {
      disconnectPartyWs();
      navigate('/');
    }

    async function createNewPartyRoom() {
      if (creatingNewRoom.value) return;
      creatingNewRoom.value = true;
      try {
        const res = await fetch('/api/party/rooms', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostName: 'TV' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.roomCode || !data.hostToken) {
          addToast(data.error || 'Nie udało się założyć nowego pokoju Party.', 'error');
          return;
        }
        savePartySession({
          roomCode: String(data.roomCode).toUpperCase(),
          token: data.hostToken,
          role: 'host',
          playerName: 'TV',
          avatar: '📺',
          color: '#facc15',
        });
        addToast(`PATOPACK ${data.roomCode} gotowy! Skanujcie QR.`, 'success');
        navigate(`/party/host/${data.roomCode}`);
      } catch {
        addToast('Błąd połączenia z lokalnym serwerem.', 'error');
      } finally {
        creatingNewRoom.value = false;
      }
    }

    async function copyJoinLink() {
      const text = joinUrl.value;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
        }
        copiedLink.value = true;
        addToast('Skopiowano link dołączenia!', 'success', 2200);
        if (copyTimer !== null) window.clearTimeout(copyTimer);
        copyTimer = window.setTimeout(() => {
          copiedLink.value = false;
        }, 1800);
      } catch {
        addToast('Nie udało się skopiować linku.', 'warning', 2600);
      }
    }

    // Roulette logic
    function clearRouletteTimer() {
      if (rouletteTimer !== null) {
        window.clearTimeout(rouletteTimer);
        rouletteTimer = null;
      }
    }

    function closeRoulette() {
      clearRouletteTimer();
      rouletteVisible.value = false;
      rouletteSpinning.value = false;
    }

    const rouletteData = computed(() => hub.value?.roulette || null);
    const rouletteTargetItem = computed(() => {
      const r = rouletteData.value;
      if (!r) return null;
      const found = catalog.value.find((c) => c.id === r.targetGameId);
      if (found) return found;
      return {
        id: r.targetGameId,
        name: r.targetGameName || r.targetGameId,
        icon: '🎲',
        badge: 'RULETKA',
        tagline: 'Wylosowano przez Koło Chaosu!',
        accent: '#facc15',
        minPlayers: r.targetGameId === 'rat' ? 3 : 2,
      };
    });

    const canStartRouletteTarget = computed(() => {
      if (!rouletteTargetItem.value) return false;
      return canStartGame(rouletteTargetItem.value);
    });

    function runRouletteAnimation(roulette) {
      clearRouletteTimer();
      const items = catalog.value;
      const target =
        items.find((c) => c.id === roulette.targetGameId) || {
          id: roulette.targetGameId,
          name: roulette.targetGameName || roulette.targetGameId,
          icon: '🎲',
          badge: 'RULETKA',
          tagline: 'Wylosowano przez Koło Chaosu!',
          accent: '#facc15',
          minPlayers: roulette.targetGameId === 'rat' ? 3 : 2,
        };

      rouletteVisible.value = true;

      if (items.length === 0) {
        rouletteDisplayItem.value = target;
        rouletteSpinning.value = false;
        playSfx('fanfare');
        return;
      }

      rouletteSpinning.value = true;
      const startedAt = Date.now();
      let lastIdx = -1;

      const step = () => {
        const elapsed = Date.now() - startedAt;
        if (elapsed >= ROULETTE_DURATION_MS) {
          rouletteDisplayItem.value = target;
          rouletteSpinning.value = false;
          rouletteTimer = null;
          playSfx('fanfare');
          return;
        }

        let idx = Math.floor(Math.random() * items.length);
        if (items.length > 1 && idx === lastIdx) {
          idx = (idx + 1) % items.length;
        }
        lastIdx = idx;
        rouletteDisplayItem.value = items[idx];
        playSfx('rouletteTick');

        const progress = Math.min(1, elapsed / ROULETTE_DURATION_MS);
        const delay = Math.round(62 + Math.pow(progress, 2.2) * 230);
        rouletteTimer = window.setTimeout(step, delay);
      };

      step();
    }

    function startRouletteGame() {
      const target = rouletteTargetItem.value;
      if (!target || !canStartGame(target)) {
        addToast(startTooltip(target), 'warning', 3200);
        return;
      }
      startGame(target);
    }

    function rankMedal(rank) {
      const r = Number(rank || 0);
      if (r === 1) return '🥇';
      if (r === 2) return '🥈';
      if (r === 3) return '🥉';
      return `#${r}`;
    }

    function formatMetaDelta(delta) {
      const n = Number(delta || 0);
      return n >= 0 ? `+${n} pkt` : `${n} pkt`;
    }

    watch(
      () => store.network,
      () => syncDefaultIp(),
      { immediate: true },
    );

    watch(
      catalog,
      (items) => {
        if (items.length > 0) ensureModesInitialized(items);
      },
      { immediate: true },
    );

    watch(
      () => hub.value?.roulette?.spinId || '',
      (spinId) => {
        if (!spinId) {
          return;
        }
        if (spinId !== lastHandledSpinId.value) {
          lastHandledSpinId.value = spinId;
          if (hub.value?.roulette) {
            runRouletteAnimation(hub.value.roulette);
          }
        }
      },
      { immediate: true },
    );

    watch(phase, (nextPhase) => {
      if (nextPhase === 'inGame') {
        closeRoulette();
      }
    });

    watch(
      () => partyStore.lastSound?.at,
      () => {
        if (partyStore.lastSound?.sound) {
          flashSound(partyStore.lastSound.sound);
        }
      },
    );

    onMounted(() => {
      refreshNetwork();
      syncDefaultIp();

      const session = resolveHostSession();
      if (!session) {
        missingHostSession.value = true;
        return;
      }

      missingHostSession.value = false;
      connectPartyWs({
        roomCode: normalizedCode.value,
        role: 'host',
        token: session.token,
      });
    });

    onBeforeUnmount(() => {
      clearRouletteTimer();
      if (soundFlashTimer !== null) window.clearTimeout(soundFlashTimer);
      if (copyTimer !== null) window.clearTimeout(copyTimer);
      disconnectPartyWs();
    });

    return {
      store,
      partyStore,
      SOUNDBOARD_ITEMS,
      normalizedCode,
      missingHostSession,
      creatingNewRoom,
      selectedIp,
      networkInterfaces,
      joinUrl,
      qrUrl,
      ipWarning,
      copiedLink,
      activeSoundId,
      hub,
      game,
      phase,
      players,
      catalog,
      postGame,
      activeGameId,
      activeGameName,
      activeTvComponent,
      playedGameIds,
      connDotClass,
      rouletteVisible,
      rouletteSpinning,
      rouletteDisplayItem,
      rouletteData,
      rouletteTargetItem,
      canStartRouletteTarget,
      getSelectedMode,
      setSelectedMode,
      canStartGame,
      startTooltip,
      startGame,
      kickPlayer,
      spinRoulette,
      triggerSoundboard,
      skipOrNext,
      returnToHub,
      rematchGame,
      goHome,
      createNewPartyRoom,
      copyJoinLink,
      closeRoulette,
      startRouletteGame,
      rankMedal,
      formatMetaDelta,
      toggleSoundMute,
    };
  },
  template: `
    <div class="party-host-shell">
      <!-- Floating Reaction Bomb Overlay (every phase!) -->
      <div class="reaction-overlay" aria-hidden="true">
        <div
          v-for="rx in partyStore.reactions"
          :key="rx.id"
          class="reaction-bomb"
          :style="{
            left: rx.x + '%',
            '--rx-color': rx.color || '#ec4899',
            '--rx-drift': (rx.drift || 0) + 'px',
          }"
        >
          <span class="phv-rx-emoji">{{ rx.emoji }}</span>
          <span v-if="rx.label" class="phv-rx-label">{{ rx.label }}</span>
          <span v-if="rx.senderName" class="phv-rx-sender">{{ rx.senderName }}</span>
        </div>
      </div>

      <!-- Minimal TV Topbar -->
      <header class="party-tv-topbar">
        <div class="party-tv-topbar-left">
          <button type="button" class="phv-brand-btn" @click="goHome" title="Powrót na stronę główną">
            <span aria-hidden="true">📺</span>
            <span class="phv-brand-text">PATOPACK 2027</span>
          </button>

          <span class="party-room-pill" :title="'Kod pokoju: ' + normalizedCode">
            {{ normalizedCode }}
          </span>

          <span v-if="activeGameName && phase !== 'lobby'" class="phv-active-game-pill">
            {{ activeGameName }}
          </span>

          <span
            v-if="!missingHostSession"
            class="phv-conn-dot"
            :class="connDotClass"
            :title="partyStore.connected ? 'Połączono z serwerem' : (partyStore.reconnecting ? 'Ponowne łączenie…' : 'Brak połączenia')"
            aria-hidden="true"
          ></span>
        </div>

        <div class="party-tv-topbar-right">
          <button
            type="button"
            class="btn btn-ghost btn-icon"
            @click="toggleSoundMute"
            :title="store.soundMuted ? 'Włącz dźwięk TV' : 'Wycisz dźwięk TV'"
            :aria-label="store.soundMuted ? 'Włącz dźwięk TV' : 'Wycisz dźwięk TV'"
          >
            {{ store.soundMuted ? '🔇' : '🔊' }}
          </button>

          <template v-if="!missingHostSession && hub && phase === 'inGame'">
            <button
              type="button"
              class="btn btn-cyan btn-sm"
              @click="skipOrNext"
              title="Pomiń odliczanie lub przejdź do następnego kroku"
            >
              Pomiń / Dalej ⏭
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="returnToHub"
              title="Zakończ grę i wróć do Hubu"
            >
              Wróć do Hubu
            </button>
          </template>

          <button
            v-else
            type="button"
            class="btn btn-secondary btn-sm"
            @click="goHome"
            title="Powrót do Kart / Strony głównej"
          >
            ← Karty / Start
          </button>
        </div>
      </header>

      <!-- Missing Host Token State -->
      <div v-if="missingHostSession" class="phv-auth-card">
        <div style="font-size: 3rem; line-height: 1;">🔒</div>
        <h1 class="phv-auth-title">Brak tokena hosta dla pokoju {{ normalizedCode }}</h1>
        <p class="phv-auth-desc">
          Ten ekran jest przeznaczony wyłącznie dla telewizora/PC, który założył pokój.
          Wróć na stronę główną lub jednym kliknięciem otwórz nowy pokój Party.
        </p>
        <div class="phv-auth-actions">
          <button type="button" class="btn btn-secondary" @click="goHome">
            ← Strona główna
          </button>
          <button
            type="button"
            class="btn btn-neon"
            :disabled="creatingNewRoom"
            @click="createNewPartyRoom"
          >
            {{ creatingNewRoom ? 'Zakładanie pokoju…' : '📺 Załóż nowy pokój' }}
          </button>
        </div>
      </div>

      <!-- Loading / Connection Error State -->
      <div v-else-if="!hub" class="phv-auth-card">
        <div style="font-size: 2.8rem; line-height: 1;">
          {{ partyStore.error && !partyStore.reconnecting ? '⚠️' : '📡' }}
        </div>
        <h1 class="phv-auth-title">
          {{ partyStore.error && !partyStore.reconnecting ? 'Nie udało się połączyć z pokojem' : 'Łączenie z pokojem ' + normalizedCode + '…' }}
        </h1>
        <p class="phv-auth-desc">
          {{ partyStore.error && !partyStore.reconnecting ? partyStore.error : 'Inicjowanie hosta TV i wczytywanie katalogu gier PATOPACK 2027.' }}
        </p>
        <div v-if="partyStore.error && !partyStore.reconnecting" class="phv-auth-actions">
          <button type="button" class="btn btn-secondary" @click="goHome">
            ← Strona główna
          </button>
          <button
            type="button"
            class="btn btn-neon"
            :disabled="creatingNewRoom"
            @click="createNewPartyRoom"
          >
            {{ creatingNewRoom ? 'Zakładanie pokoju…' : '📺 Załóż nowy pokój' }}
          </button>
        </div>
      </div>

      <!-- LOBBY PHASE -->
      <div v-else-if="phase === 'lobby'" class="party-lobby-grid">
        <!-- Left Column: QR & Players -->
        <aside class="party-qr-panel">
          <div v-if="networkInterfaces.length > 0" class="phv-net-field">
            <label class="phv-net-label" for="phv-net-select">Interfejs LAN / Wi-Fi</label>
            <select id="phv-net-select" v-model="selectedIp" class="phv-net-select">
              <option
                v-for="iface in networkInterfaces"
                :key="iface.name + '-' + iface.ip"
                :value="iface.ip"
              >
                {{ iface.name }} — {{ iface.ip }}{{ iface.isPreferred ? ' ★' : '' }}
              </option>
            </select>
          </div>

          <div v-if="ipWarning" class="phv-net-warn">
            {{ ipWarning }}
          </div>

          <div class="party-qr-box">
            <img :src="qrUrl" alt="QR" />
          </div>

          <div class="party-code-huge">{{ normalizedCode }}</div>
          <div class="phv-join-hint">Skanuj telefonem · PC tylko wyświetla!</div>

          <div class="phv-join-url-row">
            <span class="phv-join-url-text" :title="joinUrl">{{ joinUrl }}</span>
            <button type="button" class="btn btn-ghost btn-sm" @click="copyJoinLink">
              {{ copiedLink ? '✓' : 'Kopiuj' }}
            </button>
          </div>

          <div class="phv-players-head">
            <span>Gracze w pokoju</span>
            <span>{{ players.length }}</span>
          </div>

          <div v-if="players.length === 0" class="phv-players-empty">
            Czekamy na ekipę… Zeskanujcie kod QR aparatem w telefonie i wbijajcie.
          </div>

          <div v-else class="party-players-list">
            <div
              v-for="p in players"
              :key="p.id"
              class="party-player-row"
              :class="{ 'is-offline': !p.isConnected }"
            >
              <div class="phv-player-main">
                <span
                  class="party-player-avatar"
                  :style="{
                    background: (p.color || '#ec4899') + '2c',
                    border: '2px solid ' + (p.color || '#ec4899'),
                  }"
                >
                  {{ p.avatar || '💀' }}
                </span>
                <div class="phv-player-meta">
                  <span class="phv-player-name">{{ p.name }}</span>
                  <span class="phv-player-sub">
                    <span :class="p.isConnected ? 'phv-status-online' : 'phv-status-offline'">
                      {{ p.isConnected ? '● online' : '○ offline' }}
                    </span>
                    <span class="phv-meta-pts">🏆 {{ p.metaScore || 0 }} pkt</span>
                    <span v-if="p.gamesWon > 0">· {{ p.gamesWon }} wygr.</span>
                  </span>
                </div>
              </div>

              <button
                type="button"
                class="phv-kick-btn"
                @click="kickPlayer(p)"
                :title="'Wyrzuć gracza ' + p.name"
                :aria-label="'Wyrzuć gracza ' + p.name"
              >
                ×
              </button>
            </div>
          </div>
        </aside>

        <!-- Right Column: 6-Game Arcade Grid + Roulette + Soundboard -->
        <section class="phv-lobby-main">
          <div class="party-catalog-grid">
            <article
              v-for="item in catalog"
              :key="item.id"
              class="party-game-card"
              :style="{ '--card-accent': item.accent || '#ec4899' }"
            >
              <div>
                <div class="party-game-card-top">
                  <span class="party-game-icon" aria-hidden="true">{{ item.icon }}</span>
                  <div class="phv-card-badges">
                    <span v-if="playedGameIds.has(item.id)" class="phv-played-chip">ZAGRANE</span>
                    <span
                      class="party-game-badge"
                      :style="{
                        color: item.accent || '#fff',
                        borderColor: (item.accent || '#ffffff') + '66',
                      }"
                    >
                      {{ item.badge }}
                    </span>
                  </div>
                </div>

                <h2 class="party-game-title">{{ item.name }}</h2>
                <p class="party-game-tagline">{{ item.tagline }}</p>
                <p class="party-game-desc">{{ item.description }}</p>

                <div class="phv-card-meta">
                  <span class="phv-meta-pill">⏱ {{ item.durationLabel }}</span>
                  <span class="phv-meta-pill">👥 {{ item.recommendedPlayers }}</span>
                  <span
                    class="phv-meta-pill"
                    :class="{ 'is-warn': !canStartGame(item) }"
                  >
                    min. {{ item.minPlayers }} os.
                  </span>
                </div>
              </div>

              <div class="phv-card-footer">
                <div v-if="item.modeOptions && item.modeOptions.length > 0" class="phv-mode-row">
                  <div class="phv-mode-pills">
                    <button
                      v-for="opt in item.modeOptions"
                      :key="opt.value"
                      type="button"
                      class="phv-mode-btn"
                      :class="{ 'is-active': getSelectedMode(item) === opt.value }"
                      @click="setSelectedMode(item.id, opt.value)"
                    >
                      {{ opt.label }}
                    </button>
                  </div>
                </div>

                <div v-if="!canStartGame(item)" class="phv-card-warn">
                  {{ startTooltip(item) }}
                </div>

                <button
                  type="button"
                  class="phv-start-btn"
                  :disabled="!canStartGame(item)"
                  :title="startTooltip(item)"
                  @click="startGame(item)"
                >
                  ODPAL GRĘ
                </button>
              </div>
            </article>
          </div>

          <div class="party-hub-actions-bar">
            <button
              type="button"
              class="btn btn-neon phv-roulette-cta"
              @click="spinRoulette"
            >
              🎲 ZASKOCZ NAS (RULETKA)
            </button>

            <div class="phv-sb-wrap">
              <span class="phv-sb-label">Soundboard TV</span>
              <div class="soundboard-dock">
                <button
                  v-for="sb in SOUNDBOARD_ITEMS"
                  :key="sb.id"
                  type="button"
                  class="sb-btn"
                  :class="{ 'is-active': activeSoundId === sb.id }"
                  @click="triggerSoundboard(sb)"
                  :title="'Odtwórz: ' + sb.label"
                >
                  {{ sb.emoji }} {{ sb.label }}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- IN-GAME PHASE -->
      <template v-else-if="phase === 'inGame'">
        <component
          v-if="activeTvComponent"
          :is="activeTvComponent"
          :key="activeGameId"
          :hub="hub"
          :game="game"
        />
        <div v-else class="phv-auth-card">
          <div style="font-size: 2.6rem;">🎮</div>
          <h2 class="phv-auth-title">Ładowanie widoku gry…</h2>
          <p class="phv-auth-desc">
            Aktywna gra: {{ activeGameName || activeGameId || 'nieznana' }}.
          </p>
          <div class="phv-auth-actions">
            <button type="button" class="btn btn-secondary" @click="returnToHub">
              Wróć do Hubu
            </button>
          </div>
        </div>
      </template>

      <!-- POST-GAME PHASE -->
      <section v-else-if="phase === 'postGame' && postGame" class="tv-stage phv-post-stage">
        <div class="phv-post-hero">
          <span class="phv-post-kicker">KONIEC GRY · {{ postGame.gameName }}</span>
          <h1 class="phv-post-title">🏆 Podium &amp; Turniej Nocy</h1>
          <p v-if="postGame.winnerName" class="phv-post-winner">
            Wygrywa: {{ postGame.winnerName }}!
          </p>
        </div>

        <div class="podium-grid">
          <div
            v-for="s in postGame.standings"
            :key="s.playerId"
            class="podium-card"
            :class="{ 'rank-1': s.rank === 1 }"
          >
            <div class="phv-podium-rank">{{ rankMedal(s.rank) }}</div>
            <div
              class="phv-podium-avatar"
              :style="{
                background: (s.color || '#ec4899') + '2c',
                border: '2px solid ' + (s.color || '#ec4899'),
              }"
            >
              {{ s.avatar || '💀' }}
            </div>
            <div class="phv-podium-name">{{ s.playerName }}</div>
            <div class="phv-podium-score">{{ s.gameScore }} pkt</div>
            <div class="phv-podium-meta">
              <span class="phv-meta-delta">{{ formatMetaDelta(s.metaDelta) }}</span>
              <span class="phv-meta-total">Turniej Nocy: {{ s.totalMetaScore }} pkt</span>
            </div>
          </div>
        </div>

        <div v-if="postGame.awards && postGame.awards.length > 0">
          <h2 class="phv-section-title">Nagrody specjalne</h2>
          <div class="awards-grid">
            <div
              v-for="(award, idx) in postGame.awards"
              :key="award.playerId + '-' + idx"
              class="award-card"
            >
              <div class="phv-award-head">
                <span class="phv-award-icon">{{ award.icon || '🏆' }}</span>
                <div>
                  <div class="phv-award-title">{{ award.title }}</div>
                  <div class="phv-award-player">{{ award.playerName }}</div>
                </div>
              </div>
              <div v-if="award.subtitle" class="phv-award-sub">{{ award.subtitle }}</div>
            </div>
          </div>
        </div>

        <div class="phv-post-actions">
          <button type="button" class="btn btn-lime" @click="rematchGame">
            🔁 Rewanż
          </button>
          <button type="button" class="btn btn-neon" @click="spinRoulette">
            🎲 Ruletka Chaosu
          </button>
          <button type="button" class="btn btn-secondary" @click="returnToHub">
            Wróć do Hubu
          </button>
        </div>
      </section>

      <!-- Roulette Chaos Modal -->
      <div v-if="rouletteVisible && rouletteData" class="roulette-backdrop" role="dialog" aria-modal="true">
        <div class="roulette-card">
          <h2 class="phv-roulette-title">
            {{ rouletteSpinning ? '🎲 Losowanie gry…' : '🎰 Koło Chaosu zdecydowało!' }}
          </h2>

          <div
            class="roulette-slot phv-roulette-slot"
            :class="{ 'is-landed': !rouletteSpinning }"
            :style="rouletteDisplayItem?.accent ? { borderColor: rouletteDisplayItem.accent } : null"
          >
            <div class="phv-roulette-icon">{{ rouletteDisplayItem?.icon || '🎲' }}</div>
            <div class="phv-roulette-name">
              {{ rouletteSpinning ? (rouletteDisplayItem?.name || '…') : (rouletteData.targetGameName || rouletteTargetItem?.name) }}
            </div>
            <div v-if="!rouletteSpinning && rouletteTargetItem?.tagline" class="phv-roulette-tagline">
              {{ rouletteTargetItem.tagline }}
            </div>
          </div>

          <div v-if="!rouletteSpinning && rouletteTargetItem && !canStartRouletteTarget" class="phv-card-warn">
            {{ startTooltip(rouletteTargetItem) }}
          </div>

          <div class="phv-roulette-actions">
            <button
              v-if="!rouletteSpinning"
              type="button"
              class="btn btn-lime"
              :disabled="!canStartRouletteTarget"
              :title="rouletteTargetItem ? startTooltip(rouletteTargetItem) : ''"
              @click="startRouletteGame"
            >
              ODPAL {{ rouletteData.targetGameName }}!
            </button>
            <button
              type="button"
              class="btn btn-neon"
              :disabled="rouletteSpinning"
              @click="spinRoulette"
            >
              🎲 Kręć jeszcze raz
            </button>
            <button
              type="button"
              class="btn btn-ghost"
              @click="closeRoulette"
            >
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </div>
  `,
};
