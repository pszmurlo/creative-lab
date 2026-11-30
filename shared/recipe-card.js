(function () {
  'use strict';
  window.RecipeCard = {
    mount: function (dir) {
      var host = document.getElementById('recipe-card');
      if (!host) return;
      var items = Array.isArray(window.CATALOG) ? window.CATALOG : [];
      var entry = items.filter(function (x) { return x.dir === dir; })[0];
      if (!entry) { host.hidden = true; return; }
      var r = entry.recipe || {}, rows = [];
      [['Piece', entry.name], ['Paper', r.paper], ['Materials', r.materials], ['Settings', r.settings], ['Notes', r.notes]]
        .forEach(function (pair) {
          if (pair[1]) rows.push('<dt>' + pair[0] + '</dt><dd>' + String(pair[1]).replace(/[&<>"]/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
          }) + '</dd>');
        });
      host.innerHTML = '<h2>Print recipe · ' + String(entry.name).replace(/[&<>"]/g, '') + '</h2><dl>' + rows.join('') +
        '</dl><div class="scale">50 mm scale check — print at 100%<span class="bar"></span></div>';
    }
  };
})();
