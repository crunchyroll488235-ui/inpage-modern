/** Little-endian helpers with explicit bounds checks. All reads throw InpError rather than run past the data. */
export class InpError extends Error {
  constructor(message: string, readonly code: string = 'format') { super(message); this.name = 'InpError'; }
}

export function u16(b: Uint8Array, o: number): number {
  if (o < 0 || o + 2 > b.length) throw new InpError(`Read past end of data at ${o}`);
  return b[o] | (b[o + 1] << 8);
}
export function u32(b: Uint8Array, o: number): number {
  if (o < 0 || o + 4 > b.length) throw new InpError(`Read past end of data at ${o}`);
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}
export function i32(b: Uint8Array, o: number): number { return u32(b, o) | 0; }
export function putU16(b: Uint8Array, o: number, v: number): void { b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; }
export function putU32(b: Uint8Array, o: number, v: number): void {
  b[o] = v & 255; b[o + 1] = (v >>> 8) & 255; b[o + 2] = (v >>> 16) & 255; b[o + 3] = (v >>> 24) & 255;
}
export function le16(v: number): number[] { return [v & 255, (v >>> 8) & 255]; }
export function le32(v: number): number[] { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
export function concat(parts: ReadonlyArray<Uint8Array | number[]>): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export function cString(b: Uint8Array): string {
  let s = '';
  for (const c of b) { if (c === 0) break; s += String.fromCharCode(c); }
  return s;
}
