# TODO

Honest list of what is missing, unverified or deliberately out of scope. Items are ordered by risk to the promise of a "production-quality" app, not by ease.

## Unverified — needs a real environment

- [ ] **Live provider calls.** The adapters implement the documented OpenAI, Anthropic, Gemini, Groq, DeepSeek, OpenRouter, Ollama and LM Studio wire formats, but no request has been made with a real cloud key in this build environment. Verify streaming, usage accounting, rate-limit handling and error text with each provider before relying on it.
- [ ] **Model discovery edge cases.** Providers change their `/models` payloads. Confirm that a key with access to vision/reasoning models still shows correct capability badges (badges only appear when the provider reports them).
- [ ] **Ollama / LM Studio versions.** Tested against the documented HTTP shapes, not against a running local server here.
- [ ] **OCR on a clean machine.** The tesseract worker runs locally, but the language model is downloaded on first use. Verify progress, failure handling and offline behaviour with the CDN blocked.
- [ ] **macOS build.** `npm run pack:mac` has not been run; no Apple hardware or signing identity was available. Window chrome uses `hiddenInset` and should be checked visually.
- [ ] **Windows installer on a clean VM.** The NSIS installer builds and the unpacked app runs here, but install/uninstall, shortcuts and per-user data paths have not been tested from a fresh Windows account.

## Packaging and distribution

- [ ] Code signing (Windows Authenticode, Apple Developer ID) and macOS notarisation.
- [ ] Auto-update channel (e.g. `electron-updater`) with signature verification. Until then, users must reinstall manually.
- [ ] Add a `LICENSE` file matching the `MIT` field in `package.json`.
- [ ] App icon review at small sizes (16/24 px) on both platforms.
- [ ] Reduce renderer bundle: `pdfjs-dist`, `tesseract.js` and `react-syntax-highlighter` account for most of the 1.43 MB. Consider lazy-loading the Documents and Screen workspaces.
- [ ] The packaged app ships every production dependency because the main bundle keeps `node_modules` external. Prune unused packages (e.g. `mammoth` is only needed in the renderer bundle) to shrink the 165 MB installer.

## Security hardening

- [ ] Encrypt the SQLite database at rest (SQLCipher or an encrypted container). Today it relies on full-disk encryption.
- [ ] Bundle the tesseract language model with the app to remove the CDN request entirely.
- [ ] Replace the static tracker blocklist with a maintained, opt-in filter list, or remove the claim and label it "small blocklist".
- [ ] Add a per-tab permission prompt if the Browser workspace ever needs camera/microphone; currently everything except clipboard write is denied.
- [ ] Audit `safeStorage` behaviour on Linux (the app targets Windows/macOS, but the code path exists).
- [ ] Add a Content-Security-Policy report-only mode and a CSP violation logger during development.
- [ ] Consider a `session.setPermissionCheckHandler` test to prevent regressions.
- [ ] Review whether prompt-injection mitigations for the Browser workspace are sufficient (page text is fenced and labelled untrusted, but the model can still be misled).

## Features that are intentionally shallow

- [ ] **Retrieval** is BM25 only. No embeddings, no reranking, no vector store. Good for keyword questions, weak for paraphrase.
- [ ] **Spaced repetition** is a simple "again / hard / good / easy" scheduler with due dates, not a full SM-2 implementation.
- [ ] **Projects** group items but do not provide per-project instructions or a shared context window.
- [ ] **Browser** has no download manager, history view, find-in-page UI or reader mode. Downloads use Electron's default behaviour.
- [ ] **Screen Context** capture is a single frame. There is no continuous/region-recording mode (and no stealth capture will be added).
- [ ] **Chat attachments** send images only to providers whose adapter supports image parts; unsupported providers receive the text prompt and should surface an error rather than silently dropping the image. Verify this per provider.
- [ ] **Token counting** is not implemented; context trimming uses character heuristics in `chat.ts`.
- [ ] **Conversation export** is Markdown/JSON only, no PDF.

## Testing and quality

- [ ] Add Playwright (or WebdriverIO) end-to-end tests for the packaged app: create a note, import a document, run a mocked provider stream, capture flow with a fake media stream.
- [ ] Add component tests with Testing Library (installed but unused) for the composer, model picker and study review flow.
- [ ] Test `chat.ts` streaming/abort/regenerate with a stub HTTP server instead of a live provider.
- [ ] Add tests for `sanitizeSettings` shortcut conflicts and retention clamping edge cases (partially covered).
- [ ] Accessibility pass: focus order in modals, `aria-live` for streaming output, contrast of muted text on light theme, keyboard-only navigation of the sidebar and browser chrome.
- [ ] Add a lightweight error boundary per workspace so one failing panel does not blank the app.
- [ ] Internationalisation: UI strings are English-only; the `language` setting currently affects OCR and prompts, not the interface.

## Developer experience

- [ ] Initialise a git repository and add CI (typecheck + tests + build on Windows and macOS).
- [ ] Add ESLint/Prettier or Biome and run it in CI. The code is consistently formatted by hand but not enforced.
- [ ] Split `src/main/ipc.ts` (~1000 lines) into per-domain handler modules.
- [ ] Add JSDoc to the shared API contract and generate a channel reference.
- [ ] Replace the hand-written sql.js declaration with official types if upstream ships them.
- [ ] Add a `doctor` script that checks Node version, Electron binary, install-script approval and provider reachability.

## Known rough edges

- [ ] First launch defaults to `openai` / `gpt-4o-mini`; the sidebar now says **API key needed**, but the model picker still shows the default string until models are discovered.
- [ ] Deleting all data removes the database file while the in-memory database is still open; the app prompts for a restart, but the behaviour should be verified under load.
- [ ] The window uses a custom title bar with `titleBarOverlay` on Windows; check high-contrast mode and Windows 10 rendering.
- [ ] Toast queue can stack many errors if a provider fails repeatedly during streaming.
