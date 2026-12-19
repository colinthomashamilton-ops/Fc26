# FMM27 Ultimate Editor

A browser-based analyser and editor for Football Manager Mobile 27 `.fms` save files. It is plain HTML, CSS and ES modules with no build step. Everything runs locally in the browser: files are never uploaded, and the originals are kept unchanged in IndexedDB.

## Status: read this first

**No real FMM27 save was available while this was built**, so the FMM27 record layout is **not** built in. The editor does not guess it. What has been built and tested:

- **A container and encoding analyser that makes no format assumptions.** It detects zlib, gzip, raw deflate and ZIP streams, including streams embedded after a custom header, and decodes them with its own inflater. That inflater reports exactly where each stream ends. The analyser also finds single-byte XOR obfuscation, finds size fields that refer to streams, and flags high-entropy (encrypted or unknown) data. It recognises zstd, LZ4, XZ, bzip2, 7z and SQLite signatures but cannot decode those formats.
- **Structure discovery.** The analyser extracts strings in five encodings and suggests record strides. The Format Lab adds a hex view, text search, a record aligner and a **field finder**: give it 2–5 players with values you can see in the game, and it returns only the byte offsets that match every sample.
- **Declarative format profiles.** A profile is JSON that maps fields to offsets. Players, clubs, staff and competitions come only from a profile. A field shows in the UI only if the profile maps it, and only fixed-width integer fields the profile marks `editable` can be changed, within bounds.
- **Export.** The editor applies edits to a copy of the decoded payload and re-encodes only the streams that changed. Everything else stays byte-for-byte, and size fields are updated. It then re-parses the result independently: it checks that the payload layout is the same, that no byte outside the edited fields changed, that every edited value reads back, and that record counts are unchanged.
- **Analysis views.** These are the Player Database (search, filters, comparison, editing), Squad Management (best XI, depth charts, rankings, strengths and weaknesses, age profile), Player Development (projections, CA/PA tracking across saves of a career, training focus, historical comparisons) and the Club Database (finances, staff, squads, transfer and contract data, competitions). Each one works from whichever fields are mapped. Ratings, roles, personality labels and projections are the **editor's own models**, labelled as such, not the game's calculations.

**Exports are never claimed to be FMM27-compatible.** Each export is marked “not verified in FMM27” until you open it in the game and record the result in the Save Exporter.

## Mapping FMM27 (first run with a real save)

1. **Save Importer:** import the `.fms` file. Read the diagnostics: which compression was found, its coverage and size fields, and whether re-compression is byte-identical.
2. **Format Lab:** search for a player name you know. In the hex view, check how the name is stored (length prefix, encoding).
3. Use the **field finder**: enter 3–5 players and their age (or another visible value), find the offsets, and add them as fields.
4. Use the **record aligner** to confirm a fixed stride, then write it into the profile as a `table`. If records are variable-length, use `sequential` and position fields with `{"after": ...}`.
5. Preview the profile, check the values against the game for several players, set `"verified": true`, then save and activate it.
6. Export profiles as JSON to share them or reuse them on later saves.

## Run

```
npm run serve        # python3 -m http.server 8080, then open http://localhost:8080
npm test             # engine tests (Node 18+), synthetic fixtures
```

ES modules and Web Workers need the page to be served over HTTP, not opened as `file://`.

## Layout

```
js/engine/   save-processing engine, no DOM (inflate, container, structure, profile, exporter, analytics, worker)
js/store/    IndexedDB persistence (originals, profiles, edits, backups, exports, snapshots)
js/app/      controller bridging engine and UI
js/ui/       shell helpers and one module per view
tests/       node:test suite; fixtures/ are SYNTHETIC files for testing only, not FMM27 data
docs/        profile format reference
```

`Main.js` is an unrelated, earlier Paletools userscript and is not part of the editor.
