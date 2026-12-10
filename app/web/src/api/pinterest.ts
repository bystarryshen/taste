// The web app's view of Pinterest. Two implementations:
//   live: calls the Taste server, which talks to Pinterest API v5.
//   demo: canned answers, so the whole app works without an account.
// Pinterest data is kept in memory only while a screen shows it. Nothing is cached or stored.

import type { StBoard, StCreatePin, StError, StPage, StPin, StStatus, StUser } from '../../../shared/types';
import { API_BASE } from '../config';
import { clearSession, getSession, setSession } from './session';

export interface PinterestApi {
  readonly kind: 'live' | 'demo';
  me(): Promise<StUser>;
  boards(bookmark?: string | null): Promise<StPage<StBoard>>;
  boardPins(boardId: string, bookmark?: string | null): Promise<StPage<StPin>>;
  createBoard(name: string, description: string): Promise<StBoard>;
  createPin(input: StCreatePin): Promise<StPin>;
  signOut(): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: StError['error'],
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get needsReconnect(): boolean {
    return this.code === 'session_expired' || this.code === 'not_signed_in';
  }
}

export function pinUrl(pinId: string): string {
  return `https://www.pinterest.com/pin/${encodeURIComponent(pinId)}/`;
}

/** Ask the server whether Pinterest is set up. Null means there's no server (e.g. the GitHub Pages copy). */
export async function fetchStatus(): Promise<StStatus | null> {
  try {
    const res = await fetch(`${API_BASE}/api/status`, { headers: { Accept: 'application/json' } });
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json')) return null;
    return (await res.json()) as StStatus;
  } catch {
    return null;
  }
}

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const session = getSession();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(session ? { Authorization: `Bearer ${session}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'server_error', 'Taste could not reach its server. Check your connection and try again.');
  }
  const renewed = res.headers.get('X-ST-Session');
  if (renewed) setSession(renewed);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data ?? {}) as Partial<StError>;
    const apiErr = new ApiError(res.status, err.error ?? 'server_error', err.message ?? `The server returned ${res.status}.`);
    if (apiErr.needsReconnect) clearSession();
    throw apiErr;
  }
  return data as T;
}

const q = (bookmark?: string | null) => (bookmark ? `?bookmark=${encodeURIComponent(bookmark)}` : '');

export const liveApi: PinterestApi = {
  kind: 'live',
  me: () => call<StUser>('GET', '/api/me'),
  boards: (bookmark) => call<StPage<StBoard>>('GET', `/api/boards${q(bookmark)}`),
  boardPins: (boardId, bookmark) => call<StPage<StPin>>('GET', `/api/boards/${encodeURIComponent(boardId)}/pins${q(bookmark)}`),
  createBoard: (name, description) => call<StBoard>('POST', '/api/boards', { name, description }),
  createPin: (input) => call<StPin>('POST', '/api/pins', input),
  async signOut() {
    try {
      await call('POST', '/api/auth/signout');
    } finally {
      clearSession();
    }
  },
};

/** All boards, following bookmarks (max 4 pages, to respect the daily call limit). */
export async function allBoards(api: PinterestApi): Promise<StBoard[]> {
  const out: StBoard[] = [];
  let bookmark: string | null = null;
  for (let i = 0; i < 4; i++) {
    const page: StPage<StBoard> = await api.boards(bookmark);
    out.push(...page.items);
    bookmark = page.bookmark;
    if (!bookmark) break;
  }
  return out;
}

export const STUDIES_BOARD = 'Taste Studies';
export const STUDIES_BOARD_DESCRIPTION = 'Taste studies I made in Taste: a photo I took, its palette, and three notes on why it works.';

export function findStudiesBoard(boards: StBoard[]): StBoard | undefined {
  return boards.find((b) => b.name.trim().toLowerCase() === STUDIES_BOARD.toLowerCase());
}
