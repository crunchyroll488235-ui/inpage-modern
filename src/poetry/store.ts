/** All poetry in one local SQLite file. Every change to a couplet keeps the earlier wording. */
import { DatabaseSync } from 'node:sqlite';
import type { Batch, Couplet, CoupletPatch, NewCouplet, NewSection, Quran, Section, Status, SurahContent, SurahProgress, Version } from './types';

type Row = Record<string, string | number | null>;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS sections (id INTEGER PRIMARY KEY, surah INTEGER NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL, theme TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS sections_surah ON sections(surah, first);
CREATE TABLE IF NOT EXISTS couplets (id INTEGER PRIMARY KEY, surah INTEGER NOT NULL, from_ayah INTEGER NOT NULL, to_ayah INTEGER NOT NULL, position REAL NOT NULL,
  a TEXT NOT NULL, b TEXT NOT NULL, origin TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft',
  reviewer TEXT NOT NULL DEFAULT '', reviewed_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL, batch_key TEXT UNIQUE, batch_revision INTEGER NOT NULL DEFAULT 0, touched INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS couplets_surah ON couplets(surah, from_ayah, position);
CREATE TABLE IF NOT EXISTS versions (id INTEGER PRIMARY KEY, couplet INTEGER NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL, saved_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS versions_couplet ON versions(couplet, id);
CREATE TABLE IF NOT EXISTS removed (batch_key TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

const toCouplet = (r: Row): Couplet => ({
  id: r.id as number, surah: r.surah as number, from: r.from_ayah as number, to: r.to_ayah as number, position: r.position as number, a: r.a as string, b: r.b as string,
  origin: r.origin as Couplet['origin'], source: r.source as string, note: r.note as string, status: r.status as Status, reviewer: r.reviewer as string, reviewedAt: r.reviewed_at as string, updatedAt: r.updated_at as string,
});
const now = (): string => new Date().toISOString();

export class PoetryStore {
  private readonly db: DatabaseSync;
  /** `burst`: edits this close together (ms) count as one, so typing does not fill the history. */
  constructor(path: string, private readonly quran: Quran, private readonly burst = 120_000) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    const version = (this.db.prepare('PRAGMA user_version').get() as Row).user_version as number;
    if (version > 1) throw new Error('This poetry collection was made by a newer version of InPage Modern.');
    this.db.exec(SCHEMA);
    this.db.exec('PRAGMA user_version = 1');
    if (!this.get('structure')) this.tx(() => {
      // Every surah starts divided at its rukūʿ, the traditional thematic units.
      const add = this.db.prepare('INSERT INTO sections (surah, first, last, label) VALUES (?, ?, ?, ?)');
      for (const s of quran.surahs) {
        const starts = quran.ruku.filter(r => r[0] === s.n).map(r => r[1]);
        starts.forEach((first, i) => add.run(s.n, first, (starts[i + 1] ?? s.ayahs + 1) - 1, starts.length > 1 ? `Ruku ${i + 1}` : ''));
      }
      this.set('structure', '1');
    });
  }
  close(): void { this.db.close(); }
  private tx<T>(f: () => T): T { this.db.exec('BEGIN'); try { const r = f(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  private get(key: string): string | undefined { return (this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as Row | undefined)?.value as string | undefined; }
  private set(key: string, value: string): void { this.db.prepare('INSERT INTO meta VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value); }
  private one(id: number): Couplet { const r = this.db.prepare('SELECT * FROM couplets WHERE id = ?').get(id) as Row | undefined; if (!r) throw new Error('That couplet no longer exists.'); return toCouplet(r); }
  private check(surah: number, from: number, to: number): void {
    const s = this.quran.surahs[surah - 1];
    if (!s || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to > s.ayahs) throw new Error('That ayah reference does not exist.');
  }

  progress(): SurahProgress[] {
    const rows = this.db.prepare("SELECT surah, from_ayah, to_ayah, status FROM couplets WHERE a <> '' AND b <> ''").all() as Row[];
    const by = new Map<number, Row[]>();
    for (const r of rows) { const l = by.get(r.surah as number); if (l) l.push(r); else by.set(r.surah as number, [r]); }
    return this.quran.surahs.map(s => {
      const list = by.get(s.n) ?? [], state = new Uint8Array(s.ayahs + 1); // 0 no verse, 1 every couplet approved, 2 something not approved
      for (const r of list) for (let v = Math.max(1, r.from_ayah as number); v <= (r.to_ayah as number); v++) state[v] = r.status === 'reviewed' && state[v] !== 2 ? 1 : 2;
      let covered = 0, reviewed = 0;
      for (let v = 1; v <= s.ayahs; v++) { if (state[v]) covered++; if (state[v] === 1) reviewed++; }
      return { n: s.n, covered, reviewed, couplets: list.length, questions: list.filter(r => r.status === 'question').length };
    });
  }
  surah(n: number): SurahContent {
    return {
      sections: this.db.prepare('SELECT * FROM sections WHERE surah = ? ORDER BY first').all(n) as unknown as Section[],
      couplets: (this.db.prepare('SELECT * FROM couplets WHERE surah = ? ORDER BY from_ayah, position, id').all(n) as Row[]).map(toCouplet),
    };
  }

  private insert(c: NewCouplet, position: number, revision = 0): number {
    this.check(c.surah, c.from, c.to);
    const r = this.db.prepare('INSERT INTO couplets (surah, from_ayah, to_ayah, position, a, b, origin, source, note, status, updated_at, batch_key, batch_revision) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(c.surah, c.from, c.to, position, c.a, c.b, c.origin, c.source, c.note ?? '', c.note ? 'question' : 'draft', now(), c.key ?? null, revision);
    return Number(r.lastInsertRowid);
  }
  /** Adds an empty couplet for an ayah, after the ones already there. */
  add(surah: number, ayah: number): Couplet {
    const max = this.db.prepare('SELECT MAX(position) AS p FROM couplets WHERE surah = ?').get(surah) as Row;
    return this.one(this.insert({ surah, from: ayah, to: ayah, a: '', b: '', origin: 'person', source: '' }, Number(max.p ?? 0) + 1));
  }
  /** Saves new wording. The old wording goes to the history, and an approved couplet needs approving again. */
  edit(id: number, patch: CoupletPatch): Couplet {
    return this.tx(() => {
      const old = this.one(id), next = { ...old, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as Couplet;
      this.check(old.surah, next.from, next.to);
      const words = next.a !== old.a || next.b !== old.b, refs = next.from !== old.from || next.to !== old.to;
      const last = this.db.prepare('SELECT saved_at FROM versions WHERE couplet = ? ORDER BY id DESC LIMIT 1').get(id) as Row | undefined;
      if (words && (old.a || old.b) && !(last && Date.now() - Date.parse(last.saved_at as string) < this.burst)) this.db.prepare('INSERT INTO versions (couplet, a, b, saved_at) VALUES (?, ?, ?, ?)').run(id, old.a, old.b, now());
      const reset = (words || refs) && old.status === 'reviewed';
      this.db.prepare('UPDATE couplets SET a = ?, b = ?, from_ayah = ?, to_ayah = ?, source = ?, note = ?, status = ?, reviewer = ?, reviewed_at = ?, updated_at = ?, touched = 1 WHERE id = ?')
        .run(next.a, next.b, next.from, next.to, next.source, next.note, reset ? 'draft' : old.status, reset ? '' : old.reviewer, reset ? '' : old.reviewedAt, now(), id);
      return this.one(id);
    });
  }
  setStatus(ids: readonly number[], status: Status, reviewer: string): void {
    if (status === 'reviewed' && !reviewer.trim()) throw new Error('A reviewer’s name is needed to approve verse.');
    const s = this.db.prepare("UPDATE couplets SET status = ?, reviewer = ?, reviewed_at = ?, touched = 1 WHERE id = ? AND (? <> 'reviewed' OR (a <> '' AND b <> ''))");
    this.tx(() => { for (const id of ids) s.run(status, status === 'reviewed' ? reviewer.trim() : '', status === 'reviewed' ? now() : '', id, status); });
  }
  remove(id: number): void {
    this.tx(() => {
      const r = this.db.prepare('SELECT batch_key FROM couplets WHERE id = ?').get(id) as Row | undefined;
      if (r?.batch_key) this.db.prepare('INSERT OR IGNORE INTO removed VALUES (?)').run(r.batch_key);
      this.db.prepare('DELETE FROM couplets WHERE id = ?').run(id);
      this.db.prepare('DELETE FROM versions WHERE couplet = ?').run(id);
    });
  }
  versions(id: number): Version[] { return (this.db.prepare('SELECT * FROM versions WHERE couplet = ? ORDER BY id DESC').all(id) as Row[]).map(r => ({ id: r.id as number, a: r.a as string, b: r.b as string, savedAt: r.saved_at as string })); }
  setTheme(section: number, theme: string): void { this.db.prepare('UPDATE sections SET theme = ? WHERE id = ?').run(theme.trim(), section); }

  private sectionsFor(surah: number, list: readonly NewSection[]): void {
    this.db.prepare('DELETE FROM sections WHERE surah = ?').run(surah);
    const add = this.db.prepare('INSERT INTO sections (surah, first, last, theme, label) VALUES (?, ?, ?, ?, ?)');
    for (const s of list) add.run(surah, s.first, s.last, s.theme, s.label);
  }
  /**
   * Brings in drafts supplied with the program. Anything a person has edited, approved or deleted is left alone, and
   * a surah that already holds imported verse is not touched at all.
   */
  applyBatch(b: Batch): { added: number; updated: number } {
    if (Number(this.get(`batch${b.batch}`) ?? 0) >= b.revision) return { added: 0, updated: 0 };
    return this.tx(() => {
      let added = 0, updated = 0;
      const surahs = [...new Set(b.couplets.map(c => c.surah))];
      for (const n of surahs) {
        const has = this.db.prepare("SELECT SUM(origin = 'imported') AS imported, COUNT(*) AS total FROM couplets WHERE surah = ?").get(n) as Row;
        if (Number(has.imported ?? 0) > 0) continue;
        if (!has.total) this.sectionsFor(n, b.sections.filter(s => s.surah === n));
        b.couplets.filter(c => c.surah === n).forEach((c, i) => {
          const old = this.db.prepare('SELECT id, touched FROM couplets WHERE batch_key = ?').get(c.key) as Row | undefined;
          if (old) {
            if (old.touched) return;
            this.db.prepare('UPDATE couplets SET a = ?, b = ?, source = ?, note = ?, status = ?, position = ?, batch_revision = ?, updated_at = ? WHERE id = ?').run(c.a, c.b, c.source, c.note ?? '', c.note ? 'question' : 'draft', i + 1, b.revision, now(), old.id);
            updated++;
          } else if (!this.db.prepare('SELECT 1 FROM removed WHERE batch_key = ?').get(c.key)) { this.insert(c, i + 1, b.revision); added++; }
        });
      }
      this.set(`batch${b.batch}`, String(b.revision));
      return { added, updated };
    });
  }
  /** Stores verse read from a document. Refuses to mix two imports of the same surah unless told to replace. */
  importSurah(surah: number, sections: readonly NewSection[], couplets: readonly NewCouplet[], replace: boolean): void {
    this.tx(() => {
      const n = (this.db.prepare('SELECT COUNT(*) AS n FROM couplets WHERE surah = ?').get(surah) as Row).n as number;
      if (n && !replace) throw new Error('This surah already has verse.');
      this.db.prepare('DELETE FROM versions WHERE couplet IN (SELECT id FROM couplets WHERE surah = ?)').run(surah);
      this.db.prepare('DELETE FROM couplets WHERE surah = ?').run(surah);
      this.sectionsFor(surah, sections);
      couplets.forEach((c, i) => this.insert(c, i + 1));
    });
  }
  /** A complete copy in one file, safe to make while the program is running. */
  backupTo(path: string): void { this.db.prepare('VACUUM INTO ?').run(path); }
}
