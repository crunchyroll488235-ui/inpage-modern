# InPage `.inp` format (InPage100)

## Structure

| Layer | Finding | How it was checked |
|---|---|---|
| Container | OLE2 compound file, 512-byte sectors. Streams: `InPage100` (490,394 bytes), `DocumentInfo` (1,316 bytes, all zero) | Read with olefile |
| Generation | `InPage100` = older, pre-Unicode InPage encoding. Newer Unicode files are reported to use `InPage300`, which is a different format | Stream name; other research |
| Section table | From 0x12: 7 × `[u32 offset][u16 id]`; end-of-file offsets shift when length changes | Edit test |
| Units | 2000 per point | A4 and margins come out exact |
| Page setup | 0x10E, tags `06 01`–`0B 01`: 595.28 × 841.89 pt (A4), 36 pt margins on all sides | Decoded |
| Colours | 46-byte records from 0x348: name, RGB, CMYK (None, White, Black, Gray, Red, Yellow, Green, Cyan, Blue, Magenta) | Decoded |
| Fonts | 54-byte records from 0x432B: Noori Nastaliq, Arial, Simplified Arabic, ZoharSindhi, Trad Arabic, VersNumbers (2 deleted slots) | Decoded |
| Text | `[u32 length][bytes … 0D]` per paragraph; `00000000 00` ends a story; `FFFFFFFF` ends the table | 1,011 body paragraphs, no gaps |
| Characters | `04 xx` = Urdu/Arabic letter, plain ASCII = Latin | All codes mapped |
| Style runs | `[u32 byteCount][u32 len][01 00][u32 len-6][80 00 00 00 00 00][tag,value…]` | 3,256 runs cover exactly 184,948 / 184,948 text bytes |
| Saved layout | Frames (62-byte records), then lines `[count][height][paraStart][len]` + 30-byte runs with x positions | 1,014 lines cover 184,948 / 184,948 bytes; line heights add up to the stored frame height on 38 / 38 pages |

Style tags identified: `0201` Latin font, `0202` Arabic font, `7F00` size, `7F06` tracking, `7F07` colour, `7F80` alignment, `7F81` indent. `7F08` is not identified yet (preserved, not interpreted).

## Corrections to the published character tables
Confirmed from the Quranic text in the sample:

| Code | Published | Correct | Evidence |
|---|---|---|---|
| `04 C8` | unmapped | آ | بِآيَاتِ |
| `04 CA` | U+0656 (small mark) | إ | لَا إِلَٰهَ إِلَّا |
| `04 B6` | unknown | ؤ | الْمُؤْمِنُونَ |

## Legacy spelling that must be handled on display
- `ے` stored mid-word (1,469 times): show as `ی`. Otherwise آیات appears as `آےات`.
- `ء` stored before a letter (about 400 times): show as `ئ`. The `ءو` cases (56) need a reader's opinion: ئو or ؤ.
- `ں` directly followed by a letter (7 times): needs a non-joiner.
- Two different spaces (`04 20` and `20`): must be kept apart or saving is not lossless.

Original codes must be kept in the document, with corrections applied only on display and Unicode export.

## Later findings

| Item | Finding | Checked on |
|---|---|---|
| Finding the text | Font count is a u16 at section 4 + 0x14; the font table is preceded by its size (count x 54) | 3 documents |
| Alignment codes | 0 left, 1 right (default), 2 centre, 3 justify, 4 justify including the last line | 3 documents, from line positions |
| Automatic line height | 1.65232 x the largest text size; baseline at 1.30077. The paragraph mark is ignored unless it is alone | 1,006 of 1,006 single lines in the sample |
| Fixed line height | `7F8A`; baseline at 75% of the height | 2 documents |
| Manual page break | u16 at offset 10 of the 62-byte frame record is 1 on the page that the break ends | Sample, page 6 |
| Pages | Groups from 0x510: count, handle, then one page object, four guides, text frame, page number. Page 0 is the document, page 1 the master | 3 documents |
| آ typed as two codes | `04 81 04 B3` | Sample |

