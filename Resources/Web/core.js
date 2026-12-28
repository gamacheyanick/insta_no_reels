// Shared by every tab. Runs at document-start, before Instagram's bundle.
// Instagram's class names are obfuscated and change constantly, so nothing
// here uses them: only paths, aria-labels, visible text and JSON shapes.
(function () {
  'use strict';
  if (window.__inr) return;
  var cfg = window.__inrConfig || {};
  var role = cfg.role || 'home'; // home | search | messages | profile | detail | story
  var inr = (window.__inr = { cfg: cfg, role: role });

  // ---- Native bridge ----------------------------------------------------
  inr.post = function (type, extra) {
    var message = { type: type };
    for (var k in extra || {}) message[k] = extra[k];
    try { window.webkit.messageHandlers.instaNoReels.postMessage(message); } catch (e) {}
  };
  inr.log = function (text) { inr.post('log', { value: String(text).slice(0, 400) }); };
  function guarded(name, fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { inr.log(name + ': ' + (e && e.message)); }
    };
  }
  inr.guarded = guarded;

  // ---- Style --------------------------------------------------------------
  var style = document.createElement('style');
  style.id = 'inr-style';
  style.textContent = window.__inrCSS || '';
  function addStyle() { var at = document.head || document.documentElement; if (at && !style.isConnected) at.appendChild(style); }
  addStyle();

  // ---- Routes ---------------------------------------------------------------
  var HOME = cfg.homePath || '/?variant=following';
  var SEARCH = '/explore/search/';
  function routeOf(path) {
    if (path === '/') return 'home';
    if (path.indexOf('/explore/search') === 0) return 'search';
    if (path.indexOf('/stories/') === 0) return 'stories';
    if (/^\/direct\/t\/./.test(path)) return 'thread';
    if (path.indexOf('/direct') === 0) return 'inbox';
    if (/^\/(accounts\/(login|onetap|signup|emailsignup|suspended|password)|challenge|two_factor|auth_platform|consent)/.test(path)) return 'login';
    if (path.indexOf('/create') === 0) return 'create';
    if (/^\/(p|reel|tv)\//.test(path)) return 'post';
    return 'other';
  }
  inr.routeOf = routeOf;

  var routeListeners = [];
  inr.onRoute = function (fn) { routeListeners.push(guarded('route', fn)); };
  var lastPath = null;
  function loggedIn() { return /(?:^|;\s*)ds_user_id=\d+/.test(document.cookie || ''); }
  function markRoute() {
    var html = document.documentElement;
    if (!html) return;
    html.setAttribute('data-inr-role', role);
    html.setAttribute('data-inr-route', inr.route);
  }
  function routeChanged() {
    if (location.pathname === lastPath) return;
    var previous = lastPath;
    lastPath = location.pathname;
    inr.route = routeOf(lastPath);
    markRoute();
    inr.post('route', { path: lastPath, route: inr.route, loggedIn: loggedIn() });
    routeListeners.forEach(function (fn) { fn(inr.route, previous); });
  }

  // What should happen to an in-app navigation:
  //   null            leave it to Instagram
  //   { go: path }    load this instead
  //   { tab: name }   belongs to another tab
  //   { stop: why }   blocked
  function decide(url) {
    if (url.origin !== location.origin) return null;
    var path = url.pathname;
    if (path === '/') {
      if (role === 'story' || url.searchParams.has('variant')) return null;
      return role === 'home' ? { go: HOME } : { tab: 'home' };
    }
    // Before login everything stays put: the site bounces between pages.
    if (!loggedIn()) return null;
    if (path === '/direct/inbox/' || path === '/direct/') return role === 'messages' || role === 'story' ? null : { tab: 'messages' };
    if (path === '/explore' || path === '/explore/') return role === 'search' ? { go: SEARCH } : { tab: 'search' };
    if (path.indexOf('/explore/search') === 0) return role === 'search' ? null : { tab: 'search' };
    if (path.indexOf('/explore/') === 0) return { stop: 'Explore is off' };
    if (path === '/reels' || path === '/reels/') return { stop: 'Reels are off' };
    // A single reel someone sent: open it as a plain post, which has no
    // "swipe up for the next one".
    var reel = /^\/reels\/([\w-]+)\/?$/.exec(path);
    if (reel) return { go: '/p/' + reel[1] + '/' };
    if (path.indexOf('/reels/') === 0) return { stop: 'Reels are off' };
    return null;
  }
  inr.decide = decide;

  function carryOut(verdict, replace) {
    if (verdict.go) { replace ? location.replace(verdict.go) : location.assign(verdict.go); }
    else if (verdict.tab) inr.post('tab', { value: verdict.tab });
    else if (verdict.stop) inr.toast(verdict.stop);
  }

  ['pushState', 'replaceState'].forEach(function (name) {
    var original = history[name];
    history[name] = function (state, title, url) {
      var args = [state, title, url];
      try {
        if (url !== undefined && url !== null) {
          var target = new URL(url, location.href);
          var verdict = decide(target);
          if (verdict) {
            if (verdict.go === HOME && location.pathname === '/') {
              args[2] = HOME; // the feed tidying its own URL
            } else {
              // By now Instagram has usually drawn the other page already,
              // so this view has to be put back, not just left alone.
              if (verdict.tab) inr.post('tab', { value: verdict.tab, reset: true });
              else if (verdict.stop) { inr.toast(verdict.stop); inr.post('restore'); }
              else carryOut(verdict, name === 'replaceState');
              return undefined;
            }
          }
        }
      } catch (e) {}
      var result = original.apply(history, args);
      routeChanged();
      return result;
    };
  });

  window.addEventListener('popstate', function () {
    // Coming back to "/" inside the page, Instagram draws the ranked feed
    // whatever the URL says. Only a real load gives the Following feed.
    if (role === 'home' && location.pathname === '/' && lastPath !== '/') {
      location.replace(HOME);
      return;
    }
    routeChanged();
  });

  // Links are caught before Instagram's own handlers see the tap: its router
  // switches view first and updates the URL second.
  var clickHooks = [];
  inr.onClick = function (fn) { clickHooks.push(fn); };
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest || event.__inrPass) return;
    function swallow() {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    }
    for (var i = 0; i < clickHooks.length; i++) {
      try { if (clickHooks[i](event, target)) { swallow(); return; } } catch (e) { inr.log('click: ' + e.message); }
    }
    if (target.closest('[aria-label="Reels"]')) { swallow(); return; }
    var link = target.closest('a[href]');
    if (!link) return;
    var url;
    try { url = new URL(link.getAttribute('href'), location.href); } catch (e) { return; }
    var verdict = decide(url);
    if (verdict) { swallow(); carryOut(verdict); }
  }, true);

  // ---- Requests -------------------------------------------------------------
  // Only the few responses worth changing are touched, everything else goes
  // straight through. (Parsing every GraphQL response was the main cause of
  // stutter in the first version.)
  function friendlyName(body, header) {
    if (header) return header;
    try {
      if (typeof body === 'string') {
        var m = /(?:^|&)fb_api_req_friendly_name=([^&]+)/.exec(body);
        return m ? decodeURIComponent(m[1]) : '';
      }
      if (body && typeof body.get === 'function') return String(body.get('fb_api_req_friendly_name') || '');
    } catch (e) {}
    return '';
  }

  var gridLoads = 0;
  function classify(url, name) {
    url = String(url || '');
    if (/\/web\/search\/topsearch/.test(url) || /Search\w*(Query|Refetch)/i.test(name)) return 'search';
    // The suggestions under the search box are hidden, so the page would
    // fetch more and more of them to fill the gap. The first load goes
    // through, in case the page waits for it.
    if (/\/discover\/web\/explore_grid/.test(url) || /Explore\w*Pagination/i.test(name)) return gridLoads++ ? 'stall' : '';
    if (role !== 'home') return '';
    if (/\/feed\/timeline/.test(url) || /Feed\w*(Timeline|Pagination|Root)\w*/i.test(name)) {
      return inr.feedEnded ? 'stall' : 'feed';
    }
    return '';
  }

  function eachObject(node, visit, depth) {
    if (!node || typeof node !== 'object' || depth > 9) return;
    if (Array.isArray(node)) { for (var i = 0; i < node.length && i < 60; i++) eachObject(node[i], visit, depth + 1); return; }
    if (visit(node) === false) return;
    for (var k in node) eachObject(node[k], visit, depth + 1);
  }

  function isUnwantedEntry(entry) {
    var node = (entry && entry.node) || entry;
    if (!node || typeof node !== 'object') return false;
    if (node.ad || node.suggested_users || node.stories_netego || node.ad_id) return true;
    if (node.explore_story && !node.media) return true;
    var media = node.media || node.media_or_ad || (node.explore_story && node.explore_story.media);
    if (!media) return false;
    if (media.ad_id || media.is_paid_ad || media.product_type === 'ad') return true;
    return !!cfg.hideReelsInsideFeed && media.product_type === 'clips';
  }

  function cleanJSON(kind, json) {
    var changed = false;
    eachObject(json, function (node) {
      if (kind === 'search') {
        ['hashtags', 'places', 'keywords', 'inform_module', 'see_more'].forEach(function (key) {
          if (Array.isArray(node[key]) && node[key].length && Array.isArray(node.users)) { node[key] = []; changed = true; }
        });
        return true;
      }
      ['edges', 'feed_items'].forEach(function (key) {
        var list = node[key];
        if (!Array.isArray(list) || !list.length) return;
        var kept = list.filter(function (entry) { return !isUnwantedEntry(entry); });
        if (kept.length !== list.length) { node[key] = kept; changed = true; }
      });
      return !('media' in node); // no need to walk into every post
    }, 0);
    return changed;
  }

  function cleanText(kind, text) {
    if (typeof text !== 'string' || !text) return text;
    var prefix = text.indexOf('for (;;);') === 0 ? 'for (;;);' : '';
    try {
      // Relay can stream several JSON documents, one per line.
      var changed = false;
      var parts;
      try { parts = [JSON.parse(text.slice(prefix.length))]; }
      catch (e) { parts = text.slice(prefix.length).split('\n').filter(Boolean).map(function (line) { return JSON.parse(line); }); }
      parts.forEach(function (part) { if (cleanJSON(kind, part)) changed = true; });
      return changed ? prefix + parts.map(function (p) { return JSON.stringify(p); }).join('\n') : text;
    } catch (e) {
      return text; // not something we understand: hand it over untouched
    }
  }
  inr.cleanText = cleanText;

  var XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHR) {
    var open = XHR.open, send = XHR.send, setHeader = XHR.setRequestHeader;
    var textOf = Object.getOwnPropertyDescriptor(XHR, 'responseText');
    var responseOf = Object.getOwnPropertyDescriptor(XHR, 'response');
    XHR.open = function (method, url) {
      this.__inr = { url: url, name: '' };
      return open.apply(this, arguments);
    };
    XHR.setRequestHeader = function (key, value) {
      if (this.__inr && String(key).toLowerCase() === 'x-fb-friendly-name') this.__inr.name = String(value);
      return setHeader.apply(this, arguments);
    };
    XHR.send = function (body) {
      var info = this.__inr;
      var kind = info ? classify(info.url, friendlyName(body, info.name)) : '';
      if (kind === 'stall') return undefined; // stays "loading" for good: no endless fetching
      if (kind && textOf && responseOf) {
        var xhr = this, cached = null;
        var read = function () {
          var raw = textOf.get.call(xhr);
          if (xhr.readyState !== 4) return raw;
          if (cached === null) cached = cleanText(kind, raw);
          return cached;
        };
        try {
          Object.defineProperty(xhr, 'responseText', { configurable: true, get: read });
          Object.defineProperty(xhr, 'response', {
            configurable: true,
            get: function () {
              if (xhr.responseType === '' || xhr.responseType === 'text') return read();
              var value = responseOf.get.call(xhr);
              if (xhr.responseType === 'json' && value && cached === null) { cached = ''; cleanJSON(kind, value); }
              return value;
            }
          });
        } catch (e) {}
      }
      return send.apply(this, arguments);
    };
  }

  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && (input.url || input.href)) || '';
      var name = '';
      try { name = friendlyName(init && init.body, new Headers((init && init.headers) || (input && input.headers) || {}).get('x-fb-friendly-name')); } catch (e) {}
      var kind = classify(url, name);
      if (!kind) return nativeFetch.apply(this, arguments);
      if (kind === 'stall') return new Promise(function () {});
      return nativeFetch.apply(this, arguments).then(function (response) {
        return response.clone().text().then(function (text) {
          var cleaned = cleanText(kind, text);
          return cleaned === text ? response : new Response(cleaned, { status: response.status, statusText: response.statusText, headers: response.headers });
        }, function () { return response; });
      });
    };
  }

  // ---- Our own calls to Instagram, with the page's session --------------------
  function cookie(name) {
    var m = new RegExp('(?:^|;\\s*)' + name + '=([^;]+)').exec(document.cookie || '');
    return m ? decodeURIComponent(m[1]) : '';
  }
  inr.userID = function () { return cookie('ds_user_id'); };
  inr.lastFailure = '';
  inr.get = function (path) {
    var abort = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (abort) abort.abort(); }, 15000);
    return nativeFetch.call(window, path, {
      credentials: 'include',
      signal: abort ? abort.signal : undefined,
      headers: { 'x-ig-app-id': '936619743392459', 'x-requested-with': 'XMLHttpRequest', accept: 'application/json' }
    }).then(function (response) {
      clearTimeout(timer);
      inr.lastFailure = response.ok ? '' : 'HTTP ' + response.status;
      if (!response.ok) { inr.log(path.split('?')[0] + ' ' + response.status); return null; }
      return response.json().catch(function () { inr.lastFailure = 'unexpected reply'; return null; });
    }, function (error) {
      clearTimeout(timer);
      inr.lastFailure = (error && error.message) || 'no connection';
      return null;
    });
  };

  // ---- DOM helpers ------------------------------------------------------------
  inr.clickable = function (el) {
    return el ? el.closest('a, button, [role="button"], [role="link"], [role="menuitem"]') || el.parentElement : null;
  };
  inr.hide = function (el) { if (el) el.setAttribute('data-inr-hidden', ''); };
  inr.toast = function (message, ms) {
    var old = document.querySelector('.inr-toast');
    if (old) old.remove();
    var note = document.createElement('div');
    note.className = 'inr-toast';
    note.textContent = message;
    (document.body || document.documentElement).appendChild(note);
    setTimeout(function () { note.remove(); }, ms || 2600);
  };
  // Bare .click() is ignored by some of Instagram's gesture handlers.
  inr.tap = function (el, x, y) {
    if (!el) return;
    var r = el.getBoundingClientRect();
    var at = { bubbles: true, cancelable: true, clientX: x === undefined ? r.left + r.width / 2 : x, clientY: y === undefined ? r.top + r.height / 2 : y, button: 0, pointerId: 1, pointerType: 'touch', isPrimary: true };
    try { el.dispatchEvent(new PointerEvent('pointerdown', at)); } catch (e) {}
    el.dispatchEvent(new MouseEvent('mousedown', at));
    try { el.dispatchEvent(new PointerEvent('pointerup', at)); } catch (e) {}
    el.dispatchEvent(new MouseEvent('mouseup', at));
    el.dispatchEvent(new MouseEvent('click', at));
  };

  // ---- New content --------------------------------------------------------------
  // One observer, and only what was just added is looked at, so the cost
  // stays the same however long the feed gets.
  var handlers = [];
  inr.onNodes = function (fn) { handlers.push(guarded('nodes', fn)); };
  var pending = new Set();
  var queued = false;
  var lastScroll = 0;
  function flush() {
    queued = false;
    var batch = pending;
    pending = new Set();
    var roots = [];
    batch.forEach(function (node) {
      if (!node.isConnected) return;
      for (var p = node.parentElement; p; p = p.parentElement) if (batch.has(p)) return;
      roots.push(node);
    });
    if (roots.length) handlers.forEach(function (fn) { fn(roots); });
  }
  function queue(node) {
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || node.nodeType !== 1 || (node.id && node.id.indexOf('inr-') === 0)) return;
    pending.add(node);
    if (queued) return;
    queued = true;
    setTimeout(flush, Date.now() - lastScroll < 100 ? 90 : 16);
  }
  inr.requeue = queue;

  // Text nodes of freshly added content whose whole text is one of `labels`.
  inr.findLabels = function (roots, labels, found) {
    roots.forEach(function (root) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        var value = node.nodeValue;
        if (value.length > 60) continue;
        value = value.trim();
        if (value && labels.has(value) && node.parentElement && !node.parentElement.closest('[data-inr-hidden]')) found(node.parentElement, value);
      }
    });
  };
  inr.each = function (roots, selector, fn) {
    roots.forEach(function (root) {
      if (root.matches(selector)) fn(root);
      root.querySelectorAll(selector).forEach(fn);
    });
  };

  // ---- Everywhere: Instagram's own tab bar, "open the app" nags ------------------
  // The app draws the tab bar, so the page's is hidden: a full-width strip
  // stuck to the bottom that holds the Home icon.
  function hideNav(icon, tries) {
    var strip = null;
    for (var i = 0, node = icon; i < 14 && node && node !== document.body; i++, node = node.parentElement) {
      if (node.hasAttribute('data-inr-nav')) return;
      var rect = node.getBoundingClientRect();
      if (rect.height > 120) break;
      if (rect.width >= innerWidth * 0.9 && rect.height > 0 && rect.bottom > innerHeight - 40 && node.querySelectorAll('a[href]').length >= 3) strip = node;
    }
    if (strip) strip.setAttribute('data-inr-nav', '');
    else if (tries !== 0 && icon.isConnected) setTimeout(function () { hideNav(icon, (tries || 7) - 1); }, 400); // not laid out yet
  }
  var NAGS = new Set(['Open app', 'Open App', 'Open in app', 'Open Instagram', 'Use the app', 'Use the App', 'Use app', 'Get app', 'Get App', 'Get the app', 'Get the App', 'Download app', 'Download the app', 'Install app', 'Switch to the app']);
  function hideNag(el) {
    var node = el.closest('a, button, [role="button"], [role="link"]') || el;
    var text = node.textContent.trim();
    for (var i = 0; i < 3 && node.parentElement && node.parentElement !== document.body && node.parentElement.textContent.trim() === text; i++) node = node.parentElement;
    inr.hide(node);
  }
  inr.onNodes(function (roots) {
    addStyle();
    if (inr.route !== 'thread') {
      // In a chat this could be somebody's message.
      inr.findLabels(roots, NAGS, function (el) { if (el.closest('a, button, [role="button"], [role="link"]')) hideNag(el); });
    }
    inr.each(roots, 'a[href*="apps.apple.com"], a[href*="itunes.apple.com"], a[href^="instagram:"], a[href^="itms"]', hideNag);
    inr.each(roots, 'svg[aria-label="Home"]', function (icon) { hideNav(icon); });
  });

  // ---- Zoom -----------------------------------------------------------------------
  var VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';
  function lockViewport() {
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      (document.head || document.documentElement).appendChild(meta);
    }
    if (meta.content !== VIEWPORT) meta.content = VIEWPORT;
  }

  // ---- Who is logged in --------------------------------------------------------------
  // From the session cookie's user id, so it can't be mistaken for somebody
  // else's name on the page.
  inr.profileListeners = [];
  var profileTries = 0;
  inr.reportProfile = function () {
    var id = inr.userID();
    if (!id || inr.profile) return;
    inr.get('/api/v1/users/' + id + '/info/').then(function (json) {
      var user = json && json.user;
      if (user && user.username) {
        inr.profile = { username: user.username, pic: user.profile_pic_url || '' };
      } else {
        // Same answer from the page's own tab bar: the link round the
        // profile picture.
        var img = document.querySelector('[data-inr-nav] a[href] img');
        var href = img && img.closest('a').getAttribute('href');
        var match = /^\/([\w.]+)\/$/.exec(href || '');
        if (match) inr.profile = { username: match[1], pic: img.src };
      }
      if (inr.profile) {
        inr.post('profile', { username: inr.profile.username, pic: inr.profile.pic });
        inr.profileListeners.forEach(function (fn) { fn(); });
      } else if (++profileTries < 5) {
        setTimeout(inr.reportProfile, 4000 * profileTries);
      }
    });
  };

  // ---- "Ready": something real is on screen, so the splash can go ---------------------
  var ready = false;
  function checkReady() {
    if (ready) return;
    if (document.querySelector('article, main input, form input, main img, [role="main"] img, main a[href], [role="dialog"]')) {
      ready = true;
      inr.post('ready');
    }
  }
  inr.onNodes(checkReady);

  function start() {
    addStyle();
    lockViewport();
    markRoute();
    routeChanged();
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) {
        var added = records[i].addedNodes;
        for (var j = 0; j < added.length; j++) queue(added[j]);
      }
    }).observe(document.body, { childList: true, subtree: true });
    queue(document.body);
    document.addEventListener('scroll', function () { lastScroll = Date.now(); }, { capture: true, passive: true });
    if (role === 'home') inr.reportProfile();
  }
  routeChanged();
  if (!document.documentElement) {
    var early = new MutationObserver(function () {
      if (!document.documentElement) return;
      early.disconnect();
      markRoute();
      addStyle();
    });
    early.observe(document, { childList: true });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  // ---- Called from the app ---------------------------------------------------------------
  function scroller() {
    if ((window.scrollY || 0) > 0) return window;
    var best = null;
    document.querySelectorAll('main, main div, [role="main"]').forEach(function (el) {
      if (!best && el.scrollTop > 0 && el.scrollHeight > el.clientHeight + 200) best = el;
    });
    return best;
  }
  // true: scrolled up. false: was already at the top.
  inr.scrollToTop = function () {
    var target = scroller();
    if (!target) return false;
    target.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  };
  inr.create = function () {
    var labels = ['New post', 'New Post', 'Create', 'New'];
    for (var i = 0; i < labels.length; i++) {
      var icon = document.querySelector('svg[aria-label="' + labels[i] + '"]');
      var button = icon && inr.clickable(icon);
      if (button) { button.click(); return true; }
    }
    inr.log('create button not found');
    inr.toast("Couldn't find Instagram's create button on this page.");
    return false;
  };
})();
