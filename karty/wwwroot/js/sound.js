const MUTE_KEY = 'karty_sound_muted_v1';

let audioCtx = null;
let muted = readMuteState();

function readMuteState() {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuteState(val) {
  try {
    window.localStorage.setItem(MUTE_KEY, val ? '1' : '0');
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function getContext() {
  if (muted) return null;
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

// Unlock audio cleanly on first pointer/key gesture
if (typeof window !== 'undefined') {
  const unlock = () => {
    if (!muted && audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

function makeNoiseBuffer(ctx, durationSec) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function playCardFlick(ctx, startTime, pitchHz = 1200, volume = 0.08) {
  const src = ctx.createBufferSource();
  src.buffer = makeNoiseBuffer(ctx, 0.075);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(pitchHz, startTime);
  filter.frequency.exponentialRampToValueAtTime(pitchHz * 2.1, startTime + 0.06);
  filter.Q.setValueAtTime(2.2, startTime);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.075);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  src.start(startTime);
  src.stop(startTime + 0.08);
}

function playTone(ctx, startTime, freqStart, freqEnd, duration, type = 'triangle', volume = 0.09) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, startTime);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + duration);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  writeMuteState(muted);
  if (!muted) {
    const ctx = getContext();
    if (ctx) {
      playTone(ctx, ctx.currentTime, 520, 680, 0.09, 'sine', 0.05);
    }
  }
  return muted;
}

export function playDeal() {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playCardFlick(ctx, now, 950, 0.085);
  playCardFlick(ctx, now + 0.085, 1180, 0.07);
  playCardFlick(ctx, now + 0.17, 1420, 0.06);
  playTone(ctx, now + 0.16, 330, 440, 0.12, 'triangle', 0.045);
}

export function playSubmit() {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playCardFlick(ctx, now, 650, 0.09);
  playTone(ctx, now, 210, 95, 0.095, 'triangle', 0.11);
  playTone(ctx, now + 0.05, 520, 660, 0.11, 'sine', 0.055);
}

export function playReveal() {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playCardFlick(ctx, now, 1100, 0.075);
  playTone(ctx, now + 0.03, 392, 392, 0.22, 'triangle', 0.075);
  playTone(ctx, now + 0.10, 587.33, 587.33, 0.28, 'sine', 0.065);
}

export function playWin() {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const t = now + idx * 0.095;
    playTone(ctx, t, freq, freq, idx === notes.length - 1 ? 0.55 : 0.24, 'triangle', 0.085);
    playTone(ctx, t, freq * 2, freq * 2, idx === notes.length - 1 ? 0.42 : 0.14, 'sine', 0.025);
  });
}

export function playTick() {
  const ctx = getContext();
  if (!ctx) return;
  const now = ctx.currentTime;
  playTone(ctx, now, 1120, 760, 0.045, 'square', 0.028);
}
