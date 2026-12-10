import { PINTEREST_SCOPES, type PinterestEnv } from '../shared/types';

/** Environment variables the server reads. See .env.example. */
export interface Env {
  PINTEREST_APP_ID?: string;
  PINTEREST_APP_SECRET?: string;
  PINTEREST_REDIRECT_URI?: string;
  PINTEREST_ENV?: string;
  PINTEREST_API_BASE?: string;
  /** Testing only: point sign-in at a local mock instead of www.pinterest.com. */
  PINTEREST_AUTHORIZE_URL?: string;
  SESSION_SECRET?: string;
  APP_ORIGINS?: string;
  APP_URL?: string;
}

export interface PinterestConfig {
  appId: string;
  appSecret: string;
  redirectUri: string;
  env: PinterestEnv;
  /** e.g. https://api.pinterest.com/v5 (no trailing slash) */
  apiBase: string;
  authorizeUrl: string;
  scopes: readonly string[];
}

export interface Config {
  /** null when app credentials are missing: the server then supports demo mode only. */
  pinterest: PinterestConfig | null;
  env: PinterestEnv;
  sessionSecret: string | null;
  /** Origins allowed to call the API and to receive users back after sign-in. */
  appOrigins: string[];
  /** Default place to send users after sign-in. */
  appUrl: string;
}

export const API_BASES: Record<PinterestEnv, string> = {
  production: 'https://api.pinterest.com/v5',
  sandbox: 'https://api-sandbox.pinterest.com/v5',
};

export const AUTHORIZE_URL = 'https://www.pinterest.com/oauth/';

const clean = (v: string | undefined) => (v ?? '').trim();

export function loadConfig(env: Env): Config {
  const pinterestEnv: PinterestEnv = clean(env.PINTEREST_ENV) === 'sandbox' ? 'sandbox' : 'production';
  const apiBase = (clean(env.PINTEREST_API_BASE) || API_BASES[pinterestEnv]).replace(/\/+$/, '');
  const appId = clean(env.PINTEREST_APP_ID);
  const appSecret = clean(env.PINTEREST_APP_SECRET);
  const redirectUri = clean(env.PINTEREST_REDIRECT_URI);
  const appUrl = clean(env.APP_URL) || 'http://localhost:8787/app/';
  const appOrigins = clean(env.APP_ORIGINS)
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const appUrlOrigin = safeOrigin(appUrl);
  if (appUrlOrigin && !appOrigins.includes(appUrlOrigin)) appOrigins.push(appUrlOrigin);

  return {
    pinterest:
      appId && appSecret && redirectUri
        ? {
            appId,
            appSecret,
            redirectUri,
            env: pinterestEnv,
            apiBase,
            authorizeUrl: clean(env.PINTEREST_AUTHORIZE_URL) || AUTHORIZE_URL,
            scopes: PINTEREST_SCOPES,
          }
        : null,
    env: pinterestEnv,
    sessionSecret: clean(env.SESSION_SECRET) || null,
    appOrigins,
    appUrl,
  };
}

export function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

/** True when `url` is an http(s) URL on one of the allowed origins. */
export function isAllowedReturnUrl(url: string, origins: string[]): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return origins.includes(u.origin);
  } catch {
    return false;
  }
}
