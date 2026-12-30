(function () {
  try {
    var clearAndReload = function (isManual) {
      var fired = false;
      var go = function () {
        if (fired) return;
        fired = true;
        window.location.reload();
      };
      try {
        if (isManual) {
          sessionStorage.removeItem('rp_entry_recover_once');
          sessionStorage.removeItem('rp_preload_reload_once');
        }
      } catch (_rf) {}
      var finalizeCleanup = function () {
        var tasks = [];
        try {
          if ('caches' in window && typeof caches.keys === 'function') {
            tasks.push(
              caches.keys().then(function (ks) {
                return Promise.all(
                  ks.map(function (k) {
                    return caches.delete(k);
                  })
                );
              })
            );
          }
        } catch (_ce) {}
        try {
          if (navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
            tasks.push(
              navigator.serviceWorker.getRegistrations().then(function (regs) {
                return Promise.all(
                  regs.map(function (r) {
                    return r.unregister();
                  })
                );
              })
            );
          }
        } catch (_swe) {}
        if (tasks.length === 0) {
          go();
          return;
        }
        setTimeout(go, 600);
        Promise.all(tasks).then(go, go);
      };
      try {
        finalizeCleanup();
      } catch (_e) {
        go();
      }
    };

    var showRecovery = function (customMsg) {
      var s = document.getElementById('rp-boot-splash');
      if (!s || s.style.display === 'none') return;
      var existing = document.getElementById('rp-boot-recovery-box');
      if (existing) {
        existing.style.display = 'block';
        if (customMsg && !existing.dataset.rpMsgSet) {
          var firstNode = existing.firstChild;
          if (firstNode && firstNode.nodeType === 3) {
            firstNode.textContent = customMsg;
            existing.dataset.rpMsgSet = '1';
          }
        }
        var exBtn = document.getElementById('rp-boot-recover-btn');
        if (exBtn && !exBtn.dataset.rpBound) {
          exBtn.dataset.rpBound = '1';
          exBtn.addEventListener('click', function () {
            clearAndReload(true);
          });
        }
        return;
      }
      var isDark = false;
      try {
        isDark =
          document.documentElement.getAttribute('data-theme') === 'dark' ||
          (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      } catch (_dm) {}
      var b = document.createElement('div');
      b.id = 'rp-boot-recovery-box';
      b.style.cssText = isDark
        ? 'margin-top:12px;max-width:340px;padding:12px 14px;border-radius:10px;border:1px solid #334155;background:rgba(15,23,42,0.96);color:#f1f5f9;font-size:12.5px;line-height:1.45;'
        : 'margin-top:12px;max-width:340px;padding:12px 14px;border-radius:10px;border:1px solid #cbd5e1;background:rgba(255,255,255,0.96);color:#0f172a;font-size:12.5px;line-height:1.45;';
      var msg = document.createElement('span');
      msg.textContent = customMsg || 'Taking longer than usual to load. Check your internet connection or refresh the cache.';
      var br = document.createElement('br');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'rp-boot-recover-btn';
      btn.textContent = 'Reload & Clear Cache';
      btn.style.cssText =
        'margin-top:9px;padding:7px 14px;border-radius:8px;border:none;background:#2563eb;color:#fff;font-weight:700;cursor:pointer;';
      btn.addEventListener('click', function () {
        clearAndReload(true);
      });
      b.appendChild(msg);
      b.appendChild(br);
      b.appendChild(btn);
      s.appendChild(b);
    };

    var isBootSplashActive = function () {
      var s = document.getElementById('rp-boot-splash');
      return Boolean(s && s.style.display !== 'none');
    };

    window.addEventListener(
      'error',
      function (ev) {
        try {
          var t = ev && ev.target;
          if (t && (t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
            var u = String(t.src || t.href || '');
            if (!/(?:^|\/)assets\/.+\.(?:js|css)(?:\?|$)/i.test(u)) return;
            if (!sessionStorage.getItem('rp_entry_recover_once')) {
              sessionStorage.setItem('rp_entry_recover_once', '1');
              clearAndReload();
            } else {
              showRecovery();
            }
            return;
          }
          if (isBootSplashActive() && ev && ev.message) {
            var msgLow = String(ev.message).toLowerCase();
            if (msgLow.indexOf('resizeobserver') === -1 && msgLow !== 'script error.') {
              showRecovery('A startup error stopped the page from finishing. Reload to clear cached files safely.');
            }
          }
        } catch (_e2) {}
      },
      true
    );

    window.addEventListener('unhandledrejection', function (ev) {
      try {
        if (!isBootSplashActive()) return;
        var reason = ev && ev.reason;
        var msg = typeof reason === 'string' ? reason : String((reason && reason.message) || '');
        if (/abort|resizeobserver|websocket/i.test(msg)) return;
        showRecovery('Startup hit an unexpected error. Reload to clear cached files safely.');
      } catch (_e3) {}
    });

    window.addEventListener('load', function () {
      setTimeout(function () {
        try {
          if (!isBootSplashActive()) {
            sessionStorage.removeItem('rp_entry_recover_once');
          }
        } catch (_clErr) {}
      }, 3000);
    }, { once: true });

    setTimeout(showRecovery, 10000);
  } catch (_e) {}
})();
