'use strict';
// Updates from the app's own public GitHub releases, without leaving the app. Nothing installs by itself: check() only
// looks; install() runs when the person presses the button, and starts a file only when it matches its checksum.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');

const newer = (a, b) => {
  const x = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(a || ''), y = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(b || ''); if (!x || !y) return false;
  for (let i = 1; i < 4; i++) if (+x[i] !== +y[i]) return +x[i] > +y[i];
  return false;
};

// repo: 'owner/name'. version: the running version. dir: the app's own folder (files go in <dir>/updates).
// asset: which file of a release is the installer (RegExp); leave it out to only check. onChange(view) runs on every step.
function createUpdater({ repo, version, dir, asset, onChange = () => {}, onError = () => {}, fetch: get = (...a) => fetch(...a), spawn = childProcess.spawn }) {
  const folder = path.join(dir, 'updates'), base = `https://github.com/${repo}/releases/download/`;
  const view = { version, latest: null, notes: '', page: `https://github.com/${repo}/releases/latest`, state: 'idle', msg: '', pct: null };
  let files = null, busy = null;
  const set = (patch) => { Object.assign(view, patch); onChange({ ...view }); return { ...view }; };
  const ask = async (url, ms, headers = {}) => {
    const r = await get(url, { headers: { 'User-Agent': 'burrow-update', ...headers }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw Object.assign(new Error(r.status === 403 || r.status === 429 ? 'GitHub is busy. Try again in an hour.' : `GitHub answered ${r.status}.`), { status: r.status, plain: true });
    return r;
  };
  const failed = (e, what) => { onError('Updates', e); return set({ state: 'error', pct: null, msg: e.plain ? e.message : what }); };

  async function check() {
    if (busy) return { ...view };
    set({ state: 'checking', msg: 'Checking…' });
    try {
      const rel = await (await ask(`https://api.github.com/repos/${repo}/releases/latest`, 20e3, { Accept: 'application/vnd.github+json' })).json();
      const list = (rel.assets || []).filter(a => String(a.browser_download_url).startsWith(base)), exe = asset && list.find(a => asset.test(a.name));
      const sums = exe && (list.find(a => a.name === `${exe.name}.sha256`) || list.find(a => /^SHA256SUMS.*\.txt$/i.test(a.name)));
      files = exe && sums ? { exe, sums } : null;
      if (!newer(rel.tag_name, version)) return set({ latest: null, state: 'current', msg: `You have the newest version (${version}).` });
      const latest = rel.tag_name.replace(/^v/, '');
      return set({ latest, notes: String(rel.body || '').slice(0, 3000), state: 'available', msg: asset && !files ? `${latest} is out, but its installer isn't up yet.` : `${latest} is ready.` });
    } catch (e) {
      if (e.status === 404) return set({ latest: null, state: 'current', msg: 'Nothing is released yet.' });
      return failed(e, 'Couldn\'t reach GitHub. Try again later.');
    }
  }
  // → { ok: true, file } or { ok: false, msg }
  function download() { busy = busy || fetchIt().finally(() => { busy = null; }); return busy; }
  async function fetchIt() {
    if (!view.latest || !files) return { ok: false, msg: view.msg || 'Check for an update first.' };
    const { exe, sums } = files, file = path.join(folder, path.basename(exe.name)), part = `${file}.part`;
    try {
      set({ state: 'downloading', pct: 0, msg: `Downloading ${view.latest}…` });
      const text = await (await ask(sums.browser_download_url, 30e3)).text();
      const line = text.split(/\r?\n/).map(l => /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(l.trim())).find(m => m && path.basename(m[2]) === exe.name);
      if (!line) throw Object.assign(new Error('This release has no checksum, so it won\'t be installed.'), { plain: true });
      fs.mkdirSync(folder, { recursive: true });
      const r = await ask(exe.browser_download_url, 30 * 60e3), hash = crypto.createHash('sha256'), out = await fs.promises.open(part, 'w');
      let got = 0;
      try {
        for await (const chunk of r.body) {
          hash.update(chunk); await out.write(chunk); got += chunk.length;
          const pct = exe.size ? Math.min(100, Math.floor(100 * got / exe.size)) : null; if (pct !== view.pct) set({ pct });
        }
      } finally { await out.close(); }
      if (hash.digest('hex') !== line[1].toLowerCase()) throw Object.assign(new Error('The download doesn\'t match its checksum, so it wasn\'t installed. Try again.'), { plain: true });
      fs.renameSync(part, file);
      return { ok: true, file };
    } catch (e) {
      try { fs.rmSync(part, { force: true }); } catch { /* tidy() gets it later */ }
      return { ok: false, msg: failed(e, 'The download stopped. Check your internet connection and try again.').msg };
    }
  }
  // Downloads, then starts the installer silently (/S) and calls quit(). The installer starts the app again (IfSilent in
  // its script). ready(): last chance to save; anything but true stops the update.
  let going = null;
  function install(o) { going = going || start(o).finally(() => { going = null; }); return going; }
  async function start({ ready = () => true, quit }) {
    const r = await download(); if (!r.ok) return r;
    const stop = (msg) => { set({ state: 'error', pct: null, msg }); return { ok: false, msg }; };
    if (await ready() !== true) return stop('Not updated: something isn\'t saved yet.');
    set({ state: 'installing', pct: 100, msg: `Installing ${view.latest}. The app will open again by itself.` });
    try {
      await new Promise((ok, no) => { const child = spawn(r.file, ['/S'], { detached: true, stdio: 'ignore' }); child.once('error', no); child.once('spawn', () => { child.unref(); ok(); }); });
    } catch (e) { onError('Updates', e); return stop('Windows didn\'t let the installer start. Get it from the release page instead.'); }
    quit(); return { ok: true, msg: view.msg };
  }
  // Old installers are never needed again. Call it a little after the start: the one that just ran may still be closing.
  function tidy() { if (!busy && !going) try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* still in use: next time */ } }
  return { check, download, install, tidy, view: () => ({ ...view }) };
}

module.exports = { createUpdater, newer };
