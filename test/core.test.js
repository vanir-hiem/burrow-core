'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const core = require('..');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'burrow-core-'));
const key = crypto.randomBytes(32);

test('merge: objects merge, arrays replace, null resets', () => {
  const d = { a: 1, o: { x: 1, y: 2 }, list: [1, 2] };
  assert.deepEqual(core.merge(d, { o: { y: 3 }, list: [9] }), { a: 1, o: { x: 1, y: 3 }, list: [9] });
  assert.equal(core.merge(d, { o: null }).o, null);
});

test('config: settings round-trip and secrets never land in settings.json', () => {
  const dir = tmp();
  const c = core.createConfig({ dir, defaults: { theme: 'dark', quietHours: { enabled: false } }, cipher: core.keyCipher(key) });
  c.init();
  c.save({ theme: 'light' });
  c.setSecrets({ apiKey: 'super-secret-value-123' });
  const settingsText = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
  const secretsRaw = fs.readFileSync(path.join(dir, 'secrets.bin'));
  assert.ok(!settingsText.includes('super-secret'));
  assert.ok(!secretsRaw.toString('utf8').includes('super-secret'), 'secrets.bin is encrypted');

  const again = core.createConfig({ dir, defaults: { theme: 'dark' }, cipher: core.keyCipher(key) });
  again.init();
  assert.equal(again.get().theme, 'light');
  assert.equal(again.secret('apiKey'), 'super-secret-value-123');
});

test('config: a broken settings.json falls back to .bak and is kept aside', () => {
  const dir = tmp();
  const c = core.createConfig({ dir, defaults: {}, cipher: core.keyCipher(key) });
  c.init(); c.save({ n: 1 }); c.save({ n: 2 }); // .bak now holds n: 1
  fs.writeFileSync(path.join(dir, 'settings.json'), '\0\0\0');
  const r = core.createConfig({ dir, defaults: {}, cipher: core.keyCipher(key) });
  r.init();
  assert.equal(r.get().n, 1);
  assert.equal(r.health().recovered.settings, true);
  assert.ok(fs.readdirSync(dir).some(f => f.startsWith('settings.json.unreadable-')));
});

test('config: secrets with the wrong key are kept, not overwritten', () => {
  const dir = tmp();
  const c = core.createConfig({ dir, cipher: core.keyCipher(key) });
  c.init(); c.setSecrets({ t: 'abcdefgh' });
  const wrong = core.createConfig({ dir, cipher: core.keyCipher(crypto.randomBytes(32)) });
  wrong.init();
  assert.equal(wrong.health().secretsBroken, true);
  assert.ok(fs.readdirSync(dir).some(f => f.startsWith('secrets.bin.unreadable-')));
});

test('config: refuses the plain cipher unless allowed', () => {
  assert.throws(() => core.createConfig({ dir: tmp(), cipher: core.plainCipher }));
  assert.doesNotThrow(() => core.createConfig({ dir: tmp(), cipher: core.plainCipher, allowPlain: true }));
});

test('config: backups keep the newest N', () => {
  const dir = tmp();
  const c = core.createConfig({ dir, cipher: core.keyCipher(key), keepBackups: 2 });
  c.init(); c.save({ a: 1 });
  for (const d of ['2026-01-01', '2026-01-02', '2026-01-03']) c.backup(false, new Date(`${d}T12:00:00`));
  assert.equal(c.backups().count, 2);
});

test('keyFromEnvOrFile: creates a key file once and reuses it', () => {
  const f = path.join(tmp(), 'key');
  const a = core.keyFromEnvOrFile(f, {});
  const b = core.keyFromEnvOrFile(f, {});
  assert.equal(a.length, 32);
  assert.ok(a.equals(b));
});

test('store: set/get, forget with undefined, event log and trim', () => {
  const dir = tmp();
  const s = core.createStore({ dir, debounceMs: 0 });
  s.init(); s.set('k', 1); s.flush();
  assert.equal(core.createStore({ dir }).init().k, 1);
  s.set('k', undefined); assert.equal(s.get('k', 'gone'), 'gone');
  s.log('ping', { n: 1 });
  assert.equal(s.readLog(0).length, 1);
  assert.equal(s.trimLog(60), 1);
});

test('errlog: redacts tokens and saved secrets, merges repeats', () => {
  const dir = tmp();
  const store = core.createStore({ dir }); store.init();
  const config = core.createConfig({ dir, cipher: core.keyCipher(key) }); config.init();
  config.setSecrets({ jellyfin: 'my-saved-key-999' });
  const e = core.createErrlog({ store, config });
  e.record('call', 'failed with my-saved-key-999 and ghp_abcdefghijklmnopqrstuvwxyz and https://discord.com/api/webhooks/1/abc');
  e.record('call', 'failed with my-saved-key-999 and ghp_abcdefghijklmnopqrstuvwxyz and https://discord.com/api/webhooks/1/abc');
  const [first] = e.list();
  assert.equal(e.list().length, 1);
  assert.equal(first.count, 2);
  assert.ok(!first.msg.includes('my-saved-key'));
  assert.ok(!first.msg.includes('ghp_'));
  assert.ok(first.msg.includes('[webhook]'));
});

