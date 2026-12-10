// Renders a taste study card: the 1000x1500 PNG that becomes the Pin image.
// A canvas port of the Designer's card v6 "reading" (design/card/CARD-SPEC.md, design/card/card.html):
//   photo   0-1000 x 0-860, with a numbered marker where each colour was sampled
//   strip   x 64, y 907, 872x64: colours sized by coverage (min 30px), leader lines to the legend
//   legend  y 1010: number, hex (Space Mono 700) and percentage (adds up to 100)
//   notes   x 64, top 1100, 640 wide, Instrument Sans 500 32/41, stepping down 1px to fit (min 18)
//   number  top right: "TASTE STUDY" over the study number at 92px (fits 220px)
//   footer  rule at y 1414; "TASTE", the date, the two-lens dots. No URL.
// Ground: the lightest colour one clear step away; ink: the darkest colour if very dark, else #141414.

import { largestRemainder, luminance, mix, type PaletteEntry } from './palette';

export const CARD = { w: 1000, h: 1500 };
export const STUDY_IMAGE = { w: 1000, h: 860 };
const M = 64;
const INNER = CARD.w - M * 2; // 872
const LENS_ONE = '#D4D4D4';
const LENS_TWO = '#A3A3A3';
const CHART = '"Optician Sans"';
const TEXT = '"Instrument Sans"';
const MONO = '"Space Mono"';

export async function ensureFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  await Promise.all([
    document.fonts.load(`400 30px ${CHART}`),
    document.fonts.load(`500 32px ${TEXT}`),
    document.fonts.load(`400 15px ${MONO}`),
    document.fonts.load(`700 15px ${MONO}`),
  ]).catch(() => undefined);
  await document.fonts.ready;
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number) {
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Like CSS text-wrap: balance: same number of lines, but the narrowest width that keeps it. */
function balanced(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const first = wrap(ctx, text, width);
  if (first.length < 2) return first;
  let lo = width / 2;
  let hi = width;
  let best = first;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const attempt = wrap(ctx, text, mid);
    if (attempt.length <= first.length) {
      best = attempt;
      hi = mid;
    } else lo = mid;
  }
  return best;
}

/** The two-lens dots with an inset ink ring. */
export function drawLenses(ctx: CanvasRenderingContext2D, x: number, cy: number, ink: string, d = 24, gap = 5, ring = 1.5) {
  [LENS_ONE, LENS_TWO].forEach((fill, i) => {
    const cx = x + d / 2 + i * (d + gap);
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, d / 2 - ring / 2, 0, Math.PI * 2);
    ctx.lineWidth = ring;
    ctx.strokeStyle = ink;
    ctx.stroke();
  });
}

export function formatCardDate(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
}

export interface CardInput {
  /** Already cropped to STUDY_IMAGE proportions (50:43). */
  image: CanvasImageSource;
  palette: PaletteEntry[];
  notes: string[];
  /** The study's number on this device, from 1 (shown zero-padded to 3 digits). */
  number: number;
  date: Date;
}

export interface CardLayoutReport {
  /** Note font size after fitting (32 = the spec size, min 18). */
  noteSize: number;
  numberSize: number;
  /** Space between the notes and the footer rule, in px (spec: at least 28). */
  gap: number;
  fits: boolean;
  ground: string;
  ink: string;
  percentages: number[];
}

