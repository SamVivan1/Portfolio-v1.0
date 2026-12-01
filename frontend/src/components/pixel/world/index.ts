import { clamp } from "../../../lib/chapters";
import { emitFirework } from "../../../lib/sfx";
import {
  clearFrame,
  composite,
  createFrame,
  createFx,
  PAL,
  painterFor,
  rand,
} from "../../../lib/pixelfx/core/index.js";
import * as campfireFx from "../../../lib/pixelfx/fx/fire/campfire.js";
import * as candleFx from "../../../lib/pixelfx/fx/fire/candle.js";
import * as fireworkFx from "../../../lib/pixelfx/fx/explosions/firework-burst.js";
import * as burstFx from "../../../lib/pixelfx/fx/pickups/collect-burst.js";
import { avatarSprite, drawAvatar, type AvatarSprite } from "./avatar";
import { floorShadow, lightsAt, lightView, occluders, seenBy, shadeSprite, type Light, type RGB } from "./lighting";
import {
  ART,
  ART_H,
  ART_W,
  BEACON,
  BULBS,
  FG_H,
  FG_SPEED,
  FLOOR,
  INK,
  LAMPS,
  LIGHT,
  PARALLAX,
  RACK_LEDS,
  RAMP,
  ROOF_X,
  SEAT,
  TOWER_FAN,
  drawPrinter,
  paintBackdrop,
  paintBase,
  paintForeground,
  paintWorld,
} from "./art";

export { ART };

type Frame = ReturnType<typeof createFrame>;
// composite's JS default (bg = null) makes TS infer null only; it takes a color number or a backdrop too
const compose = composite as (f: Frame, out: Uint8ClampedArray, bg: number | Uint32Array | null, lightK?: number) => void;
type Fx = ReturnType<typeof createFx>;
type P = ReturnType<typeof painterFor>;

// ---- the static world, painted once into layers ------------------------------------------------------------------

/** RGBA pixels as little-endian u32 (0xAABBGGRR), transparent where nothing was painted. */
interface Layer {
  px: Uint32Array;
  w: number;
}

const paintFrame = (w: number, h: number, paint: (p: P) => void, x0 = 0) => {
  const frame = createFrame(w, h);
  const p = painterFor(frame);
  p.place(-x0, 0);
  paint(p);
  return frame;
};
/** lightK 0 keeps colour only: what the shadow mask compares. */
const toLayer = (frame: Frame, lightK = 1): Layer => {
  const bytes = new Uint8ClampedArray(frame.w * frame.h * 4);
  compose(frame, bytes, null, lightK);
  return { px: new Uint32Array(bytes.buffer), w: frame.w };
};
const bake = (w: number, h: number, paint: (p: P) => void, x0 = 0) => toLayer(paintFrame(w, h, paint, x0));

/** top over under, both 0xAABBGGRR; under is opaque. */
const over = (top: number, under: number) => {
  const a = top >>> 24;
  if (a === 255) return top;
  if (a === 0) return under;
  const f = a / 255;
  const g = 1 - f;
  const r = (top & 255) * f + (under & 255) * g;
  const gr = ((top >>> 8) & 255) * f + ((under >>> 8) & 255) * g;
  const b = ((top >>> 16) & 255) * f + ((under >>> 16) & 255) * g;
  return 0xff000000 | (b << 16) | (gr << 8) | r;
};

const ROOF_W = ART_W - ROOF_X;
const FG_W = Math.ceil(ART_W * FG_SPEED) + 600;
const VOID_PX = 0xff090405 | 0;
let layers: { base: Layer; mask: Uint8Array; roof: Layer[]; fg: Layer } | null = null;
let worldCanvas: HTMLCanvasElement | null = null;

const getLayers = () => {
  if (layers) return layers;
  const base = paintFrame(ART_W, ART_H, paintBase);
  const backdrop = toLayer(paintFrame(ART_W, ART_H, paintBackdrop), 0);
  return (layers = {
    base: toLayer(base),
    mask: occluders(toLayer(base, 0).px, backdrop.px),
    roof: PARALLAX.map(([, paint]) => bake(ROOF_W, ART_H, paint, ROOF_X)),
    fg: bake(FG_W, FG_H, (p) => paintForeground(p, FG_W)),
  });
};

