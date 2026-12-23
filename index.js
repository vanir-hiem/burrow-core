'use strict';
// burrow-core: the shared foundation of the Burrow apps (Buddy, Hub, Server).
// See README.md for the API and docs/design-rules.md for the rules this code enforces.
const { createConfig, merge } = require('./lib/config');
const { electronCipher, keyCipher, keyFromEnvOrFile, plainCipher } = require('./lib/ciphers');
const { createStore } = require('./lib/store');
const { createErrlog, redact } = require('./lib/errlog');
const { createNotifier, ntfyTransport, inQuietHours } = require('./lib/notify');
const { createHttp, run, processes, launchDetached, ago, isWin } = require('./lib/net');
const { createUpdater, newer } = require('./lib/update');
const atomic = require('./lib/atomic');

// One call that wires the usual set together for an app.
function createApp({ dir, defaults, cipher, allowPlain, transports = [], userAgent } = {}) {
  const config = createConfig({ dir, defaults, cipher, allowPlain });
  const store = createStore({ dir });
  const errlog = createErrlog({ store, config });
  const http = createHttp({ onError: errlog.record, userAgent });
  const notify = createNotifier({ settings: () => config.get(), transports, store });
  function init() { config.init(); store.init(); return api; }
  const api = { config, store, errlog, http, notify, init };
  return api;
}

module.exports = {
  createApp, createConfig, createStore, createErrlog, createNotifier, createHttp, createUpdater, newer,
  electronCipher, keyCipher, keyFromEnvOrFile, plainCipher, ntfyTransport,
  merge, redact, inQuietHours, run, processes, launchDetached, ago, isWin, atomic,
};
