// The avatar is pixelfx's own posed skeleton (src/core/rig.js), recoloured part by part into a hoodie, jeans, sneakers
// and a cap, so it is shaded and outlined exactly like every effect around it.
import { hex, posed, posedParts, skeleton, STAND } from "../../../lib/pixelfx/core/index.js";

type Pose = typeof STAND & Record<string, number>;
export interface AvatarSprite {
  xs: number[];
  ys: number[];
  cs: number[];
}

const R = (a: string[]) => a.map((c) => hex(c) as number);
// lit to dark, one ramp per material
const MAT = {
  hoodie: R(["#c684ff", "#9a48ec", "#6b2cc0", "#481c88", "#2b1252"]),
  skin: R(["#f8d6b4", "#f3c49d", "#d79a74", "#a86a50", "#6a3a2c"]),
  hair: R(["#4a3f5c", "#3a3149", "#2d263c", "#1d1828", "#120f1a"]),
  pants: R(["#7d8aa3", "#56617a", "#3a4358", "#262c3d", "#151925"]),
  shoes: R(["#f4f0ec", "#c8c4cc", "#8a8494", "#4b4658", "#2a2634"]),
};
const INK = hex("#0e0c14") as number;
const MARK = hex("#4ce8d8") as number;
// the rig's flat tones (see DUMMY_PAL in actor.js), lit to dark
const TONE: Record<string, number> = {
  ece6e4: 0, c3b9b6: 1, "958986": 2, "6a5e5c": 3, "584d4b": 3, "3f3534": 4, "332b2a": 4,
};
const PART_MAT: Record<string, keyof typeof MAT> = {
  pelvis: "pants", waist: "hoodie", chest: "hoodie", neck: "skin", head: "hair", face: "skin",
  upperN: "hoodie", elbowN: "hoodie", foreN: "hoodie", handN: "skin",
  upperF: "hoodie", elbowF: "hoodie", foreF: "hoodie", handF: "skin",
  thighN: "pants", kneeN: "pants", shinN: "pants", footN: "shoes",
  thighF: "pants", kneeF: "pants", shinF: "pants", footF: "shoes",
};
// parts drawn alone only know their mean depth; these small ones would lose to the hood and hips without a nudge
const BONUS: Record<string, number> = { face: 100, head: 90, handN: 50, foreN: 5 };

const CAP = [
  "..kkkkk...",
  ".k12221k..",
  "k1222233k.",
  "k2233334kkkk",
  "kkkkkkk4443k",
  "........kkk.",
];

function render(pose: Pose): AvatarSprite {
  const best = new Map<number, [string, number]>();
  for (const part of posedParts(pose)) {
    const z = part.z + (BONUS[part.name] ?? 0);
    for (let i = 0; i < part.n; i++) {
      const key = part.ys[i] * 64 + part.xs[i];
      const cur = best.get(key);
      if (!cur || z > cur[1]) best.set(key, [part.name, z]);
    }
  }
  const r = posed(pose);
  const out: AvatarSprite = { xs: [], ys: [], cs: [] };
  const put = (x: number, y: number, c: number) => {
    out.xs.push(x);
    out.ys.push(y);
    out.cs.push(c);
  };
  for (let i = 0; i < r.n; i++) {
    const tone = TONE[(r.color[i] >>> 0).toString(16).slice(2)];
    if (tone === undefined) {
      put(r.xs[i], r.ys[i], (r.color[i] >>> 0).toString(16).endsWith("140c0e") ? INK : MARK);
      continue;
    }
    const name = best.get(r.ys[i] * 64 + r.xs[i])?.[0] ?? "chest";
    put(r.xs[i], r.ys[i], MAT[PART_MAT[name] ?? "hoodie"][tone]);
  }
  const head = skeleton(pose).joints.head;
  const hx = Math.round(head[0]);
  const hy = Math.round(head[1]);
  CAP.forEach((row, ry) =>
    [...row].forEach((ch, rx) => {
      if (ch !== ".") put(hx + rx - 4, hy + ry - 5, ch === "k" ? INK : MAT.hoodie[+ch - 1]);
    })
  );
  put(hx + 2, hy, INK);
  put(hx + 2, hy - 1, MAT.hair[2]);
  return out;
}

const WALK: Pose[] = [
  { ...STAND, ffx: 5, fbx: -5, fx: -7, fy: -16, bx: 9, by: -17 },
  { ...STAND, ffx: 0, fbx: 1, fby: -7, crouch: -1, fx: -2, bx: 4 },
  { ...STAND, ffx: -5, fbx: 6, fx: 5, fy: -17, bx: -3, by: -16 },
  { ...STAND, ffx: 1, ffy: -7, fbx: 0, crouch: -1, fx: -2, fy: -14, bx: 3 },
];
const SIT: Pose = { ...STAND, crouch: 11, ffx: 9, ffy: -3, fbx: 6, fby: -3, fx: 7, fy: -17, bx: 9, by: -18 };

let sprites: { stand: AvatarSprite; walk: AvatarSprite[]; sit: AvatarSprite } | null = null;
const all = () =>
  (sprites ??= { stand: render(STAND as Pose), walk: WALK.map(render), sit: render(SIT) });

/** frame: -1 standing, 0..3 walking, "sit" sitting. Feet (or seat) at (x, y), facing right unless flip. */
export function avatarSprite(frame: number | "sit"): AvatarSprite {
  const s = all();
  return frame === "sit" ? s.sit : frame < 0 ? s.stand : s.walk[frame % 4];
}

interface PixelSink {
  px(x: number, y: number, c: number): void;
}
export function drawAvatar(p: PixelSink, x: number, y: number, frame: number | "sit", flip = false) {
  const s = avatarSprite(frame);
  for (let i = 0; i < s.xs.length; i++) p.px(x + (flip ? -s.xs[i] : s.xs[i]), y + s.ys[i], s.cs[i]);
}
