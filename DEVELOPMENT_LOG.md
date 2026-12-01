# Development log

Chronological notes on how Lumen was built, what broke, and what was actually verified. Written for whoever maintains this next — including future me.

## 2026-12-01 — Initial build

### Starting point

`D:\open code` was empty. A search of nearby folders found `C:\Users\anish\Desktop\code\ai-chat-bot`, a Python/FastAPI chatbot with an Endee vector database. It is a different stack and was **not** reused or copied. Everything in this repository was written for this project.

### Stack decisions

- **Electron 45 + React 19 + TypeScript 7 + Vite 8 + Tailwind 3 + Zustand 5.**
  Tailwind 4 was avoided because its PostCSS setup and utility renames would add migration risk for no user-facing benefit.
- **sql.js (SQLite compiled to WASM) instead of better-sqlite3.**
  The app must survive `npm install` on machines without Visual Studio build tools. `better-sqlite3` needs a native ABI rebuild against Electron; `sql.js` is pure WASM. The trade-off is that the whole database is in memory and must be exported to disk. `Db` debounces a write (`lumen.db.tmp` → rename) at 250 ms and flushes on quit, which is atomic on both NTFS and APFS.
- **Main/preload bundled with esbuild to CJS**, `packages: 'external'`. This keeps `sql.js` and its `.wasm` on disk in the normal `node_modules` layout, which is what `require.resolve('sql.js')` expects inside an asar archive.
- **Document extraction in the renderer.** pdf.js and mammoth are browser libraries. The renderer extracts text, sends pages to the main process, and the main process chunks + indexes them. The original file is never persisted.
- **Retrieval is BM25, not embeddings.** Deterministic, offline, no second model or vector service to configure. Quality is keyword-bound; documented in TODO.
- **Browser tabs are `WebContentsView`s** in a separate `persist:lumen-browser` partition, not `<webview>`. `webviewTag` stays disabled.
- **One-shot `ai:complete` IPC** so workspace tools (summarise, quiz generation, OCR questions) do not pollute chat history. Streaming chat uses its own channels and persisted messages.

### Problems hit and fixes

