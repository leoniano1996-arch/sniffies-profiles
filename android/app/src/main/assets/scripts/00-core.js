// ==UserScript==
// @name         Núcleo
// @summary      Base común: API SNF, almacenamiento, puente, detección de filas y del mapa, panel desde el logo.
// @description  Carga primero. Crea window.SNF para los demás scripts: almacenamiento (SNF.storage), ajustes compartidos, detección de filas de chat (SNF.onRow), captura del mapa (SNF.onMap), secciones del panel (SNF.addPanelItem / SNF.addPanelSection), pila de hojas para el botón Atrás, reubicación de botones flotantes al panel del logo y snfDiag(). El panel se abre solo desde el logo de Sniffies. Necesita document-start para enganchar el mapa antes de que se cree. Clave: snf.settings.v1.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  if (window.SNF && window.SNF.version) return;

  var VERSION = '1.3.8';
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
      try { window.__snfConsole.push(String(ev.message || ev.error || 'error')); } catch (e) {}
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
    if (el.closest('#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet')) return false;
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
  hookInstanceProps();

  hookMapSet();
  hookGlobal('maplibregl');
  hookGlobal('mapboxgl');
  hookChunks();
  hookCanvas();
  hookFunctionCalls();

  // --- panel, hojas y ciclo --------------------------------------------------
  var tickers = [];
  var rowListeners = [];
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
    onRow: function (cb) { if (typeof cb === 'function') rowListeners.push(cb); },
    onMap: function (cb) {
      if (typeof cb !== 'function') return;
      mapListeners.push(cb);
      maps.forEach(function (m) { try { cb(m); } catch (e) {} });
    },
    onTick: function (cb) { if (typeof cb === 'function') tickers.push(cb); },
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

  function runTick() {
    var rows = [];
    try { rows = chatRows(); } catch (e) {}
    rows.forEach(function (row) {
      var id = row.dataset.snfId || idOf(row);
      if (id && row.dataset.snfId !== id) row.dataset.snfId = id;
      rowListeners.forEach(function (cb) {
        try { cb(row, id); } catch (e) { console.error('[SNF] onRow', e); }
      });
    });
    tickers.forEach(function (cb) {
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
      '#snf-panel{position:fixed;left:50%;top:56px;transform:translateX(-50%);z-index:2147483001;width:min(94vw,400px);max-height:calc(100vh - 76px);overflow:auto;',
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
    ].join('');
    try {
      var safe = document.createElement('style');
      safe.id = 'snf-safe-area';
      safe.textContent = ':root,html:root{--safe-area-inset-top:0px!important;--safe-top:0px!important;--safe-area-inset-bottom:0px!important;--safe-bottom:0px!important}.nav.top{padding-top:0!important}';
      (document.head || document.documentElement).appendChild(safe);
    } catch (e) {}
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

  SNF.onTick(function () { hookLogo(); relocateFloatingControls(); fillViewport(); });

  var OWN_UI = '#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet,#snf-filterbar,#snf-app-filters,#snf-native-spacing-host,#snf-detector-btn';

  function boot() {
    if (!document.body) { setTimeout(boot, 50); return; }
    ui();
    relocateFloatingControls();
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
    setInterval(function () { ui(); relocateFloatingControls(); runTick(); }, 4000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
