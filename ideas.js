'use strict';
// Content ideas board. A video from the creator feed (or a thought of your own)
// becomes an idea, then moves through scripted, filmed and posted.
// Nothing here posts anywhere. It is a shared list in $DATA_DIR/ideas.json.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STAGES = ['idea', 'scripted', 'filmed', 'posted', 'dropped'];
const URL_RE = /^https:\/\/[^\s<>"']{4,400}$/i;
const MAX = 300;

function createIdeas(opts) {
  const file = path.join(opts.dataDir, 'ideas.json');
  const now = opts.now || (() => new Date());
  let db = { ideas: [] };
  try { const raw = JSON.parse(fs.readFileSync(file, 'utf8')); db = { ideas: Array.isArray(raw.ideas) ? raw.ideas : [] }; } catch (e) { /* first run */ }

  function save() {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
  }
  const line = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const para = (s, n) => String(s || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, n);
  const link = u => { u = String(u || '').trim(); return URL_RE.test(u) ? u : ''; };

  function add(body, user) {
    const title = line(body.title, 140);
    if (!title) return 'Give the idea a title.';
    const from = body.from && typeof body.from === 'object' ? body.from : {};
    const key = line(from.key, 120);
    if (key && db.ideas.some(i => i.from && i.from.key === key && i.stage !== 'dropped')) return 'That video is already on the board.';
    if (db.ideas.filter(i => i.stage !== 'dropped' && i.stage !== 'posted').length >= 60) return 'The board is full. Post or drop a few ideas first.';
    const at = now().toISOString();
    db.ideas.unshift({
      id: crypto.randomBytes(6).toString('hex'), title, hook: line(body.hook, 400), plan: para(body.plan, 1200), format: line(body.format, 60),
      from: key || link(from.url) ? { key, url: link(from.url), title: line(from.title, 160), creator: line(from.creator, 80), platform: line(from.platform, 30) } : null,
      stage: 'idea', link: '', by: user.name, at, movedBy: user.name, movedAt: at
    });
    if (db.ideas.length > MAX) db.ideas.length = MAX;
    save();
    return null;
  }

  function update(id, body, user) {
    const it = db.ideas.find(i => i.id === id);
    if (!it) return 'That idea is no longer on the board.';
    if (body.stage !== undefined) {
      if (!STAGES.includes(body.stage)) return 'Unknown stage.';
      if (it.stage !== body.stage) { it.stage = body.stage; it.movedBy = user.name; it.movedAt = now().toISOString(); }
    }
    if (body.link !== undefined) {
      const raw = String(body.link || '').trim();
      if (raw && !link(raw)) return 'That link needs to start with https://';
      it.link = link(raw);
    }
    if (body.title !== undefined) { const t = line(body.title, 140); if (!t) return 'Give the idea a title.'; it.title = t; }
    if (body.hook !== undefined) it.hook = line(body.hook, 400);
    if (body.plan !== undefined) it.plan = para(body.plan, 1200);
    save();
    return null;
  }

  function view() {
    const open = db.ideas.filter(i => i.stage !== 'dropped');
    const counts = {};
    STAGES.forEach(s => { counts[s] = db.ideas.filter(i => i.stage === s).length; });
    return { stages: STAGES, counts, ideas: open.slice(0, 120), saved: open.filter(i => i.from && i.from.key).map(i => i.from.key) };
  }

  return { add, update, view };
}

module.exports = { createIdeas, STAGES };
