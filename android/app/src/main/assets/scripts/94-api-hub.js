// ==UserScript==
// @name         Explorar API
// @summary      Panel de solo lectura para cuenta, notificaciones, lugares, comunidad, favoritos y bloqueados vía API.
// @description  Agrega el botón «Explorar» al panel del logo. Consulta cuenta, unidades, última conexión, suscripción (solo estado), notificaciones paginadas, lugares favoritos, clínicas cercanas, grupos de comunidad, favoritos con foto API y lista de bloqueados. Solo lectura y protegido por Modo seguro. Depende de Núcleo y API compartida.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || !SNF.api || window.__snfApiHub) return;
  window.__snfApiHub = true;

  var D = {
    'Explorar': 'Explore',
    'Cuenta': 'Account',
    'Notificaciones': 'Notifications',
    'Lugares': 'Places',
    'Comunidad': 'Community',
    'Favoritos y bloqueados': 'Favorites & blocked',
    'Actualizar': 'Refresh',
    'Cerrar': 'Close',
    'Cargando…': 'Loading…',
    'Cargar más': 'Load more',
    'Inicia sesión en Sniffies para ver estos datos.': 'Log in to Sniffies to view this data.',
    'Sin datos disponibles en este momento.': 'No data available right now.',
    'Tipo de cuenta': 'Account type',
    'Unidades': 'Units',
    'Última conexión': 'Last active',
    'Ciudad': 'City',
    'Suscripción': 'Subscription',
    'Video disponible': 'Video allotment',
    'Estado de la API': 'API status',
    'Lugares favoritos': 'Favorite places',
    'Clínicas cercanas': 'Nearby clinics',
    'Visitas activas': 'Active visits',
    'Grupos de comunidad': 'Community groups',
    'Favoritos': 'Favorites',
    'Bloqueados': 'Blocked',
    'Sin notificaciones.': 'No notifications.',
    'Sin lugares favoritos.': 'No favorite places.',
    'Sin grupos disponibles para esta zona.': 'No community groups available for this area.',
    'Sin usuarios bloqueados.': 'No blocked users.',
    'Solo lectura · sin marcar leídos ni modificar datos': 'Read-only · no read receipts or writes',
    'Ver perfil': 'View profile',
    'En línea': 'Online',
    'Activa': 'Active',
    'Gratis': 'Free'
  };
  if (SNF.addTranslations) SNF.addTranslations(D);
  function T(s) {
    var en = SNF.lang && SNF.lang() === 'en';
    return en && D[s] ? D[s] : s;
  }

  var activeTab = 'account';
  var state = {
    loading: false,
    error: '',
    account: null,
    city: null,
    subscription: null,
    video: null,
    notifications: [],
    notifPage: 1,
    notifMore: false,
    places: [],
    clinics: [],
    placeDetail: null,
    groups: [],
    blocked: []
  };

  function installStyle() {
    if (document.getElementById('snf-hub-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-hub-style';
    st.textContent =
      '#snf-hub-sheet{position:fixed;inset:0;z-index:2147483000;background:#07101e;color:#d4d9e4;display:flex;flex-direction:column;font-family:Roboto,system-ui,sans-serif}' +
      '#snf-hub-head{display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0c1729;border-bottom:1px solid rgba(230,201,138,.22);flex:none}' +
      '#snf-hub-head h2{margin:0;flex:1;font-size:17px;color:#e6c98a;font-weight:700}' +
      '.snf-hub-btn{min-height:36px;padding:6px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.16);background:#0f1e35;color:#d4d9e4;font-size:13px;cursor:pointer}' +
      '.snf-hub-btn.gold{border-color:rgba(230,201,138,.5);color:#e6c98a;background:rgba(230,201,138,.1)}' +
      '#snf-hub-tabs{display:flex;gap:6px;padding:9px 12px;overflow-x:auto;background:#0a1424;border-bottom:1px solid rgba(255,255,255,.08);flex:none}' +
      '.snf-hub-tab{flex:none;padding:7px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:#0f1e35;color:#b8c7dc;font-size:12.5px;cursor:pointer;white-space:nowrap}' +
      '.snf-hub-tab[aria-selected="true"]{border-color:#e6c98a;background:rgba(230,201,138,.16);color:#e6c98a;font-weight:600}' +
      '#snf-hub-body{flex:1;overflow-y:auto;padding:12px 14px 28px;-webkit-overflow-scrolling:touch}' +
      '.snf-hub-sub{font-size:11.5px;color:#8fa3be;margin:0 0 10px}' +
      '.snf-hub-sec{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#e6c98a;margin:14px 0 8px}' +
      '.snf-hub-card{background:#0f1e35;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:11px 12px;margin-bottom:9px}' +
      '.snf-hub-kv{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:13px}' +
      '.snf-hub-kv:last-child{border-bottom:0}' +
      '.snf-hub-kv span{color:#9bb0cb}' +
      '.snf-hub-kv strong{color:#f0f4fa;text-align:right;font-weight:600}' +
      '.snf-hub-row{display:flex;align-items:center;gap:10px;background:#0f1e35;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:9px 11px;margin-bottom:8px}' +
      '.snf-hub-av{width:44px;height:44px;border-radius:10px;overflow:hidden;flex:none;background:#162945;position:relative}' +
      '.snf-hub-meta{flex:1;min-width:0}' +
      '.snf-hub-title{font-size:13.5px;font-weight:600;color:#eef3fa;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.snf-hub-desc{font-size:12px;color:#9bb0cb;margin-top:2px;line-height:1.35}' +
      '.snf-hub-empty{padding:20px 10px;text-align:center;color:#90a4bf;font-size:13px}';
    (document.head || document.documentElement).appendChild(st);
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function fmtTime(v) {
    if (!v) return '';
    var ms = typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(String(v));
    if (!ms || isNaN(ms)) return '';
    try { return new Date(ms).toLocaleString(); } catch (e) { return ''; }
  }

  function loadTab(tab, force) {
    activeTab = tab;
    state.loading = true;
    state.error = '';
    render();

    if (tab === 'account') {
      SNF.api.ensureAuth(!!force).then(function (auth) {
        if (!auth || !auth.ok) {
          state.loading = false;
          state.error = (auth && auth.message) || T('Inicia sesión en Sniffies para ver estos datos.');
          render();
          return;
        }
        state.account = SNF.api.account();
        var tasks = [
          SNF.api.request('GET', '/api/visitor/current/subscription', { force: !!force }).then(function (r) { if (r && r.ok) state.subscription = r.data; }),
          SNF.api.request('GET', '/api/video-allotments/get-user-allotments', { force: !!force }).then(function (r) { if (r && r.ok) state.video = r.data; }),
          SNF.api.request('GET', '/api/visitor/current/location', { force: !!force }).then(function (loc) {
            var coords = loc && loc.ok && loc.data && loc.data.location && loc.data.location.coordinates;
            if (Array.isArray(coords) && coords.length >= 2) {
              return SNF.api.request('GET', '/api/city/search/coordinates', { query: { lng: coords[0], lat: coords[1] }, force: !!force }).then(function (c) {
                if (c && c.ok) state.city = c.data;
              });
            }
          })
        ];
        Promise.all(tasks).finally(function () {
          state.loading = false;
          render();
        });
      });
      return;
    }

    if (tab === 'notifications') {
      var page = force ? 1 : state.notifPage;
      SNF.api.request('GET', '/api/v2/notifications', { query: { page: page }, force: !!force }).then(function (r) {
        state.loading = false;
        if (!r || !r.ok) {
          state.error = (r && r.message) || T('Sin datos disponibles en este momento.');
          render();
          return;
        }
        var arr = Array.isArray(r.data) ? r.data : (r.data && (r.data.notifications || r.data.items || r.data.results)) || [];
        if (page === 1) state.notifications = arr;
        else state.notifications = state.notifications.concat(arr);
        state.notifPage = page;
        state.notifMore = arr.length >= 10;
        render();
      });
      return;
    }

    if (tab === 'places') {
      state.placeDetail = null;
      Promise.all([
        SNF.api.request('GET', '/api/place/favorites', { force: !!force }).then(function (r) {
          if (r && r.ok) state.places = Array.isArray(r.data) ? r.data : ((r.data && (r.data.places || r.data.favorites || r.data.results)) || []);
        }),
        SNF.api.request('GET', '/api/visitor/current/location', { force: !!force }).then(function (loc) {
          var coords = loc && loc.ok && loc.data && loc.data.location && loc.data.location.coordinates;
          if (Array.isArray(coords) && coords.length >= 2) {
            return SNF.api.request('GET', '/api/clinics', { query: { lat: coords[1], lng: coords[0], radius: 25 }, force: !!force }).then(function (c) {
              if (c && c.ok) state.clinics = Array.isArray(c.data) ? c.data : ((c.data && (c.data.clinics || c.data.results)) || []);
            });
          }
        })
      ]).finally(function () {
        state.loading = false;
        render();
      });
      return;
    }

    if (tab === 'community') {
      SNF.api.ensureAuth(false).then(function () {
        var acc = SNF.api.account() || {};
        var cc = (acc.country || (state.city && (state.city.countryCode || state.city.country)) || 'US').toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        if (!cc) cc = 'US';
        return SNF.api.request('GET', '/aapi/groups/' + encodeURIComponent(cc), { force: !!force }).then(function (r) {
          state.loading = false;
          if (r && r.ok) {
            state.groups = Array.isArray(r.data) ? r.data : ((r.data && (r.data.groups || r.data.items || r.data.results)) || []);
          } else {
            state.groups = [];
            if (r && r.authRequired) state.error = r.message;
          }
          render();
        });
      });
      return;
    }

    if (tab === 'favblock') {
      SNF.api.ensureAuth(false).then(function () {
        if (!SNF.api.cache.inbox) {
          return SNF.api.request('GET', '/api/v2/post-authentication/chat-data').then(function (r) {
            if (r && r.ok && r.data) SNF.api.normalizeInbox(r.data, SNF.api.myId());
          });
        }
      }).finally(function () {
        state.blocked = SNF.api.blocked ? SNF.api.blocked() : [];
        state.loading = false;
        render();
      });
    }
  }

  function openPlaceMeta(placeId) {
    if (!placeId) return;
    SNF.api.request('GET', '/api/place/metadata', { query: { placeId: placeId } }).then(function (r) {
      if (r && r.ok && r.data) {
        state.placeDetail = r.data;
        render();
      }
    });
  }

  function renderAccount(body) {
    var acc = state.account || SNF.api.account();
    var st = SNF.api.status ? SNF.api.status() : null;
    var card = el('div', 'snf-hub-card');
    function kv(k, v) {
      var row = el('div', 'snf-hub-kv');
      row.appendChild(el('span', '', k));
      row.appendChild(el('strong', '', v || '—'));
      card.appendChild(row);
    }
    if (acc) {
      kv(T('Cuenta'), acc.name || ('ID ' + String(acc.id || '').slice(-6)));
      kv(T('Tipo de cuenta'), acc.isPlus ? 'Plus' : (acc.accountType || T('Gratis')));
      kv(T('Unidades'), (acc.units || 'mi').toUpperCase());
      kv(T('Última conexión'), SNF.api.formatLastSeen ? SNF.api.formatLastSeen(acc.lastActive, acc.online) : (acc.online ? T('En línea') : '—'));
    }
    if (state.city && typeof state.city === 'object') {
      var cname = state.city.name || state.city.city || (state.city.cityData && state.city.cityData.name) || '';
      var region = state.city.state || state.city.region || state.city.country || '';
      if (cname) kv(T('Ciudad'), region ? (cname + ', ' + region) : cname);
    }
    if (state.subscription && typeof state.subscription === 'object') {
      var subStatus = state.subscription.status || (state.subscription.active ? T('Activa') : '') || state.subscription.plan || T('Gratis');
      var exp = state.subscription.expiresAt || state.subscription.expirationDate || state.subscription.currentPeriodEnd;
      kv(T('Suscripción'), exp ? (subStatus + ' · ' + fmtTime(exp)) : String(subStatus));
    }
    if (state.video && typeof state.video === 'object') {
      var mins = state.video.remainingMinutes != null ? state.video.remainingMinutes : (state.video.allotment != null ? state.video.allotment : null);
      if (mins != null) kv(T('Video disponible'), String(mins) + ' min');
    }
    if (st) {
      kv(T('Estado de la API'), st.text + ' (' + st.requestsLastMin + '/min)');
    }
    body.appendChild(card);
  }

  function renderNotifications(body) {
    if (!state.notifications.length) {
      body.appendChild(el('div', 'snf-hub-empty', T('Sin notificaciones.')));
      return;
    }
    state.notifications.forEach(function (n) {
      var row = el('div', 'snf-hub-row');
      var meta = el('div', 'snf-hub-meta');
      var title = (n && (n.title || n.type || n.category)) || T('Notificaciones');
      var msg = (n && (n.message || n.body || n.text || n.description)) || '';
      var when = fmtTime(n && (n.createdAt || n.timestamp || n.date));
      meta.appendChild(el('div', 'snf-hub-title', String(title)));
      if (msg) meta.appendChild(el('div', 'snf-hub-desc', String(msg).slice(0, 180)));
      if (when) meta.appendChild(el('div', 'snf-hub-desc', when));
      row.appendChild(meta);
      body.appendChild(row);
    });
    if (state.notifMore) {
      var more = el('button', 'snf-hub-btn gold', T('Cargar más'));
      more.style.width = '100%';
      more.onclick = function () { state.notifPage++; loadTab('notifications', false); };
      body.appendChild(more);
    }
  }

  function renderPlaces(body) {
    if (state.placeDetail) {
      var d = state.placeDetail.place || state.placeDetail;
      var card = el('div', 'snf-hub-card');
      card.appendChild(el('div', 'snf-hub-title', String(d.name || d.title || T('Lugares'))));
      var visits = Array.isArray(state.placeDetail.activeVisits) ? state.placeDetail.activeVisits.length : (d.activeVisitsCount || d.activeCount || 0);
      card.appendChild(el('div', 'snf-hub-desc', T('Visitas activas') + ': ' + visits + (d.description ? (' · ' + String(d.description).slice(0, 140)) : '')));
      body.appendChild(card);
    }
    body.appendChild(el('div', 'snf-hub-sec', T('Lugares favoritos')));
    if (!state.places.length) {
      body.appendChild(el('div', 'snf-hub-empty', T('Sin lugares favoritos.')));
    } else {
      state.places.forEach(function (pl) {
        var row = el('div', 'snf-hub-row');
        row.style.cursor = 'pointer';
        var meta = el('div', 'snf-hub-meta');
        meta.appendChild(el('div', 'snf-hub-title', String(pl.name || pl.title || 'Lugar')));
        var sub = [pl.category || pl.type || '', pl.city || pl.address || ''].filter(Boolean).join(' · ');
        if (sub) meta.appendChild(el('div', 'snf-hub-desc', sub));
        row.appendChild(meta);
        row.onclick = function () { openPlaceMeta(pl._id || pl.id || pl.placeId); };
        body.appendChild(row);
      });
    }
    if (state.clinics.length) {
      body.appendChild(el('div', 'snf-hub-sec', T('Clínicas cercanas')));
      state.clinics.slice(0, 15).forEach(function (cl) {
        var row = el('div', 'snf-hub-row');
        var meta = el('div', 'snf-hub-meta');
        meta.appendChild(el('div', 'snf-hub-title', String(cl.name || cl.title || 'Clínica')));
        var addr = [cl.address || '', cl.city || '', cl.phone || ''].filter(Boolean).join(' · ');
        if (addr) meta.appendChild(el('div', 'snf-hub-desc', addr));
        row.appendChild(meta);
        body.appendChild(row);
      });
    }
  }

  function renderCommunity(body) {
    body.appendChild(el('div', 'snf-hub-sec', T('Grupos de comunidad')));
    if (!state.groups.length) {
      body.appendChild(el('div', 'snf-hub-empty', T('Sin grupos disponibles para esta zona.')));
      return;
    }
    state.groups.slice(0, 40).forEach(function (g) {
      var row = el('div', 'snf-hub-row');
      var meta = el('div', 'snf-hub-meta');
      meta.appendChild(el('div', 'snf-hub-title', String(g.name || g.title || 'Grupo')));
      var desc = [g.memberCount != null ? (g.memberCount + ' miembros') : '', g.description || g.city || ''].filter(Boolean).join(' · ');
      if (desc) meta.appendChild(el('div', 'snf-hub-desc', desc.slice(0, 160)));
      row.appendChild(meta);
      body.appendChild(row);
    });
  }

  function renderFavBlock(body) {
    var favs = SNF.storage ? (SNF.storage.get('snf.favorites.v1', {}) || {}) : {};
    var favIds = Object.keys(favs);
    body.appendChild(el('div', 'snf-hub-sec', T('Favoritos') + ' (' + favIds.length + ')'));
    if (!favIds.length) {
      body.appendChild(el('div', 'snf-hub-empty', T('Sin datos disponibles en este momento.')));
    } else {
      favIds.forEach(function (id) {
        var f = favs[id] || {};
        var apiP = SNF.api.lookupPerson ? SNF.api.lookupPerson(id) : null;
        var row = el('div', 'snf-hub-row');
        var av = el('div', 'snf-hub-av');
        if (SNF.api.photos) SNF.api.photos.render(av, id, (apiP && apiP.avatar) || f.avatar || '');
        row.appendChild(av);
        var meta = el('div', 'snf-hub-meta');
        meta.appendChild(el('div', 'snf-hub-title', (apiP && apiP.name) || f.name || ('Perfil ' + id.slice(-4))));
        if (apiP && apiP.online) meta.appendChild(el('div', 'snf-hub-desc', '● ' + T('En línea')));
        row.appendChild(meta);
        if (SNF.openProfileSheet) {
          var btn = el('button', 'snf-hub-btn', T('Ver perfil'));
          btn.onclick = function () { closeSheet(); SNF.openProfileSheet(id); };
          row.appendChild(btn);
        }
        body.appendChild(row);
      });
    }

    body.appendChild(el('div', 'snf-hub-sec', T('Bloqueados') + ' (' + state.blocked.length + ')'));
    if (!state.blocked.length) {
      body.appendChild(el('div', 'snf-hub-empty', T('Sin usuarios bloqueados.')));
    } else {
      state.blocked.forEach(function (b) {
        var row = el('div', 'snf-hub-row');
        var av = el('div', 'snf-hub-av');
        if (SNF.api.photos) SNF.api.photos.render(av, b.id, b.avatar || '');
        row.appendChild(av);
        var meta = el('div', 'snf-hub-meta');
        meta.appendChild(el('div', 'snf-hub-title', b.name || ('Perfil ' + String(b.id).slice(-4))));
        row.appendChild(meta);
        body.appendChild(row);
      });
    }
  }

  function render() {
    var sheet = document.getElementById('snf-hub-sheet');
    if (!sheet) return;
    var tabs = sheet.querySelectorAll('.snf-hub-tab');
    tabs.forEach(function (t) {
      t.setAttribute('aria-selected', t.dataset.tab === activeTab ? 'true' : 'false');
    });
    if (SNF.api.fallback) SNF.api.fallback.notice(sheet, ['/api/authenticate/current', '/api/v2/notifications', '/api/place/favorites']);
    var body = sheet.querySelector('#snf-hub-body');
    body.textContent = '';
    body.appendChild(el('div', 'snf-hub-sub', T('Solo lectura · sin marcar leídos ni modificar datos')));
    if (state.loading) {
      body.appendChild(el('div', 'snf-hub-empty', T('Cargando…')));
      return;
    }
    if (state.error) {
      body.appendChild(el('div', 'snf-hub-empty', state.error));
      return;
    }
    if (activeTab === 'account') renderAccount(body);
    else if (activeTab === 'notifications') renderNotifications(body);
    else if (activeTab === 'places') renderPlaces(body);
    else if (activeTab === 'community') renderCommunity(body);
    else if (activeTab === 'favblock') renderFavBlock(body);
  }

  function closeSheet() {
    var sheet = document.getElementById('snf-hub-sheet');
    if (sheet) sheet.remove();
    if (SNF.unregisterSheet) SNF.unregisterSheet('api-hub');
  }

  function openSheet(initialTab) {
    if (SNF.openPanel) SNF.openPanel(false);
    installStyle();
    closeSheet();
    var sheet = el('div');
    sheet.id = 'snf-hub-sheet';
    sheet.setAttribute('data-snf-user', '');

    var head = el('div');
    head.id = 'snf-hub-head';
    head.appendChild(el('h2', '', T('Explorar')));
    var ref = el('button', 'snf-hub-btn gold', T('Actualizar'));
    ref.type = 'button';
    ref.onclick = function () { loadTab(activeTab, true); };
    var cls = el('button', 'snf-hub-btn', T('Cerrar'));
    cls.type = 'button';
    cls.onclick = closeSheet;
    head.appendChild(ref);
    head.appendChild(cls);

    var tabBar = el('div');
    tabBar.id = 'snf-hub-tabs';
    tabBar.setAttribute('role', 'tablist');
    [
      ['account', T('Cuenta')],
      ['notifications', T('Notificaciones')],
      ['places', T('Lugares')],
      ['community', T('Comunidad')],
      ['favblock', T('Favoritos y bloqueados')]
    ].forEach(function (pair) {
      var b = el('button', 'snf-hub-tab', pair[1]);
      b.type = 'button';
      b.dataset.tab = pair[0];
      b.setAttribute('role', 'tab');
      b.onclick = function () { loadTab(pair[0], false); };
      tabBar.appendChild(b);
    });

    var body = el('div');
    body.id = 'snf-hub-body';

    sheet.appendChild(head);
    sheet.appendChild(tabBar);
    sheet.appendChild(body);
    document.documentElement.appendChild(sheet);
    if (SNF.registerSheet) SNF.registerSheet('api-hub', closeSheet);
    loadTab(initialTab || activeTab, false);
  }

  SNF.addPanelItem('Explorar', function () { openSheet('account'); }, { id: 'api-hub', top: true, accent: true });
  SNF.apiHub = { open: openSheet, close: closeSheet };
})();
