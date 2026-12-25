import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ParaAttrs } from '../editor/schema';
import { PHONETIC, ROWS } from '../editor/keyboard';

export function Modal({ title, children, onClose, onOk, ok = 'OK' }: { title: string; children: ReactNode; onClose(): void; onOk?(): void; ok?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current!.showModal(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); onClose(); }}>
      <form method="dialog" onSubmit={e => { e.preventDefault(); (onOk ?? onClose)(); }}>
        <h2>{title}</h2><div className="body">{children}</div>
        <footer>{onOk && <button type="button" className="plain" onClick={onClose}>Cancel</button>}<button type="submit" className="plain main">{onOk ? ok : 'Close'}</button></footer>
      </form>
    </dialog>
  );
}

const FIELDS: [keyof ParaAttrs, string, number, number][] = [
  ['right', 'Indent from right (pt)', 0, 1000], ['left', 'Indent from left (pt)', 0, 1000], ['first', 'First line indent (pt)', -1000, 1000],
  ['lineHeight', 'Line height (pt, 0 = automatic)', 0, 400], ['before', 'Space before (pt)', 0, 400], ['after', 'Space after (pt)', 0, 400],
];
export function ParagraphDialog({ para, onApply, onClose }: { para: Partial<ParaAttrs>; onApply(p: Partial<ParaAttrs>): void; onClose(): void }) {
  const show = (v: unknown): string => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : '');
  const [v, set] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, show(para[k])])));
  const apply = (): void => {
    const patch: Record<string, number> = {};
    for (const [k, , min, max] of FIELDS) { const n = Number(v[k]); if (v[k] !== '' && Number.isFinite(n) && v[k] !== show(para[k])) patch[k] = Math.max(min, Math.min(max, n)); }
    if (Object.keys(patch).length) onApply(patch as Partial<ParaAttrs>);
    onClose();
  };
  return (
    <Modal title="Paragraph" onClose={onClose} onOk={apply}>
      {FIELDS.map(([k, label, min, max]) => <label className="row" key={k}><span>{label}</span><input name={k} type="number" step="any" min={min} max={max} value={v[k]} placeholder="mixed" onChange={e => set({ ...v, [k]: e.target.value })} /></label>)}
    </Modal>
  );
}

export function GoToDialog({ page, pages, onGo, onClose }: { page: number; pages: number; onGo(p: number): void; onClose(): void }) {
  const [n, set] = useState(String(page + 1));
  return <Modal title="Go to Page" ok="Go" onClose={onClose} onOk={() => { onGo(Number(n) - 1); onClose(); }}><label className="row"><span>Page (1–{pages})</span><input type="number" min={1} max={pages} required value={n} autoFocus onChange={e => set(e.target.value)} /></label></Modal>;
}

export function KeyboardDialog({ onClose }: { onClose(): void }) {
  const name = (c: string | undefined): string => (c && /[\u0610-\u061a\u064b-\u065f\u0670]/.test(c) ? `ـ${c}` : c ?? '');
  return (
    <Modal title="Urdu phonetic keyboard" onClose={onClose}>
      <div className="keys">{ROWS.map((row, i) => <div key={row}>{[...row].map(k => <span className="key" key={k}><b>{i < 3 ? k.toUpperCase() : k}</b><i title={i < 3 ? 'With Shift' : ''}>{i < 3 ? name(PHONETIC[k.toUpperCase()]) : ''}</i><b /><i>{name(PHONETIC[k])}</i></span>)}</div>)}</div>
      <span>Lower letter: key alone. Upper letter: with Shift. Ctrl+Space switches between Urdu and English.</span>
    </Modal>
  );
}

interface LocalFont { family: string; fullName: string; style: string }
export function FontDialog({ current, onPick, onClose }: { current: string | null; onPick(name: string | null): void; onClose(): void }) {
  const [list, setList] = useState<string[] | null>(null), [pick, setPick] = useState(current);
  useEffect(() => {
    const query = (window as unknown as { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
    (query ? query() : Promise.resolve([])).then(f => setList([...new Set(f.filter(x => /nast|noor|jameel|alvi|fajer|faiz|mehr/i.test(x.family)).map(x => x.fullName))].sort())).catch(() => setList([]));
  }, []);
  return (
    <Modal title="Nastaliq display font" onClose={onClose} onOk={() => { onPick(pick); onClose(); }}>
      <span>Used to draw text that InPage sets in Noori Nastaliq. The document itself keeps its InPage font.</span>
      <div className="fonts">
        <label><input type="radio" name="font" checked={pick === null} onChange={() => setPick(null)} />Noto Nastaliq Urdu (included)</label>
        {list?.map(f => <label key={f}><input type="radio" name="font" checked={pick === f} onChange={() => setPick(f)} />{f}</label>)}
      </div>
      {list && !list.length && <span>No other Nastaliq fonts were found on this computer.</span>}
    </Modal>
  );
}
