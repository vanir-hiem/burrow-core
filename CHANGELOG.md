# Changelog

## 1.0.0 (2026-12-08)
First release, extracted from Burrow Buddy 0.25.0.
- `createConfig`: settings merged over defaults, encrypted secrets, crash-safe writes, recovery from broken files, nightly backups.
- Ciphers: Electron `safeStorage`, AES-256-GCM with a key from `BURROW_SECRET_KEY` or a key file, and a test-only plain cipher.
- `createStore`, `createErrlog` (with `redact`), `createNotifier` (with `ntfyTransport`), `createHttp`, process helpers.
- `createApp` wires them together.
- 15 tests; CI on Linux and Windows.
