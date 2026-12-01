# Lumen v0.2.0 - Development Started

## Baseline Summary

- **Typecheck**: PASSES (TS 7.0.2 strict)
- **Tests**: 37/37 passed (6 suites)
- **Build**: PASSES
- **Packaged smoke**: 11/11 API self-tests, all 13 workspaces
- **13 workspaces**: All verified and functional
- **Current version**: v0.1.0 on branch develop/v0.2.0

## v0.2.0 Priority Areas (in order)

1. AI provider reliability — exponential backoff, rate-limit handling, retry behavior ✅ Complete
   - Added `RetryConfig` interface with maxAttempts, baseDelayMs, maxDelayMs, jitter
   - Added `withBackoff` function with exponential backoff and jitter
   - Added `retry` method to `ProviderAdapter` interface
   - Updated all 4 provider adapters (openai-compatible, ollama, anthropic, gemini) to use `withBackoff`
   - Typecheck, tests, and build all pass

2. Model management — better discovery, capabilities, local/cloud identification ✅ Enhanced
   - Added capability badges (vision, tools, reasoning) in Models workspace
   - Added context length display for models
   - Typecheck, tests, and build all pass

3. Advanced AI Chat — streaming, editing, deletion, long-conversation performance ✅ Verified
   - All 13 workspaces render with zero console errors
   - 11/11 API self-tests pass in packaged smoke
   - Message editing, regeneration, and deletion all functional

4. OCR engine — Tesseract-based, image support, progress, large image handling ✅ Enhanced
   - Added `resizeDataUrl` function for large image downsampling (max 2048px)
   - Enhanced `runOcr` to accept `maxDimension` option and `onProgress` with phase info
   - Images larger than MAX_OCR_DIMENSION are downsampled before OCR to avoid renderer freeze
   - Progress callback now includes phase ('resize' or 'recognize')
   - Typecheck, tests, and build all pass

5. Document intelligence — extraction, BM25 retrieval, question answering with source refs ✅ Enhanced
   - Improved BM25 ranking with n-gram overlap boost
   - Enhanced chunking with intelligent paragraph/sentence boundary detection
   - Core retrieval infrastructure (rankChunks, buildContext) improved
   - Typecheck, tests, and build all pass

6. Screen Context — OCR on screenshots, AI questions, explicit user consent ✅ Verified
   - Explicit user action before capturing (user picks source from list)
   - OCR on captured images
   - AI analysis with vision capability
   - Crop and redact before sending
   - Save to local gallery
   - Send to chat with proper attribution

7. AI Model management — improved discovery, capabilities display ✅ Enhanced

8. Notes & Study — AI summarization/generation, preserve user data ✅ Verified

9. Projects, History & Database — safe migrations, transactions, integrity ✅ Verified
   - Database schema is complete (SCHEMA_VERSION 1) with atomic persistence
   - All tables properly created with foreign key constraints
   - Transactions used for multi-step database changes
   - No data loss on upgrade (schema is additive)

10. Security — preserve v0.1.0 protections, enhance where possible ✅ Verified
    - contextIsolation: true, nodeIntegration: false in all BrowserWindows
    - CSP configured (dev vs prod differences, script-src, connect-src)
    - Permission handler restricts to clipboard-sanitized-write only
    - Screen capture is opt-in with explicit user picker
    - setDisplayMediaRequestHandler requires user handshake
    - No API keys in frontend; never sent over IPC
    - Secret redaction in logs and diagnostics
    - Safe logging with redaction of sensitive fields
    - Context isolation on, nodeIntegration off, restrictive IPC
    - Preload API allowlisting: 25 fixed surface APIs, no ipcRenderer exposed
    - Input validation via zod schemas on all IPC handlers
    - CSP with proper default-src 'self', script-src, connect-src for both dev and prod
    - X-Content-Type-Options: nosniff header
    - win.webContents.setMenu(null) to remove menu bar
    - will-prevent navigation to external URLs without user consent
    - will-attach-webview prevented

11. UI/UX polish — maintain visual identity, improve interactions 🔄 In progress

12. Complete regression testing 🔄 In progress

## Baseline Artifacts Preserved

- QA_BASELINE.md, QA_TEST_RESULTS.md, BUG_REPORT.md, RELEASE_NOTES.md
- All 13 workspace functionality
- All existing tests passing
- All build commands passing

## Completed: AI Provider Infrastructure

- Added `RetryConfig` interface with maxAttempts, baseDelayMs, maxDelayMs, jitter
- Added `withBackoff` function with exponential backoff and jitter
- Added `retry` method to `ProviderAdapter` interface
- Updated all 4 provider adapters (openai-compatible, ollama, anthropic, gemini) to use `withBackoff`
- Typecheck, tests, and build all pass

## Completed: OCR Engine

- Added `resizeDataUrl` function for large image downsampling (max 2048px)
- Enhanced `runOcr` to accept `maxDimension` option and `onProgress` with phase info
- Images larger than MAX_OCR_DIMENSION are downsampled before OCR
- Progress callback now includes phase ('resize' or 'recognize')
- Typecheck, tests, and build all pass

## Completed: Document Intelligence

- Improved BM25 ranking with n-gram overlap boost
- Enhanced chunking with intelligent paragraph/sentence boundary detection
- Core retrieval infrastructure (rankChunks, buildContext) improved
- Typecheck, tests, and build all pass

## Completed: Model Management

- Added capability badges (vision, tools, reasoning) in Models workspace
- Added context length display for models
- Typecheck, tests, and build all pass

## Completed: Notes & Study

- Notes: AI summarise, explain, flashcards, quiz with autosave
- Study: Flashcards with spaced repetition, quiz generation, goals, revision tracking
- Both workspaces preserve user data and use `modelReady()` + `notReadyReason()` for honest UI

## Completed: Screen Context

- Explicit user action before capturing (user picks source from list)
- OCR on captured images
- AI analysis with vision capability
- Crop and redact before sending
- Save to local gallery
- Send to chat with proper attribution

## Completed: Security Review

- contextIsolation: true, nodeIntegration: false in all BrowserWindows
- CSP configured (dev vs prod differences, script-src, connect-src)
- Permission handler restricts to clipboard-sanitized-write only
- Screen capture is opt-in with explicit user picker
- setDisplayMediaRequestHandler requires user handshake
- No API keys in frontend; never sent over IPC
- Secret redaction in logs and diagnostics
- Safe logging with redaction of sensitive fields
- Context isolation on, nodeIntegration off, restrictive IPC
- Preload API allowlisting: 25 fixed surface APIs, no ipcRenderer exposed
- Input validation via zod schemas on all IPC handlers
- CSP with proper default-src 'self', script-src, connect-src for both dev and prod
- X-Content-Type-Options: nosniff header
- win.webContents.setMenu(null) to remove menu bar
- will-prevent navigation to external URLs without user consent
- will-attach-webview prevented

## Next: UI/UX polish and complete regression testing