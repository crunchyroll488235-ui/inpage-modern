/** File safety: atomic writes, dated backups, crash recovery. */
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, open, readFile, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';

export const samePath = (a: string, b: string): boolean => {
  const x = resolve(a), y = resolve(b);
  return process.platform === 'win32' || process.platform === 'darwin' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** Writes to a temporary file beside the target, flushes it, then renames, so a crash cannot leave half a document. */
export async function writeSafely(path: string, data: Uint8Array | string): Promise<void> {
  const temp = join(dirname(path), `.${basename(path)}.${randomUUID().slice(0, 8)}.tmp`);
  try {
    const f = await open(temp, 'wx');
    try { await f.writeFile(data); await f.sync(); } finally { await f.close(); }
    await rename(temp, path);
  } catch (e) {
    await rm(temp, { force: true });
    throw e;
  }
}

const KEEP = 20;
/** Copies the file that is about to be replaced into the backup folder. Returns the backup path, or null if there was nothing to back up. */
export async function backup(path: string, folder: string): Promise<string | null> {
  try { await stat(path); } catch { return null; }
  const key = createHash('sha1').update(resolve(path)).digest('hex').slice(0, 8), ext = extname(path), stem = `${basename(path, ext)}.${key}`;
  await mkdir(folder, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-'), target = join(folder, `${stem}.${stamp}${ext}`);
  await copyFile(path, target);
  const old = (await readdir(folder)).filter(f => f.startsWith(`${stem}.`)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - KEEP))) await rm(join(folder, f), { force: true });
  return target;
}

export interface RecoveryRecord { id: string; name: string; path: string | null; original: string | null; savedAt: string; document: string }
export const recoveryFile = (folder: string, id: string): string => join(folder, `${id}.json`);
export async function writeRecovery(folder: string, r: RecoveryRecord): Promise<void> {
  await mkdir(folder, { recursive: true });
  await writeSafely(recoveryFile(folder, r.id), JSON.stringify(r));
}
export async function readRecovery(folder: string): Promise<RecoveryRecord[]> {
  let names: string[] = [];
  try { names = await readdir(folder); } catch { return []; }
  const out: RecoveryRecord[] = [];
  for (const n of names.filter(x => x.endsWith('.json'))) {
    try {
      const r = JSON.parse(await readFile(join(folder, n), 'utf8')) as RecoveryRecord;
      if (typeof r.document === 'string' && typeof r.id === 'string') out.push(r);
    } catch { /* A damaged recovery file is left on disk but not offered. */ }
  }
  return out;
}
