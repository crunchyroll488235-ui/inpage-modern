import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { shapeText } from '../../engine/codec';
import type { ImportSummary, PoetryBridge, PoetryCommand, Settings } from '../../main/ipc';
import { urduName, type Couplet, type CoupletPatch, type Quran, type Section, type SurahContent, type SurahProgress, type Version } from '../../poetry/types';
import { typeUrduInto } from '../editor/keyboard';
import { Modal } from '../ui/Dialogs';

declare global { interface Window { poetry: PoetryBridge } }
const api = window.poetry;
const TOTAL = 6236;
const digits = (n: number): string => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
const range = (a: number, b: number): string => (b > a ? `${a}–${b}` : String(a));
const reason = (e: unknown): string => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error|InpError): /, '');
const day = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** ے and ء inside words are joined the way InPage draws them. */
const shape = (t: string): string => { let out = t; for (const e of shapeText(t).reverse()) out = out.slice(0, e.at) + e.insert + out.slice(e.at + e.remove); return out; };
const ORIGIN = { imported: 'From the poet’s file', draft: 'AI draft', person: 'Written here' } as const;

const Meter = ({ p, of }: { p: { covered: number; reviewed: number }; of: number }) => <span className="meter" aria-hidden="true"><i style={{ width: `${(100 * p.reviewed) / of}%` }} /><i style={{ width: `${(100 * (p.covered - p.reviewed)) / of}%` }} /></span>;
const stateOf = (p: SurahProgress, ayahs: number): 'none' | 'started' | 'drafted' | 'complete' => (p.reviewed === ayahs ? 'complete' : p.covered === ayahs ? 'drafted' : p.couplets ? 'started' : 'none');
const STATE = { none: 'Not started', started: 'In progress', drafted: 'Verse for every ayah, review needed', complete: 'Complete and reviewed' };

