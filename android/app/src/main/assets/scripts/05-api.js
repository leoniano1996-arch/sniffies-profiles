// ==UserScript==
// @name         API compartida
// @summary      Cliente interno seguro para los endpoints de Sniffies dentro del WebView con sesión iniciada.
// @description  Aprende el host API del tráfico del propio sitio (lista blanca estricta de hosts y endpoints), observa fetch y XMLHttpRequest una sola vez sin leer ni exportar cookies, gestiona timeout, deduplicación, concurrencia máxima de 2, 401/205 y backoff en 403/429. Normaliza respuestas planas y anidadas y comparte el directorio de perfiles con Fijados, Favoritos, Chateados y Archivo. Depende de Núcleo.
// @version      1.4.1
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
    'GET:/api/authenticate/current': true,
    'GET:/api/v2/post-authentication/chat-data': true,
    'GET:/api/v2/refresh/chat-data': true,
    'POST:/api/conversations/more': true,
    'GET:/api/messages': true,
    'POST:/api/messages/updates': true,
    'GET:/api/conversation/visitor': true,
    'GET:/api/v2/notifications': true,
    'GET:/api/place/favorites': true,
    'GET:/api/place/metadata': true,
    'GET:/aapi/place-and-place-list': true,
    'GET:/api/city/search/coordinates': true,
    'GET:/api/clinics': true,
    'GET:/aapi/group/id': true,
    'GET:/aapi/group-and-group-list/id': true,
    'GET:/api/visitor/current/subscription': true,
    'GET:/api/visitor/current/subscription-latest': true,
    'GET:/api/video-allotments/get-user-allotments': true,
    'GET:/api/v2/human-verification/status': true
  };
  var ALLOWED_GET_PATTERNS = [
    /^\/api\/city\/[A-Za-z0-9_-]{1,64}$/,
    /^\/aapi\/places\/[A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_%-]{1,64}){1,2}$/,
    /^\/aapi\/groups\/[A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_%-]{1,64}){0,2}$/,
    /^\/aapi\/global-message\/[A-Za-z0-9_-]{1,64}$/
  ];
  function isEndpointAllowed(m, cleanPath) {
    if (ALLOWED_ENDPOINTS[m + ':' + cleanPath]) return true;
    if (m === 'GET' && cleanPath.indexOf('..') < 0) {
      for (var i = 0; i < ALLOWED_GET_PATTERNS.length; i++) {
        if (ALLOWED_GET_PATTERNS[i].test(cleanPath)) return true;
      }
    }
    return false;
  }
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
  var lastRequestAt = 0;
  var recentReqs = [];
  var pumpTimer = null;
  var responseCache = {};
  var inFlight = {};
  var queue = [];
  var activeCount = 0;
  var observers = [];
  var directory = {};
  var cache = { session: SNF.session, auth: null, inbox: null, inboxAt: 0, nearby: null, nearbyAt: 0, nearbyKey: '', profiles: {}, threads: {}, blocked: [] };

  function clearCaches() {
    photoGeneration++;
    photoInfo = {};
    blockedPhotos = {};
    fullPhotoPromises = {};
    myId = '';
    cache.auth = null;
    cache.inbox = null;
    cache.inboxAt = 0;
    cache.nearby = null;
    cache.nearbyAt = 0;
    cache.nearbyKey = '';
    cache.profiles = {};
    cache.threads = {};
    cache.blocked = [];
    responseCache = {};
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

  var photoInfo = {};
  var blockedPhotos = {};
  var fullPhotoPromises = {};

  function photoKey(userId, value) {
    if (!value || typeof value !== 'string') return '';
    var v = value.split('#')[0];
    if (/^data:/i.test(v)) return v;
    try {
      if (/^https?:/i.test(v)) v = new URL(v).pathname;
      else v = '/' + v.replace(/^\/+/, '');
      v = decodeURIComponent(v);
    } catch (e) {}
    v = v.replace(/^\/+/, '');
    if (userId && v.indexOf(userId + '/') === 0) v = v.slice(userId.length + 1);
    return v.replace(/-(thumb|card)(\.[a-z0-9]+)(?=$|\?)/i, '$2');
  }

  function imageValue(im) {
    if (typeof im === 'string') return im;
    if (!im || typeof im !== 'object') return '';
    var keys = ['path', 'url', 'src', 'full', 'thumb', 'thumbnail', 'thumbnailUrl', 'thumbUrl'];
    for (var i = 0; i < keys.length; i++) if (typeof im[keys[i]] === 'string' && im[keys[i]]) return im[keys[i]];
    return '';
  }

  function photoUrlFromPath(userId, path) {
    if (!path || typeof path !== 'string') return '';
    path = path.replace(/#snf-nsfw$/, '');
    if (/^https?:\/\//i.test(path)) {
      if (/^https:\/\//i.test(path)) return path;
      try { if (LOCAL && new URL(path).origin === location.origin) return path; } catch (e) {}
      return '';
    }
    if (/^data:image\//i.test(path)) return path;
    if (path.charAt(0) === '/' && path.charAt(1) === '/') return '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return '';
    var clean = path.replace(/^\/+/, '');
    if (userId && clean.indexOf(userId + '/') === 0) clean = clean.slice(userId.length + 1);
    var idx = clean.lastIndexOf('-thumb.');
    var full = idx >= 0 ? (clean.slice(0, idx) + '.' + clean.slice(idx + 7)) : clean;
    return userId ? ('https://profile.sniffiesassets.com/' + encodeURIComponent(userId) + '/' + full.split('/').map(encodeURIComponent).join('/')) : '';
  }

  function thumbnailUrl(userId, full, explicit) {
    if (typeof explicit === 'string' && explicit) {
      var u;
      if (/^(https?:\/\/|data:image\/)/i.test(explicit)) u = photoUrlFromPath(userId, explicit);
      else {
        var c = explicit.replace(/^\/+/, '');
        if (userId && c.indexOf(userId + '/') === 0) c = c.slice(userId.length + 1);
        if (!/^[a-z][a-z0-9+.-]*:/i.test(c)) {
          u = userId ? ('https://profile.sniffiesassets.com/' + encodeURIComponent(userId) + '/' + c.split('/').map(encodeURIComponent).join('/')) : '';
        }
      }
      if (u) return u;
    }
    if (!full || /^data:/i.test(full)) return '';
    var base = full.replace(/#snf-nsfw$/, '');
    if (/^https:\/\/[^/]*sniffiesassets\.com\//i.test(base)) {
      return base.replace(/([^/?#]+?)(?:-thumb)?(\.(?:jpe?g|png|webp|gif|heic))(?=$|\?)/i, '$1-thumb$2');
    }
    return '';
  }

  function markedPhoto(url, nsfw) {
    if (!url) return '';
    var base = url.replace(/#snf-nsfw$/, '');
    return nsfw ? base + '#snf-nsfw' : base;
  }

  function isNsfwPhoto(url) {
    return !!url && (/#snf-nsfw$/.test(url) || !!(photoInfo[url] && photoInfo[url].nsfw));
  }

  function restrictedStatus(v) {
    return /PENDING|REJECT|VIOLATION|AGE_ASSURANCE|PUBLICATION_REQUIRED|DELETED|REMOVED|BLOCK|FAILED|HIDDEN|PRIVATE|GATED|WITHHELD|FLAGGED|MODERAT/i.test(String(v || ''));
  }

  function restrictedImage(im) {
    if (typeof im === 'string') return !im || im === 'EMPTY_PRIMARY';
    if (!im || typeof im !== 'object') return true;
    if (im.gated === true || im.isGated === true || im.private === true || im.isPrivate === true ||
        im.pending === true || im.isPending === true || im.deleted === true || im.isDeleted === true ||
        im.public === false || im.isPublic === false) return true;
    if (restrictedStatus(im.status) || restrictedStatus(im.moderationStatus) || restrictedStatus(im.publicationStatus)) return true;
    var visibility = String(im.visibility || im.access || '').toLowerCase();
    if (visibility && visibility !== 'public') return true;
    var cls = String(im.classification || '').toUpperCase();
    return ['', 'SFW', 'NA', 'NSFW'].indexOf(cls) < 0;
  }

  function extractPhotos(userId, flat, prof) {
    var person = flat && flat.data && typeof flat.data === 'object' ? flat.data : null;
    var levels = [prof, person, flat];
    var blocked = blockedPhotos[userId] || (blockedPhotos[userId] = {});

    function block(value) {
      if (Array.isArray(value)) { value.forEach(block); return; }
      if (!value) return;
      if (typeof value === 'string') {
        var k = photoKey(userId, value);
        if (k) blocked[k] = true;
        return;
      }
      if (typeof value === 'object') {
        ['path','url','src','full','thumb','thumbnail','thumbnailUrl','thumbUrl'].forEach(function (key) {
          if (typeof value[key] === 'string') block(value[key]);
        });
      }
    }

    var scalar = ['photo','photoUrl','thumbnail','thumb','photoThumb','photoThumbnail','thumbnailUrl','thumbUrl','avatar','avatarUrl','avatarThumbnail'];
    var arrays = ['images','photos','secondaryPhotos','thumbnails','thumbs'];
    levels.forEach(function (level) {
      if (!level || typeof level !== 'object') return;
      ['gatedImages','gatedPhotos','privateImages','privatePhotos','pendingImages','withheldImages'].forEach(function (k) { block(level[k]); });
      scalar.concat(arrays).forEach(function (k) {
        var v = level[k];
        if (v == null) return;
        (Array.isArray(v) ? v : [v]).forEach(function (im) {
          if (im && typeof im === 'object' && restrictedImage(im)) block(im);
          else if (typeof im === 'string' && im === 'EMPTY_PRIMARY') block(im);
        });
      });
    });

    var candidates = [];
    function collect(im, priority) {
      var value = imageValue(im);
      if (!value || restrictedImage(im)) return;
      if (blocked[photoKey(userId, value)]) return;
      var full = photoUrlFromPath(userId, value);
      if (!full) return;
      var cls = im && typeof im === 'object' ? String(im.classification || '').toUpperCase() : '';
      var nsfw = cls === 'NSFW';
      var explicitThumb = '';
      if (im && typeof im === 'object') {
        var t = im.thumb || im.thumbnail || im.thumbnailUrl || im.thumbUrl || '';
        if (typeof t === 'object' && t) t = imageValue(t);
        if (typeof t === 'string') explicitThumb = t;
      }
      if (im && typeof im === 'object' && !im.path && !im.url && !im.src && !im.full) {
        full = thumbnailUrl(userId, '', value) || full;
      }
      var thumb = thumbnailUrl(userId, full, explicitThumb);
      if (explicitThumb && blocked[photoKey(userId, explicitThumb)]) thumb = '';
      candidates.push({
        full: full, thumb: thumb !== full ? thumb : '', nsfw: nsfw,
        sfw: cls === 'SFW',
        primary: !!(im && typeof im === 'object' && im.isPrimary),
        priority: priority, order: candidates.length
      });
    }

    levels.forEach(function (level, li) {
      if (!level || typeof level !== 'object') return;
      arrays.forEach(function (k) {
        if (Array.isArray(level[k])) level[k].forEach(function (im) { collect(im, k === 'images' ? li : 10 + li); });
      });
      scalar.forEach(function (k) {
        if (level[k]) collect(level[k], 20 + li);
      });
    });

    candidates.sort(function (a, b) {
      if (a.nsfw !== b.nsfw) return a.nsfw ? 1 : -1;
      if (a.primary !== b.primary) return a.primary ? -1 : 1;
      if (a.sfw !== b.sfw && a.priority === b.priority) return a.sfw ? -1 : 1;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.order - b.order;
    });

    // If the same image is also described by an unclassified legacy field, retain its NSFW classification.
    var nsfwKeys = {};
    candidates.forEach(function (c) { if (c.nsfw) nsfwKeys[photoKey(userId, c.full)] = true; });
    candidates.forEach(function (c) {
      if (nsfwKeys[photoKey(userId, c.full)]) c.nsfw = true;
    });
    candidates.sort(function (a, b) { return (a.nsfw ? 1 : 0) - (b.nsfw ? 1 : 0); });

    var out = [];
    var seen = {};
    candidates.forEach(function (c) {
      var k = photoKey(userId, c.full);
      if (seen[k]) {
        var prev = seen[k];
        if (!prev.thumb && c.thumb) {
          prev.thumb = markedPhoto(c.thumb, prev.nsfw);
        }
        return;
      }
      if (out.length >= 12) return;
      var full = markedPhoto(c.full, c.nsfw);
      var info = { full: full, thumb: markedPhoto(c.thumb, c.nsfw), nsfw: c.nsfw, userId: userId };
      seen[k] = info;
      photoInfo[full] = info;
      if (info.thumb) photoInfo[info.thumb] = info;
      out.push(full);
    });
    return out;
  }

  function blockedPhoto(userId, url) {
    var b = blockedPhotos[userId];
    return !!(b && url && b[photoKey(userId, url)]);
  }

  function knownPhoto(userId, preferred) {
    var list = [];
    var p = directory[userId];
    var cached = cache.profiles[userId] && cache.profiles[userId].data;
    [preferred, p && p.avatar, cached && cached.avatar].forEach(function (u) {
      if (u && typeof u === 'string' && !blockedPhoto(userId, u) && list.indexOf(u) < 0) list.push(u);
    });
    var safe = list.filter(function (u) { return !isNsfwPhoto(u); });
    return safe[0] || list[0] || '';
  }

  function mergePhotoProfile(previous, full) {
    var merged = Object.assign({}, previous, full);
    if (!full || !full.photos || !full.photos.length) {
      var oldPhotos = previous && Array.isArray(previous.photos) ? previous.photos.filter(function (u) { return !blockedPhoto(merged.id, u); }) : [];
      var old = previous && previous.avatar && !blockedPhoto(merged.id, previous.avatar) ? previous.avatar : '';
      if (!oldPhotos.length && old) oldPhotos = [old];
      merged.photos = oldPhotos;
      merged.avatar = old || oldPhotos[0] || knownPhoto(merged.id, '') || '';
    }
    return merged;
  }

  function pagePhoto(userId) {
    if (!userId || !document.documentElement) return '';
    var id = String(userId);
    function own(el) {
      return !!(el.closest && el.closest('[id^="snf-"],.snf-our-pin,.snf-photo-img,[chat-photo-message],chat-photo-message,chat-shared-profile-message'));
    }
    function source(el) {
      if (!el || own(el)) return '';
      var src = '';
      if (el.tagName === 'IMG') src = el.currentSrc || el.getAttribute('src') || '';
      else {
        var bg = (el.style && el.style.backgroundImage) || '';
        try { if (!bg || bg === 'none') bg = getComputedStyle(el).backgroundImage || ''; } catch (e) {}
        var m = String(bg).match(/url\(["']?(.*?)["']?\)/);
        if (m) src = m[1];
      }
      if (!src || /default-avatar|EMPTY_PRIMARY|gated|private/i.test(src)) return '';
      if (el.closest('[data-gated="true"],[data-private="true"],.private-photo,.gated-photo')) return '';
      try {
        var u = new URL(src, location.href);
        if (u.protocol !== 'https:' && u.protocol !== 'data:' && !(LOCAL && u.origin === location.origin)) return '';
        src = u.href;
      } catch (e) { return ''; }
      if (blockedPhoto(id, src)) return '';
      var owner = null;
      try {
        var parsed = new URL(src, location.href);
        if (/(^|\.)sniffiesassets\.com$/i.test(parsed.hostname)) owner = decodeURIComponent(parsed.pathname.split('/')[1] || '');
      } catch (e) {}
      if (owner && owner !== id && (/^[a-f0-9]{24}$/i.test(owner))) return '';
      var blurred = false;
      try {
        blurred = !!el.closest('.blurred,.blur,[class*="blurred"]');
        var f = getComputedStyle(el).filter || '';
        if (f.indexOf('blur') >= 0) blurred = true;
      } catch (e) {}
      return blurred || isNsfwPhoto(src) ? markedPhoto(src, true) : (photoInfo[src] ? markedPhoto(src, photoInfo[src].nsfw) : src);
    }
    function within(root) {
      if (!root || own(root)) return '';
      var nodes = root.querySelectorAll('img,.avatar-img,[style*="background"]');
      for (var i = 0; i < nodes.length && i < 80; i++) {
        var s = source(nodes[i]);
        if (s) return s;
      }
      return '';
    }

    var hosts = document.querySelectorAll('chat-list-vertical-item,[data-user-id],[data-userid],[data-visitor-id]');
    for (var i = 0; i < hosts.length; i++) {
      var h = hosts[i];
      if (h.id === id || h.getAttribute('data-user-id') === id || h.getAttribute('data-userid') === id || h.getAttribute('data-visitor-id') === id) {
        var found = within(h);
        if (found) return found;
      }
    }
    var links = document.querySelectorAll('a[href*="/profile/"]');
    for (var j = 0; j < links.length; j++) {
      var href = links[j].getAttribute('href') || '';
      var m = href.match(/\/profile\/([^/?#]+)/);
      if (m && m[1] === id) {
        var lf = within(links[j]);
        if (lf) return lf;
      }
    }
    var images = document.querySelectorAll('img,.avatar-img,[style*="sniffiesassets.com"]');
    for (var k = 0; k < images.length; k++) {
      var el = images[k];
      var hint = (el.getAttribute('src') || '') + ' ' + ((el.style && el.style.backgroundImage) || '') + ' ' + (el.currentSrc || '');
      if (hint.indexOf('/' + encodeURIComponent(id) + '/') < 0) continue;
      var sf = source(el);
      if (sf) return sf;
    }
    var route = location.pathname.match(/^\/profile\/([^/?#]+)/);
    if (route && route[1] === id) {
      var current = document.querySelector('#profile-photo,#profile-photo-container,.profile-image-container,[data-testid="userProfileImage"]');
      var cf = within(current);
      if (!cf && current) cf = source(current);
      if (cf) return cf;
    }
    return '';
  }

  function fetchFullPhoto(userId, visibleCheck) {
    var id = String(userId || '');
    if (!id) return Promise.resolve('');
    var cached = cache.profiles[id];
    if (cached && Date.now() - cached.at < 300000) {
      return Promise.resolve(knownPhoto(id, cached.data && cached.data.avatar));
    }
    if (fullPhotoPromises[id]) return fullPhotoPromises[id];
    if (visibleCheck && !visibleCheck()) return Promise.resolve(null);
    var generation = photoGeneration;
    var p = request('POST', '/api/user/full', { body: { userId: id } }).then(function (r) {
      if (generation !== photoGeneration) return '';
      var full = r && r.ok && r.data ? normalizeProfile(r.data) : null;
      if (full) {
        rememberPerson(full);
        cache.profiles[id] = { data: full, at: Date.now() };
        return knownPhoto(id, full.avatar);
      }
      if (r && (r.status === 403 || r.status === 429)) return '';
      cache.profiles[id] = { data: directory[id] ? Object.assign({}, directory[id], { photos: [] }) : { id: id, photos: [], avatar: '' }, at: Date.now() - 240000 };
      return knownPhoto(id, '');
    }).catch(function () { return ''; }).finally(function () {
      if (fullPhotoPromises[id] === p) delete fullPhotoPromises[id];
    });
    fullPhotoPromises[id] = p;
    return p;
  }

  var photoGeneration = 0;
  var photoObserver = null;
  var photoWaiting = typeof Map === 'function' ? new Map() : null;

  function elementVisible(el) {
    if (!el || !el.isConnected || !el.getClientRects().length) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < (window.innerHeight || 0) && r.left < (window.innerWidth || 0);
  }

  function whenPhotoVisible(el, cb) {
    if (typeof IntersectionObserver !== 'function' || !photoWaiting) {
      if (elementVisible(el)) cb();
      else setTimeout(function retry() {
        if (!el.isConnected) return;
        if (elementVisible(el)) cb();
        else setTimeout(retry, 1000);
      }, 300);
      return;
    }
    if (!photoObserver) {
      photoObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var fn = photoWaiting.get(entry.target);
          if (!fn) return;
          photoObserver.unobserve(entry.target);
          photoWaiting.delete(entry.target);
          fn();
        });
      });
    }
    photoWaiting.set(el, cb);
    photoObserver.observe(el);
    if (photoWaiting.size > 100) {
      photoWaiting.forEach(function (_, node) {
        if (node !== el && !node.isConnected) {
          photoObserver.unobserve(node);
          photoWaiting.delete(node);
        }
      });
    }
  }

  function installPhotoStyle() {
    if (document.getElementById('snf-shared-photo-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-shared-photo-style';
    st.textContent = [
      '.snf-photo-host{position:relative!important;overflow:hidden}',
      '.snf-photo-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;border:0;border-radius:inherit;z-index:0;pointer-events:none}',
      '.snf-photo-host>.snf-nb-dot,.snf-photo-host>.snf-nb-dist{z-index:3}',
      '.snf-photo-host.snf-on::after{z-index:3}',
      '.snf-photo-blur{filter:blur(14px);transform:scale(1.15)}',
      '.snf-photo-reveal{position:absolute;inset:0;z-index:2;width:100%;height:100%;margin:0;padding:3px;border:0;border-radius:inherit;background:rgba(7,16,30,.28);color:#fff;font:600 12px/1.15 Roboto,sans-serif;text-shadow:0 1px 3px #000;cursor:pointer;display:flex;align-items:center;justify-content:center;text-align:center;white-space:normal;overflow-wrap:anywhere;box-sizing:border-box}',
      '.snf-photo-gallery-item{position:relative;flex:0 0 180px;width:180px;height:220px;border-radius:10px;background:#0a1526;border:1px solid rgba(255,255,255,.12)}',
      '.snf-ib-av.snf-photo-host .snf-photo-reveal,.snf-sheet-av.snf-photo-host .snf-photo-reveal,.snf-our-pin-av.snf-photo-host .snf-photo-reveal{font-size:8px;padding:2px;line-height:1.05}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function renderPhoto(container, userId, preferred, opts) {
    opts = opts || {};
    installPhotoStyle();
    var id = userId ? String(userId) : '';
    container.classList.add('snf-photo-host');
    container.style.backgroundImage = '';
    container.dataset.snfPhotoUser = id;

    var old = container.__snfPhoto;
    var state = { cancelled: false, current: '' };
    if (old) old.cancelled = true;
    container.__snfPhoto = state;

    var img = container.querySelector(':scope > .snf-photo-img');
    if (!img) {
      img = document.createElement('img');
      img.className = 'snf-photo-img';
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.style.visibility = 'hidden';
      container.insertBefore(img, container.firstChild);
    }

    var tried = {};
    var queue = [];
    var stage = 0;
    var started = false;
    var finishedApi = false;
    var generation = photoGeneration;

    function alive() { return !state.cancelled && generation === photoGeneration; }

    function addPair(url) {
      if (!url || blockedPhoto(id, url)) return;
      var info = photoInfo[url];
      queue.push(url);
      var thumb = info && info.thumb;
      if (!thumb && !(info && info.thumb === url)) thumb = thumbnailUrl(id, url, '');
      if (thumb && isNsfwPhoto(url)) thumb = markedPhoto(thumb, true);
      if (thumb && thumb !== url) queue.push(thumb);
    }

    function clearReveal() {
      var b = container.querySelector(':scope > .snf-photo-reveal');
      if (b) b.remove();
    }

    function show(url) {
      if (!alive()) return;
      state.current = url;
      var nsfw = isNsfwPhoto(url);
      img.classList.toggle('snf-photo-blur', nsfw);
      img.style.visibility = 'visible';
      container.dataset.snfPhoto = nsfw ? 'nsfw' : 'shown';
      clearReveal();
      if (nsfw) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'snf-photo-reveal';
        var label = SNF.t ? SNF.t('Tocar para ver') : 'Tocar para ver';
        if (SNF.lang && SNF.lang() === 'en') label = 'Tap to view';
        b.textContent = label;
        b.setAttribute('aria-label', label);
        b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
        b.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          img.classList.remove('snf-photo-blur');
          container.dataset.snfPhoto = 'revealed';
          b.remove();
        });
        container.appendChild(b);
      }
    }

    function next() {
      if (!alive()) return;
      while (queue.length) {
        var url = queue.shift();
        if (!url || tried[url] || blockedPhoto(id, url)) continue;
        tried[url] = true;
        tryLoad(url);
        return;
      }
      img.style.visibility = 'hidden';
      img.removeAttribute('src');
      clearReveal();
      state.current = '';
      container.dataset.snfPhoto = 'empty';

      if (opts.gallery && opts.index > 0) return;
      if (stage === 0) {
        stage = 1;
        var dom = pagePhoto(id);
        if (dom && !tried[dom]) {
          queue.push(dom);
          next();
          return;
        }
      }
      if (stage <= 1 && !finishedApi) {
        stage = 2;
        waitAndFetch();
      }
    }

    function tryLoad(url) {
      var loader = new Image();
      loader.referrerPolicy = 'no-referrer';
      loader.onload = function () {
        if (!alive()) return;
        img.src = url;
        show(url);
      };
      loader.onerror = function () { if (alive()) next(); };
      loader.src = url;
    }

    function waitAndFetch() {
      if (finishedApi || !alive()) return;
      var run = function () {
        if (!alive() || finishedApi) return;
        if (!elementVisible(container)) {
          if (container.isConnected) whenPhotoVisible(container, run);
          else {
            // The observer disconnected this element; reattach observation if Angular or the app inserts it later.
            setTimeout(function () {
              if (!alive()) return;
              if (container.isConnected) whenPhotoVisible(container, run);
            }, 500);
          }
          return;
        }
        finishedApi = true;
        var cached = cache.profiles[id];
        var hadCachedPhoto = cached && cached.data && cached.data.avatar;
        fetchFullPhoto(id, function () { return elementVisible(container); }).then(function (url) {
          if (!alive()) return;
          if (url === null) {
            finishedApi = false;
            whenPhotoVisible(container, run);
            return;
          }
          if (url) {
            var before = Object.keys(tried).length;
            addPair(url);
            if (queue.some(function (u) { return !tried[u]; })) {
              nextFromApi();
              return;
            }
            if (hadCachedPhoto && opts.refreshCached && before >= 0) {
              // Keep the cached response; do not bypass the cache.
            }
          }
        });
      };
      whenPhotoVisible(container, run);
    }

    function nextFromApi() {
      next();
    }

    function start() {
      if (started || !alive()) return;
      started = true;
      if (opts.gallery) addPair(preferred);
      else {
        var initial = preferred && !blockedPhoto(id, preferred) ? preferred : knownPhoto(id, '');
        if (initial && isNsfwPhoto(initial)) {
          var safer = knownPhoto(id, '');
          if (safer && !isNsfwPhoto(safer)) initial = safer;
        }
        addPair(initial);
      }
      next();
    }

    // Load displayed images only when the card or avatar becomes visible.
    whenPhotoVisible(container, start);
    return state;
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

  function detectUnits(data) {
    try {
      var u = (data && data.user) || (data && data.visitor) || data || {};
      var d = (u && u.data) || {};
      var prefs = d.preferences || d.settings || u.preferences || u.settings || data.settings || {};
      var raw = pick(prefs, ['distanceUnit', 'distanceUnits', 'units', 'unit', 'measurementSystem']) ||
        pick(d, ['distanceUnit', 'units', 'measurementSystem']) ||
        pick(u, ['distanceUnit', 'units', 'measurementSystem']) || '';
      if (typeof prefs.metric === 'boolean') return prefs.metric ? 'km' : 'mi';
      if (typeof d.useMetric === 'boolean') return d.useMetric ? 'km' : 'mi';
      var s = String(raw || '').toLowerCase();
      if (s === 'km' || s === 'kilometers' || s === 'metric' || s === 'm') return 'km';
      if (s === 'mi' || s === 'miles' || s === 'imperial' || s === 'ft') return 'mi';
      var cc = String(pick(u, ['country', 'countryCode']) || pick(d, ['country', 'countryCode']) || '').toUpperCase();
      if (cc && cc !== 'US' && cc !== 'GB' && cc !== 'UK') return 'km';
    } catch (e) {}
    return 'mi';
  }

  function ingestAuth(data) {
    if (!data || typeof data !== 'object') return;
    var u = data.user || data.visitor || data;
    var d = (u && u.data && typeof u.data === 'object') ? u.data : {};
    var prof = (d.profile && typeof d.profile === 'object') ? d.profile : ((u && u.profile && typeof u.profile === 'object') ? u.profile : {});
    var uid = data._id || (u && u._id) || (data.visitor && data.visitor._id) || '';
    if (uid) {
      if (myId && myId !== uid) clearCaches();
      myId = String(uid);
    }
    var acc = data.accountType || d.accountType || (u && u.accountType);
    if (acc) accountType = String(acc).toLowerCase();
    var name = pick(u, ['name', 'displayName', 'username']) || pick(prof, ['name', 'displayName', 'username']) || pick(d, ['name', 'displayName', 'username']) || '';
    var country = String(pick(u, ['country', 'countryCode']) || pick(d, ['country', 'countryCode']) || prof.countryCode || '');
    var coords = extractCoords(u, d, prof);
    var isPlus = /plus|pro|premium|paid|vip/i.test(accountType) || !!(d.isPlus || u.isPlus || data.isPlus);
    cache.auth = {
      id: myId,
      name: String(name || ''),
      accountType: accountType,
      isPlus: isPlus,
      units: detectUnits(data),
      online: isOnlineFrom(u, d),
      lastActive: pick(u, ['lastActive']) || d.connectUpdateTime || '',
      country: country,
      coords: coords,
      raw: data
    };
  }

  function formatDistance(miles) {
    if (miles == null || !isFinite(Number(miles))) return '';
    var val = Number(miles);
    var u = (cache.auth && cache.auth.units) || 'mi';
    if (u === 'km') {
      var km = Math.round(val * 1.60934 * 10) / 10;
      return km < 0.2 ? (Math.round(val * 1609.34) + ' m') : (km + ' km');
    }
    var mi = Math.round(val * 10) / 10;
    return mi + ' mi';
  }

  function formatLastSeen(ts, online) {
    var en = SNF.lang && SNF.lang() === 'en';
    if (online) return en ? 'Online' : 'En línea';
    var ms = parseDateMs(ts);
    if (!ms) return '';
    var diffMin = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (diffMin < 2) return en ? 'Active now' : 'Activo ahora';
    if (diffMin < 60) return en ? (diffMin + 'm ago') : ('Hace ' + diffMin + ' min');
    var h = Math.round(diffMin / 60);
    if (h < 24) return en ? (h + 'h ago') : ('Hace ' + h + ' h');
    var days = Math.round(h / 24);
    return en ? (days + 'd ago') : ('Hace ' + days + ' d');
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
    var blockedOut = [];
    var blockedSeen = {};
    var rawBlocked = (data && (data.blockedUsers || data.blockedUserIds || data.blocks)) || (cd && (cd.blockedUsers || cd.blockedUserIds)) || [];
    if (Array.isArray(rawBlocked)) {
      rawBlocked.forEach(function (b) {
        var bid = typeof b === 'string' ? b : String((b && (b._id || b.id || b.userId || b.blockedUserId)) || '');
        if (!bid || blockedSeen[bid]) return;
        blockedSeen[bid] = true;
        var bp = (typeof b === 'object' && b) ? normalizeProfile(b) : null;
        if (bp) rememberPerson(bp);
        var info = bp || visitors[bid] || directory[bid] || null;
        blockedOut.push({
          id: bid,
          name: (info && info.name) || ('Perfil ' + bid.slice(-4)),
          avatar: (info && info.avatar) || knownPhoto(bid, '')
        });
      });
    }
    cache.blocked = blockedOut;
    return {
      conversations: merged,
      blocked: blockedOut,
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

  var SAFE_KEY = 'snf.safeMode.v2';
  var HEALTH_KEY = 'snf.apiHealth.v1';
  var safeMemory = null;
  var healthListeners = [];
  var activeControllers = [];
  var endpointHealth = {};
  try {
    var savedHealth = sessionStorage.getItem(HEALTH_KEY);
    if (savedHealth) endpointHealth = JSON.parse(savedHealth) || {};
  } catch (e) {}

  var GUARD_TEXT = {
    'Modo seguro': 'Safe mode',
    'Protege la API con límite de ritmo, caché, pausa ante errores y respaldo de la página. Todas las funciones de API siguen activas.': 'Protects API calls with rate limits, caching, error pauses, and page fallback. All API features stay enabled.',
    'API activa · Modo seguro': 'API active · Safe mode',
    'API activa · Sin límite extra': 'API active · No extra limit',
    'API en pausa hasta ': 'API paused until ',
    'API con respaldo de página': 'API with page fallback',
    'La API cambió; usando la página': 'The API changed; using the page',
    'API en pausa temporal; usando la página': 'API temporarily paused; using the page',
    'Mostrando contenido de la página': 'Showing page content'
  };
  if (SNF.addTranslations) SNF.addTranslations(GUARD_TEXT);
  function gl(es) {
    var en = SNF.lang && SNF.lang() === 'en';
    return en && GUARD_TEXT[es] ? GUARD_TEXT[es] : es;
  }

  function formatClock(ms) {
    try {
      var d = new Date(ms);
      var h = String(d.getHours()).padStart(2, '0');
      var m = String(d.getMinutes()).padStart(2, '0');
      return h + ':' + m;
    } catch (e) { return ''; }
  }

  function isSafeMode() {
    try {
      if (!window.__SNF_IOS_BUNDLE__ && window.SnfBridge && typeof window.SnfBridge.isSafeMode === 'function') {
        return !!window.SnfBridge.isSafeMode();
      }
    } catch (e) {}
    if (safeMemory != null) return safeMemory;
    try {
      var raw = localStorage.getItem(SAFE_KEY);
      if (raw == null) {
        // Migration from 1.4.0 (snf.safeMode.v1): default to Safe Mode ON + API ON.
        localStorage.setItem(SAFE_KEY, '1');
        safeMemory = true;
        return true;
      }
      safeMemory = raw !== '0';
      return safeMemory;
    } catch (e) {
      return true;
    }
  }

  function notifyHealth() {
    drawSafeMode(true);
    healthListeners.slice().forEach(function (cb) {
      try { cb(); } catch (e) {}
    });
  }

  function saveHealth() {
    try { sessionStorage.setItem(HEALTH_KEY, JSON.stringify(endpointHealth)); } catch (e) {}
  }

  function healthOf(key) {
    if (!endpointHealth[key]) endpointHealth[key] = { errors: 0, unavailable: false, status: 0, reason: '' };
    return endpointHealth[key];
  }

  function unavailable(method, path) {
    var key = String(method || 'GET').toUpperCase() + ':' + String(path || '').split('?')[0];
    return !!(endpointHealth[key] && endpointHealth[key].unavailable);
  }

  function anyUnavailable() {
    return Object.keys(endpointHealth).some(function (k) { return endpointHealth[k] && endpointHealth[k].unavailable; });
  }

  function changedError(status) {
    return { ok: false, status: status || 0, apiChanged: true, code: 'api-changed', message: gl('La API cambió; usando la página') };
  }
  function blockedResult(key) {
    var h = endpointHealth[key];
    if (h && h.unavailable) return changedError(h.status);
    return null;
  }

  function recordHealth(key, result) {
    var h = healthOf(key);
    if (result.ok) {
      if (!h.unavailable && h.errors) { h.errors = 0; saveHealth(); }
      return result;
    }
    if (h.unavailable) return Object.assign({}, result, changedError(result.status));
    var status = result.status || 0;
    if (result.authRequired || result.rateLimited) return result;
    h.errors = (h.errors || 0) + 1;
    if (status === 404 || status === 410 || result.unexpectedShape || h.errors >= 3) {
      h.unavailable = true;
      h.status = status;
      h.reason = status === 404 || status === 410 ? 'gone' : (result.unexpectedShape ? 'shape' : 'errors');
      saveHealth();
      notifyHealth();
      return Object.assign({}, result, changedError(status));
    }
    saveHealth();
    return result;
  }

  function obj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function profileShape(v) {
    if (!obj(v)) return false;
    if (v.user != null) return profileShape(v.user);
    if (v.visitor != null) return profileShape(v.visitor);
    return !!(v._id || v.id);
  }
  function expectedShape(method, path, data) {
    if (method === 'PUT' && path === '/api/visitor/current/location') return data == null || obj(data) || typeof data === 'boolean';
    if (!obj(data) && !Array.isArray(data)) return false;
    if (path === '/api/authenticate/current') {
      return obj(data) && !!(data._id || (obj(data.user) && data.user._id) || (obj(data.visitor) && data.visitor._id));
    }
    if (path === '/api/v2/post-authentication/chat-data') {
      var cd = data.conversationData;
      if (!obj(cd)) return false;
      if (cd.conversations == null && cd.pinnedConversations == null) return false;
      if (cd.conversations != null && !Array.isArray(cd.conversations)) return false;
      if (cd.pinnedConversations != null && !Array.isArray(cd.pinnedConversations)) return false;
      var all = (cd.conversations || []).concat(cd.pinnedConversations || []);
      return all.every(function (c) { return obj(c) && !!(c._id || c.id); });
    }
    if (path === '/api/messages') {
      return obj(data) && Array.isArray(data.messages) && data.messages.every(function (m) {
        return obj(m) && !!(m._id || m.id) && (m.author != null || m.userIdFrom != null);
      });
    }
    if (path === '/api/advanced-filter/search') {
      return obj(data) && obj(data.result) && Array.isArray(data.result.nearbyUsers) &&
        data.result.nearbyUsers.every(function (p) { return profileShape(p); });
    }
    if (path === '/api/user/full') return profileShape(data);
    if (path === '/api/visitor/current/location') {
      if (!obj(data) || !Object.prototype.hasOwnProperty.call(data, 'location')) return false;
      if (data.location == null) return true;
      return obj(data.location) && Array.isArray(data.location.coordinates) && data.location.coordinates.length >= 2;
    }
    return true;
  }

  function setSafeMode(on) {
    on = !!on;
    safeMemory = on;
    try { localStorage.setItem(SAFE_KEY, on ? '1' : '0'); } catch (e) {}
    try {
      if (!window.__SNF_IOS_BUNDLE__ && window.SnfBridge && typeof window.SnfBridge.setSafeMode === 'function') {
        window.SnfBridge.setSafeMode(on);
      }
    } catch (e) {}
    lastSafe = on;
    notifyHealth();
    return on;
  }

  function apiStatusInfo() {
    var now = Date.now();
    recentReqs = recentReqs.filter(function (t) { return now - t < 60000; });
    var paused = now < backoffUntil;
    var degraded = anyUnavailable();
    var safe = isSafeMode();
    var text, tone;
    if (paused) {
      text = gl('API en pausa hasta ') + formatClock(backoffUntil);
      tone = 'warn';
    } else if (degraded) {
      text = gl('API con respaldo de página');
      tone = 'warn';
    } else if (safe) {
      text = gl('API activa · Modo seguro');
      tone = 'ok';
    } else {
      text = gl('API activa · Sin límite extra');
      tone = 'info';
    }
    return {
      safeMode: safe,
      paused: paused,
      pausedUntil: paused ? backoffUntil : 0,
      pausedUntilText: paused ? formatClock(backoffUntil) : '',
      degraded: degraded,
      activeCount: activeCount,
      queued: queue.length,
      requestsLastMin: recentReqs.length,
      text: text,
      tone: tone
    };
  }

  var lastSafe = null;
  var safeRow = null;
  function drawSafeMode(force) {
    var panel = document.getElementById('snf-panel');
    if (!panel) return;
    var on = isSafeMode();
    var st = apiStatusInfo();
    var label = gl('Modo seguro');
    var desc = gl('Protege la API con límite de ritmo, caché, pausa ante errores y respaldo de la página. Todas las funciones de API siguen activas.');
    var sig = [on, label, st.text, st.tone].join('|');
    if (!document.getElementById('snf-safe-mode-style')) {
      var style = document.createElement('style');
      style.id = 'snf-safe-mode-style';
      style.textContent =
        '#snf-panel #snf-safe-mode{box-sizing:border-box;display:flex;align-items:flex-start;gap:8px;margin:0 0 10px;padding:8px 9px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(7,16,30,.48);color:#d4d9e4;cursor:pointer}' +
        '#snf-panel #snf-safe-mode input{width:18px;height:18px;margin:1px 0 0;padding:0;flex:none;accent-color:#e6c98a}' +
        '#snf-safe-mode .snf-safe-head{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}' +
        '#snf-safe-mode .snf-safe-pill{display:inline-block;padding:1px 7px;border-radius:999px;font-size:10.5px;font-weight:600;letter-spacing:.15px}' +
        '#snf-safe-mode .snf-safe-pill.ok{background:rgba(56,211,159,.14);color:#6be6b9;border:1px solid rgba(56,211,159,.35)}' +
        '#snf-safe-mode .snf-safe-pill.info{background:rgba(75,132,230,.18);color:#9cc2ff;border:1px solid rgba(75,132,230,.4)}' +
        '#snf-safe-mode .snf-safe-pill.warn{background:rgba(255,204,0,.14);color:#ffd54f;border:1px solid rgba(255,204,0,.4)}' +
        '#snf-safe-mode .snf-safe-desc{display:block;font-size:11px;line-height:1.35;color:#aebcd0;margin-top:3px}' +
        '.snf-api-notice{padding:7px 12px;background:rgba(255,204,0,.12);border-bottom:1px solid rgba(255,204,0,.32);color:#ffd54f;font-size:12px;line-height:1.35}';
      (document.head || document.documentElement).appendChild(style);
    }
    if (!safeRow) {
      safeRow = document.createElement('label');
      safeRow.id = 'snf-safe-mode';
      safeRow.setAttribute('data-snf-user', '');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.id = 'snf-safe-mode-toggle';
      input.setAttribute('role', 'switch');
      input.onchange = function () { setSafeMode(input.checked); };
      var box = document.createElement('span');
      box.style.minWidth = '0';
      box.style.flex = '1';
      var head = document.createElement('span');
      head.className = 'snf-safe-head';
      var title = document.createElement('strong');
      title.className = 'snf-safe-title';
      title.style.fontSize = '13px';
      var pill = document.createElement('span');
      pill.className = 'snf-safe-pill ok';
      head.appendChild(title);
      head.appendChild(pill);
      var d = document.createElement('span');
      d.className = 'snf-safe-desc';
      box.appendChild(head);
      box.appendChild(d);
      safeRow.appendChild(input);
      safeRow.appendChild(box);
    }
    var anchor = panel.querySelector('#snf-unified-launcher') || panel.querySelector('#snf-accounts') || panel.querySelector('#snf-panel-head');
    if (anchor) {
      if (anchor.nextSibling !== safeRow) anchor.insertAdjacentElement('afterend', safeRow);
    } else if (safeRow.parentElement !== panel) panel.insertBefore(safeRow, panel.firstChild);
    if (force || safeRow.dataset.sig !== sig) {
      safeRow.dataset.sig = sig;
      safeRow.querySelector('input').checked = on;
      safeRow.querySelector('.snf-safe-title').textContent = label;
      var pEl = safeRow.querySelector('.snf-safe-pill');
      pEl.className = 'snf-safe-pill ' + st.tone;
      pEl.textContent = st.text;
      safeRow.querySelector('.snf-safe-desc').textContent = desc;
    }
  }

  function ownPageElement(el) {
    return !el || !!(el.closest && el.closest('#snf-panel,[id^="snf-"][id$="-sheet"],.snf-our-pin'));
  }
  function pageText(el) {
    if (!el) return '';
    return String(el.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function pageId(el) {
    if (!el) return '';
    try { if (SNF.idOf) { var id = SNF.idOf(el); if (id) return String(id); } } catch (e) {}
    var host = el.closest ? el.closest('[data-user-id],[data-userid],[data-visitor-id]') : null;
    if (host) return host.getAttribute('data-user-id') || host.getAttribute('data-userid') || host.getAttribute('data-visitor-id') || '';
    return '';
  }
  function visiblePageName(el, id) {
    var c = el.querySelectorAll('[data-testid="cruiserNameLabel"],[data-testid="profileName"],[class*="name" i],[class*="title" i],strong,b');
    for (var i = 0; i < c.length; i++) {
      if (c[i].closest('[data-testid="msgConversationPreview"],[data-testid="chatListMsgPreview"],.content-preview')) continue;
      var t = pageText(c[i]);
      if (t && t.length <= 80) return t;
    }
    var img = el.querySelector('img[alt]');
    if (img && img.getAttribute('alt')) return img.getAttribute('alt').trim();
    var aria = el.getAttribute('aria-label') || el.getAttribute('title');
    if (aria) return aria.trim();
    return el.matches && el.matches('img') ? ((SNF.lang && SNF.lang() === 'en') ? 'Profile ' : 'Perfil ') + id.slice(-4) :
      ((SNF.lang && SNF.lang() === 'en') ? 'Profile ' : 'Perfil ') + id.slice(-4);
  }

  function pageConversations() {
    var out = [], seen = {};
    var rows = [];
    try { rows = SNF.chatRows ? SNF.chatRows() : []; } catch (e) {}
    rows.forEach(function (row) {
      if (ownPageElement(row)) return;
      var id;
      try { id = String(row.dataset.snfId || SNF.idOf(row) || ''); } catch (e) { id = ''; }
      if (!id || seen[id]) return;
      seen[id] = true;
      var unit = row.closest('chat-list-vertical-item') || row;
      var preview = unit.querySelector('[data-testid="msgConversationPreview"],[data-testid="chatListMsgPreview"],.content-preview');
      var unreadEl = unit.querySelector('[data-testid*="unread" i],[class*="unread" i]');
      var unreadText = pageText(unreadEl);
      var unread = /^\d+$/.test(unreadText) ? Number(unreadText) : 0;
      var cid = 'page-' + id;
      (cache.inbox && cache.inbox.conversationData ? (cache.inbox.conversationData.pinnedConversations || []).concat(cache.inbox.conversationData.conversations || []) : []).forEach(function (c) {
        if (c && resolvePartnerId(c, myId) === id) cid = String(c._id || c.id || cid);
      });
      out.push({
        conversationId: cid, userId: id, name: visiblePageName(unit, id), age: null,
        avatar: pagePhoto(id) || knownPhoto(id, ''), online: false, unread: unread,
        preview: pageText(preview), lastAt: 0, mine: false, nativePinned: false, location: '', fromPage: true
      });
    });
    return out;
  }

  function pagePeople() {
    var out = [], seen = {};
    function add(id, el) {
      id = String(id || '');
      if (!id || seen[id] || id === myId || ownPageElement(el)) return;
      seen[id] = true;
      var avatar = pagePhoto(id) || knownPhoto(id, '');
      var name = el.tagName === 'IMG' ? (el.getAttribute('alt') || '') : visiblePageName(el, id);
      if (!name) name = (directory[id] && directory[id].name) || ((SNF.lang && SNF.lang() === 'en') ? 'Profile ' : 'Perfil ') + id.slice(-4);
      out.push({ id: id, name: name, rawName: name, age: null, bio: '', distance: null, online: false, photos: avatar ? [avatar] : [], avatar: avatar, city: '', state: '', stats: [], fromPage: true });
    }
    var selectors = [
      ['[data-testid="markerUserContainer"],app-marker-user-content,.maplibregl-marker', 'marker'],
      ['[data-user-id],[data-userid],[data-visitor-id]', 'attr'],
      ['a[href*="/profile/"],a[href*="/profiles/"]', 'link']
    ];
    selectors.forEach(function (pair) {
      document.querySelectorAll(pair[0]).forEach(function (el) {
        if (ownPageElement(el)) return;
        var id = '';
        if (pair[1] === 'link') {
          var m = (el.getAttribute('href') || '').match(/\/profiles?\/([^/?#]+)/);
          if (m) id = m[1];
        } else {
          id = el.getAttribute('data-user-id') || el.getAttribute('data-userid') || el.getAttribute('data-visitor-id') || '';
          if (!id) {
            var inner = el.querySelector('[data-user-id],[data-userid],[data-visitor-id]');
            if (inner) id = inner.getAttribute('data-user-id') || inner.getAttribute('data-userid') || inner.getAttribute('data-visitor-id') || '';
          }
          if (!id) id = pageId(el);
        }
        if (id) add(id, el);
      });
    });
    pageConversations().forEach(function (c) {
      if (seen[c.userId] || c.userId === myId) return;
      seen[c.userId] = true;
      out.push({ id: c.userId, name: c.name, rawName: c.name, age: null, bio: '', distance: null, online: false, photos: c.avatar ? [c.avatar] : [], avatar: c.avatar, city: '', state: '', stats: [], fromPage: true });
    });
    document.querySelectorAll('img[src*="profile.sniffiesassets.com/"]').forEach(function (img) {
      if (ownPageElement(img)) return;
      try {
        var u = new URL(img.getAttribute('src'), location.href);
        var id = decodeURIComponent(u.pathname.split('/')[1] || '');
        if (/^[a-f0-9]{24}$/i.test(id)) add(id, img);
      } catch (e) {}
    });
    return out;
  }

  function pageMessages(c) {
    var out = [];
    if (!c) return out;
    var id = String(c.userId || '');
    var matchesRoute = false;
    var route = location.pathname.match(/^\/profile\/([^/?#]+)\/chat/);
    if (route && route[1] === id) matchesRoute = true;
    var containers = [];
    if (matchesRoute) {
      var panel = document.querySelector('app-profile-panel-chat,app-chat-messages,.chat-messages,[data-testid="chatMessages"]');
      if (panel && !ownPageElement(panel)) containers.push(panel);
    }
    document.querySelectorAll('[data-conversation-id]').forEach(function (el) {
      if (!ownPageElement(el) && el.getAttribute('data-conversation-id') === String(c.conversationId) && containers.indexOf(el) < 0) containers.push(el);
    });
    containers.forEach(function (container) {
      container.querySelectorAll('app-chat-message,[data-testid="chatMessage"],[data-testid="messageBubble"],.message-bubble').forEach(function (el, i) {
        if (el.parentElement && el.parentElement.closest('app-chat-message,[data-testid="chatMessage"],[data-testid="messageBubble"],.message-bubble')) return;
        var textEl = el.querySelector('[data-testid="messageText"],.message-text,.message-content');
        var text = pageText(textEl || el);
        if (!text) return;
        var cls = String(el.className || '');
        var author = el.getAttribute('data-author') || '';
        var mine = !!(myId && author === myId) || el.getAttribute('data-mine') === 'true' ||
          /(^|[\s_-])(sent|mine|outgoing|own)([\s_-]|$)/i.test(cls) ||
          !!el.querySelector('.sent,.mine,.outgoing');
        out.push({ id: 'page-msg-' + out.length, author: author, mine: mine, text: text, photo: '', at: 0 });
      });
    });
    if (!out.length) {
      var found = pageConversations().filter(function (x) { return x.userId === id; })[0];
      if (found && found.preview) out.push({ id: 'page-preview-' + id, author: id, mine: false, text: found.preview, photo: '', at: 0 });
      else if (c.preview) out.push({ id: 'page-preview-' + id, author: c.mine ? myId : id, mine: !!c.mine, text: c.preview, photo: '', at: 0 });
    }
    return out;
  }

  function fallbackNotice(sheet, paths) {
    if (!sheet) return;
    var paused = Date.now() < backoffUntil;
    var changed = (paths || []).some(function (p) {
      var parts = p.split(' ');
      return parts.length === 2 ? unavailable(parts[0], parts[1]) : Object.keys(endpointHealth).some(function (k) {
        return k.slice(k.indexOf(':') + 1) === p && endpointHealth[k] && endpointHealth[k].unavailable;
      });
    });
    var notice = sheet.querySelector(':scope > .snf-api-notice');
    if (!paused && !changed) { if (notice) notice.remove(); return; }
    drawSafeMode(false);
    if (!notice) {
      notice = document.createElement('div');
      notice.className = 'snf-api-notice';
      notice.setAttribute('role', 'status');
      notice.setAttribute('data-snf-user', '');
      var body = sheet.querySelector('#snf-nb-body,#snf-ib-body,#snf-hub-body');
      if (body) sheet.insertBefore(notice, body);
      else sheet.appendChild(notice);
    }
    var text = paused
      ? (gl('API en pausa hasta ') + formatClock(backoffUntil) + ' · ' + gl('Mostrando contenido de la página'))
      : gl('La API cambió; usando la página');
    if (notice.textContent !== text) notice.textContent = text;
  }

  function looksLikeCloudflare(status, headers, text) {
    try {
      if (headers && headers.get && headers.get('cf-mitigated')) return true;
    } catch (e) {}
    if (!text || typeof text !== 'string') return false;
    if (status === 403 || status === 503 || text.indexOf('<!DOCTYPE html') >= 0 || text.indexOf('<html') >= 0) {
      return /Just a moment|cf-browser-verification|challenge-platform|Attention Required!\s*\|\s*Cloudflare/i.test(text);
    }
    return false;
  }

  function schedulePump(delayMs) {
    if (pumpTimer) return;
    pumpTimer = setTimeout(function () {
      pumpTimer = null;
      pumpQueue();
    }, Math.max(50, delayMs || 100));
  }

  function pumpQueue() {
    var safe = isSafeMode();
    var maxConc = safe ? 1 : 2;
    var minGap = safe ? 650 : 0;
    var maxPerMin = safe ? 24 : 90;
    while (activeCount < maxConc && queue.length) {
      var now = Date.now();
      recentReqs = recentReqs.filter(function (t) { return now - t < 60000; });
      if (safe && recentReqs.length >= maxPerMin) {
        var waitWindow = Math.max(250, 60000 - (now - recentReqs[0]) + 50);
        schedulePump(waitWindow);
        return;
      }
      if (minGap > 0 && now - lastRequestAt < minGap) {
        schedulePump(minGap - (now - lastRequestAt));
        return;
      }
      var job = queue.shift();
      activeCount++;
      lastRequestAt = Date.now();
      recentReqs.push(lastRequestAt);
      job.run().finally(function () {
        activeCount--;
        pumpQueue();
      });
    }
  }

  function cacheTtlFor(m, cleanPath) {
    var safe = isSafeMode();
    if (m === 'POST' && cleanPath === '/api/user/full') return safe ? 300000 : 120000;
    if (m === 'GET' && cleanPath === '/api/visitor/current/location') return safe ? 90000 : 30000;
    if (m === 'GET' && cleanPath === '/api/v2/notifications') return safe ? 120000 : 45000;
    if (m === 'GET' && (cleanPath === '/api/place/favorites' || cleanPath === '/api/place/metadata' || cleanPath === '/api/clinics' || cleanPath === '/api/city/search/coordinates' || cleanPath.indexOf('/aapi/') === 0 || cleanPath.indexOf('/api/visitor/current/subscription') === 0 || cleanPath.indexOf('/api/video-allotments/') === 0)) {
      return safe ? 180000 : 60000;
    }
    return 0;
  }

  function request(method, path, opts) {
    opts = opts || {};
    var m = String(method || 'GET').toUpperCase();
    var cleanPath = String(path || '').split('?')[0];
    if (!isEndpointAllowed(m, cleanPath)) {
      return Promise.resolve({ ok: false, status: 0, message: 'Endpoint no permitido: ' + m + ' ' + cleanPath });
    }
    var endpointKey = m + ':' + cleanPath;
    var blocked = blockedResult(endpointKey);
    if (blocked) return Promise.resolve(blocked);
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
    var ttl = typeof opts.cacheMs === 'number' ? opts.cacheMs : cacheTtlFor(m, cleanPath);

    // Return fresh cache if available and not forced
    if (!opts.force && ttl > 0 && responseCache[dedupeKey] && (Date.now() - responseCache[dedupeKey].at < ttl)) {
      return Promise.resolve(Object.assign({}, responseCache[dedupeKey].res, { cached: true }));
    }

    // If paused by backoff, serve stale cache if available, else return paused error
    if (Date.now() < backoffUntil) {
      if (responseCache[dedupeKey]) {
        return Promise.resolve(Object.assign({}, responseCache[dedupeKey].res, { cached: true, stale: true }));
      }
      var waitSec = Math.ceil((backoffUntil - Date.now()) / 1000);
      return Promise.resolve({
        ok: false,
        rateLimited: true,
        status: 429,
        pausedUntil: backoffUntil,
        retryAfterMs: backoffUntil - Date.now(),
        message: gl('API en pausa hasta ') + formatClock(backoffUntil) + ' (' + waitSec + ' s)'
      });
    }

    if (inFlight[dedupeKey]) return inFlight[dedupeKey];

    var promise = new Promise(function (resolve) {
      queue.push({
        run: function () {
          var stopped = blockedResult(endpointKey);
          if (stopped) {
            resolve(stopped);
            return Promise.resolve();
          }
          if (Date.now() < backoffUntil) {
            if (responseCache[dedupeKey]) {
              resolve(Object.assign({}, responseCache[dedupeKey].res, { cached: true, stale: true }));
              return Promise.resolve();
            }
            resolve({
              ok: false,
              rateLimited: true,
              status: 429,
              pausedUntil: backoffUntil,
              message: gl('API en pausa hasta ') + formatClock(backoffUntil)
            });
            return Promise.resolve();
          }
          var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
          var timer = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (e) {} }, opts.timeoutMs || 15000);
          var headers = { 'Accept': 'application/json, text/plain, */*', 'ngsw-bypass': 'true' };
          if (bodyStr) headers['Content-Type'] = 'application/json';
          var init = { method: m, credentials: 'include', headers: headers, __snfInternal: true };
          if (bodyStr) init.body = bodyStr;
          if (ctrl) init.signal = ctrl.signal;
          if (ctrl) activeControllers.push(ctrl);
          var settled = false;
          function finish(result) {
            if (settled) return;
            settled = true;
            if (ctrl) {
              var ix = activeControllers.indexOf(ctrl);
              if (ix >= 0) activeControllers.splice(ix, 1);
            }
            if (result && result.ok && ttl > 0) {
              responseCache[dedupeKey] = { res: result, at: Date.now() };
            }
            resolve(recordHealth(endpointKey, result));
          }
          function applyBackoff(st, headersObj, reasonMsg) {
            var ra = headersObj && headersObj.get && headersObj.get('Retry-After');
            var maxBackoff = isSafeMode() ? 300000 : 120000;
            var ms = ra && isFinite(Number(ra)) ? Math.max(5000, Math.min(maxBackoff, Number(ra) * 1000)) : backoffMs;
            backoffUntil = Date.now() + ms;
            backoffMs = Math.min(maxBackoff, backoffMs * 2);
            notifyHealth();
            return finish({
              ok: false,
              rateLimited: true,
              status: st,
              pausedUntil: backoffUntil,
              retryAfterMs: ms,
              message: reasonMsg || (gl('API en pausa hasta ') + formatClock(backoffUntil))
            });
          }
          return fetch(url, init).then(function (res) {
            clearTimeout(timer);
            var st = res.status;
            if (st === 401 || (st === 205 && cleanPath === '/api/authenticate/current')) {
              clearCaches();
              return finish({ ok: false, authRequired: true, status: st, message: 'Inicia sesión en Sniffies para ver estos datos.' });
            }
            if (st === 403 || st === 429 || (st >= 500 && st <= 599)) {
              return applyBackoff(st, res.headers);
            }
            return res.text().then(function (text) {
              if (looksLikeCloudflare(st, res.headers, text)) {
                return applyBackoff(403, res.headers, gl('API en pausa hasta ') + formatClock(Date.now() + backoffMs));
              }
              var data = null;
              try { data = text ? JSON.parse(text) : {}; } catch (e) { data = null; }
              if (!res.ok) {
                return finish({ ok: false, status: st, data: data, message: (data && (data.message || data.error)) || ('Error HTTP ' + st) });
              }
              if (data === null) {
                return finish({ ok: false, status: st, unexpectedShape: true, message: gl('La API cambió; usando la página') });
              }
              if (!expectedShape(m, cleanPath, data)) {
                return finish({ ok: false, status: st, data: data, unexpectedShape: true, message: gl('La API cambió; usando la página') });
              }
              backoffMs = 15000;
              if (cleanPath === '/api/authenticate/current') ingestAuth(data);
              else if (cleanPath === '/api/v2/post-authentication/chat-data') {
                cache.inbox = data;
                cache.inboxAt = Date.now();
                ingestInboxVisitors(data);
              } else if (cleanPath === '/api/advanced-filter/search') {
                ingestNearbyUsers(data);
              } else if (cleanPath === '/api/user/full') {
                var p = normalizeProfile(data);
                if (p && p.id) {
                  rememberPerson(p);
                  cache.profiles[p.id] = { data: p, at: Date.now() };
                }
              }
              return finish({ ok: true, status: st, data: data });
            });
          }).catch(function (err) {
            clearTimeout(timer);
            var msg = err && err.name === 'AbortError' ? 'Tiempo de espera agotado.' : 'Sin conexión con Sniffies.';
            return finish({ ok: false, status: 0, networkError: true, message: msg });
          });
        }
      });
      pumpQueue();
    }).finally(function () {
      delete inFlight[dedupeKey];
    });

    inFlight[dedupeKey] = promise;
    return promise;
  }

  function ensureAuth(force) {
    if (!force && cache.auth && myId) return Promise.resolve({ ok: true, id: myId, accountType: accountType, account: cache.auth });
    return request('POST', '/api/authenticate/current', { body: {}, force: !!force }).then(function (r) {
      if (r.ok && myId) return { ok: true, id: myId, accountType: accountType, data: r.data, account: cache.auth };
      return r;
    });
  }

  function fetchProfile(userId, opts) {
    opts = opts || {};
    var id = String(userId || '');
    if (!id) return Promise.resolve({ ok: false, message: 'ID inválido' });
    var ttl = isSafeMode() ? 300000 : 120000;
    var cached = cache.profiles[id];
    if (!opts.force && cached && (Date.now() - cached.at < ttl)) {
      return Promise.resolve({ ok: true, profile: cached.data, cached: true });
    }
    return request('POST', '/api/user/full', { body: { userId: id }, force: !!opts.force }).then(function (r) {
      if (!r.ok) return r;
      var p = normalizeProfile(r.data);
      if (p && p.id) {
        rememberPerson(p);
        cache.profiles[p.id] = { data: p, at: Date.now() };
        return { ok: true, profile: p, data: r.data };
      }
      return { ok: false, message: 'Perfil no disponible' };
    });
  }

  // Fill only missing or failed visible avatars. Never rewrite a native image that
  // loaded or is still loading, and never touch the hidden loader images that paint
  // the profile-sheet background (img.hidden-img / #profile-image).
  var lastHydrateAt = 0;
  var hydrateQueued = {};

  function isProfileLoaderImage(im) {
    if (!im) return false;
    if (im.classList && im.classList.contains('hidden-img')) return true;
    if (im.id === 'profile-image') return true;
    if (im.closest && im.closest('#profile-photo, .profile-image-container, [data-testid="userProfileImage"], #profile-photo-container, app-profile-panel')) return true;
    try {
      var cs = getComputedStyle(im);
      if (cs.display === 'none' || cs.visibility === 'hidden') return true;
    } catch (e) {}
    return false;
  }

  function imageBroken(im) {
    if (!im || isProfileLoaderImage(im)) return false;
    var src = im.getAttribute('src') || '';
    if (!src) return true;
    if (/placeholder|default-avatar|EMPTY_PRIMARY|blank/i.test(src)) return true;
    // complete + zero size means the request failed. Still-loading images are complete=false.
    if (im.complete && im.naturalWidth === 0) return true;
    return false;
  }

  function assignAvatar(im, url) {
    if (!im || !url || isProfileLoaderImage(im)) return;
    if (!imageBroken(im) && im.getAttribute('src')) return;
    var cleanUrl = String(url).replace(/#snf-nsfw$/, '');
    if (!cleanUrl || im.getAttribute('src') === cleanUrl) return;
    var original = im.getAttribute('src') || '';
    var originalBg = '';
    var host = im.closest && im.closest('.profile-image-container, [data-testid="userProfileImage"]');
    if (host) originalBg = host.style.backgroundImage || '';
    im.dataset.snfOrigSrc = original;
    im.src = cleanUrl;
    if (isNsfwPhoto(url)) {
      im.style.filter = 'blur(8px)';
      im.title = (SNF.lang && SNF.lang() === 'en') ? 'Tap to view' : 'Toca para ver';
      if (!im.dataset.snfReveal) {
        im.dataset.snfReveal = '1';
        im.addEventListener('click', function () {
          im.style.filter = '';
        });
      }
    }
    im.addEventListener('error', function restore() {
      im.removeEventListener('error', restore);
      if (original && im.getAttribute('src') !== original) im.src = original;
      else if (!original) im.removeAttribute('src');
      if (host && originalBg) host.style.backgroundImage = originalBg;
    });
  }

  function hydratePageAvatars() {
    var now = Date.now();
    if (now - lastHydrateAt < 2500) return;
    lastHydrateAt = now;
    try {
      var rows = [];
      if (SNF.chatRows) rows = rows.concat(SNF.chatRows());
      document.querySelectorAll('app-cruiser-card,[data-user-id],[data-userid]').forEach(function (el) {
        if (!ownPageElement(el)) rows.push(el);
      });
      var fetchedOne = false;
      for (var i = 0; i < rows.length && i < 60; i++) {
        var el = rows[i];
        if (!el || ownPageElement(el)) continue;
        if (el.closest && el.closest('app-profile-panel, #profile-photo, .profile-image-container')) continue;
        var uid = pageId(el);
        if (!uid || uid === myId) continue;
        var imgs = el.querySelectorAll('img');
        var targetImg = null;
        for (var j = 0; j < imgs.length; j++) {
          if (imageBroken(imgs[j])) { targetImg = imgs[j]; break; }
        }
        if (!targetImg) continue;
        var known = knownPhoto(uid, '') || (directory[uid] && directory[uid].avatar) || '';
        if (known) {
          assignAvatar(targetImg, known);
        } else if (!fetchedOne && !hydrateQueued[uid] && Date.now() >= backoffUntil && elementVisible(targetImg)) {
          fetchedOne = true;
          hydrateQueued[uid] = true;
          (function (img, id) {
            fetchProfile(id).then(function (r) {
              if (r && r.ok && r.profile && r.profile.avatar) assignAvatar(img, r.profile.avatar);
            });
          })(targetImg, uid);
        }
      }
    } catch (e) {}
  }

  function unifiedRead(args) {
    args = args || {};
    var op = args.op === 'conversation' ? 'conversation' : 'inbox';
    function fail(r) {
      return {
        ok: false,
        status: (r && r.status) || 0,
        code: r && r.apiChanged ? 'api-changed' : (r && r.authRequired ? 'auth' : (r && r.rateLimited ? 'rate' : 'error')),
        message: (r && r.message) || ''
      };
    }
    return ensureAuth(false).then(function (auth) {
      if (!auth || !auth.ok || !auth.id) return fail(auth);
      var self = String(auth.id);
      if (op === 'inbox') {
        return request('GET', '/api/v2/post-authentication/chat-data').then(function (r) {
          if (!r.ok) return fail(r);
          if (String(myId) !== self) return { ok: false, code: 'auth' };
          var n = normalizeInbox(r.data || {}, self);
          return {
            ok: true,
            conversations: n.conversations.map(function (c) {
              return {
                conversationId: String(c.conversationId || ''),
                userId: String(c.userId || ''),
                name: String(c.name || ''),
                avatar: c.avatar || '',
                preview: String(c.preview || ''),
                lastAt: c.lastAt || 0,
                unread: Number(c.unread) || 0,
                mine: !!c.mine,
                location: c.location || ''
              };
            })
          };
        });
      }
      var q = { conversationId: String(args.conversationId || ''), earliestLoadedMessageId: args.cursor || 'null' };
      if (args.location) q.conversationLocation = String(args.location);
      return request('GET', '/api/messages', { query: q }).then(function (r) {
        if (!r.ok) return fail(r);
        if (String(myId) !== self) return { ok: false, code: 'auth' };
        return {
          ok: true,
          messages: normalizeMessages(r.data, self).map(function (m) {
            return { id: m.id, mine: !!m.mine, text: m.text, photo: m.photo, at: m.at || 0 };
          })
        };
      });
    });
  }

  lastSafe = isSafeMode();
  function guardTick() {
    try {
      var on = isSafeMode();
      if (on !== lastSafe) {
        lastSafe = on;
        notifyHealth();
      }
      var panel = document.getElementById('snf-panel');
      if (panel && (!safeRow || !safeRow.isConnected || !panel.classList.contains('snf-hide'))) drawSafeMode(false);
      hydratePageAvatars();
    } catch (e) {}
  }
  if (SNF.onTick) SNF.onTick(guardTick);
  setInterval(guardTick, 1500);

  SNF.api = {
    safeMode: isSafeMode,
    setSafeMode: setSafeMode,
    status: apiStatusInfo,
    unavailable: unavailable,
    health: function () { return JSON.parse(JSON.stringify(endpointHealth)); },
    onHealth: function (cb) { if (typeof cb === 'function') healthListeners.push(cb); },
    fallback: {
      people: pagePeople,
      conversations: pageConversations,
      messages: pageMessages,
      notice: fallbackNotice,
      needed: function (method, path) { return unavailable(method, path) || (Date.now() < backoffUntil); }
    },
    unifiedRead: unifiedRead,
    photos: {
      render: renderPhoto,
      isNsfw: isNsfwPhoto,
      known: knownPhoto,
      merge: mergePhotoProfile,
      page: pagePhoto
    },
    host: function () { scanResources(); return apiHost; },
    myId: function () { return myId; },
    account: function () { return cache.auth; },
    units: function () { return (cache.auth && cache.auth.units) || 'mi'; },
    formatDistance: formatDistance,
    formatLastSeen: formatLastSeen,
    blocked: function () { return cache.blocked || []; },
    fetchProfile: fetchProfile,
    hydratePageAvatars: hydratePageAvatars,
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
