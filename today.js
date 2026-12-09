'use strict';
// The Today briefing: one answer to "what needs a person right now?",
// gathered from the board, the outreach autopilot, the creator feed and the ideas board.
// Pure function, no state of its own.

const DAY = 864e5;
const DONE = ['submitted', 'confirmed', 'passed'];

function dayOf(d, tz) {
  // YYYY-MM-DD in the team's timezone
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function daysBetween(a, b) { return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / DAY); }
const strip = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const n = (count, one, many) => count === 1 ? one : many.replace('#', count);

function buildToday(o) {
  const now = o.now || new Date();
  const tz = o.tz || 'America/New_York';
  const today = dayOf(now, tz);
  const P = o.portal || {}, S = o.state || { s: {}, t: {}, log: [] };
  const out = o.outreach, feed = o.creators, ideas = o.ideas;
  const needs = [];
  const add = (tone, title, detail, href, action) => needs.push({ tone, title, detail, href, action });

  // ---- outreach
  const msgs = (out && out.messages) || [];
  const hand = msgs.filter(m => m.status === 'ready');
  const queued = msgs.filter(m => m.status === 'queued');
  const broken = msgs.filter(m => m.status === 'unknown');
  const unmarked = msgs.filter(m => m.status === 'sent' && !m.outcome && m.sentAt && now - new Date(m.sentAt) > 7 * DAY);
  const targets = (out && out.targets) || [];
  const suggested = targets.filter(t => t.suggestion && t.block && t.block.code === 'contact');
  const noRoute = targets.filter(t => !t.suggestion && t.block && t.block.code === 'contact');
  const failed = targets.filter(t => t.block && t.block.code === 'failed');
  const names = list => { const t = list.slice(0, 3).map(x => x.title).join(', '); return list.length > 3 ? t + ' and ' + (list.length - 3) + ' more' : t; };

  if (broken.length) add('urgent', n(broken.length, 'A send was interrupted', '# sends were interrupted'), 'Check the Sent folder for ' + names(broken) + ', then mark what happened.', '/outreach', 'Open outreach');
  if (failed.length) add('urgent', n(failed.length, 'An address keeps failing', '# addresses keep failing'), names(failed) + '. Check the address and save a new one.', '/outreach', 'Fix the address');
  if (hand.length) add('do', n(hand.length, 'One message is written and waiting for you to send', '# messages are written and waiting for you to send'), names(hand) + '. Copy, paste into their form or inbox, mark sent.', '/outreach', 'Send by hand');
  if (queued.length) add('look', n(queued.length, 'One email goes out soon', '# emails go out soon'), names(queued) + '. Read it now if you want the chance to cancel.', '/outreach', 'Read the drafts');
  if (suggested.length) add('do', n(suggested.length, 'One researched contact is waiting for your yes', '# researched contacts are waiting for your yes'), names(suggested) + '. Check the source, then accept in one click.', '/outreach', 'Review contacts');
  if (unmarked.length) add('do', n(unmarked.length, 'One pitch needs a result', '# pitches need a result'), names(unmarked) + '. Mark replied, booked, declined or no reply so the next drafts learn from it.', '/outreach', 'Mark results');
  if (out && out.mode !== 'off' && out.paused) add('look', 'Outreach is paused', 'Nothing is drafted or sent until someone resumes it.', '/outreach', 'Open outreach');
  if (out && out.mode !== 'off' && !out.canDraft) add('urgent', 'The drafting key is missing', 'No new pitches can be written until it is added on the server.', '/outreach', 'Open outreach');
  if (out && out.mode === 'live' && !out.canSend) add('urgent', 'The mail connection is missing', 'Drafts will wait and not send.', '/outreach', 'Open outreach');

  // ---- the board: tasks and deadlines in the next week
  const live = it => { const e = it.expire || it.end || it.start || it.due; return !e || e >= today; };
  (P.checklist || []).filter(c => c.due && live(c) && !S.t[c.id] && daysBetween(today, c.due) <= 7).sort((a, b) => a.due.localeCompare(b.due)).forEach(c => {
    const d = daysBetween(today, c.due);
    add(d <= 1 ? 'urgent' : 'do', strip(c.title), d === 0 ? 'Due today.' : d === 1 ? 'Due tomorrow.' : 'Due in ' + d + ' days.', '/board#week', 'Open the board');
  });
  (P.actNow || []).filter(a => live(a) && !DONE.includes(S.s[a.id] || 'todo') && a.start && daysBetween(today, a.start) <= 14).sort((a, b) => a.start.localeCompare(b.start)).forEach(a => {
    const d = daysBetween(today, a.start);
    add(d <= 3 ? 'urgent' : 'do', strip(a.title), (d <= 0 ? 'Happening now.' : d === 1 ? 'Starts tomorrow.' : 'Starts in ' + d + ' days.') + (a.next ? ' ' + strip(a.next) : ''), '/board#week', 'Open the board');
  });

  // ---- creator feed and ideas
  if (feed && feed.on && feed.errors && Object.keys(feed.errors).length) add('look', 'The creator feed missed a check', 'Failed for ' + Object.keys(feed.errors).join(' and ') + '. It tries again on its own.', '/creators', 'Open the feed');
  const scripted = ((ideas && ideas.ideas) || []).filter(i => i.stage === 'scripted');
  const filmed = ((ideas && ideas.ideas) || []).filter(i => i.stage === 'filmed');
  if (filmed.length) add('do', n(filmed.length, 'One video is filmed and not posted', '# videos are filmed and not posted'), names(filmed) + '.', '/creators#ideas', 'Open ideas');
  if (scripted.length) add('look', n(scripted.length, 'One idea is scripted and ready to film', '# ideas are scripted and ready to film'), names(scripted) + '.', '/creators#ideas', 'Open ideas');

  const order = { urgent: 0, do: 1, look: 2 };
  needs.sort((a, b) => order[a.tone] - order[b.tone]);

  // ---- coming up: the next few dates on the calendar
  const coming = (P.events || []).filter(e => e.start && e.start >= today && daysBetween(today, e.start) <= 180)
    .sort((a, b) => a.start.localeCompare(b.start)).slice(0, 5)
    .map(e => ({ title: strip(e.title), when: e.when || e.start, place: e.place || '', days: daysBetween(today, e.start), status: S.s[e.id] || 'todo' }));

  // ---- the last seven days in numbers
  const weekAgo = new Date(now - 7 * DAY).toISOString();
  const sentWeek = msgs.filter(m => m.status === 'sent' && m.sentAt >= weekAgo);
  const allSent = msgs.filter(m => m.status === 'sent');
  const replied = allSent.filter(m => m.outcome === 'replied' || m.outcome === 'booked').length;
  const numbers = [
    { label: 'Pitches sent this week', value: sentWeek.length },
    { label: 'Replies so far', value: replied, of: allSent.length },
    { label: 'Booked so far', value: allSent.filter(m => m.outcome === 'booked').length },
    { label: 'Board changes this week', value: (S.log || []).filter(l => l.at >= weekAgo && !l.imported).length },
    { label: 'Ideas in motion', value: ((ideas && ideas.ideas) || []).filter(i => i.stage !== 'posted').length },
    { label: 'Videos posted', value: (ideas && ideas.counts && ideas.counts.posted) || 0 }
  ];

  // ---- fresh from the feed: the three strongest breakdowns found this week, not yet saved
  const saved = new Set((ideas && ideas.saved) || []);
  const fresh = ((feed && feed.feed) || []).filter(v => v.breakdown && !saved.has(v.key) && (v.foundAt || '') >= weekAgo).slice(0, 3)
    .map(v => ({ key: v.key, title: v.title, url: v.url, creator: v.creator, platform: v.platform, views: v.views, thumb: v.thumb || '', hook: v.breakdown.hook, how: v.breakdown.how, format: v.breakdown.format || '' }));

  // ---- the two pipelines, as counts per stage
  const waitingIds = new Set(hand.concat(queued).map(m => m.targetId));
  const funnel = [
    { label: 'Need a way in', value: targets.filter(t => t.block && t.block.code === 'contact').length },
    { label: 'In line', value: targets.filter(t => !t.block && !waitingIds.has(t.id)).length },
    { label: 'Drafted', value: hand.length + queued.length },
    { label: 'Sent', value: allSent.length },
    { label: 'Replied', value: replied },
    { label: 'Booked', value: allSent.filter(m => m.outcome === 'booked').length }
  ];
  const ic = (ideas && ideas.counts) || {};
  const making = [['idea', 'Ideas'], ['scripted', 'Scripted'], ['filmed', 'Filmed'], ['posted', 'Posted']].map(x => ({ label: x[1], value: ic[x[0]] || 0 }));

  const recent = (S.log || []).filter(l => !l.imported).slice(0, 8).map(l => ({ by: l.by, at: l.at, kind: l.kind, value: l.value, label: l.label }));

  // ---- every dated event still ahead, for the planner's calendar
  const dates = (P.events || []).concat(P.actNow || []).filter(e => e.id && e.start && (e.end || e.start) >= today)
    .map(e => ({ id: e.id, title: strip(e.title), start: e.start, end: e.end || e.start, place: e.place || '' }));

  return {
    date: today, needs, coming, dates, numbers, fresh, recent, funnel, making,
    outreach: out ? { mode: out.mode, paused: out.paused, sentToday: out.sentToday, dailyCap: out.dailyCap } : null,
    feed: feed ? { on: feed.on, ran: feed.ran } : null
  };
}

module.exports = { buildToday };
