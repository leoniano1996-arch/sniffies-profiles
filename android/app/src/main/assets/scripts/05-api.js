// ==UserScript==
// @name         API compartida
// @summary      Cliente interno seguro para los endpoints de Sniffies dentro del WebView con sesión iniciada.
// @description  Aprende el host API del tráfico del propio sitio (lista blanca estricta de hosts y endpoints), observa fetch y XMLHttpRequest una sola vez sin leer ni exportar cookies, gestiona timeout, deduplicación, concurrencia máxima de 2, 401/205 y backoff en 403/429. Normaliza respuestas planas y anidadas y comparte el directorio de perfiles con Fijados, Favoritos, Chateados y Archivo. Depende de Núcleo.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || SNF.api) return;

  var LOCAL = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var ALLOWED_HOSTS = {
    'uswapi.sniffies.com': true,
    'uswapi2.sniffies.com': true,
    'usw.api.sniffies.com': true,
    'euw.api.sniffies.com': true,
    'sp.api.sniffies.com': true,
    'jp.api.sniffies.com': true
  };
  var ALLOWED_ENDPOINTS = {
    'GET:/api/visitor/current/location': true,
    'PUT:/api/visitor/current/location': true,
    'POST:/api/advanced-filter/search': true,
    'POST:/api/user/full': true,
    'POST:/api/authenticate/current': true,
    'GET:/api/v2/post-authentication/chat-data': true,
    'GET:/api/messages': true
  };
  var OBSERVED_PATHS = [
    '/api/authenticate/current',
    '/api/v2/post-authentication/chat-data',
    '/api/messages',
    '/api/advanced-filter/search',
    '/api/user/full',
    '/api/visitor/current/location'
  ];

  var apiHost = LOCAL ? location.origin : 'https://uswapi2.sniffies.com';
  var myId = '';
  var accountType = 'free';
  var backoffUntil = 0;
  var backoffMs = 15000;
  var inFlight = {};
  var queue = [];
  var activeCount = 0;
  var MAX_CONCURRENT = 2;
  var observers = [];
  var directory = {};
  var cache = { session: SNF.session, auth: null, inbox: null, inboxAt: 0, nearby: null, nearbyAt: 0, nearbyKey: '', profiles: {}, threads: {} };

  function clearCaches() {
    myId = '';
    cache.auth = null;
    cache.inbox = null;
    cache.inboxAt = 0;
    cache.nearby = null;
    cache.nearbyAt = 0;
    cache.nearbyKey = '';
    cache.profiles = {};
    cache.threads = {};
    directory = {};
  }

  function isAllowedHostUrl(raw) {
    try {
      var u = new URL(raw, location.origin);
      if (LOCAL && u.origin === location.origin) return u.origin;
      if (u.protocol === 'https:' && ALLOWED_HOSTS[u.hostname.toLowerCase()]) return u.origin;
    } catch (e) {}
    return '';
  }

  function learnHost(raw) {
    var ok = isAllowedHostUrl(raw);
    if (ok && ok !== apiHost) apiHost = ok;
  }

  function scanResources() {
    try {
      if (!performance || !performance.getEntriesByType) return;
      var entries = performance.getEntriesByType('resource') || [];
      for (var i = entries.length - 1; i >= 0; i--) {
        if (entries[i] && entries[i].name && entries[i].name.indexOf('/api/') > -1) {
          learnHost(entries[i].name);
          if (apiHost !== 'https://uswapi2.sniffies.com') break;
        }
      }
    } catch (e) {}
  }

  function matchObservedPath(rawUrl) {
    try {
      var u = new URL(rawUrl, location.origin);
      for (var i = 0; i < OBSERVED_PATHS.length; i++) {
        if (u.pathname === OBSERVED_PATHS[i]) return u.pathname;
      }
    } catch (e) {}
    return '';
  }

  function emitObserved(path, url, data, status) {
    if (!data || typeof data !== 'object') return;
    if (path === '/api/authenticate/current') {
      if (status === 205) { clearCaches(); return; }
      ingestAuth(data);
    } else if (path === '/api/v2/post-authentication/chat-data') {
      cache.inbox = data;
      cache.inboxAt = Date.now();
      ingestInboxVisitors(data);
    } else if (path === '/api/advanced-filter/search') {
      ingestNearbyUsers(data);
    } else if (path === '/api/user/full') {
      var p = normalizeProfile(data);
      if (p && p.id) {
        rememberPerson(p);
        cache.profiles[p.id] = { data: p, at: Date.now() };
      }
    }
    observers.forEach(function (cb) {
      try { cb({ path: path, url: url, data: data, status: status }); } catch (e) {}
    });
  }

  function hookNetworkOnce() {
    if (window.__SNF_API_HOOK__) return;
    window.__SNF_API_HOOK__ = true;
    try {
      var origFetch = window.fetch;
      window.fetch = function (input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        learnHost(url);
        var path = matchObservedPath(url);
        var p = origFetch.apply(this, arguments);
        if (path && !(init && init.__snfInternal)) {
          p.then(function (res) {
            if (!res) return;
            if (res.status === 205 && path === '/api/authenticate/current') { clearCaches(); return; }
            if (res.status >= 200 && res.status < 300) {
              try { res.clone().json().then(function (j) { emitObserved(path, url, j, res.status); }).catch(function () {}); } catch (e) {}
            }
          }).catch(function () {});
        }
        return p;
      };
    } catch (e) {}
    try {
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__snfUrl = String(url || '');
        learnHost(this.__snfUrl);
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function () {
        var url = this.__snfUrl || '';
        var path = matchObservedPath(url);
        if (path) {
          this.addEventListener('load', function () {
            if (this.status === 205 && path === '/api/authenticate/current') { clearCaches(); return; }
            if (this.status >= 200 && this.status < 300 && this.responseText) {
              try { emitObserved(path, url, JSON.parse(this.responseText), this.status); } catch (e) {}
            }
          });
        }
        return origSend.apply(this, arguments);
      };
    } catch (e) {}
  }
  hookNetworkOnce();

  function parseDateMs(v) {
    if (v == null) return 0;
    if (typeof v === 'number') return v > 1e12 ? v : (v > 1e9 ? v * 1000 : 0);
    var d = Date.parse(String(v));
    return isNaN(d) ? 0 : d;
  }

  function pick(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }

  function photoUrlFromPath(userId, path) {
    if (!path || typeof path !== 'string') return '';
    if (/^(https?:\/\/|data:image\/)/i.test(path)) return path;
    var clean = path.replace(/^\/+/, '');
    var idx = clean.lastIndexOf('-thumb.');
    var full = idx >= 0 ? (clean.slice(0, idx) + '.' + clean.slice(idx + 7)) : clean;
    return userId ? ('https://profile.sniffiesassets.com/' + encodeURIComponent(userId) + '/' + encodeURIComponent(full)) : '';
  }

  function extractPhotos(userId, flat, prof) {
    var gated = {};
    if (prof && Array.isArray(prof.gatedImages)) {
      prof.gatedImages.forEach(function (g) { if (g && g.path) gated[g.path] = true; });
    }
    var out = [];
    function add(u) { if (u && out.indexOf(u) < 0) out.push(u); }
    if (prof && Array.isArray(prof.images)) {
      var usable = prof.images.filter(function (im) {
        if (!im || !im.path || gated[im.path]) return false;
        return !im.classification || im.classification === 'SFW' || im.classification === 'NA';
      });
      usable.sort(function (a, b) { return (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0); });
      usable.forEach(function (im) { add(photoUrlFromPath(userId, im.path)); });
    }
    if (flat) {
      if (typeof flat.photo === 'string' && !gated[flat.photo]) add(photoUrlFromPath(userId, flat.photo));
      if (Array.isArray(flat.photos)) {
        flat.photos.forEach(function (ph) {
          if (typeof ph === 'string') add(photoUrlFromPath(userId, ph));
          else if (ph && ph.path && !gated[ph.path]) add(photoUrlFromPath(userId, ph.path));
          else if (ph && ph.url) add(ph.url);
        });
      }
    }
    return out.slice(0, 12);
  }

  function isOnlineFrom(flat, person) {
    var o = pick(flat, ['online', 'isOnline', 'onlineStatus']);
    if (o === true || o === 1 || o === 'true' || o === 'online') return true;
    if (o === false || o === 0 || o === 'false' || o === 'offline') return false;
    if (person) {
      var conn = parseDateMs(person.connectUpdateTime);
      if (conn) {
        var disc = parseDateMs(person.disconnectTime);
        if (disc && conn <= disc) return false;
        return conn > (Date.now() - 180000);
      }
    }
    return false;
  }

  function extractCoords(flat, person, prof) {
    var pos = (flat && flat.position) || (prof && prof.location) || (person && person.location);
    if (pos && Array.isArray(pos.coordinates) && pos.coordinates.length >= 2) {
      var lng = Number(pos.coordinates[0]), lat = Number(pos.coordinates[1]);
      if (isFinite(lat) && isFinite(lng)) return { lat: lat, lng: lng };
    }
    if (pos && isFinite(Number(pos.lat)) && isFinite(Number(pos.lng))) {
      return { lat: Number(pos.lat), lng: Number(pos.lng) };
    }
    if (flat && isFinite(Number(flat.lat)) && isFinite(Number(flat.lng))) {
      return { lat: Number(flat.lat), lng: Number(flat.lng) };
    }
    return null;
  }

  function extractStats(prof) {
    var rows = [];
    var ext = prof && prof.extended;
    if (!ext || typeof ext !== 'object') return rows;
    ['stats', 'preferences', 'scene', 'health'].forEach(function (group) {
      var block = ext[group];
      if (!block || typeof block !== 'object') return;
      Object.keys(block).forEach(function (k) {
        var v = block[k];
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) return;
        if (typeof v === 'object' && !Array.isArray(v)) return;
        rows.push({ k: k, v: Array.isArray(v) ? v.join(', ') : String(v) });
      });
    });
    return rows.slice(0, 24);
  }

  function normalizeProfile(raw, outerDistance) {
    if (!raw || typeof raw !== 'object') return null;
    var wrapDist = typeof outerDistance === 'number' ? outerDistance : (typeof raw.distance === 'number' ? raw.distance : (typeof raw.distanceInMiles === 'number' ? raw.distanceInMiles : null));
    var node = raw.user || raw.visitor || raw;
    if (!node || typeof node !== 'object') return null;
    var person = (node.data && typeof node.data === 'object') ? node.data : {};
    if (person.isSuspended === true || person.isHidden === true || node.isSuspended === true || node.isHidden === true) return null;
    var prof = (person.profile && typeof person.profile === 'object') ? person.profile : ((node.profile && typeof node.profile === 'object') ? node.profile : {});
    var id = String(node._id || node.id || raw._id || '');
    if (!id) return null;
    var name = pick(node, ['name', 'displayName', 'firstName', 'username']) ||
      pick(prof, ['name', 'displayName', 'username', 'headline']) ||
      pick(person, ['name', 'displayName', 'username']) || '';
    var ageRaw = pick(node, ['age']) || (prof.extended && prof.extended.stats && prof.extended.stats.age) || prof.age;
    var age = (typeof ageRaw === 'number' && ageRaw >= 18 && ageRaw < 120) ? Math.round(ageRaw) : (ageRaw && isFinite(Number(ageRaw)) ? Math.round(Number(ageRaw)) : null);
    var blurb = pick(node, ['about', 'bio', 'description']) || (prof.blurbClassification === 'NSFW' ? '' : prof.blurb) || '';
    var dist = wrapDist != null ? wrapDist : pick(node, ['distance', 'distanceInMiles']);
    dist = (dist != null && isFinite(Number(dist))) ? Math.round(Number(dist) * 10) / 10 : null;
    var loc = prof.location || person.location || {};
    var city = pick(node, ['city']) || pick(loc, ['neighbourhood', 'neighborhood', 'city', 'name']) || '';
    var state = pick(node, ['state', 'region']) || pick(loc, ['state', 'region']) || '';
    var country = pick(node, ['country', 'countryCode']) || prof.countryCode || '';
    var photos = extractPhotos(id, node, prof);
    var coords = extractCoords(node, person, prof);
    var displayName = String(name || '').trim() || (age ? (age + ' años') : ('Perfil ' + id.slice(-4)));
    return {
      id: id,
      name: displayName,
      rawName: String(name || '').trim(),
      age: age,
      bio: String(blurb || '').trim().slice(0, 500),
      distance: dist,
      online: isOnlineFrom(node, person),
      lastActive: pick(node, ['lastActive']) || person.connectUpdateTime || '',
      city: String(city || ''),
      state: String(state || ''),
      country: String(country || ''),
      photos: photos,
      avatar: photos[0] || '',
      coords: coords,
      stats: extractStats(prof)
    };
  }

  function rememberPerson(p) {
    if (!p || !p.id) return;
    var prev = directory[p.id] || {};
    directory[p.id] = {
      id: p.id,
      name: p.rawName || prev.name || p.name || '',
      age: p.age || prev.age || null,
      avatar: p.avatar || prev.avatar || '',
      online: p.online != null ? p.online : !!prev.online
    };
  }

  function ingestAuth(data) {
    if (!data || typeof data !== 'object') return;
    var uid = data._id || (data.user && data.user._id) || (data.visitor && data.visitor._id) || '';
    if (uid) {
      if (myId && myId !== uid) clearCaches();
      myId = String(uid);
    }
    var acc = data.accountType || (data.user && data.user.data && data.user.data.accountType);
    if (acc) accountType = String(acc).toLowerCase();
    cache.auth = { id: myId, accountType: accountType, raw: data };
  }

  function ingestInboxVisitors(data) {
    var list = data.partialVisitorData || data.partialUsers || [];
    if (Array.isArray(list)) {
      list.forEach(function (u) {
        var p = normalizeProfile(u);
        if (p) rememberPerson(p);
      });
    }
  }

  function ingestNearbyUsers(data) {
    var arr = (data && data.result && data.result.nearbyUsers) || [];
    if (Array.isArray(arr)) {
      arr.forEach(function (item) {
        var p = normalizeProfile(item);
        if (p) rememberPerson(p);
      });
    }
  }

  function resolvePartnerId(convo, selfId) {
    if (!convo || typeof convo !== 'object') return '';
    var candidates = [];
    if (Array.isArray(convo.otherUserIds)) candidates = candidates.concat(convo.otherUserIds);
    if (Array.isArray(convo.otherVisitorIds)) candidates = candidates.concat(convo.otherVisitorIds);
    if (typeof convo.author1 === 'string') candidates.push(convo.author1);
    if (typeof convo.author2 === 'string') candidates.push(convo.author2);
    if (Array.isArray(convo.participants)) candidates = candidates.concat(convo.participants);
    if (Array.isArray(convo.users)) {
      convo.users.forEach(function (u) {
        if (typeof u === 'string') candidates.push(u);
        else if (u && u._id) candidates.push(u._id);
      });
    }
    for (var i = 0; i < candidates.length; i++) {
      var id = String(candidates[i] || '');
      if (id && id !== selfId) return id;
    }
    return candidates[0] ? String(candidates[0]) : '';
  }

  function normalizeInbox(data, selfId) {
    var me = selfId || myId || '';
    var visitors = {};
    var pList = (data && (data.partialVisitorData || data.partialUsers)) || [];
    if (Array.isArray(pList)) {
      pList.forEach(function (u) {
        var p = normalizeProfile(u);
        if (p) { visitors[p.id] = p; rememberPerson(p); }
      });
    }
    var cd = (data && data.conversationData) || {};
    var merged = [];
    var seen = {};
    var rawLists = [cd.pinnedConversations || [], cd.conversations || []];
    rawLists.forEach(function (arr, listIdx) {
      if (!Array.isArray(arr)) return;
      arr.forEach(function (c) {
        if (!c || typeof c !== 'object') return;
        var cid = String(c._id || c.id || '');
        if (!cid || seen[cid]) return;
        seen[cid] = true;
        var partnerId = resolvePartnerId(c, me);
        var v = visitors[partnerId] || directory[partnerId] || null;
        var last = c.lastSentMessage || {};
        var body = String(last.body || last.text || last.message || '');
        if (!body && (Number(last.filesCount || 0) > 0 || last.file || last.photo)) body = '📷 Foto';
        var lastAt = parseDateMs(last.timeSent || last.createdAt || last.timestamp || c.updatedAt);
        merged.push({
          conversationId: cid,
          userId: partnerId,
          name: (v && v.name) || (partnerId ? ('Perfil ' + partnerId.slice(-4)) : 'Chat'),
          age: (v && v.age) || null,
          avatar: (v && v.avatar) || '',
          online: !!(v && v.online),
          unread: Math.max(0, Number(c.unreadCount || 0) || 0),
          preview: body.replace(/\s+/g, ' ').trim().slice(0, 120),
          lastAt: lastAt,
          mine: !!(me && last.author && String(last.author) === me),
          nativePinned: listIdx === 0,
          location: typeof c.location === 'string' ? c.location : ''
        });
      });
    });
    merged.sort(function (a, b) { return (b.lastAt || 0) - (a.lastAt || 0); });
    var chattedIds = {};
    merged.forEach(function (c) { if (c.userId) chattedIds[c.userId] = c.lastAt || Date.now(); });
    if (Array.isArray(cd.userIdsForChatHistoryFilter)) {
      cd.userIdsForChatHistoryFilter.forEach(function (id) { if (id) chattedIds[String(id)] = chattedIds[String(id)] || Date.now(); });
    }
    return {
      conversations: merged,
      chattedIds: chattedIds,
      pinnedForLaterUserIds: Array.isArray(cd.pinnedForLaterUserIds) ? cd.pinnedForLaterUserIds.slice() : [],
      blockedCount: (data && data.blockedVisitorPairs && data.blockedVisitorPairs.blockedUserCount) || 0
    };
  }

  function chatMediaUrl(file, author) {
    if (!file) return '';
    if (typeof file === 'string') {
      if (/^https?:\/\//i.test(file)) return file;
      return author ? ('https://chat.sniffiesassets.com/' + encodeURIComponent(author) + '/' + encodeURIComponent(file)) : '';
    }
    if (typeof file === 'object') {
      var u = file.url || file.src || file.path || file.fileName || file.name;
      if (u) return chatMediaUrl(u, author);
    }
    return '';
  }

  function normalizeMessages(data, selfId) {
    var me = selfId || myId || '';
    var raw = (data && Array.isArray(data.messages)) ? data.messages : [];
    var out = raw.map(function (m) {
      if (!m || typeof m !== 'object') return null;
      var id = String(m._id || m.id || '');
      var author = String(m.author || m.userIdFrom || '');
      return {
        id: id,
        author: author,
        mine: !!(me && author === me),
        text: String(m.body || m.text || m.message || ''),
        photo: chatMediaUrl(m.file || m.photo || m.media, author),
        at: parseDateMs(m.timeSent || m.createdAt || m.timestamp)
      };
    }).filter(Boolean);
    out.sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
    return out;
  }

  function pumpQueue() {
    while (activeCount < MAX_CONCURRENT && queue.length) {
      var job = queue.shift();
      activeCount++;
      job.run().finally(function () {
        activeCount--;
        pumpQueue();
      });
    }
  }

  function request(method, path, opts) {
    opts = opts || {};
    var m = String(method || 'GET').toUpperCase();
    var cleanPath = String(path || '').split('?')[0];
    if (!ALLOWED_ENDPOINTS[m + ':' + cleanPath]) {
      return Promise.resolve({ ok: false, status: 0, message: 'Endpoint no permitido: ' + m + ' ' + cleanPath });
    }
    if (Date.now() < backoffUntil) {
      var waitSec = Math.ceil((backoffUntil - Date.now()) / 1000);
      return Promise.resolve({ ok: false, rateLimited: true, status: 429, retryAfterMs: backoffUntil - Date.now(), message: 'Límite temporal de Sniffies. Espera ' + waitSec + ' s o usa la interfaz normal.' });
    }
    scanResources();
    var query = '';
    if (opts.query && typeof opts.query === 'object') {
      var params = new URLSearchParams();
      Object.keys(opts.query).forEach(function (k) {
        if (opts.query[k] !== undefined) params.set(k, String(opts.query[k]));
      });
      var qs = params.toString();
      if (qs) query = '?' + qs;
    }
    var url = apiHost + cleanPath + query;
    var bodyStr = (opts.body !== undefined && m !== 'GET') ? JSON.stringify(opts.body) : '';
    var dedupeKey = m + ' ' + url + ' ' + bodyStr;
    if (inFlight[dedupeKey]) return inFlight[dedupeKey];

    var promise = new Promise(function (resolve) {
      queue.push({
        run: function () {
          var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
          var timer = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (e) {} }, opts.timeoutMs || 15000);
          var headers = { 'Accept': 'application/json, text/plain, */*', 'ngsw-bypass': 'true' };
          if (bodyStr) headers['Content-Type'] = 'application/json';
          var init = { method: m, credentials: 'include', headers: headers, __snfInternal: true };
          if (bodyStr) init.body = bodyStr;
          if (ctrl) init.signal = ctrl.signal;
          return fetch(url, init).then(function (res) {
            clearTimeout(timer);
            var st = res.status;
            if (st === 401 || (st === 205 && cleanPath === '/api/authenticate/current')) {
              clearCaches();
              return resolve({ ok: false, authRequired: true, status: st, message: 'Inicia sesión en Sniffies para ver estos datos.' });
            }
            if (st === 403 || st === 429) {
              var ra = res.headers && res.headers.get && res.headers.get('Retry-After');
              var ms = ra && isFinite(Number(ra)) ? Math.max(5000, Number(ra) * 1000) : backoffMs;
              backoffUntil = Date.now() + ms;
              backoffMs = Math.min(120000, backoffMs * 2);
              return resolve({ ok: false, rateLimited: true, status: st, retryAfterMs: ms, message: 'Sniffies limitó la petición (' + st + '). Usa la interfaz normal o reintenta luego.' });
            }
            return res.text().then(function (text) {
              var data = null;
              try { data = text ? JSON.parse(text) : {}; } catch (e) { data = null; }
              if (st >= 200 && st < 300) {
                backoffMs = 15000;
                emitObserved(cleanPath, url, data, st);
                return resolve({ ok: true, status: st, data: data });
              }
              return resolve({ ok: false, status: st, data: data, message: 'Error HTTP ' + st });
            });
          }).catch(function (err) {
            clearTimeout(timer);
            var msg = (err && err.name === 'AbortError') ? 'Tiempo de espera agotado (15 s).' : 'Error de red al consultar Sniffies.';
            resolve({ ok: false, status: 0, message: msg });
          });
        }
      });
      pumpQueue();
    }).finally(function () { delete inFlight[dedupeKey]; });

    inFlight[dedupeKey] = promise;
    return promise;
  }

  function ensureAuth(force) {
    if (!force && cache.auth && cache.auth.id) return Promise.resolve({ ok: true, id: cache.auth.id, accountType: cache.auth.accountType });
    return request('POST', '/api/authenticate/current', { body: {} }).then(function (r) {
      if (!r.ok) return r;
      ingestAuth(r.data);
      return { ok: true, id: myId, accountType: accountType, data: r.data };
    });
  }

  SNF.api = {
    host: function () { scanResources(); return apiHost; },
    myId: function () { return myId; },
    request: request,
    ensureAuth: ensureAuth,
    onResponse: function (cb) { if (typeof cb === 'function') observers.push(cb); },
    normalizeProfile: normalizeProfile,
    normalizeInbox: normalizeInbox,
    normalizeMessages: normalizeMessages,
    rememberPerson: rememberPerson,
    lookupPerson: function (id) { return (id && directory[id]) || null; },
    lookupName: function (id) { return (id && directory[id] && directory[id].name) || ''; },
    lookupAvatar: function (id) { return (id && directory[id] && directory[id].avatar) || ''; },
    directory: function () { return directory; },
    cache: cache,
    clearCaches: clearCaches
  };
})();
