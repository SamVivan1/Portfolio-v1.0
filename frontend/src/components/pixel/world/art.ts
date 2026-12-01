// The static world, painted with pixelfx's own painter so it shares the effects' look: hard ramp steps lit from the
// top left, a 1 px ink rim round every solid, and light that lives in its own additive buffer.
// Everything here is in art pixels: the world is drawn at half the resolution of the layout's world units.
import { hex, rand } from "../../../lib/pixelfx/core/index.js";
import type { Painter } from "../../../lib/pixelfx/core/painter.js";

export const ART = 2;
export const ART_W = 1950;
export const ART_H = 400;
export const FLOOR = 310;

type Ramp = number[];
type Inside = (x: number, y: number) => boolean;

const c = (h: string) => hex(h) as number;
const r6 = (...hs: string[]): Ramp => hs.map(c);

export const INK = c("#0b0a10");
export const RAMP = {
  wall: r6("#0e0c15", "#14111d", "#1a1625", "#201b2e", "#282238", "#322a45"),
  floor: r6("#09070e", "#0f0c17", "#151120", "#1c1729", "#241e34", "#2f2742"),
  wood: r6("#170d0a", "#2e1a10", "#4a2c18", "#6a4224", "#8e5c32", "#b47c48"),
  darkwood: r6("#0e0809", "#1a1012", "#28191a", "#382323", "#4a2f2c", "#5e3d36"),
  metal: r6("#0c0e14", "#1c2230", "#2e3648", "#4a5468", "#6e7a90", "#9aa6ba"),
  case: r6("#070609", "#100e16", "#191621", "#22202d", "#2e2a3b", "#403a52"),
  violet: r6("#1d0d38", "#2b1252", "#481c88", "#6b2cc0", "#9a48ec", "#c684ff"),
  teal: r6("#041418", "#08303a", "#0c5260", "#108088", "#18b4b0", "#4ce8d8"),
  amber: r6("#2a1206", "#5a2c08", "#96520c", "#c88418", "#f0b424", "#ffe066"),
  pink: r6("#2a0822", "#5a1048", "#901f74", "#c8309f", "#f53cd1", "#ff86e6"),
  green: r6("#0c1a0e", "#163418", "#225224", "#357530", "#4f9a3a", "#7cc048"),
  leaf: r6("#06140e", "#0c2618", "#123a22", "#1a5430", "#2a7440", "#48a058"),
  blue: r6("#0a1430", "#122a5c", "#1a4a8c", "#2a70bc", "#4a9ae0", "#8cc8f4"),
  red: r6("#1e0610", "#46101c", "#781a28", "#b02a36", "#e04848", "#ff8a7a"),
  paper: r6("#3a3328", "#6b604c", "#a39377", "#cbbb9a", "#e6d9bc", "#fbf3dd"),
  clay: r6("#1c0c08", "#3a1a10", "#5e2c18", "#8a4426", "#b46238", "#d88a58"),
  stone: r6("#0e0e12", "#1c1c24", "#2c2c38", "#42424f", "#5c5c6b", "#7d7d8c"),
  cream: r6("#3a2e26", "#6e5a48", "#a68c70", "#d4bc98", "#efdcbc", "#fff6e4"),
  night: r6("#06050c", "#0a0914", "#0f0d1d", "#151227", "#1c1832", "#25203f"),
  city: r6("#05060c", "#090b16", "#0d1120", "#12182b", "#192137", "#232c46"),
};
export const LIGHT = {
  warm: c("#ffb45e"),
  hot: c("#ffe2a8"),
  teal: c("#5eead4"),
  violet: c("#a678ff"),
  pink: c("#f472b6"),
  red: c("#ff4a5a"),
  moon: c("#cfc8ff"),
  green: c("#86efac"),
};
const SCREEN = c("#06121c");
const SCAN = c("#091a27");
const VOID = c("#050409");

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => BAYER[((y & 3) << 2) | (x & 3)] / 16;

// ---- solids -------------------------------------------------------------------------------------------------------

/** A box: ink rim, lit top and left edge, shaded bottom and right, optional streaky grain. */
export function block(
  p: Painter,
  x: number,
  y: number,
  w: number,
  h: number,
  R: Ramp,
  o: { grain?: number; seed?: number; rim?: number; flat?: boolean } = {}
) {
  x = Math.round(x);
  y = Math.round(y);
  p.rect(x, y, w, h, o.rim ?? INK);
  if (w < 3 || h < 3) return;
  p.rect(x + 1, y + 1, w - 2, h - 2, R[3]);
  if (o.grain)
    for (let yy = y + 2; yy < y + h - 2; yy++)
      for (let xx = x + 2; xx < x + w - 2; xx++) {
        const g = rand(Math.floor(xx / 4), yy, o.seed ?? 1);
        if (g < o.grain) p.px(xx, yy, R[2]);
        else if (g > 1 - o.grain * 0.4) p.px(xx, yy, R[4]);
      }
  if (o.flat) return;
  p.rect(x + 1, y + 1, w - 2, 1, R[5]);
  p.rect(x + 1, y + 2, 1, h - 3, R[4]);
  p.rect(x + 1, y + h - 2, w - 2, 1, R[1]);
  p.rect(x + w - 2, y + 2, 1, h - 4, R[2]);
}

/** Any shape given by inside(x, y): ink outline, lit where it meets the air above or left, shaded below or right. */
export function solid(
  p: Painter,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  inside: Inside,
  R: Ramp,
  ink: number | false = INK
) {
  const In = (x: number, y: number) => inside(x + 0.5, y + 0.5);
  p.shade(x0 - 1, y0 - 1, x1 + 1, y1 + 1, (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    if (!In(ix, iy)) {
      if (ink !== false && (In(ix - 1, iy) || In(ix + 1, iy) || In(ix, iy - 1) || In(ix, iy + 1))) return ink;
      return 0;
    }
    if (!In(ix, iy - 1)) return R[5];
    if (!In(ix - 1, iy)) return R[4];
    if (!In(ix, iy + 1) || !In(ix + 1, iy)) return R[1];
    if (!In(ix + 1, iy + 1) || !In(ix, iy + 2)) return R[2];
    if (!In(ix - 1, iy - 1) || !In(ix, iy - 2)) return R[4];
    return R[3];
  });
}

/** A ball (or ellipse) shaded by its normal against a top-left light, with a rim and a hot spot. */
export function ball(p: Painter, cx: number, cy: number, rx: number, ry: number, R: Ramp, ink: number | false = INK) {
  p.shade(cx - rx - 1, cy - ry - 1, cx + rx + 1, cy + ry + 1, (x: number, y: number) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const d = dx * dx + dy * dy;
    if (d > 1) {
      const ox = (x - cx) / (rx + 1);
      const oy = (y - cy) / (ry + 1);
      return ink !== false && ox * ox + oy * oy <= 1 ? ink : 0;
    }
    const nz = Math.sqrt(1 - d);
    const lit = -dx * 0.55 - dy * 0.62 + nz * 0.56;
    const t = Math.max(0, Math.min(0.999, lit * 0.62 + 0.38 + (bayer(Math.floor(x), Math.floor(y)) - 0.5) * 0.12));
    return R[Math.floor(t * 6)];
  });
}

/** A leaf: a pointed ellipse along an angle, with a lit edge and a dark midrib. */
function leaf(p: Painter, x: number, y: number, len: number, wid: number, ang: number, R: Ramp) {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const inside: Inside = (px, py) => {
    const u = ((px - x) * ca + (py - y) * sa) / len;
    const v = (-(px - x) * sa + (py - y) * ca) / wid;
    return u >= 0 && u <= 1 && Math.abs(v) <= Math.sin(Math.PI * u) * 1.05;
  };
  const r = len + wid + 2;
  solid(p, x - r, y - r, x + r, y + r, inside, R);
  p.line(x + ca * 2, y + sa * 2, x + ca * len * 0.8, y + sa * len * 0.8, R[1]);
}

