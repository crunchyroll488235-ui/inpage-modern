/**
 * OLE2 / Compound File container.
 *
 * Reading is defensive (chain loops and out-of-range sectors are rejected). Writing replaces ONE stream in a
 * copy of the original bytes and leaves every other byte of the container as it was.
 */
import { InpError, u16, u32, putU32 } from './bytes';

const MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const FREE = 0xffffffff, END = 0xfffffffe, FATSECT = 0xfffffffd, MAXREG = 0xfffffffa;
const MAX_FILE = 200 * 1024 * 1024;

export interface CfbEntry { name: string; type: number; start: number; size: number; dirOffset: number }

export class Cfb {
  readonly sectorSize: number;
  readonly miniSize: number;
  readonly miniCutoff: number;
  readonly entries: CfbEntry[] = [];
  private readonly fatSectors: number[] = [];
  private readonly fat: number[] = [];
  private readonly miniFat: number[] = [];
  private readonly miniStream: Uint8Array;

  constructor(readonly bytes: Uint8Array) {
    if (bytes.length < 1536) throw new InpError('The file is too small to be an InPage document.', 'not-inpage');
    if (bytes.length > MAX_FILE) throw new InpError('The file is too large to open safely.', 'too-large');
    if (MAGIC.some((m, i) => bytes[i] !== m)) throw new InpError('This is not an InPage document (wrong file signature).', 'not-inpage');
    this.sectorSize = 1 << u16(bytes, 30);
    this.miniSize = 1 << u16(bytes, 32);
    this.miniCutoff = u32(bytes, 56);
    if (this.sectorSize !== 512 && this.sectorSize !== 4096) throw new InpError('Unsupported container sector size.');

    const nFat = u32(bytes, 44);
    for (let i = 0; i < Math.min(109, nFat); i++) this.fatSectors.push(u32(bytes, 76 + 4 * i));
    let dif = u32(bytes, 68);
    const seen = new Set<number>();
    while (dif < MAXREG && this.fatSectors.length < nFat) {
      if (seen.has(dif)) throw new InpError('The container is damaged (looping allocation table).', 'damaged');
      seen.add(dif);
      const o = this.offset(dif), per = this.sectorSize / 4 - 1;
      for (let i = 0; i < per && this.fatSectors.length < nFat; i++) this.fatSectors.push(u32(bytes, o + 4 * i));
      dif = u32(bytes, o + 4 * per);
    }
    for (const s of this.fatSectors) {
      const o = this.offset(s);
      for (let i = 0; i < this.sectorSize; i += 4) this.fat.push(u32(bytes, o + i));
    }

    for (const s of this.chain(u32(bytes, 48))) {
      const base = this.offset(s);
      for (let o = base; o + 128 <= base + this.sectorSize && o + 128 <= bytes.length; o += 128) {
        const type = bytes[o + 66], len = u16(bytes, o + 64);
        if (type === 0 || len < 2 || len > 64) continue;
        let name = '';
        for (let i = 0; i < len - 2; i += 2) name += String.fromCharCode(u16(bytes, o + i));
        this.entries.push({ name, type, start: u32(bytes, o + 116), size: u32(bytes, o + 120), dirOffset: o });
      }
    }
    for (const s of this.chain(u32(bytes, 60))) {
      const o = this.offset(s);
      for (let i = 0; i < this.sectorSize; i += 4) this.miniFat.push(u32(bytes, o + i));
    }
    const root = this.entries.find(e => e.type === 5);
    if (!root) throw new InpError('The container is damaged (no root entry).', 'damaged');
    this.miniStream = root.start < MAXREG ? this.readChain(root.start, root.size) : new Uint8Array(0);
  }

  private offset(sector: number): number {
    const o = (sector + 1) * this.sectorSize;
    if (sector >= MAXREG || o >= this.bytes.length) throw new InpError('The container is damaged (sector out of range).', 'damaged');
    return o;
  }
  private chain(start: number): number[] {
    const out: number[] = [];
    let s = start;
    while (s < MAXREG) {
      if (out.length > this.fat.length) throw new InpError('The container is damaged (looping sector chain).', 'damaged');
      out.push(s);
      const next = this.fat[s];
      if (next === undefined) throw new InpError('The container is damaged (broken sector chain).', 'damaged');
      s = next;
    }
    return out;
  }
  private readChain(start: number, size: number): Uint8Array {
    if (size > this.bytes.length) throw new InpError('The container is damaged (impossible stream size).', 'damaged');
    const out = new Uint8Array(size);
    let n = 0;
    for (const s of this.chain(start)) {
      if (n >= size) break;
      const o = this.offset(s), part = this.bytes.subarray(o, Math.min(o + this.sectorSize, o + size - n));
      out.set(part, n); n += part.length;
    }
    if (n < size) throw new InpError('The file is incomplete: the document data is cut short.', 'damaged');
    return out;
  }

  find(name: string): CfbEntry | undefined { return this.entries.find(e => e.type === 2 && e.name === name); }

