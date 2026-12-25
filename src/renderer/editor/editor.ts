import { baseKeymap, selectAll } from 'prosemirror-commands';
import { history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { DOMSerializer, type Fragment, type Node as PMNode } from 'prosemirror-model';
import { EditorState, Plugin, PluginKey, TextSelection, type Command as PMCommand, type Transaction } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView, type NodeView } from 'prosemirror-view';
import { canEncode, shapeText } from '../../engine/codec';
import type { DocModel, LineBreaks } from '../../engine/model';
import { fontCss, loadFonts } from './fonts';
import { PHONETIC } from './keyboard';
import { DESK_GAP, PX, Paginator } from './pagination';
import { paraStyle, schema, setPalette, toDoc, toModel, type ParaAttrs, type RunAttrs, type Spacing } from './schema';
import { findAll, type Match } from './search';

export interface Snapshot {
  run: Partial<RunAttrs>; para: Partial<ParaAttrs>;
  canUndo: boolean; canRedo: boolean; dirty: boolean;
  page: number; pages: number; words: number; unsupported: string[];
  matches: number; match: number;
}

const searchKey = new PluginKey<{ matches: Match[]; index: number }>('search');
const latinKey = new PluginKey<DecorationSet>('latin');
const LATIN_RUN = /[A-Za-z0-9([{"'+$#@](?:[ !-~]*[!-~])?/g;
/** InPage's word gap in Noori Nastaliq is narrower than the substitute font's, by about this many points. */
const USUAL_GAP = -0.7;
/** A line that would need smaller letters than this is allowed to wrap instead. */
const LEAST_SHRINK = 0.75;

/** InPage shows a Latin stretch left to right as a unit ("1--7"); Unicode rules alone would reorder it. */
function latinPlugin(): Plugin {
  const cache = new WeakMap<PMNode, [number, number][]>();
  const build = (doc: PMNode): DecorationSet => {
    const out: Decoration[] = [];
    doc.forEach((p, pos) => {
      let spans = cache.get(p);
      if (!spans) {
        spans = [...p.textContent.matchAll(LATIN_RUN)].filter(m => m[0].length > 1 && /[A-Za-z0-9]/.test(m[0])).map(m => [m.index, m.index + m[0].length]);
        cache.set(p, spans);
      }
      for (const [a, b] of spans) out.push(Decoration.inline(pos + 1 + a, pos + 1 + b, { class: 'ltr' }));
    });
    return DecorationSet.create(doc, out);
  };
  return new Plugin({ key: latinKey, state: { init: (_c, s) => build(s.doc), apply: (tr, old) => (tr.docChanged ? build(tr.doc) : old) }, props: { decorations: s => latinKey.getState(s) } });
}

/** All text always carries a style, whatever it was pasted from. */
const stylePlugin = new Plugin({
  appendTransaction: (trs, _old, state) => {
    if (!trs.some(t => t.docChanged)) return null;
    let tr: Transaction | null = null, before: RunAttrs | null = null;
    state.doc.forEach((p, pos) => {
      const end = p.attrs.end as RunAttrs | null;
      if (!end) (tr ??= state.tr).setNodeMarkup(pos, null, { ...p.attrs, end: before ?? defaults() });
      p.forEach((t, off) => {
        const mark = t.marks[0];
        if (mark) before = mark.attrs as RunAttrs;
        else (tr ??= state.tr).addMark(pos + 1 + off, pos + 1 + off + t.nodeSize, schema.mark('run', before ?? end ?? defaults()));
      });
    });
    return tr;
  },
});
/** InPage users type ے and ء inside words and InPage joins them; do the same while typing or pasting. */
const shaped = new WeakSet<PMNode>();
const shapePlugin = new Plugin({
  appendTransaction: (trs, _old, state) => {
    if (!trs.some(t => t.docChanged)) return null;
    let tr: Transaction | null = null;
    state.doc.forEach((p, pos) => {
      if (shaped.has(p)) return;
      const edits = shapeText(p.textContent);
      if (!edits.length) { shaped.add(p); return; }
      tr ??= state.tr;
      for (const e of edits.reverse()) {
        const at = pos + 1 + e.at, marks = state.doc.resolve(Math.min(at + 1, pos + p.nodeSize - 1)).marks();
        tr.replaceWith(tr.mapping.map(at), tr.mapping.map(at + e.remove), schema.text(e.insert, marks));
      }
    });
    return tr;
  },
});
const defaults = (): RunAttrs => ({ src: null, urdu: 0, latin: 0, size: 18, bold: false, italic: false, color: 2, tracking: 0 });

const splitParagraph: PMCommand = (state, dispatch) => {
  const { $from, $to } = state.selection;
  if (!dispatch) return true;
  const marks = state.storedMarks ?? $from.marks(), run = marks.find(m => m.type === schema.marks.run);
  const tr = state.tr;
  if (!state.selection.empty) tr.delete($from.pos, $to.pos);
  const at = tr.mapping.map($from.pos), $at = tr.doc.resolve(at), parent = $at.parent, atEnd = $at.parentOffset === parent.content.size;
  tr.split(at, 1, [{ type: schema.nodes.paragraph, attrs: { ...parent.attrs, src: atEnd ? null : parent.attrs.src, pageBreak: false, end: atEnd && run ? { ...run.attrs } : parent.attrs.end } }]);
  if (run) tr.ensureMarks([run]);
  dispatch(tr.scrollIntoView());
  return true;
};

/** Ctrl+Enter: what follows the cursor starts on a new page. */
const insertPageBreak: PMCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!dispatch) return true;
  const mark = (tr: Transaction, pos: number): Transaction => tr.setNodeMarkup(pos, null, { ...tr.doc.nodeAt(pos)!.attrs, pageBreak: true });
  if (empty && $from.parentOffset === 0 && $from.index(0) > 0) { dispatch(mark(state.tr, $from.before()).scrollIntoView()); return true; }
  return splitParagraph(state, tr => dispatch(mark(tr, tr.selection.$from.before()).scrollIntoView()));
};
/** Backspace at the top of a page removes the manual break first, then joins paragraphs as usual. */
const removePageBreak: PMCommand = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0 || !$from.parent.attrs.pageBreak) return false;
  dispatch?.(state.tr.setNodeMarkup($from.before(), null, { ...$from.parent.attrs, pageBreak: false }));
  return true;
};

