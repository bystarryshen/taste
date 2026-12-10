// Five-colour palette with coverage and sample points, computed on the device.
// A port of the Designer's design/tools/palette2.py:
//   1. Downscale the 50:43 crop to 200px wide; k-means in CIELAB, k = 12.
//   2. Pick 5 clusters greedily, maximising population^0.35 * (1 + chroma/15) * distance to those already chosen.
//   3. Re-assign every pixel to the chosen five: share = fraction of pixels, hex = their mean colour.
//   4. Sample point per colour: zero an 8% border, erode the mask (3x3) until it would vanish, keep the last core,
//      and take the core pixel nearest the core's centroid.
//   Ordered by share, largest first.

export interface PaletteEntry {
  hex: string;
  /** Fraction of the image nearest this colour, 0-1. */
  share: number;
  /** Sample point, 0-1, where the card draws the numbered marker. */
  x: number;
  y: number;
}

type RGB = [number, number, number];
type Lab = [number, number, number];

export function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.floor(v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

export function fromHex(hex: string): RGB {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}

/** WCAG relative luminance (0-1). */
export function luminance(hex: string): number {
  const [r, g, b] = fromHex(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Mix `hex` towards `target` by k (0-1). */
export function mix(hex: string, target: string, k: number): string {
  const a = fromHex(hex);
  const b = fromHex(target);
  return toHex(a.map((v, i) => Math.round(v + (b[i] - v) * k)) as RGB);
}

function toLab(r: number, g: number, b: number): Lab {
  const lin = (v: number) => (v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92);
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const dist2 = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Pixels {
  w: number;
  h: number;
  rgb: Float32Array;
  lab: Lab[];
}

function readPixels(source: CanvasImageSource, srcW: number, srcH: number): Pixels {
  const w = 200;
  const h = Math.max(1, Math.round((w * srcH) / srcW));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const n = w * h;
  const rgb = new Float32Array(n * 3);
  const lab: Lab[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
    lab[i] = toLab(r, g, b);
  }
  return { w, h, rgb, lab };
}

function nearest(p: Lab, centres: Lab[]): number {
  let best = 0;
  let bd = Infinity;
  for (let c = 0; c < centres.length; c++) {
    const d = dist2(p, centres[c]);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** The most solid interior point of a mask (erosion core, 8% border excluded), as 0-1 coordinates. */
function samplePoint(mask: Uint8Array, w: number, h: number): { x: number; y: number } {
  let cur = mask.slice();
  const bx = Math.floor(w * 0.08);
  const by = Math.floor(h * 0.08);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < bx || x >= w - bx || y < by || y >= h - by) cur[y * w + x] = 0;
  let last = cur;
  for (let it = 0; it < 60; it++) {
    const next = new Uint8Array(w * h);
    let any = false;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!cur[i]) continue;
        if (cur[i - 1] && cur[i + 1] && cur[i - w] && cur[i + w] && cur[i - w - 1] && cur[i - w + 1] && cur[i + w - 1] && cur[i + w + 1]) {
          next[i] = 1;
          any = true;
        }
      }
    }
    if (!any) break;
    last = next;
    cur = next;
  }
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let i = 0; i < w * h; i++) if (last[i]) {
    sx += i % w;
    sy += Math.floor(i / w);
    n++;
  }
  if (!n) return { x: 0.5, y: 0.5 };
  const cx = sx / n;
  const cy = sy / n;
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < w * h; i++) if (last[i]) {
    const d = (i % w - cx) ** 2 + (Math.floor(i / w) - cy) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { x: Number((((best % w) + 0.5) / w).toFixed(3)), y: Number(((Math.floor(best / w) + 0.5) / h).toFixed(3)) };
}

/** Share, mean colour and sample point for each of the given colours, by re-assigning every pixel to them. */
function assign(px: Pixels, centres: Lab[], keepHex?: (string | null)[], keepPoint?: ({ x: number; y: number } | null)[]): PaletteEntry[] {
  const n = px.w * px.h;
  const label = new Uint8Array(n);
  for (let i = 0; i < n; i++) label[i] = nearest(px.lab[i], centres);
  const out: PaletteEntry[] = centres.map((_, j) => {
    const mask = new Uint8Array(n);
    let count = 0;
    const sum = [0, 0, 0];
    for (let i = 0; i < n; i++) if (label[i] === j) {
      mask[i] = 1;
      count++;
      sum[0] += px.rgb[i * 3];
      sum[1] += px.rgb[i * 3 + 1];
      sum[2] += px.rgb[i * 3 + 2];
    }
    const hex = keepHex?.[j] ?? (count ? toHex(sum.map((v) => (v / count) * 255) as RGB) : '#000000');
    const point = keepPoint?.[j] ?? samplePoint(mask, px.w, px.h);
    return { hex, share: Number((count / n).toFixed(3)), x: point.x, y: point.y };
  });
  return out.sort((a, b) => b.share - a.share);
}

export function extractPalette(source: CanvasImageSource, srcW: number, srcH: number): PaletteEntry[] {
  const px = readPixels(source, srcW, srcH);
  const n = px.w * px.h;
  const k = 12;
  const rand = seeded(3);
  const picks = new Set<number>();
  while (picks.size < Math.min(k, n)) picks.add(Math.floor(rand() * n));
  let centres: Lab[] = [...picks].map((i) => [...px.lab[i]] as Lab);
  const label = new Int32Array(n);
  for (let it = 0; it < 60; it++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      const c = nearest(px.lab[i], centres);
      if (label[i] !== c) moved = true;
      label[i] = c;
    }
    const sums = Array.from({ length: k }, () => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const s = sums[label[i]];
      s[0] += px.lab[i][0];
      s[1] += px.lab[i][1];
      s[2] += px.lab[i][2];
      s[3]++;
    }
    centres = centres.map((c, ci) => (sums[ci][3] ? [sums[ci][0] / sums[ci][3], sums[ci][1] / sums[ci][3], sums[ci][2] / sums[ci][3]] : c));
    if (!moved && it > 0) break;
  }
  const cnt = new Array(k).fill(0);
  for (let i = 0; i < n; i++) cnt[label[i]]++;
  const score = centres.map((c, i) => (cnt[i] / n) ** 0.35 * (1 + Math.hypot(c[1], c[2]) / 15));
  const chosen = [score.indexOf(Math.max(...score))];
  while (chosen.length < 5) {
    let best = -1;
    let bestS = -Infinity;
    for (let i = 0; i < k; i++) {
      if (chosen.includes(i)) continue;
      const s = score[i] * Math.min(...chosen.map((j) => Math.sqrt(dist2(centres[i], centres[j]))));
      if (s > bestS) {
        bestS = s;
        best = i;
      }
    }
    if (best < 0) break;
    chosen.push(best);
  }
  return assign(px, chosen.map((i) => centres[i]));
}

