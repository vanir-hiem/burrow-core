'use strict';
// Crash-safe file helpers. Every write goes to a temp file, is flushed to disk, keeps the previous good copy as
// `.bak`, then replaces the original by rename. A power cut leaves either the old file or the new one, never half.
const fs = require('fs');
const path = require('path');

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { if (fs.existsSync(file) && fs.statSync(file).size > 0) fs.copyFileSync(file, `${file}.bak`); } catch { /* best effort */ }
  fs.renameSync(tmp, file);
}

// Returns the parsed JSON, or undefined when the file is missing, empty, zero-filled or not valid JSON.
function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.trim() || /^\0+$/.test(text)) return undefined;
    return JSON.parse(text);
  } catch { return undefined; }
}

// Copies an unreadable file aside (never deletes it) so a person can recover it by hand.
function keepBroken(file) {
  try { if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.unreadable-${Date.now()}`); } catch { /* best effort */ }
}

// Reads JSON with fallback: the file, then its `.bak`. `recovered` is true when the fallback was used.
function readJsonSafe(file) {
  const value = readJson(file);
  if (value !== undefined || !fs.existsSync(file)) return { value, recovered: false };
  keepBroken(file);
  const bak = readJson(`${file}.bak`);
  return { value: bak, recovered: bak !== undefined };
}

module.exports = { atomicWrite, readJson, readJsonSafe, keepBroken };
