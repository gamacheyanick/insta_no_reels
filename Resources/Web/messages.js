// Chats, in whichever tab one is open.
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr || inr.role === 'story' || inr.role === 'search') return;

  // The inbox is this tab's first page: its back arrow leads out of the tab.
  inr.onClick(function (event, target) {
    if (inr.role !== 'messages' || inr.route !== 'inbox') return false;
    var button = target.closest('[role="button"], button, a, svg');
    if (!button || !(button.matches('svg[aria-label="Back"]') || button.querySelector('svg[aria-label="Back"]'))) return false;
    inr.post('tab', { value: 'home' });
    return true;
  });

  // ---- Disappearing photos and videos -----------------------------------
  // The site shows "use the mobile app" in their place, but its thread data
  // still has them, so that bubble becomes something to tap.
  var PLACEHOLDER = /use the (instagram )?(mobile )?app|only available (on|in) (the )?(instagram |mobile )?app|replayed once|view(ed)? once/i;

  function threadID() { var m = /^\/direct\/t\/([^\/]+)/.exec(location.pathname); return m ? m[1] : null; }
  // The photo bubble that was tapped, never one that only shares the screen
  // with it: in a short chat even the whole conversation is a small element.
  function bubbleAt(target, x, y) {
    var own = (target.textContent || '').trim();
    if (own && !PLACEHOLDER.test(own) && !/^(photo|video)\b.{0,20}$/i.test(own)) return null;
    for (var node = target, i = 0; i < 6 && node && node !== document.body; i++, node = node.parentElement) {
      if (!PLACEHOLDER.test(node.textContent || '')) continue;
      var inside = allBubbles().filter(function (b) { return node === b || node.contains(b) || b.contains(node); });
      var edge = 32; // the bubble's padding and icon
      return inside.filter(function (b) {
        var r = b.getBoundingClientRect();
        return x >= r.left - edge && x <= r.right + edge && y >= r.top - edge && y <= r.bottom + edge;
      }).sort(function (a, b) { return away(a, y) - away(b, y); })[0] || null;
    }
    return null;
  }
  function away(el, y) { var r = el.getBoundingClientRect(); return Math.abs((r.top + r.bottom) / 2 - y); }
  function allBubbles() {
    var found = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue.length < 200 && PLACEHOLDER.test(node.nodeValue) && found.indexOf(node.parentElement) < 0) found.push(node.parentElement);
    }
    return found;
  }
  inr.onNodes(function (roots) {
    if (inr.route !== 'thread') return;
    roots.forEach(function (root) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (node.nodeValue.length < 200 && PLACEHOLDER.test(node.nodeValue) && node.parentElement) {
          node.parentElement.style.textDecoration = 'underline';
          node.parentElement.setAttribute('data-inr-photo', '');
        }
      }
    });
  });

  // `fromEnd`: which one it is, counting back from the newest, which is the
  // order the thread data comes in.
  inr.onClick(function (event, target) {
    if (inr.route !== 'thread' || target.closest('#inr-viewer, input, textarea, [contenteditable="true"]')) return false;
    var bubble = bubbleAt(target, event.clientX, event.clientY);
    if (!bubble) return false;
    var all = allBubbles();
    openPhoto(threadID(), all.length - 1 - all.indexOf(bubble), bubble);
    return true;
  });

  function page(id, cursor) {
    return inr.get('/api/v1/direct_v2/threads/' + encodeURIComponent(id) + '/?visual_message_return_type=all&direction=older&limit=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')).then(function (json) {
      return (json && json.thread) || null;
    });
  }
  // The id in the address isn't always the one the data is filed under.
  var realID = {};
  function chatPartner() {
    var links = document.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      var r = links[i].getBoundingClientRect();
      var m = r.height && r.bottom <= 140 && /^\/([\w.]+)\/$/.exec(links[i].getAttribute('href'));
      if (m && inr.routeOf('/' + m[1] + '/') === 'other') return m[1];
    }
    return null;
  }
  function findThread(id) {
    return page(realID[id] || id).then(function (thread) {
      if (thread) return { id: realID[id] || id, thread: thread };
      return inr.get('/api/v1/direct_v2/inbox/?visual_message_return_type=unseen&thread_message_limit=1&persistentBadging=true&limit=40').then(function (json) {
        var threads = (json && json.inbox && json.inbox.threads) || [];
        var partner = chatPartner();
        var match = threads.filter(function (t) { return String(t.thread_v2_id) === id || String(t.thread_id) === id; })[0] ||
          (partner && threads.filter(function (t) { return t.users && t.users.length === 1 && t.users[0].username === partner; })[0]);
        if (!match || !match.thread_id) return null;
        realID[id] = String(match.thread_id);
        return page(realID[id]).then(function (t) { return t ? { id: realID[id], thread: t } : null; });
      });
    });
  }
  function mediaOf(item) {
    var boxes = [item.visual_media, item.raven_media, item.media];
    for (var i = 0; i < boxes.length; i++) {
      var m = boxes[i] && (boxes[i].media || boxes[i]);
      if (m && (m.image_versions2 || m.video_versions)) return m;
    }
    return null;
  }
  function isPhoto(item) { return /raven|visual/.test(item.item_type || '') || !!item.visual_media || !!item.raven_media; }

  var busy = false;
  function openPhoto(id, fromEnd, bubble) {
    if (busy || !id) return;
    busy = true;
    bubble.style.opacity = '.5';
    var me = inr.userID(), photos = [], users = [], pages = 0;
    findThread(id).then(function collect(found) {
      if (!found) return null;
      users = users.concat(found.thread.users || []);
      (found.thread.items || []).forEach(function (item) { if (isPhoto(item) && String(item.user_id || '') !== me) photos.push(item); });
      if (photos.length > fromEnd || !found.thread.has_older || !found.thread.oldest_cursor || ++pages > 3) return true;
      return page(found.id, found.thread.oldest_cursor).then(function (t) { return t ? collect({ id: found.id, thread: t }) : true; });
    }).then(function (ok) {
      busy = false;
      bubble.style.opacity = '';
      if (!ok) { inr.toast("Couldn't open this chat's photos (" + (inr.lastFailure || 'not found') + ').', 5000); return; }
      var item = photos[fromEnd];
      if (!item) { inr.toast('This photo is too far back, or no longer available.', 4000); return; }
      var media = mediaOf(item);
      if (!media) { inr.toast('This photo has expired or was already viewed.', 4000); return; }
      var from = users.filter(function (u) { return String(u.pk || u.pk_id) === String(item.user_id); })[0] || {};
      inr.showMedia(media, { username: from.username || 'Photo', pic: from.profile_pic_url || '' }, function () { bubble.style.opacity = '.55'; });
    }).catch(function (error) {
      busy = false;
      bubble.style.opacity = '';
      inr.log('photo: ' + (error && error.message));
      inr.toast("Couldn't load this photo.");
    });
  }

  // ---- Notes row ----------------------------------------------------------
  // Scrolls away with the chats rather than staying pinned above them.
  var notes = null, folds = false, folded = false;
  var NOTE = new Set(['Your note', 'Leave a note', 'Leave a note...']);
  inr.onNodes(function (roots) {
    if (inr.route !== 'inbox' || (notes && notes.isConnected)) return;
    inr.findLabels(roots, NOTE, function (label) {
      if (notes && notes.isConnected) return;
      var row = null;
      for (var node = label, i = 0; i < 10 && node && node !== document.body; i++, node = node.parentElement) {
        var r = node.getBoundingClientRect();
        if (r.width >= innerWidth * 0.9 && r.height > 0 && r.height <= 320) { row = node; break; }
      }
      if (!row) return;
      for (var up = row, j = 0; j < 6 && up && up !== document.body; j++, up = up.parentElement) {
        if (getComputedStyle(up).position === 'sticky' && up.getBoundingClientRect().height <= 320) {
          up.style.setProperty('position', 'relative', 'important');
          up.style.setProperty('top', '0', 'important'); // else the pinned offset pushes it over the first chat
          notes = row; folds = false;
          return;
        }
      }
      // The list scrolls by itself underneath: fold the row, along with the
      // arrows laid over it, but never the search box.
      var height = row.getBoundingClientRect().height;
      while (row.parentElement && row.parentElement !== document.body && !row.parentElement.querySelector('input, header, nav') &&
             row.parentElement.getBoundingClientRect().height <= height + 40) row = row.parentElement;
      notes = row; folds = true; folded = false;
      row.style.setProperty('max-height', height + 40 + 'px', 'important');
      // The row scrolls sideways: only clip it when nothing does already.
      if (getComputedStyle(row).overflowY === 'visible') row.style.setProperty('overflow', 'hidden', 'important');
      row.style.setProperty('transition', 'max-height .2s ease, opacity .2s ease', 'important');
      row.setAttribute('data-inr-notes', height + 40);
    });
  });
  document.addEventListener('scroll', function (event) {
    if (!notes || !folds || inr.route !== 'inbox') return;
    var box = event.target === document ? null : event.target;
    if (box && box.contains(notes)) return;
    var y = box ? box.scrollTop : scrollY;
    var fold = folded ? y > 4 : y > 40; // apart, so it can't flicker at the edge
    if (fold === folded) return;
    folded = fold;
    notes.style.setProperty('max-height', fold ? '0px' : notes.getAttribute('data-inr-notes') + 'px', 'important');
    notes.style.setProperty('opacity', fold ? '0' : '1', 'important');
    notes.style.setProperty('pointer-events', fold ? 'none' : 'auto', 'important');
  }, { capture: true, passive: true });
})();
