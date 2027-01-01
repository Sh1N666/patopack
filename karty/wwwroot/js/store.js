import { reactive } from 'vue';
import {
  isMuted,
  toggleMute,
  playDeal,
  playReveal,
  playWin,
  playTick,
} from './sound.js';

const SESSION_KEY = 'karty_session_v1';
const BACKOFF_STEPS = [1000, 2000, 4000, 8000, 10000];
const PING_INTERVAL_MS = 25000;
const MAX_TOASTS = 5;

export function parseRoute(pathname = window.location.pathname) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/';
  if (clean === '/') {
    return { view: 'landing', code: '' };
  }
  if (clean === '/decks') {
    return { view: 'decks', code: '' };
  }
  const partyHostMatch = clean.match(/^\/party\/host\/([A-Za-z0-9]{2,12})$/);
  if (partyHostMatch) {
    return { view: 'party_host', code: partyHostMatch[1].toUpperCase() };
  }
  const partyJoinMatch = clean.match(/^\/party\/join\/([A-Za-z0-9]{2,12})$/);
  if (partyJoinMatch) {
    return { view: 'party_join', code: partyJoinMatch[1].toUpperCase() };
  }
  const hostMatch = clean.match(/^\/host\/([A-Za-z0-9]{2,12})$/);
  if (hostMatch) {
    return { view: 'host', code: hostMatch[1].toUpperCase() };
  }
  const joinMatch = clean.match(/^\/join\/([A-Za-z0-9]{2,12})$/);
  if (joinMatch) {
    return { view: 'join', code: joinMatch[1].toUpperCase() };
  }
  return { view: 'landing', code: '' };
}

export const store = reactive({
  route: parseRoute(typeof window !== 'undefined' ? window.location.pathname : '/'),
  connected: false,
  reconnecting: false,
  room: null,
  session: null,
  network: null,
  toasts: [],
  soundMuted: isMuted(),
});

// Internal WebSocket & sound tracking state
let ws = null;
let wsParams = null;
let manualClose = false;
let reconnectAttempt = 0;
let reconnectTimer = null;
let pingTimer = null;
let toastSeq = 0;

let prevRoomCode = null;
let prevPhase = null;
let prevRound = 0;
let prevTimer = null;
let prevRevealedCount = 0;

export function syncRouteFromLocation() {
  const next = parseRoute(window.location.pathname);
  store.route.view = next.view;
  store.route.code = next.code;
  return next;
}

export function navigate(path, options = {}) {
  const target = path && path.startsWith('/') ? path : '/';
  if (typeof window !== 'undefined' && window.location.pathname + window.location.search !== target) {
    if (options.replace) {
      window.history.replaceState({}, '', target);
    } else {
      window.history.pushState({}, '', target);
    }
  }
  const qIdx = target.indexOf('?');
  const pathOnly = qIdx >= 0 ? target.slice(0, qIdx) : target;
  const next = parseRoute(pathOnly);
  store.route.view = next.view;
  store.route.code = next.code;
}

export function saveSession(obj) {
  if (!obj || typeof obj !== 'object') {
    clearSession();
    return null;
  }
  const normalized = {
    roomCode: String(obj.roomCode || '').toUpperCase(),
    token: obj.token || '',
    role: obj.role === 'host' ? 'host' : 'player',
    playerName: obj.playerName || obj.name || '',
  };
  store.session = normalized;
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function loadSession() {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) {
      store.session = null;
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.roomCode) {
      store.session = null;
      return null;
    }
    const normalized = {
      roomCode: String(parsed.roomCode).toUpperCase(),
      token: parsed.token || '',
      role: parsed.role === 'host' ? 'host' : 'player',
      playerName: parsed.playerName || parsed.name || '',
    };
    store.session = normalized;
    return normalized;
  } catch {
    store.session = null;
    return null;
  }
}

