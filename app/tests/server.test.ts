// Server tests against a mocked Pinterest API. They check the exact requests Taste
// sends (URLs, auth headers, bodies) and how it handles Pinterest's answers.
// They do NOT talk to the real Pinterest API; that needs approved app credentials.

import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, sessionFromTokens, validateCreatePin, type Session } from '../server/app';
import { loadConfig, type Config } from '../server/config';
import { seal, unseal, sign, verify } from '../server/crypto';
import { setFetch } from '../server/pinterest';

const SECRET = 'test-secret-test-secret-test-secret';
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface Call { url: string; method: string; headers: Record<string, string>; body: string | undefined }
let calls: Call[] = [];
let responder: (call: Call) => { status?: number; json?: unknown; headers?: Record<string, string> } = () => ({ json: {} });

function cfg(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    PINTEREST_APP_ID: 'app123',
    PINTEREST_APP_SECRET: 'shh',
    PINTEREST_REDIRECT_URI: 'http://localhost:8787/api/auth/callback',
    SESSION_SECRET: SECRET,
    APP_ORIGINS: 'http://localhost:8787,https://taste.starryshen.com',
    APP_URL: 'http://localhost:8787/app/',
    ...overrides,
  });
}

function makeApp(config = cfg()) {
  return createApp(() => config);
}

async function sessionToken(partial: Partial<Session> = {}): Promise<string> {
  const s: Session = { v: 1, at: 'pina_live', rt: 'pinr_refresh', ate: Date.now() + 3600_000, rte: Date.now() + 86400_000, sc: 'boards:read', ...partial };
  return seal(s, SECRET);
}

beforeEach(() => {
  calls = [];
  responder = () => ({ json: {} });
  setFetch(async (url, init) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const call = { url, method: init?.method ?? 'GET', headers, body: init?.body as string | undefined };
    calls.push(call);
    const r = responder(call);
    return new Response(r.json === undefined ? '' : JSON.stringify(r.json), {
      status: r.status ?? 200,
      headers: { 'content-type': 'application/json', ...(r.headers ?? {}) },
    });
  });
});
afterEach(() => setFetch(null));

test('seal/unseal round-trips and rejects tampering or another secret', async () => {
  const token = await seal({ a: 1 }, SECRET);
  assert.deepEqual(await unseal(token, SECRET), { a: 1 });
  assert.equal(await unseal(token, 'other-secret'), null);
  const flipped = token.slice(0, -2) + (token.endsWith('A') ? 'B' : 'A') + token.slice(-1);
  assert.equal(await unseal(flipped, SECRET), null);
});

test('sign/verify detects changes', async () => {
  const t = await sign({ n: 'abc' }, SECRET);
  assert.deepEqual(await verify(t, SECRET), { n: 'abc' });
  assert.equal(await verify(t.replace(/^./, 'x'), SECRET), null);
});

test('status reports not_configured without keys, ready with keys', async () => {
  const off = await makeApp(loadConfig({})).request('/api/status');
  assert.equal((await off.json()).pinterest, 'not_configured');
  assert.equal(off.headers.get('cache-control'), 'no-store');
  const on = await makeApp().request('/api/status');
  const body = await on.json();
  assert.equal(body.pinterest, 'ready');
  assert.deepEqual(body.scopes, ['user_accounts:read', 'boards:read', 'boards:write', 'pins:read', 'pins:write']);
});

test('auth/start redirects to Pinterest with the right parameters', async () => {
  const res = await makeApp().request('/api/auth/start?nonce=nonce12345&return_to=' + encodeURIComponent('https://taste.starryshen.com/app/#/boards'));
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get('location')!);
  assert.equal(loc.origin + loc.pathname, 'https://www.pinterest.com/oauth/');
  assert.equal(loc.searchParams.get('client_id'), 'app123');
  assert.equal(loc.searchParams.get('redirect_uri'), 'http://localhost:8787/api/auth/callback');
  assert.equal(loc.searchParams.get('response_type'), 'code');
  assert.equal(loc.searchParams.get('scope'), 'user_accounts:read,boards:read,boards:write,pins:read,pins:write');
  const state = await verify<{ n: string; r: string }>(loc.searchParams.get('state')!, SECRET);
  assert.equal(state?.n, 'nonce12345');
  assert.equal(state?.r, 'https://taste.starryshen.com/app/');
});

test('auth/start ignores return addresses on other sites', async () => {
  const res = await makeApp().request('/api/auth/start?nonce=nonce12345&return_to=' + encodeURIComponent('https://evil.example/'));
  const state = await verify<{ r: string }>(new URL(res.headers.get('location')!).searchParams.get('state')!, SECRET);
  assert.equal(state?.r, 'http://localhost:8787/app/');
});

