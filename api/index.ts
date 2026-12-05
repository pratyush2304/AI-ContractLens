import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../server/src/index.js';

let cachedApp: ReturnType<typeof createApp> | null = null;

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedApp) {
      cachedApp = createApp();
    }
    return cachedApp(req, res);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'Server configuration error. Verify environment variables in Vercel Project Settings.';
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  }
}