const CoupletRow = memo(function CoupletRow({ c, urdu, ayahs, onSaved, onApprove, onStatus, onRemoved, say }: {
  c: Couplet; urdu: boolean; ayahs: number; onSaved(c: Couplet): void; onApprove(ids: number[]): void; onStatus(id: number, s: 'draft' | 'question'): void; onRemoved(): void; say(kind: 'good' | 'bad', t: string): void;
}) {
  const [a, setA] = useState(c.a), [b, setB] = useState(c.b), [more, setMore] = useState(false), [old, setOld] = useState<Version[]>([]);
  const live = useRef({ a: c.a, b: c.b, savedA: c.a, savedB: c.b }), timer = useRef(0);
  live.current.a = a; live.current.b = b;
  const flush = useCallback(async (): Promise<void> => {
    clearTimeout(timer.current);
    const l = live.current, patch = { a: shape(l.a).trim(), b: shape(l.b).trim() };
    if (patch.a === l.savedA && patch.b === l.savedB) return;
    try { const saved = await api.edit(c.id, patch); l.savedA = saved.a; l.savedB = saved.b; onSaved(saved); } catch (e) { say('bad', `Not saved. ${reason(e)}`); }
  }, [c.id]);
  useEffect(() => {
    const leave = (): void => { const l = live.current; if (l.a.trim() !== l.savedA || l.b.trim() !== l.savedB) api.editNow(c.id, { a: shape(l.a).trim(), b: shape(l.b).trim() }); };
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); clearTimeout(timer.current); leave(); };
  }, []);
  const change = (set: (v: string) => void, v: string): void => { set(v); clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 900); };
  const half = (v: string, set: (v: string) => void, label: string) => (
    <input className="half" dir="rtl" lang="pa-Arab" aria-label={`${label}, ayah ${range(c.from, c.to)}`} value={v} onChange={e => change(set, e.target.value)}
      onBlur={() => { set(shape(v)); void flush(); }}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); const all = [...document.querySelectorAll<HTMLInputElement>('.half')]; all[all.indexOf(e.currentTarget) + 1]?.focus(); return; }
        const typed = urdu ? typeUrduInto(e) : null;
        if (typed !== null) change(set, typed);
      }} />
  );
  const patch = async (p: CoupletPatch): Promise<void> => { try { onSaved(await api.edit(c.id, p)); } catch (e) { say('bad', reason(e)); } };
  const open = async (): Promise<void> => { setMore(!more); if (!more) setOld(await api.versions(c.id)); };
  const written = !!(a.trim() && b.trim());
  return (
    <div className={`couplet ${c.status}`} data-id={c.id}>
      {half(a, setA, 'First half')}{half(b, setB, 'Second half')}
      <button className="tool" aria-expanded={more} aria-label="Details" title="Source, notes and earlier wordings" onClick={() => void open()}>⋯</button>
      <div className="facts">
        <span className="tag">{c.from === 0 ? 'Opening' : `Ayah ${range(c.from, c.to)}`}</span><span className={`tag ${c.origin === 'draft' ? 'ai' : ''}`}>{ORIGIN[c.origin]}</span>
        {c.status === 'reviewed'
          ? <><span className="tag ok">Approved by {c.reviewer}</span><button className="small" onClick={() => onStatus(c.id, 'draft')}>Take back</button></>
          : <button className="small" disabled={!written} onClick={() => void flush().then(() => onApprove([c.id]))}>Approve</button>}
        {c.status === 'draft' && <button className="small" onClick={() => onStatus(c.id, 'question')}>Mark as a question</button>}
        {c.status === 'question' && <span className="q">Question for the reviewer: {c.note || 'see the note under Details'}</span>}
      </div>
      {more && <div className="details">
        <div className="line"><span>Ayahs</span><input type="number" aria-label="From ayah" min={0} max={ayahs} defaultValue={c.from} onBlur={e => { const v = e.target.valueAsNumber; if (v !== c.from) void patch({ from: v, to: Math.max(v, c.to) }); }} />to<input type="number" aria-label="To ayah" min={0} max={ayahs} defaultValue={c.to} key={c.to} onBlur={e => { const v = e.target.valueAsNumber; if (v !== c.to) void patch({ to: v }); }} /></div>
        <label className="line"><span>Source</span><input type="text" dir="auto" defaultValue={c.source} placeholder="Which translation or tafsir the meaning was taken from" onBlur={e => { if (e.target.value !== c.source) void patch({ source: e.target.value }); }} /></label>
        <label className="line"><span>Note</span><input type="text" dir="auto" defaultValue={c.note} onBlur={e => { if (e.target.value !== c.note) void patch({ note: e.target.value }); }} /></label>
        {old.length ? old.map(v => <div className="old" key={v.id}><span>{day(v.savedAt)}</span><p>{v.a} &nbsp;&nbsp; {v.b}</p><button className="plain" onClick={() => { setA(v.a); setB(v.b); live.current.a = v.a; live.current.b = v.b; void flush().then(async () => setOld(await api.versions(c.id))); }}>Use this</button></div>) : <span>No earlier wordings.</span>}
        <div className="line"><button className="plain" onClick={() => void api.remove(c.id).then(gone => { if (gone) { live.current = { ...live.current, savedA: live.current.a.trim(), savedB: live.current.b.trim() }; onRemoved(); } })}>Delete couplet…</button></div>
      </div>}
    </div>
  );
});

