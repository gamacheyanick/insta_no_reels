// A stand-in for instagram.com, for tests only. It copies how the mobile site
// behaves where this app depends on it: login cookies, a client-side router
// that draws the ranked feed for "/", a story row that only exists there and
// only keeps the visible few in the page, ads and suggestions, endless scroll.
// No Instagram code, images or real accounts.  node Tests/mock/server.js [port]
const http = require('http');
const fs = require('fs');
const path = require('path');

const PEOPLE = ['maya.films', 'theo_runs', 'lina.bakes', 'oscar.k', 'nadia_draws', 'jules.mtl', 'priya.climbs', 'sam_on_film', 'coralie.g', 'benoit_vtt', 'zoe.ceramics', 'hugo.surfs', 'ines.reads', 'marc_andre88', 'tess.gardens'];
const ME = { pk: '1001', username: 'test.account' };
const now = () => Math.floor(Date.now() / 1000);
const START = now();
const pic = (s) => `/img/a-${s}.svg`;
const user = (name) => ({ pk: String(2000 + PEOPLE.indexOf(name)), username: name, profile_pic_url: pic(name) });

function stories() {
  return PEOPLE.map((name, i) => ({
    id: user(name).pk, user: user(name), latest_reel_media: now() - 600 - i * 900,
    seen: i % 5 === 4 ? now() : 0, has_besties_media: i === 2,
    items: Array.from({ length: 1 + (i % 3) }, (_, n) => ({ id: `${name}${n}`, img: `/img/s-${name}-${n}.svg` })),
  }));
}
ME.profile_pic_url = '/img/me.png';
const TRAY = stories();

// kind: post | reel | ad | suggested
function entry(n, variant) {
  let kind = 'post';
  if (n % 5 === 3) kind = 'ad';
  if (n % 7 === 5) kind = 'reel';
  if (variant === 'ranked' && n % 3 === 1) kind = 'suggested';
  const name = PEOPLE[(n * 4) % PEOPLE.length];
  return {
    kind, n, name, id: `C${variant[0]}${1000 + n}`,
    caption: ['Golden hour on the ridge', 'New recipe, finally got the crumb right', 'Sunday long run done', 'Studio day', 'First snow of the year'][n % 5],
    likes: 40 + ((n * 37) % 900),
  };
}
const edge = (e) => ({ node: {
  ad: e.kind === 'ad' ? { ad_id: '9' + e.n } : null,
  suggested_users: null,
  explore_story: e.kind === 'suggested' ? { media: { pk: e.id } } : null,
  media: { pk: e.id, product_type: e.kind === 'reel' ? 'clips' : 'feed', mock: e },
} });

const stats = {};
const hit = (k) => { stats[k] = (stats[k] || 0) + 1; };

const send = (res, code, type, body, headers = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...headers }); res.end(body); };
const json = (res, body, code = 200) => send(res, code, 'application/json', JSON.stringify(body));

function image(name) {
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = h % 360, b = (a + 60 + (h >> 9) % 90) % 360;
  const story = name.startsWith('s-');
  const [w, hgt] = story ? [720, 1280] : name.startsWith('a-') ? [150, 150] : [800, 1000];
  const initial = name.startsWith('a-') ? `<text x="75" y="98" font-family="Helvetica" font-size="64" fill="#fff" text-anchor="middle">${name[2].toUpperCase()}</text>` :
    `<circle cx="${w * 0.7}" cy="${hgt * 0.3}" r="${w * 0.14}" fill="#fff" opacity=".75"/><path d="M0 ${hgt * 0.72} L${w * 0.35} ${hgt * 0.45} L${w * 0.6} ${hgt * 0.68} L${w * 0.8} ${hgt * 0.55} L${w} ${hgt * 0.7} V${hgt} H0Z" fill="#000" opacity=".28"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="hsl(${a} 65% 58%)"/><stop offset="1" stop-color="hsl(${b} 60% 38%)"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>${initial}</svg>`;
}

