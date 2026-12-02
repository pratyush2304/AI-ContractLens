import fs from 'node:fs';
import path from 'node:path';

function resolveLocalStorePath(): string {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return '/tmp/contractlens-store.json';
  }
  return path.resolve(process.cwd(), '.data', 'contractlens-store.json');
}

export function loadStoreSnapshot<T>(): T | null {
  try {
    const filePath = resolveLocalStorePath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveStoreSnapshot(data: unknown): void {
  try {
    const filePath = resolveLocalStorePath();
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Ignore read-only filesystem errors in restricted runtimes
  }
}
