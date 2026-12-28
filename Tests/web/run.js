// Page-script tests against the mock site.  node Tests/web/run.js [filter]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { server } = require('../mock/server');
const WEB = path.join(__dirname, '../../Resources/Web');
const SHOTS = process.env.SHOTS;
const read = (f) => fs.readFileSync(path.join(WEB, f), 'utf8');
const SCRIPTS = ['core.js', 'home.js', 'search.js', 'stories.js', 'viewer.js', 'messages.js', 'detail.js'].map(read);
let base, browser;

async function open(role, url, { login = true, dark = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 393, height: 760 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light' });
  if (login) await context.addCookies([{ name: 'ds_user_id', value: '1001', url: base }, { name: 'sessionid', value: 'x', url: base }]);
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  const messages = [];
  const errors = [];
  if (process.env.DEBUG) { page.on('console', (m) => console.log('  >', m.text())); page.on('framenavigated', (f) => console.log('  nav', f.url())); }
  page.on('pageerror', (e) => errors.push(e.message));
  await page.exposeFunction('__msg', (m) => { messages.push(m); });
  const config = { role, homePath: '/?variant=following', hideReelsInsideFeed: true, autoSkipStoryAds: true };
  await page.addInitScript(`window.webkit={messageHandlers:{instaNoReels:{postMessage:m=>window.__msg(m)}}};window.__inrConfig=${JSON.stringify(config)};window.__inrCSS=${JSON.stringify(read('style.css'))};`);
  for (const s of SCRIPTS) await page.addInitScript(s);
  await page.goto(base + url);
  const got = (type, test = () => true) => messages.filter((m) => m.type === type && test(m));
  const waitMsg = async (type, test, ms = 4000) => {
    for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(30)) if (got(type, test).length) return got(type, test)[0];
    throw new Error(`no "${type}" message; got ${JSON.stringify(messages.slice(-6))}`);
  };
  const shot = (name) => SHOTS && page.screenshot({ path: path.join(SHOTS, name + '.png') });
  return { page, messages, errors, got, waitMsg, shot, stats: () => page.request.get(base + '/__stats').then((r) => r.json()), done: async () => { assert.deepStrictEqual(errors, []); await context.close(); } };
}
const visible = (page, sel) => page.locator(sel).evaluateAll((els) => els.filter((e) => e.offsetParent !== null && e.getClientRects().length).length);

