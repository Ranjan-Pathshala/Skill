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
      try {
        if ('caches' in window) {
          setTimeout(go, 400);
          caches
            .keys()
            .then(function (ks) {
              return Promise.all(
                ks.map(function (k) {
                  return caches.delete(k);
                })
              );
            })
            .then(go, go);
        } else {
          go();
        }
      } catch (_e) {
        go();
      }
    };

    var showRecovery = function () {
      var s = document.getElementById('rp-boot-splash');
      if (!s || s.style.display === 'none') return;
      var existing = document.getElementById('rp-boot-recovery-box');
      if (existing) {
        existing.style.display = 'block';
        var exBtn = document.getElementById('rp-boot-recover-btn');
        if (exBtn && !exBtn.dataset.rpBound) {
          exBtn.dataset.rpBound = '1';
          exBtn.addEventListener('click', function () {
            clearAndReload(true);
          });
        }
        return;
      }
      var b = document.createElement('div');
      b.id = 'rp-boot-recovery-box';
      b.style.cssText =
        'margin-top:12px;max-width:340px;padding:12px 14px;border-radius:10px;border:1px solid #cbd5e1;background:rgba(255,255,255,0.94);color:#0f172a;font-size:12.5px;line-height:1.45;';
      var msg = document.createElement('span');
      msg.textContent = 'Taking longer than usual to load. Check your internet connection or refresh the cache.';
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

    window.addEventListener(
      'error',
      function (ev) {
        try {
          var t = ev && ev.target;
          if (!t || (t.tagName !== 'SCRIPT' && t.tagName !== 'LINK')) return;
          var u = String(t.src || t.href || '');
          if (!/(?:^|\/)assets\/.+\.(?:js|css)(?:\?|$)/i.test(u)) return;
          if (!sessionStorage.getItem('rp_entry_recover_once')) {
            sessionStorage.setItem('rp_entry_recover_once', '1');
            clearAndReload();
          } else {
            showRecovery();
          }
        } catch (_e2) {}
      },
      true
    );

    setTimeout(showRecovery, 10000);
  } catch (_e) {}
})();
