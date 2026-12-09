'use strict';
// Small persistent state (last-seen ids, counters, streaks) plus an append-only event log (JSON lines).
// State saves are debounced and crash-safe; the event log is trimmed by age.
const fs = require('fs');
const path = require('path');
const { atomicWrite, readJsonSafe } = require('./atomic');

function createStore({ dir, debounceMs = 500 } = {}) {
  if (!dir) throw new Error('createStore needs a dir.');
  const file = path.join(dir, 'state.json');
  const logFile = path.join(dir, 'events.jsonl');
  let state = {}, timer = null;

  function init() {
    const { value } = readJsonSafe(file);
    state = value && typeof value === 'object' ? value : {};
    return state;
  }
  function flush() { clearTimeout(timer); timer = null; try { atomicWrite(file, JSON.stringify(state)); } catch { /* next save retries */ } }
  function get(key, fallback) { return key in state ? state[key] : fallback; }
  // Setting undefined forgets a key.
  function set(key, value) {
    if (value === undefined) delete state[key]; else state[key] = value;
    clearTimeout(timer); timer = setTimeout(flush, debounceMs);
    if (timer.unref) timer.unref();
    return value;
  }
  function log(type, data = {}) {
    try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(logFile, `${JSON.stringify({ t: Date.now(), type, ...data })}\n`); } catch { /* logging never throws */ }
  }
  function readLog(sinceMs = 0) {
    try {
      return fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean)
        .map(l => { try { return JSON.parse(l); } catch { return null; } })
        .filter(e => e && e.t >= sinceMs);
    } catch { return []; }
  }
  function trimLog(keepDays = 60) {
    const keep = readLog(Date.now() - keepDays * 864e5);
    try { atomicWrite(logFile, keep.map(e => JSON.stringify(e)).join('\n') + (keep.length ? '\n' : '')); } catch { /* retry next time */ }
    return keep.length;
  }
  return { init, get, set, flush, log, readLog, trimLog };
}

module.exports = { createStore };
