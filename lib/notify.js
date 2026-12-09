'use strict';
// One place every watcher reports to. Handles mute, quiet hours, cooldowns and long-running problems, then hands
// each message to the app's transports (a desktop toast, a phone push, a webhook, a log line).
//
// A transport is a function `(event) => void | Promise`, where event is
//   { kind: 'say' | 'problem' | 'resolved' | 'escalate', level, title, message, actions, category, quiet }
// and, for 'say', the caller's display hints `anim` and `toast` (the app's transports decide what they mean).
// `escalateAfterMin` may be a number or a function, so a settings change applies to the next problem.
// Transports decide for themselves what to show; a failing transport never stops the others.

function inQuietHours(q, hour) {
  if (!q || !q.enabled) return false;
  return q.start > q.end ? (hour >= q.start || hour < q.end) : (hour >= q.start && hour < q.end);
}

function createNotifier({ settings = () => ({}), transports = [], store, now = () => Date.now(), hour = () => new Date().getHours(), escalateAfterMin = 3, feedSize = 150 } = {}) {
  const feed = [];
  const problems = new Map();
  const lastSent = new Map();
  const timers = new Map();
  const escalated = new Set();
  const listeners = new Set();

  const emit = (event) => {
    for (const t of transports) { try { const r = t(event); if (r && r.catch) r.catch(() => {}); } catch { /* keep going */ } }
  };
  const changed = () => { for (const l of listeners) { try { l({ feed: getFeed(), problems: getProblems() }); } catch { /* ignore */ } } };
  const pushFeed = (item) => { feed.unshift({ ...item, t: now() }); if (feed.length > feedSize) feed.pop(); };
  const quietNow = () => inQuietHours(settings().quietHours, hour());
  const escalateMin = () => { const v = typeof escalateAfterMin === 'function' ? escalateAfterMin() : escalateAfterMin; return Number.isFinite(+v) && +v >= 0 ? +v : 3; };

  /** level: 'info' | 'event' | 'warn' | 'cheer' | 'nudge'. opts: { key, cooldownMin, actions, category, force, anim, toast } */
  function say(level, title, message, opts = {}) {
    const key = opts.key || `${title}|${message}`;
    const cd = (opts.cooldownMin ?? 0) * 60e3;
    if (cd && now() - (lastSent.get(key) || 0) < cd) return false;
    lastSent.set(key, now());
    pushFeed({ level, title, message, category: opts.category || 'general' });
    if (store) store.log('alert', { level, title, message, category: opts.category });
    changed();
    const s = settings();
    const quiet = quietNow();
    if (s.muted && level !== 'warn') return true;
    if (quiet && level !== 'warn' && !opts.force) return true;
    emit({ kind: 'say', level, title, message, actions: opts.actions || [], category: opts.category, anim: opts.anim, toast: !!opts.toast, quiet: quiet && !s.quietHours?.allowOutages });
    return true;
  }

  // A problem stays open until resolve(key). After `escalateAfterMin` it is escalated once (e.g. a phone push).
  function problem(key, title, message, actions = []) {
    const isNew = !problems.has(key);
    problems.set(key, { key, title, message, actions, since: problems.get(key)?.since || now() });
    changed();
    if (!isNew) return false;
    clearTimeout(timers.get(key));
    const mins = escalateMin();
    const t = setTimeout(() => {
      if (!problems.has(key)) return;
      escalated.add(key);
      emit({ kind: 'escalate', level: 'warn', title, message, minutes: mins });
    }, mins * 60e3);
    if (t.unref) t.unref();
    timers.set(key, t);
    pushFeed({ level: 'warn', title, message, category: 'health' });
    if (store) store.log('problem', { key, title, message });
    const s = settings();
    emit({ kind: 'problem', level: 'warn', title, message, actions, quiet: quietNow() && !s.quietHours?.allowOutages });
    return true;
  }

  function resolve(key, happyMsg) {
    const p = problems.get(key); if (!p) return false;
    problems.delete(key); clearTimeout(timers.get(key)); timers.delete(key);
    const downMs = now() - p.since;
    if (store) store.log('resolved', { key, title: p.title, downMs });
    pushFeed({ level: 'ok', title: p.title, message: happyMsg || 'back to normal', category: 'health' });
    emit({ kind: 'resolved', level: 'ok', title: p.title, message: happyMsg || 'back to normal', downMs, wasEscalated: escalated.delete(key), remaining: problems.size });
    changed();
    return true;
  }

  function getProblems() { return [...problems.values()]; }
  function getFeed(n = 60) { return feed.slice(0, n); }
  function onChange(cb) { listeners.add(cb); return () => listeners.delete(cb); }
  function stop() { for (const t of timers.values()) clearTimeout(t); timers.clear(); }

  return { say, problem, resolve, getProblems, getFeed, onChange, quietNow, stop };
}

// A ready-made transport: push to an ntfy topic (https://ntfy.sh) on escalation and on recovery after escalation.
// `topic` is a function (read from the secrets file each time); `server` may be a string or a function.
function ntfyTransport({ topic, server = 'https://ntfy.sh', prefix = '' }) {
  const base = () => String((typeof server === 'function' ? server() : server) || 'https://ntfy.sh').replace(/\/$/, '');
  const send = (title, body, tags, priority) => fetch(`${base()}/${encodeURIComponent(topic())}`, {
    method: 'POST', body, signal: AbortSignal.timeout(10000),
    headers: { Title: `${prefix}${title}`.replace(/[^\x20-\x7E]/g, ''), Tags: tags, Priority: String(priority) },
  });
  return (e) => {
    if (!topic()) return undefined;
    if (e.kind === 'escalate') return send(e.title, `${e.message}\n(down for ${e.minutes}+ minutes)`, 'rotating_light', 4);
    if (e.kind === 'resolved' && e.wasEscalated) return send('fixed', `${e.title}: ${e.message} (was down about ${Math.round(e.downMs / 60e3)} min)`, 'white_check_mark', 3);
    return undefined;
  };
}

module.exports = { createNotifier, ntfyTransport, inQuietHours };
