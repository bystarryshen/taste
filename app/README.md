# Taste

A daily eye test for design taste. Pick the stronger of two layouts, see exactly why, then make taste studies of the things you love and publish them to your own Pinterest boards.

- Website: https://taste.starryshen.com/
- App: https://taste.starryshen.com/app/
- Privacy: https://taste.starryshen.com/privacy/
- Terms: https://taste.starryshen.com/terms/

## How it uses Pinterest

Taste uses the Pinterest API v5 only for the signed-in user's own account:

| What | Endpoint | Scope |
|---|---|---|
| Show who is connected | `GET /v5/user_account` | `user_accounts:read` |
| Choose a board to publish to | `GET /v5/boards` | `boards:read` |
| Create the "Taste Studies" board if it doesn't exist | `POST /v5/boards` | `boards:write` |
| Show the studies you've published | `GET /v5/boards/{board_id}/pins` | `boards:read`, `pins:read` |
| Publish a taste study as a Pin | `POST /v5/pins` (`image_base64`) | `boards:read`, `boards:write`, `pins:read`, `pins:write` |

- Pins are made only from the user's own image and notes, rendered in the app. Taste never uses Pinterest images to make new content.
- Nothing from Pinterest is stored. Boards and Pins are fetched when a screen shows them and kept in memory only.
- Pinterest data is never used to train or improve AI models.
- Sign-in is OAuth 2.0 (authorization code). The client secret stays on the server. The browser holds only an encrypted session that it can't read.

## Run it locally

Needs Node.js 20+ and pnpm.

```bash
./run.sh
```

This opens the website at http://localhost:8787/ and the app at http://localhost:8787/app/. Without Pinterest keys, the app runs in demo mode. To connect Pinterest locally, copy `app/.env.example` to `app/.env` and fill it in.

## Layout

- `site/`: the static website (landing, privacy, terms).
- `app/web/`: the web app (React + Vite).
- `app/server/`: the API (Hono). It runs on Node locally (`server/node.ts`) and on Cloudflare Workers (`server/worker.ts`).
- `app/shared/`: types used by both.
- `app/tests/`: server tests against a mocked Pinterest API (`pnpm test`).

Fonts: Optician Sans and Instrument Sans/Serif, under the SIL Open Font License (licence files sit next to the fonts).
