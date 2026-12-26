import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.resolve(ROOT, rel), 'utf8');

describe('GitHub Pages hosting & anti-freeze hardening', () => {
  it('online-only hosting removes offline service worker and cleans legacy caches via unregister + build-id check', () => {
    assert.equal(fs.existsSync(path.resolve(ROOT, 'public/sw.js')), false);
    const viteCfg = read('vite.config.ts');
    const apiAndCore = read('src/features/apiAndCore.js');
    assert.match(viteCfg, /rp-build-id/);
    assert.match(apiAndCore, /getRegistrations/);
    assert.match(apiAndCore, /unregister/);
  });

  it('manifest.json uses relative ./ paths for GitHub Pages subpath hosting', () => {
    const manifest = JSON.parse(read('public/manifest.json')) as {
      id?: string;
      start_url?: string;
      scope?: string;
      icons?: Array<{ src: string }>;
      shortcuts?: Array<{ url: string; icons?: Array<{ src: string }> }>;
    };
    assert.equal(manifest.id, './');
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.scope, './');
    for (const icon of manifest.icons || []) {
      assert.ok(icon.src.startsWith('./'), `icon src must be relative: ${icon.src}`);
    }
    for (const sc of manifest.shortcuts || []) {
      assert.ok(sc.url.startsWith('./'), `shortcut url must be relative: ${sc.url}`);
      for (const ic of sc.icons || []) {
        assert.ok(ic.src.startsWith('./'), `shortcut icon src must be relative: ${ic.src}`);
      }
    }
  });

  it('boot-recovery.js clears one-shot reload guards on manual retry click', () => {
    const bootRecovery = read('public/boot-recovery.js');
    assert.match(bootRecovery, /if\s*\(isManual\)/);
    assert.match(bootRecovery, /sessionStorage\.removeItem\('rp_entry_recover_once'\)/);
    assert.match(bootRecovery, /sessionStorage\.removeItem\('rp_preload_reload_once'\)/);
    assert.match(bootRecovery, /clearAndReload\(true\)/);
  });

  it('global crash recovery releases stuck submit overlay, exam submit buttons, and orphan locks', () => {
    const mainTs = read('src/main.ts');
    assert.match(mainTs, /getElementById\('rp-test-submit-progress-overlay'\)/);
    assert.match(mainTs, /'cbt-bottom-submit-test-btn'/);
    assert.match(mainTs, /'cbt-palette-submit-btn'/);
    assert.match(mainTs, /'test-submit-btn'/);
    assert.match(mainTs, /classList\.remove\('immersive-fullscreen-lock',\s*'cbt-exam-fullscreen-lock'\)/);
    assert.match(mainTs, /classList\.remove\('rp-scroll-locked',\s*'rp-modal-scroll-locked'\)/);
  });

  it('mountShell.ts rewrites all static-host logo proxy references with replaceAll', () => {
    const mountShell = read('src/templates/mountShell.ts');
    assert.match(mountShell, /effectiveShellHtml\.replaceAll\(/);
  });

  it('all remaining /api/* calls in feature modules are guarded against static hosts and dead Express routes are removed', () => {
    const apiAndCore = read('src/features/apiAndCore.js');
    const weakVault = read('src/features/weakVaultAndPlanner.js');
    const media = read('src/features/mediaAndDictation.js');
    const admin = read('src/features/adminPanel.js');

    assert.match(apiAndCore, /if\s*\(isKnownStaticHost\(\)\)/);
    assert.match(apiAndCore, /window\._rpGasProxyUnavailable\s*\|\|\s*isKnownStaticHost\(\)/);
    assert.doesNotMatch(weakVault, /\/api\/weekly-error-trend/);
    assert.doesNotMatch(media, /\/api\/live-test-reminders|\/api\/proctoring-heartbeat/);
    assert.doesNotMatch(admin, /\/api\/proctoring-heartbeat/);
  });

  it('backend caches Drive vault folder IDs, deduplicates Drive upload helpers, blocks dangerous MIME types, and batches test-submit preloads', () => {
    const codeGs = read('backend/Code.gs');
    assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
    assert.match(codeGs, /RP_DRIVE_FOLDER_ROOT/);
    assert.match(codeGs, /RP_DRIVE_SUB_/);
    assert.match(codeGs, /getOrCreateDriveMediaSubfolder\('RP_Skill_Large_Payloads'\)/);
    assert.match(codeGs, /function isDangerousUploadMime_\(/);
    assert.match(codeGs, /function uploadBase64AssetToDrive_\(/);
    assert.match(codeGs, /'image\/svg\+xml'/);
    assert.match(codeGs, /'text\/html'/);
    assert.match(codeGs, /preloadCachedSheetsBatch_\(preloadHistSheets\)/);
  });

  it('admin panel stops wasted proctoring polls, deduplicates uploaded material pools, and skips inactive tab re-renders', () => {
    const admin = read('src/features/adminPanel.js');
    const apiAndCore = read('src/features/apiAndCore.js');
    const coreModals = read('src/templates/modals/core-modals.html');
    const cbtHtml = read('src/templates/views/cbttest.html');

    assert.doesNotMatch(admin, /stopAdminProctoringAutoPoll|refreshAdminLiveProctoringMonitor/);
    assert.match(admin, /const targetPools = new Set\(\);/);
    assert.doesNotMatch(admin, /\['pdf', 'audio', 'typingtest', 'cbttest', 'pitman', 'word', 'video'\]\.forEach/);
    assert.doesNotMatch(admin, /const editPools = \[/);
    assert.doesNotMatch(apiAndCore, /onclick="document\.getElementById\('rp-pwa-install-guide-modal'\)/);
    assert.doesNotMatch(coreModals, /id="embedded-modal-img"[^>]*onerror=/);
    assert.doesNotMatch(cbtHtml, /id="cbt-ssc-header-avatar-img"[^>]*onerror=/);
    assert.doesNotMatch(cbtHtml, /id="cbt-candidate-avatar-img"[^>]*onerror=/);
  });

  it('provides .nojekyll, admin mount retry fallback, shell-cache clearing reload, SW reload throttle, offline fast-fail, and static-host video fallback', () => {
    assert.equal(fs.existsSync(path.resolve(ROOT, 'public/.nojekyll')), true, 'public/.nojekyll must exist for GitHub Pages asset serving');

    const mountShell = read('src/templates/mountShell.ts');
    assert.match(mountShell, /function renderAdminMountErrorFallback\(/);
    assert.match(mountShell, /rp-retry-admin-mount-btn/);
    assert.match(mountShell, /rp-admin-fallback-dash-btn/);
    assert.doesNotMatch(mountShell, /rp-retry-admin-mount-btn[^>]*\bonclick=/i);

    const mainTs = read('src/main.ts');
    assert.match(mainTs, /const reloadClearingShellCacheOnce = \(\) =>/);
    assert.match(mainTs, /k\.endsWith\('-shell'\)/);

    const apiAndCore = read('src/features/apiAndCore.js');
    assert.match(apiAndCore, /rp-build-id/);
    assert.match(apiAndCore, /const isBrowserOffline = typeof navigator !== 'undefined' && navigator\.onLine === false;/);
    assert.match(apiAndCore, /hasVisibleView/);

    const media = read('src/features/mediaAndDictation.js');
    assert.match(media, /unwrapProxyAndNormalizeDownloadUrl/);
    assert.match(media, /rpStaticFallbackTried/);
    assert.doesNotMatch(media, /id="ref-html5-video-player"[^>]*onerror=/i);
  });
});
