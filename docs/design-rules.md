# Design rules

Every Burrow app follows these rules. Where a rule can be enforced in code, burrow-core enforces it, so an app
can't break it by accident.

| # | Rule | Enforced by |
| --- | --- | --- |
| 1 | **Keys live only in the encrypted secrets file.** Never in settings, code, logs or diagnostics. | `createConfig` keeps secrets apart from settings; `createErrlog` scrubs saved key values and common token shapes from every message |
| 2 | **No plain-text secrets outside tests.** | `createConfig` refuses `plainCipher` unless `allowPlain` is set |
| 3 | **Never lose a person's data to a crash.** Writes are atomic and keep the last good copy. | `atomicWrite` (temp file, fsync, `.bak`, rename) |
| 4 | **A broken file is kept, never overwritten.** The app recovers from the last good copy and says so. | `keepBroken`, `health().recovered` |
| 5 | **Connection tests only read.** A test uses GET or the service's read-only "who am I" call; it never posts, edits or restarts. | Convention in each app's connection-test module |
| 6 | **Nothing is posted to a shared channel without a confirm step** showing the exact text and where it goes. Posts are edited, never deleted. | Convention in each app's UI |
| 7 | **Least privilege.** Each person, phone or screen can do only what its role allows, and every action, allowed or blocked, is logged. | burrow-hub permissions and audit log |
| 8 | **One alert path.** Every watcher reports through the notifier, so mute, quiet hours and cooldowns behave the same everywhere. | `createNotifier` |
| 9 | **Fail quietly, record clearly.** Logging and notifying never throw; failures go to the error log in plain English. | `createErrlog`, `createHttp` |

## Changing a rule
A rule changes through a decision record in `docs/decisions/`, a new minor version of burrow-core and a
changelog entry, so each app sees the change when it raises its pinned version.
