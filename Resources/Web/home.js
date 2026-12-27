// Home tab: header, story row, feed clean-up, post counter.
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr || inr.role !== 'home') return;
  var cfg = inr.cfg;

  // The ranked feed is never the home page. (Bounded, in case Instagram ever
  // starts redirecting the Following feed back to "/".)
  function leaveRanked() {
    if (location.pathname !== '/' || /[?&]variant=/.test(location.search) || !inr.userID()) return;
    var recent = [];
    try { recent = JSON.parse(sessionStorage.getItem('inr-ranked') || '[]').filter(function (t) { return Date.now() - t < 20000; }); } catch (e) {}
    if (recent.length >= 2) { inr.log('Following feed keeps redirecting to /'); return; }
    recent.push(Date.now());
    try { sessionStorage.setItem('inr-ranked', JSON.stringify(recent)); } catch (e) { return; }
    location.replace(cfg.homePath);
  }
  leaveRanked();

  // ---- Feed clean-up ------------------------------------------------------
  // Most ads and suggestions never arrive (core.js drops them from the
  // feed's JSON). This catches the first page, which is baked into the HTML,
  // and anything Instagram renames.
  var AD = new Set(['Ad', 'Sponsored']);
  var ITEM = new Set(['Suggested for you', 'Suggested reels', 'Suggested Reels', 'Suggested threads', 'Suggested Threads']);
  var SECTION = new Set(['Suggested posts', 'Suggested Posts']);
  var ALL = new Set();
  [AD, ITEM, SECTION].forEach(function (set) { set.forEach(function (label) { ALL.add(label); }); });

  function likes(el) { return el.querySelectorAll('svg[aria-label="Like"], svg[aria-label="Unlike"]').length; }
  function isChrome(el) {
    return el === document.body || el.tagName === 'MAIN' || !!el.querySelector('nav, [role="navigation"], header:not(article header), #inr-chrome');
  }
  function hasMedia(el) {
    if (el.querySelector('video')) return true;
    return Array.prototype.some.call(el.querySelectorAll('img'), function (img) {
      var r = img.getBoundingClientRect();
      return r.width >= innerWidth * 0.5 || r.height >= 200;
    });
  }
  // The single post around `el`; null rather than anything holding two posts.
  function postFor(el) {
    var article = el.closest('article');
    if (article) return likes(article) > 1 ? null : article;
    var found = null;
    for (var node = el, i = 0; i < 15 && node && node !== document.body; i++, node = node.parentElement) {
      if (hasMedia(node)) { found = node; break; }
    }
    if (!found || likes(found) > 1) return null;
    for (var j = 0; j < 8; j++) {
      var parent = found.parentElement;
      if (!parent || isChrome(parent) || likes(parent) > 1) break;
      if (Array.prototype.some.call(parent.children, function (c) { return c !== found && hasMedia(c); })) break;
      if (parent.getBoundingClientRect().height - found.getBoundingClientRect().height > 150) break;
      found = parent;
    }
    return found;
  }
  // The direct child of the list of posts around `el`, for things that
  // aren't posts (an accounts carousel, the "Suggested posts" divider).
  function entryFor(el) {
    for (var node = el, i = 0; i < 15; i++) {
      var parent = node.parentElement;
      if (!parent || isChrome(parent)) return null;
      if (likes(parent) > 0) return node;
      node = parent;
    }
    return null;
  }

  var dividerEntry = null;
  function endFeedAt(entry) {
    if (dividerEntry && dividerEntry.isConnected) return;
    dividerEntry = entry;
    // Stops Instagram fetching suggestion after suggestion to fill the
    // space left by the ones being hidden.
    inr.feedEnded = true;
    inr.hide(entry);
    var note = document.createElement('div');
    note.id = 'inr-end';
    note.className = 'inr-note';
    note.innerHTML = "<b>You're all caught up</b>That's everything from people you follow.";
    var old = document.getElementById('inr-end');
    if (old) old.remove();
    entry.parentElement.insertBefore(note, entry);
    hideAfterDivider();
  }
  function hideAfterDivider() {
    if (!dividerEntry || !dividerEntry.isConnected) return;
    for (var s = dividerEntry.nextElementSibling; s; s = s.nextElementSibling) if (!s.hasAttribute('data-inr-hidden')) inr.hide(s);
    // The loading spinner sits just after the list.
    var list = dividerEntry.parentElement;
    for (var t = list && list.nextElementSibling; t; t = t.nextElementSibling) {
      if (!isChrome(t) && t.getBoundingClientRect().height < 200) inr.hide(t);
    }
  }

  function cleanLabel(el, label, tries) {
    if (!el.isConnected || el.closest('[data-inr-hidden], [role="dialog"], #inr-chrome')) return;
    if (SECTION.has(label)) {
      var entry = entryFor(el);
      if (entry) { endFeedAt(entry); return; }
    } else {
      var item = postFor(el) || (ITEM.has(label) ? entryFor(el) : null);
      if (item) { inr.hide(item); return; }
    }
    // The post's image may not have been laid out yet.
    if (tries > 0) setTimeout(function () { cleanLabel(el, label, tries - 1); }, 400);
  }

  inr.onNodes(function (roots) {
    if (inr.route !== 'home') return;
    inr.findLabels(roots, ALL, function (el, label) { cleanLabel(el, label, 4); });
    if (cfg.hideReelsInsideFeed) {
      inr.each(roots, 'a[href^="/reel/"], a[href^="/reels/"]', function (link) {
        if (link.closest('[data-inr-hidden], [role="dialog"], #inr-chrome')) return;
        var post = postFor(link);
        if (post) inr.hide(post);
      });
    }
    hideAfterDivider();
    inr.each(roots, 'svg[aria-label="Like"], svg[aria-label="Unlike"]', watchPost);
  });

  // ---- Post counter ----------------------------------------------------------
  var counted = {};
  var watcher = window.IntersectionObserver && new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting || inr.route !== 'home') return;
      watcher.unobserve(entry.target);
      if (entry.target.closest('[data-inr-hidden], [role="dialog"]')) return;
      var post = postFor(entry.target);
      if (!post) return;
      // Keyed by link: the feed recycles posts as it scrolls.
      var link = post.querySelector('a[href^="/p/"], a[href^="/reel/"]');
      var key = link ? link.getAttribute('href').split('/').slice(0, 3).join('/') : '';
      if (key) { if (counted[key]) return; counted[key] = true; }
      inr.post('postViewed');
    });
  });
  function watchPost(svg) { if (watcher) watcher.observe(svg); }

  // ---- Taps that leave the feed ---------------------------------------------------
  // They open on a page of their own on top, so the feed is exactly where it
  // was on the way back instead of reloading from the top.
  var STAY = { home: 1, login: 1, create: 1, stories: 1 };
  function pushPage(path) { inr.post('push', { path: path }); }
  function usernameNear(el) {
    var img = el.querySelector('img[alt$="profile picture"]') || (el.tagName === 'IMG' ? el : null);
    var m = img && /^([\w.]+)'s profile picture$/.exec(img.getAttribute('alt') || '');
    return m ? m[1] : null;
  }
  inr.onClick(function (event, target) {
    if (inr.route !== 'home' || target.closest('#inr-chrome')) return false;

    // An avatar in a post's header: the story if there's a new one, like the
    // real app, otherwise the profile.
    var avatar = target.closest('[role="button"], a, button');
    var name = avatar && avatar.closest('article') ? usernameNear(avatar) : null;
    if (name) {
      if (hasNewStory(name)) openStory(name); else pushPage('/' + name + '/');
      return true;
    }

    var button = target.closest('[role="button"], button');
    var comment = target.closest('svg[aria-label="Comment"]') || (button && button.querySelector('svg[aria-label="Comment"]'));
    if (comment && comment.closest('article')) {
      var permalink = comment.closest('article').querySelector('a[href^="/p/"], a[href^="/reel/"]');
      var id = permalink && /^\/(?:p|reel)\/([\w-]+)/.exec(permalink.getAttribute('href'));
      if (id) { pushPage('/p/' + id[1] + '/comments/'); return true; }
    }

    var link = target.closest('a[href]');
    if (!link) return false;
    var url = new URL(link.getAttribute('href'), location.href);
    if (url.origin !== location.origin || inr.decide(url)) return false;
    var storyOf = /^\/stories\/([\w.]+)\//.exec(url.pathname);
    if (storyOf && storyOf[1] !== 'highlights') { openStory(storyOf[1]); return true; }
    if (STAY[inr.routeOf(url.pathname)]) return false;
    pushPage(url.pathname + url.search);
    return true;
  });

  // ---- Header -------------------------------------------------------------------
  var chrome = document.createElement('div');
  chrome.id = 'inr-chrome';
  chrome.innerHTML =
    '<div id="inr-bar">' +
      '<button id="inr-title" aria-label="Accounts and settings"><span class="word">Instagram</span>' +
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8l8 8 8-8"/></svg></button>' +
      '<span class="gap"></span>' +
      '<button id="inr-pill" aria-label="Time today" hidden></button>' +
      '<button id="inr-heart" aria-label="Activity"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"><path d="M12 20.7S2.6 15.4 2.6 8.9a4.9 4.9 0 0 1 9.4-2 4.9 4.9 0 0 1 9.4 2c0 6.5-9.4 11.8-9.4 11.8z"/></svg></button>' +
    '</div><div id="inr-tray"></div>';
  var tray = chrome.querySelector('#inr-tray');
  var pill = chrome.querySelector('#inr-pill');
  chrome.querySelector('#inr-title').addEventListener('click', function () { inr.post('menu'); });
  pill.addEventListener('click', function () { inr.post('menu'); });
  chrome.querySelector('#inr-heart').addEventListener('click', function () { pushPage('/notifications/'); });

  // Instagram's own wordmark, borrowed whenever a page shows it.
  var WORDMARK = 'inr-wordmark';
  function useWordmark(svg) {
    var title = chrome.querySelector('#inr-title');
    if (title.querySelector('svg.mark')) return;
    var mark = svg.cloneNode(true);
    ['width', 'height', 'style', 'class', 'aria-label'].forEach(function (a) { mark.removeAttribute(a); });
    mark.setAttribute('class', 'mark');
    mark.setAttribute('fill', 'currentColor');
    title.replaceChild(mark, title.querySelector('.word'));
    try { localStorage.setItem(WORDMARK, svg.outerHTML); } catch (e) {}
  }
  function savedWordmark() {
    try {
      var saved = localStorage.getItem(WORDMARK) || localStorage.getItem('insta-no-reels-wordmark');
      if (!saved) return;
      var svg = new DOMParser().parseFromString(saved, 'image/svg+xml').documentElement;
      if (svg && svg.tagName === 'svg') useWordmark(document.importNode(svg, true));
    } catch (e) {}
  }
  inr.onNodes(function (roots) {
    inr.each(roots, 'svg[aria-label="Instagram"]', function (svg) { if (!svg.closest('#inr-chrome') && svg.viewBox.baseVal && svg.viewBox.baseVal.width > svg.viewBox.baseVal.height * 2) useWordmark(svg); });
  });

  function matchTheme() {
    var m = /rgba?\((\d+), *(\d+), *(\d+)(?:, *([\d.]+))?/.exec(getComputedStyle(document.body).backgroundColor);
    var dark = m && m[4] !== '0' ? 0.3 * m[1] + 0.59 * m[2] + 0.11 * m[3] < 128 : matchMedia('(prefers-color-scheme: dark)').matches;
    chrome.classList.toggle('dark', dark);
  }

  // Lives directly in <body>, outside the part React owns, so Instagram's
  // re-renders can't move or remove it.
  function placeChrome() {
    if (!document.body || inr.route !== 'home' || !inr.userID()) return;
    if (!chrome.isConnected) {
      document.body.insertBefore(chrome, document.body.firstChild);
      document.documentElement.setAttribute('data-inr-chrome', '');
    }
    matchTheme();
    closeGap();
  }
  // Instagram's page keeps room for the header that was just hidden.
  var gapClosed = false;
  function closeGap() {
    if (gapClosed) return;
    var first = document.querySelector('article:not([data-inr-hidden])');
    if (!first || scrollY > 0) return;
    var gap = first.getBoundingClientRect().top - chrome.getBoundingClientRect().bottom;
    gapClosed = true;
    if (gap > 12 && gap <= 64) chrome.style.marginBottom = -Math.round(gap) + 'px';
  }

  // Minutes and posts today; the app keeps the totals.
  inr.setUsage = function (text, over) {
    pill.hidden = !text;
    pill.textContent = text;
    pill.style.setProperty('display', text ? 'flex' : 'none', 'important');
    pill.classList.toggle('over', !!over);
  };

  // ---- Story row ----------------------------------------------------------------------
  // The Following feed comes without one. Tapping somebody opens Instagram's
  // own story player (stories.js, in a page kept ready behind this one).
  var SEEN = 'insta-no-reels-story-seen'; // username -> newest story watched
  var people = [];
  var loadedAt = 0, loading = false;
  function localSeen() { try { return JSON.parse(localStorage.getItem(SEEN) || '{}') || {}; } catch (e) { return {}; } }
  function isNew(item, seen) {
    if (!item.latest_reel_media) return true;
    return Math.max(item.seen || 0, seen[item.user.username] || 0) < item.latest_reel_media;
  }
  function hasNewStory(name) {
    var seen = localSeen();
    return people.some(function (item) { return item.user.username === name && isNew(item, seen); });
  }

  function makeItem(o) {
    var item = document.createElement('button');
    item.className = 'item' + (o.fresh ? '' : ' seen');
    item.setAttribute('data-user', o.username);
    item.setAttribute('aria-label', o.label);
    var ring = document.createElement('div');
    ring.className = 'ring ' + (o.ring || '');
    var img = document.createElement(o.pic ? 'img' : 'i');
    if (o.pic) { img.src = o.pic; img.alt = ''; img.decoding = 'async'; }
    ring.appendChild(img);
    if (o.plus) {
      var plus = document.createElement('div');
      plus.className = 'plus';
      plus.textContent = '+';
      ring.appendChild(plus);
    }
    var name = document.createElement('div');
    name.className = 'name';
    name.textContent = o.label;
    item.appendChild(ring);
    item.appendChild(name);
    item.addEventListener('click', o.onTap);
    return item;
  }

  function drawTray() {
    var seen = localSeen();
    var me = inr.profile;
    var own = null, fresh = [], done = [];
    people.forEach(function (item) {
      if (me && item.user.username === me.username) own = item;
      else (isNew(item, seen) ? fresh : done).push(item);
    });
    var next = document.createDocumentFragment();
    if (me) {
      next.appendChild(makeItem({
        username: me.username, label: 'Your story', pic: me.pic, fresh: true,
        ring: own ? (isNew(own, seen) ? 'new' : '') : 'none', plus: !own,
        onTap: function () { if (own) openStory(me.username); else inr.create(); }
      }));
    }
    fresh.concat(done).forEach(function (item) {
      var isFresh = fresh.indexOf(item) !== -1;
      next.appendChild(makeItem({
        username: item.user.username, label: item.user.username, pic: item.user.profile_pic_url, fresh: isFresh,
        ring: isFresh ? (item.has_besties_media ? 'friends' : 'new') : '',
        onTap: function () { openStory(item.user.username); }
      }));
    });
    var x = tray.scrollLeft;
    tray.textContent = '';
    tray.appendChild(next);
    tray.scrollLeft = x;
    inr.post('tray', { order: fresh.concat(done).map(function (item) { return item.user.username; }) });
  }

  function openStory(username) {
    var item = tray.querySelector('.item[data-user="' + CSS.escape(username) + '"]');
    if (item) item.classList.add('opening');
    setTimeout(function () { if (item) item.classList.remove('opening'); }, 6000);
    var ring = item && item.querySelector('.ring').getBoundingClientRect();
    inr.post('story', { username: username, own: !!inr.profile && inr.profile.username === username, rect: ring ? [ring.left, ring.top, ring.width, ring.height] : null });
  }

  function loadTray(force) {
    if (loading || !inr.userID() || inr.route !== 'home') return;
    if (!force && Date.now() - loadedAt < 5 * 60 * 1000) return;
    loading = true;
    inr.get('/api/v1/feed/reels_tray/').then(function (json) {
      loading = false;
      if (!json || !Array.isArray(json.tray)) { loadedAt = Date.now() - 4 * 60 * 1000; return; } // try again in a minute
      loadedAt = Date.now();
      // Paid placements and "suggested" people have no place here either.
      people = json.tray.filter(function (item) { return item && item.user && item.user.username && !item.ad_id && !item.is_suggested && !item.is_nux; });
      drawTray();
    });
  }

  // From the app: somebody's story was just shown / the player closed.
  inr.storyShown = function (username) {
    var item = people.filter(function (p) { return p.user.username === username; })[0];
    if (!item) return;
    var seen = localSeen();
    seen[username] = Math.max(seen[username] || 0, item.latest_reel_media || Math.floor(Date.now() / 1000));
    var cutoff = Date.now() / 1000 - 2 * 24 * 3600;
    Object.keys(seen).forEach(function (name) { if (seen[name] < cutoff) delete seen[name]; });
    try { localStorage.setItem(SEEN, JSON.stringify(seen)); } catch (e) {}
  };
  inr.storiesClosed = function () { drawTray(); setTimeout(function () { loadTray(true); }, 2500); };
  // From the app, each time it comes back to the front.
  inr.wake = function () { placeChrome(); loadTray(false); };

  inr.profileListeners.push(function () { drawTray(); });
  inr.onNodes(function () { placeChrome(); if (!loadedAt) loadTray(false); });
  inr.onRoute(function () { placeChrome(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { setTimeout(matchTheme, 100); });
  setInterval(function () { if (!document.hidden) loadTray(false); }, 60000);
  savedWordmark();
})();