test('callback exchanges the code with Basic auth and hands the sealed session back in the fragment', async () => {
  responder = () => ({ json: { access_token: 'pina_abc', refresh_token: 'pinr_def', token_type: 'bearer', expires_in: 2592000, refresh_token_expires_in: 5184000, scope: 'boards:read pins:write' } });
  const state = await sign({ n: 'nonce12345', r: 'http://localhost:8787/app/', x: Date.now() + 60_000 }, SECRET);
  const res = await makeApp().request(`/api/auth/callback?code=CODE1&state=${encodeURIComponent(state)}`);
  assert.equal(res.status, 302);

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.equal(call.url, 'https://api.pinterest.com/v5/oauth/token');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['authorization'], 'Basic ' + btoa('app123:shh'));
  assert.equal(call.headers['content-type'], 'application/x-www-form-urlencoded');
  const form = new URLSearchParams(call.body);
  assert.equal(form.get('grant_type'), 'authorization_code');
  assert.equal(form.get('code'), 'CODE1');
  assert.equal(form.get('redirect_uri'), 'http://localhost:8787/api/auth/callback');

  const loc = res.headers.get('location')!;
  assert.ok(loc.startsWith('http://localhost:8787/app/#'));
  const frag = new URLSearchParams(loc.split('#')[1]);
  assert.equal(frag.get('st_nonce'), 'nonce12345');
  const session = await unseal<Session>(frag.get('st_session')!, SECRET);
  assert.equal(session?.at, 'pina_abc');
  assert.equal(session?.rt, 'pinr_def');
  assert.ok(!loc.includes('pina_abc'), 'raw token must not appear in the URL');
});

test('callback sends the user back with an error when they decline', async () => {
  const state = await sign({ n: 'nonce12345', r: 'http://localhost:8787/app/', x: Date.now() + 60_000 }, SECRET);
  const res = await makeApp().request(`/api/auth/callback?error=access_denied&state=${encodeURIComponent(state)}`);
  assert.match(res.headers.get('location')!, /#st_error=denied&st_nonce=nonce12345$/);
  assert.equal(calls.length, 0);
});

test('callback rejects a forged state', async () => {
  const res = await makeApp().request('/api/auth/callback?code=x&state=forged.state');
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test('reading needs a session', async () => {
  const res = await makeApp().request('/api/boards');
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'not_signed_in');
});

test('boards are read from Pinterest with the bearer token and trimmed', async () => {
  responder = () => ({
    json: { items: [{ id: '111', name: 'Quiet rooms', description: 'd', privacy: 'PUBLIC', pin_count: 4, media: { image_cover_url: 'https://i.pinimg.com/c.jpg', pin_thumbnail_urls: ['https://i.pinimg.com/t.jpg'] }, owner: { username: 'x' } }], bookmark: 'B2' },
    headers: { 'x-ratelimit-remaining': '998' },
  });
  const res = await makeApp().request('/api/boards?bookmark=B1', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, 'https://api.pinterest.com/v5/boards?bookmark=B1&page_size=25');
  assert.equal(calls[0].headers['authorization'], 'Bearer pina_live');
  assert.equal(res.headers.get('x-st-ratelimit-remaining'), '998');
  assert.deepEqual(await res.json(), {
    // D19: board covers and Pin thumbnails are dropped, even though Pinterest sends them.
    items: [{ id: '111', name: 'Quiet rooms', description: 'd', privacy: 'PUBLIC', pinCount: 4 }],
    bookmark: 'B2',
  });
});

test('board pins are read and mapped to the largest image', async () => {
  responder = () => ({
    json: { items: [{ id: '9', title: 'T', media: { media_type: 'image', images: { '150x150': { url: 's', width: 150, height: 150 }, '600x': { url: 'm', width: 600, height: 900 }, '1200x': { url: 'l', width: 1200, height: 1800 } } } }], bookmark: null },
  });
  const res = await makeApp().request('/api/boards/123/pins', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(calls[0].url, 'https://api.pinterest.com/v5/boards/123/pins?page_size=25');
  const body = await res.json();
  assert.equal(body.items[0].image.url, 'l');
  assert.equal(body.items[0].thumb.url, 'm');
});

test('create Pin posts the study as image_base64', async () => {
  responder = () => ({ status: 201, json: { id: '555', title: 'Study 01', board_id: '123', media: { images: {} } } });
  const res = await makeApp().request('/api/pins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await sessionToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId: '123', title: 'Study 01', description: 'My palette study', altText: 'Three colour swatches', link: 'https://taste.starryshen.com/', image: { contentType: 'image/png', data: PNG_B64 } }),
  });
  assert.equal(res.status, 201);
  assert.equal(calls[0].url, 'https://api.pinterest.com/v5/pins');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].body!), {
    board_id: '123',
    title: 'Study 01',
    description: 'My palette study',
    alt_text: 'Three colour swatches',
    link: 'https://taste.starryshen.com/',
    media_source: { source_type: 'image_base64', content_type: 'image/png', data: PNG_B64 },
  });
  assert.equal((await res.json()).id, '555');
});