1. **npm 11 blocked install scripts**, so `electron` and `esbuild` shipped without binaries. Fixed by running `node node_modules/electron/install.js` (and esbuild's installer) once. Documented in the README because a fresh clone will hit it again.
2. **TypeScript 7 rejects `baseUrl`** (`TS5102`) and non-relative `paths` (`TS5090`). Both tsconfigs were rewritten to use relative `paths` with no `baseUrl`.
3. **`sql.js` ships no `.d.ts`.** Added `src/main/sql.js.d.ts` covering only `Database`, `Statement`, `SqlJsStatic`, `initSqlJs` and `locateFile`.
4. **`ChunkRow` → `DocumentChunk` cast failed** because SQLite columns are snake_case. Replaced the cast with an explicit mapping (`document_id` → `documentId`) in `documents.ts`.
5. **`ai:complete` turn array was inferred as `role: string`.** Typed the base array as `ChatTurn[]` before filtering empty system prompts.
6. **`mammoth/mammoth.browser` has no types** and `@types/mammoth` does not exist on npm. Added a local module declaration with only the two functions used.
7. **`react-syntax-highlighter` had no bundled types**; installed `@types/react-syntax-highlighter`. Its `Prism` export is a class without `registerLanguage`, so the import was changed to `PrismLight`, which exposes the static registration methods the app needs for on-demand grammars.
8. **pdf.js v6 API drift**: `isEvalSupported` is no longer in `DocumentInitParameters`, and `destroy()` lives on the loading task, not the document proxy. Fixed `extract.ts` to call `task.destroy()`.
9. **tesseract.js v7 `Page` type** has no `words` array in the way the first draft assumed. Word count now derives from the recognised text.
10. **esbuild warned about `import.meta` in CJS output** in `db.ts`. Replaced it with `createRequire(pathToFileURL(path.join(process.cwd(), 'package.json')))` for the Vitest path; Electron takes the `require` branch.
11. **`History.tsx` shadowed the store's `setWorkspace`** with a local filter setter, causing a type error and a confusing UI. Renamed the local state to `workspaceFilter`.
12. **Smoke test initially failed to reach Vite** because Vite 8 printed `localhost` while the script polled `127.0.0.1` (IPv6 vs IPv4 binding). Switched the poll and `VITE_DEV_SERVER_URL` to `localhost`.
13. **Misleading "Model ready" badge.** The sidebar showed ready whenever a model string existed, even with no API key. Added `notReadyReason()` and honest states: *Provider disabled*, *API key needed*, *Model ready*, *No model selected*. The main process already refused keyless cloud calls with a clear error.
14. **Duplicate "Capture region" shortcut.** Both capture shortcuts opened the same picker; the region action did nothing extra. Removed it rather than shipping a button that does not do what it says. Crop/redact remains available as a drag operation inside Screen Context.

### Verification (commands actually run)

```
npm run typecheck   # passes (tsconfig.node.json + tsconfig.web.json, strict)
npm test            # 6 files, 37 tests passed
npm run build       # main 115.9 kB, preload 9.1 kB, renderer 1.43 MB / 428 kB gzip
npm run smoke       # React mounted, 0 console errors, screenshot artifacts/ui-smoke.png
npm run pack:win    # release/Lumen-0.1.0-setup.exe (165 MB), unsigned
npm run smoke:packaged
                    # file:// load from app.asar, bridge = object,
                    # 11/11 backend self-checks passed (notes, documents,
                    # projects, study, chat, bookmarks, settings, privacy,
                    # providers, shortcuts, captures), 0 console errors,
                    # screenshot artifacts/ui-packaged.png
```

The packaged run was the important one: it proves the asar path for the renderer, the unpacked `sql-wasm.wasm`, the sandboxed preload bridge and the production CSP all work together. It also caught the honest-badge change ("API key needed" instead of "Model ready"). Its self-test creates and deletes a note, imports and retrieves a document, builds a project with an item, exercises every study entity (subject, card, quiz, attempt, goal, revision), creates/renames/pins/deletes a conversation, saves and deletes a bookmark, round-trips a setting, reads privacy stats, lists providers, validates shortcuts and lists captures. All 11 areas passed with zero console errors.

### Test coverage

| File | What it proves |
| --- | --- |
| `tests/settings.test.ts` | Enum rejection, numeric clamping, shortcut de-duplication/restoration, oversized-field rejection. |
| `tests/documents.test.ts` | Page chunking bounds, line-ending normalisation, tokenizer stopwords, BM25 ranking order, camelCase mapping, limit handling. |
| `tests/browser.test.ts` | `https`/`http` preservation, bare-host promotion, search fallback, rejection of `javascript:`, `data:`, `file:`, `chrome:` and malformed URLs. |
| `tests/parse.test.ts` | JSON extraction from fenced/prose output, flashcard key variants, quiz validation and rejection of out-of-range answers. |
| `tests/shortcuts.test.ts` | Accelerator matching (modifiers, punctuation, Escape), readable formatting, global-action set. |
| `tests/db.test.ts` | Schema creation, row round-trip, persistence across reopen, foreign-key cascade, transaction rollback. |

### Deliberately not claimed

- No live cloud provider request was made: no API keys were available in this environment. Adapters follow the documented formats, but streaming/error behaviour with a real key is **unverified**.
- No macOS build or signing. No code signing on Windows either.
- No OCR run on a real screenshot in this environment (the worker and CDN fetch were not exercised); the code path is implemented but unverified end to end.
- No automated UI test beyond the two CDP smoke checks.
- The browser workspace was smoke-checked for URL policy only; live page rendering inside `WebContentsView` was not visually verified.

These are tracked in `TODO.md` rather than hidden.