export function clearSession() {
  store.session = null;
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

export function removeToast(id) {
  const idx = store.toasts.findIndex((t) => t.id === id);
  if (idx >= 0) {
    store.toasts.splice(idx, 1);
  }
}

export function addToast(msg, level = 'info', durationMs = 3800) {
  const text = String(msg || '').trim();
  if (!text) return null;
  const id = ++toastSeq;
  store.toasts.push({ id, message: text, level });
  while (store.toasts.length > MAX_TOASTS) {
    store.toasts.shift();
  }
  if (durationMs > 0) {
    window.setTimeout(() => removeToast(id), durationMs);
  }
  return id;
}

export function toggleSoundMute() {
  store.soundMuted = toggleMute();
  return store.soundMuted;
}

export function setRoom(roomSnapshot) {
  if (!roomSnapshot || typeof roomSnapshot !== 'object') {
    store.room = null;
    prevRoomCode = null;
    prevPhase = null;
    prevRound = 0;
    prevTimer = null;
    prevRevealedCount = 0;
    return;
  }

  const nextCode = roomSnapshot.roomCode || '';
  const nextPhase = roomSnapshot.phase || '';
  const nextRound = Number(roomSnapshot.roundNumber || 0);
  const nextTimer = typeof roomSnapshot.timerRemaining === 'number' ? roomSnapshot.timerRemaining : null;
  const nextRevealedCount = Array.isArray(roomSnapshot.submissions)
    ? roomSnapshot.submissions.filter((s) => s && s.revealed).length
    : 0;

  const isSameRoom = prevRoomCode && prevRoomCode === nextCode;
  if (isSameRoom) {
    if (nextPhase !== prevPhase) {
      if (nextPhase === 'playing') {
        playDeal();
      } else if (nextPhase === 'judging') {
        playReveal();
      } else if (nextPhase === 'roundResult' || nextPhase === 'gameOver') {
        playWin();
      }
    } else if (nextPhase === 'playing' && nextRound > prevRound && prevRound > 0) {
      playDeal();
    } else if (nextPhase === 'judging' && nextRevealedCount > prevRevealedCount) {
      playReveal();
    }

    if (
      (nextPhase === 'playing' || nextPhase === 'judging') &&
      nextTimer !== null &&
      prevTimer !== null &&
      nextTimer > 0 &&
      nextTimer <= 10 &&
      nextTimer < prevTimer
    ) {
      playTick();
    }
  }

  prevRoomCode = nextCode;
  prevPhase = nextPhase;
  prevRound = nextRound;
  prevTimer = nextTimer;
  prevRevealedCount = nextRevealedCount;

  store.room = roomSnapshot;
}

export async function refreshNetwork() {
  try {
    const res = await fetch('/api/network', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    store.network = data;
    return data;
  } catch {
    return null;
  }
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
      sendCmd('ping', {});
    }
  }, PING_INTERVAL_MS);
}

function buildWsUrl(params) {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams();
  if (params.roomCode) query.set('room', String(params.roomCode).toUpperCase());
  if (params.token) query.set('token', String(params.token));
  if (params.role) query.set('role', String(params.role));
  if (params.name) query.set('name', String(params.name));
  return `${proto}//${window.location.host}/ws?${query.toString()}`;
}

