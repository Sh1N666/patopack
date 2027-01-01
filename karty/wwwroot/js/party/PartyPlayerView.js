import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { navigate } from '../store.js';
import {
  partyStore,
  PARTY_AVATARS,
  PARTY_COLORS,
  loadPartySession,
  savePartySession,
  clearPartySession,
  generatePartyToken,
  connectPartyWs,
  disconnectPartyWs,
  sendReaction,
  sendSoundboard,
} from './partyStore.js';
import { REACTION_ITEMS, SOUNDBOARD_ITEMS, playSfx } from './partySound.js';
import FibbagePhone from './phone/FibbagePhone.js';
import RoastPhone from './phone/RoastPhone.js';
import DrawPhone from './phone/DrawPhone.js';
import SpectrumPhone from './phone/SpectrumPhone.js';
import RatPhone from './phone/RatPhone.js';
import CurvePhone from './phone/CurvePhone.js';

const STYLE_ID = 'party-player-view-styles';
const MAX_NICK_LEN = 20;
const REACTION_COOLDOWN_MS = 1550;
const SOUNDBOARD_COOLDOWN_MS = 2050;

const PHONE_COMPONENT_MAP = {
  fibbage: 'FibbagePhone',
  roast: 'RoastPhone',
  draw: 'DrawPhone',
  spectrum: 'SpectrumPhone',
  rat: 'RatPhone',
  curve: 'CurvePhone',
};