function plant(p: Painter, x: number, floor: number, s = 1) {
  const pw = Math.round(14 * s);
  const ph = Math.round(12 * s);
  const R = RAMP.leaf;
  const leaves: Array<[number, number, number, number]> = [
    [-2, -ph - 2, 15, -2.0],
    [1, -ph - 2, 17, -1.35],
    [0, -ph - 1, 13, -0.75],
    [-1, -ph - 1, 12, -2.6],
    [2, -ph - 3, 14, -1.65],
  ];
  leaves.forEach(([dx, dy, l, a], i) => leaf(p, x + dx, floor + dy, l * s, 3.2 * s, a, i % 2 ? R : RAMP.green));
  solid(
    p,
    x - pw / 2,
    floor - ph,
    x + pw / 2,
    floor,
    (px, py) => {
      const t = (py - (floor - ph)) / ph;
      return py >= floor - ph && py < floor && Math.abs(px - x) <= pw / 2 - t * 2 * s;
    },
    RAMP.clay
  );
  p.rect(x - pw / 2 - 1, floor - ph - 1, pw + 2, 2, INK);
  p.rect(x - pw / 2, floor - ph, pw, 1, RAMP.clay[5]);
}

function shadow(p: Painter, x: number, y: number, w: number) {
  p.shade(x - w / 2, y - 1, x + w / 2, y + 2, (px: number, py: number) => {
    const d = Math.abs(px - x) / (w / 2) + Math.abs(py - y - 0.5) / 2;
    return d < 1 && bayer(Math.floor(px), Math.floor(py)) < 0.7 - d * 0.5 ? VOID : 0;
  });
}

// ---- props --------------------------------------------------------------------------------------------------------

function screen(
  p: Painter,
  x: number,
  y: number,
  w: number,
  h: number,
  title: string,
  rows: Array<[number, number, Ramp]>
) {
  block(p, x, y, w, h, RAMP.case);
  const sx = x + 3;
  const sy = y + 3;
  const sw = w - 6;
  const sh = h - 6;
  p.rect(sx, sy, sw, sh, SCREEN);
  for (let yy = sy; yy < sy + sh; yy += 2) p.rect(sx, yy, sw, 1, SCAN);
  p.text(title, sx + 3, sy + 3, RAMP.teal[5]);
  rows.forEach(([dx, lw, R], i) => {
    const ly = sy + 11 + i * 3;
    if (ly > sy + sh - 3) return;
    p.rect(sx + 3 + dx, ly, Math.min(lw, sw - 6 - dx), 1, R[5]);
    p.rect(sx + 3 + dx, ly, 1, 1, R[4]);
  });
  p.glow(x + w / 2, y + h / 2, Math.max(w, h) * 0.85, LIGHT.teal, 0.16);
  p.glow(x + w / 2, y + h / 2, Math.max(w, h) * 0.4, LIGHT.teal, 0.1);
}

function led(p: Painter, x: number, y: number, R: Ramp, k = 0.5) {
  p.px(x, y, R[5]);
  p.glow(x + 0.5, y + 0.5, 4, R[5], k);
}

function poster(p: Painter, x: number, y: number, w: number, h: number, lines: string[], R: Ramp) {
  block(p, x, y, w, h, RAMP.case);
  p.rect(x + 3, y + 3, w - 6, h - 6, RAMP.night[2]);
  lines.forEach((t, i) => p.text(t, x + 5, y + 6 + i * 8, i % 2 ? R[4] : R[5]));
  p.px(x + w - 7, y + h - 7, RAMP.pink[5]);
  p.px(x + w - 6, y + h - 7, RAMP.pink[4]);
  p.glow(x + w / 2, y + h / 2, w * 0.6, R[5], 0.05);
}

function frame(p: Painter, x: number, y: number, w: number, h: number, seal: Ramp) {
  block(p, x, y, w, h, RAMP.wood);
  p.rect(x + 2, y + 2, w - 4, h - 4, RAMP.paper[4]);
  p.rect(x + 3, y + 3, w - 6, h - 6, RAMP.paper[5]);
  p.rect(x + 5, y + 6, w - 10, 1, RAMP.paper[1]);
  p.rect(x + 5, y + 9, w - 13, 1, RAMP.paper[2]);
  p.rect(x + 5, y + 12, w - 11, 1, RAMP.paper[2]);
  ball(p, x + w - 8, y + h - 8, 3, 3, seal);
  p.rect(x + w - 9, y + h - 5, 1, 3, seal[2]);
  p.rect(x + w - 7, y + h - 5, 1, 3, seal[2]);
}

function cat(p: Painter, x: number, y: number, asleep: boolean) {
  const R = r6("#07060a", "#0f0d14", "#17141d", "#201c28", "#2b2634", "#3a3446");
  const inside: Inside = (px, py) => {
    const bx = (px - x - 9) / 9;
    const by = (py - y + 4) / 4.2;
    const body = bx * bx + by * by <= 1 && py <= y;
    const hx = (px - x - 17) / 3.6;
    const hy = (py - y + (asleep ? 4 : 8)) / 3.3;
    const head = hx * hx + hy * hy <= 1;
    const ear = (ex: number) =>
      py <= y - (asleep ? 6 : 10) && py >= y - (asleep ? 9 : 13) && Math.abs(px - ex) <= (py - (y - (asleep ? 10 : 14))) * 0.6;
    const tail = py > y - 2 && py <= y && px >= x - 3 && px <= x + 3;
    return body || head || ear(x + 15) || ear(x + 19) || tail;
  };
  solid(p, x - 5, y - 15, x + 22, y + 1, inside, R);
  if (asleep) {
    p.rect(x + 17, y - 4, 2, 1, R[0]);
    p.text("Z", x + 22, y - 14, RAMP.violet[5]);
    p.text("Z", x + 27, y - 20, RAMP.violet[4]);
  } else {
    p.px(x + 17, y - 8, RAMP.teal[5]);
    p.px(x + 19, y - 8, RAMP.teal[5]);
    p.glow(x + 18, y - 8, 4, LIGHT.teal, 0.25);
  }
  p.px(x + 20, y - 6, RAMP.pink[4]);
}

function stool(p: Painter, x: number, floor: number) {
  ball(p, x + 8, floor - 17, 9, 2.5, RAMP.wood);
  block(p, x + 2, floor - 15, 2, 15, RAMP.wood);
  block(p, x + 13, floor - 15, 2, 15, RAMP.wood);
  p.rect(x + 3, floor - 7, 11, 1, RAMP.wood[1]);
}

function spool(p: Painter, x: number, y: number, R: Ramp) {
  ball(p, x, y, 8, 8, RAMP.case);
  ball(p, x, y, 6, 6, R);
  for (let a = 0; a < 6; a++) {
    const rr = 3.5 + (a % 2);
    p.px(x + Math.cos(a) * rr, y + Math.sin(a) * rr, R[2]);
  }
  ball(p, x, y, 2, 2, RAMP.metal);
}

function mug(p: Painter, x: number, y: number) {
  block(p, x, y, 8, 9, RAMP.cream);
  p.rect(x + 1, y + 1, 6, 1, RAMP.amber[2]);
  p.rect(x + 8, y + 2, 3, 1, INK);
  p.rect(x + 10, y + 3, 1, 3, INK);
  p.rect(x + 8, y + 6, 3, 1, INK);
  p.rect(x + 9, y + 3, 1, 3, RAMP.cream[3]);
}

// ---- the building -------------------------------------------------------------------------------------------------

export const LAMPS = [110, 340, 610, 840, 1110, 1340];

