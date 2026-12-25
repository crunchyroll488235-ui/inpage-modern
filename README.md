# InPage Modern

Urdu and Punjabi desktop publishing for Windows that opens and saves InPage `.inp` files. Works offline.

## Status

Version 0.2: the `.inp` engine, the page editor, saving, printing, PDF, and the Punjabi Poetry collection.
What works and what does not is listed in [docs/feature-status.md](docs/feature-status.md).

## Run and test

Needs Node.js 22 or later.

    npm install
    npm start            build and run
    npm test             engine tests
    npm run e2e          drives the real application (groups: editing saving output safety)
    npm run smoke        quick pass through the whole program with tests/fixtures/made.inp
    npm run dist:win     Windows installer in release/ (on Linux this needs Wine, 32-bit included)

Tests that use a real document look for `tests/fixtures/private/surah-3.inp`, which is not stored in the repository.
`INP_EXTRA=a.inp:b.inp npm test` checks more documents.
`PACKAGED=<path to the built program> node tests/e2e/run.mjs editing saving output` tests a packaged build.

The end-to-end tests need Playwright: `npm install --no-save playwright@1.63.0`.

Every push to `main` runs the *Windows* workflow, which builds the installer, installs it, tests the installed program and
keeps the installer under Actions > Windows > Artifacts.

## Layout

| Folder | Contents |
|---|---|
| `src/engine` | `.inp` reading and writing. No dependencies; knows nothing about the screen |
| `src/main` | Windows, menus, files, backups, recovery, printing |
| `src/renderer` | The page editor and interface |
| `src/poetry` | Poetry storage, import from and export to InPage documents |
| `content/poetry` | Drafted verse in plain text, and the style guide that it follows |
| `assets/quran` | Quran text, translations and divisions |
| `assets/blank.inp` | Empty document used by File > New (built by `scripts/make-blank.ts`) |

## Safety rules the code keeps

- A `.inp` file that was opened is never written to. The first save asks for a new name.
- A document is opened for editing only if the engine can rebuild it byte for byte.
- Every saved `.inp` is read back and checked before it is written to disk.
- A file about to be replaced is copied to the backup folder first (last 20 kept).
- Unsaved work is copied every 15 seconds and offered after a crash.

InPage is a trademark of its owner. This is independent software. See `THIRD_PARTY_NOTICES.txt`.
