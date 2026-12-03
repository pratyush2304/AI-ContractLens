import fs from 'node:fs';
import path from 'node:path';

function resolveLocalStorePath(fileName = 'contractlens-store.json'): string {
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join('/tmp', fileName);
  }
  return path.resolve(process.cwd(), '.data', fileName);
}

export function loadStoreSnapshot<T>(fileName = 'contractlens-store.json'): T | null {
  try {
    const filePath = resolveLocalStorePath(fileName);
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function saveStoreSnapshot(data: unknown, fileName = 'contractlens-store.json'): void {
  try {
    const filePath = resolveLocalStorePath(fileName);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Ignore read-only filesystem errors in restricted runtimes
  }
}
