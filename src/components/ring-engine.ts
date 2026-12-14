/**
 * The lobby's ring: polished wire loops on a 2D canvas, lit like thin metal and drawn back to front.
 * A look is 18 numbers. The landing page blends looks as you scroll; sign up and sign in hold one.
 */

/** m bend (0 a straight coil, 1 a ring), span, r loop size, pitch (how open each loop is), swirl, rx, ry, rz,
 * x, y (share of the window), s scale, wave, smoke (silk ribbons), o opacity, amber, sun, soft (depth blur), dens. */
export type Look = readonly [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];

export const LOOKS = {
  hero: [0.62, 5.0, 0.4, 0.2, 0.0, 0.55, 0.3, 0.06, 0.7, 1.04, 0.66, 0.5, 1, 1, 0, 0, 0, 0],
  ring: [1, 6.283, 0.46, 0.17, 0.62, 0, 0, 0, 0.5, 0.5, 1.15, 0, 0, 1, 0, 0, 0, 1],
  problem: [1, 6.283, 0.42, 0.3, 0.6, 0.95, -0.5, 0.3, 0.76, 0.5, 0.78, 0, 0, 0.95, 0, 0, 0, 1],
  how: [1, 6.283, 0.42, 0.26, 0.45, 0.3, 0.8, -0.2, 0.17, 0.5, 0.82, 0, 0, 0.9, 0, 0, 0, 1],
  product: [0.5, 6.283, 0.36, 0.25, 0.1, 1.05, 0.2, 0, 0.1, 0.3, 0.55, 0.35, 0.3, 0.45, 0, 0, 0.45, 0.4],
  modes: [0.62, 6.283, 0.4, 0.28, 0.2, 0.95, -0.3, -0.35, 0.5, 0.56, 0.62, 0.45, 0.6, 0.5, 0, 0, 0.3, 0.4],
  tools: [1, 6.283, 0.45, 0.22, 0.55, 0.35, 0.9, 0.1, 0.04, 0.5, 0.95, 0, 0, 0.8, 0, 0, 0, 1],
  pricing: [1, 6.283, 0.42, 0.3, 0.5, 1.1, 0.25, 0.6, 0.93, 0.13, 0.5, 0, 0, 0.42, 0.2, 0, 0.4, 1],
  faq: [0.55, 6.283, 0.38, 0.25, 0.2, 0.9, 0.55, -0.3, 0.08, 0.8, 0.5, 0.35, 0, 0.38, 0.3, 0, 0.4, 0.5],
  footer: [1, 6.283, 0.46, 0.2, 0.55, 0, 0, 0, 0.5, 0.92, 0.8, 0, 0, 0.9, 0.35, 1, 0.6, 1],
  signup: [1, 6.283, 0.44, 0.24, 0.55, 0.34, -0.5, 0.28, 0.74, 0.37, 1.0, 0, 0, 0.92, 0.12, 0, 0, 1],
  login: [1, 6.283, 0.45, 0.22, 0.58, 0.4, -0.55, 0.25, 0.76, 0.5, 1.05, 0, 0, 0.95, 0.12, 0, 0, 1],
} satisfies Record<string, Look>;

export type LookName = keyof typeof LOOKS;

export type SectionBox = { name: string; top: number; height: number };

/** The look for this scroll position: the two sections around the middle of the window, blended, each held while it is centred. */
export function blendLooks(sections: SectionBox[], viewportHeight: number): number[] {
  const known = sections.filter((s) => s.name in LOOKS);
  if (!known.length) return [...LOOKS.hero];
  const mid = viewportHeight / 2;
  let a: SectionBox | null = null;
  let b: SectionBox | null = null;
  let da = 0;
  let db = 0;
  for (const s of known) {
    const d = s.top + s.height / 2 - mid;
    if (d <= 0) {
      a = s;
      da = d;
    } else {
      b = s;
      db = d;
      break;
    }
  }
  const A = LOOKS[(a ?? b)!.name as LookName];
  const B = LOOKS[(b ?? a)!.name as LookName];
  let f = a && b ? -da / (db - da) : 0;
  f = Math.max(0, Math.min(1, (f - 0.2) / 0.6));
  f = f * f * (3 - 2 * f);
  return A.map((v, k) => v + ((B[k] ?? v) - v) * f);
}

