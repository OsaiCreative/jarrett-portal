/* Adds the shared sidebar to a page. Loaded as the first thing in <body>.
   Skipped when a page is opened straight from disk, where the other pages do not exist. */
(function () {
  if (location.protocol === 'file:') return;
  var icon = {
    today: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/></svg>',
    board: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
    outreach: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 5 4 11l6 2.5L12.5 20z"/><path d="m10 13.5 4-4"/></svg>',
    creators: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5.5" width="17" height="13" rx="3"/><path d="m10.5 9.5 4 2.5-4 2.5z"/></svg>'
  };
  var links = [['/today', 'Today', icon.today], ['/', 'Board', icon.board], ['/outreach', 'Outreach', icon.outreach], ['/creators', 'Creator feed', icon.creators]];
  var here = location.pathname === '/index.html' ? '/' : location.pathname;
  var nav = links.map(function (l) {
    return '<a href="' + l[0] + '"' + (l[0] === here ? ' aria-current="page"' : '') + '>' + l[2] + '<span>' + l[1] + '</span></a>';
  }).join('');
  document.documentElement.classList.add('shell');
  document.body.insertAdjacentHTML('afterbegin',
    '<aside class="side"><a class="side-brand" href="/today"><b>Jarrett Adams</b><span>Command center</span></a>' +
    '<nav class="side-nav" aria-label="Portal pages">' + nav + '</nav>' +
    '<div class="side-foot"><b id="side-me"></b><a href="/logout">Sign out</a></div></aside>');
  fetch('/api/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (d && d.name) document.getElementById('side-me').textContent = d.name;
  }).catch(function () { /* the name is a nicety */ });
})();
