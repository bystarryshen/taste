// Where the Taste API lives. Empty means "same origin" (the local server).
// The GitHub Pages build sets VITE_API_BASE in .env.pages once the API is hosted.
export const API_BASE: string = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '');

/** Base path of the app, e.g. /app/ */
export const APP_BASE: string = import.meta.env.BASE_URL;

/** The website (landing, privacy, terms) sits one level up from the app. */
export const SITE_BASE: string = APP_BASE.replace(/app\/$/, '');

export const asset = (path: string) => `${APP_BASE}${path.replace(/^\//, '')}`;

/** While the Pinterest app is on Trial access, Pins are visible only to their creator (PRD 6.4). Set VITE_PINTEREST_TRIAL=false after Standard access. */
export const PINTEREST_TRIAL: boolean = (import.meta.env.VITE_PINTEREST_TRIAL ?? 'true') !== 'false';

export const APP_VERSION: string = __APP_VERSION__;
