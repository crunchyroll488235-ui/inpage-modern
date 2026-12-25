import { existsSync, readFileSync } from 'node:fs';
import { delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { InpDocument, type DocModel } from '../../src/engine';
import { Cfb } from '../../src/engine/cfb';
import { decodeTokens, encodeText, tokenize, tokensToBytes } from '../../src/engine/codec';
import { buildStream, parseStream } from '../../src/engine/inpage100';
import { parseTags, setTag, styleRecord, styleTags } from '../../src/engine/style';

const SAMPLE = fileURLToPath(new URL('../fixtures/private/surah-3.inp', import.meta.url));
const sample = existsSync(SAMPLE) ? new Uint8Array(readFileSync(SAMPLE)) : null;
const MADE = fileURLToPath(new URL('../fixtures/made.inp', import.meta.url));
const others = [MADE, ...(process.env.INP_EXTRA ?? '').split(delimiter).filter(existsSync)];
const clone = (m: DocModel): DocModel => structuredClone(m);
const textOf = (m: DocModel): string[] => m.paragraphs.map(p => p.runs.map(r => r.text).join(''));

describe('text encoding', () => {
  const dec = (...b: number[]): string => decodeTokens(tokenize(Uint8Array.from(b))).join('');
  it('shows ے, ء and ں typed inside a word the way InPage draws them', () => {
    expect(dec(4, 0xc8, 4, 0xa5, 4, 0x81, 4, 0x84)).toBe('آیات');
    expect(dec(4, 0x9c, 4, 0xa2, 4, 0xa3, 4, 0xa4)).toBe('کوئی');
    expect(dec(4, 0xa1, 4, 0x8b)).toBe('ں\u200cد');
    expect(dec(4, 0x9e, 4, 0xa5, 4, 0x20)).toBe('لے ');
    expect(dec(4, 0x81, 4, 0xb3, 4, 0x9e)).toBe('آل');
  });
  it('keeps original codes for characters that survive an edit', () => {
    const original = tokenize(Uint8Array.from([4, 0x9f, 4, 0xa5, 4, 0x9f, 0x20, 0x35, 0x31, 13]));
    const { tokens, lost } = encodeText('میم 51 نواں', original);
    const bytes = [...tokensToBytes(tokens.flat())];
    expect(bytes.slice(0, 9)).toEqual([4, 0x9f, 4, 0xa5, 4, 0x9f, 0x20, 0x35, 0x31]);
    expect(bytes.slice(9)).toEqual([4, 0x20, 4, 0xa0, 4, 0xa2, 4, 0x81, 4, 0xa1]);
    expect(lost).toEqual([]);
  });
  it('never saves a letter that InPage would draw differently from the screen', () => {
    const original = tokenize(Uint8Array.from([4, 0xc8, 4, 0xa5, 4, 0x81])); // آیا, typed with ے
    const cut = encodeText('آی', original).tokens.flat();
    expect(decodeTokens(cut).join('')).toBe('آی');
    expect(encodeText('آیا', original).tokens.flat()).toEqual(original);
    expect(decodeTokens(encodeText('کو', tokenize(Uint8Array.from([4, 0x9c, 4, 0xa2, 4, 0xa3, 4, 0xa4]))).tokens.flat()).join('')).toBe('کو');
  });
  it('reports characters InPage has no code for', () => expect(encodeText('ا漢').lost).toEqual(['漢']));
  it('keeps unknown codes intact', () => {
    const b = Uint8Array.from([4, 0xf4, 5, 0x91, 2]);
    const shown = decodeTokens(tokenize(b)).join('');
    expect([...tokensToBytes(encodeText(shown).tokens.flat())]).toEqual([...b]);
  });
});

describe('style records', () => {
  it('round-trips records that contain unknown tags and still finds the known ones', () => {
    const body = Uint8Array.from([0xe0, 0x7f, 0x6a, 5, 0, 0, 0, 0x7f, 0x30, 0x75, 0, 0, 0x80, 0x7f, 3, 0]);
    const tags = parseTags(body);
    expect(tags.flatMap(t => [...t.bytes])).toEqual([...body]);
    expect(tags.find(t => t.id === 0x7f00)?.value).toBe(30000);
    expect([...styleTags(styleRecord(setTag(tags, 0x7f07, 8))).flatMap(t => [...t.bytes])].slice(12, 16)).toEqual([7, 0x7f, 8, 0]);
  });
});

describe('blank document', () => {
  it('opens on an empty page body, not on the page number, and saves', () => {
    const d = new InpDocument(new Uint8Array(readFileSync(fileURLToPath(new URL('../../assets/blank.inp', import.meta.url))))), m = clone(d.model);
    expect(textOf(d.model)).toEqual(['']);
    expect([d.pageCount, d.readOnlyReason, d.model.pageNumbers !== null]).toEqual([1, null, true]);
    m.paragraphs = Array.from({ length: 60 }, (_, i) => ({ ...structuredClone(m.paragraphs[0]), src: i ? null : 0, runs: [{ ...m.paragraphs[0].end, text: `سطر ${i}` }] }));
    const again = new InpDocument(d.save(m).bytes);
    expect(textOf(again.model)).toEqual(textOf(m));
    expect(again.pageCount).toBe(3);
  });
});

describe('damaged and foreign files', () => {
  it('rejects files that are not InPage documents', () => {
    expect(() => new InpDocument(new Uint8Array(4000))).toThrow(/signature/);
    expect(() => new InpDocument(new Uint8Array(10))).toThrow(/too small/);
  });
  it.skipIf(!sample)('fails cleanly on truncated and corrupted copies', () => {
    for (const cut of [2000, 60_000, 300_000, 490_000]) expect(() => new InpDocument(sample!.slice(0, cut))).toThrow();
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let k = 0; k < 25; k++) {
      const bad = sample!.slice();
      for (let j = 0; j < 40; j++) bad[rnd(bad.length)] = rnd(256);
      try { new InpDocument(bad); } catch (e) { expect((e as Error).name).toBe('InpError'); }
    }
  });
});

