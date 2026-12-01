// Live 2D lighting. Each light casts rays through a mask of everything standing in front of the walls (props = 1, the
// characters = 2), so walls and floors behind them fall into soft shadow. Light is summed at half the art resolution,
// then applied as a multiplier quantized to eighths with a Bayer dither, so it shades in hard pixel-art steps.
// Characters are lit on their own: each light they can actually see shades them by direction (a lit side, a shadow
// side, a rim on the edge facing it) and throws their shadow across the floor.
import { ART_H, ART_W, FLOOR, LAMPS } from "./art";

export type RGB = [number, number, number];
export interface Light {
  x: number;
  y: number;
  r: number;
  i: number;
  c: RGB;
  flicker?: (t: number) => number;
  /** fixed lights keep their rays between frames until a character comes near */
  id?: number;
  /** far-off lights (firework flashes) skip the shadow rays */
  flat?: boolean;
}

const WARM: RGB = [1, 0.72, 0.42];
const HOT: RGB = [1, 0.88, 0.66];
const TEAL: RGB = [0.37, 0.92, 0.83];
const VIOLET: RGB = [0.65, 0.47, 1];
const PINK: RGB = [0.96, 0.45, 0.71];
const MOON: RGB = [0.62, 0.66, 1];

const fire = (t: number) => 0.78 + 0.12 * Math.sin(t * 13.1) + 0.07 * Math.sin(t * 29.7 + 1.3) + 0.05 * Math.sin(t * 5.3);

const LIGHTS: Light[] = ([
  // ceiling lamps reach down to the floor, so whoever walks under one is lit from above
  ...LAMPS.map((x) => ({ x: x + 0.5, y: 67, r: 255, i: 0.42, c: WARM })),
  { x: 85, y: 150, r: 130, i: 0.3, c: MOON }, // the rainy window
  { x: 232, y: 258, r: 95, i: 0.42, c: TEAL, flicker: (t) => 0.92 + 0.08 * Math.sin(t * 7) * Math.sin(t * 2.3) },
  { x: 351, y: 265, r: 120, i: 0.75, c: HOT }, // desk lamp
  { x: 566, y: 246, r: 90, i: 0.45, c: TEAL },
  { x: 582, y: 247, r: 60, i: 0.35, c: VIOLET },
  { x: 827, y: 256, r: 90, i: 0.4, c: TEAL },
  { x: 1286, y: 118, r: 110, i: 0.4, c: PINK }, // neon sign
  { x: 1290.5, y: 112, r: 230, i: 0.5, c: WARM }, // work lamp
  { x: 1596, y: FLOOR - 8, r: 150, i: 1, c: WARM, flicker: fire }, // campfire
  { x: 1875, y: 258, r: 80, i: 0.55, c: HOT },
  { x: 1831, y: 282, r: 70, i: 0.5, c: HOT, flicker: (t) => (Math.sin(t * 0.7) > 0.97 && Math.sin(t * 40) > 0 ? 0.3 : 1) },
  { x: 1636, y: 207, r: 70, i: 0.4, c: PINK },
] as Light[]).map((L, id) => ({ ...L, id }));

const RAYS = 256;
const AMBIENT = 0.72;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => BAYER[((y & 3) << 2) | (x & 3)] / 16;

/** The lights burning this frame (flicker applied), plus any extra ones such as firework flashes. */
export function lightsAt(t: number, extra: Light[]): Light[] {
  const out = LIGHTS.map((L) => (L.flicker ? { ...L, i: L.i * L.flicker(t) } : L));
  return extra.length ? out.concat(extra) : out;
}

/**
 * 1 where a prop stands in front of the backdrop. Both inputs are 0xAABBGGRR colour without light. Eroded by a pixel so
 * thin things (text, cables, outlines) don't stripe the walls with shadow.
 */
export function occluders(base: Uint32Array, backdrop: Uint32Array) {
  const n = ART_W * ART_H;
  const prop = new Uint8Array(n);
  for (let i = 0; i < n; i++) prop[i] = base[i] >>> 24 === 255 && base[i] !== backdrop[i] ? 1 : 0;
  const m = new Uint8Array(n);
  for (let y = 1; y < ART_H - 1; y++)
    for (let x = 1; x < ART_W - 1; x++) {
      const i = y * ART_W + x;
      m[i] = prop[i] & prop[i - 1] & prop[i + 1] & prop[i - ART_W] & prop[i + ART_W];
    }
  return m;
}

/** atan2 to within a few thousandths of a radian, plenty for picking one of 256 rays. */
const atan2 = (y: number, x: number) => {
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const a = Math.min(ax, ay) / (Math.max(ax, ay) || 1);
  const s = a * a;
  let r = ((-0.0464964749 * s + 0.15931422) * s - 0.327622764) * s * a + a;
  if (ay > ax) r = 1.57079637 - r;
  if (x < 0) r = 3.14159274 - r;
  return y < 0 ? -r : r;
};

