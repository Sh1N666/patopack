import { reactive } from 'vue';
import { addToast } from '../store.js';
import { playSfx } from './partySound.js';

const SESSION_KEY = 'patopack_session_v1';
const BACKOFF_STEPS = [800, 1600, 3000, 6000, 10000];
const PING_INTERVAL_MS = 20000;
const MAX_REACTIONS = 18;

export const PARTY_AVATARS = ['💀', '🤡', '🦝', '👹', '🍺', '🦖', '💣', '🦆', '🦊', '👾'];
export const PARTY_COLORS = ['#ec4899', '#06b6d4', '#84cc16', '#facc15', '#f97316', '#a855f7'];

export const partyStore = reactive({
  connected: false,
  reconnecting: false,
  hub: null,
  game: null,
  curveHud: null,
  reactions: [],
  session: null,
  lastSound: null,
  error: null,
});

let ws = null;
let wsParams = null;
let manualClose = false;
let reconnectAttempt = 0;
let reconnectTimer = null;
let pingTimer = null;
let reactionSeq = 0;

// Non-reactive pub/sub for 30Hz Curve frames (avoids Vue reactivity overhead!)
const curveFrameListeners = new Set();

export function onCurveFrame(cb) {
  if (typeof cb !== 'function') return () => {};
  curveFrameListeners.add(cb);
  return () => {
    curveFrameListeners.delete(cb);
  };
}

function emitCurveFrame(frame) {
  for (const cb of curveFrameListeners) {
    try {
      cb(frame);
    } catch {
      // ignore canvas listener error
    }
  }
}

export function savePartySession(obj) {
  if (!obj || typeof obj !== 'object') {
    clearPartySession();
    return null;
  }
  const normalized = {
    roomCode: String(obj.roomCode || '').toUpperCase(),
    token: String(obj.token || ''),
    role: obj.role === 'host' ? 'host' : 'player',
    playerName: String(obj.playerName || ''),
    avatar: String(obj.avatar || '💀'),
    color: String(obj.color || '#ec4899'),
  };
  partyStore.session = normalized;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
  } catch {
    // ignore
  }
  return normalized;
}

export function loadPartySession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) {
      partyStore.session = null;
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.roomCode) {
      partyStore.session = null;
      return null;
    }
    const normalized = {
      roomCode: String(parsed.roomCode).toUpperCase(),
      token: String(parsed.token || ''),
      role: parsed.role === 'host' ? 'host' : 'player',
      playerName: String(parsed.playerName || ''),
      avatar: String(parsed.avatar || '💀'),
      color: String(parsed.color || '#ec4899'),
    };
    partyStore.session = normalized;
    return normalized;
  } catch {
    partyStore.session = null;
    return null;
  }
}

export function clearPartySession() {
  partyStore.session = null;
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

export function generatePartyToken() {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
}

function clearTimers() {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
}

function startPing() {
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
  }
  pingTimer = window.setInterval(() => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'ping' }));
      } catch {
        // ignore
      }
    }
  }, PING_INTERVAL_MS);
}

function pushReaction(data) {
  const id = ++reactionSeq;
  const x = 10 + Math.random() * 80;
  const drift = (Math.random() - 0.5) * 90;
  const item = {
    id,
    emoji: String(data.emoji || '💀'),
    label: String(data.label || ''),
    senderName: String(data.senderName || data.playerName || ''),
    color: String(data.color || '#ec4899'),
    x,
    drift,
  };
  partyStore.reactions.push(item);
  while (partyStore.reactions.length > MAX_REACTIONS) {
    partyStore.reactions.shift();
  }
  window.setTimeout(() => {
    const idx = partyStore.reactions.findIndex((r) => r.id === id);
    if (idx >= 0) partyStore.reactions.splice(idx, 1);
  }, 3200);
}

let prevPlayerCount = 0;
let prevPhaseKey = '';

function handleMessage(rawData) {
  let msg = null;
  try {
    msg = JSON.parse(rawData);
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;
  const type = String(msg.type || '').toLowerCase();

  if (type === 'pong') return;

  if (type === 'curve_frame') {
    if (msg.frame) emitCurveFrame(msg.frame);
    return;
  }

  if (type === 'curve_hud') {
    partyStore.curveHud = msg.hud || null;
    return;
  }

  if (type === 'party_state' || type === 'state') {
    const hub = msg.hub || null;
    const game = msg.game !== undefined ? msg.game : null;
    const isHostRole = wsParams && wsParams.role === 'host';

    if (isHostRole && hub) {
      const nextCount = Array.isArray(hub.players) ? hub.players.length : 0;
      if (prevPlayerCount > 0 && nextCount > prevPlayerCount) {
        playSfx('join');
      }
      prevPlayerCount = nextCount;

      const phaseKey = `${hub.phase || ''}|${hub.activeGameId || ''}|${game ? game.phase || '' : ''}`;
      if (prevPhaseKey && prevPhaseKey !== phaseKey) {
        if (hub.phase === 'postGame') {
          playSfx('fanfare');
        } else if (game && (game.phase === 'reveal' || game.phase === 'round_result' || game.phase === 'showcase')) {
          playSfx('reveal');
        }
      }
      prevPhaseKey = phaseKey;
    }

    partyStore.hub = hub;
    partyStore.game = game;
    if (!hub || hub.activeGameId !== 'curve') {
      partyStore.curveHud = null;
    }
    partyStore.error = null;
    return;
  }

  if (type === 'reaction') {
    pushReaction(msg);
    if (wsParams && wsParams.role === 'host') {
      playSfx('click');
    }
    return;
  }

  if (type === 'sound' || type === 'soundboard') {
    const sound = msg.sound || msg.name || '';
    if (sound) {
      partyStore.lastSound = { sound, senderName: msg.senderName || '', at: Date.now() };
      if (wsParams && wsParams.role === 'host') {
        playSfx(sound);
      }
    }
    return;
  }

  if (type === 'toast') {
    if (msg.message) addToast(msg.message, msg.level || 'info');
    return;
  }

  if (type === 'error') {
    const text = msg.message || 'Coś się wyjebało.';
    partyStore.error = text;
    addToast(text, 'error', 4200);
    return;
  }

  if (type === 'kicked') {
    manualClose = true;
    clearTimers();
    partyStore.connected = false;
    partyStore.reconnecting = false;
    partyStore.hub = null;
    partyStore.game = null;
    wsParams = null;
    clearPartySession();
    addToast(msg.message || 'Host wyjebał Cię z pokoju.', 'error', 5000);
  }
}

function buildWsUrl(params) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const q = new URLSearchParams();
  if (params.roomCode) q.set('room', String(params.roomCode).toUpperCase());
  if (params.role) q.set('role', params.role);
  if (params.token) q.set('token', params.token);
  if (params.name) q.set('name', params.name);
  if (params.avatar) q.set('avatar', params.avatar);
  if (params.color) q.set('color', params.color);
  return `${proto}//${window.location.host}/ws/party?${q.toString()}`;
}