function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .party-phone-shell.is-curve {
      padding: 8px 10px 12px;
      gap: 8px;
    }

    /* Join Screen */
    .ppv-join-wrap {
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 14px;
      padding: 10px 0 18px;
    }

    .ppv-join-hero {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }

    .ppv-join-brand {
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--p-pink);
    }

    .ppv-join-title {
      margin: 0;
      font-size: clamp(1.55rem, 6.5vw, 2.15rem);
      font-weight: 900;
      letter-spacing: -0.025em;
      line-height: 1.08;
    }

    .ppv-join-code-pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 18px;
      border-radius: 999px;
      background: linear-gradient(135deg, rgba(236, 72, 153, 0.2), rgba(6, 182, 212, 0.18));
      border: 2px solid rgba(250, 204, 21, 0.65);
      box-shadow: 0 0 24px rgba(236, 72, 153, 0.28), inset 0 0 12px rgba(250, 204, 21, 0.12);
      color: var(--p-gold);
      font-family: var(--font-mono);
      font-size: 1.25rem;
      font-weight: 900;
      letter-spacing: 0.18em;
    }

    .ppv-join-code-label {
      font-family: var(--font-sans);
      font-size: 0.72rem;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--p-ink);
      opacity: 0.82;
    }

    .ppv-join-card {
      gap: 16px;
      background:
        radial-gradient(ellipse 360px 180px at 0% 0%, rgba(236, 72, 153, 0.14), transparent 68%),
        radial-gradient(ellipse 320px 180px at 100% 100%, rgba(6, 182, 212, 0.14), transparent 68%),
        rgba(18, 20, 31, 0.96);
    }

    .ppv-preview-row {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.045);
      border: 1px solid rgba(255, 255, 255, 0.11);
    }

    .ppv-preview-meta {
      min-width: 0;
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ppv-preview-name {
      font-weight: 900;
      font-size: 1.05rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ppv-preview-sub {
      font-size: 0.78rem;
      color: var(--p-muted);
    }

    .ppv-field {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .ppv-label-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .ppv-label {
      font-size: 0.82rem;
      font-weight: 900;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #d6dae7;
    }

    .ppv-count {
      font-family: var(--font-mono);
      font-size: 0.75rem;
      color: var(--p-muted);
    }

    .ppv-nick-input {
      min-height: 52px;
      font-size: 1.08rem;
      font-weight: 800;
      border-radius: 14px;
      border: 2px solid rgba(255, 255, 255, 0.18);
    }

    .ppv-nick-input:focus {
      border-color: var(--p-pink);
      box-shadow: 0 0 0 3px rgba(236, 72, 153, 0.22);
    }

    .ppv-join-btn {
      min-height: 60px;
      width: 100%;
      font-size: 1.12rem;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      border-radius: 16px;
    }

    .ppv-error-box {
      padding: 10px 12px;
      border-radius: 12px;
      background: rgba(239, 68, 68, 0.16);
      border: 1px solid rgba(239, 68, 68, 0.5);
      color: #fecaca;
      font-size: 0.88rem;
      font-weight: 700;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .ppv-home-link {
      align-self: center;
      background: none;
      border: none;
      color: var(--p-muted);
      font-size: 0.84rem;
      font-weight: 700;
      cursor: pointer;
      padding: 6px 10px;
      border-radius: 10px;
    }

    .ppv-home-link:hover {
      color: var(--p-ink);
      background: rgba(255, 255, 255, 0.06);
    }

    /* Top bar */
    .ppv-topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    }

    .ppv-topbar-id {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }

    .ppv-topbar-avatar {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      font-size: 1.2rem;
      border: 2px solid rgba(255, 255, 255, 0.25);
    }

    .ppv-topbar-text {
      min-width: 0;
      display: flex;
      flex-direction: column;
      line-height: 1.15;
    }

    .ppv-topbar-name {
      font-size: 0.92rem;
      font-weight: 900;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ppv-topbar-score {
      font-family: var(--font-mono);
      font-size: 0.72rem;
      font-weight: 800;
      color: var(--p-gold);
    }

    .ppv-topbar-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .ppv-status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 8px;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 800;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      white-space: nowrap;
    }

    .ppv-status-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      flex-shrink: 0;
      background: var(--p-amber);
    }

    .ppv-status.is-online {
      color: #86efac;
      border-color: rgba(34, 197, 94, 0.35);
      background: rgba(34, 197, 94, 0.12);
    }

    .ppv-status.is-online .ppv-status-dot {
      background: #22c55e;
      box-shadow: 0 0 8px rgba(34, 197, 94, 0.85);
    }

    .ppv-status.is-connecting {
      color: #fde68a;
      border-color: rgba(245, 158, 11, 0.4);
      background: rgba(245, 158, 11, 0.14);
    }

    .ppv-status.is-connecting .ppv-status-dot {
      background: #f59e0b;
      animation: ppvPulse 1s ease-in-out infinite;
    }

    .ppv-status.is-offline {
      color: #fca5a5;
      border-color: rgba(239, 68, 68, 0.4);
      background: rgba(239, 68, 68, 0.14);
    }

    .ppv-status.is-offline .ppv-status-dot {
      background: #ef4444;
    }

    @keyframes ppvPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.75); }
    }

    .ppv-rx-toggle {
      padding: 6px 10px;
      border-radius: 10px;
      border: 1px solid rgba(236, 72, 153, 0.48);
      background: rgba(236, 72, 153, 0.16);
      color: #fbcfe8;
      font-size: 0.76rem;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
      transition: background 0.12s ease, transform 0.08s ease;
    }

    .ppv-rx-toggle.is-open {
      background: rgba(236, 72, 153, 0.36);
      border-color: var(--p-pink);
      color: #fff;
    }

    .ppv-rx-toggle:active {
      transform: scale(0.95);
    }

    .ppv-rx-drawer {
      border-radius: 16px;
      padding: 10px;
      background: rgba(20, 22, 34, 0.96);
      border: 1px solid rgba(236, 72, 153, 0.45);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    /* Section titles */
    .ppv-section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .ppv-section-title {
      margin: 0;
      font-size: 0.86rem;
      font-weight: 900;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--p-ink);
    }

    .ppv-cooldown-pill {
      font-family: var(--font-mono);
      font-size: 0.72rem;
      font-weight: 800;
      color: var(--p-muted);
    }

    /* Lobby */
    .ppv-lobby-status {
      background:
        radial-gradient(ellipse 300px 140px at 50% 0%, rgba(132, 204, 22, 0.16), transparent 72%),
        rgba(20, 23, 35, 0.94);
      border-color: rgba(132, 204, 22, 0.35);
      text-align: center;
      align-items: center;
    }

    .ppv-lobby-headline {
      margin: 0;
      font-size: 1.2rem;
      font-weight: 900;
    }

    .ppv-lobby-sub {
      margin: 0;
      font-size: 0.9rem;
      color: var(--p-muted);
      line-height: 1.38;
    }

    .ppv-roulette-banner {
      padding: 10px 14px;
      border-radius: 14px;
      background: linear-gradient(135deg, rgba(250, 204, 21, 0.2), rgba(236, 72, 153, 0.18));
      border: 2px solid rgba(250, 204, 21, 0.55);
      font-weight: 900;
      text-align: center;
      font-size: 0.95rem;
    }

    .ppv-crew-meta {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      flex: 1;
    }

    .ppv-crew-name {
      font-weight: 800;
      font-size: 0.95rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .ppv-crew-status {
      font-size: 0.74rem;
      color: var(--p-muted);
    }

    .ppv-crew-score {
      font-family: var(--font-mono);
      font-weight: 900;
      font-size: 0.85rem;
      color: var(--p-gold);
      white-space: nowrap;
    }

    .ppv-sb-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }

    .ppv-sb-btn {
      min-height: 56px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 8px 6px;
      border-radius: 12px;
      font-size: 0.7rem;
      letter-spacing: 0.03em;
    }

    .ppv-sb-emoji {
      font-size: 1.35rem;
      line-height: 1;
    }

    .ppv-sb-btn:disabled,
    .reaction-pad-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    .ppv-sb-btn:not(:disabled):active,
    .reaction-pad-btn:not(:disabled):active {
      transform: scale(0.95);
    }

    /* PostGame */
    .ppv-post-hero {
      text-align: center;
      align-items: center;
      gap: 10px;
      background:
        radial-gradient(ellipse 320px 180px at 50% 0%, rgba(236, 72, 153, 0.2), transparent 72%),
        rgba(20, 23, 35, 0.95);
    }

    .ppv-post-hero.is-winner {
      border-color: var(--p-gold);
      box-shadow: var(--p-glow-gold);
      background:
        radial-gradient(ellipse 340px 200px at 50% 0%, rgba(250, 204, 21, 0.26), transparent 72%),
        rgba(20, 20, 16, 0.96);
    }

    .ppv-post-game-name {
      font-size: 0.78rem;
      font-weight: 900;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--p-cyan);
    }

    .ppv-rank-big {
      font-size: 2.35rem;
      font-weight: 900;
      line-height: 1.05;
      color: var(--p-gold);
    }

    .ppv-stats-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      width: 100%;
    }

    .ppv-stat-box {
      padding: 10px 8px;
      border-radius: 14px;
      background: rgba(255, 255, 255, 0.055);
      border: 1px solid rgba(255, 255, 255, 0.11);
      display: flex;
      flex-direction: column;
      gap: 2px;
      align-items: center;
    }

    .ppv-stat-label {
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--p-muted);
    }

    .ppv-stat-val {
      font-family: var(--font-mono);
      font-size: 1rem;
      font-weight: 900;
    }

    .ppv-stat-val.is-delta {
      color: #86efac;
    }

    .ppv-stat-val.is-gold {
      color: var(--p-gold);
    }

    .ppv-awards-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .ppv-award-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .ppv-award-icon {
      font-size: 1.65rem;
      line-height: 1;
      flex-shrink: 0;
    }

    .ppv-award-text {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .ppv-award-title {
      font-weight: 900;
      font-size: 0.94rem;
    }

    .ppv-award-sub {
      font-size: 0.8rem;
      color: #e5d4e0;
      line-height: 1.3;
    }

    .ppv-standing-row.is-me {
      border-color: var(--p-gold);
      background: rgba(250, 204, 21, 0.12);
    }

    .ppv-rank-num {
      font-family: var(--font-mono);
      font-weight: 900;
      width: 28px;
      text-align: center;
      flex-shrink: 0;
    }

    .ppv-loading-card {
      text-align: center;
      align-items: center;
      padding: 28px 18px;
    }
  `;
  document.head.appendChild(style);
}

function rankMedal(rank) {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

export default {
  name: 'PartyPlayerView',
  components: {
    FibbagePhone,
    RoastPhone,
    DrawPhone,
    SpectrumPhone,
    RatPhone,
    CurvePhone,
  },
  props: {
    code: {
      type: String,
      default: '',
    },
  },
  setup(props) {
    ensureStyles();

    const nick = ref('');
    const selectedAvatar = ref(PARTY_AVATARS[0]);
    const selectedColor = ref(PARTY_COLORS[0]);
    const formError = ref('');
    const joined = ref(false);
    const reactionsDrawerOpen = ref(false);
    const reactionCoolingDown = ref(false);
    const soundCoolingDown = ref(false);

    let reactionTimer = null;
    let soundTimer = null;

    const roomCode = computed(() => String(props.code || '').trim().toUpperCase());
    const hub = computed(() => partyStore.hub);
    const game = computed(() => partyStore.game);
    const phase = computed(() => hub.value?.phase || 'lobby');
    const activeGameId = computed(() => String(hub.value?.activeGameId || '').toLowerCase());
    const activePhoneComponent = computed(() => PHONE_COMPONENT_MAP[activeGameId.value] || null);
    const isCurveActive = computed(() => phase.value === 'inGame' && activeGameId.value === 'curve');
    const showReactionsToggle = computed(() => phase.value === 'inGame' && activeGameId.value !== 'curve');

    const myPlayer = computed(() => {
      const myId = hub.value?.myPlayerId;
      const list = hub.value?.players;
      if (!myId || !Array.isArray(list)) return null;
      return list.find((p) => p.id === myId) || null;
    });

    const displayAvatar = computed(() => myPlayer.value?.avatar || selectedAvatar.value || PARTY_AVATARS[0]);
    const displayColor = computed(() => myPlayer.value?.color || selectedColor.value || PARTY_COLORS[0]);
    const displayName = computed(() => myPlayer.value?.name || nick.value.trim() || 'Gracz');
    const displayMetaScore = computed(() => Number(myPlayer.value?.metaScore ?? 0));

    const otherPlayers = computed(() => {
      const list = hub.value?.players;
      if (!Array.isArray(list)) return [];
      const myId = hub.value?.myPlayerId;
      return myId ? list.filter((p) => p.id !== myId) : list;
    });

    const connStatusClass = computed(() => {
      if (partyStore.connected) return 'is-online';
      if (partyStore.reconnecting) return 'is-connecting';
      return 'is-offline';
    });

    const connStatusLabel = computed(() => {
      if (partyStore.connected) return 'Połączono';
      if (partyStore.error && !partyStore.reconnecting) return 'Offline';
      return 'Łączenie…';
    });

    const postGame = computed(() => hub.value?.postGame || null);
    const myStanding = computed(() => {
      const list = postGame.value?.standings;
      const myId = hub.value?.myPlayerId;
      if (!myId || !Array.isArray(list)) return null;
      return list.find((s) => s.playerId === myId) || null;
    });

    const myAwards = computed(() => {
      const list = postGame.value?.awards;
      const myId = hub.value?.myPlayerId;
      if (!myId || !Array.isArray(list)) return [];
      return list.filter((a) => a.playerId === myId);
    });

    const otherAwards = computed(() => {
      const list = postGame.value?.awards;
      const myId = hub.value?.myPlayerId;
      if (!Array.isArray(list)) return [];
      return myId ? list.filter((a) => a.playerId !== myId) : list;
    });

    const myRank = computed(() => Number(myStanding.value?.rank ?? 0));
    const myGameScore = computed(() => Number(myStanding.value?.gameScore ?? 0));
    const myMetaDelta = computed(() => Number(myStanding.value?.metaDelta ?? 0));
    const myTotalMetaScore = computed(() => Number(myStanding.value?.totalMetaScore ?? displayMetaScore.value));

    function connectWithProfile(token, playerName, avatar, color) {
      joined.value = true;
      connectPartyWs({
        roomCode: roomCode.value,
        role: 'player',
        token,
        name: playerName,
        avatar,
        color,
      });
    }

    function submitJoin() {
      const trimmed = nick.value.trim().slice(0, MAX_NICK_LEN);
      if (!trimmed) {
        formError.value = 'Wpisz swój nick, żeby wbić do pokoju.';
        playSfx('buzzer');
        return;
      }
      if (!roomCode.value) {
        formError.value = 'Brak kodu pokoju w adresie.';
        return;
      }

      formError.value = '';
      nick.value = trimmed;

      const token = generatePartyToken();
      savePartySession({
        roomCode: roomCode.value,
        token,
        role: 'player',
        playerName: trimmed,
        avatar: selectedAvatar.value,
        color: selectedColor.value,
      });

      playSfx('join');
      connectWithProfile(token, trimmed, selectedAvatar.value, selectedColor.value);
    }

    function resetToJoinForm() {
      disconnectPartyWs();
      clearPartySession();
      joined.value = false;
      reactionsDrawerOpen.value = false;
      partyStore.error = null;
    }

    function goHome() {
      disconnectPartyWs();
      navigate('/');
    }

    function toggleReactionsDrawer() {
      if (!showReactionsToggle.value) return;
      reactionsDrawerOpen.value = !reactionsDrawerOpen.value;
      playSfx('click');
    }

    function triggerReaction(item) {
      if (reactionCoolingDown.value || !item) return;
      const sent = sendReaction(item.emoji, item.label);
      if (!sent) return;
      playSfx('click');
      reactionCoolingDown.value = true;
      if (reactionTimer !== null) window.clearTimeout(reactionTimer);
      reactionTimer = window.setTimeout(() => {
        reactionCoolingDown.value = false;
        reactionTimer = null;
      }, REACTION_COOLDOWN_MS);
    }

    function triggerSoundboard(item) {
      if (soundCoolingDown.value || !item) return;
      const sent = sendSoundboard(item.id);
      if (!sent) return;
      playSfx('click');
      soundCoolingDown.value = true;
      if (soundTimer !== null) window.clearTimeout(soundTimer);
      soundTimer = window.setTimeout(() => {
        soundCoolingDown.value = false;
        soundTimer = null;
      }, SOUNDBOARD_COOLDOWN_MS);
    }

    function formatDelta(val) {
      const n = Number(val || 0);
      return n >= 0 ? `+${n}` : `${n}`;
    }

    watch(showReactionsToggle, (allowed) => {
      if (!allowed) {
        reactionsDrawerOpen.value = false;
      }
    });

    watch(
      () => partyStore.session,
      (nextSession) => {
        if (joined.value && !nextSession && !partyStore.connected && !partyStore.reconnecting) {
          joined.value = false;
          reactionsDrawerOpen.value = false;
        }
      },
    );

    watch(myPlayer, (player) => {
      if (!player) return;
      if (player.name) nick.value = player.name;
      if (player.avatar) selectedAvatar.value = player.avatar;
      if (player.color) selectedColor.value = player.color;
    });

    onMounted(() => {
      const saved = loadPartySession();
      if (
        saved &&
        saved.roomCode === roomCode.value &&
        saved.role === 'player' &&
        saved.token &&
        saved.playerName
      ) {
        nick.value = saved.playerName.slice(0, MAX_NICK_LEN);
        selectedAvatar.value = saved.avatar || PARTY_AVATARS[0];
        selectedColor.value = saved.color || PARTY_COLORS[0];
        connectWithProfile(saved.token, nick.value, selectedAvatar.value, selectedColor.value);
        return;
      }

      if (saved && saved.role === 'player') {
        if (saved.playerName) nick.value = saved.playerName.slice(0, MAX_NICK_LEN);
        if (saved.avatar && PARTY_AVATARS.includes(saved.avatar)) selectedAvatar.value = saved.avatar;
        if (saved.color && PARTY_COLORS.includes(saved.color)) selectedColor.value = saved.color;
      }
    });

    onBeforeUnmount(() => {
      if (reactionTimer !== null) {
        window.clearTimeout(reactionTimer);
        reactionTimer = null;
      }
      if (soundTimer !== null) {
        window.clearTimeout(soundTimer);
        soundTimer = null;
      }
    });

    return {
      partyStore,
      PARTY_AVATARS,
      PARTY_COLORS,
      REACTION_ITEMS,
      SOUNDBOARD_ITEMS,
      MAX_NICK_LEN,
      nick,
      selectedAvatar,
      selectedColor,
      formError,
      joined,
      reactionsDrawerOpen,
      reactionCoolingDown,
      soundCoolingDown,
      roomCode,
      hub,
      game,
      phase,
      activeGameId,
      activePhoneComponent,
      isCurveActive,
      showReactionsToggle,
      myPlayer,
      displayAvatar,
      displayColor,
      displayName,
      displayMetaScore,
      otherPlayers,
      connStatusClass,
      connStatusLabel,
      postGame,
      myStanding,
      myAwards,
      otherAwards,
      myRank,
      myGameScore,
      myMetaDelta,
      myTotalMetaScore,
      rankMedal,
      formatDelta,
      submitJoin,
      resetToJoinForm,
      goHome,
      toggleReactionsDrawer,
      triggerReaction,
      triggerSoundboard,
    };
  },
  template: `
    <div class="party-phone-shell" :class="{ 'is-curve': joined && isCurveActive }">
      <!-- Ekran dołączania -->
      <div v-if="!joined" class="ppv-join-wrap">
        <div class="ppv-join-hero">
          <span class="ppv-join-brand">PATOPACK 2027</span>
          <h1 class="ppv-join-title">Wbijasz na imprezę!</h1>
          <div class="ppv-join-code-pill">
            <span class="ppv-join-code-label">Pokój</span>
            <span>{{ roomCode || '----' }}</span>
          </div>
        </div>

        <form class="party-phone-card ppv-join-card" @submit.prevent="submitJoin">
          <div class="ppv-preview-row">
            <span
              class="party-player-avatar"
              :style="{ background: selectedColor + '33', border: '2px solid ' + selectedColor }"
              aria-hidden="true"
            >{{ selectedAvatar }}</span>
            <div class="ppv-preview-meta">
              <span class="ppv-preview-name" :style="{ color: selectedColor }">
                {{ nick.trim() || 'Twój nick' }}
              </span>
              <span class="ppv-preview-sub">Tak Cię będzie widać na TV</span>
            </div>
          </div>

          <div class="ppv-field">
            <div class="ppv-label-row">
              <label for="ppv-nick-field" class="ppv-label">Twój nick</label>
              <span class="ppv-count">{{ nick.length }}/{{ MAX_NICK_LEN }}</span>
            </div>
            <input
              id="ppv-nick-field"
              v-model="nick"
              type="text"
              class="input ppv-nick-input"
              placeholder="Np. StaryPijany"
              :maxlength="MAX_NICK_LEN"
              autocomplete="nickname"
              enterkeyhint="go"
            />
          </div>

          <div class="ppv-field">
            <span class="ppv-label">Wybierz avatar</span>
            <div class="avatar-grid" role="radiogroup" aria-label="Avatar gracza">
              <button
                v-for="av in PARTY_AVATARS"
                :key="av"
                type="button"
                class="avatar-btn"
                :class="{ 'is-active': selectedAvatar === av }"
                :aria-pressed="selectedAvatar === av"
                @click="selectedAvatar = av"
              >{{ av }}</button>
            </div>
          </div>

          <div class="ppv-field">
            <span class="ppv-label">Kolor neonowy</span>
            <div class="color-swatches" role="radiogroup" aria-label="Kolor gracza">
              <button
                v-for="col in PARTY_COLORS"
                :key="col"
                type="button"
                class="color-swatch"
                :class="{ 'is-active': selectedColor === col }"
                :style="{ background: col, boxShadow: selectedColor === col ? '0 0 16px ' + col : 'none' }"
                :aria-label="'Kolor ' + col"
                :aria-pressed="selectedColor === col"
                @click="selectedColor = col"
              ></button>
            </div>
          </div>

          <div v-if="formError" class="ppv-error-box" role="alert">
            <span>{{ formError }}</span>
          </div>

          <button type="submit" class="phone-btn btn-neon ppv-join-btn">
            WBIJAM NA IMPREZĘ!
          </button>
        </form>

        <button type="button" class="ppv-home-link" @click="goHome">
          ← Wróć na stronę główną
        </button>
      </div>

      <!-- Widok po dołączeniu -->
      <template v-else>
        <!-- Top bar -->
        <header class="party-phone-topbar ppv-topbar">
          <div class="ppv-topbar-id">
            <span
              class="party-player-avatar ppv-topbar-avatar"
              :style="{ background: displayColor + '33', borderColor: displayColor }"
              aria-hidden="true"
            >{{ displayAvatar }}</span>
            <div class="ppv-topbar-text">
              <span class="ppv-topbar-name">{{ displayName }}</span>
              <span class="ppv-topbar-score">🏆 {{ displayMetaScore }} pkt</span>
            </div>
          </div>

          <div class="ppv-topbar-right">
            <button
              v-if="showReactionsToggle"
              type="button"
              class="ppv-rx-toggle"
              :class="{ 'is-open': reactionsDrawerOpen }"
              :aria-expanded="reactionsDrawerOpen"
              @click="toggleReactionsDrawer"
            >
              Reakcje
            </button>

            <span class="ppv-status" :class="connStatusClass" role="status" aria-live="polite">
              <span class="ppv-status-dot" aria-hidden="true"></span>
              <span>{{ connStatusLabel }}</span>
            </span>
          </div>
        </header>

        <!-- Mini szuflada reakcji w trakcie gry (niedostępna w curve) -->
        <div v-if="showReactionsToggle && reactionsDrawerOpen" class="ppv-rx-drawer">
          <div class="ppv-section-head">
            <span class="ppv-section-title">Wrzuć reakcję na TV</span>
            <span v-if="reactionCoolingDown" class="ppv-cooldown-pill">Cooldown…</span>
          </div>
          <div class="reaction-pad-grid">
            <button
              v-for="item in REACTION_ITEMS"
              :key="'dr-' + item.label"
              type="button"
              class="reaction-pad-btn"
              :disabled="reactionCoolingDown"
              @click="triggerReaction(item)"
            >
              <span>{{ item.emoji }}</span>
              <span>{{ item.label }}</span>
            </button>
          </div>
        </div>

        <!-- Błąd połączenia (np. pokój wygasł) -->
        <div v-if="partyStore.error && !partyStore.connected && !partyStore.reconnecting" class="ppv-error-box" role="alert">
          <span>{{ partyStore.error }}</span>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" @click="resetToJoinForm">
              Zmień dane / spróbuj ponownie
            </button>
            <button type="button" class="btn btn-ghost btn-sm" @click="goHome">
              Strona główna
            </button>
          </div>
        </div>

        <!-- Czekanie na pierwszy stan pokoju -->
        <section v-if="!hub" class="party-phone-card ppv-loading-card">
          <div style="font-size:2rem;" aria-hidden="true">📡</div>
          <h2 class="ppv-lobby-headline">Łączę z pokojem {{ roomCode }}…</h2>
          <p class="ppv-lobby-sub">Trzymaj telefon pod ręką — zaraz wskoczysz do środka.</p>
        </section>

        <!-- FAZA: LOBBY -->
        <template v-else-if="phase === 'lobby'">
          <section class="party-phone-card ppv-lobby-status">
            <div class="party-room-pill" style="font-size:0.95rem; padding:4px 12px;">
              {{ hub.roomCode || roomCode }}
            </div>
            <h2 class="ppv-lobby-headline">Jesteś w pokoju!</h2>
            <p class="ppv-lobby-sub">Patrz na TV — host odpala grę.</p>
          </section>

          <div v-if="hub.roulette" class="ppv-roulette-banner">
            🎰 Ruletka kręci się na TV…
          </div>

          <section class="party-phone-card">
            <div class="ppv-section-head">
              <h3 class="ppv-section-title">Reszta ekipy ({{ otherPlayers.length }})</h3>
            </div>
            <div v-if="otherPlayers.length" class="party-players-list">
              <div
                v-for="p in otherPlayers"
                :key="p.id"
                class="party-player-row"
                :class="{ 'is-offline': !p.isConnected }"
              >
                <div style="display:flex; align-items:center; gap:10px; min-width:0; flex:1;">
                  <span
                    class="party-player-avatar"
                    :style="{ background: p.color + '33', border: '2px solid ' + p.color }"
                    aria-hidden="true"
                  >{{ p.avatar }}</span>
                  <div class="ppv-crew-meta">
                    <span class="ppv-crew-name">{{ p.name }}</span>
                    <span class="ppv-crew-status">{{ p.isConnected ? 'W pokoju' : 'Łączenie…' }}</span>
                  </div>
                </div>
                <span class="ppv-crew-score">{{ p.metaScore }} pkt</span>
              </div>
            </div>
            <p v-else class="ppv-lobby-sub" style="text-align:center;">
              Nikogo więcej jeszcze nie ma. Zeskanujcie QR z TV!
            </p>
          </section>

          <section class="party-phone-card">
            <div class="ppv-section-head">
              <h3 class="ppv-section-title">💣 Reaction Bomb Pad</h3>
              <span v-if="reactionCoolingDown" class="ppv-cooldown-pill">Chwila…</span>
            </div>
            <div class="reaction-pad-grid">
              <button
                v-for="item in REACTION_ITEMS"
                :key="'lb-' + item.label"
                type="button"
                class="reaction-pad-btn"
                :disabled="reactionCoolingDown"
                @click="triggerReaction(item)"
              >
                <span>{{ item.emoji }}</span>
                <span>{{ item.label }}</span>
              </button>
            </div>
          </section>

          <section class="party-phone-card">
            <div class="ppv-section-head">
              <h3 class="ppv-section-title">🔊 Mini Soundboard (trolluj TV)</h3>
              <span v-if="soundCoolingDown" class="ppv-cooldown-pill">Chwila…</span>
            </div>
            <div class="ppv-sb-grid">
              <button
                v-for="item in SOUNDBOARD_ITEMS"
                :key="item.id"
                type="button"
                class="sb-btn ppv-sb-btn"
                :disabled="soundCoolingDown"
                @click="triggerSoundboard(item)"
              >
                <span class="ppv-sb-emoji">{{ item.emoji }}</span>
                <span>{{ item.label }}</span>
              </button>
            </div>
          </section>
        </template>

        <!-- FAZA: W TRAKCIE GRY -->
        <template v-else-if="phase === 'inGame'">
          <component
            v-if="activePhoneComponent"
            :is="activePhoneComponent"
            :key="'pg-' + activeGameId"
            :hub="hub"
            :game="game"
          />
          <section v-else class="party-phone-card ppv-loading-card">
            <div style="font-size:2rem;" aria-hidden="true">🎮</div>
            <h2 class="ppv-lobby-headline">{{ hub.activeGameName || 'Ładowanie gry…' }}</h2>
            <p class="ppv-lobby-sub">Patrz na TV — kontroler zaraz wskoczy.</p>
          </section>
        </template>

        <!-- FAZA: POST GAME -->
        <template v-else-if="phase === 'postGame'">
          <section class="party-phone-card ppv-post-hero" :class="{ 'is-winner': myRank === 1 }">
            <span class="ppv-post-game-name">{{ postGame?.gameName || hub.activeGameName || 'Koniec gry' }}</span>
            <div class="ppv-rank-big">
              {{ myRank > 0 ? rankMedal(myRank) + ' ' + myRank + '. miejsce' : 'Koniec rundy!' }}
            </div>
            <p v-if="postGame?.winnerName" class="ppv-lobby-sub">
              Zwycięzca: <strong style="color:var(--p-gold);">{{ postGame.winnerName }}</strong>
            </p>

            <div class="ppv-stats-grid">
              <div class="ppv-stat-box">
                <span class="ppv-stat-label">Wynik gry</span>
                <span class="ppv-stat-val">{{ myGameScore }}</span>
              </div>
              <div class="ppv-stat-box">
                <span class="ppv-stat-label">Bonus nocy</span>
                <span class="ppv-stat-val is-delta">{{ formatDelta(myMetaDelta) }}</span>
              </div>
              <div class="ppv-stat-box">
                <span class="ppv-stat-label">Turniej</span>
                <span class="ppv-stat-val is-gold">{{ myTotalMetaScore }}</span>
              </div>
            </div>
          </section>

          <section v-if="myAwards.length" class="party-phone-card">
            <h3 class="ppv-section-title">🏅 Twoje awardy</h3>
            <div class="ppv-awards-list">
              <div
                v-for="(aw, idx) in myAwards"
                :key="'myaw-' + idx"
                class="award-card ppv-award-row"
              >
                <span class="ppv-award-icon" aria-hidden="true">{{ aw.icon || '🏆' }}</span>
                <div class="ppv-award-text">
                  <span class="ppv-award-title">{{ aw.title }}</span>
                  <span v-if="aw.subtitle" class="ppv-award-sub">{{ aw.subtitle }}</span>
                </div>
              </div>
            </div>
          </section>

          <section v-if="otherAwards.length" class="party-phone-card">
            <h3 class="ppv-section-title">Pozostałe nagrody</h3>
            <div class="ppv-awards-list">
              <div
                v-for="(aw, idx) in otherAwards"
                :key="'oaw-' + idx"
                class="award-card ppv-award-row"
                style="background:rgba(255,255,255,0.05); border-color:rgba(255,255,255,0.14);"
              >
                <span class="ppv-award-icon" aria-hidden="true">{{ aw.icon || '🏅' }}</span>
                <div class="ppv-award-text">
                  <span class="ppv-award-title">{{ aw.title }} — {{ aw.playerName }}</span>
                  <span v-if="aw.subtitle" class="ppv-award-sub">{{ aw.subtitle }}</span>
                </div>
              </div>
            </div>
          </section>

          <section v-if="postGame?.standings?.length" class="party-phone-card">
            <h3 class="ppv-section-title">Tabela końcowa</h3>
            <div class="party-players-list">
              <div
                v-for="s in postGame.standings"
                :key="s.playerId"
                class="party-player-row ppv-standing-row"
                :class="{ 'is-me': s.playerId === hub.myPlayerId }"
              >
                <div style="display:flex; align-items:center; gap:8px; min-width:0; flex:1;">
                  <span class="ppv-rank-num">{{ rankMedal(s.rank) }}</span>
                  <span
                    class="party-player-avatar"
                    :style="{ background: s.color + '33', border: '2px solid ' + s.color }"
                    aria-hidden="true"
                  >{{ s.avatar }}</span>
                  <div class="ppv-crew-meta">
                    <span class="ppv-crew-name">{{ s.playerName }}</span>
                    <span class="ppv-crew-status">{{ s.gameScore }} pkt ({{ formatDelta(s.metaDelta) }})</span>
                  </div>
                </div>
                <span class="ppv-crew-score">{{ s.totalMetaScore }}</span>
              </div>
            </div>
          </section>

          <section class="party-phone-card">
            <div class="ppv-section-head">
              <h3 class="ppv-section-title">💣 Reaguj na zwycięzcę</h3>
              <span v-if="reactionCoolingDown" class="ppv-cooldown-pill">Chwila…</span>
            </div>
            <div class="reaction-pad-grid">
              <button
                v-for="item in REACTION_ITEMS"
                :key="'pg-' + item.label"
                type="button"
                class="reaction-pad-btn"
                :disabled="reactionCoolingDown"
                @click="triggerReaction(item)"
              >
                <span>{{ item.emoji }}</span>
                <span>{{ item.label }}</span>
              </button>
            </div>
            <p class="ppv-lobby-sub" style="text-align:center;">
              Patrz na TV — host zaraz odpala rewanż albo wracamy do lobby.
            </p>
          </section>
        </template>
      </template>
    </div>
  `,
};
