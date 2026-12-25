# Feature status

"Tested" means an automated test drives it in the real application on Linux, from source and as a packaged build.

On Windows (build 26100), every push installs the real installer, runs a shorter test of the installed program and uninstalls it.
That test covers opening, Urdu typing, undo and redo, protecting the original, saving, backups, PDF and reopening.
Not checked on Windows yet: how pages look to a person, a real printer, crash recovery, and other Windows versions.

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
| Punjabi Poetry | 114 surahs, sections, ayah references, Quran text, two translations | Tested |
| | Writing, automatic saving, earlier wordings, approval by a named reviewer | Tested |
| | Importing verse from the poet's InPage files | Tested with Surah Aal-e-Imran |
| | Export to `.inp` and text in a folder per surah; open in the editor | Tested |
| | Back up the collection | Built, not tested |
| | Splitting or joining sections | Not yet; themes can be edited |
| | Verse for the whole Quran | 89 surahs drafted (3,084 ayahs: Al-Fatihah and surahs 27 to 114, less the poet's own work), none reviewed. Surahs 2 and 4 to 26 are still to be written |

## Compatibility with InPage 2009

| Check | Result |
|---|---|
| Save without changes | Byte-identical for the sample and a 251-page book |
| Lay out every page afresh | Byte-identical for the sample, so page breaks match InPage |
| File with one edited word opens in InPage 2009 | Reported as fine |
| New paragraphs, added pages, new documents | **To be confirmed in InPage** with the CHECK files |

Known differences: a substitute Nastaliq font is used because Noori Nastaliq is commercial, so letter shapes and word gaps differ slightly.
After a line is edited, InPage may space its words differently from the editor.
