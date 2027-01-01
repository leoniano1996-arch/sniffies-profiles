// ==UserScript==
// @name         Sniffies Tweak — Native Spacing
// @namespace    local.sniffies-tweak
// @version      0.4.2
// @license      MIT
// @description  Filter profiles by recent activity and refresh Sniffies' native avatar spacing at any zoom.
// @match        https://sniffies.com/*
// @match        https://*.sniffies.com/*
// @run-at       document-idle
// @grant        unsafeWindow
// @noframes
// @downloadURL https://update.greasyfork.org/scripts/596544/Sniffies%20Tweak%20%E2%80%94%20Native%20Spacing.user.js
// @updateURL https://update.greasyfork.org/scripts/596544/Sniffies%20Tweak%20%E2%80%94%20Native%20Spacing.meta.js
// ==/UserScript==

(() => {
  'use strict';
  const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
  const key = 'sniffies-tweak-native-spacing-v1';
  let enabled = false;
  let highlightTravel = false;
  let highlightVisiting = false;
  let anyZoom = true, bridgeReady = false, bridgeMessage = 'Loading zoom override…';
  const cutoffs = [0, 5, 15, 30, 60, 120, 240, 480, 720, 1440, null];
  const labels = ['Active Now', '5 minutes', '15 minutes', '30 minutes', '1 hour', '2 hours', '4 hours', '8 hours', '12 hours', '24 hours', 'All'];
  let cutoffIndex = cutoffs.length - 1;
  try { enabled = localStorage.getItem(key) === 'true'; } catch {}
  try { highlightTravel = localStorage.getItem(key + '-travel-ring') === 'true'; } catch {}
  try { highlightVisiting = localStorage.getItem(key + '-visiting-ring') === 'true'; } catch {}
  try { anyZoom = localStorage.getItem(key + '-any-zoom') !== 'false'; } catch {}
  try {
    const current = localStorage.getItem(key + '-activity-v2');
    const legacy = localStorage.getItem(key + '-activity');
    const saved = current !== null ? Number(current) : legacy !== null ? Number(legacy) + 1 : cutoffIndex;
    if (Number.isInteger(saved) && saved >= 0 && saved < cutoffs.length) cutoffIndex = saved;
  } catch {}
  let map, pending, backgroundPending, lastRequest = 0, requests = 0, stopped = false;
  const bindings = [];
  const host = document.createElement('div');
  host.id = 'snf-native-spacing-host';
  host.dataset.snfOpen = '0';
  host.style.cssText = 'display:none;position:fixed;top:56px;left:50%;transform:translateX(-50%);width:max-content;z-index:2147483550;max-width:calc(100vw - 24px)';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host{color:#eef5ff;font:13px system-ui}section{background:#142034f5;border:1px solid #718ba8;border-radius:10px;padding:10px;box-shadow:0 3px 14px #0006}
    label{display:inline-flex;align-items:center;gap:6px}input{accent-color:#75b5ff}button{font:inherit;background:#d7e9ff;color:#102038;border:0;border-radius:5px;padding:6px 9px;margin-left:7px;cursor:pointer}p{margin:7px 0 0;font-size:12px}
    .activity{display:grid;grid-template-columns:1fr 10ch;align-items:center;gap:8px;margin-top:14px}#cutoff{text-align:right;font-weight:600;white-space:nowrap}input[type=range]{grid-column:1/-1;width:100%;margin:4px 0;box-sizing:border-box}small{display:block;margin-top:6px;color:#bacbe0}header{display:flex;align-items:center;justify-content:space-between}#drag-handle{touch-action:none;user-select:none;cursor:grab;background:transparent;color:inherit;margin:0;padding-left:0;font-weight:600}.spacing{display:grid;gap:6px;margin-top:14px}select{font:inherit;background:#23344c;color:#eef5ff;border:1px solid #718ba8;border-radius:5px;padding:7px;width:100%;min-width:0}#refresh{margin:10px 0 0;width:100%}#activity-status{height:2.6em;line-height:1.3;overflow:hidden;color:#eef5ff}details{margin-top:10px}summary{cursor:pointer;color:#bacbe0}#status{overflow-wrap:anywhere}
    [hidden]{display:none!important}#launcher{margin:0;border:1px solid #718ba8;border-radius:20px;background:#142034f5;color:#eef5ff;padding:10px 14px;box-shadow:0 3px 14px #0006;touch-action:none;user-select:none;cursor:grab}#launcher:active{cursor:grabbing}section{box-sizing:border-box;max-height:calc(100dvh - 24px);overflow:auto}button:focus-visible,input:focus-visible{outline:2px solid #75b5ff;outline-offset:3px}
    #panel{width:340px;max-width:calc(100vw - 24px)}#launcher{width:180px;max-width:calc(100vw - 24px)}select:focus-visible{outline:2px solid #75b5ff;outline-offset:3px}
  </style><button id="launcher" aria-expanded="false" aria-controls="panel" hidden>Tweaks</button><section id="panel" aria-label="Sniffies tweaks"><header><button id="drag-handle" title="Drag to move panel" aria-label="Drag tweaks panel">⠿ Tweaks</button><button id="close" aria-label="Collapse tweaks" title="Collapse panel; tweaks keep running">−</button></header><label class="activity">Show profiles active within <output id="cutoff"></output><input id="activity" aria-label="Show profiles active within" type="range" min="0" max="10" step="1"></label><small>Live profiles always shown. Unknown activity stays visible.</small><small id="activity-status">Waiting for profile activity data…</small><label class="spacing">Avatar spacing<select id="spacing-mode"><option value="manual">Manual</option><option value="automatic">Automatic</option><option value="any-zoom">Automatic at any zoom</option></select></label><button id="refresh">Spread avatars</button><details id="details"><summary>Details &amp; position</summary><p id="status">Waiting for the map…</p></details></section>`;
  document.body.append(host);
  const spacingMode = root.querySelector('#spacing-mode');
  const status = root.querySelector('#status');
  const activitySlider = root.querySelector('#activity');
  const activityLabel = root.querySelector('#cutoff');
  const activityStatus = root.querySelector('#activity-status');
  const panel = root.querySelector('#panel');
  const travelLabel = document.createElement('label');
  travelLabel.style.cssText = 'display:flex;margin-top:12px;gap:7px';
  travelLabel.title = 'Green rings indicate travel mode, not simply visiting away from home.';
  const travelCheckbox = document.createElement('input');
  travelCheckbox.type = 'checkbox';
  travelCheckbox.checked = highlightTravel;
  travelLabel.append(travelCheckbox, 'Green rings for travel mode');
  panel.insertBefore(travelLabel, root.querySelector('#refresh'));
  const visitingLabel = document.createElement('label');
  visitingLabel.style.cssText = 'display:flex;margin-top:8px;gap:7px';
  visitingLabel.title = 'Purple: more than 50 miles from the recorded home location. Green travel-mode rings take precedence.';
  const visitingCheckbox = document.createElement('input');
  visitingCheckbox.type = 'checkbox';
  visitingCheckbox.checked = highlightVisiting;
  visitingLabel.append(visitingCheckbox, 'Purple rings for visiting profiles');
  panel.insertBefore(visitingLabel, root.querySelector('#refresh'));
  const launcher = root.querySelector('#launcher');
  launcher.title = 'Click to open; drag to reposition';
  let position = null, drag = null, suppressClickUntil = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(key + '-position'));
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      position = { x: Math.max(0, Math.min(1, saved.x)), y: Math.max(0, Math.min(1, saved.y)) };
    }
  } catch {}
  function placePanel() {
    const rect = host.getBoundingClientRect();
    const x = position ? position.x * innerWidth : innerWidth / 2;
    const bottom = position ? position.y * innerHeight : innerHeight - 64;
    host.style.transform = 'none';
    host.style.bottom = 'auto';
    host.style.left = Math.max(12, Math.min(innerWidth - rect.width - 12, x - rect.width / 2)) + 'px';
    host.style.top = Math.max(12, Math.min(innerHeight - rect.height - 12, bottom - rect.height)) + 'px';
  }
  const centerButton = document.createElement('button');
  centerButton.textContent = 'Center button';
  centerButton.title = 'Restore the default bottom-center position';
  root.querySelector('#details').append(centerButton);
  centerButton.onclick = () => {
    position = null;
    try { localStorage.removeItem(key + '-position'); } catch {}
    placePanel();
  };
  for (const handle of [launcher, root.querySelector('#drag-handle')]) {
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.stopPropagation();
    const rect = host.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, center: rect.left + rect.width / 2, bottom: rect.bottom, moved: false };
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    position = { x: Math.max(0, Math.min(1, (drag.center + dx) / innerWidth)), y: Math.max(0, Math.min(1, (drag.bottom + dy) / innerHeight)) };
    placePanel();
  });
  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    if (drag.moved) {
      suppressClickUntil = Date.now() + 500;
      try { localStorage.setItem(key + '-position', JSON.stringify(position)); } catch {}
    }
    drag = null;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
  }
  handle.addEventListener('pointerup', finishDrag);
  handle.addEventListener('pointercancel', finishDrag);
  handle.addEventListener('lostpointercapture', finishDrag);
  }
  window.addEventListener('resize', placePanel);
  const panelResize = new ResizeObserver(placePanel);
  panelResize.observe(host);
  function setCollapsed(collapsed, focus = true) {
    panel.hidden = collapsed;
    launcher.hidden = true;
    launcher.style.display = 'none';
    launcher.setAttribute('aria-expanded', String(!collapsed));
    host.dataset.snfOpen = collapsed ? '0' : '1';
    host.style.display = collapsed ? 'none' : 'block';
    if (!collapsed) {
      host.style.top = '56px';
      host.style.bottom = 'auto';
      host.style.left = '50%';
      host.style.transform = 'translateX(-50%)';
    }
    try { localStorage.setItem(key + '-collapsed', String(collapsed)); } catch {}
    if (focus && !collapsed) root.querySelector('#close').focus();
  }
  setCollapsed(true, false);
  window.__SNF_OPEN_TWEAKS__ = function () { setCollapsed(false, true); };
  if (window.SNF && SNF.addPanelItem) SNF.addPanelItem('Tweaks', function () { if (SNF.openPanel) SNF.openPanel(false); setCollapsed(false, true); }, { id: 'tweaks', top: true });
  launcher.onclick = event => {
    event.stopPropagation();
    if (event.detail !== 0 && Date.now() < suppressClickUntil) return;
    setCollapsed(false);
  };
  root.querySelector('#close').onclick = () => setCollapsed(true);
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); setCollapsed(true); }
  });
  activitySlider.value = cutoffIndex;
  function updateActivityLabel() {
    activityLabel.textContent = labels[cutoffIndex];
    activitySlider.setAttribute('aria-valuetext', labels[cutoffIndex]);
    launcher.textContent = 'Tweaks · ' + labels[cutoffIndex];
  }
  updateActivityLabel();
  spacingMode.value = enabled ? (anyZoom ? 'any-zoom' : 'automatic') : 'manual';
  // Run imports in the PAGE realm so they reuse the site's existing module
  // instances. Importing in the userscript sandbox would patch a separate copy.
  const channel = 'sniffies-spacing-' + crypto.randomUUID();
  function sendBridge(dispose = false) {
    document.dispatchEvent(new CustomEvent(channel + '-config', { detail: JSON.stringify({ anyZoom, cutoff: cutoffs[cutoffIndex], highlightTravel, highlightVisiting, dispose }) }));
  }
  function onBridge(event) {
    try {
      const result = JSON.parse(event.detail);
      bridgeReady = result.ready === true;
      bridgeMessage = result.message;
      updateStatus(bridgeMessage);
      if (bridgeReady) { sendBridge(); attach(); refresh(true); schedule(); }
    } catch {}
  }
  document.addEventListener(channel + '-status', onBridge);
  const onActivity = event => {
    try {
      const result = JSON.parse(event.detail);
      activityStatus.textContent = result.captured ? `Showing ${result.total - result.hidden} of ${result.total} profiles${result.unknown ? ` · ${result.unknown} unknown` : ''}` : 'Waiting for profile activity data…';
      if (result.changed) scheduleBackground();
    } catch {}
  };
  document.addEventListener(channel + '-activity', onActivity);
  let filterPending;
  function scheduleFilterRefresh() {
    clearTimeout(filterPending);
    filterPending = setTimeout(() => refresh(true), Math.max(900, 4100 - (Date.now() - lastRequest)));
  }
  function scheduleBackground() {
    // Batch incoming profiles and activity changes. A busy feed must not keep
    // cancelling/restarting the simulation, or postpone its refresh forever.
    if (!enabled || stopped || backgroundPending) return;
    backgroundPending = setTimeout(() => {
      backgroundPending = undefined;
      refresh();
    }, Math.max(8000, 30000 - (Date.now() - lastRequest)));
  }
  function installPageBridge(channel) {
    let original, prototype, replacement, force = false, disposed = false;
    let cutoff = null, highlightTravel = false, instance, records = new Map(), collecting, captured = false, activityTimer;
    let highlightVisiting = false;
    // The November build moved the map into mapEngine.read(). Share its
    // reference with our userscript realm under this run's private channel.
    function captureMap(service) {
      instance = service;
      let current;
      try {
        current = typeof service.mapEngine?.read === 'function'
          ? service.mapEngine.read(map => map) : window.map;
      } catch {}
      if (current && typeof current.on === 'function' && typeof current.off === 'function' && typeof current.fire === 'function') {
        window[channel] = current;
      } else delete window[channel];
      return current;
    }
    const patches = [];
    const hidden = new Set();
    const travelMarked = new Set();
    const visitingMarked = new Set();
    const attribute = 'data-' + channel + '-hidden';
    const travelAttribute = 'data-' + channel + '-travel';
    const visitingAttribute = 'data-' + channel + '-visiting';
    const style = document.createElement('style');
    style.textContent = `[${attribute}]{display:none!important}
      [${travelAttribute}] .marker-avatar{border-color:#57c995!important;outline:2px solid #57c995!important;outline-offset:0}
      [${visitingAttribute}] .marker-avatar{border-color:#b18bea!important;outline:2px solid #b18bea!important;outline-offset:0}`;
    document.head.append(style);
    function activity(user) {
      // Same rule as the inspected User model: connectUpdateTime falls back
      // to disconnectTime, and live means connectUpdateTime > disconnectTime.
      const data = user?.data;
      if (!data) return null;
      const disconnected = data.disconnectTime ? new Date(data.disconnectTime).getTime() : null;
      const connected = data.connectUpdateTime ? new Date(data.connectUpdateTime).getTime() : disconnected;
      if (connected === null || !Number.isFinite(connected)) return null;
      return { live: connected > disconnected, minutes: Math.max(0, (Date.now() - connected) / 60000) };
    }
    function isHidden(id) {
      const value = activity(records.get(id));
      return cutoff !== null && !!value && !value.live && (cutoff === 0 || value.minutes > cutoff);
    }
    function isVisiting(user) {
      const home = user?.data?.homeLocation;
      const point = user?.data?.location?.coordinates;
      const origin = home?.coordinates;
      if (!home?.city || !Array.isArray(point) || !Array.isArray(origin) ||
          ![point[0], point[1], origin[0], origin[1]].every(Number.isFinite)) return false;
      // Match the site's great-circle calculation and 50-mile threshold.
      const radians = degrees => degrees * Math.PI / 180;
      const a = radians(origin[1]), b = radians(point[1]);
      const cosine = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(radians(origin[0] - point[0]));
      return Math.acos(Math.max(-1, Math.min(1, cosine))) * 180 / Math.PI * 60 * 1.1515 > 50;
    }
    function applyFilter() {
      if (disposed) return;
      let total = 0, unknown = 0, hiddenCount = 0, changed = false;
      const present = new Set();
      for (const marker of document.querySelectorAll('[data-testid="markerUserContainer"]')) {
        const target = marker.closest('.maplibregl-marker') || marker;
        present.add(target);
        total++;
        if (!activity(records.get(marker.id))) unknown++;
        const hide = isHidden(marker.id);
        const traveling = highlightTravel && records.get(marker.id)?.data?.options?.isInTravelMode === true;
        if (traveling) { target.setAttribute(travelAttribute, ''); travelMarked.add(target); }
        else { target.removeAttribute(travelAttribute); travelMarked.delete(target); }
        const visiting = highlightVisiting && !traveling && isVisiting(records.get(marker.id));
        if (visiting) { target.setAttribute(visitingAttribute, ''); visitingMarked.add(target); }
        else { target.removeAttribute(visitingAttribute); visitingMarked.delete(target); }
        if (hide) hiddenCount++;
        if (hide !== target.hasAttribute(attribute)) changed = true;
        if (hide) { target.setAttribute(attribute, ''); hidden.add(target); }
        else { target.removeAttribute(attribute); hidden.delete(target); }
      }
      for (const target of hidden) if (!present.has(target)) { target.removeAttribute(attribute); hidden.delete(target); }
      for (const target of travelMarked) if (!present.has(target)) { target.removeAttribute(travelAttribute); travelMarked.delete(target); }
      for (const target of visitingMarked) if (!present.has(target)) { target.removeAttribute(visitingAttribute); visitingMarked.delete(target); }
      document.dispatchEvent(new CustomEvent(channel + '-activity', { detail: JSON.stringify({ total, unknown, hidden: hiddenCount, changed, captured }) }));
    }
    function readCurrent() {
      if (disposed) return;
      // The native method synchronously selects its current marker store. It
      // builds a list only; it does not move markers or request network data.
      if (instance) { try { instance.getArrayOfClusterableMarkers(); } catch {} }
      applyFilter();
    }
    const report = (ready, message) => document.dispatchEvent(new CustomEvent(channel + '-status', { detail: JSON.stringify({ ready, message }) }));
    const configure = event => {
      try {
        const config = JSON.parse(event.detail);
        force = config.anyZoom === true;
        highlightTravel = config.highlightTravel === true;
        highlightVisiting = config.highlightVisiting === true;
        cutoff = Number.isFinite(config.cutoff) && config.cutoff >= 0 ? config.cutoff : null;
        if (config.dispose) {
          disposed = true;
          force = false;
          if (prototype?.isForced === replacement) prototype.isForced = original;
          for (const [name, previous, wrapped] of patches) if (prototype[name] === wrapped) prototype[name] = previous;
          clearInterval(activityTimer);
          for (const target of hidden) target.removeAttribute(attribute);
          for (const target of travelMarked) target.removeAttribute(travelAttribute);
          travelMarked.clear();
          for (const target of visitingMarked) target.removeAttribute(visitingAttribute);
          visitingMarked.clear();
          hidden.clear(); records.clear(); instance = undefined; style.remove();
          delete window[channel];
          document.removeEventListener(channel + '-config', configure);
        } else readCurrent();
      } catch {}
    };
    document.addEventListener(channel + '-config', configure);
    (async () => {
      // Prefer inspected builds, then identify the service by source signatures
      // in same-origin chunks the page has already requested. Read source before
      // importing so unrelated/preloaded modules are not executed by discovery.
      let url;
      const inspected = new Set();
      const knownModule = /\/chunk-(?:FUPP2F3U|HA7WKPLR|Q4DD3IGR)\.js$/;
      function loadedChunks() {
        return [...new Set(performance.getEntriesByType('resource').map(entry => entry.name))].filter(name => {
          try {
            const parsed = new URL(name);
            return parsed.origin === location.origin && /\/chunk-[A-Z0-9]+\.js$/.test(parsed.pathname);
          } catch { return false; }
        });
      }
      async function matchesServiceSource(name) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5000);
        try {
          if (window.SNF && window.SNF.api && window.SNF.api.safeMode && window.SNF.api.safeMode()) return false;
          const response = await fetch(name, { cache: 'force-cache', credentials: 'omit', signal: controller.signal });
          if (!response.ok) return false;
          const source = await response.text();
          return ['getArrayOfClusterableMarkers', 'getArrayOfCollidableMarkers', 'markerShouldBeSmall', 'isForced', 'setClusters']
            .every(method => new RegExp('\\b' + method + '\\s*\\(').test(source));
        } catch { return false; }
        finally { clearTimeout(timeout); }
      }
      for (let attempt = 0; attempt < 20 && !disposed; attempt++) {
        const chunks = loadedChunks();
        url = chunks.find(name => knownModule.test(new URL(name).pathname));
        if (url) break;
        const pending = chunks.filter(name => !inspected.has(name));
        for (let index = 0; index < pending.length && !disposed; index += 4) {
          const batch = pending.slice(index, index + 4);
          batch.forEach(name => inspected.add(name));
          const matches = await Promise.all(batch.map(matchesServiceSource));
          url = batch.find((name, i) => matches[i]);
          if (url) break;
        }
        if (url) break;
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      if (disposed) return;
      if (!url) { report(false, 'Spacing/activity adapter unavailable: service module not found.'); return; }
      const exports = await import(url);
      if (disposed) return;
      const candidates = Object.values(exports).filter(value => typeof value === 'function' &&
        typeof value.prototype?.isForced === 'function' &&
        typeof value.prototype?.getArrayOfCollidableMarkers === 'function' &&
        typeof value.prototype?.getArrayOfClusterableMarkers === 'function' &&
        typeof value.prototype?.markerShouldBeSmall === 'function' &&
        typeof value.prototype?.setClusters === 'function');
      if (candidates.length !== 1) { report(false, 'Spacing/activity adapter unavailable: service methods changed.'); return; }
      prototype = candidates[0].prototype;
      original = prototype.isForced;
      replacement = function (...args) {
        // Change only the native zoom gate, not getZoom, projection, clustering,
        // marker data, simulation strength, or viewport bounds.
        const current = captureMap(this);
        return force && current ? true : Reflect.apply(original, this, args);
      };
      prototype.isForced = replacement;
      function patch(name, wrap) {
        const previous = prototype[name], wrapped = wrap(previous);
        patches.push([name, previous, wrapped]);
        prototype[name] = wrapped;
      }
      patch('setClusters', previous => function (...args) {
        captureMap(this);
        return Reflect.apply(previous, this, args);
      });
      patch('markerShouldBeSmall', previous => function (marker, ...args) {
        if (collecting && marker?.user?._id) collecting.set(marker.user._id, marker.user);
        return Reflect.apply(previous, this, [marker, ...args]);
      });
      patch('getArrayOfClusterableMarkers', previous => function (...args) {
        captureMap(this);
        const outer = collecting;
        collecting = new Map();
        try {
          const result = Reflect.apply(previous, this, args);
          records = collecting;
          captured = true;
          return result;
        } finally { collecting = outer; }
      });
      patch('getArrayOfCollidableMarkers', previous => function (...args) {
        const result = Reflect.apply(previous, this, args);
        applyFilter();
        return cutoff === null ? result : result.filter(marker => !isHidden(marker.id));
      });
      activityTimer = setInterval(readCurrent, 3000);
      report(true, 'Native spacing and activity adapter ready.');
    })().catch(() => report(false, 'Zoom override could not load. Native-range refresh is still available.'));
  }
  const bridgeScript = document.createElement('script');
  bridgeScript.type = 'module';
  const nonce = document.querySelector('script[nonce]')?.nonce;
  if (nonce) bridgeScript.nonce = nonce;
  bridgeScript.textContent = `(${installPageBridge.toString()})(${JSON.stringify(channel)});`;
  (document.head || document.documentElement).append(bridgeScript);
  bridgeScript.remove();
  const bridgeTimeout = setTimeout(() => {
    if (!bridgeReady && !stopped) {
      bridgeMessage = 'Zoom override not ready (possibly blocked by page security). Native-range refresh remains available.';
      updateStatus(bridgeMessage);
    }
  }, 15000);
  function isMoving() {
    try { return !!(map?.isMoving?.() || map?.isZooming?.()); } catch { return true; }
  }
  function updateStatus(message) {
    status.textContent = message || (map ? `${enabled ? 'Automatic refresh on' : 'Automatic refresh off'} · requests: ${requests}` : 'Waiting for the map… Zoom once if the map is already loaded.');
  }
  function refresh(manual = false) {
    if (stopped || !map || (!manual && !enabled) || document.hidden) return;
    if (isMoving()) { updateStatus('Waiting for map movement to finish…'); return; }
    // Avoid repeatedly cancelling the site's scheduled/animated collision run.
    if (Date.now() - lastRequest < 4000) return;
    try {
      const zoom = map.getZoom();
      if ((zoom < 12 || zoom > 22) && !(anyZoom && bridgeReady)) {
        updateStatus(anyZoom ? bridgeMessage : 'Enable “Allow spacing at any zoom” to refresh here.');
        return;
      }
      // Verified saved code: rotateEnd -> MAP_ROTATION_UPDATED -> setClusters
      // -> handleCollisions. No bearing, center, or zoom change is made here.
      map.fire('rotateend', { sniffiesTweak: true });
      lastRequest = Date.now();
      clearTimeout(backgroundPending);
      backgroundPending = undefined;
      requests++;
      updateStatus();
    } catch { updateStatus('Native refresh failed. Reload or disable the tweak.'); }
  }
  function schedule() {
    clearTimeout(pending);
    if (enabled && !stopped) pending = setTimeout(() => refresh(), Math.max(1500, 4100 - (Date.now() - lastRequest)));
  }
  function detach() {
    for (const [name, callback] of bindings.splice(0)) {
      try { map.off(name, callback); } catch {}
    }
    map = undefined;
  }
  function attach() {
    let current;
    try { current = page[channel] || page.map; } catch { return; }
    if (current === map) return;
    detach();
    if (!current || typeof current.on !== 'function' || typeof current.off !== 'function' || typeof current.fire !== 'function') return;
    map = current;
    // Do not listen to rotateend: it is the native trigger we emit ourselves.
    for (const name of ['moveend', 'zoomend']) {
      map.on(name, schedule);
      bindings.push([name, schedule]);
    }
    updateStatus();
    schedule();
  }
  const observer = new MutationObserver(records => {
    const relevant = records.some(record => [...record.addedNodes, ...record.removedNodes].some(node =>
      node.nodeType === 1 && (node.matches?.('[data-testid="markerUserContainer"], app-marker-user-content, .maplibregl-marker') ||
        node.querySelector?.('[data-testid="markerUserContainer"], app-marker-user-content, .maplibregl-marker'))));
    if (relevant) scheduleBackground();
  });
  // Exclude style/transform mutations so the native simulation cannot trigger itself.
  observer.observe(document.body, { subtree: true, childList: true });
  spacingMode.onchange = () => {
    enabled = spacingMode.value !== 'manual';
    anyZoom = spacingMode.value !== 'automatic';
    try {
      localStorage.setItem(key, String(enabled));
      localStorage.setItem(key + '-any-zoom', String(anyZoom));
    } catch {}
    clearTimeout(pending);
    clearTimeout(backgroundPending);
    backgroundPending = undefined;
    sendBridge();
    updateStatus(anyZoom && !bridgeReady ? bridgeMessage : undefined);
    schedule();
  };
  activitySlider.oninput = () => {
    cutoffIndex = Number(activitySlider.value);
    updateActivityLabel();
    try { localStorage.setItem(key + '-activity-v2', String(cutoffIndex)); } catch {}
    sendBridge();
    scheduleFilterRefresh();
  };
  travelCheckbox.onchange = () => {
    highlightTravel = travelCheckbox.checked;
    try { localStorage.setItem(key + '-travel-ring', String(highlightTravel)); } catch {}
    sendBridge();
  };
  visitingCheckbox.onchange = () => {
    highlightVisiting = visitingCheckbox.checked;
    try { localStorage.setItem(key + '-visiting-ring', String(highlightVisiting)); } catch {}
    sendBridge();
  };
  root.querySelector('#refresh').onclick = () => { attach(); refresh(true); };
  const poll = setInterval(() => { attach(); }, 2000);
  function stop() {
    panelResize.disconnect();
    window.removeEventListener('resize', placePanel);
    stopped = true;
    sendBridge(true);
    clearTimeout(bridgeTimeout);
    clearTimeout(filterPending);
    document.removeEventListener(channel + '-status', onBridge);
    document.removeEventListener(channel + '-activity', onActivity);
    clearTimeout(pending); clearTimeout(backgroundPending); clearInterval(poll);
    observer.disconnect(); detach(); host.remove();
  }
  window.addEventListener('pagehide', event => { if (!event.persisted) stop(); });
  attach();
})();
