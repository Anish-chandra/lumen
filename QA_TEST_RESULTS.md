# Lumen QA Test Results

**Status**: Phase 0 Baseline Complete

## Test Suites Run

| File | Tests | Result |
|------|-------|--------|
| tests/settings.test.ts | 5 | PASSED |
| tests/documents.test.ts | 8 | PASSED |
| tests/browser.test.ts | 5 | PASSED |
| tests/parse.test.ts | 8 | PASSED |
| tests/db.test.ts | 4 | PASSED |
| tests/shortcuts.test.ts | 7 | PASSED |

**Total**: 37 tests across 6 files — ALL PASSED

## Smoke Tests

| Test | Result |
|------|--------|
| npm run smoke | PASSED — React mounts, 0 console errors |
| npm run smoke:packaged | PASSED — 11/11 API self-tests, all 13 workspaces, 0 console errors |

## Build Tests

| Command | Result |
|---------|--------|
| npm run typecheck | PASSES |
| npm run build | PASSES |
| npm run pack:win | PASSED — installer produced |

## Key Metrics

| Metric | Value |
|--------|-------|
| TypeScript errors | 0 |
| Passing tests | 37/37 |
| Build output size | 1.43 MB (renderer), 115.9 kB (main) |
| Installer size | 165 MB (NSIS, unsigned) |
| API self-tests passed | 11/11 |

## Verified Features

- 13 workspace UI mountings
- SQLite persistence with round-trip
- IPC bridge through preload
- CSP production hardening
- TypeScript strict mode compliance
- NSIS installer generation

## Unverified in This Environment

- Live AI provider streaming (no API key)
- macOS build and signing
- OCR with real image input
- Playwright end-to-end tests
- Code signing verification
