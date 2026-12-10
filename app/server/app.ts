// The Taste API: a thin, stateless layer between the web app and Pinterest API v5.
// - Holds the Pinterest client secret (the browser never sees it).
// - Keeps no database. The user's tokens travel in an AES-GCM sealed blob that the
//   browser sends back as a Bearer token; only this server can open it.
// - Stores no Pinterest data and marks every response no-store.
// Runs unchanged on Node (server/node.ts) and Cloudflare Workers (server/worker.ts).

import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import type { Config, Env, PinterestConfig } from './config';
import { isAllowedReturnUrl } from './config';
import { seal, sign, unseal, verify } from './crypto';
import {
  PinterestApiError,
  buildAuthorizeUrl,
  createBoard,
  createPin,
  exchangeCode,
  getUserAccount,
  listBoardPins,
  listBoards,
  refreshAccessToken,
  revokeToken,
  type ApiResult,
  type TokenSet,
} from './pinterest';
import { PIN_LIMITS, type StCreatePin, type StError, type StErrorCode, type StStatus } from '../shared/types';

/** What the sealed session blob holds. */
export interface Session {
  v: 1;
  /** access token */
  at: string;
  /** refresh token */
  rt: string | null;
  /** access token expiry, ms since epoch */
  ate: number;
  /** refresh token expiry, ms since epoch (null if unknown) */
  rte: number | null;
  /** granted scopes */
  sc: string;
}

interface OAuthState {
  /** nonce chosen by the web app, echoed back so it can reject sessions it didn't ask for */
  n: string;
  /** where to send the user afterwards */
  r: string;
  /** expiry, ms since epoch */
  x: number;
}

type AppEnv = { Bindings: Env };
type Ctx = Context<AppEnv>;

const STATE_TTL_MS = 10 * 60 * 1000;
const REFRESH_EARLY_MS = 60 * 1000;

export function sessionFromTokens(t: TokenSet, now = Date.now(), previous?: Session): Session {
  const rte = t.refresh_token_expires_at
    ? t.refresh_token_expires_at * 1000
    : t.refresh_token_expires_in
      ? now + t.refresh_token_expires_in * 1000
      : (previous?.rte ?? null);
  return {
    v: 1,
    at: t.access_token,
    rt: t.refresh_token ?? previous?.rt ?? null,
    ate: now + (t.expires_in || 0) * 1000,
    rte,
    sc: t.scope ?? previous?.sc ?? '',
  };
}

