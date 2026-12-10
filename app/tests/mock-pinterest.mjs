// A tiny stand-in for Pinterest, for end-to-end testing of live mode on this Mac only.
// It implements just the calls Taste makes, with the same paths and shapes as Pinterest API v5.
//   node tests/mock-pinterest.mjs            (listens on http://localhost:8799)
// Then run the app server against it, with PINTEREST_API_BASE=http://localhost:8799/v5,
// PINTEREST_AUTHORIZE_URL=http://localhost:8799/oauth/, any placeholder app ID and secret, and a session secret.
// The exact command is in the project's developer notes ("Testing live mode without Pinterest").
// Extra switches for error testing: MOCK_FAIL=denied (403 PINNER_DATA_ACCESS_DENIED on reads), MOCK_FAIL=rate (429).

import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_PORT || 8799);
const FAIL = process.env.MOCK_FAIL || '';
const boards = [
  { id: '1001', name: 'Rooms with good light', description: '', privacy: 'PUBLIC', pin_count: 12, media: { image_cover_url: null, pin_thumbnail_urls: [] } },
  { id: '1002', name: 'Secret moodboard', description: '', privacy: 'SECRET', pin_count: 3, media: null },
];
const pins = new Map(); // boardId -> pins[]
const log = [];

const json = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', 'x-ratelimit-remaining': '987', ...headers });
  res.end(JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => resolve(data));
  });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const auth = req.headers.authorization || '';
  log.push(`${req.method} ${url.pathname}`);
  console.log(`[mock-pinterest] ${req.method} ${url.pathname}${url.search ? ' ' + url.search.slice(0, 80) : ''}`);

  // OAuth consent screen: approve straight away and send the user back with a code.
  if (req.method === 'GET' && url.pathname === '/oauth/') {
    const back = new URL(url.searchParams.get('redirect_uri'));
    back.searchParams.set('code', 'mock-code-123');
    back.searchParams.set('state', url.searchParams.get('state') || '');
    res.writeHead(302, { location: back.toString() });
    return res.end();
  }
  if (req.method === 'POST' && url.pathname === '/v5/oauth/token') {
    if (!auth.startsWith('Basic ')) return json(res, 401, { code: 1, message: 'Client authentication failed.' });
    const form = new URLSearchParams(await readBody(req));
    if (form.get('grant_type') === 'authorization_code' && form.get('code') !== 'mock-code-123') return json(res, 400, { code: 1, message: 'Invalid code.' });
    return json(res, 200, { access_token: 'pina_mockaccess', refresh_token: 'pinr_mockrefresh', token_type: 'bearer', expires_in: 2592000, refresh_token_expires_in: 5184000, scope: 'user_accounts:read boards:read boards:write pins:read pins:write' });
  }
  if (req.method === 'POST' && url.pathname === '/v5/oauth/token/revoke') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('null');
  }
  if (auth !== 'Bearer pina_mockaccess') return json(res, 401, { code: 2, message: 'Authentication failed.' });
  if (FAIL === 'rate') return json(res, 429, { code: 8, message: 'Rate limit exceeded.' });
  if (FAIL === 'denied' && req.method === 'GET' && url.pathname !== '/v5/user_account') return json(res, 403, { code: 403, message: 'PINNER_DATA_ACCESS_DENIED' });

  if (req.method === 'GET' && url.pathname === '/v5/user_account') return json(res, 200, { username: 'starry.mock', account_type: 'BUSINESS', profile_image: null, board_count: boards.length, pin_count: 0 });
  if (req.method === 'GET' && url.pathname === '/v5/boards') return json(res, 200, { items: boards, bookmark: null });
  if (req.method === 'POST' && url.pathname === '/v5/boards') {
    const body = JSON.parse(await readBody(req));
    const board = { id: String(2000 + boards.length), name: body.name, description: body.description, privacy: body.privacy, pin_count: 0, media: null };
    boards.push(board);
    return json(res, 201, board);
  }
  const m = /^\/v5\/boards\/(\d+)\/pins$/.exec(url.pathname);
  if (req.method === 'GET' && m) return json(res, 200, { items: pins.get(m[1]) || [], bookmark: null });
  if (req.method === 'POST' && url.pathname === '/v5/pins') {
    const body = JSON.parse(await readBody(req));
    const ok = body.media_source?.source_type === 'image_base64' && ['image/png', 'image/jpeg'].includes(body.media_source.content_type) && body.board_id;
    if (!ok) return json(res, 400, { code: 1, message: 'Invalid media_source or board_id.' });
    const id = String(Date.now());
    const dataUrl = `data:${body.media_source.content_type};base64,${body.media_source.data}`;
    const pin = { id, title: body.title, description: body.description, alt_text: body.alt_text, link: body.link ?? null, board_id: body.board_id, created_at: new Date().toISOString(), media: { media_type: 'image', images: { '600x': { url: dataUrl, width: 600, height: 900 }, '1200x': { url: dataUrl, width: 1000, height: 1500 } } } };
    pins.set(body.board_id, [pin, ...(pins.get(body.board_id) || [])]);
    console.log(`[mock-pinterest] created Pin ${id} on board ${body.board_id}: "${body.title}" (${Math.round(body.media_source.data.length * 0.75 / 1024)} KB ${body.media_source.content_type})`);
    return json(res, 201, pin);
  }
  json(res, 404, { code: 404, message: 'Not found in mock.' });
}).listen(PORT, '127.0.0.1', () => console.log(`[mock-pinterest] listening on http://localhost:${PORT}${FAIL ? ` (MOCK_FAIL=${FAIL})` : ''}`));