function interior(p: Painter) {
  const W = RAMP.wall;
  p.shade(0, 0, 1500, FLOOR, (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    // ceiling: dark slab with beams
    if (iy < 30) {
      if (iy === 29) return W[5];
      if (iy === 28) return INK;
      return ix % 90 < 5 ? (ix % 90 === 0 ? W[3] : W[2]) : W[0];
    }
    if (iy === 30 || iy === 31) return iy === 30 ? W[0] : W[1];
    // wainscot boards
    if (iy >= 250) {
      if (iy === 250) return INK;
      if (iy === 251) return W[5];
      if (iy >= 302) return iy === 302 ? INK : iy === 303 ? RAMP.darkwood[4] : RAMP.darkwood[2];
      const board = ix % 12;
      if (board === 0) return W[0];
      if (board === 1) return W[4];
      const g = rand(Math.floor(ix / 12), Math.floor(iy / 9), 4);
      return g < 0.18 ? W[2] : W[3];
    }
    // wallpaper: faint stripes, darker towards the ceiling in dithered steps
    const t = (iy - 32) / 218;
    const step = Math.min(3, Math.floor(t * 3 + bayer(ix, iy)));
    const stripe = ix % 18 === 0 ? -1 : ix % 18 === 9 && (iy >> 1) % 3 === 0 ? 1 : 0;
    return W[Math.max(0, Math.min(5, 1 + step + stripe))];
  });
  // plank floor
  const F = RAMP.floor;
  p.shade(0, FLOOR, 1500, ART_H, (x: number, y: number) => {
    const ix = Math.floor(x);
    const gy = Math.floor(y) - FLOOR;
    if (gy === 0) return F[5];
    const row = Math.floor((gy - 1) / 6);
    if ((gy - 1) % 6 === 5 || (ix + row * 29) % 46 === 0) return F[0];
    const g = rand(Math.floor(ix / 6), row, 9);
    const base = gy < 8 ? 3 : 2;
    return F[g < 0.2 ? base - 1 : g > 0.9 ? base + 1 : base];
  });
  // ceiling lamps and the warm pools they throw down the wall
  LAMPS.forEach((x) => {
    p.rect(x, 30, 1, 26, INK);
    solid(p, x - 7, 56, x + 8, 64, (px, py) => py >= 56 && py < 64 && Math.abs(px - x - 0.5) <= 3 + (py - 56) * 0.6, RAMP.case);
    p.rect(x - 3, 64, 7, 1, RAMP.amber[5]);
    p.glow(x + 0.5, 66, 9, LIGHT.hot, 0.6);
    p.glow(x + 0.5, 90, 110, LIGHT.warm, 0.13);
  });
}

function corridor(p: Painter, x: number, label: string) {
  const W = RAMP.wall;
  p.rect(x, 32, 50, FLOOR - 32, W[0]);
  p.rect(x, 32, 2, FLOOR - 32, INK);
  p.rect(x + 48, 32, 2, FLOOR - 32, INK);
  // doorway
  block(p, x + 5, 196, 40, FLOOR - 196, RAMP.darkwood);
  p.shade(x + 9, 200, x + 41, FLOOR, (px: number, py: number) => {
    const t = (py - 200) / (FLOOR - 200);
    return t + bayer(Math.floor(px), Math.floor(py)) * 0.3 > 0.85 ? RAMP.night[1] : VOID;
  });
  // sign
  block(p, x + 7, 178, 36, 14, RAMP.case);
  p.text(label, x + 25, 183, RAMP.teal[5], { align: "center" });
  p.glow(x + 25, 185, 20, LIGHT.teal, 0.18);
  // floor in the gap
  p.rect(x, FLOOR, 50, ART_H - FLOOR, RAMP.floor[1]);
}

// ---- the desk -----------------------------------------------------------------------------------------------------

function deskRoom(p: Painter) {
  // window onto the rainy city
  const wx = 30;
  const wy = 100;
  const ww = 110;
  const wh = 130;
  block(p, wx - 6, wy - 6, ww + 12, wh + 12, RAMP.darkwood);
  p.shade(wx, wy, wx + ww, wy + wh, (x: number, y: number) => {
    const t = (y - wy) / wh;
    const step = Math.min(4, Math.floor(t * 4 + bayer(Math.floor(x), Math.floor(y))));
    const r = rand(Math.floor(x), Math.floor(y), 31);
    if (r > 0.993 && t < 0.6) return RAMP.night[5] + 0;
    return RAMP.night[step + 1];
  });
  ball(p, wx + 80, wy + 28, 9, 9, RAMP.cream, false);
  p.px(wx + 77, wy + 25, RAMP.cream[2]);
  p.px(wx + 83, wy + 31, RAMP.cream[2]);
  p.glow(wx + 80, wy + 28, 34, LIGHT.moon, 0.18);
  const sky = [0.32, 0.55, 0.42, 0.68, 0.38, 0.6, 0.47, 0.7];
  sky.forEach((th, i) => {
    const bw = 11 + (i % 3) * 4;
    const bx = wx + i * 14 - 2;
    const bh = Math.round(wh * th * 0.7);
    block(p, bx, wy + wh - bh, bw, bh + 1, RAMP.city, { rim: RAMP.city[0] });
    for (let yy = wy + wh - bh + 4; yy < wy + wh - 3; yy += 5)
      for (let xx = bx + 3; xx < bx + bw - 3; xx += 4)
        if (rand(xx, yy, 7) < 0.4) {
          const R = rand(xx, yy, 8) < 0.5 ? RAMP.amber : RAMP.teal;
          p.px(xx, yy, R[4]);
          p.light(xx, yy, R[5], 0.4);
        }
  });
  // mullions, sill, curtains
  p.rect(wx + ww / 2 - 1, wy, 2, wh, RAMP.darkwood[1]);
  p.rect(wx, wy + wh / 2 - 1, ww, 2, RAMP.darkwood[1]);
  block(p, wx - 10, wy + wh + 4, ww + 20, 5, RAMP.darkwood);
  const curtain = (x0: number) =>
    p.shade(x0, wy - 12, x0 + 14, wy + wh + 14, (x: number, y: number) => {
      const fold = Math.sin((x - x0) * 1.15 + (y - wy) * 0.02);
      const R = RAMP.violet;
      if (Math.floor(x) === x0 || Math.floor(x) === x0 + 13) return INK;
      return fold > 0.6 ? R[3] : fold > -0.1 ? R[2] : fold > -0.7 ? R[1] : R[0];
    });
  curtain(wx - 18);
  curtain(wx + ww + 4);
  block(p, wx - 22, wy - 15, ww + 44, 3, RAMP.metal);

  poster(p, 166, 106, 44, 48, ["SUDO", "MAKE", "ME A", "SANDWICH"], RAMP.teal);
  poster(p, 218, 118, 36, 36, ["DOCKER", "COMPOSE", "UP -D"], RAMP.teal);

  // clock
  ball(p, 280, 118, 9, 9, RAMP.cream);
  ball(p, 280, 118, 6, 6, RAMP.paper, RAMP.cream[2]);
  p.line(280, 118, 280, 113, INK);
  p.line(280, 118, 284, 118, INK);

  // shelf of books
  block(p, 300, 170, 112, 5, RAMP.wood, { grain: 0.2 });
  block(p, 304, 175, 3, 8, RAMP.metal);
  block(p, 405, 175, 3, 8, RAMP.metal);
  const books: Array<[number, number, Ramp]> = [
    [5, 3, RAMP.violet], [5, 3, RAMP.teal], [4, 1, RAMP.amber], [6, 4, RAMP.pink],
    [5, 2, RAMP.blue], [5, 3, RAMP.green], [4, 1, RAMP.red],
  ];
  let bx = 306;
  books.forEach(([bw, bh2, R], i) => {
    const bh = 18 + bh2 * 3;
    block(p, bx, 170 - bh, bw, bh, R);
    p.rect(bx + 1, 170 - bh + 4, bw - 2, 1, R[1]);
    bx += bw + (i === 3 ? 1 : 0);
  });
  block(p, bx + 2, 152, 6, 18, RAMP.violet);
  block(p, 352, 156, 16, 14, RAMP.case);
  led(p, 359, 162, RAMP.teal, 0.6);
  frame(p, 376, 148, 16, 22, RAMP.amber);
  plant(p, 400, 170, 0.6);

  // chair
  solid(p, 118, 246, 142, 288, (x, y) => (x - 130) ** 2 / 144 + (y - 262) ** 2 / 300 <= 1 || (y >= 276 && y <= 288 && Math.abs(x - 130) <= 13), RAMP.violet);
  p.rect(124, 254, 12, 1, RAMP.violet[5]);
  block(p, 128, 288, 4, 14, RAMP.metal);
  block(p, 118, 302, 24, 3, RAMP.metal);
  ball(p, 120, 307, 2, 2, RAMP.case);
  ball(p, 140, 307, 2, 2, RAMP.case);

  // desk
  block(p, 154, 288, 218, 6, RAMP.wood, { grain: 0.25, seed: 3 });
  block(p, 158, 294, 40, 16, RAMP.darkwood);
  block(p, 161, 297, 34, 6, RAMP.darkwood);
  p.rect(175, 299, 6, 1, RAMP.metal[5]);
  block(p, 362, 294, 5, 16, RAMP.darkwood);
  shadow(p, 263, 311, 220);

  // monitor
  screen(p, 200, 236, 64, 44, "DOCKER PS", [
    [0, 30, RAMP.teal], [4, 22, RAMP.violet], [4, 40, RAMP.amber], [0, 26, RAMP.green],
    [4, 44, RAMP.blue], [0, 18, RAMP.pink], [4, 32, RAMP.teal], [0, 24, RAMP.cream],
  ]);
  block(p, 228, 280, 8, 6, RAMP.case);
  block(p, 218, 285, 28, 3, RAMP.case);
  // keyboard and mouse
  block(p, 250, 284, 30, 4, RAMP.case);
  for (let kx = 252; kx < 278; kx += 3) p.px(kx, 285, RAMP.case[5]);
  block(p, 284, 285, 5, 3, RAMP.case);

  mug(p, 296, 279);
  cat(p, 312, 288, true);
  // desk lamp
  block(p, 344, 285, 12, 3, RAMP.case);
  p.line(350, 285, 344, 266, INK);
  p.line(351, 285, 345, 266, RAMP.metal[3]);
  p.line(344, 266, 352, 254, INK);
  p.line(345, 266, 353, 254, RAMP.metal[3]);
  solid(p, 340, 248, 362, 258, (x, y) => y >= 249 && y < 258 && Math.abs(x - 351) <= 4 + (y - 249) * 0.8, RAMP.amber);
  p.rect(345, 258, 12, 1, LIGHT.hot);
  p.glow(351, 262, 10, LIGHT.hot, 0.55);
  p.glow(351, 274, 60, LIGHT.warm, 0.24);

  // rug and plants
  p.shade(160, 311, 360, 320, (x: number, y: number) => {
    const d = (x - 260) ** 2 / 10000 + (y - 315) ** 2 / 20;
    if (d > 1) return 0;
    if (d > 0.82) return INK;
    if (d > 0.66) return RAMP.violet[2];
    return Math.floor(x / 4) % 5 === 0 ? RAMP.violet[2] : RAMP.violet[1];
  });
  plant(p, 392, FLOOR, 1.3);
  plant(p, 428, FLOOR, 0.85);
}

