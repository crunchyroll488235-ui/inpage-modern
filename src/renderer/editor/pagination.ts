/**
 * Page layout. The document is one continuous editable flow; where a page ends, a spacer the height of the leftover
 * space, margins and desk gap is inserted. Heights are computed with InPage's line arithmetic rather than read from the
 * screen, so page breaks fall where InPage puts them.
 */
import type { Node as PMNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { PageSetup } from '../../engine/model';
import { lineMetrics, type ParaAttrs } from './schema';

export const PX = 96 / 72;
export const DESK_GAP = 18; // points between pages on screen

interface Gap { pos: number; inline: boolean; height: number }
export interface PageSlice { /** First paragraph index and lines of it to skip. */ para: number; skip: number; used: number }
export interface Layout { gaps: Gap[]; pages: PageSlice[]; pageOf: (pos: number) => number }
export const layoutKey = new PluginKey<{ gaps: Gap[]; set: DecorationSet }>('pages');

const EPS = 0.002;

export class Paginator {
  layout: Layout = { gaps: [], pages: [{ para: 0, skip: 0, used: 0 }], pageOf: () => 0 };
  private counts = new WeakMap<PMNode, number>();
  private starts = new WeakMap<PMNode, number[]>();
  constructor(private readonly page: PageSetup, private readonly scale: () => number) {}

  forgetMeasurements(): void { this.counts = new WeakMap(); this.starts = new WeakMap(); }

  plugin(): Plugin {
    return new Plugin({
      key: layoutKey,
      state: {
        init: () => ({ gaps: [] as Gap[], set: DecorationSet.empty }),
        apply: (tr, old) => {
          const gaps = tr.getMeta(layoutKey) as Gap[] | undefined;
          if (!gaps) return tr.docChanged ? { gaps: old.gaps, set: old.set.map(tr.mapping, tr.doc) } : old;
          return {
            gaps,
            set: DecorationSet.create(tr.doc, gaps.map(g => Decoration.widget(g.pos, () => {
              const e = document.createElement(g.inline ? 'span' : 'div');
              e.className = g.inline ? 'page-gap inline' : 'page-gap';
              e.style.height = `${g.height}pt`;
              e.contentEditable = 'false';
              return e;
            }, { side: -1, key: `gap${g.inline ? 'i' : ''}${g.height.toFixed(3)}`, ignoreSelection: true }))),
          };
        },
      },
      props: { decorations: s => layoutKey.getState(s)!.set },
    });
  }

  lineCount(view: EditorView, node: PMNode, pos: number): number {
    const known = this.counts.get(node);
    if (known !== undefined) return known;
    if (!node.content.size) { this.counts.set(node, 1); return 1; }
    const dom = view.nodeDOM(pos) as HTMLElement | null;
    if (!dom?.getBoundingClientRect) return 1;
    const a = node.attrs as ParaAttrs, k = this.scale() * PX;
    let h = dom.getBoundingClientRect().height / k - a.before - a.after;
    dom.querySelectorAll('.page-gap').forEach(g => { h -= g.getBoundingClientRect().height / k; });
    const n = Math.max(1, Math.round(h / lineMetrics(node).height));
    this.counts.set(node, n);
    return n;
  }

  /** Character offsets at which the second and later lines of a paragraph begin. */
  lineStarts(view: EditorView, node: PMNode, pos: number): number[] {
    const known = this.starts.get(node);
    if (known) return known;
    const n = this.lineCount(view, node, pos), out: number[] = [];
    if (n > 1) {
      const step = lineMetrics(node).height * this.scale() * PX;
      const mid = (o: number): number => { const c = view.coordsAtPos(pos + 1 + o, 1); return (c.top + c.bottom) / 2; };
      let from = 0;
      for (let i = 1; i < n; i++) {
        const here = mid(from);
        let lo = from + 1, hi = node.content.size;
        while (lo < hi) { const m = (lo + hi) >> 1; if (mid(m) > here + step / 2) hi = m; else lo = m + 1; }
        if (lo >= node.content.size) break;
        out.push(lo); from = lo;
      }
    }
    this.starts.set(node, out);
    return out;
  }

  /** Recomputes page breaks. Returns true when the spacers changed and the view was updated. */
  update(view: EditorView): boolean {
    const p = this.page, room = p.height - p.top - p.bottom, between = p.bottom + DESK_GAP + p.top;
    const gaps: Gap[] = [], pages: PageSlice[] = [{ para: 0, skip: 0, used: 0 }], firstPos: number[] = [0];
    let y = 0, index = 0;
    view.state.doc.forEach((node, pos) => {
      const a = node.attrs as ParaAttrs, h = lineMetrics(node).height, n = this.lineCount(view, node, pos);
      for (let i = 0; i < n; i++) {
        const line = h + (i === 0 ? a.before : 0) + (i === n - 1 ? a.after : 0);
        if (y > 0 && ((i === 0 && node.attrs.pageBreak) || y + line > room + EPS)) {
          const at = i === 0 ? pos : pos + 1 + (this.lineStarts(view, node, pos)[i - 1] ?? node.content.size);
          pages[pages.length - 1].used = y;
          gaps.push({ pos: at, inline: i > 0, height: Math.max(0, room - y) + between });
          pages.push({ para: index, skip: i, used: 0 });
          firstPos.push(at);
          y = 0;
        }
        y += line;
      }
      index++;
    });
    pages[pages.length - 1].used = y;
    this.layout = { gaps, pages, pageOf: at => { let k = 0; while (k + 1 < firstPos.length && firstPos[k + 1] <= at) k++; return k; } };
    const old = layoutKey.getState(view.state)!, mapped = old.set.find();
    const same = old.gaps.length === gaps.length && gaps.every((g, i) => Math.abs(g.height - old.gaps[i].height) < 0.01 && g.inline === old.gaps[i].inline && mapped[i]?.from === g.pos) && mapped.length === gaps.length;
    if (same) return false;
    view.dispatch(view.state.tr.setMeta(layoutKey, gaps).setMeta('addToHistory', false));
    return true;
  }
}