/**
 * The user re-sampled one colour with the eyedropper: that colour takes the tapped point and its pixel colour,
 * and every share is recomputed by re-assigning all pixels to the five colours (CARD-SPEC v6).
 */
export function resample(source: CanvasImageSource, srcW: number, srcH: number, palette: PaletteEntry[], index: number, x: number, y: number): PaletteEntry[] {
  const hex = pickColour(source, srcW, srcH, x, y);
  const px = readPixels(source, srcW, srcH);
  const hexes = palette.map((p, i) => (i === index ? hex : p.hex));
  const centres = hexes.map((h) => {
    const [r, g, b] = fromHex(h);
    return toLab(r / 255, g / 255, b / 255);
  });
  const points = palette.map((p, i) => (i === index ? { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) } : { x: p.x, y: p.y }));
  return assign(px, centres, hexes, points);
}

/** Colour of a small area of an image, for the eyedropper. x and y are 0-1. */
export function pickColour(source: CanvasImageSource, width: number, height: number, x: number, y: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = 5;
  canvas.height = 5;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, Math.max(0, x * width - 2), Math.max(0, y * height - 2), 5, 5, 0, 0, 5, 5);
  const d = ctx.getImageData(0, 0, 5, 5).data;
  const sum: RGB = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) {
    sum[0] += d[i];
    sum[1] += d[i + 1];
    sum[2] += d[i + 2];
  }
  const px = d.length / 4;
  return toHex([sum[0] / px, sum[1] / px, sum[2] / px]);
}

/** Older drafts stored plain hex strings; give them neutral shares and centred points. */
export function normalisePalette(p: (PaletteEntry | string)[]): PaletteEntry[] {
  return p.map((e) => (typeof e === 'string' ? { hex: e, share: 1 / p.length, x: 0.5, y: 0.5 } : e));
}

/** Largest-remainder rounding: integer parts that add up exactly to `total`. */
export function largestRemainder(values: number[], total: number): number[] {
  const sum = values.reduce((a, b) => a + b, 0) || 1;
  const raw = values.map((v) => (v / sum) * total);
  const floor = raw.map(Math.floor);
  let left = total - floor.reduce((a, b) => a + b, 0);
  raw
    .map((r, i) => [r - floor[i], i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (left > 0) {
        floor[i]++;
        left--;
      }
    });
  return floor;
}