test('create board posts name, description and privacy', async () => {
  responder = () => ({ status: 201, json: { id: '777', name: 'Taste Studies', privacy: 'PUBLIC' } });
  const res = await makeApp().request('/api/boards', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await sessionToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Taste Studies', description: 'My taste studies, made in Taste.' }),
  });
  assert.equal(res.status, 201);
  assert.equal(calls[0].url, 'https://api.pinterest.com/v5/boards');
  assert.deepEqual(JSON.parse(calls[0].body!), { name: 'Taste Studies', description: 'My taste studies, made in Taste.', privacy: 'PUBLIC' });
  assert.equal((await res.json()).id, '777');
});

test('create Pin validates input before calling Pinterest', async () => {
  const res = await makeApp().request('/api/pins', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await sessionToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ boardId: '123', title: '', altText: 'a', image: { contentType: 'image/png', data: PNG_B64 } }),
  });
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
  assert.equal(validateCreatePin({ boardId: '1', title: 't', altText: 'a', image: { contentType: 'image/jpeg', data: PNG_B64 } }).ok, false);
  assert.equal(validateCreatePin({ boardId: '1', title: 'x'.repeat(101), altText: 'a', image: { contentType: 'image/png', data: PNG_B64 } }).ok, false);
});

test('an expired access token is refreshed and the new session returned in a header', async () => {
  responder = (call) =>
    call.url.endsWith('/oauth/token')
      ? { json: { access_token: 'pina_new', refresh_token: 'pinr_new', expires_in: 2592000, refresh_token_expires_at: Math.floor(Date.now() / 1000) + 5184000, scope: 's' } }
      : { json: { username: 'starry', account_type: 'BUSINESS' } };
  const res = await makeApp().request('/api/me', { headers: { Authorization: `Bearer ${await sessionToken({ ate: Date.now() - 1000 })}` } });
  assert.equal(res.status, 200);
  assert.equal(calls[0].url, 'https://api.pinterest.com/v5/oauth/token');
  const form = new URLSearchParams(calls[0].body);
  assert.equal(form.get('grant_type'), 'refresh_token');
  assert.equal(form.get('refresh_token'), 'pinr_refresh');
  assert.equal(calls[1].headers['authorization'], 'Bearer pina_new');
  const fresh = await unseal<Session>(res.headers.get('x-st-session')!, SECRET);
  assert.equal(fresh?.at, 'pina_new');
  assert.equal((await res.json()).username, 'starry');
});

test('there is no route for listing all of the user\'s Pins (D21)', async () => {
  const res = await makeApp().request('/api/pins', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(res.status, 404);
  assert.equal(calls.length, 0);
});

test('PINNER_DATA_ACCESS_DENIED becomes a clear access_denied error', async () => {
  responder = () => ({ status: 403, json: { code: 403, message: 'PINNER_DATA_ACCESS_DENIED' } });
  const res = await makeApp().request('/api/boards', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(res.status, 403);
  const body = await res.json();
  assert.equal(body.error, 'access_denied');
  assert.match(body.message, /Business accounts work/);
});

test('rate limiting is reported as rate_limited', async () => {
  responder = () => ({ status: 429, json: { code: 8, message: 'Too many requests' } });
  const res = await makeApp().request('/api/boards', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).error, 'rate_limited');
});

test('a network failure reaching Pinterest is a clear 502, not a server error', async () => {
  setFetch(async () => {
    throw new TypeError('fetch failed');
  });
  const res = await makeApp().request('/api/boards', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, 'pinterest_error');
});

test('sandbox mode uses the sandbox host', async () => {
  const app = makeApp(cfg({ PINTEREST_ENV: 'sandbox' }));
  responder = () => ({ json: { items: [], bookmark: null } });
  await app.request('/api/boards', { headers: { Authorization: `Bearer ${await sessionToken()}` } });
  assert.ok(calls[0].url.startsWith('https://api-sandbox.pinterest.com/v5/boards'));
});

test('CORS allows the app origins only', async () => {
  const ok = await makeApp().request('/api/status', { headers: { Origin: 'https://taste.starryshen.com' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://taste.starryshen.com');
  const no = await makeApp().request('/api/status', { headers: { Origin: 'https://evil.example' } });
  assert.equal(no.headers.get('access-control-allow-origin'), null);
});

test('sessionFromTokens keeps the old refresh token if Pinterest sends none', () => {
  const prev: Session = { v: 1, at: 'a', rt: 'r', ate: 0, rte: 5, sc: 's' };
  const s = sessionFromTokens({ access_token: 'b', expires_in: 10 }, 1000, prev);
  assert.equal(s.rt, 'r');
  assert.equal(s.rte, 5);
  assert.equal(s.ate, 11000);
});
