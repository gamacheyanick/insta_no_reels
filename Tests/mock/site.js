// The mock's client-side app. Deliberately behaves like the real site's
// awkward parts: see server.js.
(function () {
  var B = window.BOOT, mount = document.getElementById('mount'), timers = [];
  var icon = function (label, d) { return '<svg aria-label="' + label + '" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="' + (d || 'M4 4h16v16H4z') + '"/></svg>'; };
  var HEART = 'M12 21S3 15 3 9a4.5 4.5 0 0 1 9-1.500 4.500 4.500 0 0 1 9 1.500c0 6-9 12-9 12z';
  var esc = encodeURIComponent, img = function (n) { return '/img/a-' + n + '.svg'; };
  function el(html) { var t = document.createElement('div'); t.innerHTML = html; return t.firstElementChild; }
  function go(path, replace) { history[replace ? 'replaceState' : 'pushState']({}, '', path); }
  function telemetry() { try { navigator.sendBeacon ? fetch('/ajax/bz', { method: 'POST', body: 'x' }).catch(function () {}) : 0; } catch (e) {} }

  function nav() {
    var n = el('<div class="x9nav"><a href="/">' + icon('Home') + '</a><a href="/explore/">' + icon('Explore') + '</a><a href="/reels/">' + icon('Reels') + '</a><div role="button">' + icon('New post', 'M12 4v16M4 12h16') + '</div><a href="/' + B.me.username + '/"><img alt="' + B.me.username + '\'s profile picture" src="' + B.me.pic + '"></a></div>');
    n.querySelector('[role=button]').onclick = function () { document.body.appendChild(el('<div role="dialog" class="cta" style="position:fixed;background:#000c;color:#fff;z-index:30"><b>Create new post</b></div>')); };
    return n;
  }
  function top(title, right, back) {
    var h = el('<header><div class="x1top">' + (back ? '<div role="button">' + icon('Back', 'M15 4l-8 8 8 8') + '</div>' : '') + '<span class="t">' + title + '</span>' + (right || '') + '</div><div class="x1pad"></div></header>');
    if (back) h.querySelector('[role=button]').onclick = function () { back(); };
    return h;
  }
  function clear() { timers.forEach(clearInterval); timers = []; mount.textContent = ''; window.scrollTo(0, 0); }

  function post(e) {
    var label = e.kind === 'ad' ? 'Ad' : e.kind === 'suggested' ? 'Suggested for you' : '';
    var link = (e.kind === 'reel' ? '/reel/' : '/p/') + e.id + '/';
    var a = el('<article data-kind="' + e.kind + '"><header class="ph"><div role="button"><img alt="' + e.name + '\'s profile picture" src="' + img(e.name) + '"></div><div><a href="/' + e.name + '/"><b>' + e.name + '</b></a><small>' + label + '</small></div></header>' +
      '<img class="media" src="/img/p-' + e.id + '.svg" alt="Photo"><input hidden><div class="acts"><div role="button" class="lk">' + icon('Like', HEART) + '</div><div role="button" class="cm">' + icon('Comment') + '</div><div role="button">' + icon('Share') + '</div></div>' +
      '<div class="body"><b>' + e.likes + ' likes</b><div><b>' + e.name + '</b> ' + e.caption + '</div><a href="' + link + 'comments/">View all 12 comments</a><br><a href="' + link + '"><time>2h</time></a></div></article>');
    a.querySelector('[role=button]').onclick = function () { profile(e.name); go('/' + e.name + '/'); };
    a.querySelector('.cm').onclick = function () { postPage(e.id); go('/p/' + e.id + '/comments/'); };
    a.querySelector('.lk').onclick = function () { a.querySelector('.lk').innerHTML = icon('Unlike', HEART).replace('none', '#ed4956'); };
    return a;
  }

  function feed(variant, first) {
    clear();
    document.title = variant;
    if (variant === 'following') mount.appendChild(top('Following', '', function () { feed('ranked', B.rankedFeed); go('/'); }));
    else mount.appendChild(top('<svg aria-label="Instagram" viewBox="0 0 100 28" width="100" height="28"><text x="0" y="21" font-size="22" font-family="Georgia" font-style="italic" fill="currentColor">Mockgram</text></svg>', '<div role="button">' + icon('New post', 'M12 4v16M4 12h16') + '</div><a href="/notifications/">' + icon('Notifications', HEART) + '</a>'));
    mount.appendChild(el('<div class="nag"><button>Open app</button></div>'));
    if (variant === 'ranked') mount.appendChild(tray());
    var main = el('<main><div class="list"></div><div class="spin" data-spin>Loading…</div></main>'), list = main.firstChild, n = first.length, busy = false;
    mount.appendChild(main);
    first.forEach(function (e) { list.appendChild(post(e)); });
    mount.appendChild(nav());
    var more = function () {
      if (busy || !list.isConnected) return;
      busy = true;
      var x = new XMLHttpRequest();
      x.open('POST', '/graphql/query');
      x.setRequestHeader('content-type', 'application/x-www-form-urlencoded');
      x.onreadystatechange = function () {
        if (x.readyState !== 4) return;
        var c = JSON.parse(x.responseText).data.xdt_api__v1__feed__timeline__connection;
        window.LAST_EDGES = c.edges.map(function (e) { return e.node.media.mock.kind; });
        // After a while the Following feed runs dry and suggestions begin.
        if (variant === 'following' && n >= 18 && !list.querySelector('.divider')) list.appendChild(el('<div class="divider" style="padding:20px"><h3>Suggested posts</h3></div>'));
        c.edges.forEach(function (e) { list.appendChild(post(e.node.media.mock)); });
        n = c.page_info.end_cursor;
        busy = false;
        if (spin.getBoundingClientRect().top < innerHeight + 300) setTimeout(more, 30);
      };
      x.send('fb_api_req_friendly_name=PolarisFeedTimelineRootV2PaginationQuery&variables=' + esc(JSON.stringify({ after: n, variant: variant })));
    };
    var spin = main.querySelector('[data-spin]');
    new IntersectionObserver(function (es) { if (es[0].isIntersecting) more(); }, { rootMargin: '300px' }).observe(spin);
    timers.push(setInterval(telemetry, 3000));
  }

  // Only the visible part of the row exists in the page.
  function tray() {
    var all = B.tray, t = el('<div class="tray"><div class="w" style="width:' + all.length * 90 + 'px"></div></div>'), w = t.firstChild;
    var draw = function () {
      var from = Math.max(0, Math.floor(t.scrollLeft / 90) - 1), to = Math.min(all.length, from + 8);
      w.textContent = '';
      all.slice(from, to).forEach(function (r, i) {
        var b = el('<button role="menuitem" style="left:' + (from + i) * 90 + 'px"><img alt="' + r.user.username + '\'s profile picture" src="' + img(r.user.username) + '"><span>' + r.user.username + '</span></button>');
        b.onclick = function () { story(from + i, 0, all); };
        w.appendChild(b);
      });
    };
    t.onscroll = draw; draw();
    return t;
  }

  function story(u, n, order) {
    // An ad after every second person.
    document.querySelectorAll('.story').forEach(function (s) { s.remove(); });
    timers.forEach(clearInterval); timers = [];
    var who = order[u];
    if (!who) { feed('ranked', B.rankedFeed); go('/'); return; }
    var isAd = who.ad, items = isAd ? [{ id: 'ad', img: '/img/s-ad.svg' }] : who.items;
    var s = el('<section class="story"><img class="shot" src="' + items[n].img + '"><div class="bars">' + items.map(function (_, i) { return '<i class="' + (i <= n ? 'on' : '') + '"></i>'; }).join('') + '</div><div class="who"><img src="' + img(isAd ? 'brand' : who.user.username) + '" alt=""><span><b>' + (isAd ? 'some.brand' : who.user.username) + '</b><br><small>' + (isAd ? 'Ad' : '2h') + '</small></span><span style="flex:1"></span><div role="button" class="x">' + icon('Close', 'M4 4l16 16M20 4L4 20') + '</div></div><button aria-label="Previous" class="nx" style="left:0"></button><button aria-label="Next" class="nx" style="right:0"></button><div class="foot"><input placeholder="Reply to ' + (isAd ? '' : who.user.username) + '..."><div role="button">' + icon('Like', HEART) + '</div></div></section>');
    var next = function () {
      if (n + 1 < items.length) return story(u, n + 1, order);
      if (order === B.tray && !isAd && u % 2 === 1) { var o = order.slice(); o.splice(u + 1, 0, { ad: true, user: { username: 'ad' } }); o.withAds = true; return story(u + 1, 0, o); }
      story(u + 1, 0, isAd ? B.tray : order);
    };
    if (isAd) next = function () { story(u, 0, B.tray); };
    s.querySelector('[aria-label=Next]').onclick = next;
    s.querySelector('[aria-label=Previous]').onclick = function () { n ? story(u, n - 1, order) : u && story(u - 1, 0, order); };
    s.querySelector('.x').onclick = function () { feed('ranked', B.rankedFeed); go('/'); };
    mount.appendChild(s);
    if (!isAd) go('/stories/' + who.user.username + '/' + items[n].id + '/', location.pathname.indexOf('/stories/') === 0);
    timers.push(setInterval(function () { if (!s.contains(document.activeElement)) next(); }, 5000)); // waits while you type
  }
  function storyByLink(name) {
    clear();
    var who = B.tray.filter(function (r) { return r.user.username === name; })[0];
    mount.appendChild(el('<div class="story"><div class="cta"><span>View as ' + B.me.username + '?</span><button>View story</button></div></div>'));
    mount.querySelector('button').onclick = function () { story(0, 0, [who]); };
  }

  function profile(name) {
    clear();
    mount.appendChild(top(name, '', function () { history.length > 1 ? history.back() : (feed('ranked', B.rankedFeed), go('/')); }));
    mount.appendChild(el('<main><div class="prof"><img src="' + img(name === B.me.username ? 'test' : name) + '"><div><b>' + name + '</b><br>128 posts<br><div role="button" class="msg">Message</div></div></div><div class="grid">' + Array.from({ length: 15 }, function (_, i) { return '<a href="/p/' + name[0] + i + '/"><img src="/img/p-' + name + i + '.svg"></a>'; }).join('') + '</div></main>'));
    mount.querySelector('.msg').onclick = function () { go('/direct/t/770/'); thread('770'); };
    mount.appendChild(nav());
  }
  function postPage(id) {
    clear();
    mount.appendChild(top('Comments', '', function () { history.length > 1 ? history.back() : (feed('ranked', B.rankedFeed), go('/')); }));
    mount.appendChild(el('<main><img class="media" src="/img/p-' + id + '.svg">' + B.people.slice(0, 6).map(function (n) { return '<a class="row" href="/' + n + '/"><img src="' + img(n) + '"><span><b>' + n + '</b> Love this one</span></a>'; }).join('') + '</main>'));
    mount.appendChild(nav());
  }
  function inbox() {
    clear();
    mount.appendChild(top(B.me.username, '', function () { feed('ranked', B.rankedFeed); go('/'); }));
    mount.appendChild(el('<div class="notes"><div><img src="' + B.me.pic + '"><span>Your note</span></div>' + B.people.slice(3, 9).map(function (n) { return '<div><img src="' + img(n) + '">' + n + '</div>'; }).join('') + '</div>'));
    var main = el('<main></main>');
    B.people.concat(B.people).forEach(function (n, i) {
      var r = el('<div role="button" class="row"><img src="' + img(n) + '"><span><b>' + n + '</b><br>' + (i % 3 ? 'See you there' : 'haha ok') + ' · ' + (i + 1) + 'h</span></div>');
      r.onclick = function () { go('/direct/t/77' + i % B.people.length + '/'); thread('77' + i % B.people.length); };
      main.appendChild(r);
    });
    mount.appendChild(main);
    mount.appendChild(nav());
  }
  function thread(id) {
    clear();
    var n = B.people[Number(id.slice(2))];
    mount.style.paddingBottom = '0';
    mount.appendChild(top('<a href="/' + n + '/">' + n + '</a>', '', function () { mount.style.paddingBottom = ''; inbox(); go('/direct/inbox/', true); }));
    mount.appendChild(el('<div class="chat"><p>hey, are you coming saturday?</p><p class="me">yes! bringing snacks</p><p><span>Photo. Use the mobile app to view this.</span></p><p class="me">nice one</p><p><span>Photo. Use the mobile app to view this.</span></p><p>Open app</p></div>'));
    mount.appendChild(el('<div class="compose"><input placeholder="Message..."></div>'));
  }
  function search() {
    clear();
    var grid = '<div class="grid">' + Array.from({ length: 18 }, function (_, i) { return '<a href="/' + (i % 2 ? 'reel' : 'p') + '/x' + i + '/"><img src="/img/p-x' + i + '.svg"></a>'; }).join('') + '</div>';
    var main = el('<main><div class="find"><input type="search" placeholder="Search"></div><div class="out">' + grid + '</div></main>'), input = main.querySelector('input'), out = main.querySelector('.out');
    mount.appendChild(main); mount.appendChild(nav());
    input.onfocus = function () {
      if (main.querySelector('.cancel')) return;
      var c = el('<button class="cancel">Cancel</button>'); main.querySelector('.find').appendChild(c);
      c.onclick = function () { c.remove(); out.innerHTML = grid; };
      out.innerHTML = '<div style="padding:16px"><b>Recent</b><p style="color:var(--dim)">No recent searches.</p></div>';
    };
    input.oninput = function () {
      var x = new XMLHttpRequest(); x.open('GET', '/api/v1/web/search/topsearch/?query=' + esc(input.value));
      x.onload = function () {
        var r = JSON.parse(x.responseText);
        out.innerHTML = r.users.map(function (u) { return '<a class="row" href="/' + u.user.username + '/"><img src="' + u.user.profile_pic_url + '"><b>' + u.user.username + '</b></a>'; }).join('') + r.hashtags.map(function (h) { return '<a class="row tag" href="/explore/tags/' + h.hashtag.name + '/">#' + h.hashtag.name + '</a>'; }).join('');
      };
      x.send();
    };
    var grab = function () { fetch('/api/v1/discover/web/explore_grid/').then(function (r) { return r.json(); }).then(function () { if (main.isConnected) setTimeout(grab, 50); }).catch(function () {}); };
    grab();
  }
  function login() {
    clear();
    mount.appendChild(el('<main><form class="login"><h2 style="text-align:center">Mockgram</h2><input name="username" placeholder="Username" autocomplete="off" autocapitalize="off"><input name="password" type="password" placeholder="Password"><button type="button">Log in</button></form></main>'));
    mount.querySelector('button').onclick = function () { location.href = '/__login?next=/'; };
  }

  function route(first) {
    var p = location.pathname, m;
    if (p.indexOf('/accounts/login') === 0) return login();
    if (p === '/') return first && B.variant === 'following' ? feed('following', B.feed) : feed('ranked', B.rankedFeed);
    if ((m = /^\/stories\/([^/]+)/.exec(p))) return storyByLink(m[1]);
    if ((m = /^\/direct\/t\/(\w+)/.exec(p))) return thread(m[1]);
    if (p.indexOf('/direct') === 0) return inbox();
    if (p.indexOf('/explore') === 0) return search();
    if ((m = /^\/(?:p|reel)\/([^/]+)/.exec(p))) return postPage(m[1]);
    if (p === '/notifications/') { postPage('n'); mount.querySelector('.t').textContent = 'Notifications'; return; }
    if (p.indexOf('/reels') === 0) { clear(); mount.appendChild(el('<h1 id="REELS">REELS</h1>')); return; }
    profile(p.split('/')[1]);
  }
  // Like the real router: draws first, then updates the address.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('#mount a[href^="/"]');
    if (!a) return;
    e.preventDefault();
    var href = a.getAttribute('href'), was = location.href;
    if (href.split('?')[0] === '/') { feed('ranked', B.rankedFeed); go('/'); return; }
    if (href.indexOf('/reels') === 0) { clear(); mount.appendChild(el('<h1 id="REELS">REELS</h1>')); go(href); return; }
    go(href);
    if (location.href !== was) route();
  });
  window.addEventListener('popstate', function () { route(); });
  route(true);
})();
