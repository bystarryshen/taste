// Drill pairs: our own original layouts from design/drills/pairs.json (synced into src/data).
// Each pair differs in exactly one principle. No Pinterest images are ever used here.

import data from '../data/pairs.json';
import { TEST_SIZE } from './progress';

export interface DrillRect { t: 'rect'; x: number; y: number; w: number; h: number; fill: string; r?: number }
export interface DrillText {
  t: 'text';
  x: number; y: number; w: number;
  text: string; size: number; lh: number; weight: number;
  family: 'text' | 'serif' | 'chart';
  color: string;
  align?: 'left' | 'center' | 'right';
  italic?: boolean;
  tracking?: number;
}
export interface DrillImg { t: 'img'; x: number; y: number; w: number; h: number; src: string; posX: number; posY: number; zoom?: number }
export type DrillEl = DrillRect | DrillText | DrillImg;
export interface DrillOption { bg: string; els: DrillEl[] }
export interface DrillPair {
  id: string;
  principle: string;
  better: 1 | 2;
  why: string;
  options: [DrillOption, DrillOption];
}

export const ARTBOARD = { w: 400, h: 500 };
export const PAIRS: DrillPair[] = (data as unknown as { pairs: DrillPair[] }).pairs;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same ten pairs, in the same order, for everyone on a given day. `salt` gives a different set for practice rounds. */
export function pairsForDay(date: string, salt = '', n = TEST_SIZE): DrillPair[] {
  const rand = rng(hash(`${date}${salt}`));
  const pool = [...PAIRS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(n, pool.length));
}