const cached = new Map<number, Float32Array>();
const scratch = new Float32Array(RAYS);
const open_ = new Float32Array(RAYS).fill(1e9);
/** Distance along each ray to the first occluder, ignoring the one the light sits in. */
function castRays(L: Light, mask: Uint8Array, near: Array<{ bx: number; by: number }>) {
  if (L.flat) return open_;
  const moving = near.some((F) => Math.abs(F.bx - L.x) < L.r + 24 && Math.abs(F.by - L.y) < L.r + 24);
  if (L.id !== undefined && !moving && cached.has(L.id)) return cached.get(L.id)!;
  const hits = L.id !== undefined && !moving ? new Float32Array(RAYS) : scratch;
  for (let k = 0; k < RAYS; k++) {
    const a = (k / RAYS) * Math.PI * 2 - Math.PI;
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    let hit = L.r;
    let out = false;
    for (let d = 1; d < L.r; d++) {
      const x = Math.round(L.x + dx * d);
      const y = Math.round(L.y + dy * d);
      if (x < 0 || y < 0 || x >= ART_W || y >= ART_H) break;
      if (mask[y * ART_W + x]) {
        if (out) {
          hit = d;
          break;
        }
      } else out = true;
    }
    hits[k] = hit;
  }
  if (hits !== scratch) cached.set(L.id!, hits);
  return hits;
}

let cells: { w: number; h: number; open: Float32Array; lit: Float32Array } | null = null;

/**
 * Light the view in place. out is the composited view (0xAABBGGRR), its top left at world (cx, cy). Characters (mask 2)
 * are left for shadeSprite; skip(i) leaves a world pixel unlit (the open sky).
 */
export function lightView(
  out: Uint32Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  lights: Light[],
  mask: Uint8Array,
  skip: (wi: number) => boolean,
  figures: Array<{ bx: number; by: number }>
) {
  const cw = (w + 1) >> 1;
  const ch = (h + 1) >> 1;
  if (!cells || cells.w !== cw || cells.h !== ch)
    cells = { w: cw, h: ch, open: new Float32Array(cw * ch * 3), lit: new Float32Array(cw * ch * 3) };
  const { open, lit } = cells;
  open.fill(0);
  lit.fill(0);

  for (const L of lights) {
    if (L.i <= 0.01 || L.x + L.r < cx || L.x - L.r > cx + w || L.y + L.r < cy || L.y - L.r > cy + h) continue;
    const hits = castRays(L, mask, figures);
    const gx0 = Math.max(0, Math.floor((L.x - L.r - cx) / 2));
    const gx1 = Math.min(cw, Math.ceil((L.x + L.r - cx) / 2));
    const gy0 = Math.max(0, Math.floor((L.y - L.r - cy) / 2));
    const gy1 = Math.min(ch, Math.ceil((L.y + L.r - cy) / 2));
    for (let gy = gy0; gy < gy1; gy++)
      for (let gx = gx0; gx < gx1; gx++) {
        const dx = cx + gx * 2 + 1 - L.x;
        const dy = cy + gy * 2 + 1 - L.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d >= L.r) continue;
        const f = 1 - d / L.r;
        const e = f * f * L.i;
        const past = d - hits[Math.floor(((atan2(dy, dx) + Math.PI) / (Math.PI * 2)) * RAYS) % RAYS];
        // hard right behind the occluder, fading out further away like a widening penumbra
        const shade = past > 1.5 ? Math.min(1, past / 4) * Math.max(0, 1 - past / 110) : 0;
        const v = e * (1 - 0.9 * shade);
        const j = (gy * cw + gx) * 3;
        open[j] += e * L.c[0];
        open[j + 1] += e * L.c[1];
        open[j + 2] += e * L.c[2];
        lit[j] += v * L.c[0];
        lit[j + 1] += v * L.c[1];
        lit[j + 2] += v * L.c[2];
      }
  }

  for (let y = 0; y < h; y++) {
    const wy = Math.min(ART_H - 1, cy + y);
    for (let x = 0; x < w; x++) {
      const wi = wy * ART_W + cx + x;
      const m = mask[wi];
      if (m === 2 || skip(wi)) continue;
      // props are lit face-on; only what is behind them takes their shadow
      const L = m ? open : lit;
      const j = ((y >> 1) * cw + (x >> 1)) * 3;
      const i = y * w + x;
      out[i] = tint(out[i], AMBIENT + L[j], AMBIENT + L[j + 1], AMBIENT + L[j + 2], bayer(x, y));
    }
  }
}

/** c times a per-channel multiplier, quantized to eighths with dither b. */
const tint = (c: number, mr: number, mg: number, mb: number, b: number) => {
  const r = Math.min(255, ((c & 255) * Math.floor(mr * 8 + b)) >> 3);
  const g = Math.min(255, (((c >>> 8) & 255) * Math.floor(mg * 8 + b)) >> 3);
  const bl = Math.min(255, (((c >>> 16) & 255) * Math.floor(mb * 8 + b)) >> 3);
  return (c & 0xff000000) | (bl << 16) | (g << 8) | r;
};

// ---- characters ---------------------------------------------------------------------------------------------------

/** A light as one character sees it: unit direction from the body to the light, strength after occlusion. */
export interface Seen {
  x: number;
  y: number;
  dx: number;
  dy: number;
  e: number;
  c: RGB;
}

