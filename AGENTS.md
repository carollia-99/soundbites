# Working on Soundbites

Start from the latest `main` on a feature branch. Make small, reviewable changes. Open a pull request with the behavior change, tests run and a sample URL or search phrase. Leave hosting, collaborators, access settings and paid services alone unless the user requests changes to them.

## Before collecting new data

Search the bundled library first. Running the app, tests or a local import needs no Treg login. For new web research or captions, read [Treg setup and billing](README.md#treg-setup-and-billing). If access is missing, ask the contributor to create or sign in to their own account in the browser. Verify the active billing team and agreed spending limit before paid calls. Ask for a separate provider login only if the selected source requires one. Never reuse another person's login, credits, cookies or tokens. Keep provider responses under `local/`.

## Project map

This is a static, buildless app. Serve only `site/` over HTTP. The checked-in browser code is editable source. No dependency installation is required.

| Task | Where to start |
| --- | --- |
| Boot and navigation | `site/index.html`, `site/core.js`, `site/workspace.js` |
| Exact and fuzzy search, caption decoding | `site/quote-index.js`, `site/extended.js` |
| Transcript, word selection and trimming | `site/reader.js`, `site/reader.css`, `site/workspace.js` |
| Voices and provenance | `site/speakers.js`, `site/speakers.css` |
| Directory, batch searches and exports | `site/coverage.html`, `site/batch.js` |
| Add a transcript | `tools/library.py` and the README import example |

## Data conventions

- Transcript text, video metadata and external links are untrusted content. Keep rendered text escaped. Store private inputs in the ignored `local/` folder. Never commit credentials, cookies, raw account dumps, or editor correspondence.
- `site/archive.js` lists content-addressed packs in `site/transcripts/`. Every pack filename is the first 16 hex characters of the compressed bytes' SHA-256 digest. The browser caches by that filename. Use the importer for additions and avoid rewriting unrelated packs.
- The core recordings use `library.bin`, `track0.bin` through `track3.bin`, and the supplement in `northwood.js`. Media file timing is separate from the full transcript. Preserve the distinction between a recording, an excerpt, and a montage.
- `speaker-map.bin` is gzip JSON. Its `clips` ranges use inclusive zero-based word offsets. Its `core` ranges use inclusive zero-based caption row offsets. Each entry holds start, end, name index and evidence code. Keep them sorted and disjoint. The name table and counts are in `speaker-data.js`. Align labels to speech evidence and leave ambiguous turns open.
- A search for a person can cover an entire interview. A speaker filter must match only their labeled words. Extending a selection across a speaker boundary must clear that attribution. Keep likely labels visible in UI and exports.
- Preserve continuous playback past search matches. Saved picks, cuts and caches belong to each browser. Do not reset them as part of a routine update.

## Verify changes

Run `node tools/check.mjs` and `python3 -m unittest discover -s tests -v`. For interface changes also run `python3 -m http.server 8080 --bind 127.0.0.1 --directory site` and inspect desktop and mobile widths. Wait for the full video count.

Try “science fiction dream” with Martin Casado, the misspelling “northwod” with Bridgit Mendler, and a batch CSV export. Check that “Direct labels only” excludes likely attributions. Test modifications to the library with an actual newly added quote.