function App() {
  const [quran, setQuran] = useState<Quran | null>(null), [progress, setProgress] = useState<SurahProgress[]>([]), [n, setN] = useState(0), [content, setContent] = useState<SurahContent | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null), [query, setQuery] = useState(''), [show, setShow] = useState('all'), [juz, setJuz] = useState(0);
  const [note, setNote] = useState<{ kind: 'good' | 'bad'; text: string } | null>(null), [busy, setBusy] = useState(''), [report, setReport] = useState<ImportSummary | null>(null);
  const [approve, setApprove] = useState<number[] | null>(null), [name, setName] = useState('');
  const view = useRef<HTMLDivElement>(null), current = useRef(0);
  const say = useCallback((kind: 'good' | 'bad', text: string) => setNote({ kind, text }), []);

  const load = useCallback(async (k: number, top = true) => {
    current.current = k; setN(k);
    const [c, p] = await Promise.all([api.surah(k), api.progress()]);
    if (current.current !== k) return;
    setContent(c); setProgress(p);
    if (top) { view.current?.scrollTo(0, 0); void api.setSettings({ surah: k }); }
  }, []);
  useEffect(() => { void (async () => { const [q, s] = await Promise.all([api.quran(), api.settings()]); setQuran(q); setSettings(s); setName(s.reviewer); await load(s.surah); })().catch(e => say('bad', reason(e))); }, []);
  useEffect(() => { document.querySelector('.surah[aria-current=true]')?.scrollIntoView({ block: 'nearest' }); }, [n, quran]);
  const refresh = useCallback(async () => { setProgress(await api.progress()); }, []);
  const saved = useCallback((c: Couplet) => { setContent(old => (old ? { ...old, couplets: old.couplets.map(x => (x.id === c.id ? c : x)) } : old)); void refresh(); }, []);
  const prefer = (p: Partial<Settings>): void => { setSettings(s => (s ? { ...s, ...p } : s)); void api.setSettings(p); };

  const applyStatus = useCallback(async (ids: number[], status: 'draft' | 'question' | 'reviewed', who: string) => { try { await api.setStatus(ids, status, who); await load(current.current, false); } catch (e) { say('bad', reason(e)); } }, []);
  const reviewer = useRef(''); reviewer.current = settings?.reviewer ?? '';
  const askApprove = useCallback((ids: number[]) => { if (ids.length === 1 && reviewer.current) void applyStatus(ids, 'reviewed', reviewer.current); else setApprove(ids); }, []);
  const setStatus = useCallback((id: number, s: 'draft' | 'question') => void applyStatus([id], s, ''), []);
  const reload = useCallback(() => void load(current.current, false), []);

  const run = useCallback(async (c: PoetryCommand) => {
    (document.activeElement as HTMLElement | null)?.blur();
    await new Promise(r => setTimeout(r, 60));
    setNote(null);
    try {
      if (c === 'import') { setBusy('Reading the document…'); const r = await api.importFile(); if (r) { setReport(r); await load(r.surahs[0]?.n ?? current.current); } }
      else if (c === 'export' || c === 'export-all') { setBusy('Writing files…'); const r = await api.exportSurahs(c === 'export' ? [current.current] : []); if (r) say('good', `${r.files} files written to ${r.folder}`); }
      else if (c === 'edit-in-editor') await api.openInEditor(current.current);
      else { const f = await api.backup(); if (f) say('good', `Backed up to ${f}`); }
    } catch (e) { say('bad', reason(e)); } finally { setBusy(''); }
  }, []);
  useEffect(() => { api.onCommand(c => void run(c)); }, []);

  const list = useMemo(() => {
    if (!quran || !progress.length) return [];
    const q = query.trim().toLowerCase(), start = juz ? quran.juz[juz - 1] : null, end = juz ? quran.juz[juz] ?? [115, 1] : null;
    return quran.surahs.filter(s => {
      const st = stateOf(progress[s.n - 1], s.ayahs);
      if (show === 'verse' ? st === 'none' : show !== 'all' && show !== st && !(show === 'review' && st !== 'none' && st !== 'complete')) return false;
      if (start && end && !(s.n >= start[0] && (s.n < end[0] || (s.n === end[0] && end[1] > 1)))) return false;
      return !q || String(s.n) === q || `${s.name} ${s.meaning}`.toLowerCase().includes(q) || s.ar.replace(/[أإآ]/g, 'ا').includes(q.replace(/[أإآ]/g, 'ا').replace(/ک/g, 'ك').replace(/ی/g, 'ي').replace(/ہ/g, 'ه'));
    });
  }, [quran, progress, query, show, juz]);

  if (!quran || !settings || !content || !n) return <div className="poetry"><div /><div className="work"><div>{note && <div className="notice bad"><span>{note.text}</span></div>}</div></div></div>;
  const s = quran.surahs[n - 1], p = progress[n - 1], urdu = settings.keyboard === 'urdu';
  const covered = progress.reduce((t, x) => t + x.covered, 0), reviewed = progress.reduce((t, x) => t + x.reviewed, 0);
  const row = (c: Couplet) => <CoupletRow key={c.id} c={c} urdu={urdu} ayahs={s.ayahs} onSaved={saved} onApprove={askApprove} onStatus={setStatus} onRemoved={reload} say={say} />;
  const face = settings.nastaliqFont ? `local("${settings.nastaliqFont.replace(/["\\<>]/g, '')}"),` : '';
  const pending = (x: Section): number[] => content.couplets.filter(c => c.from >= x.first && c.from <= x.last && c.status !== 'reviewed' && c.a && c.b).map(c => c.id);

  return (
    <div className="poetry" style={{ '--verse': settings.poetryFont === 'naskh' ? 'naskh, serif' : 'nast, serif', '--size': `${settings.poetrySize}px` } as React.CSSProperties}>
      <style>{`@font-face{font-family:nast;src:${face}url(app://ui/fonts/NotoNastaliqUrdu.ttf);font-weight:400 700}@font-face{font-family:naskh;src:url(app://ui/fonts/NotoNaskhArabic.ttf);font-weight:400 700}`}</style>
      <nav className="side" aria-label="Surahs">
        <div className="total"><b>Punjabi Poetry</b><Meter p={{ covered, reviewed }} of={TOTAL} /><span data-testid="total">{covered.toLocaleString('en')} of {TOTAL.toLocaleString('en')} ayahs have verse, {reviewed.toLocaleString('en')} reviewed</span></div>
        <div className="filters">
          <input type="text" placeholder="Find a surah by name or number" aria-label="Find a surah" value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="Show" value={show} onChange={e => setShow(e.target.value)}><option value="all">All surahs</option><option value="verse">With verse</option><option value="review">Needs review</option><option value="none">Not started</option><option value="complete">Complete</option></select>
          <select aria-label="Juz" value={juz} onChange={e => setJuz(Number(e.target.value))}><option value={0}>Any juz</option>{quran.juz.map((_, i) => <option key={i} value={i + 1}>Juz {i + 1}</option>)}</select>
        </div>
        <div className="list">{list.map(x => { const q = progress[x.n - 1]; return (
          <button key={x.n} className="surah" aria-current={x.n === n} onClick={() => void load(x.n)} title={STATE[stateOf(q, x.ayahs)]}>
            <span className="n">{x.n}</span><span>{x.name} <small>{q.covered}/{x.ayahs}</small></span><span className="ar">{x.ar}</span><span className="track"><Meter p={q} of={x.ayahs} /></span>
          </button>); })}{!list.length && <p style={{ padding: 12, color: 'var(--dim)' }}>No surah matches.</p>}</div>
      </nav>
      <main className="work">
        <div className="bar" role="toolbar" aria-label="Poetry">
          <button className="plain" onClick={() => void run('import')}>Import from InPage…</button><button className="plain" disabled={!p.couplets} onClick={() => void run('edit-in-editor')}>Open in editor</button><button className="plain" disabled={!p.couplets} onClick={() => void run('export')}>Export…</button>
          <i className="sep" />
          <label className="field">Font<select aria-label="Verse font" value={settings.poetryFont} onChange={e => prefer({ poetryFont: e.target.value as Settings['poetryFont'] })}><option value="nastaliq">Nastaliq</option><option value="naskh">Naskh</option></select></label>
          <label className="field">Size<input type="number" aria-label="Verse size" min={12} max={40} value={settings.poetrySize} style={{ width: 54 }} onChange={e => { const v = e.target.valueAsNumber; if (v >= 12 && v <= 40) prefer({ poetrySize: v }); }} /></label>
          <label className="field">Meaning<select aria-label="Translation" value={settings.translation} onChange={e => prefer({ translation: e.target.value as Settings['translation'] })}><option value="ur">Urdu (Jalandhry)</option><option value="en">English (Pickthall)</option><option value="none">Hidden</option></select></label>
          <button className="tool" title="Switch typing language" onClick={() => prefer({ keyboard: urdu ? 'english' : 'urdu' })}>{urdu ? 'اردو' : 'English'}</button>
          <span style={{ flex: 1 }} /><span role="status" style={{ color: 'var(--dim)' }}>{busy || 'Saved automatically'}</span>
        </div>
        <div>{note && <div className={`notice ${note.kind}`} role="status"><span>{note.text}</span><button className="plain" onClick={() => setNote(null)}>Dismiss</button></div>}</div>
        <div />
        <div className="pageview" ref={view} key={n}>
          <article className="sheet2">
            <header className="title"><h1>سورۃ {urduName(s)}</h1><p>{s.n}. {s.name} ({s.meaning}). {s.place}, {s.ayahs} ayahs.</p><p data-testid="state">{STATE[stateOf(p, s.ayahs)]}{p.couplets ? `. ${p.couplets} couplets, ${p.questions} with a question.` : '.'}</p></header>
            {content.couplets.filter(c => c.from === 0).map(row)}
            {content.sections.map(x => { const left = pending(x); return (
              <section className="section" key={x.id}>
                <header><b>{x.label ? `${x.label}, ayahs` : 'Ayahs'} {range(x.first, x.last)}</b>
                  <input type="text" aria-label={`Theme of ayahs ${range(x.first, x.last)}`} placeholder="موضوع" defaultValue={x.theme} key={x.theme} onKeyDown={e => { if (urdu) typeUrduInto(e); }} onBlur={e => { if (e.target.value.trim() !== x.theme) void api.setTheme(x.id, e.target.value); }} />
                  {left.length > 0 && <button className="plain" onClick={() => setApprove(left)}>Approve section…</button>}</header>
                {Array.from({ length: x.last - x.first + 1 }, (_, i) => x.first + i).map(v => { const own = content.couplets.filter(c => c.to === v && c.from > 0), has = own.length > 0 || content.couplets.some(c => c.from <= v && c.to >= v && c.from > 0); return (
                  <div key={v} className="block">
                    <div className="ayah"><p className="ar" lang="ar">{s.ar_text[v - 1]} <span>﴿{digits(v)}﴾</span></p>{settings.translation !== 'none' && <p className={`tr ${settings.translation}`} lang={settings.translation}>{settings.translation === 'ur' ? s.ur[v - 1] : s.en[v - 1]}</p>}</div>
                    {own.map(row)}
                    {(!has || own.length > 0) && <div className={own.length ? 'extra' : ''} style={{ direction: 'rtl' }}><button className="add" onClick={() => void api.add(n, v).then(() => load(n, false))}>{own.length ? 'Add another couplet' : 'Add a couplet'}</button></div>}
                  </div>); })}
              </section>); })}
            <p className="disclaimer">The verse here is inspired by the meanings of the Quran. It is not the Quran and not a translation or tafsir.<br />{quran.sources.ar}. {quran.sources.ur}. {quran.sources.en}.</p>
          </article>
        </div>
      </main>
      {approve && <Modal title={approve.length === 1 ? 'Approve this couplet' : `Approve ${approve.length} couplets`} ok="Approve" onClose={() => setApprove(null)} onOk={() => { if (!name.trim()) return; prefer({ reviewer: name.trim() }); void applyStatus(approve, 'reviewed', name.trim()); setApprove(null); }}>
        <span>Approving says that you have read the verse beside the ayah and that its meaning is sound. Your name is kept with it. If the words change later, the approval is removed.</span>
        <label className="row"><span>Reviewer’s name</span><input type="text" required autoFocus value={name} onChange={e => setName(e.target.value)} style={{ width: 180 }} /></label>
      </Modal>}
      {report && <Modal title="Import finished" onClose={() => setReport(null)}>
        {report.surahs.map(x => <span key={x.n}>{quran.surahs[x.n - 1].name}: {x.couplets} couplets imported from {report.file}.</span>)}
        {report.skipped.map(x => <span key={x}>{quran.surahs[x - 1].name}: kept as it was.</span>)}
        {report.warnings.length > 0 && <><b>Worth a look in the document</b><ul className="report">{report.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
      </Modal>}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
