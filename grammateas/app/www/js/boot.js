// Runs before the first paint (a plain script in <head>, not a module), so there is no flash of the
// wrong theme. It lives in its own file so the Content-Security-Policy can forbid inline scripts.
(function () {
  var root = document.documentElement;
  // Anti-clickjacking: the app never runs inside another site's frame (a fake page on top that
  // tricks you into clicking "Delete" or "Back up" without seeing it).
  try {
    if (window.top !== window.self) {
      var sameOrigin = false;
      try { sameOrigin = window.top.location.origin === window.location.origin; } catch (e) { sameOrigin = false; }
      if (!sameOrigin) {
        root.setAttribute('data-framed', 'blocked');
        try { window.top.location = window.location.href; } catch (e) {}
      }
    }
  } catch (e) {}
  // Saved theme.
  try { var t = localStorage.getItem('secretary-theme'); if (t === 'light' || t === 'dark') root.dataset.theme = t; } catch (e) {}
  // Saved Design (template + live options); only known words are accepted.
  try {
    var d = JSON.parse(localStorage.getItem('secretary-design') || 'null') || {};
    var word = function (v, fallback) { return typeof v === 'string' && /^[a-z]{1,20}$/.test(v) ? v : fallback; };
    var r = root.dataset;
    r.template = word(d.template, 'pearl');
    r.motion = d.motion === false ? 'off' : 'on';
    r.numbers = (d.numbers === undefined ? d.motion : d.numbers) === false ? 'off' : 'on';
    r.ambient =d.ambient === false ? 'off' : 'on';
    r.clock = d.clock === false ? 'off' : 'on';
    r.density = word(d.density, 'comfortable');
    r.radius = word(d.radius, 'soft');
    r.layout = word(d.layout, 'left');
    r.width = word(d.width, 'normal');
    r.dash = word(d.dash, 'right');
    r.menu = word(d.menu, 'color');
  } catch (e) {}
})();
