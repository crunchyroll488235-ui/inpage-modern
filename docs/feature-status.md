# Feature status

"Tested" means an automated test drives it in the real application, run on Linux from source and as a packaged build.
The Windows program is built but has not been run on Windows yet. The installer has to be built on Windows; for now there is a portable zip.

| Area | Feature | Status |
|---|---|---|
| Files | New, open, save, save as, recent files, several windows | Tested (recent files list: not tested) |
| | Original protected, backups, crash recovery, damaged files refused | Tested |
| | Open files from the Unicode InPage format (`InPage300`) | Not supported; refused with a message |
| Editing | Urdu/Punjabi/English typing, built-in phonetic keyboard, mixed direction | Tested |
| | Cursor, selection, copy, paste, undo, redo | Tested |
| | Find and replace, ignoring vowel marks if wanted | Tested |
| Text | Size, colour, bold, italic | Tested |
| | Changing the font | Built, not tested |
| | Fonts that are not already in the document | Not yet: a document offers the fonts in its own list |
| | Underline, character spacing controls | Not yet (existing spacing is kept in the file) |
| Paragraph | Five alignments, including full justification for verse | Tested |
| | Indents, line height, space before/after | Tested |
| Pages | Page breaks, navigation, zoom, page numbers | Tested |
| | Page size, orientation and margins | Shown from the document; cannot be changed yet |
| Output | Print, print preview, PDF | Tested, except on a real printer |
| Objects | Tables, inline boxes | Text can be read; saving back to `.inp` is blocked |
| | Pictures, shapes, extra text frames | Not shown yet; saving documents that contain them is not tested |
| Punjabi Poetry | 114 Surahs, ayah references, review status | Not started |

## Compatibility with InPage 2009

| Check | Result |
|---|---|
| Save without changes | Byte-identical for the sample and a 251-page book |
| Lay out every page afresh | Byte-identical for the sample, so page breaks match InPage |
| File with one edited word opens in InPage 2009 | Reported as fine |
| New paragraphs, added pages, new documents | **To be confirmed in InPage** with the CHECK files |

Known differences: a substitute Nastaliq font is used because Noori Nastaliq is commercial, so letter shapes and word gaps differ slightly.
After a line is edited, InPage may space its words differently from the editor.
