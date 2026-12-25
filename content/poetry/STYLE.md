# Style guide for the Punjabi verse

Measured from the poet's own Surah Aal-e-Imran (463 couplets, parts 51 to 79). New verse follows it so that the whole
collection reads as one voice.

## Form
- One couplet for each ayah. A long ayah gets several; two or three very short ayahs may share one.
- Metre of *Saif-ul-Malook*: each half is 16 + 12 beats, with one pause, written `۔`, between them.
- The two halves rhyme. A repeated closing word is fine when the words before it rhyme (`کماون والا` / `وساون والا`).
- 12 to 26 words in a couplet; most have 16 to 18.

## Voice
- Plain spoken Punjabi, warm and direct, with everyday images. Not Urdu with Punjabi endings.
- Allah: اللہ، رب، خدا، پاک خداوند، سائیں. The Prophet ﷺ: `محبوبا`, always with تہاڈے / تہانوں.
- `قُلْ` becomes `محبوبا کہو`, `محبوبا فرماؤ` or `آکھو`.
- Favourite words: تائیں، ناہیں، تھیں، اتے، نالے، ایہو، اوہو، سداوے، کماون، سوایا، پیارا، اوڑک، ککھ.
- Spelling: اوہناں، تہانوں، جہڑا، کیا (also asks a question)، تاں جے، ای، نیں.

## Meaning
- Work from the ayah with both translations open, and name them as the source.
- Say what the ayah says. An image may carry the meaning but must not add a fact, a ruling, a name or a story.
- Watch who is speaking. Where Allah speaks, the couplet must not slip into a storyteller's voice.
- Where scholars read an ayah differently, follow the translation, keep to the literal words, and add a `?` line for the reviewer.
- It is never called a translation, a tafsir or the Quran.

## Checks
`npm test` refuses a batch when an ayah is missing or does not exist, a pause or rhyme is missing, a line is repeated, a source
is missing, or a character cannot be stored by InPage. It cannot judge meaning or beauty: only a person can approve a couplet.

## Where things stand
| Batch | Surahs | Ayahs | State |
|---|---|---|---|
| 1 | 1, 93 to 114 | 164 | Drafted, not reviewed |
| 2 | 78 to 92 | 407 | Drafted, not reviewed |
| 3 | 67 to 77 | 431 | Drafted, not reviewed |
| 4 | 58 to 66 | 137 | Drafted, not reviewed |
| 5 | 50 to 57 | 474 | Drafted, not reviewed |
| 6 | 46 to 49 | 120 | Drafted, not reviewed |
| 7 | 42 to 45 | 238 | Drafted, not reviewed |
| 8 | 39 to 41 | 214 | Drafted, not reviewed |
| 9 | 36 to 38 | 353 | Drafted, not reviewed |
| 10 | 33 to 35 | 172 | Drafted, not reviewed |
| 11 | 29 to 32 | 193 | Drafted, not reviewed |
| 12 | 27 and 28 | 181 | Drafted, not reviewed |
| 13 | 24 to 26 | 368 | Drafted, not reviewed |
| 14 | 22 and 23 | 196 | Drafted, not reviewed |
| 15 | 20 and 21 | 247 | Drafted, not reviewed |
| 16 | 18 and 19 | 208 | Drafted, not reviewed |
| 17 | 16 and 17 | 239 | Drafted, not reviewed |
| 18 | 13 to 15 | 194 | Drafted, not reviewed |
| 19 | 11 and 12 | 234 | Drafted, not reviewed |
| 20 | 8 to 10 | 313 | Drafted, not reviewed |
| 21 | 6 and 7 | 371 | Drafted, not reviewed |
| 22 | 4 and 5 | 296 | Drafted, not reviewed |
| 23 | 2 | 286 | Drafted, not reviewed |
| **All** | **113 surahs** | **6,036** | **5,084 couplets, 114 questions marked for a scholar, none approved yet** |

Surah 3 is the poet's own work and stays in the poet's file; it is imported on their computer, not stored here.
Every other surah now has a first draft. The poet read the earlier drafts, liked the tone and asked for all the rest.
"Drafted" means the lines passed the checks above and a second reading by the drafter. It does not mean the meaning has been confirmed:
each section still needs a person who knows the Quran, above all the rulings in surahs 2, 4, 5, 8 and 9.
If the poet's own verse for one of these surahs turns up later, importing it asks before it replaces a draft, and drafts never replace the poet's verse.
The 114 questions are also written out in Urdu in `content/review/scholar-questions.txt`. `node scripts/make-scholar-list.mjs out.pdf`
prints them for a scholar, each with its ayah, its couplets and room for an answer; it stops if a note has no Urdu question.

`node scripts/make-book.mjs <the poet's surah-3.inp> out.pdf` prints the whole collection as one book, Surah 1 to 114, with contents, links and bookmarks.
The poet's file is only read.
