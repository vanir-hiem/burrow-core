'use strict';
// "Recent problems": a short, scrubbed list of what went wrong behind the scenes. Repeats within 10 minutes merge
// into one entry with a count. Every message passes through redact() first, so keys never reach the list.

// Strips saved secrets (exact values), webhook URLs, common token shapes and key=value query parameters.
function redact(text, secretValues = []) {
  let s = String(text ?? '');
  for (const [name, value] of secretValues) { if (value && value.length >= 6) s = s.split(value).join(`[${name}]`); }
  return s
    .replace(/https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"'<>)]+/gi, '[webhook]')
    .replace(/\bgithub_pat_\w+|\bgh[pousr]_\w{20,}/g, '[token]')
    .replace(/\bsk-(?:ant-)?[\w-]{20,}/g, '[token]')
    .replace(/\b(?:secret_|ntn_)\w{20,}/g, '[token]')
    .replace(/\b[\w-]{23,28}\.[\w-]{6,7}\.[\w-]{27,40}\b/g, '[token]') // Discord bot token shape
    .replace(/([?&](?:api_?key|apikey|token|access_token|key|code|password|pass)=)[^&\s"']+/gi, '$1[hidden]')
    .replace(/((?:X-Api-Key|X-Emby-Token|Authorization)["']?\s*[:=]\s*["']?)(?:Bearer |Bot )?[^\s"',}]+/gi, '$1[hidden]');
}

function createErrlog({ store, config, keep = 100, mergeMs = 10 * 60e3 } = {}) {
  if (!store) throw new Error('createErrlog needs a store.');
  let onChange = () => {};
  const secretValues = () => (config ? config.secretNames().map(n => [n, config.secret(n)]) : []);
  const scrub = (t) => redact(t, secretValues());

  function list() { return store.get('errs', []); }
  function record(label, err, now = Date.now()) {
    try {
      const msg = scrub(err && err.message ? err.message : err).slice(0, 400);
      const where = scrub(label).slice(0, 80);
      const all = list();
      const same = all.find(e => e.where === where && e.msg === msg && now - e.last < mergeMs);
      if (same) { same.count++; same.last = now; } else all.unshift({ where, msg, first: now, last: now, count: 1 });
      all.sort((a, b) => b.last - a.last);
      store.set('errs', all.slice(0, keep)); onChange(list());
    } catch { /* recording an error must never throw */ }
  }
  function clear() { store.set('errs', []); onChange([]); return { ok: true }; }
  function watch(cb) { onChange = cb; }
  return { record, list, clear, watch, redact: scrub };
}

module.exports = { createErrlog, redact };
