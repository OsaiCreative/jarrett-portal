'use strict';
// The content planner's shared storage (the page is center.html).
// One plan for the whole team: each topic, planned post, variant, audit, breakdown and imported event is a row
// with a revision number, so two people editing the same item are asked which version to keep instead of one
// silently overwriting the other. Also holds the planner's data and voice files; the copies in center-data/
// are the defaults until someone uploads a newer one. Nothing here posts, schedules or sends.

const fs = require('fs');
const path = require('path');

const FILES = ['data/accounts.json', 'data/analytics.json', 'data/saves.json', 'data/platforms.json', 'data/trends.json', 'data/events.ics',
  'voice/jarrettlaw.md', 'voice/book.md'];
const COLL = /^(topics|calendar|variants|audits|viral|events|settings)$/;
const KEEP_DAYS = 14;

function createCenter(o) {
  const dir = o.dataDir, defaults = o.defaultsDir;
  const now = o.now || (() => new Date());
  const rowsFile = path.join(dir, 'center-rows.json'), filesDir = path.join(dir, 'center-files');
  fs.mkdirSync(filesDir, { recursive: true });

  let rows = {};
  try { rows = JSON.parse(fs.readFileSync(rowsFile, 'utf8')) || {}; } catch (e) { rows = {}; }
  let snapDay = '';

  function persist() {
    const day = now().toISOString().slice(0, 10);
    if (day !== snapDay) {
      // one copy per day, taken before the first change of that day
      snapDay = day;
      const snap = path.join(dir, 'center-rows-' + day + '.json');
      try { if (fs.existsSync(rowsFile) && !fs.existsSync(snap)) fs.copyFileSync(rowsFile, snap); } catch (e) { /* a missing snapshot never blocks a save */ }
      try {
        const old = fs.readdirSync(dir).filter(f => /^center-rows-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
        old.slice(0, Math.max(0, old.length - KEEP_DAYS)).forEach(f => fs.unlinkSync(path.join(dir, f)));
      } catch (e) { /* tidy-up only */ }
    }
    const tmp = rowsFile + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(rows));
    fs.renameSync(tmp, rowsFile);
  }

  // one change to one row: accepted only if nobody changed it since this browser last saw it
  function putOne(op, user) {
    if (!op || !COLL.test(String(op.coll)) || typeof op.id !== 'string' || !op.id || op.id.length > 200) return { ok: false, error: 'bad item' };
    const k = op.coll + '/' + op.id, r = rows[k], base = Number(op.base) || 0, del = !!op.deleted, at = now().toISOString();
    if (!r) {
      if (del) return { ok: true, rev: 0 };
      rows[k] = { coll: op.coll, item_id: op.id, data: op.data === undefined ? null : op.data, rev: 1, deleted: false, updated_at: at, by: user };
      return { ok: true, rev: 1 };
    }
    if (r.rev !== base && !(r.deleted && base === 0)) return { ok: false, rev: r.rev, data: r.data, deleted: r.deleted };
    Object.assign(r, { data: del || op.data === undefined ? null : op.data, deleted: del, rev: r.rev + 1, updated_at: at, by: user });
    return { ok: true, rev: r.rev };
  }
  function put(ops, user) {
    if (!Array.isArray(ops) || ops.length > 5000) return null;
    const results = ops.map(op => putOne(op, user));
    persist();
    return results;
  }

  const stored = f => path.join(filesDir, f.replace('/', '__'));
  const bundled = f => path.join(defaults, f.replace(/^data\//, ''));
  function where(f) {
    if (!FILES.includes(f)) return null;
    if (fs.existsSync(stored(f))) return stored(f);
    if (fs.existsSync(bundled(f))) return bundled(f);
    return '';
  }
  function files() {
    const out = {};
    for (const f of FILES) { const w = where(f); if (w) { try { out[f] = fs.statSync(w).mtime.toISOString(); } catch (e) { /* skip */ } } }
    return out;
  }
  function readFile(f) { const w = where(f); return w ? fs.readFileSync(w) : w === null ? null : undefined; }
  function writeFile(f, buf) {
    if (!FILES.includes(f)) return 'not one of the planner files';
    const text = buf.toString('utf8');
    if (f.endsWith('.json')) { try { JSON.parse(text); } catch (e) { return 'not valid JSON'; } }
    if (f.endsWith('.ics') && !/BEGIN:VCALENDAR/i.test(text)) return 'not a calendar file';
    const tmp = stored(f) + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, stored(f));
    return '';
  }

  return { rows: () => Object.values(rows), put, files, readFile, writeFile, FILES };
}

module.exports = { createCenter };
