/**
 * Ignita's coil: a wire coil on a 2D canvas that bends into a ring, heats up like a filament and lights the sun
 * in the logo. The landing page poses it section by section as you scroll; sign up and sign in hold one pose.
 *
 * Distances in a pose are shares of the window until resolve() turns them into pixels. Everything drawn is a solid
 * colour mixed toward the ground it sits on, so a near loop hides the ones behind it, on night and on paper alike.
 */

export type Pose = {
  /** 0 a straight coil, 1 a closed ring. */
  bend: number;
  /** Length of the coil in ring radiuses. A closed ring is 2 pi. */
  span: number;
  /** Radius of one loop of wire, as a share of the ring's radius. */
  loop: number;
  /** How far each loop opens out of the ring's plane. */
  pitch: number;
  /** How far each loop leans along the ring. */
  swirl: number;
  rx: number;
  ry: number;
  rz: number;
  /** Centre and ring radius. Shares of the window in LOOKS, pixels once resolved. */
  x: number;
  y: number;
  size: number;
  /** A slow swell along a straight coil. */
  wave: number;
  /** 0 hidden, 1 full strength. */
  show: number;
  /** How much of the coil is hot, from its start. */
  heat: number;
  /** One hot spot and where it sits along the coil, 0 to 1. On a ring it runs clockwise from the bottom. */
  hand: number;
  handAt: number;
};

const RING = { bend: 1, span: Math.PI * 2, loop: 0.42, pitch: 0.28, swirl: 0.5, rx: 0, ry: 0, rz: 0, x: 0.5, y: 0.5, size: 0.36, wave: 0, show: 1, heat: 0, hand: 0, handAt: 0 } satisfies Pose;

export const LOOKS = {
  /** A filament across the page, lit at one end. */
  hero: { ...RING, bend: 0, span: 7.4, loop: 0.36, pitch: 0.42, swirl: 0.12, rx: 0.34, ry: 0.3, rz: -0.02, y: 0.56, size: 0.24, wave: 0.35, heat: 0.3 },
  scan: { ...RING, bend: 0.62, span: 5, loop: 0.4, pitch: 0.3, swirl: 0.1, rx: 0.55, ry: 0.3, rz: 0.06, x: 0.8, y: 0.4, size: 0.34, wave: 0.3, heat: 0.12 },
  /** One quarter of the ring heats up for each step of the message. */
  read: { ...RING, rx: 0.62, ry: -0.5, rz: 0.2, x: 0.7, size: 0.3, heat: 0.25 },
  find: { ...RING, rx: 0.1, ry: 0.22, x: 0.7, size: 0.3, swirl: 0.62, pitch: 0.18, heat: 0.5 },
  write: { ...RING, rx: -0.3, ry: 0.5, rz: -0.2, x: 0.7, size: 0.3, heat: 0.75 },
  approve: { ...RING, x: 0.7, size: 0.3, swirl: 0.3, heat: 1 },
  /** A clock dial. The hot spot is its hour hand. */
  night: { ...RING, loop: 0.26, swirl: 0.85, pitch: 0.16, size: 0.4, hand: 1 },
  /** Around the sun of the logo, on the edge where night meets day. */
  dawn: { ...RING, loop: 0.3, swirl: 0.42, pitch: 0.24, size: 0.29, heat: 1 },
  /** A belt under the pictures Ignita makes. The part below the one you pick is hot. */
  make: { ...RING, bend: 0, span: 14, loop: 0.36, pitch: 0.62, swirl: 0.16, rx: 0.3, ry: 0.03, y: 0.62, size: 0.16, wave: 0.06 },
  queue: { ...RING, rx: 0.8, ry: -0.45, rz: 0.3, x: 0.2, y: 0.6, size: 0.3 },
  /** One loop for each tool, with the tool's job written in the middle. */
  tools: { ...RING, loop: 0.3, swirl: 0.42, pitch: 0.24, rx: 0.08, ry: -0.1, x: 0.76, size: 0.32 },
  /** Small and off to the side while there is a lot to read. */
  plans: { ...RING, rx: 0.9, ry: -0.4, rz: -0.3, x: 0.93, y: 0.2, size: 0.26 },
  pricing: { ...RING, rx: 1.1, ry: 0.25, rz: 0.6, x: 0.93, y: 0.2, size: 0.26 },
  invite: { ...RING, rx: 0.75, ry: 0.55, rz: 0.2, x: 0.93, y: 0.2, size: 0.26 },
  faq: { ...RING, bend: 0.55, rx: 0.9, ry: 0.55, rz: -0.3, x: 0.08, y: 0.84, size: 0.2, wave: 0.35 },
  footer: { ...RING, loop: 0.3, swirl: 0.34, pitch: 0.24, size: 0.5, heat: 1 },
  /** Held around the words next to the form. */
  signup: { ...RING, loop: 0.34, swirl: 0.4, pitch: 0.24, rx: 0.08, ry: -0.12, x: 0.74, size: 0.31, heat: 0.25 },
  login: { ...RING, loop: 0.34, swirl: 0.4, pitch: 0.24, rx: -0.06, ry: 0.12, x: 0.74, size: 0.31, heat: 1 },
} satisfies Record<string, Pose>;