/** The static world at art resolution (ART_W x ART_H): one art pixel is ART layout units. */
export const getWorldCanvas = (): HTMLCanvasElement => {
  if (worldCanvas) return worldCanvas;
  const canvas = document.createElement("canvas");
  canvas.width = ART_W;
  canvas.height = ART_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not create the pixel world canvas.");
  // the poster's world has the printer mid-job; the live view draws it every frame instead
  const frame = createFrame(ART_W, ART_H);
  const p = painterFor(frame);
  p.place(0, 0);
  paintWorld(p);
  drawPrinter(p, 0.7, 0);
  drawAvatar(p, SEAT[0], SEAT[1], "sit", true);
  const bytes = new Uint8ClampedArray(ART_W * ART_H * 4);
  compose(frame, bytes, 0xff000000 | 0);
  ctx.putImageData(new ImageData(bytes, ART_W, ART_H), 0, 0);
  worldCanvas = canvas;
  return canvas;
};

// ---- the live layer ----------------------------------------------------------------------------------------------

interface ViewOptions {
  /** camera position and view top, in layout units */
  cameraX: number;
  viewY: number;
  time: number;
  moving: boolean;
  /** -1 walking left, 1 walking right */
  direction: number;
  /** avatar position from the view's left edge, in layout units */
  avatarX: number;
  showAvatar: boolean;
  reduced: boolean;
  chapter: number;
}

const WINDOW = { x: 30, y: 100, w: 110, h: 130 };
const drops = Array.from({ length: 40 }, (_, i) => ({
  x: rand(i, 1, 40) * WINDOW.w,
  y: rand(i, 2, 40) * WINDOW.h,
  speed: 70 + rand(i, 3, 40) * 60,
  len: 2 + Math.floor(rand(i, 4, 40) * 3),
  near: rand(i, 5, 40) > 0.7,
}));
const twinkles = Array.from({ length: 24 }, (_, i) => ({
  x: 1500 + rand(i, 1, 90) * 450,
  y: 12 + rand(i, 2, 90) * 190,
  phase: rand(i, 3, 90) * 6.28,
  rate: 0.8 + rand(i, 4, 90) * 1.6,
}));
const LED_RAMPS = [RAMP.teal, RAMP.amber, RAMP.pink];

// dust drifting down through each ceiling lamp's light
const motes = Array.from({ length: 42 }, (_, i) => ({
  lamp: LAMPS[i % LAMPS.length],
  x: rand(i, 1, 52) - 0.5,
  y: rand(i, 2, 52),
  rate: 0.5 + rand(i, 3, 52) * 0.6,
  phase: rand(i, 4, 52) * 6.28,
}));

/** How far each roof layer has slid from its painted place, in art pixels (index as PARALLAX). */
type Shifts = number[];

