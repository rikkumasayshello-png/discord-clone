// Synthesized UI sounds using the Web Audio API — no audio assets needed.

let ctx: AudioContext | null = null;
let muted = false;

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function setSoundsMuted(v: boolean) {
  muted = v;
}
export function soundsMuted() {
  return muted;
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', gain = 0.08, slideTo?: number) {
  const c = ac();
  if (!c || muted) return;
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.04);
}

function noise(start: number, dur: number, gain = 0.05) {
  const c = ac();
  if (!c || muted) return;
  const t0 = c.currentTime + start;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource();
  src.buffer = buf;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1400;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(filter);
  filter.connect(g);
  g.connect(c.destination);
  src.start(t0);
}

export const sounds = {
  join() {
    tone(440, 0, 0.11, 'sine', 0.07);
    tone(660, 0.09, 0.16, 'sine', 0.07);
  },
  leave() {
    tone(660, 0, 0.1, 'sine', 0.07);
    tone(392, 0.08, 0.18, 'sine', 0.07);
  },
  mute() {
    tone(320, 0, 0.08, 'square', 0.025, 300);
  },
  unmute() {
    tone(520, 0, 0.09, 'square', 0.025, 560);
  },
  deafen() {
    tone(300, 0, 0.09, 'triangle', 0.05, 240);
  },
  undeafen() {
    tone(400, 0, 0.09, 'triangle', 0.05, 520);
  },
  ringtone() {
    // incoming call chime (repeats via caller)
    tone(784, 0, 0.22, 'sine', 0.08);
    tone(988, 0.18, 0.22, 'sine', 0.08);
    tone(784, 0.5, 0.22, 'sine', 0.08);
    tone(988, 0.68, 0.3, 'sine', 0.08);
  },
  outgoingRing() {
    tone(480, 0, 0.35, 'sine', 0.05);
    tone(440, 0.4, 0.35, 'sine', 0.05);
  },
  message() {
    tone(880, 0, 0.07, 'sine', 0.035);
    tone(1175, 0.05, 0.1, 'sine', 0.03);
  },
  mention() {
    tone(988, 0, 0.1, 'sine', 0.07);
    tone(1319, 0.09, 0.16, 'sine', 0.07);
  },
  pop() {
    noise(0, 0.06, 0.04);
  },
  stream() {
    tone(523, 0, 0.12, 'triangle', 0.06);
    tone(659, 0.1, 0.12, 'triangle', 0.06);
    tone(784, 0.2, 0.2, 'triangle', 0.06);
  },
  error() {
    tone(220, 0, 0.12, 'sawtooth', 0.04, 170);
  },
};