export type LookName = keyof typeof LOOKS;

export const isLook = (name: string): name is LookName => name in LOOKS;

export type Section = { name: string; top: number; height: number };

/**
 * The two sections around the middle of the window and how far the page is between them, 0 to 1.
 * A section holds its pose while it is centred, or for as long as it fills the window when it is taller than that.
 * The coil moves on the way from one to the next.
 */
export function between<S extends Section>(sections: readonly S[], viewportHeight: number): { a: S; b: S; f: number } | null {
  const mid = viewportHeight / 2;
  let a: S | undefined;
  let left = 0;
  for (const s of sections) {
    const slack = Math.min(s.height, viewportHeight) / 2;
    const from = s.top + slack - mid;
    if (from > 0) {
      if (!a) return { a: s, b: s, f: 0 };
      const f = clamp((left / (left + from) - 0.2) / 0.6);
      return { a, b: s, f: f * f * (3 - 2 * f) };
    }
    a = s;
    left = Math.max(0, mid - (s.top + s.height - slack));
  }
  return a ? { a, b: a, f: 0 } : null;
}

export function mixPose(a: Pose, b: Pose, f: number): Pose {
  const out = { ...a };
  for (const k of Object.keys(a) as Array<keyof Pose>) out[k] = a[k] + (b[k] - a[k]) * f;
  return out;
}

export type Box = { left: number; top: number; width: number; height: number };

/**
 * A look in pixels. With a box, the coil belongs to a place on the page: a straight coil runs through the box from end
 * to end, and a ring sits on its middle.
 */
export function resolve(look: Pose, W: number, H: number, box?: Box | null): Pose {
  const small = W < 640;
  const base = Math.min(W, H);
  const size = look.size * base;
  // The night's dial is wider than a phone, so the clock fits inside it.
  if (!box) return { ...look, x: look.x * W, y: look.y * H, size: small && look.hand ? size * 1.32 : size };
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  if (look.bend > 0.2) return { ...look, x, y, size: box.width ? (Math.min(box.width, box.height || box.width) / 2) * (look.size / 0.36) : size };
  const fit = box.height / 2 / look.loop;
  return { ...look, x, y, size: fit, span: (box.width / fit) * 1.3 };
}

/**
 * The sun of Ignita's logo, on the page's horizon: the line where a night part of the page meets the day below it.
 * It comes up as the horizon rises, and is half out by the time the horizon reaches the middle of the window.
 */
export function sunOn(horizon: number, W: number, H: number): Sun {
  const r = resolve(LOOKS.dawn, W, H).size * (1 - LOOKS.dawn.loop) * 0.8;
  const up = clamp((H - horizon) / (H * 0.46));
  return { x: W / 2, horizon, r, up: 1 - (1 - up) ** 2 };
}
export type Sun = { x: number; horizon: number; r: number; up: number };