function handleServerMessage(rawData) {
  let msg = null;
  try {
    msg = JSON.parse(rawData);
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;

  const type = String(msg.type || '').toLowerCase();

  if (type === 'pong') {
    return;
  }

  // Direct snapshot without wrapper envelope
  if (!type && msg.roomCode && msg.phase) {
    setRoom(msg);
    return;
  }

  if (type === 'state' || type === 'room_state' || type === 'snapshot' || type === 'room') {
    const snap = msg.room || msg.state || msg.snapshot || msg.payload || msg.data || msg;
    if (snap && typeof snap === 'object' && snap.roomCode) {
      setRoom(snap);
    }
    return;
  }

  if (type === 'session' || type === 'welcome' || type === 'joined' || type === 'auth') {
    const nextToken = msg.token || (msg.payload && msg.payload.token) || (wsParams && wsParams.token) || '';
    const nextCode = msg.roomCode || (wsParams && wsParams.roomCode) || '';
    const nextRole = msg.role || (wsParams && wsParams.role) || 'player';
    const nextName = msg.playerName || msg.name || (wsParams && wsParams.name) || '';
    if (nextCode && nextToken) {
      if (wsParams) {
        wsParams.token = nextToken;
        if (nextName) wsParams.name = nextName;
      }
      saveSession({
        roomCode: nextCode,
        token: nextToken,
        role: nextRole,
        playerName: nextName,
      });
    }
    const snap = msg.room || msg.state || msg.snapshot;
    if (snap && typeof snap === 'object' && snap.roomCode) {
      setRoom(snap);
    }
    return;
  }

  if (type === 'kicked') {
    manualClose = true;
    clearTimers();
    store.reconnecting = false;
    store.connected = false;
    wsParams = null;
    clearSession();
    setRoom(null);
    addToast(msg.message || 'Zostałeś usunięty z pokoju.', 'error', 5500);
    navigate('/');
    return;
  }

  if (type === 'error') {
    const errText = msg.message || msg.error || (msg.payload && msg.payload.message) || 'Wystąpił błąd.';
    addToast(errText, 'error', 4800);
    return;
  }

  if (type === 'toast' || type === 'info' || type === 'notice' || type === 'notification' || type === 'warning' || type === 'success') {
    const level = msg.level || (type === 'warning' || type === 'success' ? type : 'info');
    const text = msg.message || (msg.payload && msg.payload.message) || '';
    if (text) addToast(text, level);
    return;
  }

  // Fallback: if message carries a nested room snapshot
  if (msg.room && typeof msg.room === 'object' && msg.room.roomCode) {
    setRoom(msg.room);
  }
}

function scheduleReconnect() {
  if (manualClose || !wsParams) return;
  clearTimers();
  store.reconnecting = true;
  const delay = BACKOFF_STEPS[Math.min(reconnectAttempt, BACKOFF_STEPS.length - 1)];
  reconnectAttempt += 1;
  reconnectTimer = window.setTimeout(() => {
    openSocket();
  }, delay);
}

function openSocket() {
  if (!wsParams || manualClose) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const url = buildWsUrl(wsParams);
  let socket;
  try {
    socket = new WebSocket(url);
  } catch {
    scheduleReconnect();
    return;
  }

  ws = socket;

  socket.onopen = () => {
    if (ws !== socket) return;
    store.connected = true;
    store.reconnecting = false;
    reconnectAttempt = 0;
    startPing();
  };

  socket.onmessage = (event) => {
    if (ws !== socket) return;
    handleServerMessage(event.data);
  };

  socket.onerror = () => {
    // onclose will handle reconnect scheduling
  };

  socket.onclose = (event) => {
    if (ws !== socket) return;
    ws = null;
    store.connected = false;
    if (pingTimer !== null) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
    if (manualClose) {
      store.reconnecting = false;
      return;
    }
    // Non-recoverable close codes (room missing / unauthorized / policy violation)
    if (event.code === 1008 || event.code === 4001 || event.code === 4003 || event.code === 4004) {
      store.reconnecting = false;
      wsParams = null;
      if (event.reason) {
        addToast(event.reason, 'warning', 4500);
      }
      return;
    }
    scheduleReconnect();
  };
}

export function connectWs({ roomCode, token = '', role = 'player', name = '' }) {
  const normalizedCode = String(roomCode || '').trim().toUpperCase();
  if (!normalizedCode) return;

  // Close previous socket cleanly without triggering reconnect
  manualClose = true;
  clearTimers();
  if (ws) {
    const old = ws;
    ws = null;
    try {
      old.onclose = null;
      old.onmessage = null;
      old.onerror = null;
      old.close(1000, 'Switching connection');
    } catch {
      // ignore close errors
    }
  }

  if (prevRoomCode && prevRoomCode !== normalizedCode) {
    setRoom(null);
  }

  wsParams = {
    roomCode: normalizedCode,
    token: token || '',
    role: role === 'host' ? 'host' : 'player',
    name: name || '',
  };
  manualClose = false;
  reconnectAttempt = 0;
  store.connected = false;
  store.reconnecting = true;
  openSocket();
}

export function disconnectWs() {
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
      old.close(1000, 'Client disconnect');
    } catch {
      // ignore close errors
    }
  }
  store.connected = false;
  store.reconnecting = false;
}

export function sendCmd(type, payload = {}) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    if (type !== 'ping') {
      addToast('Brak połączenia z serwerem — trwa ponowne łączenie…', 'warning');
    }
    return false;
  }
  const message = Object.assign({ type }, payload && typeof payload === 'object' ? payload : {});
  try {
    ws.send(JSON.stringify(message));
    return true;
  } catch {
    return false;
  }
}

// Immediate reconnect on tab focus / network return
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wsParams && !manualClose) {
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        reconnectAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        store.reconnecting = true;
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
        store.reconnecting = true;
        openSocket();
      }
    }
  });
}
