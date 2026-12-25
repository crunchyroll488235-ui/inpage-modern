import { useCallback, useEffect, useRef, useState } from 'react';
import type { Bridge, Command, OpenedDocument, Settings } from '../../main/ipc';
import type { Align } from '../../engine/style';
import { PageEditor, type Snapshot } from '../editor/editor';
import { isLatinFont } from '../editor/fonts';
import { typeUrduInto } from '../editor/keyboard';
import { DESK_GAP, PX } from '../editor/pagination';
import { FontDialog, GoToDialog, KeyboardDialog, ParagraphDialog } from './Dialogs';
import { Icon } from './icons';

declare global { interface Window { inpage: Bridge; pageEditor?: PageEditor } }
const api = window.inpage;
const SIZES = [8, 9, 10, 11, 12, 14, 15, 16, 18, 20, 22, 24, 28, 32, 36, 48, 60, 72];
const ALIGNS: [Align, string, string][] = [[1, 'right', 'Align right'], [2, 'center', 'Centre'], [0, 'left', 'Align left'], [3, 'justify', 'Justify'], [4, 'full', 'Justify fully, last line too (verse)']];
type Dialog = 'paragraph' | 'goto' | 'keyboard' | 'font' | null;
interface Note { kind: 'info' | 'good' | 'bad'; text: string }

