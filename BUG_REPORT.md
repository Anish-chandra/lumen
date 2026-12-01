# Lumen Bug Report

**Status**: Phase 0 Baseline — No bugs introduced yet. All existing issues documented in DEVELOPMENT_LOG.md and TODO.md.

## Known Issues (from TODO.md)

### Unverified — Needs Real Environment
- Live provider calls with cloud API keys
- Model discovery edge cases
- Ollama/LM Studio versions against running servers
- OCR on clean machine (CDN language model download)
- macOS build
- Windows installer on clean VM

### Packaging and Distribution
- Code signing (Authenticode, Apple Developer ID)
- Auto-update channel
- LICENSE file
- App icon review at small sizes
- Renderer bundle pruning (pdfjs-dist, tesseract.js, react-syntax-highlighter = most of 1.43 MB)

### Security Hardening
- Database encryption at rest (SQLCipher or encrypted container)
- Bundle tesseract language model with app
- Replace static tracker blocklist or remove claim
- Per-tab permission prompt if Browser ever needs camera/mic
- safeStorage on Linux audit
- CSP report-only mode
- Prompt-injection mitigations for Browser workspace

### Features That Are Intentionally Shallow
- BM25 retrieval only (no embeddings)
- Simple "again/hard/good/easy" scheduler (not SM-2)
- Projects group items without per-project context
- Browser: no download manager, history, find-in-page, reader mode
- Screen Context: single frame only, no continuous recording
- Chat attachments: send only to compatible providers
- No token counting; character heuristics for context trimming
- Conversation export: Markdown/JSON only

### Testing and Quality
- Playwright/WebdriverIO E2E tests
- Testing Library component tests
- chat.ts streaming/abort/regenerate stubs
- sanitizeSettings edge cases (partially covered)
- Accessibility pass
- Internationalisation (English-only UI)

### Developer Experience
- Git repository not initialized
- No CI configured
- No ESLint/Prettier/Biome enforcement
- Split ipc.ts into per-domain modules
- JSDoc on shared API contract
- Replace hand-written sql.js declaration with official types
- Add doctor script

### Known Rough Edges
- Default openai/gpt-4o-mini with no key → sidebar says "API key needed"
- Deleting all data removes DB file while in-memory DB open
- Custom title bar with titleBarOverlay on Windows — high-contrast check needed
- Toast queue can stack errors on repeated provider failures

### Security
- No telemetry, analytics, crash reporting
- No auto-update
- Builds unsigned
- Relies on full-disk encryption for DB protection
- No telemetry, analytics, or crash reporting
- CSP permits 'unsafe-inline' styles in production (required by styling approach)
- Browser workspace shares one persistent partition across tabs (cookies persist)
- Prompt-infection mitigation is mitigation, not guarantee

## Bugs Fixed During Phase 0

None — this is the baseline. All fixes documented in DEVELOPMENT_LOG.md from initial project creation.

## Bugs To Address (Prioritized)

1. **Initialize git repository** — no VCS currently; CI cannot run
2. **Add LICENSE file** — MIT declared in package.json but no actual file
3. **Prune renderer bundle** — pdfjs-dist, tesseract.js, react-syntax-highlighter dominate bundle size
4. **Add tesseract language model bundling** — remove CDN dependency for OCR
5. **Audit safeStorage on Linux** — app targets Windows/macOS only
6. **Add CSP report-only mode** — detect violations during development
7. **Initialize CI** — typecheck + tests on Windows (and statically validate macOS)

## Notes

- All existing code preserved from original empty repository build
- No functionality deleted or replaced without replacement
- All TypeScript strict modes respected (v7.0.2)
- All build scripts working
- All 37 unit tests passing
- All smoke tests passing (dev + packaged)
- Documentation already written (SECURITY.md, TODO.md, DEVELOPMENT_LOG.md, README.md)