export class PageEditor {
  view!: EditorView;
  readonly pager: Paginator;
  onChange: (s: Snapshot) => void = () => undefined;
  onScrollTo: (page: number) => void = () => undefined;
  onEscape: () => void = () => undefined;
  urdu = true;
  scale = 1;
  viewPage = 0;
  private readonly spacing = new Map<number, { word: number; letter: number; content: Fragment; shrink: number }>();
  private usualSpacing = 0;
  private savedDoc!: PMNode;
  private query = { text: '', ignoreMarks: true };
  private frame = 0;
  private readonly fontStyle = document.head.appendChild(document.createElement('style'));

  constructor(readonly base: DocModel, private readonly host: HTMLElement) {
    setPalette(base.colors.map(c => c.rgb));
    this.pager = new Paginator(base.page, () => this.scale);
  }

  async start(nastaliq: string | null): Promise<void> {
    this.fontStyle.textContent = fontCss(this.base.fonts, nastaliq);
    await loadFonts();
    const p = this.base.page;
    const doc = toDoc(this.base);
    this.savedDoc = doc;
    const nodeView = (node: PMNode): NodeView => {
      const dom = document.createElement('p');
      const draw = (n: PMNode): void => { const css = paraStyle(n, this.spacingOf(n)); if (dom.dataset.css !== css) { dom.setAttribute('style', css); dom.dataset.css = css; } };
      draw(node);
      return { dom, contentDOM: dom, update: n => { if (n.type !== node.type) return false; draw(n); return true; }, ignoreMutation: m => m.type === 'attributes' && m.target === dom };
    };
    const state = EditorState.create({
      doc,
      plugins: [
        keymap({ Enter: splitParagraph, 'Mod-Enter': insertPageBreak, Backspace: removePageBreak, 'Shift-Enter': (s, d) => { d?.(s.tr.insertText('\n').scrollIntoView()); return true; }, Tab: (s, d) => { d?.(s.tr.insertText('\t')); return true; }, 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo, Escape: () => { this.onEscape(); return true; } }),
        keymap(baseKeymap), history({ newGroupDelay: 600 }), stylePlugin, shapePlugin, latinPlugin(), this.searchPlugin(), this.pager.plugin(),
      ],
    });
    this.view = new EditorView(this.host, {
      state,
      attributes: { spellcheck: 'false', dir: 'rtl', lang: 'ur', style: `width:${p.width}pt;padding:${p.top}pt ${p.right}pt ${p.bottom}pt ${p.left}pt`, 'aria-label': 'Document text', role: 'textbox', 'aria-multiline': 'true' },
      nodeViews: { paragraph: nodeView },
      handleKeyDown: (v, e) => this.typeUrdu(v, e),
      dispatchTransaction: tr => { this.view.updateState(this.view.state.apply(tr)); if (tr.docChanged) this.layout(); this.notify(); },
      clipboardTextSerializer: s => s.content.textBetween(0, s.content.size, '\n').replaceAll('\u200c', ''),
    });
    this.fitSpacing();
    this.layout();
    this.notify();
  }