  read(name: string): Uint8Array {
    const e = this.find(name);
    if (!e) throw new InpError(`The document has no "${name}" data.`);
    if (e.size >= this.miniCutoff) return this.readChain(e.start, e.size);
    const out = new Uint8Array(e.size);
    let s = e.start, n = 0, guard = 0;
    while (s < MAXREG && n < e.size) {
      if (guard++ > this.miniFat.length) throw new InpError('The container is damaged (looping small-stream chain).', 'damaged');
      const part = this.miniStream.subarray(s * this.miniSize, s * this.miniSize + Math.min(this.miniSize, e.size - n));
      if (!part.length) throw new InpError('The container is damaged.', 'damaged');
      out.set(part, n); n += part.length;
      s = this.miniFat[s] ?? END;
    }
    return out;
  }

  /** Returns a new file in which `name` holds `data`. The original bytes are never modified. */
  replace(name: string, data: Uint8Array): Uint8Array {
    const e = this.find(name);
    if (!e) throw new InpError(`The document has no "${name}" data.`);
    if (e.size < this.miniCutoff || data.length < this.miniCutoff) throw new InpError('Documents this small cannot be rewritten safely.');
    const ss = this.sectorSize, per = ss / 4;
    const chain = this.chain(e.start);
    const need = Math.ceil(data.length / ss);
    const fat = this.fat.slice(), fatSectors = this.fatSectors.slice();
    let total = Math.ceil(this.bytes.length / ss) - 1;
    const free: number[] = [];
    for (let i = 0; i < total; i++) if (fat[i] === FREE) free.push(i);
    const allocate = (): number => {
      const f = free.shift();
      if (f !== undefined) return f;
      if (total >= fat.length) {
        // The allocation table itself is full: append a sector for a larger table.
        if (fatSectors.length >= 109) throw new InpError('The document is too large to save in this format.', 'too-large');
        const s = total++;
        fatSectors.push(s);
        for (let i = 0; i < per; i++) fat.push(FREE);
        fat[s] = FATSECT;
      }
      return total++;
    };
    while (chain.length < need) {
      const s = allocate();
      fat[chain[chain.length - 1]] = s; fat[s] = END; chain.push(s);
    }
    if (chain.length > need) {
      for (const s of chain.splice(need)) fat[s] = FREE;
      fat[chain[need - 1]] = END;
    }
    // Drop unused sectors at the end and blank the rest, so deleted text does not linger in the file.
    while (total > 0 && fat[total - 1] === FREE) total--;
    const out = new Uint8Array((total + 1) * ss);
    out.set(this.bytes.subarray(0, Math.min(this.bytes.length, out.length)));
    for (let i = 0; i < total; i++) if (fat[i] === FREE && this.fat[i] !== FREE) out.fill(0, (i + 1) * ss, (i + 2) * ss);
    chain.forEach((s, i) => {
      const o = (s + 1) * ss, part = data.subarray(i * ss, (i + 1) * ss);
      out.set(part, o);
      out.fill(0, o + part.length, o + ss);
    });
    fatSectors.forEach((s, k) => { for (let i = 0; i < per; i++) putU32(out, (s + 1) * ss + 4 * i, fat[k * per + i]); });
    if (fatSectors.length !== this.fatSectors.length) {
      putU32(out, 44, fatSectors.length);
      for (let i = this.fatSectors.length; i < fatSectors.length; i++) putU32(out, 76 + 4 * i, fatSectors[i]);
    }
    putU32(out, e.dirOffset + 120, data.length);
    const unused = fat.slice(0, total).filter(v => v === FREE).length;
    return unused > 64 && u32(out, 68) >= MAXREG ? compact(out, ss, total, fat, fatSectors, this) : out;
  }
}

/** Moves used sectors together so a document that became much shorter also becomes a smaller file. */
function compact(file: Uint8Array, ss: number, total: number, fat: readonly number[], fatSectors: readonly number[], c: Cfb): Uint8Array {
  const to = new Map<number, number>();
  for (let i = 0; i < total; i++) if (fat[i] !== FREE) to.set(i, to.size);
  const move = (s: number): number => (s < MAXREG ? to.get(s)! : s);
  const out = new Uint8Array((to.size + 1) * ss), per = ss / 4;
  out.set(file.subarray(0, ss));
  for (const [from, dest] of to) out.set(file.subarray((from + 1) * ss, (from + 2) * ss), (dest + 1) * ss);
  const next = new Array<number>(fat.length).fill(FREE);
  for (const [from, dest] of to) next[dest] = move(fat[from]);
  fatSectors.forEach((s, k) => {
    const at = move(s);
    putU32(out, 76 + 4 * k, at);
    for (let i = 0; i < per; i++) putU32(out, (at + 1) * ss + 4 * i, next[k * per + i]);
  });
  for (const at of [48, 60]) putU32(out, at, move(u32(file, at)));
  for (const e of c.entries) {
    const inMini = e.type === 2 && u32(file, e.dirOffset + 120) < c.miniCutoff;
    const at = (move(Math.floor(e.dirOffset / ss) - 1) + 1) * ss + (e.dirOffset % ss);
    if (!inMini && e.type !== 1) putU32(out, at + 116, move(u32(file, e.dirOffset + 116)));
  }
  return out;
}
