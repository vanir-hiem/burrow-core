# burrow-core

The shared foundation of the Burrow apps. It gives every app the same crash-safe settings, encrypted secrets,
saved state, scrubbed error log, notifications and HTTP helpers, so a fix or a security rule lands once and
every app gets it.

| Used by | What it is |
| --- | --- |
| [burrow-buddy](https://github.com/vanir-hiem/burrow-buddy) | Desktop companion for an Old School RuneScape clan: human-in-the-loop intake, MCP server, adoption metrics |
| [burrow-hub](https://github.com/vanir-hiem/burrow-hub) | Smart home screen with per-person permissions and an audit log |
| [burrow-server](https://github.com/vanir-hiem/burrow-server) | Self-running archive for publicly available video |

Plain JavaScript, Node 20+, **no dependencies**. Runs inside Electron (keys encrypted by the OS) or on a headless
server (keys encrypted with AES-256-GCM).

## Why a shared core
Three apps need the same basics. Copying them means a bug fixed in one app stays broken in the others, and
the rules about secrets drift apart. The decision and the options weighed are in
[docs/decisions/0001-shared-core.md](docs/decisions/0001-shared-core.md).

## Install
Each app pins a tagged version, so a change here never reaches an app until that app chooses to update:

```json
"dependencies": { "burrow-core": "github:vanir-hiem/burrow-core#v1.1.0" }
```

For local work on both at once: `npm link ../burrow-core` in the app.

## Use

```js
const core = require('burrow-core');

// In Electron:  core.electronCipher(require('electron').safeStorage)
// On a server:  core.keyCipher(core.keyFromEnvOrFile('/var/lib/burrow/secret.key'))
const app = core.createApp({
  dir: '/var/lib/burrow',
  defaults: { quietHours: { enabled: true, start: 22, end: 7 } },
  cipher: core.keyCipher(core.keyFromEnvOrFile('/var/lib/burrow/secret.key')),
  transports: [core.ntfyTransport({ topic: () => app.config.secret('ntfy') })],
}).init();

app.config.setSecrets({ jellyfin: '...' });        // encrypted in secrets.bin, never in settings.json
const items = await app.http('https://archive.org/advancedsearch.php?q=dallas&output=json');
app.notify.problem('archive', 'Archive search down', 'No answer for 3 checks'); // escalates to the phone after 3 min
app.notify.resolve('archive', 'Answering again');
app.errlog.record('archive', err);                 // tokens and saved keys are scrubbed first
```

## Modules

| Module | Does | Key guarantees |
| --- | --- | --- |
| `createConfig` | Settings merged over defaults, plus secrets | Writes are atomic with a `.bak`; a broken file is copied aside, never overwritten; secrets are encrypted at rest; the plain cipher is refused outside tests |
| `createStore` | Small saved state and an append-only event log | Debounced, crash-safe saves; log trimmed by age |
| `createErrlog` | "Recent problems" list | Every message is scrubbed of saved keys, webhook URLs and token shapes; repeats merge |
| `createNotifier` | Messages, open problems, escalation | Mute, quiet hours and cooldowns in one place; transports are swappable and a failing one never blocks the rest |
| `createHttp` | `fetch` with a timeout and readable errors | Failures are logged through errlog |
| `createUpdater`, `newer` | Updates from the app's own GitHub releases | Only runs an installer that matches its published SHA-256, only when the person asks, and leaves no old installers behind |
| `run`, `processes`, `launchDetached`, `ago` | Process and formatting helpers | Windows and Linux |

## Design rules
The rules this code enforces for every app are in [docs/design-rules.md](docs/design-rules.md).

## Tests

```
npm test
```

17 tests on Node's built-in runner cover settings round-trips, recovery from a corrupted settings file and from
secrets encrypted with the wrong key, backup rotation, redaction, notifier cooldowns, quiet hours and escalation.
CI runs them on Linux and Windows for every push.

## How this was built
I directed Claude Code (an AI coding agent) to extract this library from a working desktop app. I set the
scope and the rules in [docs/design-rules.md](docs/design-rules.md), reviewed every change, and accepted it only
once the tests passed.

## License
MIT
