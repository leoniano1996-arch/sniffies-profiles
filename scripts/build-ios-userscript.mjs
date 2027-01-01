import fs from 'fs';
import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const dir = path.join(root, 'android/app/src/main/assets/scripts');
const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const parts = manifest.scripts.sort((a,b)=>a.order-b.order);
let out = `// ==UserScript==\n// @name         Sniffies Profiles ${manifest.version}\n// @namespace    snf.local\n// @version      ${manifest.version}\n// @description  Paquete combinado para iPhone, generado desde assets/scripts. El bloqueo de red de anuncios solo existe en Android.\n// @match        https://sniffies.com/*\n// @match        https://*.sniffies.com/*\n// @match        http://localhost/*\n// @match        http://127.0.0.1/*\n// @run-at       document-start\n// @grant        none\n// ==/UserScript==\nwindow.__SNF_BUNDLE__ = true;\n`;
for (const s of parts) {
  const code = fs.readFileSync(path.join(dir, s.file), 'utf8');
  const summary = (code.match(/^\s*\/\/\s*@summary\s+(.+)$/m) || [])[1] || '';
  out += `\n// ----- ${s.name} -----\n// ${summary}\n`;
  out += `(function(){\nwindow.__snfScripts = window.__snfScripts || {};\nwindow.__snfScriptErrors = window.__snfScriptErrors || {};\nvar id = ${JSON.stringify(s.id)};\ntry {\n  var fn = new Function('fetch', ${JSON.stringify(code)});\n  window.__snfScripts[id] = ${JSON.stringify(manifest.version)};\n  fn(function(){ if(window.SNF&&SNF.api&&SNF.api.safeMode&&SNF.api.safeMode()) return Promise.reject(new Error('Safe mode')); return window.fetch.apply(window,arguments); });\n} catch (e) {\n  window.__snfScriptErrors[id] = String(e && e.message || e);\n  try { console.error('[SnfProfiles] ' + ${JSON.stringify(s.name)}, e); } catch (_) {}\n}\n})();\n`;
}
const dest = process.argv[2] || path.join(root, 'ios/Sniffies.user.js');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out);
console.log(dest, out.length);
