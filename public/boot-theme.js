(function () {
  try {
    var isDark = localStorage.getItem('steno_theme') === 'dark';
    if (isDark) {
      document.documentElement.setAttribute('data-theme', 'dark');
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
      linksNow[j].addEventListener('load', function () {
        this.media = 'all';
      });
    }
    if (document.readyState === 'complete') {
      activateDeferredLinks();
    } else {
      window.addEventListener('load', activateDeferredLinks, { once: true });
      setTimeout(activateDeferredLinks, 2500);
    }
  } catch (_e2) {}
})();
