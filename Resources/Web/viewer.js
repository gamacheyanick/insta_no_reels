// Full-screen player for one disappearing photo or video from a chat.
// (Stories use Instagram's own player, see stories.js.)
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr) return;
  var IMAGE_MS = 8000;
  var current = null;

  function el(tag, css, parent) {
    var node = document.createElement(tag);
    node.style.cssText = css;
    if (parent) parent.appendChild(node);
    return node;
  }
  function best(list) { return (list && list[0] && list[0].url) || ''; }

  function close() {
    if (!current) return;
    var c = current;
    current = null;
    cancelAnimationFrame(c.frame);
    if (c.video) { c.video.pause(); c.video.removeAttribute('src'); c.video.load(); }
    c.root.remove();
    inr.post('overlay', { open: false });
  }

  inr.showMedia = function (media, sender, onShown) {
    close();
    var root = el('div', 'position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;touch-action:none;font:600 14px -apple-system,system-ui;', document.body);
    root.id = 'inr-viewer';
    var url = best(media.video_versions);
    var still = best(media.image_versions2 && media.image_versions2.candidates);
    var c = (current = { root: root, frame: 0, shownAt: 0, held: 0, heldFor: 0 });
    var fit = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;';
    var head = el('div', 'position:absolute;z-index:1;left:0;right:0;top:0;padding:10px 12px 28px;background:linear-gradient(rgba(0,0,0,.5),transparent);', root);
    var bar = el('div', 'height:2px;border-radius:2px;background:rgba(255,255,255,.35);overflow:hidden;', head);
    var fill = el('div', 'height:100%;width:0;background:#fff;', bar);
    var row = el('div', 'display:flex;align-items:center;gap:10px;margin-top:12px;', head);
    if (sender.pic) el('img', 'width:32px;height:32px;border-radius:50%;object-fit:cover;', row).src = sender.pic;
    el('span', 'flex:1;', row).textContent = sender.username;
    var x = el('button', 'all:unset;font:300 34px/1 -apple-system;padding:0 6px;', row);
    x.textContent = '×';
    x.setAttribute('aria-label', 'Close photo');
    x.addEventListener('click', close);

    function shown() {
      if (current !== c || c.shownAt) return;
      c.shownAt = Date.now();
      if (onShown) onShown();
      (function tick() {
        if (current !== c) return;
        var done;
        if (c.video) done = c.video.duration ? c.video.currentTime / c.video.duration : 0;
        else done = ((c.held || Date.now()) - c.shownAt - c.heldFor) / IMAGE_MS;
        fill.style.width = Math.min(1, done) * 100 + '%';
        if (!c.video && done >= 1) { close(); return; }
        c.frame = requestAnimationFrame(tick);
      })();
    }
    function failed() { if (current === c) { close(); inr.toast("This couldn't be loaded."); } }

    if (url) {
      var video = (c.video = el('video', fit, root));
      video.setAttribute('playsinline', '');
      if (still) video.poster = still;
      video.addEventListener('playing', shown);
      video.addEventListener('ended', close);
      video.addEventListener('error', failed);
      video.src = url;
      video.play().catch(function () { video.muted = true; video.play().catch(failed); });
    } else {
      var img = el('img', fit, root);
      img.addEventListener('load', shown);
      img.addEventListener('error', failed);
      img.src = still;
    }

    // Tap: close. Hold: pause. Swipe down: close.
    var down = null;
    root.addEventListener('pointerdown', function (e) {
      if (e.target.closest('button')) return;
      down = { y: e.clientY, at: Date.now() };
      c.held = Date.now();
      if (c.video) c.video.pause();
    });
    root.addEventListener('pointermove', function (e) {
      if (down && e.clientY > down.y) { var d = e.clientY - down.y; root.style.transform = 'translateY(' + d + 'px) scale(' + (1 - d / 3000) + ')'; }
    });
    function up(e) {
      if (!down) return;
      var d = e.clientY - down.y, quick = Date.now() - down.at < 250;
      down = null;
      if (d > 90 || (quick && Math.abs(d) < 10 && e.type === 'pointerup')) { close(); return; }
      root.style.transform = '';
      if (c.shownAt) c.heldFor += Date.now() - c.held;
      c.held = 0;
      if (c.video) c.video.play().catch(function () {});
    }
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    inr.post('overlay', { open: true });
  };
  inr.closeMedia = close;
})();
