// Types shared by the Taste server and the web app.
// These are the app's own trimmed shapes, not raw Pinterest objects: the server
// passes through only the fields the UI shows, and nothing here is stored.

export type PinterestEnv = 'production' | 'sandbox';

export interface StStatus {
  /** "ready" when the server has Pinterest app credentials; otherwise only demo mode works. */
  pinterest: 'ready' | 'not_configured';
  env: PinterestEnv;
  scopes: string[];
}

export interface StUser {
  username: string;
  profileImage: string | null;
  accountType: string | null;
  boardCount: number | null;
  pinCount: number | null;
}

export interface StImage {
  url: string;
  width: number | null;
  height: number | null;
}

export interface StBoard {
  id: string;
  name: string;
  description: string;
  privacy: string | null;
  pinCount: number | null;
  // No cover images or Pin thumbnails (D19): those are other people's Pins, and the picker shows names only.
}

export interface StPin {
  id: string;
  title: string;
  description: string;
  altText: string;
  link: string | null;
  boardId: string | null;
  dominantColor: string | null;
  createdAt: string | null;
  /** Largest image Pinterest returned (1200x, then 600x, 400x300, 150x150). */
  image: StImage | null;
  /** Small image for grids (400x300 or 600x when present). */
  thumb: StImage | null;
}

export interface StPage<T> {
  items: T[];
  bookmark: string | null;
}

export type StImageType = 'image/png' | 'image/jpeg';

export interface StCreatePin {
  boardId: string;
  title: string;
  description: string;
  altText: string;
  link?: string | null;
  /** The user's own study, rendered in the app. Base64 without a data: prefix. */
  image: { contentType: StImageType; data: string };
}

export type StErrorCode =
  | 'not_signed_in'
  | 'session_expired'
  | 'not_configured'
  | 'bad_request'
  | 'access_denied'
  | 'rate_limited'
  | 'not_found'
  | 'pinterest_error'
  | 'server_error';

export interface StError {
  error: StErrorCode;
  message: string;
}

/** Field limits from Pinterest's PinCreate schema (API v5). */
export const PIN_LIMITS = {
  title: 100,
  description: 800,
  altText: 500,
  link: 2048,
  /** Our own cap on the decoded image, to keep uploads quick. */
  imageBytes: 10 * 1024 * 1024,
} as const;

/** OAuth scopes the app asks for. Creating a Pin needs boards:read, boards:write, pins:read and pins:write. */
export const PINTEREST_SCOPES = [
  'user_accounts:read',
  'boards:read',
  'boards:write',
  'pins:read',
  'pins:write',
] as const;
