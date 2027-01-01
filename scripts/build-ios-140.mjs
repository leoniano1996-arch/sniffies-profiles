import fs from 'fs';
import path from 'path';

const root = process.env.SNF_ROOT || '/workspace/sniffies-publish/sniffies-profiles';
const dir = path.join(root, 'android/app/src/main/assets/scripts');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const VERSION = '1.4.0';
const RAW = 'https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js';

function patchLocations(code) {
  const edits = [
    // iOS: sin override de GPS local (era una función del WebView de Android). Se conserva la
    // captura de la geolocalización real para «Volver a mi ubicación real» y para guardar la ubicación actual.
    ["  installGeo();\n", "  installGeo();\n  state.override = false; // iOS: override GPS local no disponible\n"],
    ["    lab.appendChild(document.createTextNode('Usar como mi ubicación (override GPS local)'));\n    card.appendChild(lab);\n",
     "    lab.appendChild(document.createTextNode('Usar como mi ubicación (override GPS local)'));\n    // iOS: se omite el interruptor de override GPS local.\n"],
    // Búsqueda: en Android la hace el puente nativo (Nominatim). En Safari se consulta Nominatim directamente.
    ["    try { if (SNF.bridge && SNF.bridge.geocode) raw = SNF.bridge.geocode(q); } catch (e) {}\n    var rows = [];\n    try { rows = JSON.parse(raw) || []; } catch (e) {}\n    box.innerHTML = '';\n",
     "    try { if (SNF.bridge && SNF.bridge.geocode) raw = SNF.bridge.geocode(q); } catch (e) {}\n    if (!(SNF.bridge && SNF.bridge.geocode)) {\n      return fetch('https://nominatim.openstreetmap.org/search?format=json&limit=5&q=' + encodeURIComponent(q), { headers: { 'Accept': 'application/json' } })\n        .then(function (r) { return r.ok ? r.text() : '[]'; })\n        .catch(function () { return '[]'; })\n        .then(function (t) { renderSearch(t, box); });\n    }\n    renderSearch(raw, box);\n  }\n\n  function renderSearch(raw, box) {\n    var rows = [];\n    try { rows = JSON.parse(raw) || []; } catch (e) {}\n    box.innerHTML = '';\n"],
  ];
  for (const [a, b] of edits) {
    const n = code.split(a).length - 1;
    if (n !== 1) throw new Error('locations patch mismatch (' + n + '): ' + a.slice(0, 60));
    code = code.replace(a, b);
  }
  return code;
}

const parts = manifest.scripts.filter(s => s.enabled !== false && s.id !== 'unified-inbox').sort((a, b) => a.order - b.order).map(s => {
  let code = fs.readFileSync(path.join(dir, s.file), 'utf8');
  if (s.id === 'locations') code = patchLocations(code);
  return { id: s.id, name: s.name, code, when: 'start' };
});
const importedManifest = JSON.parse(fs.readFileSync(path.join(dir, 'imported/manifest.json'), 'utf8'));
for (const s of importedManifest.scripts) {
  if (!s.enabled || /full-suite/.test(s.file)) continue;
  const code = fs.readFileSync(path.join(dir, 'imported', s.file), 'utf8');
  const ra = (code.match(/^\s*\/\/\s*@run-at\s+(\S+)/m) || [])[1] || 'document-idle';
  const when = ra === 'document-start' ? 'start' : (ra === 'document-end' || ra === 'document-body') ? 'end' : 'idle';
  parts.push({ id: s.id, name: s.id === 'import-native-spacing' ? 'Tweaks (Native Spacing, MIT)' : 'Detector de medios (MIT)', code, when, imported: true });
}

let out = `// ==UserScript==
// @name         Sniffies Profiles iOS
// @namespace    snf.local
// @version      ${VERSION}
// @description  Versión para iPhone (Safari + Userscripts) con las funciones de Sniffies Profiles ${VERSION} para Android. El panel se abre tocando el logotipo de Sniffies.
// @author       leoniano1996-arch
// @license      GPL-3.0
// @homepageURL  https://github.com/leoniano1996-arch/sniffies-profiles
// @match        https://sniffies.com/*
// @match        https://*.sniffies.com/*
// @run-at       document-start
// @grant        none
// @noframes
// @updateURL    ${RAW}
// @downloadURL  ${RAW}
// ==/UserScript==
// Generado desde android/app/src/main/assets/scripts (Android ${VERSION}) con adaptaciones para iOS.
// Incluye Native Spacing Tweaks y Detector de Mídia (MIT). No incluye Sniffies Full Suite.
(function () {
  'use strict';
  if (window.top !== window.self) return;
  if (window.__SNF_IOS_BUNDLE__) return;
  window.__SNF_IOS_BUNDLE__ = '${VERSION}';
  window.__SNF_BUNDLE__ = true;
  window.__snfScripts = window.__snfScripts || {};
  window.__snfScriptErrors = window.__snfScriptErrors || {};
`;

for (const s of parts) {
  const summary = (s.code.match(/^\s*\/\/\s*@summary\s+(.+)$/m) || [])[1] || '';
  out += `
// ----- ${s.name} -----${summary ? '\n// ' + summary : ''}
(function () {
  var id = ${JSON.stringify(s.id)};
  function run() {
    if (window.__snfScripts[id]) return;
    try {
      var gm = {
        get: function (k, d) { try { var v = localStorage.getItem('snf.gm.' + id + ':' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
        set: function (k, v) { try { localStorage.setItem('snf.gm.' + id + ':' + k, JSON.stringify(v)); } catch (e) {} },
        del: function (k) { try { localStorage.removeItem('snf.gm.' + id + ':' + k); } catch (e) {} },
        addStyle: function (css) { var el = document.createElement('style'); el.textContent = css; (document.head || document.documentElement).appendChild(el); return el; }
      };
      var fn = new Function('unsafeWindow', 'GM_getValue', 'GM_setValue', 'GM_deleteValue', 'GM_addStyle', 'GM_info', 'fetch', ${JSON.stringify(s.code)});
      window.__snfScripts[id] = ${JSON.stringify(VERSION)};
      fn(window, gm.get, gm.set, gm.del, gm.addStyle, { scriptHandler: 'Userscripts', version: ${JSON.stringify(VERSION)} }, function () { if (window.SNF && SNF.api && SNF.api.safeMode && SNF.api.safeMode()) return Promise.reject(new Error('Safe mode')); return window.fetch.apply(window, arguments); });
      delete window.__snfScriptErrors[id];
    } catch (e) {
      window.__snfScriptErrors[id] = String(e && e.message || e);
      try { console.error('[Sniffies iOS] ' + ${JSON.stringify(s.name)}, e); } catch (_) {}
    }
  }
  function start() {
    if (${JSON.stringify(s.when)} === 'start') return run();
    var ev = ${JSON.stringify(s.when)} === 'end' ? 'DOMContentLoaded' : 'load';
    var ready = ${JSON.stringify(s.when)} === 'end' ? document.readyState !== 'loading' : document.readyState === 'complete';
    if (ready && document.body) return run();
    if (ready) return document.addEventListener('DOMContentLoaded', run);
    (ev === 'load' ? window : document).addEventListener(ev, function () {
      if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
    });
  }
  try { start(); } catch (e) { window.__snfScriptErrors[id] = String(e && e.message || e); }
})();
`;
}
out += '})();\n';

for (const dest of process.argv.slice(2)) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out);
  console.log(dest, out.length);
}
console.log(parts.map(p => p.id + '@' + p.when).join(', '));