const drawLive = (p: P, t: number, sh: Shifts) => {
  // rain on the window glass
  for (const d of drops) {
    const y = WINDOW.y + ((d.y + t * d.speed) % WINDOW.h);
    const x = WINDOW.x + ((d.x - (y - WINDOW.y) * 0.18 + WINDOW.w) % WINDOW.w);
    const top = Math.max(WINDOW.y, y - d.len);
    p.line(x, top, x, y, RAMP.blue[d.near ? 5 : 3], d.near ? 0.85 : 0.5);
    if (d.near) p.light(x, y, RAMP.blue[5], 0.25);
  }
  for (const m of motes) {
    const u = (m.y + t * m.rate * 0.03) % 1;
    const x = m.lamp + m.x * (16 + u * 120) + Math.sin(t * m.rate + m.phase) * 3;
    const k = (1 - u) * (0.5 + 0.5 * Math.sin(t * 1.3 * m.rate + m.phase));
    if (k < 0.15) continue;
    p.dot(x, 72 + u * 170, RAMP.cream[5], k * 0.8);
    p.light(x, 72 + u * 170, LIGHT.warm, k * 0.2);
  }
  // rack status lights
  RACK_LEDS.forEach(([x, y, kind], i) => {
    const on = Math.sin(t * (1.6 + (i % 5) * 0.55) + i * 1.7) > -0.1;
    const R = LED_RAMPS[kind];
    p.rect(x, y, 2, 2, on ? R[5] : R[1]);
    if (on) p.glow(x + 1, y + 1, 5, R[5], 0.45);
  });
  // tower fan blades
  const [fx, fy] = TOWER_FAN;
  for (let b = 0; b < 3; b++) {
    const a = t * 9 + (b * Math.PI * 2) / 3;
    p.line(fx + Math.cos(a) * 3, fy + Math.sin(a) * 3, fx + Math.cos(a + 0.5) * 7, fy + Math.sin(a + 0.5) * 7, RAMP.teal[2]);
  }
  // terminal cursor and a slow scan line on the desk monitor
  if (Math.floor(t * 2) % 2 === 0) p.rect(206, 272, 4, 1, RAMP.green[5]);
  const scan = 239 + Math.floor((t * 14) % 38);
  p.rect(203, scan, 58, 1, RAMP.teal[3], 0.35);
  // steam off the coffee
  for (let k = 0; k < 4; k++) {
    const u = (t * 0.45 + k / 4) % 1;
    p.disc(300 + Math.sin(t * 1.3 + k * 2) * 1.5, 277 - u * 14, 1 + u * 1.6, RAMP.cream[4], 0.28 * (1 - u));
  }
  // the printer runs a 16 s job, holds the finished print for 3 s, then starts again
  const job = (t % 19) / 16;
  drawPrinter(p, t ? Math.min(1, job) : 0.7, t);
  // string lights breathe, the beacon blinks
  BULBS.forEach(([x, y], i) => {
    const k = 0.5 + 0.5 * Math.sin(t * 1.4 + i * 0.9);
    p.glow(x + 0.5, y + 1, 7 + k * 3, LIGHT.warm, 0.3 + k * 0.25);
  });
  // things on the sliding layers hide once they slide off the roof, behind the building's wall
  if (t % 1.6 < 0.5 && BEACON[0] - sh[1] > ROOF_X) {
    p.px(BEACON[0] - sh[1], BEACON[1] + 1, RAMP.red[5]);
    p.glow(BEACON[0] - sh[1], BEACON[1] + 2, 12, LIGHT.red, 0.55);
  }
  for (const s of twinkles) {
    const k = Math.max(0, Math.sin(t * s.rate + s.phase));
    if (k > 0.5 && s.x - sh[0] > ROOF_X) p.dot(s.x - sh[0], s.y, RAMP.cream[5], k);
  }
};

// ---- effects ------------------------------------------------------------------------------------------------------

let props: Array<{ fx: Fx; at: (t: number) => [number, number] }> | null = null;
const getProps = () =>
  (props ??= [
    { fx: createFx(campfireFx), at: () => [1596, FLOOR - 1] },
    { fx: createFx(candleFx), at: () => [126, 234] },
  ]);

// Fireworks over the city, in two depths: far off behind the hazy skyline, and nearer, between it and the mid
// buildings. Shells climb from behind the buildings, smaller and dimmer the further away. Each depth draws into its own
// frame, which the sky stack composites in at its place, so the buildings in front of a burst hide it.
const FIREWORK_PALETTES = [PAL.neon, PAL.cyber, PAL.gold, PAL.ice, PAL.fire];
const BANDS = [
  { after: 0, k: 0.25, scale: [0.4, 0.52], y: [168, 200], depth: 0.85 }, // behind the far skyline
  { after: 1, k: 0.55, scale: [0.6, 0.82], y: [186, 222], depth: 0.5 }, // between far and mid
];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as RGB;
interface Shell {
  fx: Fx;
  band: number;
  x: number;
  y: number;
  age: number;
  scale: number;
  c: RGB;
  burst: boolean;
}
const fireworks: Shell[] = [];
let shells = 0;
let nextShell = 0;