export function App() {
  const host = useRef<HTMLDivElement>(null), desk = useRef<HTMLDivElement>(null), editor = useRef<PageEditor>(null as never);
  const [doc, setDoc] = useState<OpenedDocument | null>(null), [snap, setSnap] = useState<Snapshot | null>(null);
  const [zoom, setZoom] = useState(1), [urdu, setUrdu] = useState(true), [ruler, setRuler] = useState(true), [marks, setMarks] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null), [note, setNote] = useState<Note | null>(null), [busy, setBusy] = useState<string | null>('Opening…');
  const [find, setFind] = useState<null | 'find' | 'replace'>(null), [query, setQuery] = useState(''), [swap, setSwap] = useState(''), [ignoreMarks, setIgnoreMarks] = useState(true);
  const settings = useRef<Settings>(null as never), findBox = useRef<HTMLInputElement>(null);

  const say = (kind: Note['kind'], text: string): void => setNote({ kind, text });

  useEffect(() => {
    let live = true;
    void (async () => {
      const [d, s] = await Promise.all([api.open(), api.settings()]);
      if (!live) return;
      settings.current = s;
      const e = new PageEditor(d.model, host.current!);
      e.urdu = s.keyboard === 'urdu';
      editor.current = e; window.pageEditor = e;
      e.onChange = x => { setSnap(x); };
      e.onScrollTo = p => desk.current!.scrollTo({ top: p * e.pageStep * e.scale });
      e.onEscape = () => closeFind();
      setDoc(d); setZoom(s.zoom); setUrdu(e.urdu); e.scale = s.zoom;
      await new Promise(r => requestAnimationFrame(r));
      await e.start(s.nastaliqFont);
      if (d.made) e.forceDirty();
      if (d.recovered) { e.forceDirty(); say('info', 'Recovered unsaved work. Save it to keep it.'); }
      else if (d.readOnlyReason) say('info', `${d.readOnlyReason} You can edit it and save it as an InPage Modern document or PDF.`);
      setBusy(null);
      e.view.focus();
    })().catch(err => { setBusy(null); say('bad', `The document could not be shown: ${(err as Error).message}`); });
    return () => { live = false; };
  }, []);

  // Tell the main process about unsaved changes, and keep a recovery copy.
  const dirty = snap?.dirty ?? false;
  useEffect(() => { if (!busy) api.setDirty(dirty); }, [dirty, busy]);
  useEffect(() => {
    if (!dirty) return;
    let last: unknown = null;
    const tick = (): void => { const e = editor.current; if (e.view.state.doc !== last) { last = e.view.state.doc; void api.autosave(e.model()); } };
    const first = setTimeout(tick, 2000), timer = setInterval(tick, 15000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [dirty]);

  const save = useCallback(async (saveAs: boolean): Promise<boolean> => {
    const e = editor.current;
    setBusy('Saving…');
    try {
      const r = await api.save({ model: e.model(), breaks: e.breaks(), saveAs });
      if (!r.ok) { if (r.error) say('bad', `Not saved. ${r.error}`); return false; }
      e.markSaved();
      setDoc(d => (d ? { ...d, name: r.name ?? d.name } : d));
      say(r.caution ? 'info' : 'good', [r.message, r.caution].filter(Boolean).join('. '));
      return true;
    } catch (err) { say('bad', `Not saved. ${(err as Error).message}`); return false; } finally { setBusy(null); e.view.focus(); }
  }, []);
  const output = useCallback(async (kind: 'print' | 'pdf' | 'preview') => {
    const e = editor.current, p = e.base.page;
    setBusy(kind === 'print' ? 'Preparing to print…' : 'Preparing pages…');
    try { const r = await api.output(kind, e.printHtml(), { width: p.width, height: p.height }); if (r.message) say(r.ok ? 'good' : 'bad', r.message); }
    catch (err) { say('bad', (err as Error).message); } finally { setBusy(null); }
  }, []);

  const applyZoom = useCallback((z: number) => {
    const e = editor.current, d = desk.current!, next = Math.max(0.25, Math.min(4, Math.round(z * 100) / 100)), at = d.scrollTop / e.scale;
    e.scale = next; setZoom(next); void api.setSettings({ zoom: next });
    requestAnimationFrame(() => { d.scrollTop = at * next; });
  }, []);
  const setKeyboard = useCallback((on: boolean) => { editor.current.urdu = on; setUrdu(on); void api.setSettings({ keyboard: on ? 'urdu' : 'english' }); editor.current.view.focus(); }, []);
  const openFind = (mode: 'find' | 'replace'): void => { setFind(mode); setTimeout(() => findBox.current?.select()); };
  const closeFind = (): void => { setFind(null); editor.current.search('', true); editor.current.view.focus(); };

  const run = useCallback((c: Command): void => {
    const e = editor.current;
    if (!e?.view) return;
    const page = e.viewPage, size = (by: number) => e.setRun(r => ({ size: Math.max(4, Math.min(400, r.size + by)) }));
    const field = document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
    switch (c) {
      case 'save': void save(false); break; case 'save-as': void save(true); break;
      case 'print': case 'pdf': case 'preview': void output(c); break;
      case 'undo': if (field) document.execCommand('undo'); else e.undo(); break;
      case 'redo': if (field) document.execCommand('redo'); else e.redo(); break;
      case 'select-all': if (field) field.select(); else e.selectAll(); break;
      case 'find': openFind('find'); break; case 'replace': openFind('replace'); break;
      case 'bold': case 'italic': e.toggle(c); break;
      case 'align-0': case 'align-1': case 'align-2': case 'align-3': case 'align-4': e.setPara({ align: Number(c.slice(6)) as Align }); break;
      case 'size-up': size(1); break; case 'size-down': size(-1); break;
      case 'zoom-in': applyZoom(e.scale + 0.1); break; case 'zoom-out': applyZoom(e.scale - 0.1); break; case 'zoom-100': applyZoom(1); break;
      case 'zoom-width': applyZoom((desk.current!.clientWidth - 40) / (e.base.page.width * PX)); break;
      case 'toggle-ruler': setRuler(v => !v); break; case 'toggle-marks': setMarks(v => !v); break;
      case 'page-first': e.goTo(0); break; case 'page-prev': e.goTo(page - 1); break; case 'page-next': e.goTo(page + 1); break; case 'page-last': e.goTo(Infinity); break;
      case 'goto-page': setDialog('goto'); break; case 'page-break': e.pageBreak(); break; case 'keyboard': setKeyboard(!e.urdu); break; case 'keyboard-map': setDialog('keyboard'); break;
      case 'display-font': setDialog('font'); break; case 'paragraph': setDialog('paragraph'); break;
    }
  }, [applyZoom, output, save, setKeyboard]);
  useEffect(() => { api.onCommand(run); api.onSaveAndClose(() => void save(false).then(ok => { if (ok) api.closeReady(); })); }, []);

  const onScroll = (): void => {
    const e = editor.current, d = desk.current!;
    if (!e?.view) return;
    const p = Math.max(0, Math.min(e.pager.layout.pages.length - 1, Math.floor((d.scrollTop / e.scale + d.clientHeight / e.scale / 2) / e.pageStep)));
    if (p !== e.viewPage) { e.viewPage = p; e.notify(); }
  };

  const e = editor.current, page = doc?.model.page, pages = snap?.pages ?? 1;
  const urduFonts = doc?.model.fonts.map((f, i) => ({ f, i })).filter(x => x.f && !isLatinFont(x.f)) ?? [], latinFonts = doc?.model.fonts.map((f, i) => ({ f, i })).filter(x => x.f && isLatinFont(x.f)) ?? [];
  const Tool = ({ icon, label, c, off, on }: { icon: string; label: string; c?: Command; off?: boolean; on?: () => void }) =>
    <button className="tool" title={label} aria-label={label} disabled={off} onMouseDown={x => x.preventDefault()} onClick={() => (on ? on() : run(c!))}><Icon name={icon} /></button>;
  const width = (page?.width ?? 595) * PX, step = ((page?.height ?? 842) + DESK_GAP) * PX, total = pages * step - DESK_GAP * PX;

  return (
    <div className="app">
      <div className="bar" role="toolbar" aria-label="Standard">
        <Tool icon="new" label="New (Ctrl+N)" on={() => api.app('new')} /><Tool icon="open" label="Open (Ctrl+O)" on={() => api.app('open')} /><Tool icon="save" label="Save (Ctrl+S)" c="save" />
        <i className="sep" /><Tool icon="print" label="Print (Ctrl+P)" c="print" /><Tool icon="preview" label="Print preview" c="preview" /><Tool icon="pdf" label="Export as PDF" c="pdf" />
        <i className="sep" /><Tool icon="undo" label="Undo (Ctrl+Z)" c="undo" off={!snap?.canUndo} /><Tool icon="redo" label="Redo (Ctrl+Y)" c="redo" off={!snap?.canRedo} />
        <i className="sep" /><Tool icon="find" label="Find (Ctrl+F)" c="find" />
        <i className="sep" /><button className="tool" title="Open the Punjabi Poetry collection" onMouseDown={x => x.preventDefault()} onClick={() => api.app('poetry')}>Punjabi Poetry</button>
      </div>
      <div className="bar" role="toolbar" aria-label="Formatting">
        <label className="field">Urdu font<select aria-label="Urdu font" value={snap?.run.urdu ?? ''} onChange={x => e.setRun({ urdu: Number(x.target.value) })}>{snap?.run.urdu === undefined && <option value="" />}{urduFonts.map(x => <option key={x.i} value={x.i}>{x.f}</option>)}</select></label>
        <label className="field">Latin font<select aria-label="Latin font" value={snap?.run.latin ?? ''} onChange={x => e.setRun({ latin: Number(x.target.value) })}>{snap?.run.latin === undefined && <option value="" />}{latinFonts.map(x => <option key={x.i} value={x.i}>{x.f}</option>)}</select></label>
        <label className="field">Size<select aria-label="Font size" value={snap?.run.size ?? ''} onChange={x => e.setRun({ size: Number(x.target.value) })}>{snap?.run.size === undefined && <option value="" />}{[...new Set([...SIZES, ...(snap?.run.size ? [snap.run.size] : [])])].sort((a, b) => a - b).map(s => <option key={s} value={s}>{s}</option>)}</select></label>
        <i className="sep" />
        <button className="tool" title="Bold (Ctrl+B)" aria-label="Bold" aria-pressed={!!snap?.run.bold} onMouseDown={x => x.preventDefault()} onClick={() => run('bold')}><b>B</b></button>
        <button className="tool" title="Italic (Ctrl+I)" aria-label="Italic" aria-pressed={!!snap?.run.italic} onMouseDown={x => x.preventDefault()} onClick={() => run('italic')}><em>I</em></button>
        <span className="swatches" role="group" aria-label="Text colour">{doc?.model.colors.map((c, i) => i > 0 && <button key={i} className="swatch" style={{ background: c.rgb }} title={c.name} aria-label={c.name} aria-pressed={snap?.run.color === i} onMouseDown={x => x.preventDefault()} onClick={() => e.setRun({ color: i })} />)}</span>
        <i className="sep" />
        {ALIGNS.map(([a, icon, label]) => <button key={a} className="tool" title={label} aria-label={label} aria-pressed={snap?.para.align === a} onMouseDown={x => x.preventDefault()} onClick={() => e.setPara({ align: a })}><Icon name={icon} /></button>)}
        <i className="sep" /><Tool icon="para" label="Paragraph…" c="paragraph" />
      </div>
      <div>{find && <div className="find" role="search">
        <input ref={findBox} type="text" dir="rtl" aria-label="Find" placeholder="Find" value={query} onChange={x => { setQuery(x.target.value); e.search(x.target.value, ignoreMarks); }} onKeyDown={x => { if (x.key === 'Enter') { x.preventDefault(); e.step(x.shiftKey ? -1 : 1); } if (x.key === 'Escape') closeFind(); const v = urdu ? typeUrduInto(x) : null; if (v !== null) { setQuery(v); e.search(v, ignoreMarks); } }} />
        {find === 'replace' && <input type="text" dir="rtl" aria-label="Replace with" placeholder="Replace with" value={swap} onChange={x => setSwap(x.target.value)} onKeyDown={x => { if (x.key === 'Escape') closeFind(); const v = urdu ? typeUrduInto(x) : null; if (v !== null) setSwap(v); }} />}
        <button className="plain" onClick={() => e.step(-1)} disabled={!snap?.matches}>Previous</button><button className="plain" onClick={() => e.step(1)} disabled={!snap?.matches}>Next</button>
        {find === 'replace' && <><button className="plain" disabled={!snap?.matches} onClick={() => e.replace(swap, false)}>Replace</button><button className="plain" disabled={!snap?.matches} onClick={() => say('good', `Replaced ${e.replace(swap, true)}. Ctrl+Z puts them back.`)}>Replace All</button></>}
        <label className="field"><input type="checkbox" checked={ignoreMarks} onChange={x => { setIgnoreMarks(x.target.checked); e.search(query, x.target.checked); }} />Ignore vowel marks (اعراب)</label>
        <span role="status">{query ? (snap?.matches ? `${snap.match + 1} of ${snap.matches}` : 'Not found') : ''}</span><span style={{ flex: 1 }} /><Tool icon="close" label="Close" on={closeFind} />
      </div>}</div>
      <div>{note && <div className={`notice ${note.kind}`} role="status"><span>{note.text}</span><Tool icon="close" label="Dismiss" on={() => setNote(null)} /></div>}</div>
      <div className={`desk ${marks ? 'marks' : ''}`} ref={desk} onScroll={onScroll}>
        {ruler && page && <div className="ruler" style={{ minWidth: width * zoom }}><Ruler page={page} zoom={zoom} /></div>}
        <div className="stage" style={{ width: width * zoom, height: total * zoom }}>
          <div className="sheets" style={{ transform: `scale(${zoom})`, width, height: total }}>
            {page && Array.from({ length: pages }, (_, i) => <div key={i} className="sheet" style={{ top: i * step, width: `${page.width}pt`, height: `${page.height}pt` }}>
              <div className="area" style={{ left: `${page.left}pt`, right: `${page.right}pt`, top: `${page.top}pt`, bottom: `${page.bottom}pt` }} />
              {doc?.model.pageNumbers && <div className="folio" style={{ left: `${doc.model.pageNumbers.x}pt`, top: `${doc.model.pageNumbers.y}pt`, width: `${doc.model.pageNumbers.width}pt`, fontSize: `${doc.model.pageNumbers.size}pt` }}>{i + 1}</div>}
            </div>)}
            <div className="host" ref={host} />
          </div>
        </div>
      </div>
      <div className="status">
        <Tool icon="first" label="First page" c="page-first" /><Tool icon="prev" label="Previous page" c="page-prev" />
        <span data-testid="page">Page {(snap?.page ?? 0) + 1} of {pages}</span>
        <Tool icon="next" label="Next page" c="page-next" /><Tool icon="last" label="Last page" c="page-last" />
        <i className="sep" /><span>{snap?.words.toLocaleString('en') ?? 0} words</span><i className="sep" />
        <button className="tool" onMouseDown={x => x.preventDefault()} onClick={() => run('keyboard')} title="Switch typing language (Ctrl+Space)" data-testid="keyboard">{urdu ? 'اردو' : 'English'}</button>
        <span className="grow" />
        {!!snap?.unsupported.length && <span title="InPage has no code for these characters. They will be left out of .inp files.">Not in InPage: {snap.unsupported.slice(0, 6).join(' ')}</span>}
        <span role="status" data-testid="state">{busy ?? (dirty ? 'Unsaved changes' : doc?.fromInp || snap ? 'Saved' : '')}</span><i className="sep" />
        <input type="range" min={0.25} max={3} step={0.05} value={zoom} aria-label="Zoom" onChange={x => applyZoom(Number(x.target.value))} /><span style={{ width: 38, textAlign: 'right' }}>{Math.round(zoom * 100)}%</span>
      </div>
      {dialog === 'paragraph' && <ParagraphDialog para={snap?.para ?? {}} onApply={p => e.setPara(p)} onClose={() => setDialog(null)} />}
      {dialog === 'goto' && <GoToDialog page={snap?.page ?? 0} pages={pages} onGo={p => e.goTo(p)} onClose={() => setDialog(null)} />}
      {dialog === 'keyboard' && <KeyboardDialog onClose={() => setDialog(null)} />}
      {dialog === 'font' && <FontDialog current={settings.current?.nastaliqFont ?? null} onClose={() => setDialog(null)} onPick={f => { settings.current.nastaliqFont = f; void api.setSettings({ nastaliqFont: f }); void e.setNastaliq(f); }} />}
    </div>
  );
}

function Ruler({ page, zoom }: { page: { width: number; left: number; right: number }; zoom: number }) {
  const cm = (72 / 2.54) * PX * zoom, w = page.width * PX * zoom, n = Math.floor(w / cm), l = page.left * PX * zoom, r = w - page.right * PX * zoom;
  return (
    <svg width={w} height={19} style={{ display: 'block', margin: '0 auto' }} aria-hidden="true">
      <rect width={l} height={19} fill="#eceef1" /><rect x={r} width={w - r} height={19} fill="#eceef1" />
      {Array.from({ length: n * 2 + 2 }, (_, i) => { const x = w - (i * cm) / 2; return x >= 0 && <line key={i} x1={x} x2={x} y1={i % 2 ? 14 : 10} y2={19} stroke="#8b929c" />; })}
      {Array.from({ length: n }, (_, i) => <text key={i} x={w - (i + 1) * cm - 3} y={9} fontSize={8} fill="#5c6470" textAnchor="end">{i + 1}</text>)}
    </svg>
  );
}
