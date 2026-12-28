#!/usr/bin/env node
/**
 * Pre-Deploy Readiness Check for GitHub Pages Frontend + Google Apps Script Backend.
 * Run: node scripts/verify-deploy-readiness.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];
const warnings = [];

function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) errors.push(`${label}${detail ? ` (${detail})` : ''}`);
}

function readText(rel) {
  const full = path.join(ROOT, rel);
  return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
}

// 1. vite.config.ts relative base for GitHub Pages
const viteCfg = readText('vite.config.ts');
check('GitHub Pages relative base in vite.config.ts', /base:\s*['"]\.\/['"]/.test(viteCfg));

// 2. Matching BACKEND_SCHEMA_VERSION between frontend & Code.gs
const codeGs = readText('backend/Code.gs');
const apiCore = readText('src/features/apiAndCore.js');
const gasVer = (codeGs.match(/var BACKEND_SCHEMA_VERSION\s*=\s*['"]([^'"]+)['"]/) || [])[1] || '';
const feVer = (apiCore.match(/export const EXPECTED_BACKEND_SCHEMA_VERSION\s*=\s*['"]([^'"]+)['"]/) || [])[1] || '';
check('BACKEND_SCHEMA_VERSION matches frontend & Code.gs', Boolean(gasVer && feVer && gasVer === feVer), `GAS=${gasVer} FE=${feVer}`);

// 3. Ensure deleted remnants stay deleted
const adminHtml = readText('src/templates/views/admin.html');
check('No stale Mobile Verification reminder label', !/Bulk Email &amp; Mobile Verification Reminders/i.test(adminHtml));
check('Periodic student emails UI present', adminHtml.includes('id="admin-alerts-periodic-reports-card"'));
check('Email Queue status UI present', adminHtml.includes('id="admin-email-queue-status-box"'));
check('Sheet Health Monitor UI present', adminHtml.includes('id="as-sheet-health-card"'));
check('Public social share banner present', fs.existsSync(path.join(ROOT, 'public/og-banner.jpg')));

// 4. Verify Code.gs has required actions
for (const action of [
  'getPeriodicEmailSettings',
  'savePeriodicEmailSettings',
  'queuePeriodicStudentReports',
  'processEmailQueueBatch',
  'getEmailQueueStatus',
  'getSheetHealthStats',
  'checkMediaLinksHealth',
  'saveShiftHandoverNote',
  'getShiftHandoverNotes',
  'bulkSaveBookOrderTracking',
]) {
  check(`Code.gs registers action: ${action}`, codeGs.includes(`'${action}'`) && codeGs.includes(`case '${action}':`));
}

// 4b. Verify GitHub Actions workflow uses Node.js 24 native actions & dynamic schema ping
const deployYml = readText('.github/workflows/deploy-pages.yml');
if (deployYml) {
  const hasDeprecatedNode20Action = /actions\/(?:checkout@v[1-4]|setup-node@v[1-4]|configure-pages@v[1-5]|upload-pages-artifact@v[1-4]|deploy-pages@v[1-4])\b/.test(deployYml);
  check('GitHub Actions workflow avoids Node.js 20 deprecated action tags', !hasDeprecatedNode20Action);
  check('GitHub Actions ping reads EXPECTED_BACKEND_SCHEMA_VERSION dynamically', deployYml.includes('EXPECTED_BACKEND_SCHEMA_VERSION') && !deployYml.includes('schema-clean-v3'));
  check('GitHub Actions ping passes URL via env instead of direct shell interpolation', !/\$\{\{\s*vars\.VITE_APPS_SCRIPT_URL\s*\}\}\?action=ping/.test(deployYml));
  check('GitHub Actions upload-pages-artifact@v5 includes hidden files (.nojekyll)', !deployYml.includes('upload-pages-artifact@v5') || /include-hidden-files:\s*true/.test(deployYml));
}

// 5. Warn if env VITE_APPS_SCRIPT_URL differs from DEFAULT_APPS_SCRIPT_URL in src/core/config.ts
const configTs = readText('src/core/config.ts');
const defaultGasUrl = (configTs.match(/DEFAULT_APPS_SCRIPT_URL\s*=\s*['"]([^'"]+)['"]/) || [])[1] || '';
const envGasUrl = String(process.env.VITE_APPS_SCRIPT_URL || '').trim();
if (envGasUrl && defaultGasUrl && envGasUrl !== defaultGasUrl) {
  warnings.push(`VITE_APPS_SCRIPT_URL env (${envGasUrl}) differs from DEFAULT_APPS_SCRIPT_URL (${defaultGasUrl}). Verify your host points to the intended deployment.`);
}

// 5b. Permanent Acorn AST zero-undeclared-identifier scan for backend/Code.gs
try {
  const acorn = await import('acorn');
  const ast = acorn.parse(codeGs, { ecmaVersion: 2020, sourceType: 'script', locations: true });
  const globals = new Set([
    'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'Math', 'JSON', 'RegExp',
    'Error', 'TypeError', 'RangeError', 'SyntaxError', 'parseInt', 'parseFloat', 'isNaN',
    'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
    'escape', 'unescape', 'arguments', 'NaN', 'Infinity', 'undefined', 'globalThis',
    'Map', 'Set', 'Promise', 'Uint8Array', 'ArrayBuffer', 'Symbol', 'Function',
    'Utilities', 'SpreadsheetApp', 'CacheService', 'LockService', 'PropertiesService',
    'MailApp', 'DriveApp', 'UrlFetchApp', 'HtmlService', 'ContentService', 'ScriptApp',
    'Session', 'Logger', 'console', 'Drive', 'GmailApp', 'CalendarApp', 'DocsServiceApp',
    'Charts', 'Maps', 'LanguageApp', 'XmlService', 'MimeType', 'Jdbc', 'FormApp',
    'SlidesApp', 'DocumentApp', 'GroupsApp', 'AdminDirectory', 'ContactsApp',
    'CardService', 'Browser', 'ScriptProperties', 'UserProperties', 'Docs', 'eval',
  ]);
  for (const s of ast.body) {
    if (s.type === 'FunctionDeclaration' && s.id?.name) globals.add(s.id.name);
    if (s.type === 'VariableDeclaration') {
      for (const d of s.declarations || []) {
        if (d.id?.type === 'Identifier' && d.id.name) globals.add(d.id.name);
      }
    }
  }
  const collectHoisted = (node, scope) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const d of node.declarations || []) {
        if (d.id?.type === 'Identifier' && d.id.name) scope.add(d.id.name);
      }
    }
    if (node.type === 'FunctionDeclaration') {
      if (node.id?.name) scope.add(node.id.name);
      return;
    }
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return;
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => collectHoisted(c, scope));
      else if (v && typeof v === 'object' && v.type) collectHoisted(v, scope);
    }
  };
  const undefs = [];
  const walk = (node, scopes, fnName) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const s = new Set();
      if (node.id?.type === 'Identifier' && node.id.name) s.add(node.id.name);
      for (const p of node.params || []) {
        if (p.type === 'Identifier' && p.name) s.add(p.name);
        else if (p.type === 'AssignmentPattern' && p.left?.type === 'Identifier' && p.left.name) s.add(p.left.name);
      }
      collectHoisted(node.body, s);
      walk(node.body, [...scopes, s], node.id?.name || fnName);
      return;
    }
    if (node.type === 'BlockStatement') {
      const bs = new Set();
      for (const st of node.body || []) {
        if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
          for (const d of st.declarations || []) {
            if (d.id?.type === 'Identifier' && d.id.name) bs.add(d.id.name);
          }
        }
      }
      const nextScopes = bs.size ? [...scopes, bs] : scopes;
      (node.body || []).forEach((st) => walk(st, nextScopes, fnName));
      return;
    }
    if (node.type === 'CatchClause') {
      const cs = new Set();
      if (node.param?.type === 'Identifier' && node.param.name) cs.add(node.param.name);
      walk(node.body, [...scopes, cs], fnName);
      return;
    }
    if (node.type === 'MemberExpression') {
      walk(node.object, scopes, fnName);
      if (node.computed) walk(node.property, scopes, fnName);
      return;
    }
    if (node.type === 'Property') {
      if (node.computed) walk(node.key, scopes, fnName);
      walk(node.value, scopes, fnName);
      return;
    }
    if (node.type === 'VariableDeclarator') {
      if (node.init) walk(node.init, scopes, fnName);
      return;
    }
    if (node.type === 'LabeledStatement') {
      walk(node.body, scopes, fnName);
      return;
    }
    if (node.type === 'BreakStatement' || node.type === 'ContinueStatement') return;
    if (node.type === 'Identifier') {
      const name = String(node.name || '');
      if (!scopes.some((sc) => sc.has(name))) {
        const line = node.loc?.start?.line ?? 0;
        undefs.push(`${line}: [${fnName}] ${name}`);
      }
      return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => walk(c, scopes, fnName));
      else if (v && typeof v === 'object' && v.type) walk(v, scopes, fnName);
    }
  };
  walk(ast, [globals], '<top>');
  check('backend/Code.gs AST zero undeclared identifiers', undefs.length === 0, undefs.length ? undefs.slice(0, 5).join(', ') : `${ast.body.length} top-level declarations checked`);
} catch (astErr) {
  check('backend/Code.gs AST parse check', false, astErr?.message || String(astErr));
}

// 6. Optional live ping check via GAS_URL env var
const gasUrl = process.env.GAS_URL || '';
if (gasUrl) {
  try {
    const res = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'getPublicStats' }),
    });
    const data = await res.json();
    const liveVer = data?.backendSchemaVersion || '';
    check('Live GAS endpoint responds & matches schema version', liveVer === feVer, `live=${liveVer}`);
  } catch (err) {
    check('Live GAS endpoint reachable', false, err.message);
  }
} else {
  warnings.push('Tip: Set GAS_URL=<your-exec-url> to run a live Apps Script schema ping.');
}

if (warnings.length) console.log('\nWarnings:\n' + warnings.map((w) => `  - ${w}`).join('\n'));
if (errors.length) {
  console.error(`\n${errors.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll deploy-readiness checks passed.');