  private typeUrdu(view: EditorView, e: KeyboardEvent): boolean {
    if (!this.urdu || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return false;
    const ch = PHONETIC[e.key];
    if (!ch) return false;
    e.preventDefault();
    view.dispatch(view.state.tr.insertText(ch).scrollIntoView());
    return true;
  }

  // ---- spacing -------------------------------------------------------------------------------------------------
  private spacingOf(n: PMNode): Spacing {
    const src = n.attrs.src as number | null, known = src !== null ? this.spacing.get(src) : undefined;
    if (!known) return { word: this.usualSpacing, letter: 0, oneLine: false };
    // A line InPage fitted on one line stays on one line for as long as its text is not edited.
    const same = known.content.eq(n.content);
    return { word: known.word, letter: known.letter, oneLine: same && known.shrink > 0, shrink: same ? known.shrink : 1 };
  }

  /** InPage stores how wide each line was. Word gaps are adjusted to match, so aligned verse columns keep their shape with a substitute font. */
  private fitSpacing(): void {
    const k = this.scale * PX, range = document.createRange(), all: number[] = [];
    this.spacing.clear(); this.usualSpacing = 0;
    const paras = this.host.querySelectorAll<HTMLElement>('.ProseMirror > p');
    this.host.classList.add('measuring');
    let i = 0;
    this.savedDoc.forEach(node => {
      const dom = paras[i++], a = node.attrs as ParaAttrs, spaces = (node.textContent.match(/ /g) ?? []).length;
      if (!dom || a.src === null || a.fit === null) return;
      range.selectNodeContents(dom);
      const natural = range.getBoundingClientRect().width / k, size = (node.firstChild?.marks[0]?.attrs.size as number | undefined) ?? 15;
      const short = a.fit - natural, rule = /^[۔٭ـ\-_=.*]+$/.test(node.textContent);
      const word = spaces ? Math.max(-0.24 * size, Math.min(1.5 * size, short / spaces)) : 0;
      // The substitute font can be too wide for the line even with tight gaps. Then the letters shrink a little; text is never cut off.
      const room = dom.getBoundingClientRect().width / k - a.right - a.left - a.first, over = !rule && natural + word * spaces > room + 0.5;
      const gap = over ? Math.max(word, -0.1 * size) : word, shrink = over ? (room - gap * spaces) / natural : 1;
      this.spacing.set(a.src, { word: shrink < LEAST_SHRINK ? USUAL_GAP : gap, letter: rule ? short / node.content.size : 0, content: node.content, shrink: shrink < LEAST_SHRINK ? 0 : shrink });
      if (spaces && !over) all.push(word);
    });
    this.host.classList.remove('measuring');
    all.sort((x, y) => x - y);
    this.usualSpacing = all.length ? all[all.length >> 1] : USUAL_GAP;
    i = 0;
    this.view.state.doc.forEach(node => { const dom = paras[i++]; if (dom) { const css = paraStyle(node, this.spacingOf(node)); dom.setAttribute('style', css); dom.dataset.css = css; } });
    this.pager.forgetMeasurements();
  }

  async setNastaliq(name: string | null): Promise<void> {
    this.fontStyle.textContent = fontCss(this.base.fonts, name);
    await loadFonts();
    const now = this.view.state.doc, saved = this.savedDoc;
    if (now.childCount === saved.childCount) this.fitSpacing(); else this.pager.forgetMeasurements();
    this.layout(); this.notify();
  }

  layout(): void { for (let i = 0; i < 4 && this.pager.update(this.view); i++) { /* repeat until spacers settle */ } }

  // ---- state ----------------------------------------------------------------------------------------------------
  notify(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.onChange(this.snapshot()); });
  }
  private words = new WeakMap<PMNode, { n: number; bad: string[] }>();
  snapshot(): Snapshot {
    const { state } = this.view, { from, to, empty, $from } = state.selection;
    const run: Partial<RunAttrs> = {}, para: Partial<ParaAttrs> = {};
    let firstRun = true, firstPara = true;
    const merge = (into: Record<string, unknown>, a: object, first: boolean): void => { for (const [k, v] of Object.entries(a)) if (first) into[k] = v; else if (into[k] !== v) into[k] = undefined; };
    if (empty) merge(run, this.currentRun(), true);
    else state.doc.nodesBetween(from, to, n => { if (n.isText && n.marks[0]) { merge(run, n.marks[0].attrs, firstRun); firstRun = false; } });
    state.doc.nodesBetween(from, to, n => { if (n.type === schema.nodes.paragraph) { merge(para, n.attrs, firstPara); firstPara = false; return !empty; } return true; });
    if (firstPara) merge(para, $from.parent.attrs, true);
    let words = 0;
    const bad = new Set<string>();
    state.doc.forEach(p => {
      let w = this.words.get(p);
      if (!w) {
        const t = p.textContent;
        w = { n: (t.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}\u200c]*/gu) ?? []).length, bad: [...new Set([...t].filter(c => !canEncode(c) || c.length > 1))] };
        this.words.set(p, w);
      }
      words += w.n; w.bad.forEach(c => bad.add(c));
    });
    const s = searchKey.getState(state)!;
    return { run, para, canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0, dirty: this.dirty, page: this.viewPage, pages: this.pager.layout.pages.length, words, unsupported: [...bad], matches: s.matches.length, match: s.index };
  }
  get dirty(): boolean { return !this.view.state.doc.eq(this.savedDoc); }
  markSaved(): void { this.savedDoc = this.view.state.doc; this.notify(); }
  forceDirty(): void { this.savedDoc = schema.node('doc', null, [schema.node('paragraph')]); this.notify(); }
  model(): DocModel { return toModel(this.view.state.doc, this.base); }
  breaks(): LineBreaks {
    const out: LineBreaks = {};
    let i = 0;
    this.view.state.doc.forEach((n, pos) => { const s = this.pager.lineStarts(this.view, n, pos); if (s.length) out[i] = s; i++; });
    return out;
  }

  // ---- formatting -----------------------------------------------------------------------------------------------
  private currentRun(): RunAttrs {
    const { state } = this.view, $f = state.selection.$from;
    const m = (state.storedMarks ?? $f.marks()).find(x => x.type === schema.marks.run);
    return (m?.attrs ?? $f.parent.attrs.end ?? defaults()) as RunAttrs;
  }
  setRun(patch: Partial<RunAttrs> | ((r: RunAttrs) => Partial<RunAttrs>)): void {
    const { state } = this.view, { from, to, empty } = state.selection, tr = state.tr;
    const apply = (r: RunAttrs): RunAttrs => ({ ...r, ...(typeof patch === 'function' ? patch(r) : patch) });
    if (empty) {
      const next = apply(this.currentRun()), $f = state.selection.$from;
      if (!$f.parent.content.size) tr.setNodeMarkup($f.before(), null, { ...$f.parent.attrs, end: next });
      tr.setStoredMarks([schema.mark('run', next)]);
    } else {
      state.doc.nodesBetween(from, to, (n, pos) => {
        if (n.isText) tr.addMark(Math.max(from, pos), Math.min(to, pos + n.nodeSize), schema.mark('run', apply((n.marks[0]?.attrs ?? defaults()) as RunAttrs)));
        else if (n.type === schema.nodes.paragraph && n.attrs.end && from <= pos + 1 && to >= pos + n.nodeSize - 1) tr.setNodeMarkup(pos, null, { ...n.attrs, end: apply(n.attrs.end as RunAttrs) });
      });
    }
    this.view.dispatch(tr); this.view.focus();
  }
  toggle(key: 'bold' | 'italic'): void { const on = this.snapshot().run[key] === true; this.setRun({ [key]: !on }); }
  setPara(patch: Partial<ParaAttrs>): void {
    const { state } = this.view, { from, to } = state.selection, tr = state.tr;
    state.doc.nodesBetween(from, to, (n, pos) => { if (n.type !== schema.nodes.paragraph) return; tr.setNodeMarkup(pos, null, { ...n.attrs, ...patch }); });
    this.view.dispatch(tr); this.view.focus();
  }
  pageBreak(): void { insertPageBreak(this.view.state, this.view.dispatch); this.view.focus(); }
  undo(): void { undo(this.view.state, this.view.dispatch); this.view.focus(); }
  redo(): void { redo(this.view.state, this.view.dispatch); this.view.focus(); }
  selectAll(): void { selectAll(this.view.state, this.view.dispatch); this.view.focus(); }

  // ---- find and replace -----------------------------------------------------------------------------------------
  private searchPlugin(): Plugin {
    return new Plugin({
      key: searchKey,
      state: {
        init: () => ({ matches: [] as Match[], index: -1 }),
        apply: (tr, old, _o, state) => {
          const meta = tr.getMeta(searchKey) as { index?: number; refresh?: boolean } | undefined;
          if (meta?.refresh || (tr.docChanged && this.query.text)) {
            const matches = findAll(state.doc, this.query.text, this.query.ignoreMarks);
            const at = matches.findIndex(m => m.from >= state.selection.from);
            return { matches, index: matches.length ? (at < 0 ? 0 : at) : -1 };
          }
          return meta?.index !== undefined ? { ...old, index: meta.index } : old;
        },
      },
      props: { decorations: s => { const v = searchKey.getState(s)!; return v.matches.length ? DecorationSet.create(s.doc, v.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === v.index ? 'match current' : 'match' }))) : null; } },
    });
  }
  search(text: string, ignoreMarks: boolean): void {
    this.query = { text, ignoreMarks };
    this.view.dispatch(this.view.state.tr.setMeta(searchKey, { refresh: true }));
    if (searchKey.getState(this.view.state)!.index >= 0) this.showMatch();
  }
  step(by: 1 | -1): void {
    const s = searchKey.getState(this.view.state)!;
    if (!s.matches.length) return;
    this.view.dispatch(this.view.state.tr.setMeta(searchKey, { index: (s.index + by + s.matches.length) % s.matches.length }));
    this.showMatch();
  }
  private showMatch(): void {
    const s = searchKey.getState(this.view.state)!, m = s.matches[s.index];
    if (!m) return;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, m.from, m.to)));
    this.reveal(m.from);
  }
  replace(text: string, all: boolean): number {
    const s = searchKey.getState(this.view.state)!;
    if (!s.matches.length) return 0;
    const list = all ? s.matches : [s.matches[s.index]], tr = this.view.state.tr;
    for (const m of [...list].reverse()) {
      const mark = this.view.state.doc.resolve(m.from + 1).marks()[0];
      if (text) tr.replaceWith(m.from, m.to, schema.text(text, mark ? [mark] : [])); else tr.delete(m.from, m.to);
    }
    if (!all) tr.setSelection(TextSelection.near(tr.doc.resolve(list[0].from + text.length)));
    this.view.dispatch(tr);
    if (!all) this.showMatch();
    return list.length;
  }

  // ---- navigation and output ------------------------------------------------------------------------------------
  reveal(pos: number): void { const at = this.view.domAtPos(pos), e = at.node instanceof HTMLElement ? at.node : at.node.parentElement; e?.scrollIntoView({ block: 'center', inline: 'nearest' }); }
  goTo(page: number): void { this.onScrollTo(Math.max(0, Math.min(this.pager.layout.pages.length - 1, page))); }
  get pageStep(): number { return (this.base.page.height + DESK_GAP) * PX; }

  /** Every page as static HTML, drawn with the same styles and page breaks as the screen. */
  printHtml(): string {
    const p = this.base.page, doc = this.view.state.doc, serializer = DOMSerializer.fromSchema(schema), { pages } = this.pager.layout;
    const tops: number[] = [], out: string[] = [];
    const html = Array.from({ length: doc.childCount }, (_, i) => {
      const n = doc.child(i), dom = document.createElement('p');
      dom.setAttribute('style', paraStyle(n, this.spacingOf(n)));
      dom.append(serializer.serializeFragment(n.content));
      for (const span of dom.querySelectorAll('[data-run]')) span.removeAttribute('data-run');
      isolateLatin(dom);
      return dom.outerHTML;
    });
    pages.forEach((s, k) => {
      const next = pages[k + 1], last = next ? (next.skip ? next.para : next.para - 1) : doc.childCount - 1;
      const first = doc.child(s.para), skipped = s.skip ? s.skip * this.lineHeight(first) + (first.attrs.before as number) : 0;
      tops.push(skipped);
      out.push(`<section><div class="flow" style="height:${s.used}pt"><div style="margin-top:-${skipped}pt">${html.slice(s.para, last + 1).join('')}</div></div>${this.pageNumberHtml(k)}</section>`);
    });
    return `<style>${this.fontStyle.textContent}\n@page{size:${p.width}pt ${p.height}pt;margin:0}section{width:${p.width}pt;height:${p.height}pt;padding:${p.top}pt ${p.right}pt ${p.bottom}pt ${p.left}pt}</style>${out.join('')}`;
  }
  private lineHeight(n: PMNode): number { const m = /line-height:([\d.]+)pt/.exec(paraStyle(n, { word: 0, letter: 0, oneLine: false })); return m ? Number(m[1]) : 0; }
  pageNumberHtml(k: number): string {
    const n = this.base.pageNumbers;
    return n ? `<div class="folio" style="left:${n.x}pt;top:${n.y}pt;width:${n.width}pt;font-size:${n.size}pt">${k + 1}</div>` : '';
  }
}

function isolateLatin(p: HTMLElement): void {
  const text = p.textContent ?? '';
  for (const m of [...text.matchAll(LATIN_RUN)].filter(x => x[0].length > 1 && /[A-Za-z0-9]/.test(x[0])).reverse()) {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const nodes: { n: Text; at: number }[] = [];
    let at = 0;
    while (walker.nextNode()) { const n = walker.currentNode as Text; nodes.push({ n, at }); at += n.length; }
    for (const { n, at: a } of nodes.reverse()) {
      const from = Math.max(m.index, a) - a, to = Math.min(m.index + m[0].length, a + n.length) - a;
      if (from >= to) continue;
      const r = document.createRange(), b = document.createElement('span');
      b.className = 'ltr'; r.setStart(n, from); r.setEnd(n, to); r.surroundContents(b);
    }
  }
}
