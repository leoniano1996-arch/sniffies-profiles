// ==UserScript==
// @name         Ubicaciones
// @summary      Sustituye el botón de descargar la app por un selector de ubicaciones con GPS y cambio opcional por API.
// @description  Reutiliza el botón de instalar la app en la barra inferior para abrir «Ubicaciones». Guarda ubicaciones con nombre, busca con Nominatim, guarda historial de 20 usos y mueve el mapa con flyTo. Incluye el override de geolocalización y un modo opcional (apagado por defecto) para cambiar la ubicación mediante PUT /api/visitor/current/location con aviso de riesgo de suspensión, confirmación previa y límite de 1 cambio cada 60 s. El indicador de ubicación activa vive en la pestaña Ubicaciones y en el panel del logo (sin puntos flotantes sobre el contenido). Depende de Núcleo y API compartida.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;

  var LIST_KEY = 'snf.locations.v1';
  var STATE_KEY = 'snf.locstate.v1';
  var API_COOLDOWN_MS = 60000;

  var list = SNF.storage.get(LIST_KEY, []) || [];
  if (!Array.isArray(list)) list = [];
  var state = Object.assign({ activeId: '', override: false, apiLocation: false, apiApplied: null, lastApiPutAt: 0, history: [] }, SNF.storage.get(STATE_KEY, {}) || {});
  if (!Array.isArray(state.history)) state.history = [];

  var realGeo = null;
  var watches = {};
  var watchSeq = 1;

  function enabled() { return SNF.settings.get('locations', true) !== false; }
  function saveList() { SNF.storage.set(LIST_KEY, list); }
  function saveState() { SNF.storage.set(STATE_KEY, state); syncStatusUi(); }
  function active() {
    for (var i = 0; i < list.length; i++) if (list[i].id === state.activeId) return list[i];
    return null;
  }

  function remember(loc) {
    state.history = state.history.filter(function (h) { return h.id !== loc.id; });
    state.history.unshift({ id: loc.id, name: loc.name, lat: loc.lat, lng: loc.lng, t: Date.now() });
    if (state.history.length > 20) state.history.length = 20;
    saveState();
  }

  function mapCenter() {
    var maps = SNF.maps ? SNF.maps() : [];
    var map = maps[0];
    if (!map || !map.getCenter) return null;
    try {
      var c = map.getCenter();
      return { lat: c.lat, lng: c.lng };
    } catch (e) { return null; }
  }

  function fly(loc) {
    var maps = SNF.maps ? SNF.maps() : [];
    maps.forEach(function (map) {
      try {
        if (map.flyTo) map.flyTo({ center: [loc.lng, loc.lat] });
        else if (map.jumpTo) map.jumpTo({ center: [loc.lng, loc.lat] });
      } catch (e) {}
    });
  }

  function fakePosition(loc) {
    return {
      coords: {
        latitude: loc.lat,
        longitude: loc.lng,
        accuracy: 18,
        altitude: null,
        altitudeAccuracy: null,
        heading: null,
        speed: null
      },
      timestamp: Date.now()
    };
  }

  function installGeo() {
    if (!navigator.geolocation || realGeo) return;
    realGeo = {
      get: navigator.geolocation.getCurrentPosition.bind(navigator.geolocation),
      watch: navigator.geolocation.watchPosition.bind(navigator.geolocation),
      clear: navigator.geolocation.clearWatch.bind(navigator.geolocation)
    };
    navigator.geolocation.getCurrentPosition = function (ok, err, opts) {
      var loc = active();
      if (state.override && loc) {
        setTimeout(function () { try { ok(fakePosition(loc)); } catch (e) {} }, 0);
        return;
      }
      return realGeo.get(ok, err, opts);
    };
    navigator.geolocation.watchPosition = function (ok, err, opts) {
      var loc = active();
      if (state.override && loc) {
        var id = watchSeq++;
        watches[id] = setInterval(function () {
          var cur = active();
          if (state.override && cur) { try { ok(fakePosition(cur)); } catch (e) {} }
        }, 4000);
        setTimeout(function () { try { ok(fakePosition(loc)); } catch (e) {} }, 0);
        return id;
      }
      return realGeo.watch(ok, err, opts);
    };
    navigator.geolocation.clearWatch = function (id) {
      if (watches[id]) { clearInterval(watches[id]); delete watches[id]; return; }
      return realGeo.clear(id);
    };
  }
  installGeo();

  function locationApiBlocked() {
    if (!SNF.api || !SNF.api.safeMode || SNF.api.safeMode()) return true;
    return false;
  }
  function applyApiLocation(lat, lng, label, isRestore) {
    if (SNF.api && SNF.api.fallback) {
      if (SNF.api.safeMode()) {
        SNF.toast('Modo seguro activado: solo funciones visuales.');
        return Promise.resolve(false);
      }
      if (SNF.api.unavailable('PUT', '/api/visitor/current/location')) {
        SNF.toast('La API cambió; usando la página');
        return Promise.resolve(false);
      }
    }
    if (!SNF.api) { SNF.toast('API compartida no disponible'); return Promise.resolve(false); }
    var elapsed = Date.now() - (state.lastApiPutAt || 0);
    if (elapsed < API_COOLDOWN_MS) {
      var wait = Math.ceil((API_COOLDOWN_MS - elapsed) / 1000);
      SNF.toast('Espera ' + wait + ' s antes de otro cambio de ubicación por API');
      return Promise.resolve(false);
    }
    var msg = isRestore
      ? ('¿Restaurar tu ubicación real (' + lat.toFixed(4) + ', ' + lng.toFixed(4) + ') en Sniffies vía API?')
      : ('⚠ Riesgo de suspensión de cuenta.\n¿Cambiar tu ubicación en Sniffies a «' + label + '» (' + lat.toFixed(4) + ', ' + lng.toFixed(4) + ') vía API?');
    if (!window.confirm(msg)) return Promise.resolve(false);

    // ~3 m jitter matching Sniffies' virtual/physical pair
    var dLat = 0.000027;
    var dLng = -0.000026;
    var payload = {
      virtualLocation: { lat: Number(lat), lng: Number(lng) },
      physicalLocation: { lat: Number((lat + dLat).toFixed(7)), lng: Number((lng + dLng).toFixed(7)) },
      homeDistanceInMiles: 0.000279
    };
    return SNF.api.request('PUT', '/api/visitor/current/location', { body: payload }).then(function (r) {
      if (!r.ok) {
        SNF.toast(r.message || 'No se pudo cambiar la ubicación por API');
        return false;
      }
      state.lastApiPutAt = Date.now();
      state.apiApplied = isRestore ? null : { name: label, lat: lat, lng: lng, at: Date.now() };
      saveState();
      SNF.toast(isRestore ? 'Ubicación real restaurada' : ('Ubicación aplicada por API: ' + label));
      return true;
    });
  }

  function style() {
    if (document.getElementById('snf-loc-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-loc-style';
    st.textContent = [
      'button.snf-loc-tab{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-family:inherit;background:transparent;border:0}',
      'button.snf-loc-tab .snf-loc-pin{font-size:22px;line-height:1;color:#d4d9e4}',
      'button.snf-loc-tab.snf-loc-on .snf-loc-pin{color:#e6c98a}',
      'button.snf-loc-tab .snf-loc-dot{display:none;position:absolute;top:5px;right:10px;width:7px;height:7px;border-radius:50%;background:#e6c98a;box-shadow:0 0 0 2px rgba(7,16,30,.9)}',
      'button.snf-loc-tab.snf-loc-on .snf-loc-dot{display:block}',
      'button.snf-loc-tab .snf-loc-label{font-size:9px;line-height:1.1;color:#d4d9e4;font-family:inherit}',
      '#snf-loc-sheet{position:fixed;inset:0;z-index:2147483500;background:rgba(7,16,30,.6);display:flex;align-items:flex-end;font-family:Roboto,RedactionSquare,sans-serif}',
      '#snf-loc-sheet .snf-loc-card{width:100%;max-height:82vh;overflow:auto;background:rgba(15,30,53,.97);color:#d4d9e4;border-top:1px solid rgba(230,201,138,.25);border-radius:16px 16px 0 0;padding:12px 12px 22px;box-shadow:0 -8px 28px rgba(0,0,0,.4);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}',
      '#snf-loc-sheet h3{margin:2px 4px 10px;font-size:16px;font-weight:600;color:#e6c98a;display:flex;justify-content:space-between;align-items:center}',
      '#snf-loc-sheet .snf-loc-item{display:flex;align-items:center;gap:10px;padding:10px;margin-bottom:8px;border-radius:12px;background:rgba(7,16,30,.72);border:1px solid rgba(255,255,255,.1);cursor:pointer}',
      '#snf-loc-sheet .snf-loc-item.snf-active{border-color:#e6c98a}',
      '#snf-loc-sheet .snf-loc-meta{flex:1;min-width:0}',
      '#snf-loc-sheet .snf-loc-name{color:#fff;font-size:14px}',
      '#snf-loc-sheet .snf-loc-sub{font-size:11px;color:#aebcd0}',
      '#snf-loc-sheet .snf-loc-check{color:#e6c98a;width:18px}',
      '#snf-loc-sheet button.snf-loc-btn{width:100%;margin-top:6px;border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(7,16,30,.82);color:#d4d9e4;padding:9px;min-height:40px;font:13px inherit;cursor:pointer}',
      '#snf-loc-sheet button.snf-loc-btn.snf-gold{border-color:rgba(230,201,138,.55);color:#e6c98a;background:rgba(230,201,138,.1)}',
      '#snf-loc-sheet input[type=text],#snf-loc-sheet input[type=search]{width:100%;box-sizing:border-box;margin:4px 0;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#07101e;color:#fff;padding:8px;font:13px inherit}',
      '#snf-loc-sheet label{display:flex;gap:8px;align-items:flex-start;margin:8px 2px;font-size:13px;line-height:1.35}',
      '.snf-loc-warn{font-size:11px;color:#ffcc00;background:rgba(255,204,0,.08);border:1px solid rgba(255,204,0,.28);border-radius:8px;padding:7px 9px;margin:6px 0}',
      '.snf-loc-status{font-size:12px;color:#e6c98a;padding:6px 8px;border-radius:8px;background:rgba(230,201,138,.1);border:1px solid rgba(230,201,138,.3);margin-bottom:6px;cursor:pointer}',
      '.snf-hide-pwa{display:none!important}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function downloadButtons() {
    return document.querySelectorAll('#lower-nav-zone button[data-testid="pwaInstallationLowerNavIcon"], #lower-nav-zone button.pwa-installation-nav, button.pwa-installation-nav');
  }

  function restore(btn) {
    if (!btn.dataset.snfLocTab) return;
    if (btn.dataset.snfOrigHtml != null) btn.innerHTML = btn.dataset.snfOrigHtml;
    if (btn.dataset.snfOrigAria != null) btn.setAttribute('aria-label', btn.dataset.snfOrigAria);
    btn.classList.remove('snf-loc-tab', 'snf-loc-on');
    delete btn.dataset.snfLocTab;
  }

  function isSimulatedActive() {
    return !!((state.override && active()) || state.apiApplied);
  }

  function statusSummary() {
    var parts = [];
    if (state.apiApplied) parts.push('API: ' + state.apiApplied.name);
    if (state.override && active()) parts.push('GPS: ' + active().name);
    return parts.length ? ('● Ubicación activa · ' + parts.join(' · ')) : 'Ubicación real';
  }

  function paint(btn) {
    if (!enabled()) { restore(btn); return; }
    if (btn.dataset.snfOrigHtml == null) btn.dataset.snfOrigHtml = btn.innerHTML;
    if (btn.dataset.snfOrigAria == null) btn.dataset.snfOrigAria = btn.getAttribute('aria-label') || '';
    if (btn.dataset.snfLocTab !== '1') {
      btn.dataset.snfLocTab = '1';
      btn.classList.add('snf-loc-tab');
      btn.removeAttribute('disabled');
      btn.setAttribute('aria-label', 'Ubicaciones');
    }
    var sim = isSimulatedActive();
    btn.classList.toggle('snf-loc-on', sim);
    var tip = statusSummary();
    if (btn.title !== tip) btn.title = tip;
    if (!btn.querySelector('.snf-loc-pin')) {
      btn.innerHTML = '<span class="snf-loc-dot" aria-hidden="true"></span><span class="snf-loc-pin" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg></span><span class="snf-loc-label">Ubicaciones</span>';
    }
  }

  function hideMenuEntry() {
    document.querySelectorAll('[data-testid="pwaInstallationMenuAnchor"]').forEach(function (el) {
      var row = el.closest('a, button, li, .menu-item, [class*="menu"]') || el;
      row.classList.toggle('snf-hide-pwa', enabled());
    });
    if (!enabled()) return;
    document.querySelectorAll('app-top-menu a, app-top-menu button, app-top-menu li, #top-menu-container a, #top-menu-container button').forEach(function (el) {
      if ((el.textContent || '').trim() === 'Obtén la app de Sniffies' && !el.closest('#lower-nav-zone')) {
        el.classList.add('snf-hide-pwa');
      }
    });
  }

  function closeSheet() {
    var s = document.getElementById('snf-loc-sheet');
    if (s) s.remove();
    SNF.unregisterSheet('locations');
  }

  function fmt(t) {
    try { return new Date(t).toLocaleString(SNF.locale ? SNF.locale() : 'es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
    catch (e) { return ''; }
  }

  function selectLoc(loc) {
    state.activeId = loc.id;
    saveState();
    remember(loc);
    fly(loc);
    if (state.apiLocation) {
      applyApiLocation(loc.lat, loc.lng, loc.name, false).then(function () { openSheet(); });
    } else {
      openSheet();
    }
  }

  function askName(initial, cb) {
    var name = window.prompt('Nombre de la ubicación', initial || '');
    if (name == null) return;
    name = name.trim();
    if (!name) return;
    cb(name);
  }

  function saveCurrent() {
    function done(coords) {
      askName('Ubicación ' + (list.length + 1), function (name) {
        var loc = { id: 'loc_' + Date.now(), name: name, lat: Number(coords.lat.toFixed(6)), lng: Number(coords.lng.toFixed(6)), t: Date.now() };
        list.unshift(loc);
        saveList();
        selectLoc(loc);
      });
    }
    var c = mapCenter();
    if (c) { done(c); return; }
    if (realGeo) {
      realGeo.get(function (p) { done({ lat: p.coords.latitude, lng: p.coords.longitude }); }, function () { SNF.toast('No hay mapa ni GPS'); });
    } else {
      SNF.toast('No hay mapa ni GPS');
    }
  }

  function search(q, box) {
    box.innerHTML = '<div class="snf-loc-sub">Buscando…</div>';
    if (!SNF.api || (SNF.api.safeMode && SNF.api.safeMode())) {
      box.textContent = SNF.lang && SNF.lang() === 'en' ? 'Safe mode is on: visual features only.' : 'Modo seguro activado: solo funciones visuales.';
      return;
    }
    var raw = '[]';
    try { if (SNF.bridge && SNF.bridge.geocode) raw = SNF.bridge.geocode(q); } catch (e) {}
    var rows = [];
    try { rows = JSON.parse(raw) || []; } catch (e) {}
    box.innerHTML = '';
    if (!rows.length) {
      box.innerHTML = '<div class="snf-loc-sub">Sin resultados</div>';
      return;
    }
    rows.forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'snf-loc-btn';
      b.textContent = r.display_name || (r.lat + ', ' + r.lon);
      b.onclick = function () {
        var lat = parseFloat(r.lat), lng = parseFloat(r.lon);
        askName((r.display_name || '').split(',')[0], function (name) {
          var loc = { id: 'loc_' + Date.now(), name: name, lat: lat, lng: lng, t: Date.now() };
          list.unshift(loc);
          saveList();
          selectLoc(loc);
        });
      };
      box.appendChild(b);
    });
  }

  function longPress(el, fn) {
    var timer = null;
    el.addEventListener('pointerdown', function () {
      timer = setTimeout(function () { timer = null; fn(); }, 550);
    });
    el.addEventListener('pointerup', function () { if (timer) clearTimeout(timer); });
    el.addEventListener('pointerleave', function () { if (timer) clearTimeout(timer); });
  }

  function actions(loc) {
    var choice = window.prompt('Renombrar o escribe BORRAR para eliminar:', loc.name);
    if (choice == null) return;
    if (choice.trim().toUpperCase() === 'BORRAR' || choice.trim().toUpperCase() === 'DELETE') {
      list = list.filter(function (x) { return x.id !== loc.id; });
      if (state.activeId === loc.id) state.activeId = '';
      saveList(); saveState(); openSheet();
      return;
    }
    if (choice.trim()) { loc.name = choice.trim(); saveList(); openSheet(); }
  }

  function returnToRealLocation() {
    var hadApi = !!state.apiApplied;
    state.override = false;
    state.apiLocation = false;
    state.apiApplied = null;
    saveState();
    sync();
    if (realGeo) {
      realGeo.get(function (p) {
        var real = { lat: p.coords.latitude, lng: p.coords.longitude };
        fly(real);
        if (hadApi) {
          applyApiLocation(real.lat, real.lng, 'Mi ubicación real', true).then(function () { openSheet(); });
        } else {
          SNF.toast('Volviste a tu ubicación real');
          openSheet();
        }
      }, function () {
        SNF.toast('Override desactivado (GPS no disponible)');
        openSheet();
      });
    } else {
      SNF.toast('Override desactivado');
      openSheet();
    }
  }

  function openSheet() {
    style();
    closeSheet();
    if (SNF.openPanel) SNF.openPanel(false);
    var sheet = document.createElement('div');
    sheet.id = 'snf-loc-sheet';
    sheet.addEventListener('click', function (e) { if (e.target === sheet) closeSheet(); });
    var card = document.createElement('div');
    card.className = 'snf-loc-card';

    var h = document.createElement('h3');
    var hText = document.createElement('span');
    hText.textContent = 'Ubicaciones';
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'snf-mini';
    closeBtn.style.cssText = 'min-height:32px;padding:4px 10px';
    closeBtn.textContent = '×';
    closeBtn.onclick = closeSheet;
    h.appendChild(hText);
    h.appendChild(closeBtn);
    card.appendChild(h);

    var stBox = document.createElement('div');
    stBox.className = 'snf-loc-status';
    stBox.textContent = statusSummary();
    card.appendChild(stBox);

    if (!list.length) {
      var emp = document.createElement('div');
      emp.className = 'snf-loc-sub';
      emp.style.marginBottom = '8px';
      emp.textContent = 'Todavía no tienes ubicaciones guardadas.';
      card.appendChild(emp);
    }
    list.forEach(function (loc) {
      var it = document.createElement('div');
      it.className = 'snf-loc-item' + (state.activeId === loc.id ? ' snf-active' : '');
      var ck = document.createElement('div');
      ck.className = 'snf-loc-check';
      ck.textContent = state.activeId === loc.id ? '✓' : '';
      var meta = document.createElement('div');
      meta.className = 'snf-loc-meta';
      var nm = document.createElement('div');
      nm.className = 'snf-loc-name';
      nm.textContent = loc.name;
      var sub = document.createElement('div');
      sub.className = 'snf-loc-sub';
      sub.textContent = loc.lat.toFixed(4) + ', ' + loc.lng.toFixed(4) + ' · mantén pulsado para editar';
      meta.appendChild(nm); meta.appendChild(sub);
      it.appendChild(ck); it.appendChild(meta);
      it.addEventListener('click', function () { selectLoc(loc); });
      longPress(it, function () { actions(loc); });
      card.appendChild(it);
    });

    var add = document.createElement('button');
    add.type = 'button';
    add.className = 'snf-loc-btn';
    add.textContent = '+ Guardar ubicación actual / centro del mapa';
    add.onclick = saveCurrent;
    card.appendChild(add);

    var q = document.createElement('input');
    q.type = 'search';
    q.placeholder = 'Buscar ciudad o dirección…';
    var go = document.createElement('button');
    go.type = 'button';
    go.className = 'snf-loc-btn';
    go.textContent = 'Buscar ubicación';
    var results = document.createElement('div');
    go.onclick = function () { if (q.value.trim()) search(q.value.trim(), results); };
    card.appendChild(q);
    card.appendChild(go);
    card.appendChild(results);

    // Existing geolocation override
    var lab = document.createElement('label');
    var sw = document.createElement('input');
    sw.type = 'checkbox';
    sw.checked = !!state.override;
    sw.onchange = function () {
      state.override = sw.checked;
      saveState();
      sync();
      openSheet();
    };
    lab.appendChild(sw);
    lab.appendChild(document.createTextNode('Usar como mi ubicación (override GPS local)'));
    card.appendChild(lab);

    // New opt-in API location change toggle
    var apiLab = document.createElement('label');
    var apiSw = document.createElement('input');
    apiSw.type = 'checkbox';
    apiSw.checked = !!state.apiLocation;
    apiSw.onchange = function () {
      state.apiLocation = apiSw.checked;
      saveState();
      openSheet();
    };
    apiLab.appendChild(apiSw);
    apiLab.appendChild(document.createTextNode('Cambiar ubicación por API (⚠ riesgo de suspensión de cuenta)'));
    card.appendChild(apiLab);

    if (state.apiLocation) {
      var warn = document.createElement('div');
      warn.className = 'snf-loc-warn';
      warn.textContent = '⚠ Aviso: enviar PUT /api/visitor/current/location puede provocar la suspensión de tu cuenta. Máximo 1 cambio cada 60 s y siempre con confirmación previa.';
      card.appendChild(warn);

      var applyCenter = document.createElement('button');
      applyCenter.type = 'button';
      applyCenter.className = 'snf-loc-btn snf-gold';
      applyCenter.textContent = 'Aplicar centro del mapa por API';
      applyCenter.onclick = function () {
        var c = mapCenter();
        if (!c) { SNF.toast('Abre el mapa primero'); return; }
        applyApiLocation(c.lat, c.lng, 'Centro del mapa', false).then(function () { openSheet(); });
      };
      card.appendChild(applyCenter);
    }

    var back = document.createElement('button');
    back.type = 'button';
    back.className = 'snf-loc-btn';
    back.textContent = 'Volver a mi ubicación real';
    back.onclick = returnToRealLocation;
    card.appendChild(back);

    if (state.history.length) {
      var hh = document.createElement('div');
      hh.className = 'snf-loc-sub';
      hh.style.marginTop = '10px';
      hh.textContent = 'Historial reciente';
      card.appendChild(hh);
      state.history.slice(0, 8).forEach(function (item) {
        var row = document.createElement('div');
        row.className = 'snf-loc-sub';
        row.style.padding = '3px 0';
        row.textContent = item.name + ' · ' + fmt(item.t);
        card.appendChild(row);
      });
    }

    sheet.appendChild(card);
    document.documentElement.appendChild(sheet);
    SNF.registerSheet('locations', closeSheet);
  }

  function onNav(e) {
    if (!enabled()) return;
    var btn = e.target && e.target.closest && e.target.closest('button[data-testid="pwaInstallationLowerNavIcon"], button.pwa-installation-nav, button.snf-loc-tab');
    if (!btn) return;
    e.preventDefault(); e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.type === 'click') openSheet();
  }
  document.addEventListener('click', onNav, true);
  document.addEventListener('pointerup', function (e) {
    if (!enabled()) return;
    var hit = document.elementFromPoint(e.clientX, e.clientY);
    var btn = hit && hit.closest && hit.closest('button[data-testid="pwaInstallationLowerNavIcon"], button.pwa-installation-nav, button.snf-loc-tab');
    if (!btn || !btn.disabled) return;
    e.preventDefault(); e.stopPropagation();
    openSheet();
  }, true);

  var section = null;
  var panelStatus = null;
  function syncStatusUi() {
    if (panelStatus) {
      var txt = statusSummary();
      if (panelStatus.textContent !== txt) panelStatus.textContent = txt;
      panelStatus.style.display = isSimulatedActive() ? '' : 'none';
    }
    downloadButtons().forEach(paint);
  }

  function mount() {
    if (section || !document.getElementById('snf-panel')) return;
    section = SNF.addPanelSection('Ubicaciones');
    panelStatus = document.createElement('div');
    panelStatus.className = 'snf-loc-status';
    panelStatus.onclick = openSheet;
    section.appendChild(panelStatus);
    section.appendChild(SNF.addPanelToggle('locations', 'Selector de ubicaciones', true));
    syncStatusUi();
  }

  function sync() {
    style();
    downloadButtons().forEach(paint);
    if (!enabled()) document.querySelectorAll('button.snf-loc-tab').forEach(restore);
    hideMenuEntry();
    mount();
    syncStatusUi();
  }

  SNF.onTick(sync);
  SNF.locations = { open: openSheet, close: closeSheet };
  window.__SNF_LOC__ = function () { return { list: list, state: state }; };
})();