// ---- the homelab --------------------------------------------------------------------------------------------------

/** Where the rack's status lights are, so the live layer can blink them. */
export const RACK_LEDS: Array<[number, number, number]> = [];
export const TOWER_FAN: [number, number] = [566, 246];

function homelab(p: Painter) {
  // cable tray and drooping runs
  block(p, 530, 64, 380, 4, RAMP.metal);
  const cables: Array<[number, number, Ramp]> = [
    [560, 196, RAMP.red], [640, 128, RAMP.teal], [700, 128, RAMP.amber], [760, 250, RAMP.pink], [830, 232, RAMP.blue],
  ];
  cables.forEach(([x, y, R], i) => {
    const x0 = x - 10 - i * 3;
    const pts: Array<[number, number]> = [];
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      pts.push([x0 + (x - x0) * u, 68 + (y - 68) * u + Math.sin(u * Math.PI) * 6]);
    }
    p.polyline(pts.map(([px, py]) => [px + 1, py]), R[1]);
    p.polyline(pts, R[3]);
  });

  // the desktop tower: glass side, the fan, ram and a gpu
  block(p, 538, 196, 56, 114, RAMP.case);
  block(p, 541, 199, 10, 108, RAMP.case);
  led(p, 545, 204, RAMP.green, 0.7);
  for (let vy = 216; vy < 300; vy += 4) p.rect(543, vy, 6, 1, INK);
  p.rect(553, 200, 38, 106, c("#0d0b16"));
  p.rect(554, 201, 36, 1, RAMP.case[5]);
  p.text("UBUNTU", 555, 205, RAMP.cream[4]);
  p.text("26.04", 555, 212, RAMP.teal[5]);
  p.text("66 CT", 555, 219, RAMP.amber[4]);
  block(p, 556, 230, 32, 34, RAMP.case);
  ball(p, TOWER_FAN[0], TOWER_FAN[1], 8, 8, RAMP.teal);
  ball(p, TOWER_FAN[0], TOWER_FAN[1], 3, 3, RAMP.case);
  p.glow(TOWER_FAN[0], TOWER_FAN[1], 30, LIGHT.teal, 0.3);
  block(p, 578, 234, 3, 26, RAMP.violet);
  block(p, 583, 234, 3, 26, RAMP.violet);
  p.glow(582, 247, 14, LIGHT.violet, 0.25);
  block(p, 556, 270, 32, 8, RAMP.metal);
  p.rect(560, 273, 20, 1, RAMP.teal[4]);
  block(p, 556, 284, 32, 18, RAMP.case);
  p.text("RYZEN", 559, 289, RAMP.amber[4]);
  shadow(p, 566, 311, 70);

  // the rack
  const rx = 612;
  const ry = 128;
  const rw = 96;
  const rh = 182;
  block(p, rx, ry, rw, rh, RAMP.metal);
  p.rect(rx + 3, ry + 3, rw - 6, rh - 6, INK);
  block(p, rx + 4, ry + 4, rw - 8, 12, RAMP.case);
  p.text("DOCKER", rx + 7, ry + 7, RAMP.teal[5]);
  p.text("12U", rx + rw - 18, ry + 7, RAMP.amber[5]);
  const units = 12;
  const uh = 13;
  for (let u = 0; u < units; u++) {
    const uy = ry + 18 + u * uh;
    block(p, rx + 5, uy, rw - 10, uh - 1, RAMP.case);
    p.px(rx + 7, uy + 2, RAMP.metal[4]);
    p.px(rx + rw - 8, uy + 2, RAMP.metal[4]);
    if (u === 0) {
      for (let k = 0; k < 10; k++) {
        p.rect(rx + 12 + k * 6, uy + 4, 4, 4, INK);
        p.px(rx + 13 + k * 6, uy + 5, k % 3 ? RAMP.case[5] : RAMP.teal[3]);
      }
      RACK_LEDS.push([rx + 76, uy + 4, 0], [rx + 80, uy + 4, 1]);
    } else if (u === units - 1) {
      p.rect(rx + 10, uy + 3, 24, 6, SCREEN);
      p.text("UPS", rx + 12, uy + 3, RAMP.green[5]);
      RACK_LEDS.push([rx + 74, uy + 5, 2], [rx + 79, uy + 5, 1]);
    } else {
      RACK_LEDS.push([rx + 10, uy + 5, 0], [rx + 14, uy + 5, 1], [rx + 18, uy + 5, 2]);
      for (let b = 0; b < 4; b++) {
        block(p, rx + 24 + b * 10, uy + 2, 9, uh - 5, RAMP.case);
        p.rect(rx + 26 + b * 10, uy + 5, 5, 1, RAMP.case[0]);
      }
      for (let v = 0; v < 6; v++) p.rect(rx + 68 + v * 3, uy + 3, 1, uh - 7, INK);
    }
  }
  p.glow(rx + rw / 2, ry + rh / 2, 90, LIGHT.teal, 0.06);
  shadow(p, rx + rw / 2, 311, rw + 10);

  // drive shelf
  block(p, 718, 252, 38, 58, RAMP.case);
  for (let d = 0; d < 3; d++) {
    block(p, 721, 256 + d * 12, 32, 10, RAMP.metal);
    p.rect(724, 260 + d * 12, 18, 1, RAMP.metal[1]);
    led(p, 748, 259 + d * 12, RAMP.green, 0.4);
  }
  p.text("3.7TB", 722, 296, RAMP.amber[5]);

  // certificates
  const seals = [RAMP.amber, RAMP.teal, RAMP.pink, RAMP.violet, RAMP.green];
  seals.forEach((R, i) => frame(p, 772 + i * 28, 98, 24, 28, R));
  p.text("VERIFIED", 772, 132, RAMP.amber[5]);

  // n8n desk
  block(p, 768, 288, 120, 6, RAMP.wood, { grain: 0.25, seed: 7 });
  block(p, 772, 294, 5, 16, RAMP.darkwood);
  block(p, 879, 294, 5, 16, RAMP.darkwood);
  block(p, 786, 230, 82, 52, RAMP.case);
  p.rect(789, 233, 76, 46, SCREEN);
  for (let yy = 233; yy < 279; yy += 2) p.rect(789, yy, 76, 1, SCAN);
  p.text("N8N", 792, 236, RAMP.teal[5]);
  // a little workflow graph: nodes and the wires between them
  const nodes: Array<[number, number, Ramp]> = [[796, 252, RAMP.green], [816, 246, RAMP.violet], [816, 262, RAMP.amber], [838, 254, RAMP.pink], [852, 254, RAMP.teal]];
  [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]].forEach(([a, b]) => {
    const [x0, y0] = nodes[a];
    const [x1, y1] = nodes[b];
    p.line(x0 + 7, y0 + 3, x1, y1 + 3, RAMP.case[5]);
  });
  nodes.forEach(([x, y, R]) => {
    block(p, x, y, 8, 7, R);
    p.light(x + 4, y + 3, R[5], 0.3);
  });
  p.glow(827, 256, 60, LIGHT.teal, 0.14);
  block(p, 822, 282, 10, 6, RAMP.case);
  block(p, 804, 284, 40, 4, RAMP.case);

  // ups and a vent
  block(p, 890, 264, 16, 46, RAMP.case);
  p.rect(893, 268, 10, 5, SCREEN);
  p.rect(894, 270, 8, 1, RAMP.green[5]);
  p.light(898, 270, RAMP.green[5], 0.5);
  block(p, 914, 124, 26, 30, RAMP.metal);
  for (let vy = 128; vy < 150; vy += 3) p.rect(917, vy, 20, 1, INK);

  plant(p, 924, FLOOR, 1);
  // floor cables
  const floorCable = (x0: number, x1: number, y: number, R: Ramp) =>
    p.line(x0, FLOOR + 1, x1, y, R[3]);
  floorCable(600, 650, 318, RAMP.red);
  floorCable(700, 780, 322, RAMP.teal);
  floorCable(756, 820, 316, RAMP.amber);
}