function page(boot) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mock</title><link rel="stylesheet" href="/site.css"></head><body><div id="mount"></div><script>window.BOOT=${JSON.stringify(boot)}</script><script src="/site.js"></script></body></html>`;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const cookies = req.headers.cookie || '';
  const authed = /ds_user_id=\d/.test(cookies);
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (p === '/__stats') return json(res, stats);
    if (p === '/__reset') { for (const k in stats) delete stats[k]; return json(res, {}); }
    if (p === '/site.js' || p === '/site.css') return send(res, 200, p.endsWith('js') ? 'text/javascript' : 'text/css', fs.readFileSync(path.join(__dirname, p.slice(1))));
    if (p === ME.profile_pic_url) return send(res, 200, 'image/png', fs.readFileSync(path.join(__dirname, 'me.png')));
    if (p.startsWith('/img/')) return send(res, 200, 'image/svg+xml', image(p.slice(5, -4)), { 'cache-control': 'max-age=3600' });
    if (p === '/__login') {
      const next = url.searchParams.get('next') || '/';
      return send(res, 302, 'text/plain', '', { location: next, 'set-cookie': [`ds_user_id=${ME.pk}; Path=/; Max-Age=99999`, 'sessionid=mock; Path=/; HttpOnly; Max-Age=99999', 'csrftoken=mock; Path=/; Max-Age=99999'] });
    }
    if (p === '/ajax/bz' || p.includes('logging_client_events')) { hit('telemetry'); return json(res, {}); }
    if (p.startsWith('/api/') || p.startsWith('/graphql')) {
      if (!authed) return json(res, { message: 'login_required' }, 401);
      if (p === '/api/v1/feed/reels_tray/') { hit('tray'); return json(res, { tray: TRAY.map(({ items, ...t }) => t) }); }
      if (p.startsWith('/api/v1/users/')) return json(res, { user: ME });
      if (p === '/api/v1/web/search/topsearch/') {
        const q = (url.searchParams.get('query') || '').toLowerCase();
        return json(res, { users: PEOPLE.filter((n) => n.includes(q)).map((n) => ({ user: user(n) })), hashtags: [{ hashtag: { name: q + 'reels' } }], places: [{ place: { title: q + ' city' } }] });
      }
      if (p.startsWith('/api/v1/discover/web/explore_grid')) { hit('explore'); return json(res, { items: [] }); }
      if (p.startsWith('/api/v1/direct_v2/inbox')) {
        return json(res, { inbox: { unseen_count: 2, threads: PEOPLE.slice(0, 8).map((n, i) => ({ thread_id: '34028' + i, thread_v2_id: '77' + i, thread_title: n, users: [user(n)], last_permanent_item: { item_id: 'i' + i, user_id: user(n).pk, timestamp: String((START - i * 4000) * 1e6), item_type: 'text', text: 'hey' }, last_seen_at: i > 1 ? { [ME.pk]: { timestamp: String(now() * 1e6) } } : {} })) } });
      }
      const thread = /^\/api\/v1\/direct_v2\/threads\/(\w+)/.exec(p);
      if (thread) {
        // Like the real thing, the id in the page's address is refused here.
        if (!thread[1].startsWith('34028')) return json(res, { message: 'not found' }, 404);
        const from = PEOPLE[Number(thread[1].slice(5))];
        const raven = (id, img, sender) => ({ item_id: id, user_id: sender, item_type: 'raven_media', timestamp: '1', visual_media: { media: { media_type: 1, image_versions2: { candidates: [{ url: `/img/s-${img}.svg` }] } } } });
        return json(res, { thread: { thread_id: thread[1], users: [user(from)], has_older: false, items: [raven('r2', 'second-photo', user(from).pk), { item_id: 't', user_id: ME.pk, item_type: 'text' }, raven('mine', 'own', ME.pk), raven('r1', 'first-photo', user(from).pk)] } });
      }
      if (p === '/graphql/query') {
        const form = new URLSearchParams(body);
        const name = form.get('fb_api_req_friendly_name') || '';
        hit(name);
        if (/Feed/.test(name)) {
          const v = JSON.parse(form.get('variables'));
          return json(res, { data: { xdt_api__v1__feed__timeline__connection: { edges: Array.from({ length: 6 }, (_, i) => edge(entry(v.after + i, v.variant))), page_info: { end_cursor: v.after + 6, has_next_page: true } } } });
        }
        return json(res, { data: {} });
      }
      return json(res, {}, 404);
    }
    if (p === '/favicon.ico') return send(res, 404, 'text/plain', '');
    hit('page ' + p);
    if (!authed && !p.startsWith('/accounts/login')) return send(res, 302, 'text/plain', '', { location: '/accounts/login/?next=' + encodeURIComponent(req.url) });
    const variant = url.searchParams.get('variant') === 'following' ? 'following' : 'ranked';
    send(res, 200, 'text/html', page({
      me: { ...ME, pic: ME.profile_pic_url }, people: PEOPLE, tray: TRAY,
      feed: p === '/' ? Array.from({ length: 6 }, (_, i) => entry(i, variant)) : [],
      rankedFeed: Array.from({ length: 6 }, (_, i) => entry(i, 'ranked')), variant,
    }));
  });
});
const port = Number(process.argv[2] || process.env.PORT || 8787);
if (require.main === module) server.listen(port, '127.0.0.1', () => console.log('mock on ' + port));
module.exports = { server, PEOPLE };
