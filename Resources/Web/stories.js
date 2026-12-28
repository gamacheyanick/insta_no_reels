// The story player: Instagram's own, on a page that stays loaded behind the
// app. Only Instagram's home page has the real story row, and only a story
// opened from that row plays on to the next person, so stories are opened by
// pressing the real row. The page is invisible unless a story is playing.
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr || inr.role !== 'story') return;
  var nextTimer = 0;

  // Nothing on the hidden feed may play.
  var play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (inr.route !== 'stories') { this.pause(); return Promise.reject(new DOMException('Not now', 'NotAllowedError')); }
    return play.apply(this, arguments);
  };

  function wait(test, ms) {
    return new Promise(function (resolve) {
      var end = Date.now() + ms;
      (function look() {
        var value = test();
        if (value || Date.now() > end) resolve(value || null); else setTimeout(look, 50);
      })();
    });
  }

  // The row's entry for somebody: their picture or name, inside something
  // tappable, outside any post.
  function rowItems() {
    var items = [];
    document.querySelectorAll('img[alt$="profile picture"]').forEach(function (img) {
      if (img.closest('article, nav, [data-inr-nav], header')) return;
      var button = img.closest('button, [role="button"], [role="menuitem"], a[href^="/stories/"]');
      if (button) items.push(button);
    });
    return items;
  }
  function itemFor(username, own) {
    var items = rowItems();
    for (var i = 0; i < items.length; i++) {
      var img = items[i].querySelector('img[alt$="profile picture"]');
      if (img && img.alt === username + "'s profile picture") return items[i];
      var text = items[i].textContent.trim();
      if (text === username || (own && text === 'Your story')) return items[i];
      if ((items[i].getAttribute('aria-label') || '').split(/[\s,]+/).indexOf(username) !== -1) return items[i];
    }
    return null;
  }
  function rowScroller() {
    var first = rowItems()[0];
    for (var node = first && first.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 20 && /auto|scroll|hidden/.test(getComputedStyle(node).overflowX)) return node;
    }
    return null;
  }

  function closeButton() {
    var icon = document.querySelector('svg[aria-label="Close"]');
    return icon ? inr.clickable(icon) : null;
  }
  function leave() {
    if (inr.route !== 'stories') return Promise.resolve(true);
    var button = closeButton();
    if (button) inr.tap(button); else history.back();
    return wait(function () { return inr.route !== 'stories'; }, 1200);
  }

  // Resolves to 'row' when the real row opened it, 'link' when it had to
  // fall back to loading the story's address.
  var opening = 0;
  inr.openStory = function (username, own, order) {
    var ticket = ++opening;
    remember(order || []);
    return leave().then(function () {
      return wait(function () { return rowItems().length > 0; }, 4000);
    }).then(function () {
      var scroller = rowScroller();
      if (scroller) scroller.scrollLeft = 0;
      var steps = 0;
      return (function find() {
        if (ticket !== opening) return null;
        var item = itemFor(username, own);
        if (item || !scroller || steps++ > 30) return item;
        // The row only keeps the visible few in the page.
        var before = scroller.scrollLeft;
        scroller.scrollLeft = before + scroller.clientWidth * 0.8;
        if (scroller.scrollLeft === before) return null;
        return new Promise(function (r) { setTimeout(r, 60); }).then(find);
      })();
    }).then(function (item) {
      if (ticket !== opening) return 'cancelled';
      if (item) {
        try { sessionStorage.removeItem(BY_LINK); } catch (e) {}
        inr.tap(item);
        return wait(function () { return inr.route === 'stories'; }, 1500).then(function (ok) { return ok ? 'row' : byLink(username); });
      }
      return byLink(username);
    });
  };
  function byLink(username) {
    inr.log('story opened by link: ' + username);
    try { sessionStorage.setItem(BY_LINK, '1'); } catch (e) {}
    location.assign('/stories/' + username + '/');
    return 'link';
  }
  inr.closeStory = function () { opening++; closing = Date.now(); return leave(); };
  var closing = 0;
  inr.onClick(function (event, target) {
    var button = target.closest('button, [role="button"], a, svg');
    if (button && (button.matches('svg[aria-label="Close"]') || button.querySelector('svg[aria-label="Close"]'))) closing = Date.now();
    return false;
  });

  // Opened by link, Instagram plays one person and stops: carry on with the
  // next from here.
  var ORDER = 'inr-story-order', BY_LINK = 'inr-story-by-link';
  function remember(order) { try { sessionStorage.setItem(ORDER, JSON.stringify(order)); } catch (e) {} }
  function userIn(path) { var m = /^\/stories\/([^\/]+)/.exec(path || ''); return m ? m[1] : null; }
  inr.nextAfter = function (username, step) {
    var order = [];
    try { order = JSON.parse(sessionStorage.getItem(ORDER) || '[]'); } catch (e) {}
    var i = order.indexOf(username);
    return i === -1 ? null : order[i + (step || 1)] || null;
  };

  // A story loaded by link first asks "View as you?".
  var confirmedPath = '';
  function confirm() {
    if (inr.route !== 'stories' || confirmedPath === location.pathname) return;
    var all = document.querySelectorAll('button, [role="button"]');
    for (var i = 0; i < all.length; i++) {
      if (/^view( story| as)/i.test(all[i].textContent.trim())) {
        confirmedPath = location.pathname;
        inr.tap(all[i]);
        return;
      }
    }
  }

  // Ads between stories: press Next until they're gone.
  var AD = new Set(['Ad', 'Sponsored']);
  function skipAds() {
    if (!inr.cfg.autoSkipStoryAds || inr.route !== 'stories') return;
    var ad = false;
    inr.findLabels([document.body], AD, function (el) {
      var r = el.getBoundingClientRect();
      if (r.width && r.top >= 0 && r.top < innerHeight * 0.35 && r.left >= 0 && r.right <= innerWidth) ad = true;
    });
    if (!ad) return;
    var next = document.querySelector('button[aria-label="Next"], [role="button"][aria-label="Next"]') || inr.clickable(document.querySelector('svg[aria-label="Next"]'));
    if (next) inr.tap(next);
    else inr.tap(document.elementFromPoint(innerWidth * 0.85, innerHeight * 0.5), innerWidth * 0.85, innerHeight * 0.5);
  }
  inr.onNodes(function () { confirm(); skipAds(); });

  inr.onRoute(function (route, previous) {
    clearInterval(nextTimer);
    var was = userIn(previous);
    var next = route === 'home' && was && Date.now() - closing > 1500 && sessionStorage.getItem(BY_LINK) ? inr.nextAfter(was) : null;
    if (next) {
      inr.post('storyContinues', { username: next });
      inr.openStory(next, false, JSON.parse(sessionStorage.getItem(ORDER) || '[]'));
    }
    if (route === 'stories') {
      nextTimer = setInterval(function () { confirm(); skipAds(); }, 400);
    } else {
      document.querySelectorAll('video, audio').forEach(function (m) { m.pause(); });
    }
  });
})();