// ---- the workshop -------------------------------------------------------------------------------------------------

function workshop(p: Painter) {
  // pegboard with tools
  block(p, 1016, 96, 132, 108, RAMP.darkwood);
  p.rect(1019, 99, 126, 102, RAMP.darkwood[2]);
  for (let gy = 103; gy < 200; gy += 6) for (let gx = 1023; gx < 1144; gx += 6) p.px(gx, gy, RAMP.darkwood[0]);
  // wrench
  solid(p, 1028, 110, 1036, 160, (x, y) => (Math.abs(x - 1032) <= 1.5 && y > 116 && y < 156) || ((x - 1032) ** 2 + (y - 113) ** 2 <= 16 && !(Math.abs(x - 1032) < 1.5 && y < 113)) || (x - 1032) ** 2 + (y - 157) ** 2 <= 9, RAMP.metal);
  // screwdrivers
  [[1046, RAMP.red], [1054, RAMP.amber], [1062, RAMP.teal]].forEach(([x, R]) => {
    block(p, x as number, 112, 5, 14, R as Ramp);
    block(p, (x as number) + 1, 126, 3, 18, RAMP.metal);
  });
  // hammer
  block(p, 1076, 114, 18, 7, RAMP.metal);
  block(p, 1083, 121, 4, 34, RAMP.wood);
  // pliers
  p.line(1104, 112, 1100, 150, INK);
  p.line(1108, 112, 1112, 150, INK);
  block(p, 1098, 132, 4, 20, RAMP.red);
  block(p, 1110, 132, 4, 20, RAMP.red);
  ball(p, 1106, 124, 3, 3, RAMP.metal);
  // tape measure and a saw
  ball(p, 1130, 120, 8, 8, RAMP.amber);
  ball(p, 1130, 120, 3, 3, RAMP.case);
  solid(p, 1120, 150, 1146, 168, (x, y) => y >= 152 && y <= 166 && x >= 1124 && x <= 1144 && y - 152 <= (1144 - x) * 0.8, RAMP.metal);
  block(p, 1118, 150, 8, 12, RAMP.wood);
  for (let k = 0; k < 6; k++) p.px(1140 - k * 3, 167 - k * 2, RAMP.metal[1]);
  p.glow(1082, 150, 70, LIGHT.warm, 0.05);

  // blueprints
  block(p, 1158, 106, 28, 34, RAMP.blue);
  for (let g = 1161; g < 1184; g += 4) p.rect(g, 109, 1, 28, RAMP.blue[2]);
  for (let g = 109; g < 138; g += 4) p.rect(1161, g, 22, 1, RAMP.blue[2]);
  p.rect(1164, 116, 12, 10, RAMP.blue[5]);
  p.rect(1165, 117, 10, 8, RAMP.blue[3]);
  p.line(1164, 130, 1180, 130, RAMP.paper[5]);
  block(p, 1190, 112, 26, 28, RAMP.paper);
  p.text("PLA", 1193, 116, RAMP.amber[2]);
  p.text("PETG", 1193, 124, RAMP.teal[2]);

  // neon sign
  const sx = 1286;
  const sy = 110;
  p.text("PROTOPRIME", sx, sy, RAMP.pink[5], { font: "big", align: "center", outline: RAMP.pink[1] });
  p.text("3D", sx, sy + 11, RAMP.teal[5], { font: "big", align: "center", outline: RAMP.teal[1] });
  p.glowLine(sx - 28, sy + 3, sx + 28, sy + 3, 16, LIGHT.pink, 0.22);
  p.glow(sx, sy + 14, 14, LIGHT.teal, 0.3);

  // parts shelf
  block(p, 1158, 196, 82, 5, RAMP.wood, { grain: 0.2 });
  block(p, 1164, 184, 10, 12, RAMP.teal);
  solid(p, 1182, 176, 1196, 196, (x, y) => y >= 178 && y < 196 && Math.abs(x - 1189) <= 3 + Math.sin(((y - 178) / 18) * Math.PI) * 4, RAMP.cream);
  solid(p, 1204, 182, 1232, 196, (x, y) => y >= 188 && y < 196 && Math.abs(x - 1218) <= 12 - (196 - y) * 0.5 || (y >= 182 && y < 189 && x >= 1214 && x <= 1222), RAMP.violet);

  // workbench
  block(p, 1012, 286, 204, 6, RAMP.wood, { grain: 0.3, seed: 11 });
  block(p, 1016, 292, 6, 18, RAMP.darkwood);
  block(p, 1206, 292, 6, 18, RAMP.darkwood);
  block(p, 1028, 294, 50, 14, RAMP.darkwood);
  p.rect(1050, 300, 6, 1, RAMP.metal[5]);
  block(p, 1090, 276, 28, 10, RAMP.case);
  p.text("CAL", 1095, 279, RAMP.teal[5]);
  block(p, 1124, 278, 18, 8, RAMP.paper);
  p.rect(1127, 281, 10, 1, RAMP.paper[1]);
  p.rect(1127, 283, 7, 1, RAMP.paper[1]);
  block(p, 1190, 274, 14, 12, RAMP.metal);
  block(p, 1186, 270, 22, 5, RAMP.metal);
  cat(p, 1022, 286, false);
  block(p, 1164, 292, 30, 18, RAMP.red);
  p.rect(1167, 296, 24, 1, RAMP.red[5]);
  block(p, 1174, 288, 10, 4, RAMP.metal);

  // printer table and the printer
  block(p, 1226, 266, 130, 5, RAMP.metal);
  block(p, 1232, 271, 4, 39, RAMP.metal);
  block(p, 1346, 271, 4, 39, RAMP.metal);
  block(p, 1238, 252, 104, 14, RAMP.case);
  block(p, 1250, 196, 5, 56, RAMP.metal);
  block(p, 1326, 196, 5, 56, RAMP.metal);
  block(p, 1250, 192, 81, 5, RAMP.metal);
  block(p, 1258, 244, 64, 4, RAMP.metal);
  block(p, 1316, 180, 3, 13, RAMP.metal);
  spool(p, 1318, 180, RAMP.violet);
  p.glow(1290, 228, 70, LIGHT.violet, 0.1);
  shadow(p, 1290, 311, 140);

  // filament shelves
  [204, 250].forEach((y, row) => {
    block(p, 1370, y, 78, 5, RAMP.wood, { grain: 0.2 });
    const R = row ? [RAMP.pink, RAMP.green, RAMP.blue] : [RAMP.violet, RAMP.teal, RAMP.amber];
    R.forEach((r, i) => spool(p, 1384 + i * 24, y - 9, r));
  });

  // hanging work lamp
  p.rect(1290, 30, 1, 66, INK);
  solid(p, 1278, 96, 1303, 106, (x, y) => y >= 96 && y < 106 && Math.abs(x - 1290.5) <= 3 + (y - 96) * 0.9, RAMP.amber);
  p.rect(1283, 106, 16, 1, LIGHT.hot);
  p.glow(1290.5, 108, 12, LIGHT.hot, 0.6);
  p.glow(1290, 140, 120, LIGHT.warm, 0.12);

  stool(p, 1358, FLOOR);
  plant(p, 1436, FLOOR, 1);
}

