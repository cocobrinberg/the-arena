// Tiny synthesized sound effects (no audio files needed).

let ctx: AudioContext | null = null;
let muted: boolean | null = null;

export function isMuted() {
  if (muted === null) {
    try {
      muted = typeof window !== "undefined" && window.localStorage.getItem("arena:muted") === "1";
    } catch {
      muted = false;
    }
  }
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem("arena:muted", m ? "1" : "0");
  } catch {}
}

function audio() {
  if (typeof window === "undefined" || isMuted()) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function noise(a: AudioContext, duration: number) {
  const buffer = a.createBuffer(1, Math.floor(a.sampleRate * duration), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buffer;
  return src;
}

function envelope(a: AudioContext, peak: number, attack: number, decay: number) {
  const g = a.createGain();
  const t = a.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(a.destination);
  return g;
}

export const sfx = {
  swing(heavy = false) {
    const a = audio();
    if (!a) return;
    const src = noise(a, 0.18);
    const filter = a.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(heavy ? 600 : 1400, a.currentTime);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 200 : 500, a.currentTime + 0.15);
    src.connect(filter).connect(envelope(a, heavy ? 0.25 : 0.15, 0.01, 0.15));
    src.start();
  },
  hit(heavy = false) {
    const a = audio();
    if (!a) return;
    const osc = a.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(heavy ? 140 : 220, a.currentTime);
    osc.frequency.exponentialRampToValueAtTime(50, a.currentTime + 0.15);
    osc.connect(envelope(a, heavy ? 0.6 : 0.4, 0.005, heavy ? 0.25 : 0.15));
    osc.start();
    osc.stop(a.currentTime + 0.3);
    const src = noise(a, 0.08);
    src.connect(envelope(a, 0.2, 0.002, 0.07));
    src.start();
  },
  block() {
    const a = audio();
    if (!a) return;
    const osc = a.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1200, a.currentTime);
    osc.frequency.exponentialRampToValueAtTime(700, a.currentTime + 0.1);
    osc.connect(envelope(a, 0.2, 0.002, 0.12));
    osc.start();
    osc.stop(a.currentTime + 0.15);
  },
  shoot() {
    const a = audio();
    if (!a) return;
    const osc = a.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(900, a.currentTime);
    osc.frequency.exponentialRampToValueAtTime(200, a.currentTime + 0.12);
    osc.connect(envelope(a, 0.08, 0.003, 0.1));
    osc.start();
    osc.stop(a.currentTime + 0.15);
  },
  cannon() {
    const a = audio();
    if (!a) return;
    const src = noise(a, 1.2);
    const filter = a.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 180;
    src.connect(filter).connect(envelope(a, 0.9, 0.01, 1.1));
    src.start();
    const osc = a.createOscillator();
    osc.frequency.setValueAtTime(70, a.currentTime);
    osc.frequency.exponentialRampToValueAtTime(30, a.currentTime + 0.8);
    osc.connect(envelope(a, 0.7, 0.005, 0.9));
    osc.start();
    osc.stop(a.currentTime + 1);
  },
  chime() {
    const a = audio();
    if (!a) return;
    [880, 1320, 1760].forEach((f, i) => {
      const osc = a.createOscillator();
      osc.type = "sine";
      osc.frequency.value = f;
      const g = a.createGain();
      const t = a.currentTime + i * 0.09;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(g).connect(a.destination);
      osc.start(t);
      osc.stop(t + 0.7);
    });
  },
  drum() {
    const a = audio();
    if (!a) return;
    const osc = a.createOscillator();
    osc.frequency.setValueAtTime(110, a.currentTime);
    osc.frequency.exponentialRampToValueAtTime(55, a.currentTime + 0.12);
    osc.connect(envelope(a, 0.35, 0.003, 0.18));
    osc.start();
    osc.stop(a.currentTime + 0.25);
  },
};