/** Advance the shells, spawning new ones while the roof is in view; returns their flashes as lights. */
const updateFireworks = (t: number, dt: number, cx: number, w: number, shiftOf: (k: number) => number) => {
  const flashes: Light[] = [];
  const seen = (cx + w - ROOF_X) / w;
  if (seen <= 0) {
    fireworks.length = 0;
    return flashes;
  }
  const pan = (x: number) => ((x - cx) / w) * 2 - 1;
  if (dt > 0 && t >= nextShell) {
    const n = shells++;
    nextShell = t + 0.9 + rand(n, 1, 61) * 1.5 * (rand(n, 6, 61) < 0.2 ? 0.25 : 1); // now and then a quick double
    const band = rand(n, 4, 61) < 0.4 ? 0 : 1;
    const B = BANDS[band];
    const scale = B.scale[0] + rand(n, 5, 61) * (B.scale[1] - B.scale[0]);
    const palette = FIREWORK_PALETTES[n % FIREWORK_PALETTES.length];
    const f: Shell = {
      fx: createFx(fireworkFx, { palette, seed: n + 3, scale, rise: 2.4 }),
      band,
      x: 1520 + rand(n, 2, 61) * 330,
      y: B.y[0] + rand(n, 3, 61) * (B.y[1] - B.y[0]),
      age: 0,
      scale,
      c: rgb(palette[5]),
      burst: false,
    };
    fireworks.push(f);
    emitFirework({ kind: "launch", pan: pan(f.x - shiftOf(B.k)), gain: Math.min(1, seen), depth: B.depth });
  }
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const f = fireworks[i];
    const B = BANDS[f.band];
    f.fx.update(dt);
    f.age += dt;
    if (f.fx.done()) {
      fireworks.splice(i, 1);
      continue;
    }
    const b = f.age - fireworkFx.burstAt;
    if (b >= 0 && !f.burst) {
      f.burst = true;
      emitFirework({ kind: "burst", pan: pan(f.x - shiftOf(B.k)), gain: Math.min(1, seen), depth: B.depth });
    }
    // the burst lights up the city: a flash that dies fast, then the stars' afterglow
    if (b >= 0 && b < 2) {
      const i0 = (Math.exp(-b * 9) * 0.85 + Math.exp(-b * 1.4) * 0.25) * f.scale * (1.5 - B.depth);
      flashes.push({ x: f.x - shiftOf(B.k), y: f.y, r: 150 + 200 * f.scale, i: i0, c: f.c, flat: true });
    }
  }
  return flashes;
};

const BURST_PALETTE = ["#03141a", "#06302f", "#0d5c56", "#14b8a6", "#2dd4bf", "#5eead4", "#c4fff4", "#ffffff"];
let burst: Fx | null = null;
let lastChapter: number | null = null;
let lastTime: number | null = null;

const drawFx = (fx: Fx, frame: Frame, x: number, y: number) => {
  fx.options.x = x;
  fx.options.y = y;
  fx.draw(frame);
};

// ---- one view ------------------------------------------------------------------------------------------------------

const stamped: number[] = [];
let view: {
  frame: Frame;
  stack: Uint32Array[];
  stackKey: string;
  vigAt: Int32Array;
  bands: Frame[];
  bg: Uint32Array;
  vig: Uint8Array;
  dark: Float32Array;
  w: number;
  h: number;
} | null = null;
const touched: number[] = [];

/** under plus additive light l (0x00BBGGRR). */
const addLight = (under: number, l: number) => {
  if (!(l & 0xffffff)) return under;
  const r = Math.min(255, (under & 255) + (l & 255));
  const g = Math.min(255, ((under >>> 8) & 255) + ((l >>> 8) & 255));
  const b = Math.min(255, ((under >>> 16) & 255) + ((l >>> 16) & 255));
  return 0xff000000 | (b << 16) | (g << 8) | r;
};
/** under brightened by k of colour c (0..1 floats). */
const addFlash = (under: number, k: number, c: RGB) => {
  const r = Math.min(255, (under & 255) * (1 + k * c[0] * 1.6) + k * c[0] * 60);
  const g = Math.min(255, ((under >>> 8) & 255) * (1 + k * c[1] * 1.6) + k * c[1] * 60);
  const b = Math.min(255, ((under >>> 16) & 255) * (1 + k * c[2] * 1.6) + k * c[2] * 60);
  return 0xff000000 | (b << 16) | (g << 8) | r;
};

/** A character to light: its pixels in world coordinates, its body's centre and half height. */
interface Figure {
  xs: number[];
  ys: number[];
  bx: number;
  by: number;
  half: number;
}
const figure = (s: AvatarSprite, x: number, y: number, flip: boolean, half: number): Figure => ({
  xs: s.xs.map((v) => x + (flip ? -v : v)),
  ys: s.ys.map((v) => y + v),
  bx: x,
  by: y - half,
  half,
});

// a stepped, dithered vignette: 0 = untouched, 3 = darkest, at the view's corners
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const VIG = [256, 228, 204, 180];
const vignette = (w: number, h: number) => {
  const v = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = ((x + 0.5) / w) * 2 - 1;
      const ny = ((y + 0.5) / h) * 2 - 1;
      const d = Math.max(0, (nx * nx * 0.75 + ny * ny - 0.45) / 0.8);
      v[y * w + x] = Math.min(3, Math.floor(d * 3 + BAYER[((y & 3) << 2) | (x & 3)] / 16));
    }
  return v;
};