// ---- the printer, drawn live -------------------------------------------------------------------------------------

const PART_H = 14;
// the print's half width per layer from the bed up: a little stepped vase
const partHalf = (layer: number) => (layer < 3 ? 8 : layer < 6 ? 6 : layer < 11 ? 4 : 6 - (layer - 11));

/** The printer's moving parts at progress k (0 empty bed .. 1 done): the part so far, gantry, head, screen. */
export function drawPrinter(p: Painter, k: number, t: number) {
  const done = k >= 1;
  const layers = Math.min(PART_H, k * PART_H);
  const full = Math.floor(layers);
  const cx = 1288;
  // finished layers, lit from the top left
  for (let l = 0; l < full; l++) {
    const hw = partHalf(l);
    const y = 243 - l;
    p.rect(cx - hw, y, hw * 2, 1, l === full - 1 ? RAMP.teal[5] : RAMP.teal[3]);
    p.px(cx - hw, y, RAMP.teal[4]);
    p.px(cx + hw - 1, y, RAMP.teal[1]);
  }
  // the layer being laid down: the nozzle sweeps it, leaving hot filament behind
  const top = 243 - full;
  let nx = cx;
  if (!done) {
    const hw = partHalf(full);
    const sweep = layers - full;
    const dir = full % 2 ? -1 : 1;
    nx = cx - dir * hw + dir * Math.round(sweep * hw * 2);
    const a = Math.min(nx, cx - dir * hw);
    p.rect(a, top, Math.abs(nx - (cx - dir * hw)), 1, RAMP.teal[4]);
    p.px(nx, top, RAMP.amber[5]);
    p.light(nx, top, LIGHT.warm, 0.6);
  } else nx = cx + Math.round(Math.sin(t * 1.5) * 20);
  // gantry rides one layer above the print, the head on it
  const gy = top - 12;
  block(p, 1255, gy, 71, 3, RAMP.metal);
  block(p, nx - 6, gy - 6, 12, 12, RAMP.violet);
  p.rect(nx - 3, gy - 3, 6, 1, RAMP.violet[1]); // fan slot
  p.rect(nx - 1, gy + 6, 2, 4, done ? RAMP.metal[3] : RAMP.amber[5]);
  if (!done) p.glow(nx, gy + 9, 6, LIGHT.warm, 0.5);
  // filament from the spool down into the head
  p.line(1318, 186, nx, gy - 6, RAMP.violet[4]);
  // screen: progress, then OK
  p.rect(1244, 256, 16, 7, SCREEN);
  const label = done ? "OK" : `${Math.floor(k * 100)}%`;
  p.text(label, 1252, 257, done ? RAMP.green[5] : RAMP.teal[5], { align: "center" });
  p.light(1252, 259, RAMP.teal[5], 0.4);
  if (done) p.glow(cx, 238, 18, LIGHT.teal, 0.25 + 0.15 * Math.sin(t * 4));
}

// ---- the roof -----------------------------------------------------------------------------------------------------

/** Where the roof's string-light bulbs hang, for the live layer. */
export const BULBS: Array<[number, number]> = [];
export const BEACON: [number, number] = [1712, 96];

// anime dusk: deep indigo overhead warming to a magenta city haze at the horizon
const DUSK = r6("#08081a", "#0e0d28", "#18143a", "#26184c", "#3c1c58", "#5a2360").concat(r6("#7c2d62", "#a0405e", "#c05a5a", "#d87454", "#e8905a", "#f0aa6a").slice(0, 3));
const HAZE = r6("#0c0a1c", "#151230", "#1f1840", "#2a1d4c", "#372356", "#462a60");
const BLD = r6("#06060e", "#0b0b18", "#111224", "#171a30", "#1f233d", "#2a304e");
const CONCRETE = r6("#121218", "#1e1e28", "#2c2c3a", "#3e3e4e", "#555566", "#72727f");

/** A lit window grid on a building face: framed panes, whole office floors on, the odd teal screen. */
function windows(p: Painter, x: number, y: number, w: number, h: number, seed: number, lit: number, R: Ramp) {
  for (let yy = y, row = 0; yy + 3 < y + h; yy += 5, row++) {
    const floorOn = rand(row, seed, 41) < lit * 0.5;
    for (let xx = x, col = 0; xx + 2 < x + w; xx += 4, col++) {
      const on = floorOn ? rand(col, row, seed) > 0.15 : rand(col, row, seed + 7) < lit;
      p.rect(xx, yy, 3, 3, R[0]);
      if (!on) {
        p.rect(xx, yy, 3, 1, R[2]);
        continue;
      }
      const W = rand(col, row, seed + 3) < 0.75 ? RAMP.amber : RAMP.teal;
      p.rect(xx, yy, 3, 3, W[3]);
      p.rect(xx, yy, 3, 1, W[4]);
      p.px(xx + 1, yy + 2, W[2]); // blind cord
      p.light(xx + 1, yy + 1, W[5], 0.18);
    }
  }
}

/** A vertical neon sign: lit frame, a stack of abstract glyph strokes, a coloured spill on the wall. */
function neon(p: Painter, x: number, y: number, h: number, R: Ramp, seed: number) {
  block(p, x, y, 9, h, RAMP.case, { flat: true });
  p.rect(x + 1, y + 1, 7, 1, R[4]);
  p.rect(x + 1, y + h - 2, 7, 1, R[4]);
  for (let gy = y + 4; gy + 5 < y + h - 2; gy += 7) {
    const k = Math.floor(rand(gy, seed, 9) * 4);
    p.rect(x + 2, gy + (k & 1 ? 0 : 2), 5, 1, R[5]);
    p.rect(x + (k & 2 ? 2 : 6), gy, 1, 5, R[5]);
    p.rect(x + 4, gy + 4, k > 1 ? 3 : 1, 1, R[5]);
  }
  p.glow(x + 4.5, y + h / 2, h * 0.6, R[5], 0.22);
  p.glowLine(x + 4.5, y + 2, x + 4.5, y + h - 2, 6, R[5], 0.2);
}

/** A cylindrical water tank on legs, the classic roof silhouette. */
function tank(p: Painter, x: number, base: number, w: number, h: number, R: Ramp) {
  const top = base - h - 6;
  for (const lx of [x + 2, x + w - 4]) block(p, lx, base - 7, 2, 7, R, { flat: true });
  p.rect(x + 1, base - 7, w - 2, 1, R[1]);
  solid(p, x, top, x + w, base - 7, (px, py) => py >= top + 2 && py < base - 7 && px >= x && px < x + w, R);
  ball(p, x + w / 2, top + 2, w / 2, 2.5, R);
  for (let yy = top + 6; yy < base - 8; yy += 4) p.rect(x + 1, yy, w - 2, 1, R[2]);
}

