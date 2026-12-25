/** Drives the real application. Usage: node tests/e2e/run.mjs [group …]   groups: editing saving output poetry safety */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OUT, cutOff, drafts, launch, menu, ready, workspace } from './lib.mjs';

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  → ${detail}`}`); };
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), `got ${JSON.stringify(got)?.slice(0, 300)}, wanted ${JSON.stringify(want)?.slice(0, 300)}`);
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
const settle = page => page.waitForTimeout(150);
const paraText = (page, i) => page.evaluate(n => window.pageEditor.view.state.doc.child(n).textContent, i);
const caret = (page, para, off) => page.evaluate(([p, o]) => { const e = window.pageEditor, d = e.view.state.doc; let pos = 0; for (let i = 0; i < p; i++) pos += d.child(i).nodeSize; const at = pos + 1 + (o < 0 ? d.child(p).content.size : o); e.view.dispatch(e.view.state.tr.setSelection(e.view.state.selection.constructor.near(e.view.state.doc.resolve(at)))); e.reveal(at); e.view.focus(); }, [para, off]);
const select = (page, para, a, b) => page.evaluate(([p, x, y]) => { const e = window.pageEditor, d = e.view.state.doc; let pos = 0; for (let i = 0; i < p; i++) pos += d.child(i).nodeSize; const S = e.view.state.selection.constructor; e.view.dispatch(e.view.state.tr.setSelection(S.create(d, pos + 1 + x, pos + 1 + y))); e.view.focus(); }, [para, a, b]);
const nextSave = (app, path) => app.evaluate(({ dialog }, p) => { globalThis.__asked = (globalThis.__asked ?? 0); dialog.showSaveDialog = async () => { globalThis.__asked++; return { canceled: false, filePath: p }; }; dialog.showMessageBox = async (...a) => { (globalThis.__boxes ??= []).push(a.at(-1).message); return { response: 0 }; }; }, path);
const model = page => page.evaluate(() => { const e = window.pageEditor; return { paras: e.view.state.doc.childCount, pages: e.pager.layout.pages.length, dirty: e.dirty }; });
const state = page => page.locator('[data-testid=state]').innerText();
const saved = page => page.waitForFunction(() => document.querySelector('[data-testid=state]').textContent === 'Saved', null, { timeout: 15000 });

