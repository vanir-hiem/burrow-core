'use strict';
// Ciphers for the secrets file. A cipher is `{ name, available(), encrypt(string) -> Buffer, decrypt(Buffer) -> string }`.
//  - electronCipher: Electron's safeStorage (Windows DPAPI, macOS Keychain, libsecret on Linux desktops).
//  - keyCipher: AES-256-GCM with a 32-byte key, for headless servers (key from an env var or a key file).
//  - plainCipher: no encryption. Only for tests; config refuses it unless `allowPlain` is set.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function electronCipher(safeStorage) {
  return {
    name: 'electron-safeStorage',
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text),
    decrypt: (buf) => safeStorage.decryptString(buf),
  };
}

const MAGIC = Buffer.from('BRC1'); // file marker + version, so the format can change later

function keyCipher(key) {
  const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key), 'base64');
  if (k.length !== 32) throw new Error('keyCipher needs a 32-byte key (base64 in BURROW_SECRET_KEY or a key file).');
  return {
    name: 'aes-256-gcm',
    available: () => true,
    encrypt(text) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', k, iv);
      const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
    },
    decrypt(buf) {
      if (!buf.subarray(0, 4).equals(MAGIC)) throw new Error('Not a burrow-core secrets file.');
      const iv = buf.subarray(4, 16), tag = buf.subarray(16, 32), body = buf.subarray(32);
      const d = crypto.createDecipheriv('aes-256-gcm', k, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(body), d.final()]).toString('utf8');
    },
  };
}

// Key from BURROW_SECRET_KEY (base64), else from `keyFile`, creating that file (mode 600) on first use.
function keyFromEnvOrFile(keyFile, env = process.env) {
  if (env.BURROW_SECRET_KEY) return Buffer.from(env.BURROW_SECRET_KEY, 'base64');
  if (fs.existsSync(keyFile)) return Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
  const key = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(keyFile), { recursive: true });
  fs.writeFileSync(keyFile, key.toString('base64'), { mode: 0o600 });
  return key;
}

const plainCipher = {
  name: 'plain',
  available: () => true,
  encrypt: (text) => Buffer.from(text, 'utf8'),
  decrypt: (buf) => buf.toString('utf8'),
};

module.exports = { electronCipher, keyCipher, keyFromEnvOrFile, plainCipher };
