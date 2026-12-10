// Pinterest API v5 client used by the Taste server.
// Endpoints and shapes follow Pinterest's OpenAPI spec (github.com/pinterest/api-description, v5)
// and the OAuth guide at developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/.
//
// Guideline notes (policy.pinterest.com/en/developer-guidelines):
// - Nothing returned here is stored. Callers map it to trimmed shapes and send it straight to the browser.
// - Only the signed-in user's own account, boards and Pins are read.

import type { PinterestConfig } from './config';
import type { StBoard, StCreatePin, StImage, StPage, StPin, StUser } from '../shared/types';

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  token_type?: string;
  /** Seconds until the access token expires (30 days per Pinterest docs). */
  expires_in: number;
  /** Seconds until the refresh token expires (60 days for continuous refresh tokens). */
  refresh_token_expires_in?: number;
  /** Unix seconds; returned on refresh. */
  refresh_token_expires_at?: number;
  scope?: string;
}

export interface RateLimit {
  limit: number | null;
  remaining: number | null;
  reset: number | null;
}

export class PinterestApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | null,
    message: string,
    readonly rateLimit: RateLimit | null = null,
  ) {
    super(message);
    this.name = 'PinterestApiError';
  }

  /** Pinterest refuses board and Pin reads for personal accounts on apps registered after 14 Sep 2026 unless it has approved them. */
  get isPinnerDataDenied(): boolean {
    return this.status === 403 && /PINNER_DATA_ACCESS_DENIED/i.test(this.message);
  }
}

/** Swappable for tests. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
let rawFetch: FetchLike = (input, init) => fetch(input, init);
export function setFetch(f: FetchLike | null): void {
  rawFetch = f ?? ((input, init) => fetch(input, init));
}

/** Network failures (DNS, refused, timeout) become a clear 502 rather than an unexpected server error. */
async function fetchImpl(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await rawFetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(20_000) });
  } catch {
    throw new PinterestApiError(502, null, 'Could not reach Pinterest.');
  }
}

// ---------- OAuth ----------