export const ROOF_X = 1500;
/** Where the avatar sits on the crate by the fire (drawn live, so the fire lights it). */
export const SEAT: [number, number] = [1640, 296];

// The roof's backdrop is three layers the live view slides at their own speeds (see PARALLAX); the static world
// paints them in place.
function roofSky(p: Painter) {
  const x0 = ROOF_X;
  // sky in dithered steps, stars only up where the haze thins out
  p.shade(x0, 0, ART_W, FLOOR, (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const t = Math.min(1, Math.max(0, (iy - 40) / 230));
    const step = Math.min(DUSK.length - 1, Math.floor(t * t * (DUSK.length - 1) + bayer(ix, iy)));
    const r = rand(ix, iy, 77);
    if (iy < 170 && r > 0.9965) return r > 0.9993 ? RAMP.cream[5] : RAMP.night[5] + 0x00101010;
    return DUSK[step];
  });
  for (let i = 0; i < 7; i++) {
    const sx = x0 + 20 + rand(i, 1, 5) * 420;
    const sy = 20 + rand(i, 2, 5) * 110;
    p.px(sx, sy, RAMP.cream[5]);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) p.px(sx + dx, sy + dy, RAMP.cream[2]);
    p.glow(sx + 0.5, sy + 0.5, 5, LIGHT.moon, 0.3);
  }
  // a big pale moon low over the right, a thin cloud across it
  ball(p, 1862, 104, 22, 22, RAMP.cream, false);
  const crater = RAMP.cream.map((v, i) => RAMP.cream[Math.max(0, i - 1)]);
  ball(p, 1854, 97, 5, 4, crater, false);
  ball(p, 1871, 112, 3, 3, crater, false);
  ball(p, 1868, 95, 2, 2, crater, false);
  p.glow(1862, 104, 100, LIGHT.moon, 0.13);
  p.glow(1862, 104, 36, LIGHT.moon, 0.2);
  // long thin anime clouds: a lit top edge, a darker belly, tapered ends
  for (const [cx, cy, w] of [[1836, 116, 80], [1590, 164, 110], [1760, 200, 140]] as const) {
    const C = DUSK[cy > 150 ? 7 : 5];
    for (let k = 0; k < 4; k++) p.rect(cx - w / 2 + k * 8 + (k % 2) * 5, cy + k, w - k * 16, 1, k === 0 ? DUSK[8] : C);
  }
}

function roofFar(p: Painter) {
  const x0 = ROOF_X;
  // far skyline: hazy towers, specks of windows, a lattice broadcast tower
  let bx = x0 - 4;
  for (let i = 0; bx < ART_W; i++) {
    const bw = 10 + Math.floor(rand(i, 11, 1) * 16);
    const bh = 70 + Math.floor(rand(i, 11, 2) * 70);
    p.rect(bx, FLOOR - bh, bw, bh, HAZE[2]);
    p.rect(bx, FLOOR - bh, bw, 1, HAZE[4]);
    if (rand(i, 11, 3) > 0.5) p.rect(bx + 2, FLOOR - bh - 4, bw - 4, 4, HAZE[2]);
    for (let yy = FLOOR - bh + 3; yy < FLOOR; yy += 3)
      for (let xx = bx + 1; xx < bx + bw - 1; xx += 2)
        if (rand(xx, yy, 13) < 0.1) p.px(xx, yy, rand(xx, yy, 14) < 0.7 ? RAMP.amber[2] : RAMP.teal[2]);
    bx += bw + 2;
  }
  const [tx, ty] = BEACON;
  const half = (y: number) => 1 + ((y - ty) / (FLOOR - ty)) ** 1.6 * 22;
  for (let y = ty + 4; y < FLOOR; y++) {
    const hw = half(y);
    p.px(tx - hw, y, RAMP.red[2]);
    p.px(tx + hw, y, RAMP.red[3]);
  }
  for (let y = ty + 10; y < FLOOR - 6; y += 8) {
    const a = half(y);
    const b = half(y + 8);
    p.line(tx - a, y, tx + b, y + 8, RAMP.red[1]);
    p.line(tx + a, y, tx - b, y + 8, RAMP.red[1]);
    p.rect(tx - a, y, a * 2 + 1, 1, RAMP.red[2]);
  }
  p.rect(tx, ty, 1, 6, RAMP.metal[4]);
  block(p, tx - half(150) - 2, 150, half(150) * 2 + 5, 5, RAMP.red);
  for (let x = tx - half(150); x < tx + half(150); x += 3) p.light(x, 152, LIGHT.warm, 0.4);
  p.glow(tx, 152, 18, LIGHT.warm, 0.2);
}

function roofMid(p: Painter) {
  const x0 = ROOF_X;
  // mid skyline: setbacks, framed windows, roof tanks and AC units, neon signs, a billboard
  let bx = x0 - 6;
  for (let i = 0; bx < ART_W; i++) {
    const bw = 24 + Math.floor(rand(i, 21, 1) * 26);
    const bh = 50 + Math.floor(rand(i, 21, 2) * 60);
    const top = FLOOR - bh;
    block(p, bx, top, bw, bh, BLD, { rim: BLD[0] });
    p.rect(bx + bw - 3, top + 2, 2, bh - 2, BLD[1]); // shaded side
    windows(p, bx + 4, top + 6, bw - 9, bh - 10, i * 13 + 5, 0.16, BLD);
    const kind = Math.floor(rand(i, 21, 3) * 4);
    if (kind === 0) {
      // setback: a narrower crown with its own windows and a mast
      const sw = Math.floor(bw * 0.55);
      const sx = bx + Math.floor((bw - sw) / 2);
      block(p, sx, top - 16, sw, 17, BLD, { rim: BLD[0] });
      windows(p, sx + 3, top - 12, sw - 6, 11, i * 7, 0.3, BLD);
      p.rect(sx + sw / 2, top - 30, 1, 14, RAMP.metal[3]);
      led(p, sx + sw / 2, top - 31, RAMP.red, 0.5);
    } else if (kind === 1) {
      tank(p, bx + 4, top, 10, 9, RAMP.metal);
      block(p, bx + bw - 14, top - 5, 9, 5, RAMP.metal); // AC unit
      p.rect(bx + bw - 12, top - 3, 5, 1, RAMP.metal[1]);
    } else if (kind === 2) {
      neon(p, bx + bw - 6, top + 8, 34, [RAMP.pink, RAMP.teal, RAMP.violet][i % 3], i);
      block(p, bx + 5, top - 4, 7, 4, RAMP.metal);
    } else {
      p.rect(bx + 6, top - 10, 1, 10, RAMP.metal[3]);
      p.rect(bx + 4, top - 7, 5, 1, RAMP.metal[3]);
      led(p, bx + 6, top - 11, RAMP.red, 0.4);
    }
    bx += bw + 3;
  }}

function roofFloor(p: Painter) {
  const x0 = ROOF_X;
  // stone roof tiles
  const S = RAMP.stone;
  p.shade(x0, FLOOR, ART_W, ART_H, (x: number, y: number) => {
    const ix = Math.floor(x);
    const gy = Math.floor(y) - FLOOR;
    if (gy === 0) return S[5];
    if (gy === 1) return S[4];
    const row = Math.floor((gy - 2) / 7);
    const off = row % 2 ? 9 : 0;
    if ((gy - 2) % 7 === 6 || (ix + off) % 18 === 0) return S[0];
    return rand(Math.floor((ix + off) / 18), row, 3) < 0.3 ? S[1] : S[2];
  });
}

