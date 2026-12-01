# Security

This document describes the security model Lumen implements, what it deliberately does **not** do, and the residual risks you should understand before using it with sensitive material.

## Trust boundaries

```
┌──────────────────────────── renderer (sandboxed, no Node) ───────────────────────────┐
│ React UI · Markdown · document parsing (pdf.js/mammoth) · OCR worker · canvas capture │
└───────────────────────────────────────┬──────────────────────────────────────────────┘
                                        │ window.lumen (contextBridge, typed methods only)
┌───────────────────────────────────────▼──────────────────────────────────────────────┐
│ main process: IPC handlers → services (chat, documents, browser, providers)           │
│ SQLite (sql.js) · safeStorage secrets · outbound HTTP to configured providers         │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

- **Web content is untrusted.** Pages in the Browser workspace run in a separate session partition and never receive the preload bridge.
- **Model output is untrusted.** It is rendered as Markdown; raw HTML is not enabled, and links are opened through a scheme-checked handler.
- **The renderer is untrusted from the main process's point of view.** Every handler validates its input and returns a `{ ok, data } | { ok, error }` envelope instead of throwing across the bridge.

## Renderer hardening

`BrowserWindow` is created with:

- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`
- `webviewTag: false`
- `setWindowOpenHandler` denies all new windows and opens `http(s)` links externally.
- `will-navigate` blocks navigation away from the app origin; external `http(s)` targets are handed to the OS browser.
- `will-attach-webview` is cancelled.
- The application menu is removed and the window uses a custom title bar.

A Content-Security-Policy is applied to every response from the default session:

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self' data:;
connect-src 'self' https://cdn.jsdelivr.net https://unpkg.com https://tessdata.projectnaptha.com;
worker-src 'self' blob: https://cdn.jsdelivr.net https://unpkg.com;
media-src 'self' blob:; object-src 'none'; frame-src 'none';
base-uri 'none'; form-action 'none'
```

The dev server adds `'unsafe-inline'` scripts, `ws://localhost:5273` and the localhost HTTP origin. Production builds do not.

Permission requests are denied by default; only `clipboard-sanitized-write` is granted. The app never asks for geolocation, camera, microphone or notifications.

## IPC surface

- The preload script exposes a single frozen-ish object, `window.lumen`, implemented as an explicit list of methods. The renderer cannot call `ipcRenderer` directly or invoke arbitrary channel names.
- Main-process handlers are registered for that same fixed channel list (`src/shared/channels.ts`). Unknown channels are not handled.
- Identifiers are validated with zod (`1–200` chars) before use. Provider IDs are enum-checked. Free-form text is length-capped in the main process (notes 2 MB, titles 300 chars, documents 400 pages, images 20 MB base64, API keys 8 KB). Settings are passed through `sanitizeSettings`, which clamps numbers, validates enums, de-duplicates shortcuts and rejects oversized strings.
- All SQL uses bound parameters; no string concatenation of user input into SQL.
- The renderer cannot execute shell commands. `app:open-external` accepts only `http:`, `https:` and `mailto:` after URL parsing.
- Errors are logged in the main process and returned as messages; stack traces are not sent to the renderer.

## Credentials

- API keys are encrypted with Electron `safeStorage` (DPAPI on Windows, Keychain on macOS) and written atomically to `secrets.bin` with mode `0600` where the platform supports it.
- Keys are never stored in SQLite, never written to logs, and never sent to the renderer. The renderer only sees `hasKey: boolean`.
- If `safeStorage.isEncryptionAvailable()` is false, saving a key throws instead of falling back to plaintext.
- Keys are decrypted only inside the main process when constructing a provider adapter.

## Screen capture

- Capture is initiated only from the Screen Context workspace, which lists sources via `desktopCapturer` and asks you to pick one explicitly.
- `setDisplayMediaRequestHandler` captures only the source ID that the user just selected; the pending ID is consumed once. With no selection it calls `callback({})`, which denies the request rather than capturing a default display.
- Captured PNGs are written by the main process to the app's `captures/` directory. The renderer reopens them through `capture:read` (base64) rather than `file://`.
- Lumen does **not** capture silently, does not hide indicators, and contains no proctoring-evasion, stealth-recording or anti-detection behaviour. It will not help bypass exam or workplace monitoring.

## Browser workspace

- Tabs are `WebContentsView` instances in the `persist:lumen-browser` partition with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` and no preload.
- Permission requests in that partition are denied.
- `window.open` is intercepted: `http(s)` opens in a new Lumen tab, everything else is dropped.
- URL entry accepts only `http:` and `https:`. `javascript:`, `data:`, `file:`, `chrome:`, `devtools:` and other schemes are rejected and fall through to a search query instead.
- An optional, deliberately small tracker blocklist (`TRACKER_HOSTS` in `src/main/browser.ts`) cancels matching requests. It is not a full ad blocker and does not claim to be.
- Page text extracted for "ask about this page" is treated as data. The prompt explicitly frames it as untrusted content, but prompt-injection resistance is inherently imperfect — do not let a model act on instructions found in a web page.

## Documents and OCR

- PDF/DOCX/CSV extraction happens in the renderer. The extracted text is sent to the main process for storage; the original file is not retained.
- Retrieval is deterministic BM25 over stored chunks. There are no embeddings and no external vector service.
- OCR runs in a tesseract.js Web Worker. The engine is bundled; the **language model** is fetched once from `tessdata.projectnaptha.com` (or the jsDelivr/unpkg fallback) and cached. That request reveals your IP to a CDN. Fully offline OCR requires pre-seeding the tesseract cache.
- Model output is never executed. Code blocks are syntax-highlighted text only.

## Data at rest

- `lumen.db` is a normal SQLite file and is **not encrypted**. It contains conversations, notes, documents, study data and captures metadata. Anyone with access to your OS account (or an unencrypted backup) can read it. Use full-disk encryption.
- Deleting conversations/notes/captures removes rows and files, but SQLite may retain free pages until `VACUUM`. The Privacy workspace's "delete everything" path removes the database and secret files.
- Retention settings (captures and conversations) are applied at startup and when settings change.

## Diagnostics and telemetry

- No telemetry, analytics, crash reporting or auto-update pings. All logging is local `console` output.
- The only outbound requests are: the provider you configured, the OCR language CDN on first OCR use, and whatever pages you open in the Browser workspace.

## Known limitations

- Builds are **unsigned**. Windows SmartScreen will warn until you sign them; there is no notarisation for macOS.
- There is no auto-update mechanism, so a compromised build cannot be remotely patched.
- The CSP permits `'unsafe-inline'` styles (required by the styling approach) and, in development only, inline scripts.
- The Browser workspace shares one persistent partition across tabs, so cookies persist between sessions by design.
- Prompt-injection defence is mitigation, not a guarantee.
- Unit tests cover pure logic and the database; there is no automated penetration test.

## Reporting

This is a local project without a security contact. If you fork or deploy it, add a private reporting address here and rotate any key that may have been exposed. Never paste API keys into issues, logs or screenshots.
