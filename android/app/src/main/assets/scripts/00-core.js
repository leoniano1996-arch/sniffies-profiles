// ==UserScript==
// @name         Núcleo
// @summary      Base común: API SNF, almacenamiento, puente, detección de filas y del mapa, panel desde el logo.
// @description  Carga primero. Crea window.SNF para los demás scripts: almacenamiento (SNF.storage), ajustes compartidos, detección de filas de chat (SNF.onRow), captura del mapa (SNF.onMap), secciones del panel (SNF.addPanelItem / SNF.addPanelSection), pila de hojas para el botón Atrás, reubicación de botones flotantes al panel del logo y snfDiag(). El panel se abre solo desde el logo de Sniffies. Necesita document-start para enganchar el mapa antes de que se cree. Clave: snf.settings.v1.
// @version      1.4.7
// ==/UserScript==
(function () {
  'use strict';
  if (window.SNF && window.SNF.version) return;

  var VERSION = '1.4.7';
  var HOST = location.hostname;
  var LOCAL = HOST === 'localhost' || HOST === '127.0.0.1';
  var REMOTE = /(^|\.)sniffies\.com$/.test(HOST);
  if (!REMOTE && !LOCAL) return;

  window.__SNF__ = true;
  window.__snfConsole = window.__snfConsole || [];
  try {
    var _err = console.error;
    console.error = function () {
      try { window.__snfConsole.push([].map.call(arguments, String).join(' ')); if (window.__snfConsole.length > 200) window.__snfConsole.shift(); } catch (e) {}
      return _err.apply(console, arguments);
    };
    window.addEventListener('error', function (ev) {
      try {
        var msg = String(ev.message || ev.error || 'error');
        window.__snfConsole.push(msg);
        if (window.SnfBridge && typeof window.SnfBridge.reportScriptError === 'function') {
          window.SnfBridge.reportScriptError('window', msg);
        }
      } catch (e) {}
    });
  } catch (e) {}
  try { if (document.documentElement) document.documentElement.dataset.snfReady = VERSION; } catch (e) {}

  var B = window.SnfBridge || null;
  var SESSION = (B && B.sessionId) ? String(B.sessionId()) : 'local';
  var K_SET = 'snf.settings.v1';

  var storageListeners = [];

  function read(key, fallback) {
    try { if (B) { var s = B.get(key); if (s) return JSON.parse(s); } } catch (e) {}
    try { var v = localStorage.getItem(key); if (v) return JSON.parse(v); } catch (e) {}
    return fallback;
  }
  function write(key, value) {
    var s = JSON.stringify(value);
    try { localStorage.setItem(key, s); } catch (e) {}
    try { if (B) B.put(key, s); } catch (e) {}
    storageListeners.forEach(function (cb) { try { cb(key, value); } catch (e) {} });
  }

  var settings = read(K_SET, {}) || {};
  try {
    if (B && typeof B.isDiagnosticMode === 'function') {
      settings.diagnostic = !!B.isDiagnosticMode();
    }
  } catch (e) {}

  var ROW = 'chat-list-vertical-item tr.chatholder-row-item,tr.chatholder-row-item,.chatholder-row-item,' +
    '.chat-list-item,[class*="chat-item"],[data-testid*="chat-item" i]';
  var ROW_HOST = 'chat-list-vertical-item';
  var AD_ROW = '[data-testid="sniffiesChatRow"],[data-chromatic="ignore"],.ad-list-row-item,' +
    'app-chat-list-ad,app-chat-list-ad-runtime,app-advertising-zone-chat-list-banner,[data-testid="groupMessagePreview"]';
  var PREVIEW_SEL = '[data-testid="msgConversationPreview"],[data-testid="chatListMsgPreview"],.content-preview';

  var UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
  var OID = /^[0-9a-f]{24}$/i;

  function clamp(n, min, max) { return n < min ? min : (n > max ? max : n); }

  function idFromUrl(src) {
    if (!src) return '';
    var segs = String(src).split(/[\/?#]/);
    for (var i = 0; i < segs.length; i++) if (OID.test(segs[i])) return segs[i];
    var u = String(src).match(UUID);
    return u ? u[0] : '';
  }

  function idOf(row) {
    var host = row.closest(ROW_HOST);
    if (host && host.id && host.id.length > 5) return host.id;
    if (row.id && OID.test(row.id)) return row.id;
    var link = row.querySelector('a[href*="/profile/"]');
    if (link) {
      var m = (link.getAttribute('href') || '').match(/\/profile\/([^/?#]+)/);
      if (m) return m[1];
    }
    var img = row.querySelector('img[src]');
    if (img) {
      var fromImg = idFromUrl(img.getAttribute('src'));
      if (fromImg) return fromImg;
    }
    var bgs = row.querySelectorAll('.avatar-img,[style*="background"]');
    for (var b = 0; b < bgs.length; b++) {
      var bg = bgs[b].style.backgroundImage || '';
      if (!bg && window.getComputedStyle) bg = getComputedStyle(bgs[b]).backgroundImage || '';
      if (bg.indexOf('default-avatar') > -1) continue;
      var fromBg = idFromUrl(bg);
      if (fromBg) return fromBg;
    }
    for (var a of row.attributes) {
      if (/^data-.*(id|uid)$/i.test(a.name) && a.value && a.value.length > 5) return a.value;
    }
    var inner = row.querySelector('[id]');
    if (inner && OID.test(inner.id)) return inner.id;
    return '';
  }

  function nameOf(row) {
    var id = (row && row.dataset && row.dataset.snfId) || (row ? idOf(row) : '');
    if (id && window.SNF && SNF.api && typeof SNF.api.lookupName === 'function') {
      var fromApi = SNF.api.lookupName(id);
      if (fromApi) return fromApi.slice(0, 40);
    }
    if (row && row.querySelectorAll) {
      var cands = row.querySelectorAll('[data-testid="cruiserNameLabel"],[data-testid="profileName"],[class*="name" i],[class*="title" i],strong,b');
      for (var i = 0; i < cands.length; i++) {
        var el = cands[i];
        if (el.closest && el.closest(PREVIEW_SEL)) continue;
        if (el.matches && el.matches(PREVIEW_SEL)) continue;
        var t = (el.textContent || '').trim().replace(/\s+/g, ' ');
        if (t && t.length <= 60) return t.slice(0, 40);
      }
    }
    return id ? ('Perfil ' + id.slice(-4)) : 'Perfil';
  }

  function isHiddenByApp(el) {
    if (!el || !el.classList) return false;
    return el.classList.contains('snf-hidden') ||
      el.classList.contains('snf-hide-chatted') ||
      el.classList.contains('snf-hide-out') ||
      el.classList.contains('snf-hide-search') ||
      el.classList.contains('snf-hide-black');
  }

  function isChatRow(el) {
    if (!el || el.closest('.maplibregl-marker')) return false;
    if (el.closest(AD_ROW) || el.querySelector('[data-testid="ad-signifier"]')) return false;
    if (el.closest('#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-hub-sheet,#snf-fav-sheet,#snf-loc-sheet')) return false;
    var unit = el.closest(ROW_HOST) || el;
    var hiddenApp = isHiddenByApp(el) || isHiddenByApp(unit) || el.classList.contains('snf-row') || !!el.dataset.snfId;
    if (!hiddenApp && el.offsetParent === null && !(el.getClientRects && el.getClientRects().length)) return false;
    if (el.closest(ROW_HOST)) return true;
    return !!el.querySelector('img,[class*="avatar"],app-avatar,app-chat-avatar-container');
  }

  function chatRows() {
    var seen = [];
    [].forEach.call(document.querySelectorAll(ROW), function (el) {
      if (el.querySelector && el.querySelector('tr.chatholder-row-item')) return;
      if (seen.indexOf(el) < 0 && isChatRow(el)) seen.push(el);
    });
    return seen;
  }

  function unitOf(row) { return row.closest(ROW_HOST) || row; }
  function listOf(row) {
    var host = row.closest(ROW_HOST);
    return host ? host.parentElement : row.parentElement;
  }

  // --- mapa: captura robusta -------------------------------------------------
  var maps = [];
  var strategies = {};
  var mapListeners = [];
  var lviews = [];
  var lviewById = {};
  var webglCanvases = [];

  function isMap(o) {
    if (!o || (typeof o !== 'object' && typeof o !== 'function')) return false;
    try {
      return typeof o.setMaxZoom === 'function' && typeof o.setMinZoom === 'function' &&
        typeof o.getZoom === 'function' && typeof o.getCanvas === 'function' &&
        typeof o.getMaxZoom === 'function';
    } catch (e) { return false; }
  }

  function noteStrategy(name) { strategies[name] = (strategies[name] || 0) + 1; }

  function pruneDeadMaps() {
    maps = maps.filter(function (m) {
      try {
        var c = m.getCanvas && m.getCanvas();
        return !c || c.isConnected !== false;
      } catch (e) { return false; }
    });
  }

  function registerMap(map, strategy) {
    if (!isMap(map)) return false;
    pruneDeadMaps();
    if (maps.indexOf(map) >= 0) {
      if (strategy && !map.__snfStrategy) map.__snfStrategy = strategy;
      return false;
    }
    try {
      map.__snfOrigMax = map.getMaxZoom();
      map.__snfOrigMin = map.getMinZoom();
    } catch (e) {}
    map.__snfStrategy = strategy || 'desconocida';
    maps.push(map);
    noteStrategy(map.__snfStrategy);
    patchMapMethods(map);
    bindKeep(map);
    mapListeners.forEach(function (cb) { try { cb(map); } catch (e) { console.error('[SNF] onMap', e); } });
    tickSoon();
    updateZoomStateSafe();
    return true;
  }

  function patchMapMethods(map) {
    if (map.__snfPatched) return;
    map.__snfPatched = true;
    ['setMaxZoom', 'setMinZoom'].forEach(function (name) {
      try {
        var orig = map[name];
        if (typeof orig !== 'function' || orig.__snf) return;
        var wrapped = function (v) {
          var unlock = settings.zoom !== false;
          if (unlock && name === 'setMaxZoom' && typeof v === 'number' && v < 24) v = 24;
          if (unlock && name === 'setMinZoom' && typeof v === 'number' && v > 0) v = 0;
          return orig.call(this, v);
        };
        wrapped.__snf = true;
        map[name] = wrapped;
      } catch (e) {}
    });
  }

  function bindKeep(map) {
    if (!map.on || map.__snfKeep) return;
    map.__snfKeep = true;
    var re = function () { applyZoom(); };
    try { map.on('zoomend', re); map.on('moveend', re); map.on('load', re); } catch (e) {}
  }

  function applyZoom() {
    pruneDeadMaps();
    maps.forEach(function (map) {
      try {
        if (settings.zoom !== false) {
          if (map.getMaxZoom() < 24) map.setMaxZoom(24);
          if (map.getMinZoom() > 0) map.setMinZoom(0);
        } else {
          var max = map.__snfOrigMax;
          var min = map.__snfOrigMin;
          if (typeof max === 'number' && map.getMaxZoom() !== max) map.setMaxZoom(max);
          if (typeof min === 'number' && map.getMinZoom() !== min) map.setMinZoom(min);
        }
      } catch (e) {}
    });
    updateZoomStateSafe();
  }

  function updateZoomStateSafe() {
    try { if (SNF && SNF._zoomState) SNF._zoomState(); } catch (e) {}
  }

  function scanValue(root, strategy, depth, seen, budget) {
    if (!root || depth > 6 || budget.n > 4000) return;
    if (typeof root !== 'object') return;
    if (seen.indexOf(root) >= 0) return;
    seen.push(root);
    budget.n++;
    if (isMap(root)) { registerMap(root, strategy); return; }
    var keys;
    try { keys = Object.keys(root); } catch (e) { return; }
    if (keys.length > 80 && !Array.isArray(root)) keys = keys.slice(0, 80);
    for (var i = 0; i < keys.length; i++) {
      var v;
      try { v = root[keys[i]]; } catch (e) { continue; }
      if (!v || typeof v !== 'object') continue;
      if (v === window || v === document) continue;
      if (v.nodeType) continue;
      scanValue(v, strategy, depth + 1, seen, budget);
    }
  }

  function scanAngular(strategy) {
    var budget = { n: 0 };
    var seen = [];
    for (var i = 0; i < lviews.length; i++) {
      var lv = lviews[i];
      try { if (lv && typeof lv.deref === 'function') lv = lv.deref(); } catch (e) {}
      if (!lv) continue;
      scanValue(lv, strategy || 'registro-angular', 0, seen, budget);
    }
    var nodes = document.querySelectorAll('.maplibregl-map, mgl-map, .maplibregl-canvas');
    for (var n = 0; n < nodes.length; n++) {
      var el = nodes[n];
      var ctx = el.__ngContext__;
      if (typeof ctx === 'number' && lviewById[ctx]) scanValue(lviewById[ctx], 'contexto-angular', 0, seen, budget);
      else if (ctx && typeof ctx === 'object') scanValue(ctx, 'contexto-angular', 0, seen, budget);
      var p = el.parentElement;
      if (p) {
        var pc = p.__ngContext__;
        if (typeof pc === 'number' && lviewById[pc]) scanValue(lviewById[pc], 'contexto-angular', 0, seen, budget);
        else if (pc && typeof pc === 'object') scanValue(pc, 'contexto-angular', 0, seen, budget);
      }
    }
  }

  function rememberLView(id, value) {
    if (!value || typeof value !== 'object') return;
    if (!Array.isArray(value)) return;
    if (lviews.length > 800) {
      lviews.shift();
      var keys = Object.keys(lviewById);
      if (keys.length > 800) delete lviewById[keys[0]];
    }
    lviews.push(value);
    if (typeof id === 'number' || typeof id === 'string') lviewById[id] = value;
  }

  function hookMapSet() {
    try {
      var orig = Map.prototype.set;
      if (orig.__snf) return;
      var wrapped = function (k, v) {
        try {
          if (!maps.length && Array.isArray(v) && v.length > 8) rememberLView(k, v);
        } catch (e) {}
        return orig.call(this, k, v);
      };
      wrapped.__snf = true;
      Map.prototype.set = wrapped;
      noteStrategy('hook-map-set');
    } catch (e) {}
  }

  function hookGlobal(name) {
    try {
      var desc = Object.getOwnPropertyDescriptor(window, name);
      if (desc && desc.configurable === false) return;
      if (desc && desc.set && desc.set.__snf) return;
      var real = desc && 'value' in desc ? desc.value : undefined;
      Object.defineProperty(window, name, {
        configurable: true,
        get: function () { return real; },
        set: function (value) {
          real = value;
          try { patchNamespace(value, 'global-' + name); } catch (e) {}
        }
      });
      if (real) patchNamespace(real, 'global-' + name);
    } catch (e) {}
  }

  function patchNamespace(ns, strategy) {
    if (!ns) return;
    var OriginalMap = ns.Map;
    if (typeof OriginalMap !== 'function' || OriginalMap.__snf) return;
    var Patched = function () {
      var map = Reflect.construct(OriginalMap, arguments, new.target || OriginalMap);
      try { registerMap(map, strategy); } catch (e) {}
      return map;
    };
    Patched.prototype = OriginalMap.prototype;
    try { Object.setPrototypeOf(Patched, OriginalMap); } catch (e) {}
    OriginalMap.__snf = true;
    Patched.__snf = true;
    try { ns.Map = Patched; } catch (e) {}
  }

  function hookChunks() {
    ['webpackChunk', 'webpackChunkng', 'webpackJsonp'].forEach(function (name) {
      try {
        var cur = window[name];
        if (Array.isArray(cur)) wrapChunkArray(cur, name);
        var desc = Object.getOwnPropertyDescriptor(window, name);
        if (desc && desc.configurable === false) return;
        Object.defineProperty(window, name, {
          configurable: true,
          get: function () { return cur; },
          set: function (v) { cur = v; if (Array.isArray(v)) wrapChunkArray(v, name); }
        });
      } catch (e) {}
    });
  }

  function wrapChunkArray(arr, name) {
    if (!arr || arr.__snf) return;
    arr.__snf = true;
    var orig = arr.push;
    arr.push = function () {
      var r = orig.apply(this, arguments);
      try { if (!maps.length) scanAngular('chunk-' + name); } catch (e) {}
      return r;
    };
  }

  function hookCanvas() {
    try {
      var orig = HTMLCanvasElement.prototype.getContext;
      if (orig.__snf) return;
      var wrapped = function (type) {
        var ctx = orig.apply(this, arguments);
        try {
          if (ctx && /webgl/i.test(String(type || ''))) {
            if (webglCanvases.indexOf(this) < 0) webglCanvases.push(this);
            if (!maps.length) setTimeout(function () { scanAngular('canvas-webgl'); scanDomProps('canvas-webgl'); }, 0);
          }
        } catch (e) {}
        return ctx;
      };
      wrapped.__snf = true;
      HTMLCanvasElement.prototype.getContext = wrapped;
    } catch (e) {}
  }

  function scanDomProps(strategy) {
    var els = document.querySelectorAll('.maplibregl-map, mgl-map, .maplibregl-canvas, .maplibregl-canvas-container, .maplibregl-marker');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      var names = [];
      try { names = Object.getOwnPropertyNames(el); } catch (e) {}
      for (var j = 0; j < names.length; j++) {
        var v;
        try { v = el[names[j]]; } catch (e) { continue; }
        if (isMap(v)) registerMap(v, strategy || 'propiedad-dom');
        else if (v && typeof v === 'object' && isMap(v._map)) registerMap(v._map, strategy || 'propiedad-dom');
      }
    }
  }

  function hookFunctionCalls() {
    try {
      ['call', 'apply'].forEach(function (name) {
        var orig = Function.prototype[name];
        if (orig.__snf) return;
        var wrapped = function () {
          try { if (!maps.length && isMap(this)) registerMap(this, 'function-' + name); } catch (e) {}
          return Reflect.apply(orig, this, arguments);
        };
        wrapped.__snf = true;
        Function.prototype[name] = wrapped;
      });
    } catch (e) {}
  }

  function retryMaps() {
    pruneDeadMaps();
    try { if (window.maplibregl) patchNamespace(window.maplibregl, 'global-maplibregl'); } catch (e) {}
    try { if (window.mapboxgl) patchNamespace(window.mapboxgl, 'global-mapboxgl'); } catch (e) {}
    scanAngular('registro-angular');
    scanDomProps('propiedad-dom');
    applyZoom();
    updateZoomStateSafe();
    return maps.length;
  }

  function hookInstanceProps() {
    ['_canvasContainer', '_listeners', '_canvas'].forEach(function (prop) {
      try {
        if (Object.getOwnPropertyDescriptor(Object.prototype, prop)) return;
        Object.defineProperty(Object.prototype, prop, {
          configurable: true,
          enumerable: false,
          set: function (v) {
            Object.defineProperty(this, prop, { value: v, writable: true, configurable: true, enumerable: true });
            try {
              if (isMap(this)) registerMap(this, 'propiedad-' + prop);
              else if (this && isMap(this.map)) registerMap(this.map, 'estilo-map');
              else if (this && isMap(this._map)) registerMap(this._map, 'handler-map');
            } catch (e) {}
          },
          get: function () { return undefined; }
        });
      } catch (e) {}
    });
  }
  if (settings.diagnostic !== true) {
    hookInstanceProps();
    hookMapSet();
    hookGlobal('maplibregl');
    hookGlobal('mapboxgl');
    hookChunks();
    hookCanvas();
    hookFunctionCalls();
  }

  // --- panel, hojas y ciclo --------------------------------------------------
  var tickers = [];
  var rowListeners = [];
  var modDefs = {};
  var disabledMods = {};
  var panelOpen = false;
  var panelItems = [];
  var topItems = [];
  var sections = [];
  var sheetStack = [];

  function registerSheet(id, closeFn) {
    unregisterSheet(id);
    sheetStack.push({ id: id, close: closeFn });
  }
  function unregisterSheet(id) {
    sheetStack = sheetStack.filter(function (s) { return s.id !== id; });
  }

  function closeTop() {
    if (sheetStack.length) {
      var top = sheetStack[sheetStack.length - 1];
      try {
        var keepOpen = top.close && top.close();
        if (keepOpen !== true) unregisterSheet(top.id);
      } catch (e) { unregisterSheet(top.id); }
      return '1';
    }
    var twHost = document.getElementById('snf-native-spacing-host');
    if (twHost && twHost.dataset.snfOpen === '1') {
      hideTweaksHost(twHost);
      return '1';
    }
    if (panelOpen) {
      panelToggle(false);
      return '1';
    }
    return '0';
  }
  window.__SNF_CLOSE_TOP__ = closeTop;

  var SNF = {
    version: VERSION,
    bridge: B,
    session: SESSION,
    storage: {
      get: function (key, fallback) { return read(key, fallback); },
      set: function (key, value) { write(key, value); }
    },
    onStorage: function (cb) { if (typeof cb === 'function') storageListeners.push(cb); },
    settings: {
      get: function (k, fallback) { return settings[k] === undefined ? fallback : settings[k]; },
      set: function (k, v) { settings[k] = v; write(K_SET, settings); SNF.refresh(); },
      all: function () { return settings; }
    },
    onRow: function (cb) { if (typeof cb === 'function') { cb.__snfMod = window.__snfCurrentMod || null; rowListeners.push(cb); } },
    onMap: function (cb) {
      if (typeof cb !== 'function') return;
      mapListeners.push(cb);
      maps.forEach(function (m) { try { cb(m); } catch (e) {} });
    },
    onTick: function (cb) { if (typeof cb === 'function') { cb.__snfMod = window.__snfCurrentMod || null; tickers.push(cb); } },
    module: function (id, def) {
      if (!id || !def) return;
      modDefs[id] = def;
      if (disabledMods[id] && typeof def.stop === 'function') {
        try { def.stop(); } catch (e) {}
      }
    },
    isDisabled: function (id) { return !!disabledMods[id]; },
    setEnabled: function (id, on) {
      if (!id || id === 'core') return true;
      if (!on) {
        disabledMods[id] = true;
        var def = modDefs[id];
        if (def && typeof def.stop === 'function') {
          try { def.stop(); } catch (e) {}
        }
        try {
          document.querySelectorAll('style[data-snf-mod="' + id + '"], [data-snf-mod-el="' + id + '"]').forEach(function (el) { el.remove(); });
        } catch (e) {}
        if (def && typeof def.stop === 'function') { SNF.refresh(); return true; }
        var hasTagged = tickers.some(function (x) { return x.__snfMod === id; }) || rowListeners.some(function (x) { return x.__snfMod === id; });
        if (hasTagged) { SNF.refresh(); return true; }
        return false;
      } else {
        delete disabledMods[id];
        var def2 = modDefs[id];
        if (def2 && typeof def2.start === 'function') {
          try { def2.start(); } catch (e) {}
          SNF.refresh();
          return true;
        }
        if (window.__snfScripts && window.__snfScripts[id]) {
          SNF.refresh();
          return true;
        }
        return false;
      }
    },
    addPanelItem: function (label, fn, opts) {
      var key = (opts && opts.id) || label;
      var list = (opts && opts.top) ? topItems : panelItems;
      for (var i = 0; i < list.length; i++) {
        if (list[i].key === key) { list[i].fn = fn; list[i].label = label; return; }
      }
      list.push({ key: key, label: label, fn: fn, accent: !!(opts && opts.accent) });
      renderPanelItems();
    },
    addPanelSection: function (title) {
      var box = document.createElement('div');
      box.className = 'snf-section';
      if (title) {
        var h = document.createElement('h4');
        h.textContent = title;
        box.appendChild(h);
      }
      sections.push(box);
      var host = document.getElementById('snf-sections');
      if (host) host.appendChild(box);
      return box;
    },
    addPanelToggle: function (key, label, defaultOn) {
      if (settings[key] === undefined) settings[key] = !!defaultOn;
      var lab = document.createElement('label');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.dataset.k = key;
      input.checked = !!settings[key];
      input.onchange = function () {
        settings[key] = input.checked;
        write(K_SET, settings);
        SNF.refresh();
      };
      lab.appendChild(input);
      lab.appendChild(document.createTextNode(label));
      return lab;
    },
    diagnostic: function () { return settings.diagnostic === true; },
    openPanel: function (open) { panelToggle(open); },
    registerSheet: registerSheet,
    unregisterSheet: unregisterSheet,
    maps: function () { pruneDeadMaps(); return maps.slice(); },
    retryMaps: retryMaps,
    applyZoom: applyZoom,
    mapStrategies: function () {
      var out = {};
      maps.forEach(function (m) { var s = m.__snfStrategy || '?'; out[s] = (out[s] || 0) + 1; });
      return out;
    },
    chatRows: chatRows,
    idOf: idOf,
    nameOf: nameOf,
    unitOf: unitOf,
    listOf: listOf,
    idFromUrl: idFromUrl,
    isChatRow: isChatRow,
    clamp: clamp,
    toast: function (msg) { try { if (B && B.toast) B.toast(msg); } catch (e) {} },
    refresh: function () { tickSoon(); },
    lviewCount: function () { return lviews.length; }
  };
  window.SNF = SNF;

  // --- Idioma / Language (es/en) -------------------------------------------
  var LANG_KEY = 'snf.lang.v1';
  var EN = {
    'Cerrar': 'Close',
    'Menú de Sniffies': 'Sniffies menu',
    'Detectar medios': 'Detect media',
    'snfDiag() en consola': 'snfDiag() in console',
    'Fijados': 'Pinned',
    'Nada fijado. Toca ☆ en un chat.': 'Nothing pinned. Tap ☆ on a chat.',
    'Fijar chats': 'Pin chats',
    'Anuncios': 'Ads',
    'Quitar publicidad': 'Remove ads',
    'Anuncios: modo agresivo': 'Ads: aggressive mode',
    'Anuncios: modo suave': 'Ads: gentle mode',
    '☆ Favorito': '☆ Favorite',
    '★ Quitar de favoritos': '★ Remove favorite',
    'Desactiva todos los scripts, estilos y bloqueos nativos (solo deja el panel) y recarga la página.': 'Disables all scripts, styles and native blocking (keeps only this panel) and reloads the page.',
    'Plus': 'Plus',
    'Ocultar avisos de Plus': 'Hide Plus prompts',
    'Mapa': 'Map',
    'Desbloquear zoom': 'Unlock zoom',
    'reintentar zoom': 'retry zoom',
    'zoom: desactivado': 'zoom: off',
    'zoom: sin enganchar': 'zoom: not attached',
    'Aún sin mapa: abre el mapa o recarga': 'No map yet: open the map or reload',
    'Chateados': 'Chatted',
    'Ocultar chateados': 'Hide chatted',
    'Filtro': 'Filter',
    'Filtro de texto': 'Text filter',
    'ocultar si contiene…': 'hide if contains…',
    'Ocultar si contiene…': 'Hide if contains…',
    'resaltar si contiene…': 'highlight if contains…',
    'Lista negra': 'Blacklist',
    'Vista': 'View',
    'Modo compacto': 'Compact mode',
    'Favoritos': 'Favorites',
    '♥ Favoritos': '♥ Favorites',
    '♡ Favoritos': '♡ Favorites',
    '♥ En favoritos': '♥ In favorites',
    'Sin favoritos. Toca ♡ en un perfil.': 'No favorites. Tap ♡ on a profile.',
    'Reemplazar Plus por Favoritos': 'Replace Plus with Favorites',
    'Añadido a favoritos': 'Added to favorites',
    'Quitado de favoritos': 'Removed from favorites',
    'Quitar de favoritos': 'Remove from favorites',
    'Guardar en favoritos': 'Save to favorites',
    'No se pudo leer el perfil': 'Could not read the profile',
    'abrir': 'open',
    'Abrir': 'Open',
    'ir': 'go',
    'n': 'n',
    'Nota': 'Note',
    'Nota para este chat:': 'Note for this chat:',
    'Fijado': 'Pinned',
    'Quitado': 'Unpinned',
    'Perfil oculto': 'Profile hidden',
    'Perfil visible': 'Profile visible',
    'Quitar de fijados': 'Unpin',
    'Fijar arriba (mantén para ocultar)': 'Pin to top (hold to hide)',
    'Fijar chat': 'Pin chat',
    'Fijados copiados': 'Pinned chats copied',
    'Pega el JSON de fijados:': 'Paste the pinned chats JSON:',
    'JSON inválido': 'Invalid JSON',
    'Ajustes restablecidos. Recarga para verlos.': 'Settings reset. Reload to see them.',
    'Idioma': 'Language',
    'Automático': 'Automatic',
    'Español': 'Spanish',
    'Inglés': 'English',
    'Copiar': 'Copy',
    'Pegar': 'Paste',
    'Restaurar': 'Reset',
    'reset': 'reset',
    'copiar': 'copy',
    'pegar': 'paste',
    'Archivo de chats': 'Chat archive',
    'Todavía no hay mensajes archivados.': 'No archived messages yet.',
    'Historial': 'History',
    'Sin perfiles vistos todavía.': 'No profiles viewed yet.',
    'Buscar chats…': 'Search chats…',
    'Filtros de la app': 'App filters',
    'Cercanos': 'Nearby',
    'Tu ubicación': 'Your location',
    'Zona del mapa': 'Map area',
    'Centro del mapa': 'Map center',
    'Buscando perfiles cercanos…': 'Searching nearby profiles…',
    'Consultando ubicación…': 'Checking location…',
    'No se pudo leer el centro del mapa. Mueve el mapa e inténtalo de nuevo.': 'Could not read the map center. Move the map and try again.',
    'No se pudo obtener tu ubicación actual.': 'Could not get your current location.',
    'No se pudo obtener ubicación.': 'Could not get the location.',
    'No se pudieron cargar los perfiles cercanos.': 'Could not load nearby profiles.',
    '● En línea': '● Online',
    'Cargando ficha completa…': 'Loading full profile…',
    'No se pudo cargar la ficha completa. Mostrando resumen.': 'Could not load the full profile. Showing summary.',
    'Ver en el mapa': 'View on map',
    'No se pudo mover el mapa': 'Could not move the map',
    'Abre el mapa primero': 'Open the map first',
    'Abrir en Sniffies': 'Open in Sniffies',
    'Buscar en esta zona del mapa': 'Search this map area',
    '← Volver': '← Back',
    'Actualizar': 'Refresh',
    'Filtrar por nombre, bio o ciudad…': 'Filter by name, bio or city…',
    'Solo en línea': 'Online only',
    'No hay perfiles que coincidan con el filtro.': 'No profiles match the filter.',
    'Bandeja rápida': 'Quick inbox',
    'Cargando bandeja…': 'Loading inbox…',
    'Actualizando…': 'Refreshing…',
    'Solo lectura · no marca mensajes como leídos': 'Read only · does not mark messages as read',
    'Abrir chat de Sniffies': 'Open Sniffies chat',
    'Cargar anteriores': 'Load older',
    'Cargar conversaciones anteriores': 'Load older conversations',
    'Cargando mensajes…': 'Loading messages…',
    'No se pudieron cargar los mensajes.': 'Could not load messages.',
    'Sin mensajes cargados.': 'No messages loaded.',
    'No hay conversaciones para mostrar.': 'No conversations to show.',
    'No se pudo cargar la bandeja.': 'Could not load the inbox.',
    'Inicia sesión en Sniffies.': 'Sign in to Sniffies.',
    'Inicia sesión en Sniffies para ver estos datos.': 'Sign in to Sniffies to see this data.',
    'Sin mensajes': 'No messages',
    '← Bandeja': '← Inbox',
    'Buscar en la bandeja…': 'Search inbox…',
    'Todos': 'All',
    'No leídos': 'Unread',
    '📷 Foto': '📷 Photo',
    'Tiempo de espera agotado (15 s).': 'Timed out (15 s).',
    'Error de red al consultar Sniffies.': 'Network error while contacting Sniffies.',
    'Ubicaciones': 'Locations',
    'Ubicación real': 'Real location',
    'Mi ubicación real': 'My real location',
    'API compartida no disponible': 'Shared API not available',
    'No se pudo cambiar la ubicación por API': 'Could not change the location via API',
    'Ubicación real restaurada': 'Real location restored',
    'Nombre de la ubicación': 'Location name',
    'Ubicación': 'Location',
    'No hay mapa ni GPS': 'No map or GPS',
    'Buscando…': 'Searching…',
    'Sin resultados': 'No results',
    'Renombrar o escribe BORRAR para eliminar:': 'Rename, or type DELETE to remove:',
    'Volviste a tu ubicación real': 'You are back to your real location',
    'Override desactivado (GPS no disponible)': 'Override off (GPS unavailable)',
    'Override desactivado': 'Override off',
    'Todavía no tienes ubicaciones guardadas.': 'You have no saved locations yet.',
    '+ Guardar ubicación actual / centro del mapa': '+ Save current location / map center',
    'Buscar ciudad o dirección…': 'Search city or address…',
    'Buscar ubicación': 'Search location',
    'Usar como mi ubicación (override GPS local)': 'Use as my location (local GPS override)',
    'Cambiar ubicación por API (⚠ riesgo de suspensión de cuenta)': 'Change location via API (⚠ risk of account suspension)',
    '⚠ Aviso: enviar PUT /api/visitor/current/location puede provocar la suspensión de tu cuenta. Máximo 1 cambio cada 60 s y siempre con confirmación previa.': '⚠ Warning: sending PUT /api/visitor/current/location may get your account suspended. At most 1 change every 60 s, always with prior confirmation.',
    'Aplicar centro del mapa por API': 'Apply map center via API',
    'Volver a mi ubicación real': 'Back to my real location',
    'Historial reciente': 'Recent history',
    'Selector de ubicaciones': 'Location picker',
    'No está el menú de opciones de este chat': 'This chat has no options menu',
    'Este chat no muestra la opción de fotos': 'This chat does not show the photo option',
    'Ocultar mi foto': 'Hide my photo',
    'Mostrar mi foto': 'Show my photo',
    'No se encontraron medios en esta página': 'No media found on this page',
    'Perfil': 'Profile'
  };
  var ES_FROM_EN = {
    'Loading zoom override…': 'Cargando ajuste de zoom…',
    'Active Now': 'Activos ahora',
    '5 minutes': '5 minutos',
    '15 minutes': '15 minutos',
    '30 minutes': '30 minutos',
    '1 hour': '1 hora',
    '2 hours': '2 horas',
    '4 hours': '4 horas',
    '8 hours': '8 horas',
    '12 hours': '12 horas',
    '24 hours': '24 horas',
    'Drag to move panel': 'Arrastra para mover el panel',
    'Drag tweaks panel': 'Arrastrar panel de Tweaks',
    'Collapse tweaks': 'Contraer Tweaks',
    'Show profiles active within': 'Mostrar perfiles activos en',
    'Green rings for travel mode': 'Anillos verdes para modo viaje',
    'Purple rings for visiting profiles': 'Anillos morados para perfiles de visita',
    'Center button': 'Centrar botón',
    'Waiting for profile activity data…': 'Esperando datos de actividad de perfiles…',
    'Waiting for the map… Zoom once if the map is already loaded.': 'Esperando el mapa… Haz zoom una vez si el mapa ya está cargado.',
    'Waiting for map movement to finish…': 'Esperando a que termine el movimiento del mapa…',
    'Enable “Allow spacing at any zoom” to refresh here.': 'Activa «Allow spacing at any zoom» para actualizar aquí.',
    'reset': 'Restaurar',
    'Allow spacing at any zoom': 'Permitir espaciado en cualquier zoom',
    'Click to open; drag to reposition': 'Toca para abrir; arrastra para mover',
    'Collapse panel; tweaks keep running': 'Contraer el panel; los ajustes siguen activos',
    'Live profiles always shown. Unknown activity stays visible.': 'Los perfiles en vivo siempre se muestran. La actividad desconocida sigue visible.',
    'Avatar spacing': 'Espaciado de avatares',
    'Manual': 'Manual',
    'Automatic': 'Automático',
    'Automatic at any zoom': 'Automático en cualquier zoom',
    'Green rings indicate travel mode, not simply visiting away from home.': 'Los anillos verdes indican modo viaje, no solo estar de visita fuera de casa.',
    'Purple: more than 50 miles from the recorded home location. Green travel-mode rings take precedence.': 'Morado: a más de 50 millas de la ubicación de casa registrada. Los anillos verdes de modo viaje tienen prioridad.',
    'Spread avatars': 'Separar avatares',
    'Details & position': 'Detalles y posición',
    'Details &amp; position': 'Detalles y posición',
    'Restore the default bottom-center position': 'Restaurar la posición predeterminada abajo al centro',
    'Waiting for the map…': 'Esperando el mapa…',
    'Native spacing and activity adapter ready.': 'Adaptador de espaciado y actividad listo.',
    'Spacing/activity adapter unavailable: service methods changed.': 'Adaptador de espaciado/actividad no disponible: cambiaron los métodos del servicio.',
    'Spacing/activity adapter unavailable: service module not found.': 'Adaptador de espaciado/actividad no disponible: no se encontró el módulo del servicio.',
    'Zoom override could not load. Native-range refresh is still available.': 'No se pudo cargar el ajuste de zoom. La actualización del rango nativo sigue disponible.',
    'Zoom override not ready (possibly blocked by page security). Native-range refresh remains available.': 'El ajuste de zoom no está listo (puede estar bloqueado por la seguridad de la página). La actualización del rango nativo sigue disponible.',
    'Sniffies tweaks': 'Ajustes de Sniffies',
    'All': 'Todos'
  };
  var EN_PATTERNS = [
    [/^(\d+) perfiles \(caché\)$/, '$1 profiles (cached)'],
    [/^(\d+) perfiles encontrados · (.*)$/, function (m) { return m[1] + ' profiles found · ' + trCore(m[2], 'en'); }],
    [/^Cargar más \((\d+) restantes\)$/, 'Load more ($1 left)'],
    [/^Espera (\d+) s antes de otro cambio de ubicación por API$/, 'Wait $1 s before another API location change'],
    [/^Ubicación aplicada por API: (.*)$/, 'Location applied via API: $1'],
    [/^Endpoint no permitido: (.*)$/, 'Endpoint not allowed: $1'],
    [/^Límite temporal de Sniffies\. Espera (\d+) s o usa la interfaz normal\.$/, 'Sniffies temporary limit. Wait $1 s or use the normal interface.'],
    [/^Sniffies limitó la petición \((\d+)\)\. Usa la interfaz normal o reintenta luego\.$/, 'Sniffies limited the request ($1). Use the normal interface or retry later.'],
    [/^Error HTTP (\d+)$/, 'HTTP error $1'],
    [/^zoom: enganchado \((\d+) mapas?(?:\/s)?; (.*?)\)( · máx (\d+))?$/, function (m) { return 'zoom: attached (' + m[1] + ' map' + (m[1] === '1' ? '' : 's') + '; ' + m[2] + ')' + (m[4] ? ' · max ' + m[4] : ''); }],
    [/^● Ubicación activa · (.*)$/, '● Active location · $1'],
    [/^(.*) · mantén pulsado para editar$/, '$1 · hold to edit'],
    [/^¿Restaurar tu ubicación real \((.*)\) en Sniffies vía API\?$/, 'Restore your real location ($1) in Sniffies via API?'],
    [/^⚠ Riesgo de suspensión de cuenta\.\n¿Cambiar tu ubicación en Sniffies a «(.*)» \((.*)\) vía API\?$/, '⚠ Risk of account suspension.\nChange your location in Sniffies to “$1” ($2) via API?'],
    [/^(\d+) conversaci(ón|ones)$/, function (m) { return m[1] + ' conversation' + (m[1] === '1' ? '' : 's'); }],
    [/^Tú: (.*)$/, 'You: $1'],
    [/^Perfil ([0-9a-f]{4})$/i, 'Profile $1'],
    [/^(\d+) años$/, '$1 years']
  ];
  var ES_PATTERNS = [
    [/^Showing (\d+) of (\d+) profiles(.*)$/, function (m) { return 'Mostrando ' + m[1] + ' de ' + m[2] + ' perfiles' + (m[3] || '').replace(/unknown/g, 'desconocidos'); }],
    [/^Automatic refresh (on|off) · requests: (\d+)$/, function (m) { return 'Actualización automática ' + (m[1] === 'on' ? 'activada' : 'desactivada') + ' · peticiones: ' + m[2]; }],
    [/^Tweaks · (.*)$/, function (m) { return 'Tweaks · ' + trCore(m[1], 'es'); }]
  ];

  function trCore(text, lang) {
    if (lang === 'en') {
      if (Object.prototype.hasOwnProperty.call(EN, text)) return EN[text];
      for (var i = 0; i < EN_PATTERNS.length; i++) {
        var p = EN_PATTERNS[i];
        var m = p[0].exec(text);
        if (m) return typeof p[1] === 'function' ? p[1](m) : text.replace(p[0], p[1]);
      }
      return text;
    }
    if (Object.prototype.hasOwnProperty.call(ES_FROM_EN, text)) return ES_FROM_EN[text];
    for (var j = 0; j < ES_PATTERNS.length; j++) {
      var q = ES_PATTERNS[j];
      var mm = q[0].exec(text);
      if (mm) return typeof q[1] === 'function' ? q[1](mm) : text.replace(q[0], q[1]);
    }
    return text;
  }

  function deviceLang() {
    var l = '';
    try { l = String(navigator.language || (navigator.languages && navigator.languages[0]) || ''); } catch (e) {}
    return /^en\b/i.test(l) ? 'en' : 'es';
  }
  function readPref() {
    var v = null;
    try { if (B) { var s = B.get(LANG_KEY); if (s) v = JSON.parse(s); } } catch (e) {}
    if (v == null) { try { var t = localStorage.getItem(LANG_KEY); if (t) v = JSON.parse(t); } catch (e) {} }
    return (v === 'es' || v === 'en' || v === 'auto') ? v : 'auto';
  }
  var langPref = readPref();
  function effectiveLang() { return langPref === 'auto' ? deviceLang() : langPref; }
  var currentLang = effectiveLang();

  function translateString(value, lang) {
    if (value == null) return value;
    var s = String(value);
    var trimmed = s.trim();
    if (!trimmed) return s;
    var out = trCore(trimmed, lang);
    if (out === trimmed && lang === 'en' && trimmed.indexOf('● En línea') >= 0) out = trimmed.replace('● En línea', '● Online');
    if (lang === 'en' && out.indexOf('Centro del mapa') >= 0) out = out.split('Centro del mapa').join('Map center');
    if (out === trimmed) return s;
    var start = s.indexOf(trimmed);
    return s.slice(0, start) + out + s.slice(start + trimmed.length);
  }

  var UI_ROOT = '#snf-panel,#snf-filterbar,#snf-app-filters,[id^="snf-"][id$="-sheet"],.snf-photo-actions,.snf-photo-menu-item,.snf-star,.snf-fav,.snf-profile-fav,button.snf-loc-tab,button.snf-fav-tab,.snf-our-pin,#snf-native-spacing-host,app-chat-list-pinned';
  var textState = typeof WeakMap === 'function' ? new WeakMap() : null;
  var attrState = typeof WeakMap === 'function' ? new WeakMap() : null;
  var ATTRS = ['placeholder', 'title', 'aria-label'];
  var translating = false;

  function inUi(node) {
    var el = node.nodeType === 1 ? node : node.parentElement;
    if (!el || !el.closest) return false;
    if (el.closest(UI_ROOT)) return true;
    var root = el.getRootNode && el.getRootNode();
    if (root && root.host && root.host.closest && root.host.closest('#snf-native-spacing-host')) return true;
    return false;
  }

  function translateTextNode(node) {
    if (node.parentElement && node.parentElement.closest && node.parentElement.closest('[data-snf-user]')) return;
    if (!textState) return;
    var cur = node.nodeValue;
    if (!cur || !cur.trim()) return;
    var st = textState.get(node);
    var src = (st && (cur === st.applied || cur === st.src)) ? st.src : cur;
    var out = currentLang === 'en' ? translateString(src, 'en') : translateString(src, 'es');
    var pe = node.parentElement;
    if (pe && pe.tagName === 'SPAN' && pe.parentElement && pe.parentElement.className === 'snf-nb-stat') {
      var statLabels = {
        age: ['Edad', 'Age'], height: ['Altura', 'Height'], weight: ['Peso', 'Weight'],
        bodyType: ['Complexión', 'Body type'], position: ['Posición', 'Position'],
        ethnicity: ['Etnia', 'Ethnicity'], bodyHair: ['Vello corporal', 'Body hair'],
        tribes: ['Tribus', 'Tribes'], relationship: ['Relación', 'Relationship'],
        relationshipStatus: ['Relación', 'Relationship status'], lookingFor: ['Busca', 'Looking for'],
        hivStatus: ['Estado de VIH', 'HIV status'], lastTested: ['Última prueba', 'Last tested'],
        prep: ['PrEP', 'PrEP'], size: ['Tamaño', 'Size'], cut: ['Circuncisión', 'Circumcision'],
        host: ['Recibe en casa', 'Host'], stats: ['Datos', 'Stats']
      };
      var key = src.trim();
      if (Object.prototype.hasOwnProperty.call(statLabels, key)) out = statLabels[key][currentLang === 'en' ? 1 : 0];
    }
    if (cur !== out) node.nodeValue = out;
    textState.set(node, { src: src, applied: out });
  }

  function translateAttrs(el) {
    if (!attrState || !el.getAttribute) return;
    var st = attrState.get(el) || {};
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute(a)) continue;
      var cur = el.getAttribute(a);
      var prev = st[a];
      var src = (prev && (cur === prev.applied || cur === prev.src)) ? prev.src : cur;
      var out = translateString(src, currentLang);
      if (cur !== out) el.setAttribute(a, out);
      st[a] = { src: src, applied: out };
    }
    attrState.set(el, st);
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      if (inUi(node)) translateTextNode(node);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.nodeType === 1) {
      var tag = node.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE') return;
      if (inUi(node)) translateAttrs(node);
      if (node.shadowRoot) walk(node.shadowRoot);
    }
    var kids = node.childNodes;
    for (var i = 0; i < kids.length; i++) walk(kids[i]);
  }

  function translateDom() {
    if (!document.documentElement || translating) return;
    translating = true;
    try {
      var roots = document.querySelectorAll(UI_ROOT);
      for (var i = 0; i < roots.length; i++) walk(roots[i]);
    } catch (e) {}
    translating = false;
  }

  var langTimer = null;
  function scheduleTranslate() {
    if (langTimer) return;
    langTimer = setTimeout(function () { langTimer = null; translateDom(); }, 30);
  }

  function syncNativeLang() {
    try { if (B && B.setUiLang) B.setUiLang(langPref); } catch (e) {}
  }

  function renderLangSelector() {
    var box = document.getElementById('snf-lang');
    if (!box) {
      var panel = document.getElementById('snf-sections');
      if (!panel) return;
      box = document.createElement('div');
      box.id = 'snf-lang';
      box.className = 'snf-section';
      var h = document.createElement('h4');
      h.textContent = 'Idioma';
      var sel = document.createElement('select');
      sel.id = 'snf-lang-select';
      sel.setAttribute('aria-label', 'Idioma');
      [['auto', 'Automático'], ['es', 'Español'], ['en', 'Inglés']].forEach(function (o) {
        var op = document.createElement('option');
        op.value = o[0];
        op.textContent = o[1];
        sel.appendChild(op);
      });
      sel.addEventListener('change', function () { setLang(sel.value); });
      box.appendChild(h);
      box.appendChild(sel);
      panel.appendChild(box);
    }
    var s = box.querySelector('select');
    if (s && s.value !== langPref) s.value = langPref;
  }

  function setLang(pref) {
    langPref = (pref === 'es' || pref === 'en') ? pref : 'auto';
    var json = JSON.stringify(langPref);
    try { localStorage.setItem(LANG_KEY, json); } catch (e) {}
    try { if (B) B.put(LANG_KEY, json); } catch (e) {}
    currentLang = effectiveLang();
    syncNativeLang();
    try { document.documentElement.setAttribute('data-snf-lang', currentLang); } catch (e) {}
    renderLangSelector();
    translateDom();
    SNF.refresh();
    setTimeout(translateDom, 250);
  }

  var langMo = null;
  var shadowSeen = typeof WeakSet === 'function' ? new WeakSet() : null;
  function watchShadowRoots() {
    if (!langMo || !shadowSeen) return;
    try {
      var hosts = document.querySelectorAll('#snf-native-spacing-host, #snf-panel, #snf-filterbar');
      for (var i = 0; i < hosts.length; i++) {
        var sr = hosts[i].shadowRoot;
        if (sr && !shadowSeen.has(sr)) {
          shadowSeen.add(sr);
          try { langMo.observe(sr, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); } catch (e) {}
        }
        var inner = hosts[i].querySelectorAll ? hosts[i].querySelectorAll('*') : [];
        for (var j = 0; j < inner.length; j++) {
          var sr2 = inner[j].shadowRoot;
          if (sr2 && !shadowSeen.has(sr2)) {
            shadowSeen.add(sr2);
            try { langMo.observe(sr2, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); } catch (e) {}
          }
        }
      }
      var bodyKids = document.body ? document.body.children : [];
      for (var k = 0; k < bodyKids.length; k++) {
        var sr3 = bodyKids[k].shadowRoot;
        if (sr3 && !shadowSeen.has(sr3)) {
          shadowSeen.add(sr3);
          try { langMo.observe(sr3, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); } catch (e) {}
        }
      }
    } catch (e) {}
  }

  function installLangObserver() {
    try {
      var mo = new MutationObserver(function () { scheduleTranslate(); watchShadowRoots(); });
      langMo = mo;
      var target = document.documentElement;
      if (!target) {
        document.addEventListener('readystatechange', function onReady() {
          if (!document.documentElement) return;
          document.removeEventListener('readystatechange', onReady);
          try { mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); } catch (e) {}
          scheduleTranslate();
        });
        return;
      }
      mo.observe(target, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    } catch (e) {}
    SNF.onTick(function () { renderLangSelector(); watchShadowRoots(); translateDom(); });
  }

  SNF.addTranslations = function (dict) {
    if (!dict || typeof dict !== 'object') return;
    Object.keys(dict).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(EN, k)) EN[k] = String(dict[k]);
      var en = EN[k];
      if (!Object.prototype.hasOwnProperty.call(ES_FROM_EN, en)) ES_FROM_EN[en] = k;
    });
  };
  SNF.t = function (text) { return translateString(text, currentLang); };
  SNF.lang = function () { return currentLang; };
  SNF.langPref = function () { return langPref; };
  SNF.locale = function () { return currentLang === 'en' ? 'en' : 'es'; };
  SNF.setLang = setLang;
  SNF.translateDom = translateDom;
  try {
    var _confirm = window.confirm.bind(window);
    window.confirm = function (msg) { return _confirm(translateString(msg, currentLang)); };
    var _prompt = window.prompt.bind(window);
    window.prompt = function (msg, def) { return _prompt(translateString(msg, currentLang), def); };
    var _alert = window.alert.bind(window);
    window.alert = function (msg) { return _alert(translateString(msg, currentLang)); };
  } catch (e) {}
  SNF.toast = function (msg) { try { if (B && B.toast) B.toast(translateString(msg, currentLang)); } catch (e) {} };
  try { document.documentElement.setAttribute('data-snf-lang', currentLang); } catch (e) {}
  syncNativeLang();
  installLangObserver();

  var debounceTimer = null;
  var maxWaitTimer = null;
  function tickSoon() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flushTick, 150);
    if (!maxWaitTimer) {
      maxWaitTimer = setTimeout(flushTick, 800);
    }
  }
  function flushTick() {
    clearTimeout(debounceTimer); debounceTimer = null;
    clearTimeout(maxWaitTimer); maxWaitTimer = null;
    runTick();
  }

  function cleanupForDiagnostic() {
    try {
      ['snf-safe-area', 'snf-safe-style', 'snf-promo-style', 'snf-photo-style', 'snf-shared-photo-style',
        'snf-fav-style', 'snf-pins-style', 'snf-nearby-style', 'snf-inbox-style', 'snf-unified-style',
        'snf-hub-style', 'snf-loc-style', 'snf-filterbar-style'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.remove();
      });
      document.documentElement.classList.remove('snf-compact');
      document.querySelectorAll('.snf-ad-collapsed,.snf-hide,.snf-photo-blur').forEach(function (el) {
        if (el.id === 'snf-panel') return;
        el.classList.remove('snf-ad-collapsed', 'snf-hide', 'snf-photo-blur');
        if (el.style) { el.style.removeProperty('height'); el.style.removeProperty('min-height'); el.style.removeProperty('padding'); el.style.removeProperty('margin'); el.style.removeProperty('filter'); }
      });
      document.querySelectorAll('.snf-profile-fav,.snf-header-more,.snf-header-menu,.snf-close-plus,.snf-photo-reveal').forEach(function (el) { el.remove(); });
    } catch (e) {}
  }

  function runTick() {
    if (settings.diagnostic === true) {
      cleanupForDiagnostic();
      try { hookLogo(); mountDiagnostic(); mountRestoreScripts(); } catch (e) {}
      return;
    }
    var rows = [];
    try { rows = chatRows(); } catch (e) {}
    rows.forEach(function (row) {
      var id = row.dataset.snfId || idOf(row);
      if (id && row.dataset.snfId !== id) row.dataset.snfId = id;
      rowListeners.forEach(function (cb) {
        if (cb.__snfMod && disabledMods[cb.__snfMod]) return;
        try { cb(row, id); } catch (e) { console.error('[SNF] onRow', e); }
      });
    });
    tickers.forEach(function (cb) {
      if (cb.__snfMod && disabledMods[cb.__snfMod]) return;
      try { cb(rows); } catch (e) { console.error('[SNF] tick', e); }
    });
    if (!maps.length) retryMaps();
    else applyZoom();
  }

  function renderActionList(hostId, list) {
    var host = document.getElementById(hostId);
    if (!host) return;
    list.forEach(function (it) {
      var existing = host.querySelector('[data-snf-act="' + it.key + '"]');
      if (existing) {
        if (existing.textContent !== it.label) existing.textContent = it.label;
        return;
      }
      var b = document.createElement('button');
      b.className = 'snf-mini' + (it.accent ? ' snf-accent' : '');
      b.type = 'button';
      b.dataset.snfAct = it.key;
      b.textContent = it.label;
      b.onclick = function () { try { it.fn(); } catch (e) { console.error(e); } };
      host.appendChild(b);
    });
  }

  function renderPanelItems() {
    renderActionList('snf-top-actions', topItems);
    renderActionList('snf-actions', panelItems);
  }

  function ui() {
    if (document.getElementById('snf-panel')) {
      var host = document.getElementById('snf-sections');
      if (host) sections.forEach(function (s) { if (s.parentElement !== host) host.appendChild(s); });
      renderPanelItems();
      return;
    }
    var style = document.createElement('style');
    style.id = 'snf-core-style';
    style.textContent = [
      '.snf-row{position:relative!important}',
      '.snf-pinned{box-shadow:inset 2px 0 0 #e6c98a;background:rgba(230,201,138,.06)!important}',
      '.snf-list{display:flex!important;flex-direction:column!important}',
      '.snf-hidden,.snf-hide,.snf-hide-chatted,.snf-hide-out,.snf-hide-search,.snf-hide-black{display:none!important}',
      '.snf-ring{box-shadow:inset 0 0 0 2px #e6c98a}',
      '.snf-flash{outline:2px solid #4b84e6;outline-offset:-2px}',
      'html.snf-compact [class*="chat-item"],html.snf-compact .chat-list-item{padding-top:2px!important;padding-bottom:2px!important}',
      'html.snf-compact tr.chatholder-row-item td{padding-top:2px!important;padding-bottom:2px!important}',
      'html.snf-compact tr.chatholder-row-item .avatar-img{transform:scale(.8)}',
      'td.conversation-content-container{position:relative}',
      'tr.snf-row > td{position:relative}',
      'chat-list-vertical-item.snf-pinned-host > tr{box-shadow:inset 2px 0 0 #e6c98a}',
      '.snf-star{position:absolute;right:2px;top:50%;transform:translateY(-50%);z-index:6;width:22px;height:22px;border:1px solid rgba(255,255,255,.12);padding:0;',
      'border-radius:50%;background:rgba(15,30,53,.45);color:#fff;font-size:12px;line-height:20px;opacity:.82;cursor:pointer;touch-action:none}',
      '.snf-star[aria-pressed="true"]{color:#e6c98a}',
      '.snf-fav{position:absolute;right:26px;top:50%;transform:translateY(-50%);z-index:6;width:22px;height:22px;border:1px solid rgba(255,255,255,.12);padding:0;',
      'border-radius:50%;background:rgba(15,30,53,.45);color:#fff;font-size:12px;line-height:20px;opacity:.82;cursor:pointer}',
      '.snf-fav[aria-pressed="true"]{color:#e6c98a}',
      '.snf-fav-mark{outline:1px solid #e6c98a;outline-offset:-1px}',
      '#snf-panel{box-sizing:border-box;position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:2147483001;width:min(94vw,400px);max-height:calc(100vh - 76px);overflow:auto;',
      'background:rgba(15,30,53,.95);color:#d4d9e4;border:1px solid rgba(230,201,138,.22);border-radius:14px;padding:12px;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);',
      'font:15px Roboto,RedactionSquare,sans-serif;box-shadow:0 12px 36px rgba(0,0,0,.5)}',
      '#snf-panel-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.1)}',
      '#snf-panel-head strong{font-size:15px;font-weight:600;color:#e6c98a;letter-spacing:.03em}',
      '#snf-panel-close{border:1px solid rgba(255,255,255,.14);background:rgba(7,16,30,.7);color:#d4d9e4;border-radius:8px;width:32px;height:32px;font-size:18px;cursor:pointer}',
      '#snf-top-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-bottom:10px}',
      '#snf-panel h4{margin:10px 0 6px;font-size:12px;color:#aebcd0;letter-spacing:.06em;text-transform:uppercase}',
      '.snf-plist{display:flex;flex-direction:column;gap:4px;margin-bottom:8px}',
      '.snf-pitem{display:flex;align-items:center;gap:6px;background:rgba(7,16,30,.72);border-radius:8px;padding:6px 8px}',
      '.snf-pitem.snf-other{opacity:.65;border-left:2px solid #555}',
      '.snf-pname{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.snf-mini{border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(7,16,30,.78);color:#eee;font-size:14px;padding:9px 11px;min-height:42px;cursor:pointer;font-family:inherit}',
      '.snf-mini.snf-accent{border-color:rgba(230,201,138,.55);color:#e6c98a;background:rgba(230,201,138,.1)}',
      '.snf-mini:active,.snf-star:active,.snf-fav:active{transform:scale(.96);opacity:.85}',
      '.snf-danger{background:#4a2222;border-color:rgba(255,100,100,.25)}',
      '.snf-empty{opacity:.6;font-size:12px;padding:4px 2px}',
      '.snf-state{font-size:12px;padding:4px 0 6px;opacity:.85}',
      '.snf-warn{color:#ffcc00}',
      '.snf-ok{color:#7bd88f}',
      '#snf-panel label{display:flex;gap:10px;align-items:center;padding:6px 0;min-height:40px;font-size:15px}',
      '#snf-panel input[type=text]{width:100%;box-sizing:border-box;background:rgba(7,16,30,.72);border:1px solid rgba(255,255,255,.14);',
      'border-radius:8px;color:#eee;font:14px Roboto,RedactionSquare,sans-serif;padding:7px 8px;margin-bottom:6px}',
      '.snf-logo-star{position:absolute;top:6px;right:2px;color:#e6c98a;font-size:11px;line-height:1;pointer-events:none;text-shadow:0 0 2px #07101e}',
      '.snf-ad-collapsed{display:none!important;height:0!important;min-height:0!important;max-height:0!important;',
      'padding:0!important;margin:0!important;flex-basis:0!important;border:0!important;overflow:hidden!important}',
      '.snf-profile-fav{margin:4px;border:1px solid rgba(230,201,138,.45);border-radius:14px;padding:3px 9px;background:rgba(15,30,53,.88);color:#e6c98a;font:600 12px Roboto,RedactionSquare,sans-serif;z-index:5}',
      '#snp-fab{display:none!important}'
      , '#snf-lang select{width:100%;box-sizing:border-box;min-height:40px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#07101e;color:#eee;font:14px Roboto,RedactionSquare,sans-serif;padding:6px 8px}'
      , '#snf-panel button,#snf-top-actions button,.snf-chip{white-space:normal;overflow-wrap:anywhere;line-height:1.2}'
      , '#snf-panel label span,#snf-panel label{overflow-wrap:anywhere}'
      , '.snf-fav-tab-label,.snf-loc-label{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    ].join('');
    if (settings.diagnostic !== true) {
      try {
        var safe = document.createElement('style');
        safe.id = 'snf-safe-area';
        safe.textContent = ':root,html:root{--safe-area-inset-top:0px!important;--safe-top:0px!important;--safe-area-inset-bottom:0px!important;--safe-bottom:0px!important}.nav.top{padding-top:0!important}';
        (document.head || document.documentElement).appendChild(safe);
      } catch (e) {}
    }
    (document.head || document.documentElement).appendChild(style);

    var panel = document.createElement('div');
    panel.id = 'snf-panel';
    panel.className = 'snf-hide';
    panel.innerHTML = '<div id="snf-panel-head"><strong>★ Sniffies Profiles ' + VERSION + '</strong><button id="snf-panel-close" type="button" aria-label="Cerrar">×</button></div>' +
      '<div id="snf-top-actions"></div>' +
      '<div id="snf-sections"></div>' +
      '<div id="snf-actions" style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"></div>' +
      '<div style="opacity:.5;font-size:10px;margin-top:6px">snfDiag() en consola</div>';
    document.documentElement.appendChild(panel);
    panel.querySelector('#snf-panel-close').onclick = function () { panelToggle(false); };
    sections.forEach(function (s) { panel.querySelector('#snf-sections').appendChild(s); });
    SNF.addPanelItem('Menú de Sniffies', function () {
      panelToggle(false);
      var btn = logoButton();
      if (!btn) return;
      btn.dataset.snfAllowLogo = '1';
      btn.click();
    }, { id: 'site-menu', top: true });
    renderPanelItems();
  }

  function panelToggle(open) {
    var panel = document.getElementById('snf-panel');
    if (!panel) return;
    if (open === undefined) panelOpen = !panelOpen;
    else panelOpen = !!open;
    panel.classList.toggle('snf-hide', !panelOpen);
  }

  function logoButton() {
    var icon = document.querySelector('[data-testid="sniffiesNavBarLink"]');
    return icon ? (icon.closest('button') || icon) : document.querySelector('button.nav-logo');
  }

  function hookLogo() {
    var btn = logoButton();
    if (!btn || btn.dataset.snfLogoHook) return;
    btn.dataset.snfLogoHook = '1';
    if (!btn.style.position) btn.style.position = 'relative';
    if (!btn.querySelector('.snf-logo-star')) {
      var badge = document.createElement('span');
      badge.className = 'snf-logo-star';
      badge.textContent = '★';
      badge.setAttribute('aria-hidden', 'true');
      btn.appendChild(badge);
    }
    btn.addEventListener('click', function (e) {
      if (btn.dataset.snfAllowLogo === '1') {
        btn.dataset.snfAllowLogo = '0';
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      panelToggle();
    }, true);
  }

  // --- Reubicación de controles flotantes al panel del logo ------------------
  function hideTweaksHost(host) {
    if (!host) return;
    host.dataset.snfOpen = '0';
    host.style.setProperty('display', 'none', 'important');
    try {
      var root = host.shadowRoot;
      if (root) {
        var panel = root.querySelector('#panel');
        var launcher = root.querySelector('#launcher');
        if (panel) panel.hidden = true;
        if (launcher) launcher.style.setProperty('display', 'none', 'important');
      }
    } catch (e) {}
  }

  function openTweaksHost(host) {
    if (!host) return;
    panelToggle(false);
    host.dataset.snfOpen = '1';
    host.style.setProperty('display', 'block', 'important');
    host.style.setProperty('position', 'fixed', 'important');
    host.style.setProperty('left', '50%', 'important');
    host.style.setProperty('top', '56px', 'important');
    host.style.setProperty('right', 'auto', 'important');
    host.style.setProperty('bottom', 'auto', 'important');
    host.style.setProperty('transform', 'translateX(-50%)', 'important');
    host.style.setProperty('z-index', '2147483550', 'important');
    try {
      var root = host.shadowRoot;
      if (root) {
        var launcher = root.querySelector('#launcher');
        var panel = root.querySelector('#panel');
        if (launcher) launcher.style.setProperty('display', 'none', 'important');
        if (panel && panel.hidden && launcher) launcher.click();
        if (panel) panel.hidden = false;
      }
    } catch (e) {}
  }

  function relocateFloatingControls() {
    // 1. Native Spacing shadow-root host
    var twHost = document.getElementById('snf-native-spacing-host');
    if (!twHost && document.body) {
      var kids = document.body.children;
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        var sr = el.shadowRoot;
        if (sr && sr.querySelector('#launcher') && sr.querySelector('#panel[aria-label="Sniffies tweaks"]')) {
          el.id = 'snf-native-spacing-host';
          twHost = el;
          break;
        }
      }
    }
    if (twHost && !twHost.dataset.snfRelocated) {
      twHost.dataset.snfRelocated = '1';
      hideTweaksHost(twHost);
      try {
        var sr2 = twHost.shadowRoot;
        var closeBtn = sr2 && sr2.querySelector('#close');
        if (closeBtn) closeBtn.addEventListener('click', function () { hideTweaksHost(twHost); });
        if (sr2) sr2.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') hideTweaksHost(twHost); });
      } catch (e) {}
      SNF.addPanelItem('Tweaks', function () {
        if (typeof window.__SNF_OPEN_TWEAKS__ === 'function') {
          panelToggle(false);
          window.__SNF_OPEN_TWEAKS__();
        } else {
          openTweaksHost(twHost);
        }
      }, { id: 'tweaks', top: true });
    } else if (typeof window.__SNF_OPEN_TWEAKS__ === 'function') {
      SNF.addPanelItem('Tweaks', function () {
        panelToggle(false);
        window.__SNF_OPEN_TWEAKS__();
      }, { id: 'tweaks', top: true });
    }

    // 2. Detector de Mídia floating button
    var detBtn = document.getElementById('snf-detector-btn');
    if (!detBtn && document.body) {
      var bkids = document.body.children;
      for (var j = 0; j < bkids.length; j++) {
        var b = bkids[j];
        if (b.tagName === 'BUTTON' && (b.textContent || '').indexOf('👁') >= 0 && Number(b.style.zIndex || 0) >= 999998) {
          b.id = 'snf-detector-btn';
          detBtn = b;
          break;
        }
      }
    }
    if (detBtn && !detBtn.dataset.snfRelocated) {
      detBtn.dataset.snfRelocated = '1';
      detBtn.style.setProperty('display', 'none', 'important');
      SNF.addPanelItem('Detectar medios', function () {
        panelToggle(false);
        if (typeof window.__SNF_DETECT_MEDIA__ === 'function') window.__SNF_DETECT_MEDIA__();
        else detBtn.click();
      }, { id: 'detector', top: true });
    } else if (typeof window.__SNF_DETECT_MEDIA__ === 'function') {
      SNF.addPanelItem('Detectar medios', function () {
        panelToggle(false);
        window.__SNF_DETECT_MEDIA__();
      }, { id: 'detector', top: true });
    }
  }

  function fillViewport() {
    var bg = '#07101e';
    if (document.documentElement.style.backgroundColor !== bg) document.documentElement.style.backgroundColor = bg;
    if (document.body && document.body.style.backgroundColor !== bg) document.body.style.backgroundColor = bg;
    if (document.documentElement.style.zoom) document.documentElement.style.zoom = '';
    if (document.body && document.body.style.zoom) document.body.style.zoom = '';
  }

  window.snfDiag = function () {
    var out = { version: VERSION, bridge: !!B, core: true };
    ['chat-list-vertical-item', 'tr.chatholder-row-item', '[data-testid="sniffiesChatRow"]',
      'app-advertising-zone-chat-list-banner', '.maplibregl-map', '.maplibregl-marker',
      'app-profile', 'app-profile-panel', 'app-cruiser-card'].forEach(function (s) {
      try { out[s] = document.querySelectorAll(s).length; } catch (e) { out[s] = -1; }
    });
    out.rows = chatRows().length;
    out.maps = maps.length;
    out.mapStrategies = SNF.mapStrategies();
    out.hooks = Object.keys(strategies);
    out.lviews = lviews.length;
    out.webglCanvases = webglCanvases.length;
    out.apiHost = SNF.api ? SNF.api.host() : '';
    out.scripts = window.__snfScripts || {};
    out.scriptErrors = window.__snfScriptErrors || {};
    out.zoom = settings.zoom !== false;
    try { console.table(out); } catch (e) { console.log(out); }
    return out;
  };

  window.__SNF_PUSH__ = function (key, json) {
    try {
      var val = JSON.parse(json);
      if (key === K_SET) settings = val || {};
      storageListeners.forEach(function (cb) { try { cb(key, val); } catch (e) {} });
      SNF.refresh();
    } catch (e) {}
  };

  function mountDiagnostic() {
    if (document.getElementById('snf-diagnostic-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Diagnóstico');
    var tgl = SNF.addPanelToggle('diagnostic', 'Modo diagnóstico', false);
    tgl.id = 'snf-diagnostic-toggle';
    var cb = tgl.querySelector('input[type=checkbox]');
    if (cb) {
      cb.onchange = function () {
        var on = !!cb.checked;
        settings.diagnostic = on;
        write(K_SET, settings);
        if (on) cleanupForDiagnostic();
        if (B && typeof B.setDiagnosticMode === 'function') {
          try { B.setDiagnosticMode(on); return; } catch (e) {}
        }
        SNF.refresh();
      };
    }
    section.appendChild(tgl);
    var note = document.createElement('div');
    note.className = 'snf-empty';
    note.textContent = 'Desactiva todos los scripts, estilos y bloqueos nativos (solo deja el panel) y recarga la página.';
    section.appendChild(note);
  }

  function mountCoreAppActions(section) {
    if (!B || typeof B.appAction !== 'function' || !section) return;
    if (!document.getElementById('snf-core-scripts-btn')) {
      var sb = document.createElement('button');
      sb.type = 'button';
      sb.id = 'snf-core-scripts-btn';
      sb.className = 'snf-panel-item';
      sb.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(75,132,230,.45);border-radius:10px;background:rgba(75,132,230,.14);color:#eef5ff;font:600 14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
      sb.textContent = (SNF.lang && SNF.lang() === 'en') ? 'Script editor' : 'Editor de scripts';
      sb.onclick = function () { panelToggle(false); try { B.appAction('scripts'); } catch (e) {} };
      section.appendChild(sb);
    }
    if (!document.getElementById('snf-core-diag-btn')) {
      var db = document.createElement('button');
      db.type = 'button';
      db.id = 'snf-core-diag-btn';
      db.className = 'snf-panel-item';
      db.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(255,255,255,.18);border-radius:10px;background:transparent;color:#d4d9e4;font:14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
      db.textContent = (SNF.lang && SNF.lang() === 'en') ? 'Diagnostics' : 'Diagnóstico';
      db.onclick = function () { panelToggle(false); try { B.appAction('diagnostics'); } catch (e) {} };
      section.appendChild(db);
    }
  }

  function sanitizePathForDiag(p) {
    return String(p || '/').split('?')[0].split('#')[0].split('/').map(function (seg) {
      if (!seg) return seg;
      if (/^[0-9]+$/.test(seg) || /^[0-9a-fA-F]{24}$/.test(seg) || /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(seg) || (seg.length >= 20 && /^[A-Za-z0-9_-]+$/.test(seg))) return ':id';
      return seg;
    }).join('/') || '/';
  }

  function buildIosSanitizedDiag() {
    var d = {};
    try { d = window.snfDiag ? window.snfDiag() : {}; } catch (e) {}
    return JSON.stringify({
      schema: 1,
      platform: 'ios',
      timestamp: new Date().toISOString(),
      version: VERSION,
      routePath: sanitizePathForDiag(location.pathname),
      screen: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1, scalePercent: settings.scale || 85 },
      apiHost: d.apiHost ? String(d.apiHost).replace(/^https?:\/\//, '').split('/')[0] : '',
      diag: d,
      errors: window.__snfScriptErrors || {},
      console: (window.__snfConsole || []).slice(-50).map(function (x) { return String(x).replace(/\?[^\s#]*/g, '').slice(0, 240); })
    }, null, 2);
  }

  function mountRestoreScripts() {
    if (!document.getElementById('snf-panel')) return;
    var section = document.getElementById('snf-diagnostic-toggle');
    section = section ? section.parentNode : null;
    if (!section) return;
    var en = SNF.lang && SNF.lang() === 'en';

    if (window.__SNF_IOS_BUNDLE__) {
      if (!document.getElementById('snf-ios-copy-diag')) {
        var verBadge = document.createElement('div');
        verBadge.id = 'snf-ota-version-badge';
        verBadge.className = 'snf-empty';
        verBadge.textContent = (en ? 'Scripts version: ' : 'Versión de scripts: ') + VERSION;
        section.appendChild(verBadge);

        var cbtn = document.createElement('button');
        cbtn.type = 'button';
        cbtn.id = 'snf-ios-copy-diag';
        cbtn.className = 'snf-panel-item';
        cbtn.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(75,132,230,.45);border-radius:10px;background:rgba(75,132,230,.14);color:#eef5ff;font:600 14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
        cbtn.textContent = en ? 'Copy diagnostics' : 'Copiar diagnóstico';
        cbtn.onclick = function () {
          var payload = buildIosSanitizedDiag();
          var done = function () {
            var msg = (SNF.lang && SNF.lang() === 'en') ? 'Diagnostics copied' : 'Diagnóstico copiado';
            try { SNF.toast ? SNF.toast(msg) : alert(msg); } catch (e) {}
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(payload).then(done, function () {
              try { var ta = document.createElement('textarea'); ta.value = payload; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (e) {}
            });
          } else {
            try { var ta = document.createElement('textarea'); ta.value = payload; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); } catch (e) {}
          }
        };
        section.appendChild(cbtn);

        var iosNote = document.createElement('div');
        iosNote.className = 'snf-empty';
        iosNote.textContent = en
          ? 'Copies technical data only (versions, errors, selectors, screen). Never cookies, accounts, messages, profiles, or location.'
          : 'Solo copia datos técnicos (versiones, errores, selectores y pantalla). Nunca cookies, cuentas, mensajes, perfiles ni ubicación.';
        section.appendChild(iosNote);
      }
      return;
    }

    mountCoreAppActions(section);
    var B = SNF.bridge;
    if (!B) return;

    if (!document.getElementById('snf-ota-version-badge')) {
      var otaVer = VERSION;
      try { if (typeof B.otaVersion === 'function') otaVer = String(B.otaVersion() || VERSION); } catch (e) {}
      var badge = document.createElement('div');
      badge.id = 'snf-ota-version-badge';
      badge.className = 'snf-empty';
      badge.textContent = (en ? 'OTA scripts: ' : 'Scripts OTA: ') + otaVer;
      section.appendChild(badge);
    }

    if (!document.getElementById('snf-ota-check-btn') && typeof B.checkOtaUpdates === 'function') {
      var otaBtn = document.createElement('button');
      otaBtn.type = 'button';
      otaBtn.id = 'snf-ota-check-btn';
      otaBtn.className = 'snf-panel-item';
      otaBtn.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(75,132,230,.45);border-radius:10px;background:rgba(75,132,230,.14);color:#eef5ff;font:600 14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
      otaBtn.textContent = en ? 'Check for script updates' : 'Buscar actualizaciones de scripts';
      otaBtn.onclick = function () {
        try { B.checkOtaUpdates(); } catch (e) {}
      };
      section.appendChild(otaBtn);
    }

    if (!document.getElementById('snf-send-diag-btn') && typeof B.sendDiagnostics === 'function') {
      var sendBtn = document.createElement('button');
      sendBtn.type = 'button';
      sendBtn.id = 'snf-send-diag-btn';
      sendBtn.className = 'snf-panel-item';
      sendBtn.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(75,132,230,.45);border-radius:10px;background:rgba(75,132,230,.14);color:#eef5ff;font:600 14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
      sendBtn.textContent = en ? 'Send diagnostics' : 'Enviar diagnóstico';
      sendBtn.onclick = function () {
        try { B.sendDiagnostics('manual'); } catch (e) {}
      };
      section.appendChild(sendBtn);

      var privacyNote = document.createElement('div');
      privacyNote.id = 'snf-send-diag-note';
      privacyNote.className = 'snf-empty';
      privacyNote.textContent = en
        ? 'Sends technical data only (versions, errors, selectors, screen). Never cookies, accounts, messages, profiles, or location.'
        : 'Solo envía datos técnicos (versiones, errores, selectores y pantalla). Nunca cookies, cuentas, mensajes, perfiles ni ubicación.';
      section.appendChild(privacyNote);
    }

    if (!document.getElementById('snf-auto-diag-toggle') && typeof B.isAutoDiag === 'function' && typeof B.setAutoDiag === 'function') {
      var autoOn = false;
      try { autoOn = !!B.isAutoDiag(); } catch (e) {}
      var atgl = document.createElement('label');
      atgl.id = 'snf-auto-diag-toggle';
      atgl.className = 'snf-panel-item';
      atgl.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:44px;margin-top:6px;padding:6px 4px;color:#d4d9e4;font:13px Roboto,sans-serif;cursor:pointer';
      var span = document.createElement('span');
      span.textContent = en ? 'Auto-send diagnostics on errors' : 'Enviar diagnóstico automático al detectar errores';
      var acb = document.createElement('input');
      acb.type = 'checkbox';
      acb.checked = autoOn;
      acb.onchange = function () {
        try { B.setAutoDiag(!!acb.checked); } catch (e) {}
      };
      atgl.appendChild(span);
      atgl.appendChild(acb);
      section.appendChild(atgl);
    }

    if (document.getElementById('snf-restore-scripts')) return;
    if (typeof B.restoreBundledScripts !== 'function') return;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'snf-restore-scripts';
    btn.className = 'snf-panel-item';
    btn.style.cssText = 'display:block;width:100%;min-height:44px;margin-top:6px;text-align:left;border:1px solid rgba(230,201,138,.35);border-radius:10px;background:transparent;color:#e6c98a;font:14px Roboto,sans-serif;padding:8px 12px;cursor:pointer';
    var pending = [];
    try { pending = JSON.parse(B.bundledUpdates ? B.bundledUpdates() : '[]') || []; } catch (e) {}
    btn.textContent = (en ? 'Restore original scripts' : 'Restaurar scripts originales') + (pending.length ? (en ? ' · Update available' : ' · Actualización disponible') : '');
    btn.onclick = function () {
      var english = SNF.lang && SNF.lang() === 'en';
      var msg = english
        ? 'Restore all bundled scripts to the versions included in this app? Imported scripts and your settings are kept.'
        : '¿Restaurar todos los scripts incluidos a las versiones que trae esta app? Se conservan los scripts importados y tus ajustes.';
      if (!window.confirm(msg)) return;
      try { B.restoreBundledScripts(); } catch (e) {}
    };
    section.appendChild(btn);
  }

  function applySafeArea() {
    var root = document.documentElement;
    var top = 0;
    try {
      var raw = getComputedStyle(root).getPropertyValue('--snf-safe-top').trim();
      top = parseFloat(raw) || 0;
    } catch (e) {}
    if (!document.getElementById('snf-safe-style')) {
      var st = document.createElement('style');
      st.id = 'snf-safe-style';
      st.textContent = [
        '.panel-upper-controls,.info-window-upper-controls,app-info-window-upper-controls,.nav.top,#top-nav-zone{padding-top:max(env(safe-area-inset-top, 0px), var(--snf-safe-top, 0px))!important;box-sizing:border-box}',
        '#snf-panel{top:max(56px, calc(env(safe-area-inset-top, 0px) + 12px))!important}',
        '.snf-header-more{min-width:44px;min-height:44px;width:44px;height:44px;border:0;background:transparent;color:#e6c98a;font-size:22px;line-height:44px;padding:0;cursor:pointer}',
        '.snf-header-menu{position:fixed;z-index:2147483400;min-width:210px;background:#0f1e35;color:#d4d9e4;border:1px solid rgba(230,201,138,.35);border-radius:12px;padding:6px;box-shadow:0 8px 24px #0008}',
        '.snf-header-menu button{display:block;width:100%;min-height:44px;text-align:left;border:0;background:transparent;color:#e6c98a;font:15px Roboto,sans-serif;padding:8px 12px;cursor:pointer}'
      ].join('');
      (document.head || root).appendChild(st);
    }
  }

  SNF.onTick(function () { hookLogo(); relocateFloatingControls(); fillViewport(); mountDiagnostic(); mountRestoreScripts(); applySafeArea(); });

  var OWN_UI = '#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet,#snf-filterbar,#snf-app-filters,#snf-native-spacing-host,#snf-detector-btn';

  function boot() {
    if (!document.body) { setTimeout(boot, 50); return; }
    ui();
    if (settings.diagnostic !== true) relocateFloatingControls();
    runTick();
    new MutationObserver(function (records) {
      var relevant = false;
      for (var i = 0; i < records.length; i++) {
        var r = records[i];
        var t = r.target;
        if (t && t.closest && t.closest(OWN_UI)) continue;
        if (r.addedNodes && r.addedNodes.length) {
          for (var j = 0; j < r.addedNodes.length; j++) {
            var n = r.addedNodes[j];
            if (n && n.nodeType === 1 && (n.shadowRoot || (n.tagName === 'BUTTON' && (n.textContent || '').indexOf('👁') >= 0))) {
              relocateFloatingControls();
            }
          }
        }
        relevant = true;
      }
      if (relevant) tickSoon();
    }).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(function () { ui(); if (settings.diagnostic !== true) relocateFloatingControls(); runTick(); }, 4000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
