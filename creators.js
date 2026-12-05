'use strict';
// Creator feed for the Jarrett Adams portal.
// Collects the best-performing recent videos from law, justice and education
// creators, then has Claude write a short breakdown of why each one travelled
// and how Jarrett could make his own version. Read-only: it never posts,
// follows, comments or contacts anyone.
//
// Sources, each optional:
//   YouTube (and Shorts)  official Data API, needs YOUTUBE_API_KEY, refreshed daily
//   TikTok and Instagram  Apify scrapers, needs APIFY_TOKEN, refreshed weekly
// Breakdowns need ANTHROPIC_API_KEY. Without it the feed still lists videos.

const fs = require('fs');
const path = require('path');

const DAY = 864e5;
const list = (s, d) => String(s || d).split(',').map(x => x.trim()).filter(Boolean);
const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const httpsOnly = u => (/^https:\/\//i.test(String(u || '')) ? String(u) : '');

async function getJson(url, init) {
  const res = await fetch(url, Object.assign({ signal: AbortSignal.timeout(240000) }, init));
  if (!res.ok) throw new Error(new URL(url).hostname + ' answered ' + res.status);
  return res.json();
}

// ISO 8601 duration (PT1M5S) to seconds.
function seconds(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(String(iso || ''));
  return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
}

function createCreators(opts) {
  const file = path.join(opts.dataDir, 'creators.json');
  const env = opts.env || process.env;
  const now = opts.now || (() => new Date());
  const cfg = {
    youtube: !!opts.sources || !!env.YOUTUBE_API_KEY,
    social: !!opts.sources || !!env.APIFY_TOKEN,
    canExplain: !!opts.explain || !!env.ANTHROPIC_API_KEY,
    topics: list(env.CREATORS_TOPICS, 'lawyer explains,know your rights,wrongful conviction,criminal justice reform,exoneree story,law school explained,legal education,teacher explains'),
    tags: list(env.CREATORS_HASHTAGS, 'lawtok,lawyersoftiktok,knowyourrights,wrongfulconviction,criminaljusticereform,edutok,learnontiktok').map(t => t.replace(/^#/, '')),
    windowDays: Math.max(3, Math.min(90, Number(env.CREATORS_WINDOW_DAYS) || 30)),
    perRun: Math.max(1, Math.min(20, Number(env.CREATORS_BREAKDOWNS_PER_RUN) || 8)),
    socialEveryDays: Math.max(1, Number(env.CREATORS_SOCIAL_EVERY_DAYS) || 7),
    tiktokActor: env.APIFY_TIKTOK_ACTOR || 'clockworks~tiktok-scraper',
    instagramActor: env.APIFY_INSTAGRAM_ACTOR || 'apify~instagram-hashtag-scraper'
  };
  cfg.on = cfg.youtube || cfg.social;

  let db = { items: [], ran: {}, errors: {} };
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { /* first run */ }
  function save() { const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, file); }

  // ---- sources. Each returns [{key, platform, url, title, text, creator, creatorUrl, followers, views, likes, comments, seconds, postedAt, thumb, topic}]
  async function youtube() {
    const key = env.YOUTUBE_API_KEY, api = 'https://www.googleapis.com/youtube/v3/';
    const after = new Date(now().getTime() - cfg.windowDays * DAY).toISOString();
    const topicOf = {};
    for (const q of cfg.topics) {
      const r = await getJson(api + 'search?part=id&type=video&order=viewCount&maxResults=15&relevanceLanguage=en&regionCode=US&publishedAfter=' + encodeURIComponent(after) + '&q=' + encodeURIComponent(q) + '&key=' + key);
      (r.items || []).forEach(i => { if (i.id && i.id.videoId && !topicOf[i.id.videoId]) topicOf[i.id.videoId] = q; });
    }
    const ids = Object.keys(topicOf);
    const vids = [];
    for (let i = 0; i < ids.length; i += 50) {
      const r = await getJson(api + 'videos?part=snippet,statistics,contentDetails&id=' + ids.slice(i, i + 50).join(',') + '&key=' + key);
      vids.push(...(r.items || []));
    }
    const subs = {};
    const chans = [...new Set(vids.map(v => v.snippet.channelId))];
    for (let i = 0; i < chans.length; i += 50) {
      const r = await getJson(api + 'channels?part=statistics&id=' + chans.slice(i, i + 50).join(',') + '&key=' + key);
      (r.items || []).forEach(c => { subs[c.id] = num(c.statistics && c.statistics.subscriberCount); });
    }
    return vids.map(v => {
      const secs = seconds(v.contentDetails && v.contentDetails.duration);
      const th = (v.snippet.thumbnails || {});
      return {
        key: 'yt:' + v.id, platform: secs && secs <= 180 ? 'YouTube Shorts' : 'YouTube', url: 'https://www.youtube.com/watch?v=' + v.id,
        title: clip(v.snippet.title, 160), text: clip(v.snippet.description, 500), creator: clip(v.snippet.channelTitle, 80),
        creatorUrl: 'https://www.youtube.com/channel/' + v.snippet.channelId, followers: subs[v.snippet.channelId] || 0,
        views: num(v.statistics.viewCount), likes: num(v.statistics.likeCount), comments: num(v.statistics.commentCount),
        seconds: secs, postedAt: v.snippet.publishedAt, thumb: httpsOnly((th.medium || th.default || {}).url), topic: topicOf[v.id]
      };
    });
  }

  function apify(actor, input) {
    return getJson('https://api.apify.com/v2/acts/' + actor + '/run-sync-get-dataset-items?timeout=200', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + env.APIFY_TOKEN }, body: JSON.stringify(input)
    });
  }
  // Scraper output changes between versions, so every field is read defensively.
  async function tiktok() {
    const rows = await apify(cfg.tiktokActor, { hashtags: cfg.tags, resultsPerPage: 12, shouldDownloadVideos: false, shouldDownloadCovers: false });
    return (Array.isArray(rows) ? rows : []).map(r => {
      const a = r.authorMeta || {};
      const url = httpsOnly(r.webVideoUrl);
      return url && {
        key: 'tt:' + (r.id || url), platform: 'TikTok', url, title: clip(r.text, 160), text: clip(r.text, 500),
        creator: clip(a.nickName || a.name, 80), creatorUrl: a.name ? 'https://www.tiktok.com/@' + encodeURIComponent(a.name) : '', followers: num(a.fans),
        views: num(r.playCount), likes: num(r.diggCount), comments: num(r.commentCount), seconds: num((r.videoMeta || {}).duration),
        postedAt: r.createTimeISO || '', thumb: '', topic: '#' + ((r.searchHashtag || {}).name || (r.hashtags && r.hashtags[0] && r.hashtags[0].name) || 'tiktok')
      };
    }).filter(Boolean);
  }
  async function instagram() {
    const rows = await apify(cfg.instagramActor, { hashtags: cfg.tags, resultsType: 'reels', resultsLimit: 12 });
    return (Array.isArray(rows) ? rows : []).map(r => {
      const url = httpsOnly(r.url);
      return url && {
        key: 'ig:' + (r.id || r.shortCode || url), platform: 'Instagram', url, title: clip(r.caption, 160), text: clip(r.caption, 500),
        creator: clip(r.ownerFullName || r.ownerUsername, 80), creatorUrl: r.ownerUsername ? 'https://www.instagram.com/' + encodeURIComponent(r.ownerUsername) + '/' : '', followers: 0,
        views: num(r.videoPlayCount || r.videoViewCount), likes: num(r.likesCount), comments: num(r.commentsCount), seconds: num(r.videoDuration),
        postedAt: r.timestamp || '', thumb: '', topic: '#' + (r.inputUrl ? String(r.inputUrl).split('/').filter(Boolean).pop() : (r.hashtags && r.hashtags[0]) || 'instagram')
      };
    }).filter(Boolean);
  }
  const sources = opts.sources || { youtube, tiktok, instagram };

  // ---- the breakdown
  async function claudeExplain(v) {
    const Anthropic = require('@anthropic-ai/sdk');
    const client = new Anthropic();
    const system = [
      'You are a short-form video strategist briefing attorney and author Jarrett Adams and his small team. They want to learn from videos that travelled in the law, justice and education space and make their own.',
      'You are given a video\'s title or caption, numbers and length. You have not watched it. Reason only from what you are given, and say "likely" where you are inferring. Never invent what is said or shown in the video.',
      'Plain words, sentence case, no em dashes, no exclamation marks, no hashtags.',
      'Reply with one JSON object and nothing else, with these string fields:',
      '"relevant": "yes" if the video is about law, justice, rights, wrongful conviction, education or teaching, otherwise "no".',
      '"hook": one sentence on how the title or caption earns the first two seconds.',
      '"why": two or three sentences on why it likely spread: the format, the emotion, the promise, the numbers.',
      '"how": two or three sentences describing a specific video Jarrett could make with the same mechanics, drawing only on the fact sheet. Give the opening line he would say.',
      '"format": three to six words naming the format, for example "single take answer to a comment".'
    ].join('\n');
    const user = [
      'Fact sheet about Jarrett:', opts.profile || '(none provided)', '',
      'Platform: ' + v.platform, 'Creator: ' + v.creator + (v.followers ? ' (' + v.followers + ' followers)' : ''),
      'Title or caption: ' + (v.title || '(none)'), v.text && v.text !== v.title ? 'Description: ' + v.text : '',
      'Views: ' + v.views + ', likes: ' + v.likes + ', comments: ' + v.comments, v.seconds ? 'Length: ' + v.seconds + ' seconds' : '',
      v.postedAt ? 'Posted: ' + String(v.postedAt).slice(0, 10) : '', 'Found under: ' + v.topic
    ].filter(Boolean).join('\n');
    const res = await client.beta.messages.create({
      model: 'claude-opus-5-5', max_tokens: 8000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
      output_config: { effort: 'low' }, system, messages: [{ role: 'user', content: user }]
    });
    if (res.stop_reason === 'refusal') throw new Error('declined');
    return res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  }
  function parseBreakdown(raw) {
    const s = String(raw || ''), a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('no breakdown');
    const j = JSON.parse(s.slice(a, b + 1));
    const tidy = (x, n) => clip(x, n).replace(/\s*[—–]\s*/g, ', ');
    if (!j.hook || !j.why || !j.how) throw new Error('breakdown incomplete');
    return { relevant: !/^no/i.test(String(j.relevant || 'yes')), hook: tidy(j.hook, 300), why: tidy(j.why, 600), how: tidy(j.how, 600), format: tidy(j.format, 60) };
  }
  const explain = opts.explain || claudeExplain;

  // How far a video outran its creator's usual audience. Views alone favour the giants.
  const score = v => v.views * (v.followers ? Math.min(4, Math.max(0.5, v.views / v.followers)) : 1);

  let busy = false;
  // One pass. Safe to call often: each source keeps to its own schedule unless forced.
  async function refresh(force) {
    if (busy || !cfg.on) return 'idle';
    busy = true;
    try {
      const t = now().getTime();
      const due = (name, days) => force || !db.ran[name] || t - new Date(db.ran[name]).getTime() > days * DAY - 36e5;
      const plan = [];
      if (cfg.youtube && due('youtube', 1)) plan.push('youtube');
      if (cfg.social && due('tiktok', cfg.socialEveryDays)) plan.push('tiktok');
      if (cfg.social && due('instagram', cfg.socialEveryDays)) plan.push('instagram');
      let added = 0;
      for (const name of plan) {
        try {
          const found = await sources[name]();
          const cutoff = t - cfg.windowDays * DAY;
          found.filter(v => v.views >= 10000 && (!v.postedAt || new Date(v.postedAt).getTime() >= cutoff)).forEach(v => {
            const old = db.items.find(x => x.key === v.key);
            if (old) Object.assign(old, { views: v.views, likes: v.likes, comments: v.comments, followers: v.followers || old.followers });
            else { db.items.push(Object.assign(v, { foundAt: now().toISOString() })); added++; }
          });
          db.ran[name] = now().toISOString(); delete db.errors[name];
        } catch (e) { db.errors[name] = clip(e.message || e, 160); db.ran[name] = now().toISOString(); }
        save();
      }
      // Explain the strongest videos that have no breakdown yet.
      let explained = 0;
      if (cfg.canExplain) {
        const todo = db.items.filter(v => !v.breakdown && !v.skip).sort((a, b) => score(b) - score(a)).slice(0, cfg.perRun);
        for (const v of todo) {
          try {
            const b = parseBreakdown(await explain(v));
            if (b.relevant) { v.breakdown = b; explained++; } else v.skip = 'off topic';
          } catch (e) { v.tries = (v.tries || 0) + 1; if (v.tries >= 2) v.skip = 'no breakdown'; }
          save();
        }
      }
      // Keep the file small: drop the weakest once it grows.
      if (db.items.length > 400) { db.items.sort((a, b) => score(b) - score(a)); db.items.length = 400; save(); }
      return plan.length || explained ? 'added ' + added + ', explained ' + explained : 'up to date';
    } finally { busy = false; }
  }

  function view() {
    const shown = db.items.filter(v => !v.skip).sort((a, b) => (b.foundAt || '').localeCompare(a.foundAt || '') || score(b) - score(a));
    const feed = shown.slice().sort((a, b) => String(b.foundAt || '').slice(0, 10).localeCompare(String(a.foundAt || '').slice(0, 10)) || score(b) - score(a)).slice(0, 60);
    const who = {};
    shown.forEach(v => {
      if (!v.creator) return;
      const c = who[v.platform + ':' + v.creator] = who[v.platform + ':' + v.creator] || { name: v.creator, platform: v.platform.replace(' Shorts', ''), url: v.creatorUrl, followers: 0, videos: 0, views: 0 };
      c.videos++; c.views += v.views; c.followers = Math.max(c.followers, v.followers || 0);
    });
    return {
      on: cfg.on, youtube: cfg.youtube, social: cfg.social, canExplain: cfg.canExplain, windowDays: cfg.windowDays, socialEveryDays: cfg.socialEveryDays,
      ran: db.ran, errors: db.errors, busy,
      creators: Object.values(who).sort((a, b) => b.views - a.views).slice(0, 12),
      feed
    };
  }

  return { refresh, view, cfg, parseBreakdown };
}

module.exports = { createCreators };