type Rgb = [number, number, number];
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [Math.round(a[0] + (b[0] - a[0]) * k), Math.round(a[1] + (b[1] - a[1]) * k), Math.round(a[2] + (b[2] - a[2]) * k)];
const rgba = (c: Rgb, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, a).toFixed(3)})`;

const N = 66;
const SEG = 48;
const NS = 16;
const PER = SEG / NS;
const HALF = PER >> 1;
const LAYERS = 14;
const SHADES = 8;

export class RingPainter {
  private X = new Float32Array(N * (SEG + 1));
  private Y = new Float32Array(N * (SEG + 1));
  private dep = new Float32Array(N * NS);
  private br = new Float32Array(N * NS);
  private lay = new Uint8Array(N * NS);
  private bk = new Uint8Array(N * NS);
  private blur?: HTMLCanvasElement;
  private glow1?: HTMLCanvasElement;
  private glow2?: HTMLCanvasElement;

  constructor(private cv: HTMLCanvasElement) {}

  /** Draws one frame: t in seconds, mx and my the pointer from -0.5 to 0.5. */
  paint(look: readonly number[], t: number, mx: number, my: number, dpr: number) {
    const cv = this.cv;
    const W = cv.clientWidth;
    const H = cv.clientHeight;
    if (!W || !H) return;
    const bw = Math.round(W * dpr);
    const bh = Math.round(H * dpr);
    if (cv.width !== bw || cv.height !== bh) {
      cv.width = bw;
      cv.height = bh;
    }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.globalAlpha = 1;
    g.clearRect(0, 0, bw, bh);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    // A low violet glow along the bottom of the window.
    const low = g.createRadialGradient(W * 0.5, H * 1.25, 0, W * 0.5, H * 1.25, Math.max(W, H) * 0.8);
    low.addColorStop(0, "rgba(96,64,220,0.13)");
    low.addColorStop(1, "rgba(96,64,220,0)");
    g.fillStyle = low;
    g.fillRect(0, 0, W, H);

    this.scene(g, W, H, look, t, mx, my);
    this.bloom(g);
  }

  private scene(g: CanvasRenderingContext2D, W: number, H: number, look: readonly number[], t: number, mx: number, my: number) {
    const at = (k: number) => look[k] ?? 0;
    const [m, span, r, pitch, swirl] = [at(0), at(1), at(2), at(3), at(4)];
    let [rx, ry, rz, px, py, s] = [at(5), at(6), at(7), at(8), at(9), at(10)];
    const [wave, smoke] = [at(11), at(12)];
    let o = at(13);
    const [amber, sun, soft, dens] = [at(14), at(15), at(16), at(17)];
    if (W < 760) {
      o *= 0.55;
      s *= 0.92;
      px = 0.5 + (px - 0.5) * 1.25;
    }
    rx += 0.05 * Math.sin(t * 0.31) + my * 0.22;
    ry += 0.07 * Math.sin(t * 0.23) + mx * 0.3;
    rz += 0.06 * Math.sin(t * 0.17);
    const base = Math.min(W, H) * 0.36;
    const size = base * s;
    const cx = px * W;
    const cy = py * H;
    const D = 4.4;

    // A violet haze behind the object, warming toward dawn near the end.
    const hz = mix([92, 70, 210], [240, 150, 80], amber);
    const HR = size * 2.6;
    let gr = g.createRadialGradient(cx, cy, 0, cx, cy, HR);
    gr.addColorStop(0, rgba(hz, 0.07 * o));
    gr.addColorStop(0.5, rgba(hz, 0.02 * o));
    gr.addColorStop(1, rgba(hz, 0));
    g.fillStyle = gr;
    g.fillRect(cx - HR, cy - HR, HR * 2, HR * 2);

    // Silk ribbons: bands of fine lines that twist, so the lines bunch up and glow where a band turns edge on.
    if (smoke > 0.02) {
      g.globalCompositeOperation = "lighter";
      g.lineWidth = 1;
      const rs = base * 1.05;
      const rcx = W * 0.5;
      const rcy = H * 0.5;
      const ribbons: Array<[number, number, number, number, number]> = [
        [0, -0.02, 0.95, 0.46, 1],
        [2.4, -0.42, 0.7, 0.3, 0.55],
      ];
      const lines = W < 760 ? 30 : 50;
      for (const [ph, yoff, tw, hw, kb] of ribbons) {
        for (let j = 0; j < lines; j++) {
          const sj = (j / (lines - 1) - 0.5) * 2 * hw;
          g.beginPath();
          for (let q = 0; q <= 120; q++) {
            const x = -3.9 + q * 0.065;
            const y0 = yoff + 0.36 * Math.sin(x * 0.8 + t * 0.3 + ph) + 0.14 * Math.sin(x * 1.9 - t * 0.2 + ph * 2);
            const z0 = 0.6 * Math.cos(x * 0.7 + t * 0.18 + ph);
            const th = x * tw + t * 0.4 + ph;
            const yy = y0 + x * 0.1 + sj * Math.cos(th);
            const zz = z0 + sj * Math.sin(th);
            const kk = D / (D - zz);
            const X = rcx + x * rs * kk;
            const Y = rcy - yy * rs * kk;
            if (q) g.lineTo(X, Y);
            else g.moveTo(X, Y);
          }
          const edge = 1 - Math.abs(j / (lines - 1) - 0.5) * 1.2;
          g.strokeStyle = `rgba(214,218,244,${(0.19 * smoke * o * kb * edge).toFixed(3)})`;
          g.stroke();
        }
      }
      g.globalCompositeOperation = "source-over";
    }

    // Rotation M = Ry * Rx * Rz.
    const cxr = Math.cos(rx), sxr = Math.sin(rx), cyr = Math.cos(ry), syr = Math.sin(ry), czr = Math.cos(rz), szr = Math.sin(rz);
    const a3 = cxr * szr, a4 = cxr * czr, a6 = sxr * szr, a7 = sxr * czr;
    const M0 = cyr * czr + syr * a6, M1 = -cyr * szr + syr * a7, M2 = syr * cxr;
    const M3 = a3, M4 = a4, M5 = -sxr;
    const M6 = -syr * czr + cyr * a6, M7 = syr * szr + cyr * a7, M8 = cyr * cxr;

    // Light from the upper left, viewer on +z; H is the half vector.
    let Lx = -0.45, Ly = 0.72, Lz = 0.52;
    let ln = Math.hypot(Lx, Ly, Lz);
    Lx /= ln; Ly /= ln; Lz /= ln;
    let Hx = Lx, Hy = Ly, Hz = Lz + 1;
    ln = Math.hypot(Hx, Hy, Hz);
    Hx /= ln; Hy /= ln; Hz /= ln;

    const { X, Y, dep, br, lay, bk } = this;
    const Rb = m > 0.001 ? 1 / m : 0;
    const ca = Math.cos(pitch), sa = Math.sin(pitch), cb = Math.cos(swirl), sb = Math.sin(swirl);
    const drift = t * 0.01;
    const fadeW = 0.07 * Math.max(0, Math.min(1, (6.2 - span * m) / 0.5));
    let zmin = 1e9;
    let zmax = -1e9;
    for (let i = 0; i < N; i++) {
      const u = (((i + 0.5) / N + drift) % 1) - 0.5;
      const d = u * span;
      let Cx: number, Cy: number, Cz = 0, Ux: number, Uy: number, Tx: number, Ty: number;
      if (Rb) {
        const ph = d / Rb, sn = Math.sin(ph), cs = Math.cos(ph);
        Cx = Rb * sn;
        Cy = Rb * cs - Rb + m;
        Ux = sn; Uy = cs; Tx = cs; Ty = -sn;
      } else {
        Cx = d; Cy = 0; Ux = 0; Uy = 1; Tx = 1; Ty = 0;
      }
      if (wave > 0.001) {
        Cy += wave * 0.26 * Math.sin(d * 1.3 + t * 0.8);
        Cz += wave * 0.32 * Math.cos(d * 1.05 + t * 0.6);
      }
      // Each loop: A is its long axis (outward, swirled toward the tangent); B opens it out of the plane.
      const Ax = cb * Ux + sb * Tx, Ay = cb * Uy + sb * Ty;
      const Px = -sb * Ux + cb * Tx, Py = -sb * Uy + cb * Ty;
      const Bx = sa * Px, By = sa * Py, Bz = ca;
      const rr = r * (1 + 0.045 * Math.sin(i * 0.9 + t * 1.1));
      const ends = fadeW > 0.002 ? Math.max(0, Math.min(1, (0.5 - Math.abs(u)) / fadeW)) : 1;
      const thin = i % 2 ? dens : 1;
      const off = i * (SEG + 1);
      for (let k = 0; k <= SEG; k++) {
        const th = (k / SEG) * Math.PI * 2, cs2 = Math.cos(th), sn2 = Math.sin(th);
        const c = cs2 * rr, sv = sn2 * rr;
        const wx = Cx + c * Ax + sv * Bx, wy = Cy + c * Ay + sv * By, wz = Cz + sv * Bz;
        const qx = M0 * wx + M1 * wy + M2 * wz, qy = M3 * wx + M4 * wy + M5 * wz, qz = M6 * wx + M7 * wy + M8 * wz;
        const kk = D / (D - qz);
        X[off + k] = cx + qx * size * kk;
        Y[off + k] = cy - qy * size * kk;
        if (k % PER === HALF && k < SEG) {
          // Shade each stretch like thin polished wire: bright where it runs across the half vector.
          const j = i * NS + (k - HALF) / PER;
          const tx = -sn2 * Ax + cs2 * Bx, ty = -sn2 * Ay + cs2 * By, tz = cs2 * Bz;
          const vx = M0 * tx + M1 * ty + M2 * tz, vy = M3 * tx + M4 * ty + M5 * tz, vz = M6 * tx + M7 * ty + M8 * tz;
          const th2 = vx * Hx + vy * Hy + vz * Hz, tl = vx * Lx + vy * Ly + vz * Lz;
          const spec = Math.pow(Math.max(0, 1 - th2 * th2), 10);
          const diff = Math.sqrt(Math.max(0, 1 - tl * tl));
          const depthK = 0.5 + 0.5 * Math.max(0, Math.min(1, (qz + 1.4) / 2.8));
          br[j] = Math.min(1, (0.14 + 0.36 * diff + spec) * depthK) * ends * thin;
          dep[j] = qz;
          if (qz < zmin) zmin = qz;
          if (qz > zmax) zmax = qz;
        }
      }
    }

    // Back to front in depth layers: a dark body first, so nearer loops hide the ones behind, then the shine.
    const total = N * NS;
    const zr = Math.max(1e-3, zmax - zmin);
    for (let j = 0; j < total; j++) {
      lay[j] = Math.min(LAYERS - 1, Math.floor(((dep[j]! - zmin) / zr) * LAYERS));
      bk[j] = Math.min(SHADES - 1, Math.floor(br[j]! * SHADES));
    }
    const wk = Math.max(0.65, Math.min(2.4, size / 330));
    const bodyW = (4.4 + soft * 2) * wk;
    const shineW = (1.9 + soft * 1.5) * wk;
    const lo = mix([128, 124, 190], [226, 150, 90], amber);
    const hi = mix([246, 247, 255], [255, 222, 170], amber);
    const cols: string[] = [];
    for (let b = 0; b < SHADES; b++) cols.push(rgba(mix(lo, hi, Math.min(1, b / (SHADES - 2))), 1));
    g.lineJoin = "round";
    g.lineCap = "butt";
    const seg = (j: number) => {
      const s0 = ((j / NS) | 0) * (SEG + 1) + (j % NS) * PER;
      g.moveTo(X[s0]!, Y[s0]!);
      for (let k = 1; k <= PER; k++) g.lineTo(X[s0 + k]!, Y[s0 + k]!);
    };
    for (let L = 0; L < LAYERS; L++) {
      g.beginPath();
      let any = false;
      for (let j = 0; j < total; j++) {
        if (lay[j] === L && br[j]! > 0.004) {
          seg(j);
          any = true;
        }
      }
      if (!any) continue;
      g.globalAlpha = o * 0.92;
      g.strokeStyle = "#090a14";
      g.lineWidth = bodyW;
      g.stroke();
      g.lineWidth = shineW;
      for (let b = 0; b < SHADES; b++) {
        g.beginPath();
        let n = 0;
        for (let j = 0; j < total; j++) {
          if (lay[j] === L && bk[j] === b && br[j]! > 0.004) {
            seg(j);
            n++;
          }
        }
        if (!n) continue;
        g.globalAlpha = Math.min(1, o * (0.14 + 0.86 * ((b + 0.5) / SHADES)));
        g.strokeStyle = cols[b]!;
        g.stroke();
      }
    }
    g.globalAlpha = 1;

    if (soft > 0.03) this.depthBlur(g, soft);

    // Ignita's mark in light: a sun rising on a horizon line, with a shorter line under it.
    if (sun > 0.02) {
      const sr = size * 0.34;
      const GR = size * 1.6;
      g.globalCompositeOperation = "lighter";
      gr = g.createRadialGradient(cx, cy, 0, cx, cy, GR);
      gr.addColorStop(0, rgba([255, 196, 120], 0.42 * sun));
      gr.addColorStop(0.3, rgba([242, 150, 90], 0.12 * sun));
      gr.addColorStop(1, rgba([242, 140, 80], 0));
      g.fillStyle = gr;
      g.fillRect(cx - GR, cy - GR, GR * 2, GR * 2);
      g.save();
      g.beginPath();
      g.rect(0, 0, W, cy);
      g.clip();
      gr = g.createRadialGradient(cx, cy, 0, cx, cy, sr);
      gr.addColorStop(0, rgba([255, 248, 232], 0.95 * sun));
      gr.addColorStop(0.6, rgba([255, 212, 146], 0.9 * sun));
      gr.addColorStop(0.92, rgba([242, 181, 98], 0.75 * sun));
      gr.addColorStop(1, rgba([242, 181, 98], 0));
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, cy, sr, 0, Math.PI * 2);
      g.fill();
      g.restore();
      const line = (y: number, half: number, a: number) => {
        const lg = g.createLinearGradient(cx - half, 0, cx + half, 0);
        lg.addColorStop(0, rgba([241, 242, 238], 0));
        lg.addColorStop(0.5, rgba([241, 242, 238], a * sun));
        lg.addColorStop(1, rgba([241, 242, 238], 0));
        g.fillStyle = lg;
        g.fillRect(cx - half, y - 1.5, half * 2, 3);
      };
      line(cy, sr * 3.2, 0.9);
      line(cy + sr * 0.42, sr * 1.6, 0.5);
      g.globalCompositeOperation = "source-over";
    }
  }

  /** Depth of field: blends the frame toward a blurred copy of itself. */
  private depthBlur(g: CanvasRenderingContext2D, k: number) {
    const cv = this.cv;
    const bw = cv.width, bh = cv.height;
    this.blur ??= cv.ownerDocument.createElement("canvas");
    const s1 = this.blur;
    const w1 = Math.max(1, Math.round(bw / 5)), h1 = Math.max(1, Math.round(bh / 5));
    if (s1.width !== w1 || s1.height !== h1) {
      s1.width = w1;
      s1.height = h1;
    }
    const g1 = s1.getContext("2d");
    if (!g1) return;
    g1.clearRect(0, 0, w1, h1);
    g1.imageSmoothingQuality = "high";
    g1.drawImage(cv, 0, 0, w1, h1);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = Math.min(1, k);
    g.imageSmoothingQuality = "high";
    g.drawImage(s1, 0, 0, bw, bh);
    g.restore();
  }

  /** Bloom: small copies of the frame added back, softened by the upscale. */
  private bloom(g: CanvasRenderingContext2D) {
    const cv = this.cv;
    const bw = cv.width, bh = cv.height;
    this.glow1 ??= cv.ownerDocument.createElement("canvas");
    this.glow2 ??= cv.ownerDocument.createElement("canvas");
    const s1 = this.glow1, s2 = this.glow2;
    const w1 = Math.max(1, Math.round(bw / 4)), h1 = Math.max(1, Math.round(bh / 4));
    const w2 = Math.max(1, Math.round(bw / 12)), h2 = Math.max(1, Math.round(bh / 12));
    if (s1.width !== w1 || s1.height !== h1) {
      s1.width = w1;
      s1.height = h1;
    }
    if (s2.width !== w2 || s2.height !== h2) {
      s2.width = w2;
      s2.height = h2;
    }
    const g1 = s1.getContext("2d");
    const g2 = s2.getContext("2d");
    if (!g1 || !g2) return;
    g1.clearRect(0, 0, w1, h1);
    g1.imageSmoothingQuality = "high";
    g1.drawImage(cv, 0, 0, w1, h1);
    g2.clearRect(0, 0, w2, h2);
    g2.imageSmoothingQuality = "high";
    g2.drawImage(s1, 0, 0, w2, h2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "lighter";
    g.imageSmoothingQuality = "high";
    g.globalAlpha = 0.42;
    g.drawImage(s2, 0, 0, bw, bh);
    g.globalAlpha = 0.28;
    g.drawImage(s1, 0, 0, bw, bh);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  }
}
