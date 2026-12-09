'use strict';
// Settings and secrets for one app.
//  - Settings: plain JSON (`settings.json`) merged over the app's defaults. Never holds keys.
//  - Secrets: one encrypted file (`secrets.bin`). Read with secret(name), written with setSecrets(patch).
// Both files are written crash-safe (see atomic.js) and a broken file is kept aside, never overwritten.
const fs = require('fs');
const path = require('path');
const { atomicWrite, readJson, keepBroken } = require('./atomic');

// Deep merge for settings. Arrays replace, objects merge, `null` in the override resets to the default.
function merge(base, over) {
  if (over === null) return null;
  if (Array.isArray(base)) return Array.isArray(over) ? over : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    for (const k of Object.keys(over || {})) out[k] = merge(base[k], over[k]);
    return out;
  }
  return over === undefined ? base : over;
}

const BACKUP_RE = /^settings-\d{4}-\d{2}-\d{2}\.json$/;

function createConfig({ dir, defaults = {}, cipher, allowPlain = false, keepBackups = 14 } = {}) {
  if (!dir) throw new Error('createConfig needs a dir.');
  if (!cipher) throw new Error('createConfig needs a cipher (electronCipher, keyCipher or, for tests, plainCipher).');
  if (cipher.name === 'plain' && !allowPlain) throw new Error('plainCipher is for tests only; pass allowPlain: true.');

  const file = path.join(dir, 'settings.json');
  const secretFile = path.join(dir, 'secrets.bin');
  const backupDir = path.join(dir, 'backups');
  let cfg = merge(defaults, {}), secrets = {};
  const state = { recovered: { settings: false, secrets: false }, secretsBroken: false, plainOnDisk: false };

  function newestBackup() {
    try {
      for (const f of fs.readdirSync(backupDir).filter(f => BACKUP_RE.test(f)).sort().reverse()) {
        if (readJson(path.join(backupDir, f)) !== undefined) return path.join(backupDir, f);
      }
    } catch { /* no backups yet */ }
    return null;
  }

  function readSecrets(f) {
    try {
      const raw = fs.readFileSync(f); if (!raw.length) return undefined;
      // A save made while encryption wasn't ready leaves plain JSON; read it so keys aren't lost, re-encrypt on load.
      try { const o = JSON.parse(raw.toString('utf8')); if (o && typeof o === 'object') { state.plainOnDisk = true; return o; } } catch { /* encrypted */ }
      if (!cipher.available()) return undefined;
      const o = JSON.parse(cipher.decrypt(raw));
      return o && typeof o === 'object' ? o : undefined;
    } catch { return undefined; }
  }

  function writeSecrets() {
    const json = JSON.stringify(secrets);
    atomicWrite(secretFile, cipher.available() ? cipher.encrypt(json) : Buffer.from(json));
    state.secretsBroken = false; state.plainOnDisk = !cipher.available();
  }

  function init() {
    let saved = readJson(file);
    if (saved === undefined && fs.existsSync(file)) {
      keepBroken(file);
      saved = readJson(`${file}.bak`);
      if (saved === undefined) { const b = newestBackup(); saved = b ? readJson(b) : undefined; }
      if (saved !== undefined) { state.recovered.settings = true; try { atomicWrite(file, JSON.stringify(saved, null, 2)); } catch { /* retry on next save */ } }
    }
    cfg = merge(defaults, saved || {});

    secrets = {}; state.secretsBroken = false;
    if (fs.existsSync(secretFile)) {
      let got = readSecrets(secretFile);
      if (got === undefined) {
        keepBroken(secretFile);
        got = readSecrets(`${secretFile}.bak`);
        if (got !== undefined) { state.recovered.secrets = true; try { fs.copyFileSync(`${secretFile}.bak`, secretFile); } catch { /* keep going */ } }
        else state.secretsBroken = true;
      }
      secrets = got || {};
      if (state.plainOnDisk && got && cipher.available()) { try { writeSecrets(); } catch { /* retry on next save */ } }
    }
    return cfg;
  }

  function save(patch) { cfg = merge(cfg, patch); atomicWrite(file, JSON.stringify(cfg, null, 2)); return cfg; }
  function secret(name) { return secrets[name] || ''; }
  function setSecrets(patch) {
    for (const [k, v] of Object.entries(patch)) { if (v === null || v === '') delete secrets[k]; else secrets[k] = String(v); }
    writeSecrets();
  }

  // Nightly copy of settings.json (never secrets.bin), keeping the newest `keepBackups`.
  function backups() {
    let list = [];
    try { list = fs.readdirSync(backupDir).filter(f => BACKUP_RE.test(f)).sort().reverse(); } catch { /* none yet */ }
    const last = list[0] ? fs.statSync(path.join(backupDir, list[0])).mtimeMs : null;
    return { folder: backupDir, count: list.length, keep: keepBackups, last };
  }
  function backup(force = false, now = new Date()) {
    if (!fs.existsSync(file)) return backups();
    fs.mkdirSync(backupDir, { recursive: true });
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const out = path.join(backupDir, `settings-${day}.json`);
    if (force || !fs.existsSync(out)) fs.copyFileSync(file, out);
    for (const f of fs.readdirSync(backupDir).filter(f => BACKUP_RE.test(f)).sort().reverse().slice(keepBackups)) {
      try { fs.unlinkSync(path.join(backupDir, f)); } catch { /* best effort */ }
    }
    return backups();
  }

  return {
    init, get: () => cfg, save, secret, setSecrets, secretNames: () => Object.keys(secrets),
    backup, backups, health: () => ({ recovered: { ...state.recovered }, secretsBroken: state.secretsBroken, cipher: cipher.name }),
    defaults,
  };
}

module.exports = { createConfig, merge };
