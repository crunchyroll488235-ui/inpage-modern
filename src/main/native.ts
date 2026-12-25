/** The InPage Modern document (.ipm): the editable model plus the .inp file it came from, so it can still be exported faithfully. */
import { InpDocument, InpError, type DocModel } from '../engine';

const FORMAT = 'inpage-modern-document';
export function packDocument(model: DocModel, source: Uint8Array): string {
  return JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), model, source: Buffer.from(source).toString('base64') });
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const idx = (v: unknown): boolean => v === null || (Number.isInteger(v) && (v as number) >= 0);
function validRun(r: Record<string, unknown>): boolean {
  return idx(r.src) && [r.urdu, r.latin, r.color].every(v => Number.isInteger(v) && (v as number) >= 0) && num(r.size) && r.size > 0 && r.size <= 1000 && num(r.tracking) && typeof r.bold === 'boolean' && typeof r.italic === 'boolean';
}
export function unpackDocument(text: string): { model: DocModel; source: InpDocument } {
  let j: { format?: string; version?: number; model?: DocModel; source?: string };
  try { j = JSON.parse(text); } catch { throw new InpError('This InPage Modern document is damaged and could not be read.', 'damaged'); }
  if (j?.format !== FORMAT || !j.model || typeof j.source !== 'string') throw new InpError('This is not an InPage Modern document.', 'not-inpage');
  if (j.version !== 1) throw new InpError('This document was made by a newer version of InPage Modern.', 'newer-version');
  const m = j.model;
  const ok = Array.isArray(m.paragraphs) && m.paragraphs.length > 0 && Array.isArray(m.fonts) && Array.isArray(m.colors) && m.page && Object.values(m.page).every(num)
    && m.paragraphs.every(p => idx(p.src) && [0, 1, 2, 3, 4].includes(p.align) && typeof p.pageBreak === 'boolean' && [p.right, p.left, p.first, p.lineHeight, p.before, p.after].every(num)
      && Array.isArray(p.runs) && validRun(p.end as never) && p.runs.every(r => typeof r.text === 'string' && validRun(r as never)))
    && m.colors.every(c => /^#[0-9a-f]{6}$/i.test(c.rgb));
  if (!ok) throw new InpError('This InPage Modern document is damaged and could not be read.', 'damaged');
  return { model: m, source: new InpDocument(new Uint8Array(Buffer.from(j.source, 'base64'))) };
}