const tests = {
  async 'home: header and stories replace the page header, nav hidden'() {
    const t = await open('home', '/?variant=following');
    await t.page.waitForSelector('#inr-tray .item');
    await t.waitMsg('profile', (m) => m.username === 'test.account');
    await t.page.waitForTimeout(200);
    assert.equal(await visible(t.page, 'header:has(.x1top)'), 0);
    assert.ok(await visible(t.page, 'article header') > 0);
    assert.equal(await visible(t.page, '.x9nav'), 0);
    assert.equal(await visible(t.page, '.nag button'), 0);
    const gap = await t.page.evaluate(() => document.querySelector('article:not([data-inr-hidden])').getBoundingClientRect().top - document.querySelector('#inr-chrome').getBoundingClientRect().bottom);
    assert.ok(Math.abs(gap) < 12, 'gap ' + gap);
    const names = await t.page.locator('#inr-tray .name').allTextContents();
    assert.equal(names[0], 'Your story');
    assert.ok(!(await t.page.locator('#inr-tray .item').nth(1).getAttribute('class')).includes('seen'));
    assert.ok((await t.page.locator('#inr-tray .item').last().getAttribute('class')).includes('seen'));
    await t.page.evaluate(() => __inr.setUsage('4m · 7', false));
    await t.shot('home'); await t.done();
  },
  async 'home: dark theme'() {
    const t = await open('home', '/?variant=following', { dark: true });
    await t.page.waitForSelector('#inr-tray .item');
    assert.ok(await t.page.evaluate(() => document.querySelector('#inr-chrome').classList.contains('dark')));
    await t.shot('home-dark'); await t.done();
  },
  async 'feed: no ads, reels or suggestions; ends instead of loading forever'() {
    const t = await open('home', '/?variant=following');
    await t.page.waitForSelector('article');
    for (let i = 0; i < 14; i++) { await t.page.mouse.wheel(0, 1500); await t.page.waitForTimeout(120); }
    await t.page.waitForSelector('#inr-end');
    const kinds = await t.page.evaluate(() => [...document.querySelectorAll('article')].filter((a) => a.offsetParent).map((a) => a.dataset.kind));
    assert.ok(kinds.length > 5); assert.deepStrictEqual([...new Set(kinds)], ['post']);
    const cleaned = await t.page.evaluate(() => window.LAST_EDGES);
    assert.ok(!cleaned.includes('ad') && !cleaned.includes('reel'), 'JSON not cleaned: ' + cleaned);
    const before = (await t.stats()).PolarisFeedTimelineRootV2PaginationQuery;
    await t.page.waitForTimeout(1200);
    const after = (await t.stats()).PolarisFeedTimelineRootV2PaginationQuery;
    assert.ok(after - before <= 1, `kept fetching: ${before} -> ${after}`);
    assert.ok(t.got('postViewed').length >= 5 && t.got('postViewed').length <= kinds.length, 'counted ' + t.got('postViewed').length + ' of ' + kinds.length);
    await t.page.locator('#inr-end').scrollIntoViewIfNeeded(); await t.shot('feed-end'); await t.done();
  },
  async 'feed: taps open on top and the feed stays put'() {
    const t = await open('home', '/?variant=following');
    await t.page.waitForSelector('#inr-tray .item');
    await t.page.mouse.wheel(0, 900); await t.page.waitForTimeout(200);
    const y = await t.page.evaluate(() => scrollY);
    const post = t.page.locator('article:not([data-inr-hidden])').nth(1);
    await post.locator('.ph a').click(); await t.waitMsg('push', (m) => /^\/[\w.]+\/$/.test(m.path));
    await post.locator('.cm').click(); await t.waitMsg('push', (m) => /^\/p\/\w+\/comments\/$/.test(m.path));
    await post.locator('.body a').first().click();
    assert.equal(t.got('push').length, 3);
    await post.locator('.lk').click(); assert.equal(await post.locator('svg[aria-label="Unlike"]').count(), 1);
    assert.ok(Math.abs(await t.page.evaluate(() => scrollY) - y) < 700);
    assert.equal(await t.page.evaluate(() => location.pathname + document.title), '/following');
    await t.done();
  },
  async 'home: story ring and avatar open a story, own ring too'() {
    const t = await open('home', '/?variant=following');
    await t.page.locator('#inr-tray .item').nth(1).click();
    const m = await t.waitMsg('story'); assert.equal(m.username, 'maya.films');
    const order = (await t.waitMsg('tray', (x) => x.order.length > 5)).order; assert.equal(order[0], 'maya.films');
    await t.page.evaluate(() => { __inr.storyShown('maya.films'); __inr.storiesClosed(); });
    assert.equal(await t.page.locator('#inr-tray .item').nth(1).getAttribute('data-user'), 'theo_runs');
    await t.done();
  },
  async 'home: activity, create, title'() {
    const t = await open('home', '/?variant=following');
    await t.page.click('#inr-heart'); await t.waitMsg('push', (m) => m.path === '/notifications/');
    await t.page.click('#inr-title'); await t.waitMsg('menu');
    await t.page.evaluate(() => __inr.create()); assert.equal(await t.page.locator('[role=dialog]').count(), 1);
    await t.done();
  },
  async 'blocked: reels, explore, tags'() {
    const t = await open('home', '/?variant=following');
    await t.page.waitForSelector('article');
    await t.page.evaluate(() => { document.querySelector('a[href="/reels/"]').click(); });
    await t.page.evaluate(() => { history.pushState({}, '', '/explore/tags/x/'); });
    assert.equal(await t.page.evaluate(() => location.pathname), '/');
    assert.equal(await t.page.locator('#REELS').count(), 0);
    await t.waitMsg('restore');
    const d = await t.page.evaluate(() => ['/reels/', '/reels/abc/', '/reels/audio/9/', '/explore/', '/explore/tags/a/', '/direct/inbox/', '/p/x/', 'https://example.com/'].map((u) => JSON.stringify(__inr.decide(new URL(u, location.href)))));
    assert.deepStrictEqual(d, ['{"stop":"Reels are off"}', '{"go":"/p/abc/"}', '{"stop":"Reels are off"}', '{"tab":"search"}', '{"stop":"Explore is off"}', '{"tab":"messages"}', 'null', 'null']);
    await t.done();
  },
  async 'login page is left alone'() {
    const t = await open('home', '/?variant=following', { login: false });
    await t.page.waitForSelector('.login'); await t.waitMsg('ready');
    const r = await t.waitMsg('route', (m) => m.route === 'login'); assert.equal(r.loggedIn, false);
    assert.equal(await visible(t.page, '#inr-chrome'), 0);
    await t.page.click('.login button'); await t.page.waitForURL(/variant=following/); await t.page.waitForSelector('#inr-tray .item');
    await t.done();
  },
  async 'search: focused, no grid, accounts only, cancel leaves'() {
    const t = await open('search', '/explore/search/');
    await t.page.waitForSelector('.cancel');
    await t.page.fill('input', 'ma'); await t.page.waitForSelector('a.row');
    assert.equal(await t.page.locator('a.tag').count(), 0);
    assert.equal(await visible(t.page, '.grid a'), 0);
    assert.ok((await t.stats()).explore <= 1);
    await t.shot('search');
    await t.page.click('.cancel'); await t.waitMsg('tab', (m) => m.value === 'home');
    await t.done();
  },
  async 'stories: opened from the real row, plays on, skips ads, closes'() {
    const t = await open('story', '/');
    await t.page.waitForSelector('.tray button', { state: 'attached' });
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.body).visibility), 'hidden');
    // hugo.surfs is far along the row, not in the page until scrolled to.
    assert.equal(await t.page.locator('.tray img[alt^="hugo.surfs"]').count(), 0);
    assert.equal(await t.page.evaluate(() => __inr.openStory('hugo.surfs', false, [])), 'row');
    assert.match(await t.page.evaluate(() => location.pathname), /^\/stories\/hugo\.surfs\//);
    assert.equal(await t.page.evaluate(() => getComputedStyle(document.body).visibility), 'visible');
    await t.shot('story');
    for (let i = 0; i < 6 && !(await t.page.evaluate(() => location.pathname.includes('ines.reads'))); i++) { await t.page.click('.story [aria-label="Next"]'); await t.page.waitForTimeout(500); }
    assert.match(await t.page.evaluate(() => location.pathname), /ines\.reads/);
    assert.notEqual(await t.page.locator('.story small').textContent(), 'Ad');
    // Straight to somebody else while one is playing.
    assert.equal(await t.page.evaluate(() => __inr.openStory('maya.films', false, [])), 'row');
    assert.match(await t.page.evaluate(() => location.pathname), /maya\.films/);
    await t.page.evaluate(() => __inr.closeStory());
    assert.equal(await t.page.evaluate(() => location.pathname), '/');
    await t.done();
  },
  async 'stories: falls back to the link when not in the row, and carries on'() {
    const t = await open('story', '/');
    await t.page.waitForSelector('.tray button', { state: 'attached' });
    await t.page.evaluate(() => { document.querySelector('.tray').remove(); });
    t.page.evaluate(() => __inr.openStory('maya.films', false, ['maya.films', 'theo_runs'])).catch(() => {});
    await t.page.waitForURL(/stories\/maya/); await t.page.waitForSelector('.story .who', { timeout: 6000 });
    await t.page.click('.story [aria-label="Next"]');
    await t.waitMsg('storyContinues', (m) => m.username === 'theo_runs');
    await t.page.waitForURL(/stories\/theo_runs/);
    await t.done();
  },
  async 'messages: inbox, notes scroll away, back leaves the tab'() {
    const t = await open('messages', '/direct/inbox/');
    await t.page.waitForSelector('.notes'); await t.page.waitForTimeout(100);
    await t.shot('inbox');
    await t.page.mouse.wheel(0, 600); await t.page.waitForTimeout(200);
    assert.ok(await t.page.evaluate(() => document.querySelector('.notes').getBoundingClientRect().bottom) < 0);
    await t.page.click('svg[aria-label="Back"]'); await t.waitMsg('tab', (m) => m.value === 'home');
    assert.equal(await t.page.evaluate(() => location.pathname), '/direct/inbox/');
    await t.done();
  },
  async 'messages: tapping anything else in a short chat opens no photo'() {
    const t = await open('messages', '/direct/inbox/');
    await t.page.locator('.row').first().click(); await t.page.waitForSelector('[data-inr-photo]');
    const chat = await t.page.locator('.chat').boundingBox();
    const photo = await t.page.locator('.chat p:has([data-inr-photo])').first().boundingBox();
    const spots = [['a message', () => t.page.getByText('nice one').click()], ['my message', () => t.page.getByText('bringing snacks').click()],
      ['blank space', () => t.page.mouse.click(chat.x + chat.width / 2, chat.y + 20)], ['beside a photo', () => t.page.mouse.click(chat.x + chat.width - 20, photo.y + photo.height / 2)],
      ['the message box', () => t.page.locator('.compose input').click()]];
    for (const only of [2, 1]) { // and with a single photo in the chat
      if (only === 1) await t.page.evaluate(() => [...document.querySelectorAll('.chat p')].filter((x) => x.querySelector('[data-inr-photo]'))[1].remove());
      for (const [what, tap] of spots) {
        await tap(); await t.page.waitForTimeout(350);
        assert.equal(await t.page.locator('#inr-viewer').count(), 0, what + ' opened a photo');
      }
    }
    // The bubble's own edge, next to the words, still counts as the photo.
    const last = await t.page.locator('.chat p:has([data-inr-photo])').first().boundingBox();
    await t.page.mouse.click(last.x + 5, last.y + last.height / 2);
    await t.page.waitForSelector('#inr-viewer img'); await t.done();
  },
  async 'messages: the tapped disappearing photo is the one shown'() {
    const t = await open('messages', '/direct/inbox/');
    await t.page.locator('.row').first().click(); await t.page.waitForSelector('[data-inr-photo]');
    assert.equal(await visible(t.page, '.chat p >> text="Open app"'), 1); // a real message, not a nag
    const photos = t.page.locator('[data-inr-photo]');
    for (const [i, name] of [[0, 'first-photo'], [1, 'second-photo']]) {
      await photos.nth(i).click(); await t.page.waitForSelector('#inr-viewer img');
      const src = await t.page.locator('#inr-viewer > img').getAttribute('src'); assert.ok(src.includes(name), src);
      await t.page.waitForTimeout(150); await t.shot('photo-' + i);
      await t.page.mouse.click(200, 400); assert.equal(await t.page.locator('#inr-viewer').count(), 0);
    }
    await t.done();
  },
  async 'detail: back arrow is handed to the app, home goes to its tab'() {
    const t = await open('detail', '/maya.films/');
    await t.page.waitForSelector('.prof'); await t.shot('profile');
    await t.page.click('svg[aria-label="Back"]'); await t.waitMsg('back');
    await t.page.evaluate(() => { history.pushState({}, '', '/'); });
    const m = await t.waitMsg('tab', (x) => x.value === 'home'); assert.equal(m.reset, true);
    await t.done();
  },
  async 'speed: a long feed adds little work'() {
    const t = await open('home', '/?variant=following');
    await t.page.waitForSelector('article');
    const ms = await t.page.evaluate(async () => {
      const list = document.querySelector('.list'), sample = list.querySelector('article:not([data-inr-hidden])');
      for (let i = 0; i < 400; i++) { const c = sample.cloneNode(true); c.querySelectorAll('.body a').forEach((a) => (a.href = '/p/z' + i + '/')); list.insertBefore(c, list.firstChild); }
      await new Promise((r) => setTimeout(r, 400));
      let worst = 0; const obs = new PerformanceObserver((l) => l.getEntries().forEach((e) => (worst = Math.max(worst, e.duration)))); obs.observe({ entryTypes: ['longtask'] });
      for (let i = 0; i < 20; i++) { const c = sample.cloneNode(true); c.querySelectorAll('.body a').forEach((a) => (a.href = '/p/y' + i + '/')); list.appendChild(c); await new Promise((r) => setTimeout(r, 40)); }
      return worst;
    });
    assert.ok(ms < 100, 'long task ' + ms);
    await t.done();
  },
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch();
  let failed = 0;
  const queue = Object.entries(tests).filter(([name]) => !process.argv[2] || name.includes(process.argv[2]));
  const run = async ([name, fn]) => {
    try { await Promise.race([fn(), new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 20000))]); console.log('ok   ' + name); }
    catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e).split('\n').slice(0, 16).join('\n     ')); }
  };
  // Tests that read the server's counters, or the clock, run alone.
  const alone = queue.filter(([name]) => /forever|speed|no grid/.test(name));
  const rest = queue.filter((t) => !alone.includes(t));
  await Promise.all([0, 1, 2].map(async () => { while (rest.length) await run(rest.shift()); }));
  for (const t of alone) { await (await fetch(base + '/__reset')).text(); await run(t); }
  await browser.close(); server.close(); server.closeAllConnections();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
