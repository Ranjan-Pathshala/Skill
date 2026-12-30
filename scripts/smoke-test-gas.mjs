#!/usr/bin/env node
/**
 * RP Skill | Ranjan Pathshala — Live Google Apps Script Smoke Probe
 *
 * Checks GAS_URL / VITE_GAS_URL health across public GET endpoints without mutating state.
 * Exits 0 cleanly if GAS_URL is omitted so offline CI environments stay green.
 */

const baseUrl = String(process.env.GAS_URL || process.env.VITE_GAS_URL || '').trim();

if (!baseUrl) {
  console.log('[smoke-test-gas] GAS_URL not set; skipping live network probe (offline pass).');
  process.exit(0);
}

const checks = [
  { action: 'ping', validate: (d) => Boolean(d && (d.success === true || d.ok === true || d.status)) },
  { action: 'getBooks', validate: (d) => Boolean(d && d.success === true && Array.isArray(d.books)) },
  { action: 'getDispatchPauseNotice', validate: (d) => Boolean(d && d.success === true && 'active' in d) },
];

async function run() {
  let failed = 0;
  for (const c of checks) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    const url = `${baseUrl}${sep}action=${encodeURIComponent(c.action)}`;
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12000) });
      const data = await res.json();
      if (res.ok && c.validate(data)) {
        console.log(`[smoke-test-gas] PASS ${c.action} (${res.status})`);
      } else {
        console.error(`[smoke-test-gas] FAIL ${c.action}:`, JSON.stringify(data).slice(0, 200));
        failed++;
      }
    } catch (err) {
      console.error(`[smoke-test-gas] ERROR ${c.action}:`, err instanceof Error ? err.message : String(err));
      failed++;
    }
  }
  if (failed > 0) process.exit(1);
}

run();
