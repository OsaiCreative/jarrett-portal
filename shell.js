/* Puts a portal page inside the command center. Loaded as the first thing in <body>.
   The Board, Outreach and Creator feed are shown in a frame beside the command center's sidebar (center.html).
   Opened on their own they send the visitor to that view, so there is one way in and one sidebar.
   Skipped when a page is opened straight from disk, where the other pages do not exist. */
(function () {
  if (location.protocol === 'file:') return;
  var view = { '/board': 'board', '/index.html': 'board', '/outreach': 'outreach', '/creators': 'feed' }[location.pathname];
  if (window.top === window) { location.replace('/#' + (view || '')); return; }
  document.documentElement.classList.add('shell', 'embed');
})();
