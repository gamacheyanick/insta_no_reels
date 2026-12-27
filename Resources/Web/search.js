// Search tab: Instagram's search page, straight into its "focused" state.
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr || inr.role !== 'search') return;

  function cancelButton() {
    var all = document.querySelectorAll('button, [role="button"], a');
    for (var i = 0; i < all.length; i++) if (all[i].textContent.trim() === 'Cancel') return all[i];
    return null;
  }
  // The page opens on a grid of suggestions (hidden by style.css) until the
  // box is focused.
  var tries = 0;
  function focusSearch() {
    if (inr.route !== 'search' || tries >= 6 || cancelButton()) return;
    tries++;
    var input = document.querySelector('input[type="search"], input[placeholder*="Search" i], input[aria-label*="Search" i], main input[type="text"]');
    if (input) { input.click(); input.focus(); }
    else {
      var icons = document.querySelectorAll('svg[aria-label="Search"]');
      for (var i = 0; i < icons.length; i++) {
        if (icons[i].closest('nav, [role="navigation"], [data-inr-nav]')) continue;
        inr.clickable(icons[i]).click();
        break;
      }
    }
    setTimeout(focusSearch, 700);
  }
  inr.onRoute(function (route) { tries = 0; if (route === 'search') setTimeout(focusSearch, 50); });
  var started = false;
  inr.onNodes(function () { if (!started && document.querySelector('input, svg[aria-label="Search"]')) { started = true; focusSearch(); } });

  // Cancel would go back to the grid: leave the tab instead.
  inr.onClick(function (event, target) {
    if (inr.route !== 'search') return false;
    var button = target.closest('button, [role="button"], a');
    if (!button || button.textContent.trim() !== 'Cancel') return false;
    var input = document.querySelector('input');
    if (input) input.blur();
    inr.post('tab', { value: 'home' });
    return true;
  });
})();
