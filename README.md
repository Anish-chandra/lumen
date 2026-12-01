# Lumen

Lumen is a local-first AI desktop workspace for Windows and macOS. It combines chat, coding help, DSA practice, study tools, notes, document Q&A, a sandboxed browser and screen-context capture in one Electron app. Conversations, notes, documents and study data are stored in a SQLite file on your machine; API keys live in the operating system keyring.

This repository contains a complete, buildable application. It is **not** a mock-up: every workspace calls real IPC handlers and, where AI is involved, a real provider adapter. No response is simulated.

## What is implemented

| Workspace | Function |
| --- | --- |
| **AI Chat** | Streaming chat with Markdown, code highlighting, attachments (images, documents, text), stop/regenerate/edit-and-resend, pinning, export, local full-text search. |
| **Coding** | Explain, review, fix, test, refactor, document or convert code. Diffs are shown as code blocks; results can be saved as notes. |
| **DSA Lab** | Problem solving with structured hints, complexity analysis, brute-force → optimal walkthrough, and generated test cases. |
| **Study** | Subjects, flashcards with spaced-repetition style review, AI-generated quizzes with scoring, study goals and revision queue. |
| **Notes** | Folder-based notes with tags, pinning, search and Markdown preview. AI actions: summarise, expand, title, turn into flashcards. |
| **Documents** | Import PDF, DOCX, TXT, Markdown, CSV, JSON, HTML and logs in the renderer (pdf.js / mammoth), chunk and index them in SQLite, retrieve with BM25, then ask questions grounded in the retrieved passages. |
| **Browser** | Tabbed browsing in an isolated `WebContentsView` partition, URL normalisation, bookmarks, optional tracker blocking, "ask about this page" and "summarise page". |
| **Screen Context** | Explicit source picker → screenshot → OCR (tesseract.js, local worker) → ask the model about what is on screen. Saved captures can be reopened or deleted. |
| **AI Models** | Configure OpenAI, Anthropic, Gemini, Groq, DeepSeek, OpenRouter, Ollama, LM Studio and any OpenAI-compatible endpoint. Store keys, edit base URLs, test the connection, discover models. |
| **Projects** | Group conversations, notes and documents into projects with a description and a working set. |
| **History** | Search, filter by workspace, pin, export and delete conversations. |
| **Privacy** | Export all local data as JSON (keys excluded), inspect storage usage, clear captures/conversations/all data, open the data folder. |
| **Settings** | Theme, accent, font size, language, temperature, retention, launch at login, tray, notifications, browser home/search/tracker blocking, and editable keyboard shortcuts. |

Cross-cutting features: 8 rebindable shortcuts (2 registered globally with the OS: show/hide and capture), system tray with quick actions, native notification when a reply finishes while the window is unfocused, dark/light/system themes, and a boot-error screen instead of a blank window.

## Requirements

- Node.js 22 or newer (developed with Node 24).
- Windows 10/11 or macOS 12+.
- A provider API key, **or** a running [Ollama](https://ollama.com) / [LM Studio](https://lmstudio.ai) instance for fully local inference.

## Install and run

```powershell
npm install
npm run dev
```

> **npm 11 note:** npm now blocks dependency install scripts by default, which leaves the Electron binary and esbuild binary uninstalled. If `npm run dev` reports a missing Electron binary, run `npm approve-scripts` (or `node node_modules/electron/install.js` and `node node_modules/esbuild/install.js`) once.

First launch opens AI Chat. Add a key in **Models**, press **Test**, then pick a model in the title bar. Until a key is present the sidebar reports **API key needed** and no request is sent.

### Local models

- **Ollama:** install, run `ollama serve`, pull a model (`ollama pull llama3.2`), then **Models → Ollama → Test**.
- **LM Studio:** start the local server (default `http://127.0.0.1:1234/v1`), then **Models → LM Studio → Test**.

Model lists come from the provider's own endpoint. Context length and capabilities are only shown when the provider reports them; nothing is guessed.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server + Electron, rebuilds and restarts the main process on change. |
| `npm run typecheck` | Strict TypeScript check for main/preload and renderer. |
| `npm test` | Vitest unit/integration tests (settings sanitiser, BM25 chunking/ranking, browser URL policy, JSON parsers, shortcuts, SQLite persistence). |
| `npm run smoke` | Headless dev smoke test: mounts the real renderer via CDP, checks for boot errors and console errors, writes `artifacts/ui-smoke.png`. |
| `npm run build` | Typecheck, bundle main/preload with esbuild, build the renderer with Vite. |
| `npm run pack:win` | Production build + NSIS installer in `release/`. |
| `npm run pack:mac` | Production build + DMG (must be run on macOS). |
| `npm run smoke:packaged` | Launches the packaged app, verifies the preload bridge and a SQLite round-trip through IPC, writes `artifacts/ui-packaged.png`. |
| `npm run icons` | Regenerates `resources/icon.png`, `icon.ico` and `icon-256.png` without external tooling. |

## Project layout

```
src/
  main/            Electron main process
    db.ts          sql.js (SQLite WASM) with atomic file persistence
    secrets.ts     safeStorage-backed credential store
    settings.ts    persisted settings + sanitiser
    providers/     OpenAI-compatible, Anthropic, Gemini, Ollama adapters
    chat.ts        conversation persistence + streaming orchestration
    documents.ts   chunking, BM25 retrieval, document storage
    browser.ts     WebContentsView tabs, URL policy, tracker blocking
    ipc.ts         typed IPC handlers and validation
    window.ts      window creation, CSP, permission policy, capture handshake
  preload/         contextBridge surface (window.lumen)
  renderer/        React 19 + Tailwind UI
    workspaces/    the 13 workspaces
    components/    shared UI primitives
    lib/           API wrapper, Markdown, parsing, OCR, document extraction
  shared/          types, channel names, constants, prompts, API contract
tests/             Vitest suites
scripts/           dev/build/icon/smoke tooling
```

## Data and privacy

- Database: `%APPDATA%\Lumen\lumen.db` on Windows, `~/Library/Application Support/Lumen/lumen.db` on macOS.
- Screenshots: `captures/` inside the same user-data directory.
- API keys: `secrets.bin`, encrypted with Electron `safeStorage` (DPAPI on Windows, Keychain on macOS). If the OS keyring is unavailable Lumen refuses to persist keys rather than storing plaintext.
- Nothing is sent anywhere except the provider you configure. Local providers keep prompts on the machine. The only other network request is the one-time OCR language-model download from the tesseract.js CDN, and only when you run OCR.

See [SECURITY.md](SECURITY.md) for the threat model and [TODO.md](TODO.md) for known gaps. Development notes are in [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md).

## Verified state

At the time of writing:

- `npm run typecheck` passes with TypeScript 7.0.2 (strict).
- `npm test` passes: 6 files, 37 tests.
- `npm run build` completes (main 115.9 kB, renderer 1.43 MB before gzip).
- `npm run pack:win` produces `release/Lumen-0.1.0-setup.exe` (NSIS, unsigned).
- `npm run smoke` and `npm run smoke:packaged` both mount the renderer with zero console errors. The packaged run also passes an 11-area backend self-test through the real preload bridge (notes, documents, projects, study, chat, bookmarks, settings, privacy, providers, shortcuts, captures), creating and cleaning up its own rows.

Streaming against each cloud provider has **not** been exercised with live keys in this environment. The adapters implement the documented wire formats and surface provider errors verbatim; treat live-provider behaviour as unverified until you test it with your own key. See [TODO.md](TODO.md).

## License

MIT (no LICENSE file has been added yet; add one before distributing).
