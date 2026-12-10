// The browser side of "Connect Pinterest".
// The server hands back an encrypted session blob in the URL fragment after sign-in.
// We check it answers the nonce we sent, keep it in localStorage, and send it as a Bearer token.
// The blob holds the Pinterest tokens encrypted with a key only the server has.

import { API_BASE } from '../config';

const SESSION_KEY = 'st.session';
const NONCE_KEY = 'st.oauth.nonce';
const ROUTE_KEY = 'st.oauth.route';

function read(storage: Storage | undefined, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function write(storage: Storage | undefined, key: string, value: string | null) {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch {
    /* private mode: the session lasts for this page only */
  }
}

let memorySession: string | null = null;

export function getSession(): string | null {
  return read(globalThis.localStorage, SESSION_KEY) ?? memorySession;
}
export function setSession(value: string) {
  memorySession = value;
  write(globalThis.localStorage, SESSION_KEY, value);
}
export function clearSession() {
  memorySession = null;
  write(globalThis.localStorage, SESSION_KEY, null);
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Send the user to Pinterest (via the server) to approve the app. */
export function beginConnect(returnRoute: string) {
  const nonce = randomNonce();
  write(globalThis.sessionStorage, NONCE_KEY, nonce);
  write(globalThis.sessionStorage, ROUTE_KEY, returnRoute);
  const returnTo = `${location.origin}${location.pathname}`;
  location.assign(`${API_BASE}/api/auth/start?nonce=${encodeURIComponent(nonce)}&return_to=${encodeURIComponent(returnTo)}`);
}

export type ConnectOutcome =
  | { kind: 'none' }
  | { kind: 'connected'; route: string }
  | { kind: 'error'; reason: string; route: string };

const ERROR_TEXT: Record<string, string> = {
  denied: 'Pinterest wasn’t connected. You can connect any time from You.',
  expired: 'The connection took too long. Try connecting again.',
  token: 'Pinterest didn’t accept the sign-in. Try connecting again.',
  not_configured: 'Pinterest publishing isn’t switched on for this copy of Taste yet. Demo mode shows how it works.',
  mismatch: 'That sign-in didn’t come from this browser, so it was ignored. Try connecting again.',
};

/** Run once on load: pick up the result of a Pinterest sign-in from the URL fragment. */
export function consumeConnectResult(): ConnectOutcome {
  const hash = location.hash.replace(/^#/, '');
  if (!hash.startsWith('st_')) return { kind: 'none' };
  const params = new URLSearchParams(hash);
  const expected = read(globalThis.sessionStorage, NONCE_KEY);
  const route = read(globalThis.sessionStorage, ROUTE_KEY) || '#/';
  write(globalThis.sessionStorage, NONCE_KEY, null);
  write(globalThis.sessionStorage, ROUTE_KEY, null);
  history.replaceState(null, '', `${location.pathname}${location.search}${route}`);

  const session = params.get('st_session');
  const error = params.get('st_error');
  if (error) return { kind: 'error', reason: ERROR_TEXT[error] ?? ERROR_TEXT.token, route };
  if (!session || !expected || params.get('st_nonce') !== expected) {
    return { kind: 'error', reason: ERROR_TEXT.mismatch, route };
  }
  setSession(session);
  return { kind: 'connected', route };
}
