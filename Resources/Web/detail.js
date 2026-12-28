// Pages opened on top of a tab (a post, a profile, activity), and the
// profile tab.
(function () {
  'use strict';
  var inr = window.__inr;
  if (!inr || inr.role !== 'detail') return;
  // Instagram's back arrow: back a page, or close when this is the first.
  inr.onClick(function (event, target) {
    var button = target.closest('[role="button"], button, a, svg');
    if (!button || target.closest('[role="dialog"]')) return false;
    if (!(button.matches('svg[aria-label="Back"]') || button.querySelector('svg[aria-label="Back"]'))) return false;
    if (button.getBoundingClientRect().top > 80) return false; // a carousel's arrow
    inr.post('back');
    return true;
  });
})();
