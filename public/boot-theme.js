(function () {
  try {
    var pref = '';
    try { pref = localStorage.getItem('rp_theme_pref_v1') || ''; } catch (_p) {}
    if (!pref) {
      try { pref = localStorage.getItem('steno_theme_preference') || localStorage.getItem('steno_theme') || 'light'; } catch (_p2) { pref = 'light'; }
    }
    var isDark = false;
    if (pref === 'auto') {
      isDark = Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    } else if (pref === 'dark') {
      isDark = true;
    }
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    if (isDark) {
      var m = document.getElementById('meta-theme-color');
      if (m) m.setAttribute('content', '#0f172a');
      document.documentElement.style.background = '#0f172a';
      document.documentElement.style.color = '#f8fafc';
    } else {
      document.documentElement.style.background = '#f8fafc';
      document.documentElement.style.color = '#0f172a';
    }
  } catch (_e) {}

  try {
    var activateDeferredLinks = function () {
      var links = document.querySelectorAll('link[data-rp-deferred-style="1"]');
      for (var i = 0; i < links.length; i++) {
        var lnk = links[i];
        if (lnk.media !== 'all') {
          lnk.media = 'all';
        }
      }
    };
    var linksNow = document.querySelectorAll('link[data-rp-deferred-style="1"]');
    for (var j = 0; j < linksNow.length; j++) {
      var deferredLink = linksNow[j];
      if (deferredLink.sheet) {
        deferredLink.media = 'all';
      } else {
        deferredLink.addEventListener('load', function () {
          this.media = 'all';
        }, { once: true });
      }
    }
    if (document.readyState === 'complete') {
      activateDeferredLinks();
    } else {
      window.addEventListener('load', activateDeferredLinks, { once: true });
      setTimeout(activateDeferredLinks, 1000);
    }
  } catch (_e2) {}
})();