test('redact: query keys and auth headers', () => {
  assert.equal(core.redact('https://x/y?api_key=abc&z=1'), 'https://x/y?api_key=[hidden]&z=1');
  assert.match(core.redact('Authorization: Bearer abc.def'), /Authorization: \[hidden\]/);
});

test('notify: cooldown, mute and quiet hours', () => {
  const events = [];
  let s = { muted: false, quietHours: { enabled: true, start: 22, end: 7 } };
  let h = 12;
  const n = core.createNotifier({ settings: () => s, transports: [e => events.push(e)], hour: () => h });
  assert.equal(n.say('event', 'A', 'x', { cooldownMin: 5 }), true);
  assert.equal(n.say('event', 'A', 'x', { cooldownMin: 5 }), false, 'cooldown blocks a repeat');
  h = 23; n.say('event', 'B', 'quiet');
  assert.equal(events.length, 1, 'quiet hours hold back non-urgent messages');
  n.say('warn', 'C', 'urgent');
  assert.equal(events.length, 2, 'warnings still go out');
  s = { ...s, muted: true }; h = 12; n.say('info', 'D', 'muted');
  assert.equal(events.length, 2);
  assert.equal(n.getFeed().length, 4, 'everything still lands in the feed');
});

test('notify: problems open once, escalate, and resolve', async () => {
  const events = [];
  const n = core.createNotifier({ transports: [e => events.push(e)], escalateAfterMin: 0.0005 }); // ~30 ms
  assert.equal(n.problem('svc', 'Service down', 'no answer'), true);
  assert.equal(n.problem('svc', 'Service down', 'still no answer'), false);
  await new Promise(r => setTimeout(r, 80));
  assert.ok(events.some(e => e.kind === 'escalate'));
  assert.equal(n.resolve('svc', 'back'), true);
  const done = events.find(e => e.kind === 'resolved');
  assert.equal(done.wasEscalated, true);
  assert.equal(n.getProblems().length, 0);
  n.stop();
});

test('notify: display hints reach transports; escalation delay can follow settings', async () => {
  const events = []; let mins = 0.0005;
  const n = core.createNotifier({ transports: [e => events.push(e)], escalateAfterMin: () => mins });
  n.say('event', 'Level up', 'Fishing 70', { anim: 'celebrate', toast: true });
  assert.equal(events[0].anim, 'celebrate');
  assert.equal(events[0].toast, true);
  n.problem('a', 'A down', 'x');
  await new Promise(r => setTimeout(r, 80));
  const esc = events.find(e => e.kind === 'escalate');
  assert.ok(esc, 'escalates after the delay the function returned');
  assert.equal(esc.minutes, 0.0005);
  mins = 'nonsense'; n.problem('b', 'B down', 'y');
  await new Promise(r => setTimeout(r, 80));
  assert.equal(events.filter(e => e.kind === 'escalate').length, 1, 'a bad setting falls back to 3 minutes');
  n.stop();
});

test('ntfyTransport reads the server each time', async () => {
  const sent = []; const real = global.fetch;
  global.fetch = async (url, o) => { sent.push({ url, o }); return { ok: true }; };
  try {
    let server = 'https://one.example/';
    const t = core.ntfyTransport({ topic: () => 'topic', server: () => server, prefix: 'App: ' });
    await t({ kind: 'escalate', title: 'Down', message: 'm', minutes: 3 });
    server = 'https://two.example';
    await t({ kind: 'resolved', title: 'Down', message: 'back', downMs: 6e5, wasEscalated: true });
    await t({ kind: 'resolved', title: 'Other', message: 'back', downMs: 1, wasEscalated: false });
    assert.equal(sent.length, 2, 'only escalated problems send a recovery');
    assert.equal(sent[0].url, 'https://one.example/topic');
    assert.equal(sent[1].url, 'https://two.example/topic');
    assert.equal(sent[0].o.headers.Title, 'App: Down');
  } finally { global.fetch = real; }
});

test('inQuietHours handles ranges across midnight', () => {
  const q = { enabled: true, start: 22, end: 7 };
  assert.equal(core.inQuietHours(q, 23), true);
  assert.equal(core.inQuietHours(q, 6), true);
  assert.equal(core.inQuietHours(q, 12), false);
  assert.equal(core.inQuietHours({ enabled: false }, 23), false);
});

test('createApp wires everything together', () => {
  const app = core.createApp({ dir: tmp(), defaults: { x: 1 }, cipher: core.keyCipher(key) }).init();
  assert.equal(app.config.get().x, 1);
  app.errlog.record('boot', new Error('nope'));
  assert.equal(app.errlog.list().length, 1);
  assert.equal(typeof app.http, 'function');
});

test('ago formats minutes, hours and days', () => {
  assert.equal(core.ago(5 * 60e3), '5 min');
  assert.equal(core.ago(3 * 3600e3), '3 h');
  assert.equal(core.ago(3 * 864e5), '3 days');
});
