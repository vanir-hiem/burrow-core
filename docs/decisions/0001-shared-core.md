# 0001: A shared core library for the Burrow apps

- **Status:** accepted
- **Date:** 2026-12-08

## Context
Burrow Buddy started as one desktop app. It is now split into three products (burrow-buddy, burrow-hub and
burrow-server) plus a private owner build. All of them need settings, encrypted secrets, saved state, an error
log, notifications and HTTP with timeouts. burrow-server also has to run headless on Linux, where Electron's
`safeStorage` isn't available.

## Options considered

| Option | For | Against |
| --- | --- | --- |
| Copy the modules into each repo | No extra repo; nothing to version | Four copies drift apart; a security fix must be made four times; the secrets rule can be broken in one copy without anyone noticing |
| Keep them inside burrow-buddy and have the others depend on it | One fewer repo | The Hub and the Server would depend on a desktop game companion; installs pull in Electron and three.js |
| One monorepo with workspaces | One place for everything | Hides each product's own history and release cycle, which is the point of the split |
| **A small shared library, pinned by tag** | One fix lands everywhere; rules enforced in one place; each app updates when ready; tested on its own | One extra step for core changes (tag, then raise the pin) |

## Decision
Create burrow-core with only the code that at least two apps use. No dependencies. Secrets go through a
cipher interface so the same code works with the OS keychain (Electron) and with AES-256-GCM (headless). Apps
consume it as a git dependency pinned to a tag.

## Consequences
- Core changes need a tag and a pin bump in each app. Keeping core small keeps that rare.
- Each app's own settings defaults stay in the app; core holds no personal or app-specific values.
- The design rules in `docs/design-rules.md` are now testable in one place.
