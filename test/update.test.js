'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { createUpdater, newer } = require('..');

const BASE = 'https://github.com/o/app/releases/download/v1.10.0/', NAME = 'App-Setup-1.10.0.exe', BYTES = Buffer.from('installer bytes');
const SUM = crypto.createHash('sha256').update(BYTES).digest('hex');
function setup({ tag = 'v1.10.0', sum = `${SUM}  ${NAME}\n`, sumName = `${NAME}.sha256`, url = BASE + NAME, api, spawnSays = 'spawn' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-update-')), asked = [], steps = [];
  const get = async (u) => {
    asked.push(u);
    if (u.startsWith('https://api.github.com/')) return api ? api() : Response.json({ tag_name: tag, body: 'notes', assets: [{ name: NAME, size: BYTES.length, browser_download_url: url }, { name: sumName, browser_download_url: BASE + sumName }] });
    return new Response(u.endsWith('.exe') ? BYTES : sum);
  };
  const ran = [], spawn = (f, args) => { ran.push([path.basename(f), ...args]); const c = new EventEmitter(); c.unref = () => {}; setImmediate(() => c.emit(spawnSays, new Error('blocked'))); return c; };
  return { dir, asked, ran, steps, up: createUpdater({ repo: 'o/app', version: '1.9.0', dir, asset: /^App-Setup-.*\.exe$/, fetch: get, spawn, onChange: v => steps.push(v.state) }) };
}

test('update: versions compare as numbers, and nonsense is never newer', () => {
  assert.ok(newer('v1.10.0', '1.9.9')); assert.ok(!newer('1.9.0', '1.9.0')); assert.ok(!newer('latest', '1.0.0')); assert.ok(!newer(undefined, '1.0.0'));
});
test('update: finds, downloads and checks a new version, then tidies up; either kind of checksum file works', async () => {
  for (const o of [{}, { sumName: 'SHA256SUMS-1.10.0.txt', sum: `${'0'.repeat(64)}  other.dmg\n${SUM} *${NAME}\n` }]) {
    const { up, dir, steps } = setup(o);
    assert.equal((await up.check()).latest, '1.10.0');
    const [r, again] = await Promise.all([up.download(), up.download()]);
    assert.equal(r, again, 'pressing twice downloads once');
    assert.equal(fs.readFileSync(r.file, 'utf8'), 'installer bytes'); assert.ok(steps.includes('downloading') && steps.at(-1) === 'downloading');
    up.tidy(); assert.ok(!fs.existsSync(path.join(dir, 'updates')));
  }
});
test('update: a wrong or missing checksum, or a file from somewhere else, is never handed over', async () => {
  for (const o of [{ sum: `${'0'.repeat(64)}  ${NAME}` }, { sum: 'nothing here' }, { url: 'https://evil.example/App-Setup-1.10.0.exe' }]) {
    const { up, dir, asked } = setup(o); await up.check(); const r = await up.download();
    assert.equal(r.ok, false); assert.ok(r.msg); assert.ok(!asked.some(u => u.includes('evil')));
    assert.deepEqual(fs.existsSync(path.join(dir, 'updates')) ? fs.readdirSync(path.join(dir, 'updates')) : [], []);
  }
});
test('update: up to date, nothing released, busy and offline all say so in words', async () => {
  const state = async (o) => { const v = await setup(o).up.check(); return [v.state, v.latest]; };
  assert.deepEqual(await state({ tag: 'v1.9.0' }), ['current', null]);
  assert.deepEqual(await state({ api: () => new Response('', { status: 404 }) }), ['current', null]);
  assert.deepEqual(await state({ api: () => new Response('', { status: 403 }) }), ['error', null]);
  assert.deepEqual(await state({ api: () => { throw new TypeError('fetch failed'); } }), ['error', null]);
});
test('update: the installer starts silently and the app closes, but not when work is unsaved or Windows says no', async () => {
  const go = async (o, ready) => { const s = setup(o); let quits = 0; await s.up.check(); const r = await s.up.install({ ready, quit: () => { quits++; } }); return [r.ok, s.ran.length, quits, s.up.view().state]; };
  assert.deepEqual(await go({}), [true, 1, 1, 'installing']);
  assert.deepEqual(await go({}, async () => false), [false, 0, 0, 'error']);
  assert.deepEqual(await go({ spawnSays: 'error' }), [false, 1, 0, 'error']);
  assert.deepEqual(await go({ sum: `${'0'.repeat(64)}  ${NAME}` }), [false, 0, 0, 'error']);
});