/** Render the camera's view of the world, live layer and effects included, into img (art resolution). */
export function renderView(img: ImageData, o: ViewOptions) {
  const { base, mask, roof, fg } = getLayers();
  const w = img.width;
  const h = img.height;
  if (!view || view.w !== w || view.h !== h)
    view = {
      frame: createFrame(w, h),
      bands: BANDS.map(() => createFrame(w, h)),
      bg: new Uint32Array(w * h),
      vig: vignette(w, h),
      vigAt: new Int32Array(0),
      stack: PARALLAX.map(() => new Uint32Array(w * h)),
      stackKey: "",
      dark: new Float32Array(w * h),
      w,
      h,
    };
  if (!view.vigAt.length) view.vigAt = Int32Array.from(view.vig.keys()).filter((i) => view!.vig[i] > 0);
  const cx = clamp(Math.round(o.cameraX / ART), 0, Math.max(0, ART_W - w));
  const cy = clamp(Math.round(o.viewY / ART), 0, Math.max(0, ART_H - h));
  // the roof layers sit where they were painted when the camera rests on the roof, and slide as it pulls away
  const away = Math.max(0, ART_W - w - cx);
  const shiftOf = (k: number) => Math.round((1 - k) * away);
  const shifts: Shifts = PARALLAX.map(([k]) => shiftOf(k));

  const t = o.reduced ? 0 : o.time;
  const dt = lastTime === null || o.reduced ? 0 : Math.min(0.1, Math.max(0, t - lastTime));
  lastTime = t;
  if (lastChapter !== null && o.chapter !== lastChapter && !o.reduced) {
    burst = createFx(burstFx, { palette: BURST_PALETTE });
  }
  lastChapter = o.chapter;

  // fireworks first: they sit inside the sky stack, and their flashes light everything after
  const flashes = updateFireworks(t, dt, cx, w, shiftOf);
  for (const f of view.bands) clearFrame(f);
  for (const f of fireworks) {
    const B = BANDS[f.band];
    drawFx(f.fx, view.bands[f.band], f.x - shiftOf(B.k) - cx, f.y - cy);
  }
  const flashView = flashes.map((L) => ({ x: L.x - cx, y: L.y - cy, r2: L.r * L.r, i: L.i, c: L.c }));
  const live = BANDS.map((_, b) => fireworks.some((f) => f.band === b));
  // the static sky stack after each layer, kept while the camera holds still
  const key = `${away},${cx},${cy},${w},${h}`;
  const fresh = view.stackKey !== key;
  view.stackKey = key;
  const stack = view.stack;

  const bg = view.bg;
  const bands = view.bands;
  const cols = Math.min(w, ART_W - cx);
  for (let y = 0; y < h; y++) {
    const wy = Math.min(ART_H - 1, cy + y);
    const row = wy * ART_W;
    bg.set(base.px.subarray(row + cx, row + cx + cols), y * w);
    // only the roof's sky has holes in the base: fill them from the layers behind, fireworks between them
    for (let wx = Math.max(cx, ROOF_X); wx < cx + cols; wx++) {
      const c = base.px[row + wx];
      if (c >>> 24 === 255) continue;
      const vi = y * w + wx - cx;
      if (fresh) {
        let u = VOID_PX;
        for (let i = 0; i < roof.length; i++) {
          const lx = wx - ROOF_X + shifts[i];
          if (lx < ROOF_W) u = over(roof[i].px[wy * ROOF_W + lx], u);
          stack[i][vi] = u;
        }
      }
      let under = stack[roof.length - 1][vi];
      // a firework here: rebuild the stack from the layer it sits on
      for (let b = 0; b < BANDS.length; b++) {
        if (!live[b] || !(bands[b].color[vi] >>> 24 || bands[b].light[vi] & 0xffffff)) continue;
        const from = BANDS[b].after;
        under = addLight(over(bands[b].color[vi], stack[from][vi]), bands[b].light[vi]);
        for (let i = from + 1; i < roof.length; i++) {
          const lx = wx - ROOF_X + shifts[i];
          if (lx < ROOF_W) under = over(roof[i].px[wy * ROOF_W + lx], under);
        }
        break;
      }
      for (const F of flashView) {
        const dx = wx - cx - F.x;
        const dy = y - F.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < F.r2) {
          const f = 1 - d2 / F.r2;
          under = addFlash(under, f * f * f * F.i, F.c);
        }
      }
      bg[vi] = over(c, under);
    }
  }

  const frame = view.frame;
  clearFrame(frame);
  const p = painterFor(frame);
  p.place(-cx, -cy);
  drawLive(p, t, shifts);
  for (const prop of getProps()) {
    const [x, y] = prop.at(t);
    if (x < cx - 80 || x > cx + w + 80) continue;
    prop.fx.update(dt);
    drawFx(prop.fx, frame, x - cx, y - cy);
  }

  // the characters: the walker, and the one sitting by the fire on the roof
  const lights = lightsAt(t, flashes);
  const ax = cx + Math.round(o.avatarX / ART);
  const walkFrame = o.moving && !o.reduced ? Math.floor(t * 8) % 4 : -1;
  const figures: Figure[] = [];
  if (o.showAvatar) figures.push(figure(avatarSprite(walkFrame), ax, FLOOR, o.direction < 0, 18));
  const seated = SEAT[0] > cx - 30 && SEAT[0] < cx + w + 30;
  if (seated) figures.push(figure(avatarSprite("sit"), SEAT[0], SEAT[1], true, 13));
  const seen = figures.map((F) => seenBy(F.bx, F.by, lights));
  const dark = view.dark;
  if (o.showAvatar) floorShadow(dark, touched, w, h, cx, cy, figures[0].xs, figures[0].ys, FLOOR, seen[0]);

  const q = painterFor(frame);
  q.place(-cx, -cy);
  if (o.showAvatar) {
    if (o.moving && !o.reduced) {
      for (let k = 0; k < 3; k++) {
        const u = (t * 2.2 + k / 3) % 1;
        q.disc(ax - o.direction * (4 + u * 10), FLOOR - 1 - u * 3, 1 + u * 2, RAMP.floor[5], 0.35 * (1 - u));
      }
    }
    q.rect(ax - 5, FLOOR, 11, 1, INK, 0.45); // contact shadow, right under the feet
    drawAvatar(q, ax, FLOOR, walkFrame, o.direction < 0);
  }
  if (seated) drawAvatar(q, SEAT[0], SEAT[1], "sit", true);
  if (burst) {
    burst.update(dt);
    if (o.showAvatar) drawFx(burst, frame, ax - cx, FLOOR - cy - 1);
    if (!o.showAvatar || burst.done()) burst = null;
  }

  compose(frame, img.data, bg);
  const out = new Uint32Array(img.data.buffer, img.data.byteOffset, w * h);

  // shadows thrown across the floor, in dithered steps
  for (const i of touched) {
    const x = i % w;
    const y = (i / w) | 0;
    const k = Math.floor((1 - dark[i]) * 8 + BAYER[((y & 3) << 2) | (x & 3)] / 16) / 8;
    const c = out[i];
    out[i] = (c & 0xff000000) | ((((c >>> 16) & 255) * k) << 16) | ((((c >>> 8) & 255) * k) << 8) | ((c & 255) * k);
    dark[i] = 0;
  }
  touched.length = 0;

  // live light: the characters join the shadow casters for this frame and are shaded on their own
  stamped.length = 0;
  for (const F of figures)
    for (let i = 0; i < F.xs.length; i++) {
      const wi = F.ys[i] * ART_W + F.xs[i];
      if (mask[wi] !== 2) {
        stamped.push(wi, mask[wi]);
        mask[wi] = 2;
      }
    }
  lightView(out, w, h, cx, cy, lights, mask, (wi) => base.px[wi] >>> 24 !== 255, figures);
  figures.forEach((F, i) => shadeSprite(out, w, h, cx, cy, F.xs, F.ys, F.bx, F.by, F.half, seen[i], mask));
  for (let i = stamped.length - 2; i >= 0; i -= 2) mask[stamped[i]] = stamped[i + 1];

  // foreground silhouettes slide past faster than the camera, then the vignette
  const fo = Math.round(cx * FG_SPEED);
  for (let y = Math.max(0, h - FG_H); y < h; y++) {
    const src = (y - (h - FG_H)) * FG_W + fo;
    for (let x = 0; x < w && fo + x < FG_W; x++) {
      const c = fg.px[src + x];
      if (c >>> 24) out[y * w + x] = over(c, out[y * w + x]);
    }
  }
  const vig = view.vig;
  for (const i of view.vigAt) {
    const m = VIG[vig[i]];
    const c = out[i];
    out[i] = 0xff000000 | ((((c >>> 16) & 255) * m) >> 8 << 16) | ((((c >>> 8) & 255) * m) >> 8 << 8) | (((c & 255) * m) >> 8);
  }
}
