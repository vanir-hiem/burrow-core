'use strict';
// HTTP with a timeout and readable errors, plus process helpers. `onError(label, err)` lets the app log failures
// (usually errlog.record) without this module knowing about the app.
const { execFile, spawn } = require('child_process');

const isWin = process.platform === 'win32';

function createHttp({ onError = () => {}, defaultTimeout = 8000, userAgent } = {}) {
  async function raw(url, { method = 'GET', headers = {}, body, timeout = defaultTimeout, json = true } = {}) {
    const isObj = body && typeof body !== 'string' && !Buffer.isBuffer(body) && !(body instanceof URLSearchParams);
    const res = await fetch(url, {
      method,
      headers: { ...(userAgent ? { 'User-Agent': userAgent } : {}), ...(isObj ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? (isObj ? JSON.stringify(body) : body) : undefined,
      signal: AbortSignal.timeout(timeout),
    });
    if (!json) return res;
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) { const e = new Error(`HTTP ${res.status} from ${new URL(url).host}`); e.status = res.status; e.data = data; throw e; }
    return data;
  }
  return async function http(url, opts = {}) {
    try { return await raw(url, opts); } catch (e) {
      let host = '?'; try { host = new URL(url).host; } catch { /* bad url */ }
      const why = e.name === 'TimeoutError' ? `No answer within ${Math.round((opts.timeout || defaultTimeout) / 1000)} seconds`
        : e.cause?.code ? `${e.message} (${e.cause.code})` : e;
      onError(`web call to ${host}`, why);
      throw e;
    }
  };
}

function run(cmd, args = [], timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) =>
      resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || (err && err.message) || '') }));
  });
}

// Running process image names, lower-cased.
async function processes() {
  if (isWin) {
    const r = await run('tasklist', ['/fo', 'csv', '/nh']);
    return new Set(r.out.split(/\r?\n/).map(l => (l.match(/^"([^"]+)"/) || [])[1]).filter(Boolean).map(s => s.toLowerCase()));
  }
  const r = await run('ps', ['-eo', 'comm=']);
  return new Set(r.out.split('\n').map(s => s.trim().toLowerCase()).filter(Boolean));
}

function launchDetached(file, args = []) {
  const opts = { detached: true, stdio: 'ignore', windowsHide: false };
  const child = /\.(cmd|bat)$/i.test(file) ? spawn('cmd.exe', ['/c', 'start', '""', file, ...args], opts) : spawn(file, args, opts);
  child.on('error', () => {}); child.unref();
}

function ago(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60); if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} days`;
}

module.exports = { createHttp, run, processes, launchDetached, ago, isWin };