describe.skipIf(!sample)('Surah Aal-e-Imran sample', () => {
  const open = (b: Uint8Array = sample!): InpDocument => new InpDocument(b);

  it('reads page setup, fonts, colours, text and styles', () => {
    const { model, readOnlyReason, pageCount } = open();
    expect(readOnlyReason).toBeNull();
    expect(pageCount).toBe(38);
    expect(model.page.width).toBeCloseTo(595.28, 1);
    expect(model.page.right).toBe(36);
    expect(model.fonts[0]).toBe('Noori Nastaliq');
    expect(model.colors[8]).toEqual({ name: 'Blue', rgb: '#0000ff' });
    expect(model.paragraphs).toHaveLength(1011);
    const t = textOf(model);
    expect(t[0].replace(/ +/g, ' ').trim()).toBe('پارٹ 51 سورۃ آل عمران آیات 1--7'.normalize('NFC'));
    expect(t.join('').match(/[\ue000-\uefff]/)).toBeNull();
    const ayah = model.paragraphs[7].runs.find(r => r.text.includes('الْکِتَابَ'))!;
    expect([ayah.size, model.fonts[ayah.urdu], model.colors[ayah.color].name]).toEqual([18, 'Trad Arabic', 'Blue']);
    expect(model.paragraphs[7].right).toBeCloseTo(39.685);
    expect(model.pageNumbers?.width).toBeCloseTo(48.75);
  });
  it('saves an unchanged document byte for byte', () => {
    const d = open();
    const r = d.save(clone(d.model));
    expect([r.changed, r.added, r.removed]).toEqual([0, 0, 0]);
    expect(Buffer.from(r.bytes).equals(Buffer.from(sample!))).toBe(true);
  });
  it('changes only the edited paragraph', () => {
    const d = open(), m = clone(d.model);
    m.paragraphs[500].runs[0].text = 'نواں ' + m.paragraphs[500].runs[0].text;
    const r = d.save(m), again = open(r.bytes);
    expect([r.changed, r.added, r.removed, r.pagesAfter]).toEqual([1, 0, 0, 38]);
    expect(textOf(again.model)).toEqual(textOf(m));
    const a = parseStream(new Cfb(sample!).read('InPage100')), b = parseStream(new Cfb(r.bytes).read('InPage100'));
    const differing = a.text.filter((x, i) => { const y = b.text[i]; return x.kind === 'para' && y.kind === 'para' && !Buffer.from(x.para.bytes).equals(Buffer.from(y.para.bytes)); });
    expect(differing).toHaveLength(1);
    expect(a.lines.length).toBe(b.lines.length);
    expect(new Cfb(r.bytes).read('DocumentInfo')).toEqual(new Cfb(sample!).read('DocumentInfo'));
  });
  it('keeps formatting changes through save and reopen', () => {
    const d = open(), m = clone(d.model), p = m.paragraphs[2];
    p.align = 2; p.lineHeight = 30;
    p.runs = p.runs.map(r => ({ ...r, size: 20, bold: true, color: 4, tracking: -20 }));
    const q = open(d.save(m).bytes).model.paragraphs[2];
    expect([q.align, q.lineHeight]).toEqual([2, 30]);
    for (const r of q.runs) expect([r.size, r.bold, r.italic, r.color, r.tracking]).toEqual([20, true, false, 4, -20]);
  });
  it('adds, removes and reorders paragraphs', () => {
    const d = open(), m = clone(d.model), end = m.paragraphs[5].end;
    m.paragraphs.splice(3, 1);
    m.paragraphs.splice(10, 0, { ...m.paragraphs[5], src: null, fit: null, runs: [{ ...end, src: null, text: 'نویں سطر abc 12' }] });
    const r = d.save(m), again = open(r.bytes);
    expect([r.added, r.removed]).toEqual([1, 1]);
    expect(textOf(again.model)).toEqual(textOf(m));
    expect(again.readOnlyReason).toBeNull();
  });
  it('lays pages out exactly as InPage did, manual page break included', () => {
    const d = open(), breaks = d.model.paragraphs.flatMap((p, i) => (p.pageBreak ? [i] : []));
    expect(breaks).toEqual([157]);
    expect(Buffer.from(d.save(clone(d.model), {}, true).bytes).equals(Buffer.from(sample!))).toBe(true);
  });
  it('adds and removes manual page breaks', () => {
    const d = open(), m = clone(d.model);
    m.paragraphs[157].pageBreak = false; m.paragraphs[300].pageBreak = true;
    const r = d.save(m), again = open(r.bytes);
    expect([r.changed, r.added, r.removed]).toEqual([0, 0, 0]);
    expect(again.model.paragraphs.flatMap((p, i) => (p.pageBreak ? [i] : []))).toEqual([300]);
  });
  it('adds pages when the text needs them', () => {
    const d = open(), m = clone(d.model), like = m.paragraphs[2];
    for (let i = 0; i < 90; i++) m.paragraphs.push({ ...structuredClone(like), src: null, fit: null, runs: [{ ...like.end, src: null, text: `سطر نمبر ${i}` }] });
    const r = d.save(m), again = open(r.bytes);
    expect(r.pagesAfter).toBeGreaterThan(38);
    expect(again.pageCount).toBe(r.pagesAfter);
    expect(textOf(again.model)).toEqual(textOf(m));
    const s = parseStream(new Cfb(r.bytes).read('InPage100'));
    expect(s.groups.at(-1)!.page).toBe(r.pagesAfter + 1);
    const serials = s.groups.flatMap(g => g.objects.filter(o => o.payload[6] === 0x82).map(o => o.payload[8] | (o.payload[9] << 8)));
    expect(new Set(serials.slice(6)).size).toBe(serials.length - 6);
  });
  it('handles large growth and shrinking in the container', () => {
    const d = open(), m = clone(d.model);
    m.paragraphs = [...m.paragraphs, ...structuredClone(m.paragraphs).map(p => ({ ...p }))];
    const big = open(d.save(m).bytes);
    expect(big.model.paragraphs).toHaveLength(2022);
    const small = clone(big.model);
    small.paragraphs = small.paragraphs.slice(0, 40);
    const cut = big.save(small).bytes;
    expect(open(cut).model.paragraphs).toHaveLength(40);
    expect(cut.length).toBeLessThan(sample!.length);
    // Text deleted from the document must not remain anywhere in the file.
    const gone = Buffer.from(sample!).subarray(0).indexOf(Buffer.from(parseStream(new Cfb(sample!).read('InPage100')).text.filter(t => t.kind === 'para')[900].para.bytes.slice(40, 90)));
    expect(gone).toBeGreaterThan(0);
    const probe = Buffer.from(parseStream(new Cfb(sample!).read('InPage100')).text.filter(t => t.kind === 'para')[900].para.bytes.slice(40, 90));
    expect(Buffer.from(cut).indexOf(probe)).toBe(-1);
  });
  it('never alters the opened bytes', () => {
    const copy = sample!.slice(), d = open(copy), m = clone(d.model);
    m.paragraphs[0].runs[0].text = 'x'; d.save(m);
    expect(Buffer.from(copy).equals(Buffer.from(sample!))).toBe(true);
  });
});

describe('other documents', () => {
  it.each(others)('%s', path => {
    const file = new Uint8Array(readFileSync(path)), stream = new Cfb(file).read('InPage100');
    expect(Buffer.from(buildStream(parseStream(stream))).equals(Buffer.from(stream))).toBe(true);
    const d = new InpDocument(file);
    console.log(path.split('/').at(-1), d.pageCount, 'pages', d.model.paragraphs.length, 'paragraphs', d.readOnlyReason ?? 'editable', 'unknown codes', new Set(textOf(d.model).join('').match(/[\ue000-\uefff]/g)).size);
    if (!d.readOnlyReason) {
      expect(Buffer.from(d.save(clone(d.model)).bytes).equals(Buffer.from(file))).toBe(true);
      const reflowed = new InpDocument(d.save(clone(d.model), {}, true).bytes);
      console.log('manual breaks', d.model.paragraphs.filter(p => p.pageBreak).length, 'pages after full reflow', reflowed.pageCount);
      const m = clone(d.model); m.paragraphs[50].runs[0].text += ' ٹیسٹ';
      expect(textOf(new InpDocument(d.save(m).bytes).model)).toEqual(textOf(m));
    }
  });
});
