# Changelog

## 1.2.0 (2026-12-22)
For updating Burrow Hub, Writer and Server from inside the app. Nothing breaks for 1.1.0 callers.
- `createUpdater`: `check()` looks at the app's public GitHub releases; `install()` downloads the installer, runs it silently only if it matches its SHA-256, and closes the app; `tidy()` removes old installers.
- `newer(a, b)` compares versions.
- 22 tests.

## 1.1.0 (2026-12-08)
For Burrow Buddy moving onto burrow-core. Nothing breaks for 1.0.0 callers.
- `createNotifier`: `escalateAfterMin` may be a function, so a settings change applies to the next problem; a bad value falls back to 3.
- `say()` passes the `anim` and `toast` hints to transports.
- `ntfyTransport`: `server` may be a function.
- 17 tests.

## 1.0.0 (2026-12-08)
First release, extracted from Burrow Buddy 0.25.0.
- `createConfig`: settings merged over defaults, encrypted secrets, crash-safe writes, recovery from broken files, nightly backups.
- Ciphers: Electron `safeStorage`, AES-256-GCM with a key from `BURROW_SECRET_KEY` or a key file, and a test-only plain cipher.
- `createStore`, `createErrlog` (with `redact`), `createNotifier` (with `ntfyTransport`), `createHttp`, process helpers.
- `createApp` wires them together.
- 15 tests; CI on Linux and Windows.