export function createApp(getConfig: (c: Ctx) => Config) {
  const app = new Hono<AppEnv>();

  // ----- cross-cutting -----
  app.use('/api/*', async (c, next) => {
    await next();
    c.header('Cache-Control', 'no-store');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => (getConfig(c as Ctx).appOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      exposeHeaders: ['X-ST-Session', 'X-ST-Ratelimit-Remaining'],
      maxAge: 600,
    }),
  );

  app.onError((err, c) => {
    console.error('[api] unexpected error:', err instanceof Error ? err.message : err);
    return fail(c, 500, 'server_error', 'Something went wrong on the Taste server.');
  });

  // ----- status -----
  app.get('/api/status', (c) => {
    const cfg = getConfig(c);
    const body: StStatus = {
      pinterest: cfg.pinterest && cfg.sessionSecret ? 'ready' : 'not_configured',
      env: cfg.env,
      scopes: cfg.pinterest ? [...cfg.pinterest.scopes] : [],
    };
    return c.json(body);
  });

  // ----- OAuth: step 1 -----
  app.get('/api/auth/start', async (c) => {
    const cfg = getConfig(c);
    const nonce = c.req.query('nonce') ?? '';
    const requested = c.req.query('return_to') ?? '';
    const returnTo = isAllowedReturnUrl(requested, cfg.appOrigins) ? stripHash(requested) : cfg.appUrl;

    if (!cfg.pinterest || !cfg.sessionSecret) return c.redirect(withFragment(returnTo, { st_error: 'not_configured' }));
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(nonce)) return fail(c, 400, 'bad_request', 'Missing or invalid nonce.');

    const state = await sign({ n: nonce, r: returnTo, x: Date.now() + STATE_TTL_MS } satisfies OAuthState, cfg.sessionSecret);
    return c.redirect(buildAuthorizeUrl(cfg.pinterest, state));
  });

  // ----- OAuth: step 2 (Pinterest redirects here) -----
  app.get('/api/auth/callback', async (c) => {
    const cfg = getConfig(c);
    if (!cfg.pinterest || !cfg.sessionSecret) return c.redirect(withFragment(cfg.appUrl, { st_error: 'not_configured' }));

    const state = await verify<OAuthState>(c.req.query('state') ?? '', cfg.sessionSecret);
    if (!state || !isAllowedReturnUrl(state.r, cfg.appOrigins)) {
      return c.html(messagePage('This sign-in link is not valid. Go back to Taste and try connecting again.', cfg.appUrl), 400);
    }
    const back = (params: Record<string, string>) => c.redirect(withFragment(state.r, { ...params, st_nonce: state.n }));

    if (Date.now() > state.x) return back({ st_error: 'expired' });
    const code = c.req.query('code');
    if (c.req.query('error') || !code) return back({ st_error: 'denied' });

    try {
      const tokens = await exchangeCode(cfg.pinterest, code);
      const sealed = await seal(sessionFromTokens(tokens), cfg.sessionSecret);
      return back({ st_session: sealed });
    } catch (err) {
      console.error('[auth] token exchange failed:', err instanceof PinterestApiError ? `${err.status} ${err.message}` : err);
      return back({ st_error: 'token' });
    }
  });

  // ----- sign out -----
  app.post('/api/auth/signout', async (c) => {
    const cfg = getConfig(c);
    const session = cfg.sessionSecret ? await readSession(c, cfg.sessionSecret) : null;
    if (cfg.pinterest && session) {
      try {
        await revokeToken(cfg.pinterest, session.rt ?? session.at);
      } catch (err) {
        // The browser forgets the session either way.
        console.warn('[auth] revoke failed:', err instanceof PinterestApiError ? `${err.status} ${err.message}` : err);
      }
    }
    return c.json({ ok: true });
  });

  // ----- Pinterest data (read on every request, never stored) -----
  app.get('/api/me', (c) => withPinterest(c, (p, token) => getUserAccount(p, token)));

  app.get('/api/boards', (c) =>
    withPinterest(c, (p, token) => listBoards(p, token, c.req.query('bookmark'), pageSize(c))),
  );

  app.post('/api/boards', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    let raw: Record<string, unknown>;
    try {
      raw = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return fail(c, 400, 'bad_request', 'Expected a JSON body.');
    }
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const description = typeof raw.description === 'string' ? raw.description.trim() : '';
    if (!name || name.length > 50) return fail(c, 400, 'bad_request', 'A board name needs 1 to 50 characters.');
    if (description.length > 500) return fail(c, 400, 'bad_request', 'Keep the board description under 500 characters.');
    return withPinterest(c, (p, token) => createBoard(p, token, { name, description }), 201);
  });

  app.get('/api/boards/:id/pins', (c) => {
    const id = c.req.param('id');
    if (!/^\d{1,40}$/.test(id)) return fail(c, 400, 'bad_request', 'Invalid board id.');
    return withPinterest(c, (p, token) => listBoardPins(p, token, id, c.req.query('bookmark'), pageSize(c)));
  });

  app.post(
    '/api/pins',
    bodyLimit({
      maxSize: Math.ceil(PIN_LIMITS.imageBytes * 1.4) + 64 * 1024,
      onError: (c) => fail(c as Ctx, 413, 'bad_request', 'That image is too large. Keep it under 10 MB.'),
    }),
    async (c) => {
      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return fail(c, 400, 'bad_request', 'Expected a JSON body.');
      }
      const checked = validateCreatePin(raw);
      if (!checked.ok) return fail(c, 400, 'bad_request', checked.message);
      return withPinterest(c, (p, token) => createPin(p, token, checked.value), 201);
    },
  );

  app.all('/api/*', (c) => fail(c, 404, 'not_found', 'No such API route.'));

  // ----- helpers bound to config -----
  async function withPinterest<T>(
    c: Ctx,
    call: (p: PinterestConfig, token: string) => Promise<ApiResult<T>>,
    okStatus: 200 | 201 = 200,
  ) {
    const cfg = getConfig(c);
    if (!cfg.pinterest || !cfg.sessionSecret) {
      return fail(c, 503, 'not_configured', 'This server has no Pinterest app keys yet, so only demo mode works.');
    }
    let session = await readSession(c, cfg.sessionSecret);
    if (!session) {
      const hasHeader = Boolean(c.req.header('Authorization'));
      return fail(
        c,
        401,
        hasHeader ? 'session_expired' : 'not_signed_in',
        hasHeader ? 'Your Pinterest connection has expired. Connect again.' : 'Connect your Pinterest account first.',
      );
    }

    const now = Date.now();
    if (session.ate - REFRESH_EARLY_MS <= now) {
      if (!session.rt || (session.rte !== null && session.rte <= now)) {
        return fail(c, 401, 'session_expired', 'Your Pinterest connection has expired. Connect again.');
      }
      try {
        session = sessionFromTokens(await refreshAccessToken(cfg.pinterest, session.rt), now, session);
        c.header('X-ST-Session', await seal(session, cfg.sessionSecret));
      } catch (err) {
        console.warn('[auth] refresh failed:', err instanceof PinterestApiError ? `${err.status} ${err.message}` : err);
        return fail(c, 401, 'session_expired', 'Your Pinterest connection has expired. Connect again.');
      }
    }

    try {
      const result = await call(cfg.pinterest, session.at);
      if (result.rateLimit.remaining !== null) c.header('X-ST-Ratelimit-Remaining', String(result.rateLimit.remaining));
      return c.json(result.data, okStatus);
    } catch (err) {
      if (!(err instanceof PinterestApiError)) throw err;
      return pinterestFailure(c, err);
    }
  }

  return app;
}

