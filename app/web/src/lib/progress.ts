// Drill answers and the acuity number. Stored on this device only (localStorage).

export const LADDER = ['20/200', '20/100', '20/70', '20/50', '20/40', '20/30', '20/25', '20/20'] as const;
export const TEST_SIZE = 10;

export interface TestItemResult {
  id: string;
  principle: string;
  right: boolean;
}

export interface TestRecord {
  date: string; // YYYY-MM-DD, local time
  at: number;
  score: number;
  total: number;
  before: number; // ladder index before
  after: number; // ladder index after
  counted: boolean; // only the first test of a day moves the acuity
  items: TestItemResult[];
}

export interface Progress {
  level: number;
  history: TestRecord[];
}

const KEY = 'st.progress.v1';
const EMPTY: Progress = { level: 0, history: [] };

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const p = JSON.parse(raw) as Progress;
    if (typeof p.level !== 'number' || !Array.isArray(p.history)) return EMPTY;
    return { level: clampLevel(p.level), history: p.history };
  } catch {
    return EMPTY;
  }
}

export function saveProgress(p: Progress) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage full or blocked: progress lasts for this visit */
  }
}

export function clampLevel(n: number) {
  return Math.max(0, Math.min(LADDER.length - 1, Math.round(n)));
}

export function acuity(level: number): string {
  return LADDER[clampLevel(level)];
}

/** How far one test moves you up or down the chart. */
export function levelDelta(score: number, total: number): number {
  const r = total ? score / total : 0;
  if (r >= 0.9) return 2;
  if (r >= 0.6) return 1;
  if (r >= 0.4) return 0;
  return -1;
}

export function localDate(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function doneToday(p: Progress, today = localDate()): boolean {
  return p.history.some((h) => h.date === today && h.counted);
}

/** Consecutive days with a counted test, ending today (or yesterday if today isn't done yet). */
export function streak(p: Progress, now = new Date()): number {
  const days = new Set(p.history.filter((h) => h.counted).map((h) => h.date));
  const d = new Date(now);
  if (!days.has(localDate(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(localDate(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function recordTest(p: Progress, items: TestItemResult[], now = new Date()): { progress: Progress; record: TestRecord } {
  const date = localDate(now);
  const counted = !doneToday(p, date);
  const score = items.filter((i) => i.right).length;
  const before = p.level;
  const after = counted ? clampLevel(before + levelDelta(score, items.length)) : before;
  const record: TestRecord = { date, at: now.getTime(), score, total: items.length, before, after, counted, items };
  const progress: Progress = { level: after, history: [...p.history, record].slice(-200) };
  return { progress, record };
}