/** Step 1: where to send the user to approve the app. */
export function buildAuthorizeUrl(p: PinterestConfig, state: string): string {
  const url = new URL(p.authorizeUrl);
  url.searchParams.set('client_id', p.appId);
  url.searchParams.set('redirect_uri', p.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', p.scopes.join(','));
  url.searchParams.set('state', state);
  return url.toString();
}

async function tokenRequest(p: PinterestConfig, params: Record<string, string>): Promise<TokenSet> {
  const res = await fetchImpl(`${p.apiBase}/oauth/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${p.appId}:${p.appSecret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(params).toString(),
  });
  const body = await readJson(res);
  if (!res.ok) throw toApiError(res, body);
  const t = body as TokenSet;
  if (!t || typeof t.access_token !== 'string') {
    throw new PinterestApiError(502, null, 'Pinterest returned no access token.');
  }
  return t;
}

/** Step 3: swap the authorization code for tokens. The client secret never leaves the server. */
export function exchangeCode(p: PinterestConfig, code: string): Promise<TokenSet> {
  return tokenRequest(p, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: p.redirectUri,
  });
}

/** Refresh an access token. Pinterest returns a new refresh token as well. */
export function refreshAccessToken(p: PinterestConfig, refreshToken: string): Promise<TokenSet> {
  return tokenRequest(p, { grant_type: 'refresh_token', refresh_token: refreshToken });
}

/** POST /v5/oauth/token/revoke. Best effort, used when the user disconnects. */
export async function revokeToken(p: PinterestConfig, token: string): Promise<void> {
  const res = await fetchImpl(`${p.apiBase}/oauth/token/revoke`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${p.appId}:${p.appSecret}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ token }).toString(),
  });
  if (!res.ok) throw toApiError(res, await readJson(res));
}

// ---------- REST calls ----------

interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
}

export interface ApiResult<T> {
  data: T;
  rateLimit: RateLimit;
}

export async function pinterestRequest<T>(
  p: PinterestConfig,
  accessToken: string,
  method: 'GET' | 'POST',
  path: string,
  opts: RequestOptions = {},
): Promise<ApiResult<T>> {
  const url = new URL(`${p.apiBase}${path}`);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const res = await fetchImpl(url.toString(), {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = await readJson(res);
  if (!res.ok) throw toApiError(res, body);
  return { data: body as T, rateLimit: readRateLimit(res) };
}

// Raw Pinterest shapes (only the fields we read).
interface RawImage { url?: string; width?: number; height?: number }
interface RawPin {
  id: string;
  title?: string | null;
  description?: string | null;
  alt_text?: string | null;
  link?: string | null;
  board_id?: string | null;
  dominant_color?: string | null;
  created_at?: string | null;
  media?: { media_type?: string; images?: Record<string, RawImage> } | null;
}
interface RawBoard {
  id: string;
  name?: string;
  description?: string | null;
  privacy?: string | null;
  pin_count?: number | null;
}
interface RawAccount {
  username?: string;
  profile_image?: string | null;
  account_type?: string | null;
  board_count?: number | null;
  pin_count?: number | null;
}
interface RawPage<T> { items?: T[]; bookmark?: string | null }

/** GET /v5/user_account (scope user_accounts:read) */
export async function getUserAccount(p: PinterestConfig, token: string): Promise<ApiResult<StUser>> {
  const r = await pinterestRequest<RawAccount>(p, token, 'GET', '/user_account');
  return { ...r, data: mapUser(r.data) };
}

/** GET /v5/boards (scope boards:read). Lists the signed-in user's own boards. */
export async function listBoards(
  p: PinterestConfig,
  token: string,
  bookmark?: string | null,
  pageSize = 25,
): Promise<ApiResult<StPage<StBoard>>> {
  const r = await pinterestRequest<RawPage<RawBoard>>(p, token, 'GET', '/boards', {
    query: { bookmark, page_size: clampPageSize(pageSize) },
  });
  return { ...r, data: { items: (r.data.items ?? []).map(mapBoard), bookmark: r.data.bookmark ?? null } };
}

/** GET /v5/boards/{board_id}/pins (scopes boards:read, pins:read) */
export async function listBoardPins(
  p: PinterestConfig,
  token: string,
  boardId: string,
  bookmark?: string | null,
  pageSize = 25,
): Promise<ApiResult<StPage<StPin>>> {
  const r = await pinterestRequest<RawPage<RawPin>>(
    p,
    token,
    'GET',
    `/boards/${encodeURIComponent(boardId)}/pins`,
    { query: { bookmark, page_size: clampPageSize(pageSize) } },
  );
  return { ...r, data: { items: (r.data.items ?? []).map(mapPin), bookmark: r.data.bookmark ?? null } };
}

/** POST /v5/boards (scope boards:write). Used once, to create the "Taste Studies" board if the user has none. */
export async function createBoard(
  p: PinterestConfig,
  token: string,
  input: { name: string; description?: string },
): Promise<ApiResult<StBoard>> {
  const r = await pinterestRequest<RawBoard>(p, token, 'POST', '/boards', {
    body: { name: input.name, description: input.description ?? '', privacy: 'PUBLIC' },
  });
  return { ...r, data: mapBoard(r.data) };
}

/** The JSON body for POST /v5/pins, built from the app's own input. */
export function buildCreatePinBody(input: StCreatePin): Record<string, unknown> {
  const body: Record<string, unknown> = {
    board_id: input.boardId,
    title: input.title,
    description: input.description,
    alt_text: input.altText,
    media_source: {
      source_type: 'image_base64',
      content_type: input.image.contentType,
      data: input.image.data,
    },
  };
  if (input.link) body.link = input.link;
  return body;
}

/** POST /v5/pins (scopes boards:read, boards:write, pins:read, pins:write) */
export async function createPin(p: PinterestConfig, token: string, input: StCreatePin): Promise<ApiResult<StPin>> {
  const r = await pinterestRequest<RawPin>(p, token, 'POST', '/pins', { body: buildCreatePinBody(input) });
  return { ...r, data: mapPin(r.data) };
}

// ---------- mapping ----------

function img(raw: RawImage | undefined): StImage | null {
  if (!raw?.url) return null;
  return { url: raw.url, width: raw.width ?? null, height: raw.height ?? null };
}

export function mapPin(raw: RawPin): StPin {
  const images = raw.media?.images ?? {};
  return {
    id: String(raw.id),
    title: raw.title ?? '',
    description: raw.description ?? '',
    altText: raw.alt_text ?? '',
    link: raw.link ?? null,
    boardId: raw.board_id ?? null,
    dominantColor: raw.dominant_color ?? null,
    createdAt: raw.created_at ?? null,
    image: img(images['1200x']) ?? img(images['600x']) ?? img(images['400x300']) ?? img(images['150x150']),
    thumb: img(images['600x']) ?? img(images['400x300']) ?? img(images['1200x']) ?? img(images['150x150']),
  };
}

export function mapBoard(raw: RawBoard): StBoard {
  return {
    id: String(raw.id),
    name: raw.name ?? 'Untitled board',
    description: raw.description ?? '',
    privacy: raw.privacy ?? null,
    pinCount: raw.pin_count ?? null,
  };
}

export function mapUser(raw: RawAccount): StUser {
  return {
    username: raw.username ?? '',
    profileImage: raw.profile_image ?? null,
    accountType: raw.account_type ?? null,
    boardCount: raw.board_count ?? null,
    pinCount: raw.pin_count ?? null,
  };
}

// ---------- helpers ----------

function clampPageSize(n: number): number {
  return Math.max(1, Math.min(250, Math.round(n) || 25));
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 300) };
  }
}

function readRateLimit(res: Response): RateLimit {
  const num = (h: string) => {
    const v = res.headers.get(h);
    return v === null || v === '' || Number.isNaN(Number(v)) ? null : Number(v);
  };
  return {
    limit: num('x-ratelimit-limit'),
    remaining: num('x-ratelimit-remaining'),
    reset: num('x-ratelimit-reset'),
  };
}

function toApiError(res: Response, body: unknown): PinterestApiError {
  const b = (body ?? {}) as { code?: unknown; message?: unknown; error?: unknown; error_description?: unknown };
  const message =
    (typeof b.message === 'string' && b.message) ||
    (typeof b.error_description === 'string' && b.error_description) ||
    (typeof b.error === 'string' && b.error) ||
    `Pinterest returned HTTP ${res.status}.`;
  const code = typeof b.code === 'number' ? b.code : null;
  return new PinterestApiError(res.status, code, message, readRateLimit(res));
}
