// Cloudflare Workers entry for the Taste API (not deployed yet).
// Deploy: see docs/DEV-NOTES.md ("Hosting the API").

import { createApp } from './app';
import { loadConfig, type Config, type Env } from './config';

const configs = new WeakMap<object, Config>();

const app = createApp((c) => {
  const env = (c.env ?? {}) as Env;
  let cfg = configs.get(env);
  if (!cfg) {
    cfg = loadConfig(env);
    configs.set(env, cfg);
  }
  return cfg;
});

export default app;