function roofNear(p: Painter) {
  const x0 = ROOF_X;
  // a rooftop billboard on stilts, glowing
  const [bbx, bby] = [1606, 196];
  for (const lx of [bbx + 8, bbx + 48]) block(p, lx, bby + 20, 3, 18, RAMP.metal, { flat: true });
  block(p, bbx, bby, 60, 22, RAMP.case);
  p.rect(bbx + 2, bby + 2, 56, 18, RAMP.violet[1]);
  p.rect(bbx + 2, bby + 2, 56, 1, RAMP.pink[4]);
  p.rect(bbx + 2, bby + 19, 56, 1, RAMP.pink[4]);
  p.text("OPEN", bbx + 30, bby + 4, RAMP.pink[5], { align: "center" });
  p.text("CHANNEL", bbx + 30, bby + 12, RAMP.teal[5], { align: "center" });
  p.glow(bbx + 30, bby + 11, 40, LIGHT.pink, 0.2);

  // chain-link fence along the roof's edge: posts, rails, a see-through diamond mesh
  const FT = 238;
  for (let y = FT + 2; y < FLOOR - 2; y++)
    for (let x = x0; x < 1846; x++) {
      const d = (x + y) % 6;
      const e = (x - y + 600) % 6;
      if (d === 0 || e === 0) p.dot(x, y, d === 0 && e === 0 ? CONCRETE[4] : CONCRETE[3], 0.6);
    }
  block(p, x0, FT, 346, 3, RAMP.metal);
  block(p, x0, FLOOR - 4, 346, 3, RAMP.metal);
  for (let x = x0 + 10; x < 1846; x += 42) block(p, x, FT - 2, 3, FLOOR - FT + 2, RAMP.metal);

  // stairwell hut with a water tank on top, a lamp over the door
  const [hx, hy, hw] = [1850, 222, 104];
  block(p, hx, hy, hw, FLOOR - hy, CONCRETE, { grain: 0.15, seed: 8 });
  for (let y = hy + 20; y < FLOOR; y += 20) p.rect(hx + 2, y, hw - 4, 1, CONCRETE[2]);
  block(p, hx - 3, hy - 4, hw + 6, 5, CONCRETE);
  block(p, hx + 14, 262, 22, 48, RAMP.metal);
  p.rect(hx + 18, 268, 14, 10, SCREEN);
  p.rect(hx + 18, 268, 14, 1, RAMP.blue[3]);
  p.rect(hx + 32, 286, 2, 3, RAMP.amber[4]);
  block(p, hx + 20, 252, 10, 4, RAMP.metal);
  p.rect(hx + 22, 255, 6, 1, LIGHT.hot);
  p.glow(hx + 25, 257, 30, LIGHT.warm, 0.35);
  tank(p, hx + 54, hy - 4, 30, 30, RAMP.blue);
  block(p, hx + 60, hy - 14, 6, 10, RAMP.metal); // pipe stub
  p.rect(hx + 46, hy + 12, 24, 1, RAMP.metal[2]);
  block(p, hx + 72, 288, 20, 22, RAMP.metal); // AC unit with a fan grille
  p.circle(hx + 82, 299, 6, RAMP.metal[1]);
  p.circle(hx + 82, 299, 3, RAMP.metal[2]);

  // vending machine, glowing against the hut
  const [vx, vy] = [1818, 266];
  block(p, vx, vy, 26, FLOOR - vy, RAMP.red);
  p.rect(vx + 3, vy + 4, 20, 22, RAMP.cream[4]);
  for (let r = 0; r < 3; r++)
    for (let k = 0; k < 5; k++) {
      const C = [RAMP.blue, RAMP.amber, RAMP.green, RAMP.pink][(r + k) % 4];
      p.rect(vx + 4 + k * 4, vy + 6 + r * 7, 2, 4, C[4]);
      p.px(vx + 4 + k * 4, vy + 6 + r * 7, C[5]);
      p.px(vx + 5 + k * 4, vy + 11 + r * 7, RAMP.amber[5]);
    }
  p.rect(vx + 4, vy + 30, 9, 5, RAMP.case[1]);
  p.rect(vx + 17, vy + 30, 4, 3, RAMP.metal[4]);
  p.glow(vx + 13, vy + 16, 34, LIGHT.hot, 0.35);
  p.glow(vx + 13, FLOOR + 6, 30, LIGHT.hot, 0.15);

  // the hangout: stool, cat, crate seat with the avatar by the fire
  stool(p, 1522, FLOOR);
  cat(p, 1540, FLOOR, true);
  block(p, 1628, 296, 22, 14, RAMP.wood, { grain: 0.3, seed: 5 });
  p.rect(1631, 302, 16, 1, RAMP.wood[1]);
  p.glow(1595, 300, 80, LIGHT.warm, 0.12);

  // string lights from the fence post to the hut
  for (let x = 1556; x <= 1850; x++) {
    const t = (x - 1556) / 294;
    const y = 232 + Math.sin(t * Math.PI) * 16;
    p.px(x, y, INK);
    if ((x - 1556) % 21 === 10) BULBS.push([x, y + 3]);
  }
  BULBS.forEach(([x, y]) => {
    p.rect(x, y - 2, 1, 2, INK);
    ball(p, x + 0.5, y + 1, 1.5, 2, RAMP.amber);
  });

  plant(p, 1690, FLOOR, 1.1);
  plant(p, 1800, FLOOR, 0.8);
}

/** Roof backdrop layers, far to near: [speed relative to the camera, painter]. */
export const PARALLAX: Array<[number, (p: Painter) => void]> = [
  [0.12, roofSky],
  [0.4, roofFar],
  [0.7, roofMid],
];

/** Everything that moves with the camera; the roof's sky is left empty for the parallax layers. */
export function paintBase(p: Painter) {
  RACK_LEDS.length = 0;
  BULBS.length = 0;
  p.rect(0, 0, ROOF_X, ART_H, VOID);
  interior(p);
  corridor(p, 450, "LAB >");
  corridor(p, 950, "MAKE >");
  corridor(p, 1450, "ROOF >");
  deskRoom(p);
  homelab(p);
  workshop(p);
  roofFloor(p);
  roofNear(p);
}

/** Only what light falls onto: walls, floors, corridors. Whatever paintBase adds on top of it casts shadows. */
export function paintBackdrop(p: Painter) {
  p.rect(0, 0, ROOF_X, ART_H, VOID);
  interior(p);
  corridor(p, 450, "LAB >");
  corridor(p, 950, "MAKE >");
  corridor(p, 1450, "ROOF >");
  roofFloor(p);
}

/** The whole static world, every layer in place. */
export function paintWorld(p: Painter) {
  p.rect(0, 0, ART_W, ART_H, VOID);
  for (const [, paint] of PARALLAX) paint(p);
  paintBase(p);
}

// ---- the foreground, a strip of dark silhouettes that slides past faster than the camera --------------------------

export const FG_SPEED = 1.35;
export const FG_H = 60;
const FG = r6("#030206", "#06050a", "#09070f", "#0d0a15", "#130f1d", "#1b1629");

/** Paints the strip (w x FG_H, bottom row = bottom of the view). Kept low so it frames the scene, not hides it. */
export function paintForeground(p: Painter, w: number) {
  for (let i = 0, x = 60; x < w - 40; i++) {
    const kind = Math.floor(rand(i, 1, 31) * 4);
    const s = 0.8 + rand(i, 2, 31) * 0.5;
    if (kind === 0) {
      // a big leafy plant, leaves fanning up out of the frame's bottom
      for (let k = 0; k < 7; k++)
        leaf(p, x + (k - 3) * 3, FG_H + 2, (26 + rand(i, k + 5, 31) * 14) * s, 5 * s, -Math.PI / 2 + (k - 3) * 0.32, FG);
    } else if (kind === 1) {
      // the corner of a crate
      block(p, x - 22 * s, FG_H - 24 * s, 44 * s, 26 * s, FG, { rim: FG[0] });
      p.rect(x - 18 * s, FG_H - 14 * s, 36 * s, 1, FG[1]);
    } else if (kind === 2) {
      // a tuft of tall grass
      for (let k = 0; k < 9; k++) {
        const bx = x + (k - 4) * 3;
        const h = (16 + rand(i, k + 20, 31) * 22) * s;
        p.line(bx, FG_H, bx + (k - 4) * 1.5, FG_H - h, k % 3 ? FG[3] : FG[5]);
        p.line(bx + 1, FG_H, bx + 1 + (k - 4) * 1.5, FG_H - h + 2, FG[2]);
      }
    } else {
      // a ball of cable
      ball(p, x, FG_H - 6 * s, 16 * s, 12 * s, FG, FG[0]);
    }
    x += 220 + rand(i, 3, 31) * 220;
  }
}
