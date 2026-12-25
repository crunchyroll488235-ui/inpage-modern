import { createRequire } from 'node:module';
import { cpSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(require.resolve('playwright', { paths: [process.env.NODE_PATH ?? '/usr/lib/node_modules', '/opt/node22/lib/node_modules'] })); }
export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const SAMPLE = join(ROOT, 'tests/fixtures/private/surah-3.inp');
export const OUT = join(ROOT, 'tests/e2e/output');
export const workspace = () => { const d = mkdtempSync(join(tmpdir(), 'ipm-')); cpSync(SAMPLE, join(d, 'surah-3.inp')); return d; };
export async function launch(dir, files = [], data = 'data') {
  // PACKAGED=<path to executable> tests a packaged build instead of the source folder.
  const packaged = process.env.PACKAGED;
  const app = await pw._electron.launch({ executablePath: packaged ?? join(ROOT, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron'), args: [...(packaged ? [] : ['-r', join(ROOT, 'tests/e2e/dialogs.cjs')]), '--no-sandbox', '--disable-gpu', ...(packaged ? [] : [ROOT]), ...files], env: { ...process.env, INPAGE_MODERN_DATA: join(dir, data), NODE_OPTIONS: '' } });
  const errors = [];
  const watch = p => { p.on('pageerror', e => errors.push(`pageerror ${e.message}`)); p.on('console', m => { if (m.type() === 'error') errors.push(`console ${m.text()}`); }); };
  app.on('window', watch);
  const page = await app.firstWindow();
  watch(page);
  return { app, page, errors };
}
/** Ayahs and surahs that have drafted verse, read from the drafts themselves. */
export const drafts = () => {
  const quran = JSON.parse(readFileSync(join(ROOT, 'assets/quran/quran.json'), 'utf8')), folder = join(ROOT, 'content/poetry');
  const surahs = readdirSync(folder).filter(f => f.endsWith('.txt')).flatMap(f => [...readFileSync(join(folder, f), 'utf8').matchAll(/^surah (\d+)$/gm)].map(m => Number(m[1])));
  return { surahs: surahs.length, ayahs: surahs.reduce((n, s) => n + quran.surahs[s - 1].ayahs, 0) };
};
export const ready = async page => { await page.waitForSelector('.ProseMirror p', { timeout: 30000 }); await page.waitForFunction(() => !/Opening/.test(document.querySelector('[data-testid=state]')?.textContent ?? 'Opening'), null, { timeout: 30000 }); };
export const menu = (app, id) => app.evaluate(({ Menu, BrowserWindow }, i) => { const w = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]; w.focus(); Menu.getApplicationMenu().getMenuItemById(i).click(); }, id);
/** Paragraphs whose text runs past the left edge of the page, where it would be cut off on screen and on paper. */
export const cutOff = page => page.evaluate(() => {
  const r = document.createRange(), out = [];
  for (const p of document.querySelectorAll('.ProseMirror > p')) { r.selectNodeContents(p); if (!/^[۔٭ـ\-_=.*\s]*$/.test(p.textContent) && p.getBoundingClientRect().left - r.getBoundingClientRect().left > 1) out.push(p.textContent.slice(0, 40)); }
  return out;
});