/** Draws the card onto `canvas` (resized to 1000x1500) and reports how it fit. */
export async function renderCard(canvas: HTMLCanvasElement, input: CardInput): Promise<CardLayoutReport> {
  await ensureFonts();
  canvas.width = CARD.w;
  canvas.height = CARD.h;
  const ctx = canvas.getContext('2d')!;
  ctx.textBaseline = 'alphabetic';
  const P = input.palette.slice(0, 5);

  // colours
  const byL = [...P].sort((a, b) => luminance(b.hex) - luminance(a.hex));
  const light = byL[0]?.hex ?? '#F5F4F0';
  const dark = byL[byL.length - 1]?.hex ?? '#141414';
  const ground = luminance(light) > 0.8 ? mix(light, '#000000', 0.09) : mix(light, '#FFFFFF', 0.55);
  const ink = luminance(dark) < 0.03 ? dark : '#141414';
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, CARD.w, CARD.h);

  // 1. photo + markers
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(input.image, 0, 0, STUDY_IMAGE.w, STUDY_IMAGE.h);
  P.forEach((p, k) => {
    const cx = p.x * STUDY_IMAGE.w;
    const cy = p.y * STUDY_IMAGE.h;
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.fillStyle = p.hex;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 20.5, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.stroke();
    ctx.fillStyle = luminance(p.hex) > 0.3 ? '#000000' : '#FFFFFF';
    ctx.font = `400 17px ${CHART}`;
    ctx.textAlign = 'center';
    ctx.fillText(String(k + 1), cx, cy + 6.5);
    ctx.textAlign = 'left';
  });

  // 3. strip: proportional, integer widths adding to 872, min 30px taken back from the largest
  let widths = largestRemainder(P.map((p) => p.share), INNER).map((w) => Math.max(w, 30));
  let over = widths.reduce((a, b) => a + b, 0) - INNER;
  while (over > 0) {
    const i = widths.indexOf(Math.max(...widths));
    widths[i]--;
    over--;
  }
  if (P.length === 0) widths = [];
  let sx = M;
  const centres = widths.map((w, k) => {
    ctx.fillStyle = P[k].hex;
    ctx.fillRect(sx, 907, w, 64);
    const c = sx + w / 2;
    sx += w;
    return c;
  });

  // 4. leader lines
  const colW = (INNER - 4 * 12) / 5;
  const colX = (k: number) => M + k * (colW + 12);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  centres.forEach((c, k) => {
    ctx.beginPath();
    ctx.moveTo(c, 971);
    ctx.lineTo(c, 971 + 6 + k * 6);
    ctx.lineTo(colX(k) + 6, 971 + 6 + k * 6);
    ctx.lineTo(colX(k) + 6, 1004);
    ctx.stroke();
  });

  // 5. legend
  const pct = largestRemainder(P.map((p) => p.share), 100);
  ctx.fillStyle = ink;
  P.forEach((p, k) => {
    const x = colX(k);
    ctx.font = `400 15px ${CHART}`;
    setSpacing(ctx, 0);
    ctx.fillText(String(k + 1), x, 1010 + 15.5);
    const nw = ctx.measureText(String(k + 1)).width;
    ctx.font = `700 15px ${MONO}`;
    ctx.fillText(p.hex.toUpperCase(), x + nw + 8, 1010 + 15.5);
    ctx.font = `400 15px ${MONO}`;
    ctx.fillText(`${pct[k]}%`, x, 1030 + 15.5);
  });

  // 9. footer
  const ruleY = 1414;
  ctx.fillRect(M, ruleY, INNER, 1.5);
  const footMid = ruleY + 1.5 + 20 + 12;
  ctx.font = `400 22px ${CHART}`;
  setSpacing(ctx, 1.32);
  ctx.fillText('TASTE', M, footMid + 8);
  setSpacing(ctx, 0);
  const dotsW = 24 * 2 + 5;
  const dotsX = M + INNER - dotsW;
  drawLenses(ctx, dotsX, footMid, ink);
  ctx.fillStyle = ink;
  ctx.font = `400 15px ${MONO}`;
  ctx.textAlign = 'right';
  ctx.fillText(formatCardDate(input.date), dotsX - 18, footMid + 5);
  ctx.textAlign = 'left';

  // 7. study number, top right, shrinking to fit 220px
  const numText = String(Math.max(0, input.number)).padStart(3, '0');
  const right = M + INNER + 6;
  ctx.font = `400 16px ${CHART}`;
  setSpacing(ctx, 1.6);
  ctx.textAlign = 'right';
  ctx.fillText('TASTE STUDY', right - 6 + 1.6, 1100 + 15.5);
  let numberSize = 92;
  for (; numberSize > 56; numberSize -= 2) {
    ctx.font = `400 ${numberSize}px ${CHART}`;
    setSpacing(ctx, numberSize * 0.02);
    if (ctx.measureText(numText).width <= 220) break;
  }
  ctx.font = `400 ${numberSize}px ${CHART}`;
  setSpacing(ctx, numberSize * 0.02);
  ctx.fillText(numText, right + numberSize * 0.02, 1130 + numberSize * 0.86);
  const numberLeft = right - ctx.measureText(numText).width;
  ctx.textAlign = 'left';
  setSpacing(ctx, 0);

  // 6. notes, stepping down 1px to stay 28px clear of the footer rule
  const notes = input.notes.map((n) => n.trim()).filter(Boolean).slice(0, 3);
  let size = 32;
  let layout: string[][] = [];
  let bottom = 1100;
  for (; size >= 18; size--) {
    ctx.font = `500 ${size}px ${TEXT}`;
    const lh = Math.round(size * 1.28);
    layout = notes.map((n) => balanced(ctx, n, 640));
    bottom = 1100 + layout.reduce((h, l) => h + l.length * lh, 0) + Math.max(0, layout.length - 1) * 16;
    if (bottom <= ruleY - 28) break;
  }
  size = Math.max(size, 18);
  const lh = Math.round(size * 1.28);
  ctx.font = `500 ${size}px ${TEXT}`;
  ctx.fillStyle = ink;
  let y = 1100;
  layout.forEach((lines) => {
    lines.forEach((line, li) => ctx.fillText(line, M, y + (lh - size) / 2 + size * 0.8 + li * lh));
    y += lines.length * lh + 16;
  });

  const gap = Math.round(ruleY - bottom);
  return { noteSize: size, numberSize, gap, fits: gap >= 28 && M + 640 <= numberLeft, ground, ink, percentages: pct };
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg' = 'image/png', quality = 0.9): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not export the image.'))), type, quality),
  );
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) bin += String.fromCharCode(...buf.subarray(i, i + chunk));
  return btoa(bin);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That image could not be opened. Try a JPEG or PNG.'));
    img.src = src;
  });
}

/** Crop `img` to the study image block (50:43), given a zoom (>=1) and a centre point (0-1). */
export function cropToStudy(img: HTMLImageElement | ImageBitmap, zoom: number, cx: number, cy: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = STUDY_IMAGE.w;
  canvas.height = STUDY_IMAGE.h;
  const ctx = canvas.getContext('2d')!;
  const iw = img.width;
  const ih = img.height;
  const target = STUDY_IMAGE.w / STUDY_IMAGE.h;
  let sw = iw;
  let sh = iw / target;
  if (sh > ih) {
    sh = ih;
    sw = ih * target;
  }
  sw /= zoom;
  sh /= zoom;
  const sx = Math.min(iw - sw, Math.max(0, cx * iw - sw / 2));
  const sy = Math.min(ih - sh, Math.max(0, cy * ih - sh / 2));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, STUDY_IMAGE.w, STUDY_IMAGE.h);
  return canvas;
}
