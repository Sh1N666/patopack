import { isMuted } from '../sound.js';

let audioCtx = null;

function getCtx() {
  if (isMuted()) return null;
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

if (typeof window !== 'undefined') {
  const unlock = () => {
    if (!isMuted() && audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true, once: true });
  window.addEventListener('keydown', unlock, { passive: true, once: true });
}

function makeNoiseBuffer(ctx, durationSec) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function tone(ctx, t, f0, f1, dur, type = 'triangle', vol = 0.08) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  }
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

function noiseBurst(ctx, t, dur, filterType, freq0, freq1, q, vol) {
  const src = ctx.createBufferSource();
  src.buffer = makeNoiseBuffer(ctx, dur);
  const f = ctx.createBiquadFilter();
  f.type = filterType;
  f.frequency.setValueAtTime(freq0, t);
  if (freq1 !== freq0) {
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t + dur);
  }
  f.Q.setValueAtTime(q, t);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f);
  f.connect(g);
  g.connect(ctx.destination);
  src.start(t);
  src.stop(t + dur + 0.03);
}

export const SOUNDBOARD_ITEMS = [
  { id: 'airhorn', label: 'TRĄBKA', emoji: '📣' },
  { id: 'vineBoom', label: 'BOOM', emoji: '💥' },
  { id: 'sadTrombone', label: 'PORAŻKA', emoji: '🎺' },
  { id: 'siren', label: 'PSY!', emoji: '🚨' },
  { id: 'shatter', label: 'SZKŁO', emoji: '🔨' },
  { id: 'drumroll', label: 'WERBEL', emoji: '🥁' },
  { id: 'fanfare', label: 'FANFARY', emoji: '🏆' },
  { id: 'buzzer', label: 'BŁĄD', emoji: '❌' },
  { id: 'organSting', label: 'DRAMAT', emoji: '🎹' },
];

export const REACTION_ITEMS = [
  { emoji: '💀', label: 'ZGON' },
  { emoji: '🤡', label: 'KLAUN' },
  { emoji: '🚨', label: 'PSY' },
  { emoji: '🔥', label: 'ROZJEBAŁ' },
  { emoji: '🍻', label: 'CHLEJ' },
  { emoji: '💩', label: 'GÓWNO' },
];

export function playSfx(name) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime;

  switch (name) {
    case 'airhorn': {
      const freqs = [311.13, 392.0, 466.16, 622.25];
      [0, 0.16, 0.34].forEach((offset, idx) => {
        const dur = idx === 2 ? 0.55 : 0.13;
        freqs.forEach((f) => {
          tone(ctx, now + offset, f * 0.99, f * 1.01, dur, 'sawtooth', 0.04);
        });
      });
      break;
    }
    case 'vineBoom': {
      tone(ctx, now, 130, 34, 0.55, 'sine', 0.32);
      tone(ctx, now, 68, 28, 0.45, 'triangle', 0.18);
      noiseBurst(ctx, now, 0.18, 'lowpass', 380, 90, 1.5, 0.14);
      break;
    }
    case 'sadTrombone': {
      const notes = [
        [293.66, 284, 0.28],
        [277.18, 268, 0.28],
        [261.63, 254, 0.28],
        [246.94, 215, 0.72],
      ];
      let t = now;
      notes.forEach(([f0, f1, d]) => {
        tone(ctx, t, f0, f1, d, 'sawtooth', 0.07);
        tone(ctx, t, f0 * 0.5, f1 * 0.5, d, 'triangle', 0.06);
        t += d + 0.03;
      });
      break;
    }
    case 'siren': {
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.46;
        tone(ctx, t, 640, 1080, 0.23, 'sawtooth', 0.055);
        tone(ctx, t + 0.23, 1080, 640, 0.23, 'sawtooth', 0.055);
      }
      break;
    }
    case 'shatter': {
      noiseBurst(ctx, now, 0.09, 'highpass', 2400, 5200, 1.8, 0.16);
      [3400, 4120, 5180, 2900, 6200, 4600].forEach((f, i) => {
        tone(ctx, now + i * 0.032, f, f * 0.72, 0.16, 'triangle', 0.04);
      });
      break;
    }
    case 'drumroll': {
      for (let i = 0; i < 16; i++) {
        const t = now + i * 0.055;
        const vol = 0.04 + (i / 16) * 0.08;
        noiseBurst(ctx, t, 0.045, 'bandpass', 1800, 2600, 1.5, vol);
      }
      tone(ctx, now + 0.92, 160, 75, 0.22, 'sine', 0.14);
      break;
    }
    case 'rouletteTick': {
      tone(ctx, now, 1180, 740, 0.045, 'square', 0.04);
      break;
    }
    case 'fanfare': {
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((f, i) => {
        tone(ctx, now + i * 0.09, f, f, i === chord.length - 1 ? 0.65 : 0.22, 'triangle', 0.09);
        tone(ctx, now + i * 0.09, f * 0.5, f * 0.5, 0.25, 'sawtooth', 0.025);
      });
      break;
    }
    case 'crash': {
      tone(ctx, now, 180, 42, 0.28, 'sawtooth', 0.12);
      noiseBurst(ctx, now, 0.24, 'bandpass', 900, 180, 1.2, 0.14);
      break;
    }
    case 'powerup': {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        tone(ctx, now + i * 0.045, f, f * 1.12, 0.12, 'square', 0.04);
      });
      break;
    }
    case 'countdown': {
      tone(ctx, now, 880, 660, 0.08, 'square', 0.045);
      break;
    }
    case 'buzzer': {
      tone(ctx, now, 155, 130, 0.36, 'sawtooth', 0.09);
      tone(ctx, now, 162, 138, 0.36, 'square', 0.06);
      break;
    }
    case 'organSting': {
      const notes = [146.83, 174.61, 207.65, 293.66];
      notes.forEach((f) => {
        tone(ctx, now, f, f * 0.995, 0.85, 'sawtooth', 0.045);
        tone(ctx, now, f * 2, f * 1.99, 0.72, 'triangle', 0.03);
      });
      break;
    }
    case 'join': {
      tone(ctx, now, 440, 587.33, 0.11, 'triangle', 0.07);
      tone(ctx, now + 0.09, 587.33, 880, 0.16, 'sine', 0.07);
      break;
    }
    case 'submit': {
      tone(ctx, now, 320, 480, 0.09, 'triangle', 0.065);
      tone(ctx, now + 0.05, 580, 740, 0.11, 'sine', 0.05);
      break;
    }
    case 'reveal': {
      tone(ctx, now, 392, 392, 0.18, 'triangle', 0.07);
      tone(ctx, now + 0.08, 523.25, 659.25, 0.34, 'sine', 0.075);
      break;
    }
    case 'click':
    default: {
      tone(ctx, now, 680, 520, 0.04, 'triangle', 0.045);
      break;
    }
  }
}
