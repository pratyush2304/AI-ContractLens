import fs from 'node:fs';
import path from 'node:path';

interface RemoteKvConfig {
  url: string;
  token: string;
}

function getRemoteKvConfig(): RemoteKvConfig | null {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim();
  const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

export function isDurablePersistenceConfigured(): boolean {
  if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return true; // Persistent local .data directory
  }
  return Boolean(getRemoteKvConfig());
}

function resolveLocalStorePath(fileName = 'contractlens-store.json'): string {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join('/tmp', fileName);
  }
  return path.resolve(process.cwd(), '.data', fileName);
}

const remoteHydrationCache = new Map<string, string>();
let warnedVercelEphemeral = false;

export async function hydrateRemoteStore(fileNames: string[]): Promise<void> {
  const kv = getRemoteKvConfig();
  if (!kv) {
    if ((process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) && !warnedVercelEphemeral) {
      warnedVercelEphemeral = true;
      console.warn(
        '[ContractLens AI] Persistence warning: Running in serverless mode without UPSTASH_REDIS_REST_URL/KV_REST_API_URL. Data stored in /tmp is ephemeral across cold starts.'
      );
    }
    return;
  }

  await Promise.all(
    fileNames.map(async (fileName) => {
      if (remoteHydrationCache.has(fileName)) return;
      try {
        const res = await fetch(`${kv.url}/get/${encodeURIComponent(`contractlens:${fileName}`)}`, {
          headers: { Authorization: `Bearer ${kv.token}` },
        });
        if (!res.ok) return;
        const body = (await res.json()) as { result?: string | null };
        if (typeof body.result === 'string' && body.result.length > 0) {
          remoteHydrationCache.set(fileName, body.result);
          const localPath = resolveLocalStorePath(fileName);
          const dir = path.dirname(localPath);
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(localPath, body.result, 'utf8');
        }
      } catch {
        // Keep local snapshot if remote KV read temporarily fails
      }
    })
  );
}

export function loadStoreSnapshot<T>(fileName = 'contractlens-store.json'): T | null {
  try {
    const cached = remoteHydrationCache.get(fileName);
    if (cached) {
      return JSON.parse(cached) as T;
    }
    const filePath = resolveLocalStorePath(fileName);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveStoreSnapshot(data: unknown, fileName = 'contractlens-store.json'): void {
  const serialized = JSON.stringify(data, null, 2);
  try {
    const filePath = resolveLocalStorePath(fileName);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, serialized, 'utf8');
  } catch {
    // Ignore read-only filesystem errors in restricted runtimes
  }

  const kv = getRemoteKvConfig();
  if (kv) {
    remoteHydrationCache.set(fileName, serialized);
    void fetch(`${kv.url}/set/${encodeURIComponent(`contractlens:${fileName}`)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${kv.token}`,
        'Content-Type': 'text/plain; charset=utf-8',
      },
      body: serialized,
    }).catch(() => undefined);
  }
}