function scheduleReconnect() {
  if (manualClose || !wsParams) return;
  clearTimers();
  partyStore.reconnecting = true;
  const delay = BACKOFF_STEPS[Math.min(reconnectAttempt, BACKOFF_STEPS.length - 1)];
  reconnectAttempt += 1;
  reconnectTimer = window.setTimeout(openSocket, delay);
}

function openSocket() {
  if (!wsParams || manualClose) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  let socket;
  try {
    socket = new WebSocket(buildWsUrl(wsParams));
  } catch {
    scheduleReconnect();
    return;
  }
  ws = socket;

  socket.onopen = () => {
    if (ws !== socket) return;
    partyStore.connected = true;
    partyStore.reconnecting = false;
    reconnectAttempt = 0;
    startPing();
  };

  socket.onmessage = (ev) => {
    if (ws !== socket) return;
    handleMessage(ev.data);
  };

  socket.onerror = () => {};

  socket.onclose = (ev) => {
    if (ws !== socket) return;
    ws = null;
    partyStore.connected = false;
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    if (manualClose) {
      partyStore.reconnecting = false;
      return;
    }
    if (ev.code === 1008 || ev.code === 4001 || ev.code === 4003 || ev.code === 4004) {
      partyStore.reconnecting = false;
      wsParams = null;
      partyStore.error = ev.reason || 'Nie można połączyć z pokojem.';
      if (ev.reason) addToast(ev.reason, 'warning', 4500);
      return;
    }
    scheduleReconnect();
  };
}

export function connectPartyWs({ roomCode, role = 'player', token = '', name = '', avatar = '', color = '' }) {
  const code = String(roomCode || '').trim().toUpperCase();
  if (!code) return;

  manualClose = true;
  clearTimers();
  if (ws) {
    const old = ws;
    ws = null;
    try {
      old.onclose = null;
      old.onmessage = null;
      old.onerror = null;
      old.close(1000, 'switch');
    } catch {
      // ignore
    }
  }

  prevPlayerCount = 0;
  prevPhaseKey = '';
  partyStore.hub = null;
  partyStore.game = null;
  partyStore.curveHud = null;
  partyStore.error = null;

  wsParams = {
    roomCode: code,
    role: role === 'host' ? 'host' : 'player',
    token: token || '',
    name: name || '',
    avatar: avatar || '',
    color: color || '',
  };
  manualClose = false;
  reconnectAttempt = 0;
  partyStore.connected = false;
  partyStore.reconnecting = true;
  openSocket();
}

export function disconnectPartyWs() {
  manualClose = true;
  wsParams = null;
  reconnectAttempt = 0;
  clearTimers();
  if (ws) {
    const old = ws;
    ws = null;
    try {
      old.onclose = null;
      old.onmessage = null;
      old.onerror = null;
      old.close(1000, 'disconnect');
    } catch {
      // ignore
    }
  }
  partyStore.connected = false;
  partyStore.reconnecting = false;
}

export function sendPartyCmd(type, payload = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    if (type !== 'ping' && type !== 'curve_input') {
      addToast('Brak połączenia z serwerem — trwa łączenie…', 'warning', 2500);
    }
    return false;
  }
  try {
    ws.send(JSON.stringify(Object.assign({ type }, payload || {})));
    return true;
  } catch {
    return false;
  }
}

export function sendGameAction(action, payload = {}) {
  return sendPartyCmd('game_action', { action, payload });
}

export function sendCurveInput(dir, boost) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify({ type: 'curve_input', dir: dir | 0, boost: Boolean(boost) }));
    return true;
  } catch {
    return false;
  }
}

export function sendReaction(emoji, label = '') {
  return sendPartyCmd('reaction', { emoji, label });
}

export function sendSoundboard(sound) {
  return sendPartyCmd('soundboard', { sound });
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wsParams && !manualClose) {
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        partyStore.reconnecting = true;
        openSocket();
      }
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (wsParams && !manualClose) {
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        partyStore.reconnecting = true;
        openSocket();
      }
    }
  });
}
