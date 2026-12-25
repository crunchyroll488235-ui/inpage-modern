"""Joins the parts that make-book.mjs printed, adds bookmarks and links from the contents, and checks the page count."""
import json, sys
from pypdf import PdfReader, PdfWriter
from pypdf.annotations import Link
from pypdf.generic import Fit
b = json.load(open(sys.argv[1], encoding='utf8')); w = PdfWriter()
for i, f in enumerate(b['files']):
    r = PdfReader(f)
    if i == 0: assert len(r.pages) == b['front'], f"front matter has {len(r.pages)} pages"
    w.append(r, import_outline=False)
assert len(w.pages) == b['pages'], (len(w.pages), b['pages'])
w.add_outline_item('فہرست', 1)
for m in b['marks']: w.add_outline_item(m['title'], m['page'] - 1)
for l in b['links']:
    h = float(w.pages[l['page']].mediabox.height); x0, y0, x1, y1 = l['box']
    link = w.add_annotation(l['page'], Link(rect=(x0, h - y1, x1, h - y0), target_page_index=b['where'][str(l['n'])] - 1, fit=Fit.fit_horizontally(top=842)))
    link['/Dest'][0] = w.pages[b['where'][str(l['n'])] - 1].indirect_reference  # a page number alone is ignored by some readers
w.add_metadata({'/Title': 'پنجابی شاعری، قرآن پاک دے مفہوم توں متاثر (مسودہ)', '/Subject': 'Draft. Punjabi verse inspired by the meanings of the Quran; not a translation and not the Quran.'})
w.compress_identical_objects(); w.write(b['out'])
print(len(w.pages), 'pages', len(b['marks']), 'surahs')
