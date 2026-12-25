/**
 * One pass through the finished program with a document that holds no private text.
 * PACKAGED=<path to the program> tests an installed or packaged build. Runs on Windows and Linux.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OUT, ROOT, drafts, launch, menu, ready } from './lib.mjs';

let failed = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`}`); };
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
mkdirSync(OUT, { recursive: true });
// A folder with a space and Urdu letters, as people really have.
const dir = join(mkdtempSync(join(tmpdir(), 'ipm-')), 'میری فائلاں test');
mkdirSync(dir, { recursive: true });
const original = join(dir, 'نمونہ.inp'), copy = join(dir, 'نمونہ نواں.inp'), pdf = join(OUT, 'smoke.pdf');
copyFileSync(join(ROOT, 'tests/fixtures/made.inp'), original);
const before = hash(original);

let { app, page, errors } = await launch(dir, [original]);
await ready(page);
console.log(await app.evaluate(({ app: a }) => `${a.getName()} ${a.getVersion()} on ${process.platform} ${process.getSystemVersion()}, packaged: ${a.isPackaged}`));
const look = () => page.evaluate(() => { const e = window.pageEditor; return [e.view.state.doc.childCount, e.pager.layout.pages.length, e.view.state.doc.child(0).textContent]; });
const first = await look();
eq('opens the document from a folder with Urdu letters', [first[0], first[2]], [150, 'حصہ 1 صفحے 1--7']);
const fonts = await page.evaluate(() => [...document.fonts].filter(f => /^(u|strut)/.test(f.family) && f.status !== 'loaded').map(f => f.family));
eq('all bundled fonts load', fonts, []);
await page.screenshot({ path: join(OUT, 'smoke-window.png') });
if (process.platform === 'win32') {
  await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setAlwaysOnTop(true); w.maximize(); w.focus(); });
  await page.waitForTimeout(1500);
  const shot = join(OUT, 'smoke-screen.png').replaceAll("'", "''");
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${shot}')`]);
}
await page.evaluate(() => { const v = window.pageEditor.view; v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near(v.state.doc.resolve(1)))); v.focus(); });
await page.keyboard.type('nya ');
eq('phonetic keyboard types Urdu', (await look())[2], 'نیا حصہ 1 صفحے 1--7');
await page.keyboard.press('Control+z'); await page.keyboard.press('Control+y'); await page.waitForTimeout(150);
eq('undo and redo', (await look())[2], 'نیا حصہ 1 صفحے 1--7');
await app.evaluate(({ dialog }, [a, b]) => { let n = 0; globalThis.asked = []; dialog.showSaveDialog = async () => ({ canceled: false, filePath: n++ ? b : a }); dialog.showMessageBox = async (...x) => { globalThis.asked.push(x.at(-1).message); return { response: 0 }; }; }, [original, copy]);
await menu(app, 'save');
await page.waitForFunction(() => document.querySelector('[data-testid=state]').textContent === 'Saved', null, { timeout: 15000 });
eq('the original is protected', [hash(original) === before, await app.evaluate(() => globalThis.asked.length)], [true, 1]);
eq('the edited copy is saved', existsSync(copy), true);
await page.keyboard.type('T'); await page.waitForTimeout(150); await menu(app, 'save');
await page.waitForFunction(() => document.querySelector('[data-testid=state]').textContent === 'Saved', null, { timeout: 15000 });
eq('saving again replaces the file and keeps a backup', readdirSync(join(dir, 'data', 'backups')).length, 1);
await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); }, pdf);
await menu(app, 'pdf'); await page.waitForSelector('.notice.good:has-text("Exported")', { timeout: 40000 });
eq('PDF has every page', (readFileSync(pdf).toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length, first[1]);
const [poems] = await Promise.all([app.waitForEvent('window'), menu(app, 'poetry')]);
await poems.waitForSelector('.half', { timeout: 20000 });
eq('the poetry window opens with all surahs and the drafts', [await poems.locator('.surah').count(), (await poems.locator('[data-testid=total]').innerText()).startsWith(`${drafts().ayahs.toLocaleString('en')} of 6,236`)], [114, true]);
await poems.locator('.half').first().click(); await poems.keyboard.press('Home'); await poems.keyboard.type('rb '); await poems.waitForTimeout(1300);
await poems.screenshot({ path: join(OUT, 'smoke-poetry.png') });
eq('no errors in the window', errors, []);
await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});

({ app, page, errors } = await launch(dir, [copy], 'data2'));
await ready(page);
const [again] = await Promise.all([app.waitForEvent('window'), menu(app, 'poetry')]);
await again.waitForSelector('.half');
eq('a new collection starts clean', (await again.locator('.half').first().inputValue()).startsWith('رب '), false);
eq('the saved .inp reopens with the edits', await look(), [150, first[1], 'نیا ٹحصہ 1 صفحے 1--7']);
await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
