/** One open document. Decides where it may be saved and in which format. */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import { InpDocument, InpError, type DocModel, type LineBreaks } from '../engine';
import { backup, samePath, writeSafely, type RecoveryRecord } from './files';
import { packDocument, unpackDocument } from './native';

export type Kind = 'inp' | 'ipm' | 'new';
export class Session {
  readonly id = randomUUID();
  dirty = false;
  recovered = false;
  /** The content did not come from a saved file, so it counts as unsaved from the start. */
  made = false;
  private constructor(public name: string, public path: string | null, readonly original: string | null, readonly source: InpDocument, public model: DocModel) {}

  static blank(template: Uint8Array): Session {
    const d = new InpDocument(template);
    return new Session('Untitled', null, null, d, d.model);
  }
  /** A new, unsaved document made by another part of the program. */
  static made(template: Uint8Array, name: string, model: DocModel): Session {
    const s = new Session(name, null, null, new InpDocument(template), model);
    s.dirty = true; s.recovered = false; s.made = true;
    return s;
  }
  static async open(path: string): Promise<Session> {
    const data = await readFile(path), name = basename(path);
    if (extname(path).toLowerCase() === '.ipm') {
      const { model, source } = unpackDocument(data.toString('utf8'));
      return new Session(name, path, null, source, model);
    }
    const d = new InpDocument(new Uint8Array(data));
    return new Session(name, path, path, d, d.model);
  }
  static recover(r: RecoveryRecord): Session {
    const { model, source } = unpackDocument(r.document);
    const s = new Session(r.name, r.path, r.original, source, model);
    s.dirty = true; s.recovered = true;
    return s;
  }

  /** An .inp that was opened is never written to; the first save has to go somewhere else. */
  isProtected(path: string): boolean { return this.original !== null && samePath(path, this.original); }
  get needsNewName(): boolean { return this.path === null || this.isProtected(this.path); }
  get suggestedName(): string {
    const stem = basename(this.name, extname(this.name));
    if (this.path === null) return `${stem}.${this.source.readOnlyReason ? 'ipm' : 'inp'}`;
    return this.isProtected(this.path) ? `${stem} - edited.${this.source.readOnlyReason ? 'ipm' : 'inp'}` : basename(this.path);
  }

  async write(path: string, model: DocModel, breaks: LineBreaks, backups: string): Promise<{ message: string; caution?: string }> {
    if (this.isProtected(path)) throw new InpError('The original InPage file is protected. Choose another name so it stays as it is.', 'protected');
    let data: Uint8Array | string, message: string, caution: string | undefined;
    if (extname(path).toLowerCase() === '.inp') {
      const r = this.source.save(model, breaks);
      data = r.bytes;
      message = `Saved as an InPage file: ${basename(path)}`;
      const notes: string[] = [];
      if (r.lost.length) notes.push(`InPage has no code for these characters, so they are not in the file: ${r.lost.slice(0, 12).join(' ')}`);
      if (r.pagesAfter > r.pagesBefore && this.path !== null) notes.push(`${r.pagesAfter - r.pagesBefore} page(s) were added. Adding pages has not been confirmed in InPage 2009 yet, so open the file there before relying on it`);
      if (notes.length) caution = `${notes.join('. ')}.`;
    } else {
      data = packDocument(model, this.source.file);
      message = `Saved: ${basename(path)}`;
    }
    await backup(path, backups);
    await writeSafely(path, data);
    this.path = path; this.name = basename(path); this.model = model; this.dirty = false;
    return { message, caution };
  }

  recovery(model: DocModel): RecoveryRecord {
    return { id: this.id, name: this.name, path: this.path, original: this.original, savedAt: new Date().toISOString(), document: packDocument(model, this.source.file) };
  }
}