/**
 * The lights reaching a body at (bx, by). Characters stand in front of every prop, so nothing in the room blocks
 * their light: what they see is distance and direction.
 */
export function seenBy(bx: number, by: number, lights: Light[]): Seen[] {
  const seen: Seen[] = [];
  for (const L of lights) {
    const dx = L.x - bx;
    const dy = L.y - by;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= L.r || L.i <= 0.01) continue;
    const f = 1 - d / L.r;
    const e = f * f * L.i;
    if (e > 0.015) seen.push({ x: L.x, y: L.y, dx: dx / d, dy: dy / d, e, c: L.c });
  }
  return seen.sort((a, b) => b.e - a.e).slice(0, 4);
}

/**
 * Shade a character's pixels (world coords xs, ys, stamped 2 in mask) from the lights it sees: a soft lambert across a
 * body-shaped cylinder centred on (bx, by) so the side facing a light is lit and the far side falls into shadow, and a
 * rim where the body meets the air on the light's side: the ink outline there takes the light's colour (a selective
 * outline, as a pixel artist would paint it) and the pixel inside it catches a hot edge.
 */
export function shadeSprite(
  out: Uint32Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  xs: number[],
  ys: number[],
  bx: number,
  by: number,
  half: number,
  seen: Seen[],
  mask: Uint8Array
) {
  const air = (x: number, y: number) => mask[y * ART_W + x] !== 2;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i] - cx;
    const y = ys[i] - cy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const nx = Math.max(-1, Math.min(1, (xs[i] - bx) / 6));
    const ny = Math.max(-1, Math.min(1, (ys[i] - by) / half)) * 0.6;
    let mr = AMBIENT * 0.8;
    let mg = mr;
    let mb = mr;
    let ar = 0;
    let ag = 0;
    let ab = 0;
    let edge = 0;
    let er = 0;
    let eg = 0;
    let eb = 0;
    for (const s of seen) {
      const lam = Math.max(0, Math.min(1, 0.35 + 0.65 * (nx * s.dx + ny * s.dy)));
      const sx = Math.abs(s.dx) > 0.38 ? Math.sign(s.dx) : 0;
      const sy = Math.abs(s.dy) > 0.38 ? Math.sign(s.dy) : 0;
      let k = s.e * lam * 1.7;
      if (air(xs[i] + sx, ys[i] + sy)) {
        // the outline facing the light
        const v = Math.min(0.85, s.e * 2.6);
        if (v > edge) {
          edge = v;
          er = s.c[0];
          eg = s.c[1];
          eb = s.c[2];
        }
      } else if (air(xs[i] + sx * 2, ys[i] + sy * 2)) k += s.e * 1.6; // just inside it
      mr += k * s.c[0];
      mg += k * s.c[1];
      mb += k * s.c[2];
      ar += k * s.c[0] * 22;
      ag += k * s.c[1] * 22;
      ab += k * s.c[2] * 22;
    }
    const o = y * w + x;
    const d = bayer(x, y);
    let c = tint(out[o], mr, mg, mb, d);
    const q = (v: number) => Math.floor(v / 16 + d) * 16; // additive light in hard steps too
    let r = Math.min(255, (c & 255) + q(ar));
    let g = Math.min(255, ((c >>> 8) & 255) + q(ag));
    let b = Math.min(255, ((c >>> 16) & 255) + q(ab));
    if (edge > 0.12) {
      const e = Math.floor(edge * 4 + d) / 4;
      r += (er * 235 - r) * e;
      g += (eg * 235 - g) * e;
      b += (eb * 235 - b) * e;
    }
    c = (c & 0xff000000) | (b << 16) | (g << 8) | r;
    out[o] = c;
  }
}

/**
 * Throw a character's shadow across the floor from every light above its feet: each pixel goes where the ray from the
 * light through it meets the floor line, squashed into the strip of floor that faces us. Writes darkness 0..1 into
 * dark (indexed like the view), so overlapping pixels don't stack.
 */
export function floorShadow(
  dark: Float32Array,
  touched: number[],
  w: number,
  h: number,
  cx: number,
  cy: number,
  xs: number[],
  ys: number[],
  floor: number,
  seen: Seen[]
) {
  for (const s of seen) {
    const k = Math.min(0.6, s.e * 2.2);
    if (k < 0.05) continue;
    for (let i = 0; i < xs.length; i++) {
      const height = floor - ys[i];
      if (height < 0 || ys[i] <= s.y + 2) continue; // only lights above the pixel throw it down to the floor
      const sx = Math.round(xs[i] + ((xs[i] - s.x) * height) / (ys[i] - s.y));
      const sy = Math.round(floor + height * 0.11);
      const x = sx - cx;
      const y = sy - cy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      // fading as it stretches away from the feet
      const v = k * Math.max(0.25, 1 - Math.abs(sx - xs[i]) / 60);
      const o = y * w + x;
      if (dark[o] === 0) touched.push(o);
      dark[o] = Math.min(0.75, Math.max(dark[o], v) + v * 0.15);
    }
  }
}
