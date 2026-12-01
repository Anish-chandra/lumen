# Lumen Release Notes

## Version 0.1.0 — Initial Release

### What's New

- **13 workspaces** fully implemented:
  - AI Chat with streaming, markdown, code highlighting, attachments
  - Coding Assistant: explain, review, debug, refactor, test, convert
  - DSA Lab: algorithm problems, hints, complexity analysis
  - Study: subjects, flashcards, quizzes, goals, revision
  - Notes: markdown notes, tags, folders, pinning, AI actions
  - Documents: PDF/DOCX/CSV/Markdown/CSV/JSON/HTML extraction, BM25 retrieval
  - Browser: sandboxed WebContentsView tabs, URL normalization, tracker blocklist
  - Screen Context: explicit source picker, OCR (tesseract.js), model questions
  - Models: OpenAI, Anthropic, Gemini, Groq, DeepSeek, OpenRouter, Ollama, LM Studio, OpenAI-compatible
  - Projects: group conversations, notes, documents
  - History: search, filter, pin, export conversations
  - Privacy: retention, storage stats, data export, clear everything
  - Settings: theme, accent, shortcuts, retention, launch at login

- **Local-first architecture**: SQLite via sql.js WASM, no cloud database
- **Secure credential storage**: Electron safeStorage (DPAPI Windows, Keychain macOS)
- **Content Security Policy**: production hardening, dev mode inline for HMR
- **Context isolation**: on, nodeIntegration off, sandbox on
- **One-shot ai:complete IPC**: workspace tools without polluting chat history
- **Document chunking + BM25**: deterministic retrieval, no embeddings
- **Screen capture opt-in**: explicit source picker, deny-by-default handshake
- **Native shortcuts**: 2 globally registered (show/hide, capture screen)
- **Boot-error screen**: instead of blank window on failure
- **Native notifications**: when reply finishes while window unfocused

### What Is Not Yet Verified

- Live AI provider calls (no API key available in this environment)
- Model discovery with real provider keys
- macOS build and DMG packaging
- Code signing and notarisation
- Auto-update mechanism
- OCR with real screenshot input
- Playwright end-to-end tests
- Windows installer on clean user account

### Known Limitations

- Retrieval is BM25 only (no embeddings or vector store)
- Spaced repetition uses simple scheduler (not SM-2)
- Projects group items without shared context window
- Browser has no download manager, find-in-page, reader mode
- Screen Context capture is a single frame (no continuous recording)
- Chat attachments send only to compatible providers
- No token counting; character heuristics for context trimming
- Conversation export: Markdown/JSON only
- No telemetry, analytics, or crash reporting
- Builds are unsigned
- No auto-update mechanism
- Relies on full-disk encryption for data-at-rest protection
- Prompt-injection mitigation is mitigation, not guarantee
- Browser workspace shares persistent partition (cookies persist between sessions)

### Build Information

| Format | Details |
|--------|---------|
| Source | TypeScript 7.0.2, React 19, Electron 45, Vite 8, Tailwind 3 |
| Main Process | esbuild to CJS, 115.9 kB + 9.1 kB preload |
| Renderer | Vite production, 1.43 MB (428 kB gzip) |
| Installer | NSIS, 165 MB (unsigned), release/Lumen-0.1.0-setup.exe |
| Platforms | Windows 10/11 (tested), macOS (config only, unverified) |
| Dependencies | 58 dev + runtime packages |

### Installation

```powershell
# Install
npm install

# Dev mode
npm run dev

# Build
npm run build

# Packager
npm run pack:win    # Windows NSIS installer
npm run pack:mac    # macOS DMG (unverified in this environment)

# Typecheck
npm run typecheck

# Tests
npm test

# Smoke tests
npm run smoke       # Dev server smoke
npm run smoke:packaged  # Packaged app smoke

# Icons
npm run icons       # Regenerate resources/icon.png, icon.ico, icon-256.png
```

### Verification Status

| Check | Status |
|-------|--------|
| `npm run typecheck` | PASSES |
| `npm test` | 37/37 tests passed |
| `npm run build` | PASSES |
| `npm run pack:win` | installer produced |
| `npm run smoke` | React mounts, 0 console errors |
| `npm run smoke:packaged` | 11/11 API self-tests, all workspaces |

### Contact

This is a local project without a security contact. Forks should add private reporting.

### License

MIT (declared in package.json; LICENSE file should be added before distribution).
