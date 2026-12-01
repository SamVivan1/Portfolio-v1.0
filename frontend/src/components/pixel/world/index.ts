import { clamp } from "../../../lib/chapters";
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
import { drawAvatar } from "./avatar";
import {
  ART,
  ART_H,
  ART_W,
  BEACON,
  BULBS,
  FLOOR,
  LIGHT,
  RACK_LEDS,
  RAMP,
  TOWER_FAN,
  drawPrinter,
  paintWorld,
} from "./art";

export { ART };

type Frame = ReturnType<typeof createFrame>;
// composite's JS default (bg = null) makes TS infer null only; it takes a color number or a backdrop too
const compose = composite as (f: Frame, out: Uint8ClampedArray, bg: number | Uint32Array | null) => void;
type Fx = ReturnType<typeof createFx>;

// ---- the static world, painted once ------------------------------------------------------------------------------

let base: Uint32Array | null = null;
let baseBytes: Uint8ClampedArray<ArrayBuffer> | null = null;
let worldCanvas: HTMLCanvasElement | null = null;

const getBase = () => {
  if (base) return base;
  const frame = createFrame(ART_W, ART_H);
  const p = painterFor(frame);
  p.place(0, 0);
  paintWorld(p);
  baseBytes = new Uint8ClampedArray(ART_W * ART_H * 4);
  compose(frame, baseBytes, 0xff000000 | 0);
  base = new Uint32Array(baseBytes.buffer);
  return base;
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

type P = ReturnType<typeof painterFor>;

const drawLive = (p: P, t: number) => {
  // rain on the window glass
  for (const d of drops) {
    const y = WINDOW.y + ((d.y + t * d.speed) % WINDOW.h);
    const x = WINDOW.x + ((d.x - (y - WINDOW.y) * 0.18 + WINDOW.w) % WINDOW.w);
    const top = Math.max(WINDOW.y, y - d.len);
    p.line(x, top, x, y, RAMP.blue[d.near ? 5 : 3], d.near ? 0.85 : 0.5);
    if (d.near) p.light(x, y, RAMP.blue[5], 0.25);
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
  if (t % 1.6 < 0.5) {
    p.px(BEACON[0], BEACON[1] + 1, RAMP.red[5]);
    p.glow(BEACON[0], BEACON[1] + 2, 12, LIGHT.red, 0.55);
  }
  for (const s of twinkles) {
    const k = Math.max(0, Math.sin(t * s.rate + s.phase));
    if (k > 0.5) p.dot(s.x, s.y, RAMP.cream[5], k);
  }
};

// ---- effects ------------------------------------------------------------------------------------------------------

let props: Array<{ fx: Fx; at: (t: number) => [number, number] }> | null = null;
const getProps = () =>
  (props ??= [
    { fx: createFx(campfireFx), at: () => [1596, FLOOR - 1] },
    { fx: createFx(candleFx), at: () => [126, 234] },
  ]);

// fireworks over the roof: a new shell every second or two, each its own colour, place and seed
const FIREWORK_PALETTES = [PAL.neon, PAL.cyber, PAL.gold, PAL.ice, PAL.fire];
const fireworks: Array<{ fx: Fx; x: number; y: number }> = [];
let shells = 0;
let nextShell = 0;

const drawFireworks = (frame: Frame, t: number, dt: number, cx: number, cy: number, w: number) => {
  if (cx + w < 1500) {
    fireworks.length = 0;
    return;
  }
  if (dt > 0 && t >= nextShell) {
    const n = shells++;
    nextShell = t + 1.1 + rand(n, 1, 61) * 1.4;
    fireworks.push({
      fx: createFx(fireworkFx, { palette: FIREWORK_PALETTES[n % FIREWORK_PALETTES.length], seed: n + 3 }),
      x: 1530 + rand(n, 2, 61) * 200, // left of the roof, clear of the info panel
      y: 104 + rand(n, 3, 61) * 60,
    });
  }
  for (let i = fireworks.length - 1; i >= 0; i--) {
    const f = fireworks[i];
    f.fx.update(dt);
    if (f.fx.done()) fireworks.splice(i, 1);
    else drawFx(f.fx, frame, f.x - cx, f.y - cy);
  }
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

let view: { frame: Frame; bg: Uint32Array; w: number; h: number } | null = null;

/** Render the camera's view of the world, live layer and effects included, into img (art resolution). */
export function renderView(img: ImageData, o: ViewOptions) {
  const world = getBase();
  const w = img.width;
  const h = img.height;
  if (!view || view.w !== w || view.h !== h) view = { frame: createFrame(w, h), bg: new Uint32Array(w * h), w, h };
  const cx = clamp(Math.round(o.cameraX / ART), 0, Math.max(0, ART_W - w));
  const cy = clamp(Math.round(o.viewY / ART), 0, Math.max(0, ART_H - h));
  for (let y = 0; y < h; y++) {
    const row = Math.min(ART_H - 1, cy + y) * ART_W + cx;
    view.bg.set(world.subarray(row, row + Math.min(w, ART_W - cx)), y * w);
  }

  const t = o.reduced ? 0 : o.time;
  const dt = lastTime === null || o.reduced ? 0 : Math.min(0.1, Math.max(0, t - lastTime));
  lastTime = t;
  if (lastChapter !== null && o.chapter !== lastChapter && !o.reduced) {
    burst = createFx(burstFx, { palette: BURST_PALETTE });
  }
  lastChapter = o.chapter;

  const frame = view.frame;
  clearFrame(frame);
  const p = painterFor(frame);
  p.place(-cx, -cy);
  drawLive(p, t);

  drawFireworks(frame, t, dt, cx, cy, w);
  for (const prop of getProps()) {
    const [x, y] = prop.at(t);
    if (x < cx - 80 || x > cx + w + 80) continue;
    prop.fx.update(dt);
    drawFx(prop.fx, frame, x - cx, y - cy);
  }

  const ax = cx + Math.round(o.avatarX / ART);
  if (o.showAvatar) {
    const walkFrame = o.moving && !o.reduced ? Math.floor(t * 8) % 4 : -1;
    const q = painterFor(frame);
    q.place(-cx, -cy);
    if (o.moving && !o.reduced) {
      for (let k = 0; k < 3; k++) {
        const u = (t * 2.2 + k / 3) % 1;
        q.disc(ax - o.direction * (4 + u * 10), FLOOR - 1 - u * 3, 1 + u * 2, RAMP.floor[5], 0.35 * (1 - u));
      }
    }
    drawAvatar(q, ax, FLOOR, walkFrame, o.direction < 0);
  }
  if (burst) {
    burst.update(dt);
    if (o.showAvatar) drawFx(burst, frame, ax - cx, FLOOR - cy - 1);
    if (!o.showAvatar || burst.done()) burst = null;
  }

  compose(frame, img.data, view.bg);
}