const groups = {
  async editing() {
    const d = workspace(), { app, page, errors } = await launch(d, [join(d, 'surah-3.inp')]);
    await ready(page);
    eq('sample opens with every paragraph and page', await model(page), { paras: 1011, pages: 38, dirty: false });
    const used = await page.evaluate(() => window.pageEditor.pager.layout.pages.map(p => Math.round(p.used * 10) / 10));
    eq('page 6 ends at the manual break and the last page matches InPage', [used[5], used[37]], [545.3, 272.6]);

    await caret(page, 2, 0); await settle(page);
    await page.keyboard.type('salam');
    check('Urdu phonetic typing', (await paraText(page, 2)).startsWith('سالام'), await paraText(page, 2));
    await page.keyboard.press('Control+z'); await settle(page);
    check('undo', !(await paraText(page, 2)).startsWith('سالام'));
    check('undo returns to a clean document', !(await model(page)).dirty);
    await page.keyboard.press('Control+y'); await settle(page);
    check('redo', (await paraText(page, 2)).startsWith('سالام'));
    await menu(app, 'keyboard'); await settle(page);
    await page.keyboard.type(' ABC 12 ');
    check('English typing inside an Urdu line', (await paraText(page, 2)).startsWith('سالام ABC 12 '), await paraText(page, 2));
    const order = await page.evaluate(() => { const p = document.querySelectorAll('.ProseMirror > p')[2], w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), x = {}; while (w.nextNode()) { const t = w.currentNode.data; for (const k of ['A', 'C', '1', '2', 'س']) { const i = t.indexOf(k); if (i >= 0 && x[k] === undefined) { const r = document.createRange(); r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + 1); x[k] = r.getBoundingClientRect().left; } } } return x; });
    check('mixed text: Urdu runs right to left, Latin left to right', order['س'] > order.A && order.A < order.C && order.C < order['1'] && order['1'] < order['2'], JSON.stringify(order));
    const seven = await page.evaluate(() => { const r = document.createRange(), w = document.createTreeWalker(document.querySelector('.ProseMirror > p'), NodeFilter.SHOW_TEXT); const at = c => { w.currentNode = w.root; while (w.nextNode()) { const i = w.currentNode.data.indexOf(c); if (i >= 0) { r.setStart(w.currentNode, i); r.setEnd(w.currentNode, i + 1); return r.getBoundingClientRect().left; } } }; return [at('1--'), at('7')]; });
    check('ayah range reads 1--7, not 7--1', seven[0] < seven[1], JSON.stringify(seven));

    await menu(app, 'keyboard'); await caret(page, 9, 0); await page.keyboard.type('pyara '); await settle(page);
    check('ے typed inside a word joins, as in InPage', (await paraText(page, 9)).startsWith('پیارا '), (await paraText(page, 9)).slice(0, 12));
    await caret(page, 3, 0); await settle(page);
    const x0 = await page.evaluate(() => { const v = window.pageEditor.view; return v.coordsAtPos(v.state.selection.head).left; });
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await settle(page);
    const x1 = await page.evaluate(() => { const v = window.pageEditor.view; return v.coordsAtPos(v.state.selection.head).left; });
    check('left arrow moves the cursor left in Urdu text', x1 < x0, `${x0} → ${x1}`);
    await page.keyboard.press('Home'); await page.keyboard.press('Shift+End'); await settle(page);
    check('Shift+End selects the line', (await page.evaluate(() => { const s = window.pageEditor.view.state.selection; return s.to - s.from; })) > 5);

    await select(page, 4, 0, 6); const piece = (await paraText(page, 4)).slice(0, 6), before = await paraText(page, 5);
    await page.keyboard.press('Control+c'); await caret(page, 5, 0); await page.keyboard.press('Control+v'); await settle(page);
    eq('copy and paste', await paraText(page, 5), piece + before);
    const style = await page.evaluate(() => { const d = window.pageEditor.view.state.doc; return [d.child(4).firstChild.marks[0].attrs.size, d.child(5).firstChild.marks[0].attrs.size]; });
    check('pasted text keeps its formatting', style[0] === style[1], style.join());

    const count = (await model(page)).paras;
    await caret(page, 6, 4); await page.keyboard.press('Enter'); await settle(page);
    eq('Enter splits a paragraph', (await model(page)).paras, count + 1);
    await page.keyboard.press('Backspace'); await settle(page);
    eq('Backspace joins it again', (await model(page)).paras, count);

    await select(page, 8, 0, 10);
    await page.getByRole('button', { name: 'Bold' }).click(); await page.getByRole('button', { name: 'Red', exact: true }).click();
    await page.getByRole('combobox', { name: 'Font size' }).selectOption('20'); await settle(page);
    eq('bold, colour and size', await page.evaluate(() => { const a = window.pageEditor.view.state.doc.child(8).firstChild.marks[0].attrs; return [a.bold, a.color, a.size]; }), [true, 4, 20]);
    await page.getByRole('button', { name: 'Centre' }).click(); await settle(page);
    eq('alignment', await page.evaluate(() => [window.pageEditor.view.state.doc.child(8).attrs.align, getComputedStyle(document.querySelectorAll('.ProseMirror > p')[8]).textAlign]), [2, 'center']);
    await menu(app, 'paragraph'); await page.locator('input[name=lineHeight]').fill('40'); await page.locator('dialog button[type=submit]').click(); await settle(page);
    eq('paragraph dialog', await page.evaluate(() => window.pageEditor.view.state.doc.child(8).attrs.lineHeight), 40);
    await menu(app, 'paragraph'); for (const [k, v] of [['right', '20'], ['left', '30'], ['first', '15'], ['before', '6'], ['after', '4']]) await page.locator(`input[name=${k}]`).fill(v);
    await page.locator('dialog button[type=submit]').click(); await page.getByRole('button', { name: 'Italic' }).click(); await settle(page);
    eq('indents, spacing and italic', await page.evaluate(() => { const p = window.pageEditor.view.state.doc.child(8), a = p.attrs; return [a.right, a.left, a.first, a.before, a.after, p.firstChild.marks[0].attrs.italic]; }), [20, 30, 15, 6, 4, true]);
    for (const [i, label] of ['Align left', 'Align right', 'Centre', 'Justify', 'Justify fully, last line too (verse)'].entries()) { await page.getByRole('button', { name: label, exact: true }).click(); await settle(page); const got = await page.evaluate(() => window.pageEditor.view.state.doc.child(8).attrs.align); if (got !== i) check(`button ${label}`, false, String(got)); }
    check('all five alignment buttons', (await page.evaluate(() => getComputedStyle(document.querySelectorAll('.ProseMirror > p')[8]).textAlignLast)) === 'justify');

    await menu(app, 'replace'); await page.getByRole('textbox', { name: 'Find' }).fill('اللہ'); await settle(page);
    const hits = await page.locator('.find [role=status]').innerText();
    check('find ignores vowel marks', Number(hits.split(' ')[2]) > 300, hits);
    await page.getByRole('textbox', { name: 'Find' }).fill(''); await page.keyboard.type('parT'); await settle(page);
    check('the Find box accepts Urdu phonetic typing', (await page.getByRole('textbox', { name: 'Find' }).inputValue()) === 'پارٹ', await page.getByRole('textbox', { name: 'Find' }).inputValue());
    check('find counts the 29 part headings', /of 29$/.test(await page.locator('.find [role=status]').innerText()), await page.locator('.find [role=status]').innerText());
    await page.getByRole('textbox', { name: 'Replace with' }).fill('حصہ'); await page.getByRole('button', { name: 'Replace All' }).click(); await settle(page);
    check('replace all', (await paraText(page, 0)).includes('حصہ'));
    await menu(app, 'undo'); await settle(page);
    await page.locator('.find').getByRole('button', { name: 'Close' }).click(); await page.keyboard.press('Control+z'); await settle(page);
    check('replace all undoes in one step', (await page.evaluate(() => { let n = 0; window.pageEditor.view.state.doc.forEach(p => { if (p.textContent.includes('پارٹ')) n++; }); return n; })) === 29);

    await page.getByRole('button', { name: 'Last page' }).click(); await page.waitForTimeout(400);
    eq('page navigation', await page.locator('[data-testid=page]').innerText(), 'Page 38 of 38');
    const pages = (await model(page)).pages;
    await caret(page, 1008, 0); await page.keyboard.press('Control+Enter'); await settle(page);
    eq('Ctrl+Enter inserts a page break', (await model(page)).pages, pages + 1);
    await page.keyboard.press('Backspace'); await settle(page);
    eq('Backspace removes it', (await model(page)).pages, pages);
    await menu(app, 'zoom-in'); await menu(app, 'zoom-in'); await settle(page);
    eq('zoom does not change the layout', [(await model(page)).pages, await page.evaluate(() => window.pageEditor.scale)], [pages, 1.2]);

    await caret(page, 500, 0); await settle(page);
    const ms = await page.evaluate(async () => { const e = window.pageEditor, t = []; for (let i = 0; i < 40; i++) { const a = performance.now(); e.view.dispatch(e.view.state.tr.insertText('ک')); document.body.offsetHeight; t.push(performance.now() - a); } return t.sort((x, y) => x - y)[36]; });
    check(`typing stays quick in a 38-page document (${ms.toFixed(0)} ms per key, 90th percentile)`, ms < 50, `${ms} ms`);
    eq('no errors in the window', errors, []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  },

  async saving() {
    const d = workspace(), original = join(d, 'surah-3.inp'), target = join(d, 'edited.inp'), first = hash(original);
    let { app, page, errors } = await launch(d, [original]);
    await ready(page);
    await caret(page, 0, 0); await page.keyboard.type('T'); await caret(page, 20, -1); await page.keyboard.press('Enter'); await page.keyboard.type('nvyN str'); await settle(page);
    const want = await page.evaluate(() => { const o = []; window.pageEditor.view.state.doc.forEach(p => o.push(p.textContent)); return o; });
    check('unsaved state is shown', /Unsaved/.test(await state(page)));
    // The dialog first answers with the protected original, then with a new name.
    await app.evaluate(({ dialog }, [a, b]) => { let n = 0; globalThis.__boxes = []; dialog.showSaveDialog = async () => ({ canceled: false, filePath: n++ ? b : a }); dialog.showMessageBox = async (...x) => { globalThis.__boxes.push(x.at(-1).message); return { response: 0 }; }; }, [original, target]);
    await page.keyboard.press('Control+s'); await menu(app, 'save'); await saved(page);
    check('saving over the original is refused', (await app.evaluate(() => globalThis.__boxes)).some(m => /protected/.test(m)));
    eq('original file is unchanged', hash(original), first);
    check('edited copy is written', existsSync(target));
    await caret(page, 1, 0); await page.keyboard.type('T'); want[1] = `ٹ${want[1]}`; await settle(page);
    await menu(app, 'save'); await saved(page);
    check('second save goes straight to the new file and keeps a backup', readdirSync(join(d, 'data', 'backups')).length === 1);
    const ipm = join(d, 'work.ipm'); await nextSave(app, ipm); await menu(app, 'save-as'); await page.waitForTimeout(600);
    check('saves an InPage Modern document', existsSync(ipm));
    eq('no errors in the window', errors, []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});

    for (const [label, file] of [['.inp', target], ['.ipm', ipm]]) {
      ({ app, page, errors } = await launch(d, [file], `data-${label}`));
      await ready(page);
      const got = await page.evaluate(() => { const o = []; window.pageEditor.view.state.doc.forEach(p => o.push(p.textContent)); return o; });
      check(`${label} reopens with every paragraph as edited`, JSON.stringify(got) === JSON.stringify(want), `first difference at ${want.findIndex((t, i) => t !== got[i])}`);
      await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    }
  },

  async output() {
    const d = workspace(), { app, page, errors } = await launch(d, [join(d, 'surah-3.inp')]);
    await ready(page);
    const pdf = join(OUT, 'surah-3.pdf'); await nextSave(app, pdf);
    await menu(app, 'pdf'); await page.waitForSelector('.notice.good', { timeout: 40000 });
    const b = readFileSync(pdf);
    check('PDF export', b.subarray(0, 5).toString() === '%PDF-' && b.length > 50_000, `${b.length} bytes`);
    eq('PDF has the same number of pages', (b.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length, 38);
    const [w] = await Promise.all([app.waitForEvent('window', { predicate: async p => p.url().endsWith('.pdf') || true, timeout: 20000 }), menu(app, 'preview')]);
    check('print preview opens', !!w);
    await page.waitForFunction(() => !/Preparing/.test(document.querySelector('[data-testid=state]').textContent), null, { timeout: 40000 });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter(w => /Preview/.test(w.getTitle())).forEach(w => w.close()));
    // Stand in for the system print dialog, which nobody can answer here.
    await app.evaluate(({ app: a }) => { globalThis.__print = null; a.on('web-contents-created', (_e, wc) => Object.defineProperty(wc, 'print', { value: (o, done) => { globalThis.__print = o; done(true, ''); } })); });
    await menu(app, 'print'); await page.waitForSelector('text=Sent to the printer', { timeout: 15000 });
    const o = await app.evaluate(() => globalThis.__print);
    check('print sends A4 pages to the system print dialog', Math.abs(o?.pageSize?.width - 210000) < 10 && Math.abs(o?.pageSize?.height - 297000) < 10, JSON.stringify(o));
    eq('no errors in the window', errors, []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  },

  async poetry() {
    const d = workspace(); let { app, page, errors } = await launch(d, []);
    await ready(page);
    await page.locator('.ProseMirror').click(); await page.keyboard.type('apna'); await settle(page);
    const openPoetry = async () => { const [p] = await Promise.all([app.waitForEvent('window'), menu(app, 'poetry')]); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); await p.waitForSelector('.surah'); await p.waitForSelector('.sheet2'); return p; };
    const go = async (p, name) => { await p.getByRole('textbox', { name: 'Find a surah' }).fill(name); await p.locator('.surah').first().click(); await p.waitForFunction(x => document.querySelector('.title p')?.textContent.includes(x), name); await p.getByRole('textbox', { name: 'Find a surah' }).fill(''); };
    let p = await openPoetry();
    eq('all 114 surahs are listed', await p.locator('.surah').count(), 114);
    check('the first drafts are there', (await p.locator('[data-testid=total]').innerText()) === `${drafts().ayahs.toLocaleString('en')} of 6,236 ayahs have verse, 0 reviewed`, await p.locator('[data-testid=total]').innerText());
    await p.getByRole('combobox', { name: 'Juz' }).selectOption('30'); eq('juz filter', await p.locator('.surah').count(), 37); await p.getByRole('combobox', { name: 'Juz' }).selectOption('0');
    await p.getByRole('combobox', { name: 'Show' }).selectOption('verse'); eq('verse filter', await p.locator('.surah').count(), drafts().surahs); await p.getByRole('combobox', { name: 'Show' }).selectOption('all');

    await go(p, 'Al-Ikhlas');
    const first = p.locator('.couplet').first(), half = first.locator('.half').first(), was = await half.inputValue();
    check('drafts are labelled as AI drafts', /AI draft/.test(await first.innerText()));
    await first.getByRole('button', { name: 'Approve' }).click(); await p.locator('dialog input').fill('Reader One'); await p.locator('dialog button[type=submit]').click(); await p.waitForSelector('.couplet.reviewed');
    check('approval records who approved', /Approved by Reader One/.test(await first.innerText()));
    await half.click(); await p.keyboard.press('Home'); await p.keyboard.type('nvyN '); await p.waitForFunction(() => !document.querySelector('.couplet.reviewed'), null, { timeout: 5000 });
    eq('typing Urdu in a couplet saves by itself and takes approval back', [(await half.inputValue()).startsWith('نطےں ') || (await half.inputValue()).startsWith('نطیں '), await p.locator('.couplet.reviewed').count()], [true, 0]);
    await first.getByRole('button', { name: 'Details' }).click(); await p.waitForSelector('.old');
    await p.locator('.old').first().getByRole('button', { name: 'Use this' }).click(); await settle(p);
    eq('an earlier wording can be brought back', await half.inputValue(), was);
    await half.click(); await p.keyboard.press('Control+z'); await settle(page);
    eq('undo here does not touch the open document', await paraText(page, 0), 'اپنا');

    await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async (...a) => ({ canceled: false, filePaths: [a.at(-1).properties.includes('openDirectory') ? f.dir : f.file] }); }, { file: join(d, 'surah-3.inp'), dir: d });
    await app.evaluate(({ shell }) => { shell.openPath = async () => ''; });
    await p.getByRole('button', { name: 'Import from InPage…' }).click(); await p.waitForSelector('dialog .report', { timeout: 8000 });
    check('the poet’s file imports with every couplet', /463 couplets imported/.test(await p.locator('dialog').innerText()), await p.locator('dialog').innerText());
    await p.locator('dialog button[type=submit]').click();
    check('Surah 3 now has verse for all 200 ayahs', /Verse for every ayah/.test(await p.locator('[data-testid=state]').innerText()));
    check('imported verse is labelled as the poet’s', /From the poet/.test(await p.locator('.couplet').first().innerText()));

    await go(p, 'Quraysh');
    await p.getByRole('button', { name: 'Export…' }).click(); await p.waitForSelector('.notice.good', { timeout: 15000 });
    const folders = readdirSync(join(d, 'Punjabi Poetry')).sort();
    eq('export makes a folder for every surah', [folders.length, folders[0], folders.includes('114 - An-Nas')], [114, '01 - Al-Fatihah', true]);
    const made = join(d, 'Punjabi Poetry', '106 - Quraysh', '106 - Quraysh.inp');
    check('export writes an InPage file and a text file', existsSync(made) && existsSync(made.replace(/inp$/, 'txt')));
    const [ed] = await Promise.all([app.waitForEvent('window'), p.getByRole('button', { name: 'Open in editor' }).click()]);
    await ready(ed); check('a surah opens in the editor as an unsaved document', /قریش/.test(await paraText(ed, 0)) && /Unsaved/.test(await state(ed)), await paraText(ed, 0));
    await ed.screenshot({ path: join(OUT, 'poetry-in-editor.png') });

    await go(p, 'Al-Asr'.replace('Al-Asr', "Al-'Asr")); const h = p.locator('.half').nth(1); await h.fill('آخری لفظ ۔ جلدی وچ'); await p.waitForTimeout(100);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => /Poetry/.test(w.getTitle())).close()); await page.waitForTimeout(500);
    p = await openPoetry();
    eq('closing the window straight after typing loses nothing', [await p.locator('.half').nth(1).inputValue(), await p.locator('.title p').first().innerText()], ['آخری لفظ ۔ جلدی وچ', "103. Al-'Asr (The Declining Day). Makki, 3 ayahs."]);
    eq('no errors in the windows', errors, []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    ({ app, page, errors } = await launch(d, [made], 'data-made')); await ready(page);
    check('the exported surah opens as an InPage document', /قریش/.test(await paraText(page, 0)));
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    ({ app, page, errors } = await launch(d, [join(d, 'Punjabi Poetry', '48 - Al-Fath', '48 - Al-Fath.inp')], 'data-long')); await ready(page);
    eq('long ayahs wrap and nothing runs off the page', await cutOff(page), []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    ({ app, page, errors } = await launch(d, [])); await ready(page);
    p = await openPoetry();
    check('the collection is still there after a restart', (await p.locator('[data-testid=total]').innerText()).startsWith(`${(drafts().ayahs + 200).toLocaleString('en')} of`), await p.locator('[data-testid=total]').innerText());
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  },

  async safety() {
    const d = workspace(), original = join(d, 'surah-3.inp');
    let { app, page, errors } = await launch(d, [original]);
    await ready(page);
    await caret(page, 0, 0); await page.keyboard.type('TTT'); await page.waitForTimeout(3500);
    check('a recovery copy is written while editing', existsSync(join(d, 'data', 'recovery')) && readdirSync(join(d, 'data', 'recovery')).length === 1);
    app.process().kill('SIGKILL'); await new Promise(r => setTimeout(r, 800));
    // After the crash the app offers to recover; the test answers with the first button, "Recover".
    ({ app, page, errors } = await launch(d, [], 'data'));
    await ready(page);
    check('unsaved work comes back after a crash', (await paraText(page, 0)).startsWith('ٹٹٹ'), await paraText(page, 0));
    check('recovered work is marked unsaved', /Unsaved/.test(await state(page)), await state(page));
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});

    const bad = join(d, 'bad.inp'), b = readFileSync(original).subarray(0, 200_000); writeFileSync(bad, b);
    ({ app, page, errors } = await launch(d, [], 'data2'));
    await ready(page);
    await menu(app, 'usage'); await page.waitForTimeout(200);
    if (!process.env.PACKAGED) check('the help text opens', (await app.evaluate(() => globalThis.__boxes)).includes('Using InPage Modern'));
    eq('starts with one blank page', [await model(page), await paraText(page, 0)], [{ paras: 1, pages: 1, dirty: false }, '']);
    await nextSave(app, join(d, 'x.inp'));
    await app.evaluate(({ app: a }, f) => a.emit('second-instance', {}, ['x', f]), bad); await page.waitForTimeout(800);
    check('a damaged file is reported, not opened', (await app.evaluate(() => globalThis.__boxes ?? [])).some(m => /could not be opened/.test(m)));
    await page.locator('.ProseMirror').click(); await page.keyboard.type('nya pnna'); await page.keyboard.press('Enter'); await page.keyboard.type('dvsra'); await settle(page);
    const fresh = join(d, 'new.inp'); await nextSave(app, fresh); await menu(app, 'save'); await saved(page);
    check('a new document saves as .inp', existsSync(fresh));
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
    ({ app, page, errors } = await launch(d, [fresh], 'data3')); await ready(page);
    eq('and reopens', [await paraText(page, 0), await paraText(page, 1)], ['نیا پننا', 'دطسرا']);
    eq('no errors in the window', errors, []);
    await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
  },
};

const wanted = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(groups);
for (const g of wanted) { console.log(`\n${g}`); try { await groups[g](); } catch (e) { check(`${g} finished`, false, e.message.split('\n').slice(0, 3).join(' | ')); } }
console.log(`\n${results.filter(Boolean).length} passed, ${results.filter(x => !x).length} failed`);
process.exit(results.every(Boolean) ? 0 : 1);