export type Theme = "night" | "day";
export type Zone = { theme: Theme; top: number; bottom: number };

type Rgb = readonly [number, number, number];
const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const css = (c: Rgb, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a.toFixed(3)})`;

/** Wire glowing from dull red to nearly white, the way metal does. */
const HEAT: ReadonlyArray<readonly [number, Rgb]> = [
  [0, [150, 44, 30]],
  [0.4, [226, 84, 40]],
  [0.75, [245, 155, 66]],
  [1, [255, 214, 146]],
];
function heatColor(h: number): Rgb {
  for (let i = 1; i < HEAT.length; i++) {
    const [at, c] = HEAT[i]!;
    const [from, p] = HEAT[i - 1]!;
    if (h <= at) return mix(p, c, (h - from) / (at - from));
  }
  return HEAT[HEAT.length - 1]![1];
}

const NIGHT: Rgb = [28, 36, 64];
const PAPER: Rgb = [241, 242, 238];
const DAWN: Rgb = [242, 181, 98];
const GROUND: Record<Theme, { ground: Rgb; wire: Rgb; low: number }> = {
  night: { ground: NIGHT, wire: PAPER, low: 0.22 },
  day: { ground: PAPER, wire: NIGHT, low: 0.26 },
};

const SEG = 48;
/** Stretches per loop that get their own shade. */
const NS = 16;
const PER = SEG / NS;
const HALF = PER >> 1;
const LAYERS = 12;
const SHADES = 6;
const HEATS = 6;
const GROUP = SHADES * HEATS;
/** How much smaller the two glow pictures are than the window. */
const GLOW = 5;
const HAZE = 22;

export type Frame = {
  pose: Pose;
  zones: readonly Zone[];
  /** Seconds since the start, and since the last frame. */
  t: number;
  dt: number;
  dpr: number;
  /** The pointer in window pixels, and as -0.5 to 0.5 across the window. */
  pointer: { x: number; y: number; on: number; mx: number; my: number };
  /** Loops held hot by the page, such as the one for the tool under the pointer. */
  pins: ReadonlySet<number>;
  /** The stretch of the window the page keeps hot, such as under a picture: its middle and half its width. */
  under: { x: number; half: number } | null;
  /** Seconds since a pulse was sent along the wire, or null. */
  pulse: number | null;
  sun: Sun | null;
  still: boolean;
};

export class RingPainter {
  private readonly X: Float32Array;
  private readonly Y: Float32Array;
  private readonly depth: Float32Array;
  private readonly shade: Float32Array;
  /** Heat of each loop, and the part of it that comes from the person: in daylight only that part shows. */
  private readonly hot: Float32Array;
  private readonly touch: Float32Array;
  private readonly key: Uint16Array;
  private readonly order: Uint16Array;
  private readonly count = new Uint16Array(LAYERS * GROUP + 1);
  private glow?: HTMLCanvasElement;
  private haze?: HTMLCanvasElement;

  constructor(
    private readonly cv: HTMLCanvasElement,
    private readonly loops = 39,
  ) {
    this.X = new Float32Array(loops * (SEG + 1));
    this.Y = new Float32Array(loops * (SEG + 1));
    this.depth = new Float32Array(loops * NS);
    this.shade = new Float32Array(loops * NS);
    this.hot = new Float32Array(loops);
    this.touch = new Float32Array(loops);
    this.key = new Uint16Array(loops * NS);
    this.order = new Uint16Array(loops * NS);
  }

  paint(f: Frame) {
    const cv = this.cv;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    const bw = Math.round(W * f.dpr);
    const bh = Math.round(H * f.dpr);
    if (cv.width !== bw || cv.height !== bh) {
      cv.width = bw;
      cv.height = bh;
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    this.shape(f);
    for (const z of f.zones) {
      const top = Math.max(0, z.top);
      const bottom = Math.min(H, z.bottom);
      if (bottom <= top) continue;
      g.save();
      g.beginPath();
      g.rect(0, top, W, bottom - top);
      g.clip();
      this.sort(z.theme === "night" ? this.hot : this.touch);
      this.draw(g, f, z.theme, W, H);
      g.restore();
    }
  }

  /** Where every loop is on screen, how it catches the light and how hot it is. */
  private shape(f: Frame) {
    const { pose: p, t, pointer } = f;
    const N = this.loops;
    // A long straight coil is seen from further away and turns less, or its ends would swing toward the viewer.
    const long = Math.max(1, p.span / 8.5);
    const turn = 1 / long ** 2;
    const rx = p.rx + (0.05 * Math.sin(t * 0.31) + pointer.my * 0.22) * turn;
    const ry = p.ry + (0.07 * Math.sin(t * 0.23) + pointer.mx * 0.3) * turn;
    const rz = p.rz + 0.05 * Math.sin(t * 0.17) * turn;
    const D = 4.4 * long ** 2;
    const cxr = Math.cos(rx), sxr = Math.sin(rx), cyr = Math.cos(ry), syr = Math.sin(ry), czr = Math.cos(rz), szr = Math.sin(rz);
    const a6 = sxr * szr, a7 = sxr * czr;
    const M0 = cyr * czr + syr * a6, M1 = -cyr * szr + syr * a7, M2 = syr * cxr;
    const M3 = cxr * szr, M4 = cxr * czr, M5 = -sxr;
    const M6 = -syr * czr + cyr * a6, M7 = syr * szr + cyr * a7, M8 = cyr * cxr;

    // Light from the upper left, viewer on +z; H is the half vector.
    const L = unit(-0.45, 0.72, 0.52);
    const Hv = unit(L[0], L[1], L[2] + 1);

    const { X, Y, depth, shade, hot, touch } = this;
    const ease = (from: number, to: number) => (f.still ? to : from + (to - from) * (1 - Math.exp(-f.dt * (to > from ? 12 : 2.6))));
    const Rb = p.bend > 0.001 ? 1 / p.bend : 0;
    const ca = Math.cos(p.pitch), sa = Math.sin(p.pitch), cb = Math.cos(p.swirl), sb = Math.sin(p.swirl);
    const closed = clamp((p.bend - 0.86) / 0.12) * clamp((p.span - 6) / 0.25);
    const drift = t * 0.008;
    const reach = Math.max(46, p.loop * p.size * 0.9);
    const front = p.heat * 1.1;
    for (let i = 0; i < N; i++) {
      const at = ((i + 0.5) / N + drift) % 1;
      const u = at - 0.5;
      const d = u * p.span;
      let Cx: number, Cy: number, Cz = 0, Ux: number, Uy: number, Tx: number, Ty: number;
      if (Rb) {
        const ph = d / Rb, sn = Math.sin(ph), cs = Math.cos(ph);
        Cx = Rb * sn;
        Cy = Rb * cs - Rb + p.bend;
        Ux = sn; Uy = cs; Tx = cs; Ty = -sn;
      } else {
        Cx = d; Cy = 0; Ux = 0; Uy = 1; Tx = 1; Ty = 0;
      }
      if (p.wave > 0.001) {
        Cy += p.wave * 0.2 * Math.sin(d * 1.1 + t * 0.6);
        Cz += p.wave * 0.3 * Math.cos(d * 0.9 + t * 0.45);
      }
      // Each loop: A is its long axis (outward, leaning along the coil); B opens it out of the plane.
      const Ax = cb * Ux + sb * Tx, Ay = cb * Uy + sb * Ty;
      const Px = -sb * Ux + cb * Tx, Py = -sb * Uy + cb * Ty;
      const Bx = sa * Px, By = sa * Py, Bz = ca;
      const r = p.loop * (1 + 0.03 * Math.sin(i * 0.9 + t * 0.9));

      // Heat: the lit part of the coil, the hot spot, a pulse, the pointer and loops the page asks for.
      let h = clamp((front - at) / 0.1) * clamp(p.heat * 20);
      if (p.hand > 0.01) {
        let gap = Math.abs(at - p.handAt);
        if (gap > 0.5) gap = 1 - gap;
        h = Math.max(h, p.hand * Math.exp(-((gap / 0.028) ** 2)));
      }
      let own = f.pins.has(i) ? 1 : 0;
      if (f.pulse !== null) own = Math.max(own, Math.exp(-(((at - f.pulse * 1.5 + 0.1) / 0.09) ** 2)));
      if (f.under) {
        const qx = M0 * Cx + M1 * Cy + M2 * Cz, qz = M6 * Cx + M7 * Cy + M8 * Cz;
        const gap = (p.x + (qx * p.size * D) / (D - qz) - f.under.x) / f.under.half;
        own = Math.max(own, Math.exp(-(gap ** 4)));
      }
      if (pointer.on > 0.01) {
        const qx = M0 * Cx + M1 * Cy + M2 * Cz, qy = M3 * Cx + M4 * Cy + M5 * Cz, qz = M6 * Cx + M7 * Cy + M8 * Cz;
        const k = D / (D - qz);
        const gap = Math.hypot(p.x + qx * p.size * k - pointer.x, p.y - qy * p.size * k - pointer.y);
        own = Math.max(own, pointer.on * Math.exp(-((gap / reach) ** 2)));
      }
      hot[i] = ease(hot[i]!, Math.max(h, own));
      touch[i] = ease(touch[i]!, own);

      // The two ends of a coil that is not closed fade out instead of stopping short.
      const ends = closed > 0.98 ? 1 : Math.max(closed, clamp((0.5 - Math.abs(u)) / 0.05));
      const off = i * (SEG + 1);
      for (let k = 0; k <= SEG; k++) {
        const c = COS[k]! * r, s = SIN[k]! * r;
        const wx = Cx + c * Ax + s * Bx, wy = Cy + c * Ay + s * By, wz = Cz + s * Bz;
        const qx = M0 * wx + M1 * wy + M2 * wz, qy = M3 * wx + M4 * wy + M5 * wz, qz = M6 * wx + M7 * wy + M8 * wz;
        const kk = D / (D - qz);
        X[off + k] = p.x + qx * p.size * kk;
        Y[off + k] = p.y - qy * p.size * kk;
        if (k % PER === HALF && k < SEG) {
          // Shade each stretch like thin polished wire: bright where it runs across the half vector.
          const j = i * NS + (k - HALF) / PER;
          const tx = -SIN[k]! * Ax + COS[k]! * Bx, ty = -SIN[k]! * Ay + COS[k]! * By, tz = COS[k]! * Bz;
          const vx = M0 * tx + M1 * ty + M2 * tz, vy = M3 * tx + M4 * ty + M5 * tz, vz = M6 * tx + M7 * ty + M8 * tz;
          const th = vx * Hv[0] + vy * Hv[1] + vz * Hv[2];
          const tl = vx * L[0] + vy * L[1] + vz * L[2];
          const near = 0.5 + 0.5 * clamp((qz + 1.4) / 2.8);
          shade[j] = clamp((0.16 + 0.34 * Math.sqrt(Math.max(0, 1 - tl * tl)) + Math.pow(Math.max(0, 1 - th * th), 10)) * near) * ends;
          depth[j] = qz;
        }
      }
    }
  }

  /** Orders the stretches from back to front, and within a layer by colour, so each colour is one stroke. */
  private sort(hot: Float32Array) {
    const { depth, shade, key, order, count } = this;
    const total = this.loops * NS;
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < total; j++) {
      const z = depth[j]!;
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
    const range = Math.max(1e-3, hi - lo);
    count.fill(0);
    for (let j = 0; j < total; j++) {
      const layer = Math.min(LAYERS - 1, Math.floor(((depth[j]! - lo) / range) * LAYERS));
      const s = Math.min(SHADES - 1, Math.floor(shade[j]! * SHADES));
      const h = Math.min(HEATS - 1, Math.round(hot[(j / NS) | 0]! * (HEATS - 1)));
      const k = layer * GROUP + s * HEATS + h;
      key[j] = k;
      count[k + 1]!++;
    }
    for (let k = 1; k < count.length; k++) count[k]! += count[k - 1]!;
    const next = count.slice();
    for (let j = 0; j < total; j++) order[next[key[j]!]!++] = j;
  }

  private trace(g: CanvasRenderingContext2D, from: number, to: number) {
    const { X, Y, order, shade } = this;
    let any = false;
    for (let n = from; n < to; n++) {
      const j = order[n]!;
      if (shade[j]! < 0.012) continue;
      any = true;
      const s0 = ((j / NS) | 0) * (SEG + 1) + (j % NS) * PER;
      g.moveTo(X[s0]!, Y[s0]!);
      for (let k = 1; k <= PER; k++) g.lineTo(X[s0 + k]!, Y[s0 + k]!);
    }
    return any;
  }

  private draw(g: CanvasRenderingContext2D, f: Frame, theme: Theme, W: number, H: number) {
    const { pose: p } = f;
    const { ground, wire, low } = GROUND[theme];
    const { count } = this;
    const wk = clamp(p.size / 300, 0.7, 1.9);
    if (p.show < 0.01) return;

    g.lineJoin = "round";
    for (let layer = 0; layer < LAYERS; layer++) {
      const a = count[layer * GROUP]!;
      const b = count[(layer + 1) * GROUP]!;
      if (a === b) continue;
      // The ground first, a little wider than the wire, so this layer hides what is behind it.
      g.beginPath();
      if (this.trace(g, a, b)) {
        g.lineCap = "butt";
        g.strokeStyle = css(ground);
        g.lineWidth = 4.4 * wk;
        g.stroke();
      }
      g.lineCap = "round";
      for (let k = layer * GROUP; k < (layer + 1) * GROUP; k++) {
        const from = count[k]!, to = count[k + 1]!;
        if (from === to) continue;
        const s = (((k % GROUP) / HEATS) | 0) / (SHADES - 1);
        const h = (k % HEATS) / (HEATS - 1);
        g.beginPath();
        if (!this.trace(g, from, to)) continue;
        let c = mix(ground, wire, low + (1 - low) * s);
        if (h > 0) {
          // On paper hot wire is a deeper orange, or it would be too pale to see.
          const glow = theme === "night" ? heatColor(h) : mix([200, 72, 24], [240, 150, 60], s);
          c = mix(c, mix(ground, glow, 0.7 + 0.3 * s), clamp(h * 1.8));
        }
        g.strokeStyle = css(mix(ground, c, p.show));
        g.lineWidth = (1.5 + 0.4 * h) * wk;
        g.stroke();
      }
    }

    // Light last and added on top, so the ground around each wire is lit the same as the sky behind it.
    this.light(g, theme === "night" ? this.hot : this.touch, theme, p.show, W, H, wk);
    if (f.sun) this.sun(g, f.sun, theme);
  }

  /** The glow around hot wire: the hot loops drawn small, then stretched back to size. */
  private light(g: CanvasRenderingContext2D, hot: Float32Array, theme: Theme, show: number, W: number, H: number, wk: number) {
    const { X, Y, loops } = this;
    const lit: number[] = [];
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let i = 0; i < loops; i++) {
      if (hot[i]! < 0.04) continue;
      lit.push(i);
      for (let k = i * (SEG + 1), end = k + SEG; k < end; k += 6) {
        x0 = Math.min(x0, X[k]!);
        y0 = Math.min(y0, Y[k]!);
        x1 = Math.max(x1, X[k]!);
        y1 = Math.max(y1, Y[k]!);
      }
    }
    if (!lit.length || show < 0.02) return;
    const night = theme === "night";
    const doc = this.cv.ownerDocument;
    this.glow ??= doc.createElement("canvas");
    this.haze ??= doc.createElement("canvas");
    const small = fitCanvas(this.glow, W / GLOW, H / GLOW);
    const tiny = fitCanvas(this.haze, W / HAZE, H / HAZE);
    if (!small || !tiny) return;
    const { glow, haze } = this;
    small.setTransform(glow.width / W, 0, 0, glow.height / H, 0, 0);
    small.lineCap = "round";
    small.lineWidth = 9 * wk;
    for (const i of lit) {
      const h = hot[i]!;
      small.beginPath();
      const off = i * (SEG + 1);
      small.moveTo(X[off]!, Y[off]!);
      for (let k = 2; k <= SEG; k += 2) small.lineTo(X[off + k]!, Y[off + k]!);
      small.strokeStyle = css(night ? heatColor(h * 0.75) : DAWN, h * (night ? 0.3 : 0.36) * show);
      small.stroke();
    }
    tiny.imageSmoothingQuality = "high";
    tiny.drawImage(glow, 0, 0, haze.width, haze.height);

    // Only the part of the window that has light in it.
    const add = (from: HTMLCanvasElement, step: number, alpha: number) => {
      const pad = step * 2.5;
      const l = clamp(Math.floor((x0 - pad) / step), 0, from.width), t = clamp(Math.floor((y0 - pad) / step), 0, from.height);
      const r = clamp(Math.ceil((x1 + pad) / step), 0, from.width), b = clamp(Math.ceil((y1 + pad) / step), 0, from.height);
      if (r <= l || b <= t) return;
      const sx = W / from.width, sy = H / from.height;
      g.globalAlpha = alpha;
      g.drawImage(from, l, t, r - l, b - t, l * sx, t * sy, (r - l) * sx, (b - t) * sy);
    };
    g.save();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = "high";
    g.globalCompositeOperation = night ? "lighter" : "multiply";
    add(haze, HAZE, night ? 0.5 : 0.8);
    add(glow, GLOW, night ? 0.5 : 0.6);
    g.restore();
  }

  /** Ignita's logo at full size. The horizon cuts it: the sun is on the night side, the short line on the day side. */
  private sun(g: CanvasRenderingContext2D, { x, horizon, r, up }: Sun, theme: Theme) {
    if (theme === "day") {
      const half = r * 0.727 * up, thick = r * 0.19;
      if (half < thick) return;
      const y = horizon + r * 0.545;
      g.beginPath();
      g.moveTo(x - half + thick / 2, y);
      g.lineTo(x + half - thick / 2, y);
      g.lineCap = "round";
      g.lineWidth = thick;
      g.strokeStyle = css(NIGHT);
      g.stroke();
      return;
    }
    if (up < 0.01) return;
    // A low band of light along the horizon.
    g.save();
    g.globalCompositeOperation = "lighter";
    g.translate(x, horizon);
    g.scale(2.3, 1);
    const R = r * 4.4;
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, R);
    glow.addColorStop(0, css([226, 104, 44], 0.62 * up));
    glow.addColorStop(0.22, css([214, 84, 52], 0.4 * up));
    glow.addColorStop(0.55, css([150, 52, 66], 0.16 * up));
    glow.addColorStop(1, css([60, 30, 60], 0));
    g.fillStyle = glow;
    g.fillRect(-R, -R, R * 2, R * 2);
    g.restore();
    g.beginPath();
    g.arc(x, horizon + r * 1.04 * (1 - up), r, 0, Math.PI * 2);
    g.fillStyle = css(DAWN);
    g.fill();
  }
}

const COS = Float32Array.from({ length: SEG + 1 }, (_, k) => Math.cos((k / SEG) * Math.PI * 2));
const SIN = Float32Array.from({ length: SEG + 1 }, (_, k) => Math.sin((k / SEG) * Math.PI * 2));

function unit(x: number, y: number, z: number): [number, number, number] {
  const n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** Sizes a scratch canvas, clears it and hands back its context. */
function fitCanvas(cv: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D | null {
  const cw = Math.max(1, Math.round(w)), ch = Math.max(1, Math.round(h));
  if (cv.width !== cw || cv.height !== ch) {
    cv.width = cw;
    cv.height = ch;
  }
  const g = cv.getContext("2d");
  g?.setTransform(1, 0, 0, 1, 0, 0);
  g?.clearRect(0, 0, cw, ch);
  return g;
}
