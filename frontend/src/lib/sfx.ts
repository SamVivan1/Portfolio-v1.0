// Firework sound, synthesised with Web Audio so there are no files to fetch. The pixel world emits an event when a
// shell launches and when it bursts; sound reaches the roof later than light, so both arrive after a delay that grows
// with the shell's distance, and they pan to where the shell is on screen.

export interface FireworkSound {
  kind: "launch" | "burst";
  /** -1 left .. 1 right of the screen */
  pan: number;
  /** 0..1, how much of the view the roof fills */
  gain: number;
  /** 0 close .. 1 far */
  depth: number;
}

const listeners = new Set<(e: FireworkSound) => void>();
export const emitFirework = (e: FireworkSound) => listeners.forEach((l) => l(e));
export const onFirework = (l: (e: FireworkSound) => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let echo: DelayNode | null = null;
let noise: AudioBuffer | null = null;

/** The shared context; only call after a user gesture. */
export function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    // the city throws the bang back: a short, darkening slap-back echo
    echo = ctx.createDelay(1);
    echo.delayTime.value = 0.21;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const dark = ctx.createBiquadFilter();
    dark.type = "lowpass";
    dark.frequency.value = 700;
    echo.connect(dark).connect(fb).connect(echo);
    dark.connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Mute at once, cutting off bangs and crackles already scheduled. */
export const silence = () => void ctx?.suspend();

const out = (c: AudioContext, pan: number, gain: number, wet = 0) => {
  const g = c.createGain();
  g.gain.value = gain;
  const p = c.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  g.connect(p).connect(master!);
  if (wet) {
    const w = c.createGain();
    w.gain.value = wet;
    p.connect(w).connect(echo!);
  }
  return g;
};

const burstOfNoise = (c: AudioContext, at: number, dur: number, dest: AudioNode, filter: BiquadFilterType, from: number, to: number, peak: number) => {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.7 + Math.random() * 0.6;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(from, at);
  f.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(dest);
  src.start(at, Math.random() * 1.5, dur + 0.05);
};

export function playFirework(e: FireworkSound) {
  const c = audio();
  const delay = 0.15 + e.depth * 0.55;
  const level = e.gain * (1 - e.depth * 0.55);
  if (level < 0.02) return;
  const t = c.currentTime + delay;

  if (e.kind === "launch") {
    const o = out(c, e.pan, level);
    // the mortar's thump, then the shell hissing up
    const thump = c.createOscillator();
    const tg = c.createGain();
    thump.frequency.setValueAtTime(90, t);
    thump.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    tg.gain.setValueAtTime(0.5, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    thump.connect(tg).connect(o);
    thump.start(t);
    thump.stop(t + 0.2);
    burstOfNoise(c, t + 0.02, 0.42, o, "bandpass", 700, 2600, 0.12);
    // some shells whistle on the way up
    if (Math.random() < 0.45) {
      const w = c.createOscillator();
      const wg = c.createGain();
      w.type = "triangle";
      w.frequency.setValueAtTime(1100, t + 0.03);
      w.frequency.exponentialRampToValueAtTime(2300 + Math.random() * 500, t + 0.42);
      wg.gain.setValueAtTime(0.0001, t + 0.03);
      wg.gain.exponentialRampToValueAtTime(0.045, t + 0.12);
      wg.gain.exponentialRampToValueAtTime(0.0001, t + 0.44);
      w.connect(wg).connect(o);
      w.start(t + 0.03);
      w.stop(t + 0.46);
    }
    return;
  }

  // the bang: a low punch under a crack of filtered noise, echoing off the buildings
  const o = out(c, e.pan, level, 0.55);
  const punch = c.createOscillator();
  const pg = c.createGain();
  punch.frequency.setValueAtTime(70, t);
  punch.frequency.exponentialRampToValueAtTime(32, t + 0.5);
  pg.gain.setValueAtTime(0.0001, t);
  pg.gain.exponentialRampToValueAtTime(0.9, t + 0.008);
  pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  punch.connect(pg).connect(o);
  punch.start(t);
  punch.stop(t + 0.75);
  burstOfNoise(c, t, 1.3 - e.depth * 0.4, o, "lowpass", 2400 - e.depth * 1200, 120, 0.7);
  // the stars crackling out a second and a half later, as they do on screen
  const crackle = out(c, e.pan, level * 0.5);
  for (let i = 0; i < 26; i++) {
    const at = t + 1.35 + Math.random() * 0.6;
    burstOfNoise(c, at, 0.012 + Math.random() * 0.02, crackle, "highpass", 2500 + Math.random() * 3000, 1800, 0.25 + Math.random() * 0.5);
  }
}