// ---------- request helpers ----------

async function readSession(c: Ctx, secret: string): Promise<Session | null> {
  const header = c.req.header('Authorization') ?? '';
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,4096})$/.exec(header);
  if (!m) return null;
  const s = await unseal<Session>(m[1], secret);
  return s && s.v === 1 && typeof s.at === 'string' ? s : null;
}

function pageSize(c: Ctx): number {
  const n = Number(c.req.query('page_size') ?? 25);
  return Number.isFinite(n) ? n : 25;
}

function fail(c: Ctx, status: 400 | 401 | 403 | 404 | 413 | 429 | 500 | 502 | 503, error: StErrorCode, message: string) {
  return c.json({ error, message } satisfies StError, status);
}

function pinterestFailure(c: Ctx, err: PinterestApiError) {
  if (err.rateLimit?.remaining !== null && err.rateLimit?.remaining !== undefined) {
    c.header('X-ST-Ratelimit-Remaining', String(err.rateLimit.remaining));
  }
  if (err.status === 401) return fail(c, 401, 'session_expired', 'Pinterest no longer accepts this connection. Connect again.');
  if (err.isPinnerDataDenied) {
    return fail(
      c,
      403,
      'access_denied',
      'Pinterest has not yet approved this app to read boards and Pins for this account type. Business accounts work; personal accounts need Pinterest’s approval.',
    );
  }
  if (err.status === 403) return fail(c, 403, 'access_denied', `Pinterest refused this request: ${err.message}`);
  if (err.status === 404) return fail(c, 404, 'not_found', 'Pinterest could not find that board or Pin.');
  if (err.status === 429) return fail(c, 429, 'rate_limited', 'Pinterest’s daily limit for this app has been reached. Try again later.');
  if (err.status === 400) return fail(c, 400, 'bad_request', `Pinterest rejected the request: ${err.message}`);
  console.error('[api] Pinterest error:', err.status, err.code, err.message);
  return fail(c, 502, 'pinterest_error', 'Pinterest had a problem with this request. Try again in a moment.');
}

// ---------- validation ----------

type Checked<T> = { ok: true; value: T } | { ok: false; message: string };

export function validateCreatePin(raw: unknown): Checked<StCreatePin> {
  const b = (raw ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const boardId = str(b.boardId);
  const title = str(b.title);
  const description = str(b.description);
  const altText = str(b.altText);
  const link = str(b.link);
  const image = (b.image ?? {}) as Record<string, unknown>;
  const contentType = image.contentType;
  const data = typeof image.data === 'string' ? image.data.replace(/\s+/g, '') : '';

  if (!/^\d{1,40}$/.test(boardId)) return { ok: false, message: 'Choose a board for the Pin.' };
  if (!title) return { ok: false, message: 'Give the Pin a title.' };
  if (title.length > PIN_LIMITS.title) return { ok: false, message: `Keep the title under ${PIN_LIMITS.title} characters.` };
  if (description.length > PIN_LIMITS.description) {
    return { ok: false, message: `Keep the description under ${PIN_LIMITS.description} characters.` };
  }
  if (!altText) return { ok: false, message: 'Add alt text describing the image.' };
  if (altText.length > PIN_LIMITS.altText) return { ok: false, message: `Keep the alt text under ${PIN_LIMITS.altText} characters.` };
  if (link) {
    if (link.length > PIN_LIMITS.link || !/^https?:\/\/[^\s]+$/i.test(link)) return { ok: false, message: 'The link must be a full web address.' };
  }
  if (contentType !== 'image/png' && contentType !== 'image/jpeg') return { ok: false, message: 'The image must be PNG or JPEG.' };
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { ok: false, message: 'The image data is not valid base64.' };
  if (Math.floor((data.length * 3) / 4) > PIN_LIMITS.imageBytes) return { ok: false, message: 'That image is too large. Keep it under 10 MB.' };
  const looksPng = data.startsWith('iVBORw0KGgo');
  const looksJpeg = data.startsWith('/9j/');
  if ((contentType === 'image/png' && !looksPng) || (contentType === 'image/jpeg' && !looksJpeg)) {
    return { ok: false, message: 'The image data does not match its type.' };
  }

  return {
    ok: true,
    value: { boardId, title, description, altText, link: link || null, image: { contentType, data } },
  };
}

// ---------- URL helpers ----------

function stripHash(url: string): string {
  const i = url.indexOf('#');
  return i === -1 ? url : url.slice(0, i);
}

/** Put values in the URL fragment: browsers never send the fragment to any server. */
export function withFragment(url: string, params: Record<string, string>): string {
  return `${stripHash(url)}#${new URLSearchParams(params).toString()}`;
}

function messagePage(message: string, appUrl: string): string {
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Taste</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f3ee;color:#1d1b18}main{max-width:32rem;padding:24px}a{color:inherit}</style></head>
<body><main><h1>Taste</h1><p>${esc(message)}</p><p><a href="${esc(appUrl)}">Back to Taste</a></p></main></body></html>`;
}
