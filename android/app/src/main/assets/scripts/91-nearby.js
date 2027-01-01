// ==UserScript==
// @name         Perfiles cercanos
// @summary      Lista rápida de perfiles cercanos con datos completos, fotos y filtros locales.
// @description  Añade «Cercanos» al panel del logo. Consulta GET /api/visitor/current/location y POST /api/advanced-filter/search dentro de la sesión del WebView (sin cambiar tu ubicación). Permite buscar en el centro del mapa actual, filtrar por texto, en línea u ocultar chateados, ver 30 por página y abrir la ficha completa vía POST /api/user/full al tocar una tarjeta. Caché de lista 60 s y de ficha 5 min. Depende de Núcleo y API compartida.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || !SNF.api) return;

  var LIST_TTL = 60000;
  var PROF_TTL = 300000;
  var PAGE_SIZE = 30;

  var items = [];
  var shownCount = PAGE_SIZE;
  var searchText = '';
  var onlineOnly = false;
  var hideChatted = false;
  var loading = false;
  var statusMsg = '';
  var detailProfile = null;
  var detailLoading = false;
  var detailErr = '';
  var sourceLabel = 'Tu ubicación';

  function ensureStyle() {
    if (document.getElementById('snf-nearby-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-nearby-style';
    st.textContent = [
      '#snf-nearby-sheet{position:fixed;inset:0;z-index:2147483610;background:rgba(7,16,30,.97);color:#d4d9e4;display:flex;flex-direction:column;font-family:Roboto,RedactionSquare,sans-serif;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}',
      '#snf-nearby-sheet header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(230,201,138,.18);flex-shrink:0}',
      '#snf-nearby-sheet header strong{flex:1;color:#e6c98a;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.snf-nb-btn{border:1px solid rgba(255,255,255,.15);background:rgba(15,30,53,.88);color:#d4d9e4;border-radius:9px;padding:7px 10px;min-height:36px;font:13px inherit;cursor:pointer;white-space:nowrap}',
      '.snf-nb-btn.snf-gold{border-color:rgba(230,201,138,.55);color:#e6c98a;background:rgba(230,201,138,.1)}',
      '.snf-nb-bar{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0;align-items:center}',
      '.snf-nb-bar input{flex:1;min-width:130px;min-height:36px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:#0f1e35;color:#fff;padding:6px 10px;font:14px inherit}',
      '.snf-nb-chip{min-height:34px;border-radius:999px;border:1px solid rgba(230,201,138,.4);background:rgba(15,30,53,.85);color:#d4d9e4;padding:5px 10px;font:12px inherit;cursor:pointer}',
      '.snf-nb-chip[aria-pressed="true"]{background:#e6c98a;color:#07101e;font-weight:600}',
      '.snf-nb-body{flex:1;overflow:auto;padding:10px 12px 24px}',
      '.snf-nb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px}',
      '.snf-nb-card{background:rgba(15,30,53,.88);border:1px solid rgba(255,255,255,.1);border-radius:12px;overflow:hidden;cursor:pointer;display:flex;flex-direction:column}',
      '.snf-nb-photo{width:100%;aspect-ratio:1/1;background:#0a1526 center/cover no-repeat;position:relative}',
      '.snf-nb-dot{position:absolute;top:8px;right:8px;width:10px;height:10px;border-radius:50%;background:#5ee28a;box-shadow:0 0 0 2px rgba(7,16,30,.85)}',
      '.snf-nb-dist{position:absolute;bottom:6px;left:6px;background:rgba(7,16,30,.78);color:#e6c98a;border-radius:6px;padding:2px 6px;font-size:11px}',
      '.snf-nb-meta{padding:8px;display:flex;flex-direction:column;gap:3px}',
      '.snf-nb-name{color:#fff;font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.snf-nb-bio{color:#aebcd0;font-size:12px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
      '.snf-nb-status{font-size:12px;color:#aebcd0;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}',
      '.snf-nb-detail{display:flex;flex-direction:column;gap:12px;max-width:560px;margin:0 auto}',
      '.snf-nb-gallery{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px}',
      '.snf-nb-gallery img{height:220px;border-radius:10px;object-fit:cover;border:1px solid rgba(255,255,255,.12);flex-shrink:0}',
      '.snf-nb-actions{display:flex;gap:8px;flex-wrap:wrap}',
      '.snf-nb-stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}',
      '.snf-nb-stat{background:rgba(15,30,53,.85);border:1px solid rgba(255,255,255,.08);border-radius:8px;padding:6px 8px;font-size:12px}',
      '.snf-nb-stat span{display:block;color:#aebcd0;font-size:10px;text-transform:uppercase}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function mapCenter() {
    var ms = SNF.maps ? SNF.maps() : [];
    if (ms[0] && ms[0].getCenter) {
      try { var c = ms[0].getCenter(); if (c && isFinite(c.lat) && isFinite(c.lng)) return { lat: c.lat, lng: c.lng }; } catch (e) {}
    }
    return null;
  }

  function getCoords(useMapCenter) {
    if (useMapCenter) {
      var mc = mapCenter();
      if (mc) return Promise.resolve({ ok: true, coords: mc, label: 'Zona del mapa' });
      return Promise.resolve({ ok: false, message: 'No se pudo leer el centro del mapa. Mueve el mapa e inténtalo de nuevo.' });
    }
    return SNF.api.request('GET', '/api/visitor/current/location').then(function (r) {
      if (r.ok && r.data && r.data.location && Array.isArray(r.data.location.coordinates) && r.data.location.coordinates.length >= 2) {
        return { ok: true, coords: { lat: Number(r.data.location.coordinates[1]), lng: Number(r.data.location.coordinates[0]) }, label: 'Tu ubicación' };
      }
      if (r.authRequired) return r;
      var fallback = mapCenter();
      if (fallback) return { ok: true, coords: fallback, label: 'Centro del mapa' };
      return { ok: false, message: r.message || 'No se pudo obtener tu ubicación actual.' };
    });
  }

  function searchAt(coords, force) {
    if (needsPage(['/api/advanced-filter/search'])) {
      showPagePeople();
      return Promise.resolve();
    }
    var key = coords.lat.toFixed(3) + ',' + coords.lng.toFixed(3);
    var c = SNF.api.cache;
    if (!force && c.nearby && c.nearbyKey === key && (Date.now() - c.nearbyAt) < LIST_TTL) {
      loading = false;
      items = c.nearby;
      statusMsg = items.length + ' perfiles (caché)';
      render();
      return Promise.resolve();
    }
    loading = true;
    statusMsg = 'Buscando perfiles cercanos…';
    render();
    var body = {
      filters: { onlineOnly: false },
      physicalLocation: { lat: coords.lat, lng: coords.lng },
      virtualLocation: { lat: coords.lat, lng: coords.lng },
      privateExtendedProfile: false
    };
    return SNF.api.request('POST', '/api/advanced-filter/search', { body: body }).then(function (r) {
      if (!r.ok && (r.status === 400 || r.status === 422)) {
        body.privateExtendedProfile = {};
        return SNF.api.request('POST', '/api/advanced-filter/search', { body: body });
      }
      return r;
    }).then(function (r) {
      loading = false;
      if (SNF.api.fallback && (fallbackResult(r) || needsPage(['/api/visitor/current/location', '/api/advanced-filter/search']))) {
        showPagePeople();
        return;
      }
      if (!r.ok) {
        statusMsg = r.message || 'No se pudieron cargar los perfiles cercanos.';
        render();
        return;
      }
      var raw = (r.data && r.data.result && Array.isArray(r.data.result.nearbyUsers)) ? r.data.result.nearbyUsers : [];
      var seen = {};
      var list = [];
      raw.forEach(function (entry) {
        var p = SNF.api.normalizeProfile(entry);
        if (!p || !p.id || seen[p.id]) return;
        seen[p.id] = true;
        if (!p.avatar && SNF.api.photos) {
          var previousAvatar = SNF.api.photos.known(p.id, '');
          if (previousAvatar) {
            p.avatar = previousAvatar;
            p.photos = [previousAvatar];
          }
        }
        SNF.api.rememberPerson(p);
        list.push(p);
      });
      items = list;
      shownCount = PAGE_SIZE;
      c.nearby = list;
      c.nearbyAt = Date.now();
      c.nearbyKey = key;
      statusMsg = list.length + ' perfiles encontrados · ' + sourceLabel;
      render();
    });
  }

  var nearPaths = ['/api/visitor/current/location', '/api/advanced-filter/search', '/api/user/full'];
  function needsPage(paths) {
    return !!(SNF.api.fallback && paths.some(function (p) {
      return SNF.api.unavailable(p === '/api/visitor/current/location' ? 'GET' : 'POST', p);
    }));
  }
  function fallbackResult(r) { return !!(r && (r.apiChanged || r.rateLimited)); }
  function showPagePeople() {
    if (!SNF.api.fallback) return;
    loading = false;
    items = SNF.api.fallback.people();
    shownCount = PAGE_SIZE;
    statusMsg = 'Mostrando contenido de la página';
    render();
  }

  function loadList(useMapCenter, force) {
    if (needsPage(useMapCenter ? ['/api/advanced-filter/search'] : ['/api/visitor/current/location', '/api/advanced-filter/search'])) {
      showPagePeople();
      return Promise.resolve();
    }
    loading = true;
    statusMsg = 'Consultando ubicación…';
    render();
    getCoords(useMapCenter).then(function (res) {
      if (SNF.api.fallback && (fallbackResult(res) || needsPage(['/api/visitor/current/location']) && !useMapCenter)) {
        showPagePeople();
        return;
      }
      if (!res.ok) {
        loading = false;
        statusMsg = res.message || 'No se pudo obtener ubicación.';
        render();
        return;
      }
      sourceLabel = res.label || 'Tu ubicación';
      searchAt(res.coords, force);
    });
  }

  function mergePhotos(profile, full) {
    return SNF.api.photos ? SNF.api.photos.merge(profile, full) : Object.assign({}, profile, full);
  }

  function openDetail(profile) {
    detailProfile = profile;
    detailErr = '';
    if (needsPage(['/api/user/full'])) {
      detailLoading = false;
      render();
      return;
    }
    var cached = SNF.api.cache.profiles[profile.id];
    if (cached && (Date.now() - cached.at) < PROF_TTL) {
      detailProfile = Object.assign(mergePhotos(profile, cached.data), { distance: profile.distance != null ? profile.distance : cached.data.distance });
      detailLoading = false;
      render();
      return;
    }
    detailLoading = true;
    render();
    SNF.api.request('POST', '/api/user/full', { body: { userId: profile.id } }).then(function (r) {
      if (needsPage(['/api/user/full']) || fallbackResult(r)) {
        detailLoading = false;
        if (detailProfile && detailProfile.id === profile.id) {
          detailProfile = profile;
          detailErr = '';
          render();
        }
        return;
      }
      detailLoading = false;
      if (!detailProfile || detailProfile.id !== profile.id) return;
      if (r.ok && r.data) {
        var full = SNF.api.normalizeProfile(r.data, profile.distance);
        if (full) {
          SNF.api.rememberPerson(full);
          SNF.api.cache.profiles[profile.id] = { data: full, at: Date.now() };
          detailProfile = Object.assign(mergePhotos(profile, full), { distance: profile.distance != null ? profile.distance : full.distance });
        }
      } else {
        detailErr = r.message || 'No se pudo cargar la ficha completa. Mostrando resumen.';
      }
      render();
    });
  }

  function filteredItems() {
    var q = searchText.trim().toLowerCase();
    var chatted = hideChatted ? (SNF.storage.get('snf.chats.v1', {}) || {}) : null;
    return items.filter(function (p) {
      if (onlineOnly && !p.online) return false;
      if (chatted && chatted[p.id]) return false;
      if (q) {
        var hay = (p.name + ' ' + (p.age || '') + ' ' + p.bio + ' ' + p.city + ' ' + p.state).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function closeSheet() {
    var el = document.getElementById('snf-nearby-sheet');
    if (el) el.remove();
    detailProfile = null;
    SNF.unregisterSheet('nearby');
  }

  function onBack() {
    if (detailProfile) {
      detailProfile = null;
      render();
      return true;
    }
    closeSheet();
    return false;
  }

  function renderDetail(body) {
    var p = detailProfile;
    var box = document.createElement('div');
    box.className = 'snf-nb-detail';

    var topRow = document.createElement('div');
    topRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap';
    var h = document.createElement('div');
    h.style.cssText = 'font-size:18px;font-weight:600;color:#fff';
    h.textContent = p.name + (p.age && p.name.indexOf(String(p.age)) < 0 ? (' · ' + p.age) : '');
    var sub = document.createElement('div');
    sub.style.cssText = 'font-size:12px;color:#e6c98a';
    var bits = [];
    if (p.online) bits.push('● En línea');
    if (p.distance != null) bits.push((SNF.api.formatDistance ? SNF.api.formatDistance(p.distance) : (p.distance + ' mi')));
    if (p.city) bits.push(p.city);
    sub.textContent = bits.join(' · ');
    topRow.appendChild(h);
    topRow.appendChild(sub);
    box.appendChild(topRow);

    if (detailLoading) {
      var ld = document.createElement('div');
      ld.className = 'snf-nb-status';
      ld.textContent = 'Cargando ficha completa…';
      box.appendChild(ld);
    } else if (detailErr) {
      var er = document.createElement('div');
      er.className = 'snf-nb-status';
      er.style.color = '#ffcc00';
      er.textContent = detailErr;
      box.appendChild(er);
    }

    if ((p.photos && p.photos.length) || (SNF.api.photos && p.id)) {
      var gal = document.createElement('div');
      gal.className = 'snf-nb-gallery';
      var galleryPhotos = (p.photos && p.photos.length) ? p.photos : (p.avatar ? [p.avatar] : ['']);
      galleryPhotos.forEach(function (src, index) {
        if (SNF.api.photos) {
          var frame = document.createElement('div');
          frame.className = 'snf-photo-gallery-item';
          gal.appendChild(frame);
          SNF.api.photos.render(frame, p.id, src, { gallery: true, index: index });
        } else {
          var img = document.createElement('img');
          img.src = src;
          img.alt = p.name;
          img.loading = 'lazy';
          gal.appendChild(img);
        }
      });
      box.appendChild(gal);
    }

    var acts = document.createElement('div');
    acts.className = 'snf-nb-actions';

    var favBtn = document.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'snf-nb-btn snf-gold';
    function syncFav() {
      var isFav = SNF.favorites && SNF.favorites.has(p.id);
      favBtn.textContent = isFav ? '♥ En favoritos' : '♡ Favoritos';
    }
    syncFav();
    favBtn.onclick = function () {
      if (SNF.favorites && SNF.favorites.toggle) SNF.favorites.toggle(p.id, { n: p.name, avatar: p.avatar });
      syncFav();
    };
    acts.appendChild(favBtn);

    if (p.coords) {
      var mapBtn = document.createElement('button');
      mapBtn.type = 'button';
      mapBtn.className = 'snf-nb-btn';
      mapBtn.textContent = 'Ver en el mapa';
      mapBtn.onclick = function () {
        var ms = SNF.maps ? SNF.maps() : [];
        if (ms[0]) {
          try {
            if (ms[0].flyTo) ms[0].flyTo({ center: [p.coords.lng, p.coords.lat], zoom: Math.max(15, ms[0].getZoom ? ms[0].getZoom() : 15) });
            else if (ms[0].jumpTo) ms[0].jumpTo({ center: [p.coords.lng, p.coords.lat] });
            closeSheet();
          } catch (e) { SNF.toast('No se pudo mover el mapa'); }
        } else {
          SNF.toast('Abre el mapa primero');
        }
      };
      acts.appendChild(mapBtn);
    }

    var openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'snf-nb-btn';
    openBtn.textContent = 'Abrir en Sniffies';
    openBtn.onclick = function () {
      closeSheet();
      location.href = '/profile/' + encodeURIComponent(p.id);
    };
    acts.appendChild(openBtn);
    box.appendChild(acts);

    if (p.bio) {
      var bio = document.createElement('div');
      bio.style.cssText = 'background:rgba(15,30,53,.85);border:1px solid rgba(255,255,255,.1);border-radius:10px;padding:10px;font-size:14px;line-height:1.4;white-space:pre-wrap';
      bio.textContent = p.bio;
      box.appendChild(bio);
    }

    if (p.stats && p.stats.length) {
      var sg = document.createElement('div');
      sg.className = 'snf-nb-stats';
      p.stats.forEach(function (st) {
        var card = document.createElement('div');
        card.className = 'snf-nb-stat';
        var k = document.createElement('span');
        k.textContent = st.k;
        var v = document.createTextNode(st.v);
        card.appendChild(k);
        card.appendChild(v);
        sg.appendChild(card);
      });
      box.appendChild(sg);
    }

    body.appendChild(box);
  }

  function render() {
    renderNearby();
    if (SNF.api.fallback) SNF.api.fallback.notice(document.getElementById('snf-nearby-sheet'), nearPaths);
  }
  function renderNearby() {
    var sheet = document.getElementById('snf-nearby-sheet');
    if (!sheet) return;
    var title = sheet.querySelector('#snf-nb-title');
    var backBtn = sheet.querySelector('#snf-nb-back');
    var bar = sheet.querySelector('#snf-nb-bar');
    var body = sheet.querySelector('#snf-nb-body');
    if (detailProfile) {
      title.textContent = detailProfile.name;
      backBtn.style.display = '';
      bar.style.display = 'none';
      body.innerHTML = '';
      renderDetail(body);
      return;
    }
    title.textContent = 'Cercanos';
    backBtn.style.display = 'none';
    bar.style.display = 'flex';
    body.innerHTML = '';

    var st = document.createElement('div');
    st.className = 'snf-nb-status';
    var stText = document.createElement('span');
    stText.textContent = statusMsg;
    st.appendChild(stText);
    var mapZone = document.createElement('button');
    mapZone.type = 'button';
    mapZone.className = 'snf-nb-btn snf-gold';
    mapZone.textContent = 'Buscar en esta zona del mapa';
    mapZone.onclick = function () { loadList(true, true); };
    st.appendChild(mapZone);
    body.appendChild(st);

    if (loading) return;
    var list = filteredItems();
    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'snf-empty';
      empty.textContent = 'No hay perfiles que coincidan con el filtro.';
      body.appendChild(empty);
      return;
    }

    var grid = document.createElement('div');
    grid.className = 'snf-nb-grid';
    list.slice(0, shownCount).forEach(function (p) {
      var card = document.createElement('div');
      card.className = 'snf-nb-card';
      card.onclick = function () { openDetail(p); };

      var ph = document.createElement('div');
      ph.className = 'snf-nb-photo';
      if (SNF.api.photos) SNF.api.photos.render(ph, p.id, p.avatar);
      else if (p.avatar) ph.style.backgroundImage = 'url("' + String(p.avatar).replace(/"/g, '') + '")';
      if (p.online) {
        var dot = document.createElement('span');
        dot.className = 'snf-nb-dot';
        ph.appendChild(dot);
      }
      if (p.distance != null) {
        var dist = document.createElement('span');
        dist.className = 'snf-nb-dist';
        dist.textContent = (SNF.api.formatDistance ? SNF.api.formatDistance(p.distance) : (p.distance + ' mi'));
        ph.appendChild(dist);
      }

      var meta = document.createElement('div');
      meta.className = 'snf-nb-meta';
      var nm = document.createElement('div');
      nm.className = 'snf-nb-name';
      nm.textContent = p.name + (p.age && p.name.indexOf(String(p.age)) < 0 ? (' · ' + p.age) : '');
      meta.appendChild(nm);
      if (p.bio) {
        var bio = document.createElement('div');
        bio.className = 'snf-nb-bio';
        bio.textContent = p.bio;
        meta.appendChild(bio);
      }
      card.appendChild(ph);
      card.appendChild(meta);
      grid.appendChild(card);
    });
    body.appendChild(grid);

    if (list.length > shownCount) {
      var more = document.createElement('button');
      more.type = 'button';
      more.className = 'snf-nb-btn snf-gold';
      more.style.cssText = 'width:100%;margin-top:12px';
      more.textContent = 'Cargar más (' + (list.length - shownCount) + ' restantes)';
      more.onclick = function () { shownCount += PAGE_SIZE; render(); };
      body.appendChild(more);
    }
  }

  function openSheet() {
    ensureStyle();
    closeSheet();
    if (SNF.openPanel) SNF.openPanel(false);
    var sheet = document.createElement('div');
    sheet.id = 'snf-nearby-sheet';

    var head = document.createElement('header');
    var backBtn = document.createElement('button');
    backBtn.id = 'snf-nb-back';
    backBtn.type = 'button';
    backBtn.className = 'snf-nb-btn';
    backBtn.textContent = '← Volver';
    backBtn.style.display = 'none';
    backBtn.onclick = function () { detailProfile = null; render(); };

    var title = document.createElement('strong');
    title.id = 'snf-nb-title';
    title.textContent = 'Cercanos';

    var refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'snf-nb-btn';
    refBtn.textContent = 'Actualizar';
    refBtn.onclick = function () { loadList(sourceLabel === 'Zona del mapa', true); };

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'snf-nb-btn';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Cerrar');
    close.onclick = closeSheet;

    head.appendChild(backBtn);
    head.appendChild(title);
    head.appendChild(refBtn);
    head.appendChild(close);

    var bar = document.createElement('div');
    bar.id = 'snf-nb-bar';
    bar.className = 'snf-nb-bar';

    var inp = document.createElement('input');
    inp.type = 'search';
    inp.placeholder = 'Filtrar por nombre, bio o ciudad…';
    inp.value = searchText;
    inp.addEventListener('input', function () { searchText = inp.value; shownCount = PAGE_SIZE; render(); });

    var onlineChip = document.createElement('button');
    onlineChip.type = 'button';
    onlineChip.className = 'snf-nb-chip';
    onlineChip.textContent = 'Solo en línea';
    onlineChip.setAttribute('aria-pressed', onlineOnly ? 'true' : 'false');
    onlineChip.onclick = function () {
      onlineOnly = !onlineOnly;
      onlineChip.setAttribute('aria-pressed', onlineOnly ? 'true' : 'false');
      render();
    };

    var chatChip = document.createElement('button');
    chatChip.type = 'button';
    chatChip.className = 'snf-nb-chip';
    chatChip.textContent = 'Ocultar chateados';
    chatChip.setAttribute('aria-pressed', hideChatted ? 'true' : 'false');
    chatChip.onclick = function () {
      hideChatted = !hideChatted;
      chatChip.setAttribute('aria-pressed', hideChatted ? 'true' : 'false');
      render();
    };

    bar.appendChild(inp);
    bar.appendChild(onlineChip);
    bar.appendChild(chatChip);

    var body = document.createElement('div');
    body.id = 'snf-nb-body';
    body.className = 'snf-nb-body';

    sheet.appendChild(head);
    sheet.appendChild(bar);
    sheet.appendChild(body);
    document.documentElement.appendChild(sheet);
    SNF.registerSheet('nearby', onBack);
    loadList(false, false);
  }

  if (SNF.api.onHealth) SNF.api.onHealth(function () {
    if (!document.getElementById('snf-nearby-sheet')) return;
    if (needsPage(['/api/visitor/current/location', '/api/advanced-filter/search'])) {
      if (detailProfile) {
        detailLoading = false;
        items = SNF.api.fallback.people();
        render();
      } else showPagePeople();
    } else if (!needsPage(nearPaths) && statusMsg === 'Mostrando contenido de la página') {
      loadList(false, true);
    } else render();
  });

  SNF.addPanelItem('Cercanos', openSheet, { id: 'nearby', top: true, accent: true });
  function openProfileByAny(profileOrId) {
    if (!profileOrId) return;
    var p = typeof profileOrId === 'string'
      ? (SNF.api.lookupPerson(profileOrId) || { id: profileOrId, name: 'Perfil ' + profileOrId.slice(-4), avatar: SNF.api.photos ? SNF.api.photos.known(profileOrId, '') : '', photos: [] })
      : profileOrId;
    if (!p.id) return;
    if (!document.getElementById('snf-nearby-sheet')) {
      openSheet();
    }
    openDetail(p);
  }
  SNF.openProfileSheet = openProfileByAny;
  SNF.nearby = { open: openSheet, close: closeSheet, openProfile: openProfileByAny };
})();
