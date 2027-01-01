// ==UserScript==
// @name         Cuentas
// @summary      Muestra la cuenta activa en el panel del logo y permite cambiar, agregar y administrar cuentas.
// @description  Agrega «Cuentas» al inicio del panel del logo. En Android usa las sesiones aisladas de la app. En iPhone guarda una lista local de cuentas y perfiles de Safari, y usa el cierre de sesión propio de Sniffies. No lee ni copia cookies.
// @version      1.4.5
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || window.__snfAccounts) return;
  window.__snfAccounts = true;

  var D = {
    'Cuentas': 'Accounts',
    'Agregar cuenta': 'Add account',
    'Administrar': 'Manage',
    'Listo': 'Done',
    'Activa': 'Active',
    'Renombrar': 'Rename',
    'Borrar': 'Delete',
    'Editar': 'Edit',
    'Cancelar': 'Cancel',
    'Guardar': 'Save',
    'Iniciar sesión en Sniffies': 'Log in to Sniffies',
    'Opciones de la app': 'App options',
    'Editor de scripts': 'Script editor',
    'Recargar página': 'Reload page',
    'Ver favoritos': 'View favorites',
    'Diagnóstico': 'Diagnostics',
    'Escala de la página': 'Page scale',
    'Servidor opcional': 'Optional server',
    'Deja al menos un perfil': 'Keep at least one profile',
    'No se pudo completar la acción. Inténtalo de nuevo.': 'The action could not be completed. Try again.',
    'Actualiza la app de Android para cambiar de cuenta desde aquí.': 'Update the Android app to switch accounts from here.',
    'Aún no se pudo leer el usuario de Sniffies': 'Sniffies user not available yet',
    'Perfil anónimo': 'Anonymous profile',
    'Nombre de la cuenta': 'Account name',
    'Perfil de Safari': 'Safari profile',
    'Por ejemplo: Personal': 'For example: Personal',
    'Es la cuenta abierta ahora': 'This is the account open now',
    'No hay cuentas guardadas en este perfil de Safari.': 'No accounts saved in this Safari profile.',
    'Esta lista se guarda solo en este perfil de Safari. Un script no puede cambiar de perfil de Safari.': 'This list is saved only in this Safari profile. A script cannot switch Safari profiles.',
    'Para cambiar de cuenta, toca el botón de pestañas de Safari, luego el perfil actual y elige el otro perfil.': 'To switch accounts, tap the Safari tabs button, then the current profile, and choose the other profile.',
    'Crea perfiles en Ajustes › Apps › Safari › Nuevo perfil (iOS 17 o posterior).': 'Create profiles in Settings › Apps › Safari › New Profile (iOS 17 or later).',
    'Abre en Safari este perfil:': 'Open this profile in Safari:',
    'Cerrar sesión y entrar con otra cuenta': 'Log out and sign in with another account',
    '¿Cerrar la sesión de esta cuenta en Sniffies? Si es un perfil anónimo, al cerrar sesión se elimina para siempre. Las demás pestañas de este perfil de Safari usan la misma cuenta.': 'Log out of this account on Sniffies? If it is an anonymous profile, logging out deletes it permanently. Other tabs in this Safari profile use the same account.',
    'Sí, cerrar sesión': 'Yes, log out',
    'Quitar esta cuenta de la lista no cierra su sesión.': 'Removing an account from this list does not log it out.',
    'Escribe el nombre de la cuenta y el perfil de Safari.': 'Enter the account name and the Safari profile.',
    'No se pudo guardar la lista en este navegador.': 'Could not save the list in this browser.',
    'Mostrar u ocultar cuentas': 'Show or hide accounts'
  };
  if (typeof SNF.addTranslations === 'function') SNF.addTranslations(D);

  function lang() {
    try { if (SNF.lang) return SNF.lang(); } catch (e) {}
    return /^en\b/i.test(navigator.language || '') ? 'en' : 'es';
  }
  function T(es) {
    var v = es;
    try { if (typeof SNF.t === 'function') v = SNF.t(es); } catch (e) {}
    if (lang() === 'en' && v === es && Object.prototype.hasOwnProperty.call(D, es)) return D[es];
    return v;
  }

  var B = SNF.bridge || null;
  var android = !window.__SNF_IOS_BUNDLE__ && !!B;
  var KEY = 'snf.accounts.ios.v1';
  var LOGOUT_KEY = 'snf.accounts.pendingLogin';
  var expanded = true;
  var managing = false;
  var form = null;
  var selectedIos = '';
  var confirmingLogout = false;
  var error = '';
  var root = null;
  var lastSig = '';
  var userNodes = [];

  function parse(raw, fallback) {
    try { var v = JSON.parse(raw); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function clean(v, max) {
    if (typeof v !== 'string') return '';
    return v.replace(/\s+/g, ' ').trim().slice(0, max || 80);
  }
  function visible(el) {
    if (!el || !el.isConnected) return false;
    var cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function firstVisible(selector) {
    var nodes = document.querySelectorAll(selector);
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].closest && nodes[i].closest('#snf-panel')) continue;
      if (visible(nodes[i])) return nodes[i];
    }
    return null;
  }
  function safeImage(v) {
    if (typeof v !== 'string' || !v) return '';
    try {
      var u = new URL(v, location.href);
      if (u.protocol === 'https:') return u.href;
      if (u.protocol === 'http:' && u.origin === location.origin) return u.href;
      if (/^data:image\/(png|jpe?g|gif|webp|svg\+xml);/i.test(v)) return v;
    } catch (e) {}
    return '';
  }
  function visitorFromPage() {
    var hosts = document.querySelectorAll('app-root, app-shell, app-upper-nav-container, app-top-menu');
    var candidates = [];
    for (var h = 0; h < hosts.length; h++) {
      candidates.push(hosts[h]);
      var ch = hosts[h].children;
      for (var c = 0; c < ch.length && c < 8; c++) candidates.push(ch[c]);
    }
    try {
      if (window.ng && typeof window.ng.getComponent === 'function') {
        for (var n = 0; n < candidates.length; n++) {
          var comp = window.ng.getComponent(candidates[n]);
          if (comp) candidates[n] = { __ngContext__: [comp] };
        }
      }
    } catch (e) {}

    function pickVisitor(obj) {
      if (!obj || typeof obj !== 'object') return null;
      var v = null;
      try {
        v = obj.currentVisitor || obj.currentVisitorSignal || null;
        if (!v && obj.currentVisitorService) v = obj.currentVisitorService.currentVisitor;
      } catch (e) { return null; }
      return v && typeof v === 'object' ? v : null;
    }
    for (var i = 0; i < candidates.length; i++) {
      var ctx;
      try { ctx = candidates[i].__ngContext__; } catch (e) { continue; }
      if (!ctx || typeof ctx !== 'object') continue;
      if (Array.isArray(ctx)) {
        for (var j = 0; j < ctx.length && j < 120; j++) {
          var a = ctx[j];
          var found = pickVisitor(a);
          if (found) return found;
          if (Array.isArray(a) && j < 12) {
            for (var k = 0; k < a.length && k < 40; k++) {
              found = pickVisitor(a[k]);
              if (found) return found;
            }
          }
        }
      } else {
        var direct = pickVisitor(ctx);
        if (direct) return direct;
      }
    }
    return null;
  }
  function nameFrom(raw) {
    if (!raw || typeof raw !== 'object') return '';
    var nodes = [raw, raw.user, raw.visitor];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n || typeof n !== 'object') continue;
      var levels = [n, n.profile, n.data, n.data && n.data.profile];
      for (var j = 0; j < levels.length; j++) {
        var l = levels[j];
        if (!l || typeof l !== 'object') continue;
        var keys = j === 0 ? ['username', 'displayName', 'name', 'firstName'] : ['username', 'displayName', 'name', 'firstName', 'headline'];
        for (var k = 0; k < keys.length; k++) {
          var value = clean(l[keys[k]]);
          if (value) return value;
        }
      }
    }
    return '';
  }
  function identity() {
    var out = { id: '', name: '', avatar: '', anonymous: false };
    try {
      var api = SNF.api;
      var auth = api && api.cache && api.cache.auth;
      var raw = auth && auth.raw;
      var id = (auth && auth.id) || (api && api.myId && api.myId()) || '';
      var page = visitorFromPage();
      var pageId = page && (page._id || page.id) ? String(page._id || page.id) : '';
      if (!raw && page) { raw = page; id = pageId; }
      out.id = id ? String(id) : '';
      out.name = nameFrom(raw);
      if (!out.name && page && (!out.id || pageId === out.id)) out.name = nameFrom(page);
      if (api && out.id) {
        if (!out.name && api.lookupName) out.name = clean(api.lookupName(out.id));
        if (api.lookupAvatar) out.avatar = safeImage(api.lookupAvatar(out.id));
        if (raw && api.normalizeProfile) {
          var p = api.normalizeProfile(raw);
          if (p) {
            if (!out.name) out.name = clean(p.rawName);
            if (!out.avatar) out.avatar = safeImage(p.avatar);
          }
        }
      }
      var type = String((auth && auth.accountType) || (raw && raw.accountType) || '').toLowerCase();
      out.anonymous = !!((raw && raw.isAnonymous === true) || type === 'anonymous');
    } catch (e) {}
    if (!out.name || !out.avatar) {
      try {
        var own = document.querySelector('[data-testid="currentVisitorName"], [data-testid="myProfileName"]');
        if (!out.name && own) out.name = clean(own.textContent);
        var marker = document.querySelector('[data-testid="cv-marker-avatar-image"]');
        if (!out.avatar && marker) {
          var img = marker.tagName === 'IMG' ? marker : marker.querySelector('img');
          if (img) out.avatar = safeImage(img.currentSrc || img.getAttribute('src') || '');
        }
      } catch (e) {}
    }
    return out;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) {
      e.textContent = T(text);
    }
    return e;
  }
  function userEl(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    e.setAttribute('data-snf-user', '');
    e.textContent = text;
    userNodes.push({ node: e, text: String(text) });
    return e;
  }
  function button(text, fn, cls, action) {
    var b = el('button', 'snf-mini' + (cls ? ' ' + cls : ''), text);
    b.type = 'button';
    if (action) b.setAttribute('data-account-action', action);
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      fn();
    });
    return b;
  }
  function avatar(me, fallback) {
    var a = el('span', 'snf-account-avatar');
    a.setAttribute('aria-hidden', 'true');
    var label = me.name || fallback || '?';
    var initial = Array.from(label)[0] || '?';
    var letter = userEl('span', '', initial.toUpperCase());
    a.appendChild(letter);
    if (me.avatar) {
      var img = document.createElement('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = me.avatar;
      img.addEventListener('error', function () { img.remove(); letter.style.display = ''; });
      letter.style.display = 'none';
      a.appendChild(img);
    }
    return a;
  }

  function closePanel() {
    try { SNF.openPanel(false); } catch (e) {}
  }
  function call(method, arg, closeAfter) {
    error = '';
    var ok = false;
    try {
      if (B && typeof B[method] === 'function') {
        var result = arg === undefined ? B[method]() : B[method](arg);
        ok = result !== false;
      }
    } catch (e) { ok = false; }
    if (!ok) {
      error = 'No se pudo completar la acción. Inténtalo de nuevo.';
      render(true);
      return false;
    }
    if (closeAfter) {
      managing = false;
      closePanel();
      render(true);
    }
    return true;
  }
  function openSiteMenu() {
    var b = document.querySelector('#snf-panel [data-snf-act="site-menu"]');
    var logo = firstVisible('[data-testid="sniffiesNavBarLink"], button.nav-logo');
    closePanel();
    if (logo && b) { b.click(); return true; }
    return false;
  }
  function loginControl() {
    return firstVisible('[data-testid="entryLogIn"], [data-testid="shellHeaderLogIn"]');
  }
  function openLogin() {
    var login = loginControl();
    if (login) {
      closePanel();
      login.click();
      return;
    }
    if (android) call('openSessionLogin', undefined, true);
    else location.assign(location.origin + '/');
  }

  function readIos() {
    var data = { accounts: [], currentId: '' };
    try {
      var v = parse(localStorage.getItem(KEY) || 'null', null);
      if (v && Array.isArray(v.accounts)) {
        data.accounts = v.accounts.filter(function (a) {
          return a && typeof a.id === 'string' && typeof a.name === 'string' && typeof a.profile === 'string';
        }).slice(0, 50);
        data.currentId = typeof v.currentId === 'string' ? v.currentId : '';
      }
    } catch (e) {}
    return data;
  }
  function saveIos(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      error = '';
      return true;
    } catch (e) {
      error = 'No se pudo guardar la lista en este navegador.';
      render(true);
      return false;
    }
  }
  function activeIos(data, me) {
    var marked = null;
    for (var i = 0; i < data.accounts.length; i++) {
      var a = data.accounts[i];
      if (me.id && a.userId && a.userId === me.id) return a;
      if (a.id === data.currentId) marked = a;
    }
    if (marked && marked.userId && me.id && marked.userId !== me.id) return null;
    return marked;
  }

  function iosForm(me) {
    var f = document.createElement('form');
    f.className = 'snf-account-form';
    f.setAttribute('data-account-form', '');
    function field(label, value, placeholder, key) {
      var wrap = el('label', 'snf-account-field');
      wrap.appendChild(el('span', '', label));
      var input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 60;
      input.autocomplete = 'off';
      input.value = value || '';
      if (placeholder) input.placeholder = T(placeholder);
      input.setAttribute('data-account-field', key);
      input.addEventListener('input', function () { if (form) form[key] = input.value; });
      wrap.appendChild(input);
      f.appendChild(wrap);
      return input;
    }
    field('Nombre de la cuenta', form.name, '', 'name');
    field('Perfil de Safari', form.profile, 'Por ejemplo: Personal', 'profile');
    var checkLabel = el('label', 'snf-account-check');
    var check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = !!form.current;
    check.setAttribute('data-account-field', 'current');
    check.addEventListener('change', function () { if (form) form.current = check.checked; });
    checkLabel.appendChild(check);
    checkLabel.appendChild(el('span', '', 'Es la cuenta abierta ahora'));
    f.appendChild(checkLabel);
    var actions = el('div', 'snf-account-actions');
    var save = el('button', 'snf-mini snf-accent', 'Guardar');
    save.type = 'submit';
    save.setAttribute('data-account-action', 'save');
    actions.appendChild(save);
    actions.appendChild(button('Cancelar', function () { form = null; error = ''; render(true); }, '', 'cancel'));
    f.appendChild(actions);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form) return;
      var name = clean(form.name, 60), profile = clean(form.profile, 60);
      if (!name || !profile) {
        error = 'Escribe el nombre de la cuenta y el perfil de Safari.';
        render(true);
        return;
      }
      var data = readIos();
      var current = identity();
      var target = null;
      data.accounts.forEach(function (a) { if (a.id === form.id) target = a; });
      if (!target) {
        if (data.accounts.length >= 50) return;
        target = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), name: name, profile: profile };
        data.accounts.push(target);
      }
      target.name = name;
      target.profile = profile;
      if (form.current) {
        data.currentId = target.id;
        target.userId = current.id || '';
        data.accounts.forEach(function (a) {
          if (a !== target && a.userId && a.userId === target.userId) a.userId = '';
        });
      } else {
        target.userId = '';
        if (data.currentId === target.id) data.currentId = '';
      }
      if (saveIos(data)) {
        form = null;
        selectedIos = '';
        render(true);
      }
    });
    return f;
  }

  function snapshot() {
    var me = identity();
    var s = { me: me, lang: lang(), expanded: expanded, managing: managing, error: error };
    if (android) {
      s.supported = !!(B && typeof B.listSessions === 'function' && typeof B.switchTo === 'function');
      s.sessions = [];
      s.active = {};
      if (s.supported) {
        try {
          s.sessions = parse(B.listSessions(), []);
          s.active = parse(B.getActive ? B.getActive() : '{}', {});
        } catch (e) { s.sessions = []; }
        if (!Array.isArray(s.sessions)) s.sessions = [];
      }
      if (!s.active || !s.active.id) {
        var sid = '';
        try { sid = String(B.sessionId()); } catch (e) {}
        s.active = s.sessions.filter(function (x) { return x.id === sid; })[0] || { id: sid, label: '' };
      }
    } else {
      s.ios = readIos();
      s.form = form ? (form.id || 'new') : '';
      s.selected = selectedIos;
      s.confirm = confirmingLogout;
    }
    s.canLogin = !me.id || !!loginControl();
    return s;
  }

  function renderAndroid(body, s) {
    var list = el('div', 'snf-account-list');
    s.sessions.forEach(function (session) {
      var active = session.id === s.active.id;
      var row = el('div', 'snf-account-row' + (active ? ' is-active' : ''));
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'snf-account-item';
      b.setAttribute('data-session-id', session.id);
      b.setAttribute('aria-current', active ? 'true' : 'false');
      if (active) b.setAttribute('aria-disabled', 'true');
      b.appendChild(el('span', 'snf-account-dot'));
      b.lastChild.setAttribute('aria-hidden', 'true');
      b.appendChild(userEl('span', 'snf-account-name', session.label || ''));
      if (active) b.appendChild(el('span', 'snf-account-badge', 'Activa'));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (active) return;
        call('switchTo', session.id, true);
      });
      row.appendChild(b);
      if (managing) {
        var controls = el('div', 'snf-account-actions snf-account-manage');
        controls.appendChild(button('Renombrar', function () { call('renameSession', session.id); }, '', 'rename'));
        var del = button('Borrar', function () { call('deleteSession', session.id); }, 'snf-danger', 'delete');
        if (s.sessions.length <= 1) del.disabled = true;
        controls.appendChild(del);
        row.appendChild(controls);
      }
      list.appendChild(row);
    });
    if (!s.supported) body.appendChild(el('div', 'snf-account-note snf-warn', 'Actualiza la app de Android para cambiar de cuenta desde aquí.'));
    body.appendChild(list);
    var actions = el('div', 'snf-account-actions');
    var add = button('Agregar cuenta', function () { call('newSession', undefined, false); }, 'snf-accent', 'add');
    add.disabled = !s.supported;
    actions.appendChild(add);
    var manage = button(managing ? 'Listo' : 'Administrar', function () { managing = !managing; render(true); }, '', 'manage');
    manage.disabled = !s.supported;
    manage.setAttribute('aria-expanded', managing ? 'true' : 'false');
    actions.appendChild(manage);
    body.appendChild(actions);

    if (s.canLogin && s.supported) {
      var login = button('Iniciar sesión en Sniffies', openLogin, 'snf-account-wide', 'login');
      body.appendChild(login);
    }
    if (managing) {
      if (s.sessions.length <= 1) body.appendChild(el('div', 'snf-account-note', 'Deja al menos un perfil'));
      body.appendChild(el('div', 'snf-account-subtitle', 'Opciones de la app'));
      var tools = el('div', 'snf-account-actions');
      [
        ['Editor de scripts', 'scripts'],
        ['Recargar página', 'reload'],
        ['Ver favoritos', 'favorites'],
        ['Diagnóstico', 'diagnostics'],
        ['Escala de la página', 'scale'],
        ['Servidor opcional', 'server']
      ].forEach(function (t) {
        tools.appendChild(button(t[0], function () {
          if (t[1] === 'favorites') closePanel();
          call('appAction', t[1]);
        }, '', 'app-' + t[1]));
      });
      body.appendChild(tools);
    }
  }

  function renderIos(body, s) {
    var me = s.me;
    var active = activeIos(s.ios, me);
    body.appendChild(el('div', 'snf-account-note', 'Para cambiar de cuenta, toca el botón de pestañas de Safari, luego el perfil actual y elige el otro perfil.'));
    var list = el('div', 'snf-account-list');
    s.ios.accounts.forEach(function (a) {
      var isActive = !!active && active.id === a.id;
      var row = el('div', 'snf-account-row' + (isActive ? ' is-active' : ''));
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'snf-account-item';
      b.setAttribute('data-ios-account', a.id);
      b.setAttribute('aria-current', isActive ? 'true' : 'false');
      b.appendChild(el('span', 'snf-account-dot')).setAttribute('aria-hidden', 'true');
      var text = el('span', 'snf-account-name');
      text.appendChild(userEl('span', 'snf-account-block', a.name));
      text.appendChild(userEl('span', 'snf-account-block snf-account-sub', a.profile));
      b.appendChild(text);
      if (isActive) b.appendChild(el('span', 'snf-account-badge', 'Activa'));
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        selectedIos = selectedIos === a.id ? '' : a.id;
        render(true);
      });
      row.appendChild(b);
      if (selectedIos === a.id) {
        var detail = el('div', 'snf-account-note snf-account-detail');
        detail.appendChild(el('span', '', 'Abre en Safari este perfil:'));
        detail.appendChild(document.createTextNode(' '));
        detail.appendChild(userEl('strong', '', a.profile));
        row.appendChild(detail);
      }
      if (managing) {
        var controls = el('div', 'snf-account-actions snf-account-manage');
        controls.appendChild(button('Editar', function () {
          form = { id: a.id, name: a.name, profile: a.profile, current: isActive };
          confirmingLogout = false;
          error = '';
          render(true);
        }, '', 'edit'));
        controls.appendChild(button('Borrar', function () {
          var data = readIos();
          data.accounts = data.accounts.filter(function (x) { return x.id !== a.id; });
          if (data.currentId === a.id) data.currentId = '';
          if (saveIos(data)) {
            if (selectedIos === a.id) selectedIos = '';
            render(true);
          }
        }, 'snf-danger', 'delete'));
        row.appendChild(controls);
      }
      list.appendChild(row);
    });
    if (!s.ios.accounts.length && !form) list.appendChild(el('div', 'snf-account-note', 'No hay cuentas guardadas en este perfil de Safari.'));
    body.appendChild(list);
    if (form) body.appendChild(iosForm(me));
    var actions = el('div', 'snf-account-actions');
    actions.appendChild(button('Agregar cuenta', function () {
      var data = readIos();
      var current = activeIos(data, identity());
      form = {
        id: '',
        name: !current ? (identity().name || '') : '',
        profile: '',
        current: !current
      };
      confirmingLogout = false;
      error = '';
      render(true);
    }, 'snf-accent', 'add'));
    var manage = button(managing ? 'Listo' : 'Administrar', function () { managing = !managing; render(true); }, '', 'manage');
    manage.setAttribute('aria-expanded', managing ? 'true' : 'false');
    actions.appendChild(manage);
    body.appendChild(actions);
    if (managing) body.appendChild(el('div', 'snf-account-note', 'Quitar esta cuenta de la lista no cierra su sesión.'));
    body.appendChild(el('div', 'snf-account-note', 'Esta lista se guarda solo en este perfil de Safari. Un script no puede cambiar de perfil de Safari.'));
    if (managing) body.appendChild(el('div', 'snf-account-note', 'Crea perfiles en Ajustes › Apps › Safari › Nuevo perfil (iOS 17 o posterior).'));

    if (confirmingLogout) {
      var confirm = el('div', 'snf-account-confirm');
      confirm.setAttribute('role', 'group');
      confirm.appendChild(el('div', 'snf-account-note snf-warn', '¿Cerrar la sesión de esta cuenta en Sniffies? Si es un perfil anónimo, al cerrar sesión se elimina para siempre. Las demás pestañas de este perfil de Safari usan la misma cuenta.'));
      var ca = el('div', 'snf-account-actions');
      ca.appendChild(button('Cancelar', function () { confirmingLogout = false; render(true); }, '', 'cancel-logout'));
      ca.appendChild(button('Sí, cerrar sesión', function () {
        confirmingLogout = false;
        var data = readIos();
        data.currentId = '';
        try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
        try { sessionStorage.setItem(LOGOUT_KEY, String(Date.now())); } catch (e) {}
        closePanel();
        location.assign(location.origin + '/logout');
      }, 'snf-danger', 'confirm-logout'));
      confirm.appendChild(ca);
      body.appendChild(confirm);
    } else {
      var loggedOut = !!loginControl() && !me.id;
      if (loggedOut) body.appendChild(button('Iniciar sesión en Sniffies', openLogin, 'snf-account-wide', 'login'));
      else body.appendChild(button('Cerrar sesión y entrar con otra cuenta', function () {
        confirmingLogout = true;
        form = null;
        render(true);
      }, 'snf-account-wide', 'logout'));
    }
  }

  function restoreUsers() {
    userNodes.forEach(function (u) {
      if (u.node.isConnected && u.node.textContent !== u.text) u.node.textContent = u.text;
    });
  }

  function render(force) {
    ensure();
    if (!root) return;
    var s = snapshot();
    var sig = JSON.stringify(s);
    if (!force && sig === lastSig) { restoreUsers(); return; }
    // Preserve a focused form field if background data changes while the user is typing.
    var focused = root.contains(document.activeElement) ? document.activeElement : null;
    var field = focused && focused.getAttribute('data-account-field');
    var start = null, end = null;
    if (field && typeof focused.selectionStart === 'number') {
      try { start = focused.selectionStart; end = focused.selectionEnd; } catch (e) {}
    }
    var oldList = root.querySelector('.snf-account-list');
    var scroll = oldList ? oldList.scrollTop : 0;
    lastSig = sig;
    userNodes = [];
    root.textContent = '';

    var me = s.me;
    var primary = '';
    if (android) primary = s.active.label || '';
    else {
      var iosActive = activeIos(s.ios, me);
      primary = me.name || (iosActive && iosActive.name) || '';
    }
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'snf-account-toggle';
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    toggle.setAttribute('aria-controls', 'snf-accounts-body');
    toggle.title = T('Mostrar u ocultar cuentas');
    toggle.appendChild(avatar(me, primary));
    var summary = el('span', 'snf-account-summary');
    var titleLine = el('span', 'snf-account-title');
    titleLine.appendChild(el('strong', '', 'Cuentas'));
    if (primary) {
      titleLine.appendChild(el('span', 'snf-account-separator', '·'));
      titleLine.appendChild(userEl('span', 'snf-account-current', primary));
    }
    summary.appendChild(titleLine);
    var sub;
    if (android && me.name) sub = userEl('span', 'snf-account-sub', me.name);
    else if (!android) {
      var ia = activeIos(s.ios, me);
      if (ia) sub = userEl('span', 'snf-account-sub', ia.profile);
      else if (me.anonymous && !me.name) sub = null;
    }
    if (!sub) {
      if (me.anonymous) sub = el('span', 'snf-account-sub', 'Perfil anónimo');
      else if (!me.name) sub = el('span', 'snf-account-sub', 'Aún no se pudo leer el usuario de Sniffies');
    }
    if (sub) summary.appendChild(sub);
    toggle.appendChild(summary);
    var arrow = el('span', 'snf-account-arrow');
    arrow.textContent = expanded ? '▴' : '▾';
    arrow.setAttribute('aria-hidden', 'true');
    toggle.appendChild(arrow);
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      expanded = !expanded;
      render(true);
    });
    root.appendChild(toggle);

    var body = el('div', 'snf-account-body');
    body.id = 'snf-accounts-body';
    body.hidden = !expanded;
    root.appendChild(body);
    if (expanded) {
      if (android) renderAndroid(body, s);
      else renderIos(body, s);
    }
    if (error) {
      var err = el('div', 'snf-account-note snf-warn', error);
      err.setAttribute('role', 'alert');
      root.appendChild(err);
    }
    var newList = root.querySelector('.snf-account-list');
    if (newList) newList.scrollTop = scroll;
    if (field) {
      var again = root.querySelector('[data-account-field="' + field + '"]');
      if (again) {
        again.focus({ preventScroll: true });
        if (start !== null) { try { again.setSelectionRange(start, end); } catch (e) {} }
      }
    }
    if (typeof SNF.addTranslations === 'function') {
      try { SNF.translateDom(); } catch (e) {}
    }
    restoreUsers();
  }

  function installStyle() {
    if (document.getElementById('snf-accounts-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-accounts-style';
    st.textContent = [
      '#snf-accounts{box-sizing:border-box;margin:0 0 10px;padding:8px;border:1px solid rgba(230,201,138,.35);border-radius:11px;background:rgba(7,16,30,.55);min-width:0;max-width:100%}',
      '#snf-accounts *,#snf-accounts *::before,#snf-accounts *::after{box-sizing:border-box}',
      '#snf-accounts [hidden]{display:none!important}',
      '#snf-accounts .snf-account-toggle{display:flex;align-items:center;gap:9px;width:100%;min-height:44px;padding:2px;margin:0;border:0;background:transparent;color:#eee;text-align:left;font:inherit;cursor:pointer}',
      '#snf-accounts .snf-account-avatar{position:relative;flex:0 0 34px;width:34px;height:34px;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#1b3559;color:#e6c98a;font-weight:600}',
      '#snf-accounts .snf-account-avatar img{width:100%;height:100%;object-fit:cover;display:block}',
      '#snf-accounts .snf-account-summary{display:flex;flex-direction:column;gap:2px;flex:1;min-width:0;overflow-wrap:anywhere}',
      '#snf-accounts .snf-account-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:0 6px;font-size:14px;line-height:1.25}',
      '#snf-accounts .snf-account-title strong{color:#e6c98a;font-weight:600}',
      '#snf-accounts .snf-account-current{min-width:0;overflow-wrap:anywhere;color:#fff}',
      '#snf-accounts .snf-account-sub{display:block;color:#aebcd0;font-size:12px;line-height:1.3;overflow-wrap:anywhere}',
      '#snf-accounts .snf-account-arrow{flex:0 0 auto;color:#e6c98a}',
      '#snf-accounts .snf-account-body{display:flex;flex-direction:column;gap:7px;margin-top:8px;min-width:0}',
      '#snf-accounts .snf-account-list{display:flex;flex-direction:column;gap:5px;max-height:min(30vh,220px);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain}',
      '#snf-accounts .snf-account-row{display:flex;flex-direction:column;flex:0 0 auto;border:1px solid rgba(255,255,255,.1);border-radius:9px;background:#0f1e35;min-width:0}',
      '#snf-accounts .snf-account-row.is-active{border-color:rgba(230,201,138,.5);background:rgba(230,201,138,.09)}',
      '#snf-accounts button{margin:0;font-family:inherit}',
      '#snf-accounts .snf-account-item{display:flex;align-items:center;gap:8px;width:100%;min-height:40px;padding:7px 9px;border:0;border-radius:8px;background:transparent;color:#eee;text-align:left;font-size:14px;cursor:pointer}',
      '#snf-accounts .snf-account-dot{flex:0 0 8px;width:8px;height:8px;border-radius:50%;border:1px solid #aebcd0}',
      '#snf-accounts .is-active .snf-account-dot{background:#e6c98a;border-color:#e6c98a}',
      '#snf-accounts .snf-account-name{flex:1;min-width:0;overflow-wrap:anywhere}',
      '#snf-accounts .snf-account-block{display:block}',
      '#snf-accounts .snf-account-badge{flex:0 0 auto;color:#e6c98a;font-size:12px}',
      '#snf-accounts .snf-account-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;min-width:0}',
      '#snf-accounts .snf-account-actions button{min-width:0;width:100%;padding:8px 6px;min-height:40px}',
      '#snf-accounts .snf-account-manage{padding:0 7px 7px}',
      '#snf-accounts .snf-account-wide{width:100%;min-height:40px}',
      '#snf-accounts button:disabled{opacity:.45;cursor:default}',
      '#snf-accounts .snf-account-note{font-size:12px;line-height:1.4;color:#bdc8d9;overflow-wrap:anywhere}',
      '#snf-accounts .snf-account-note.snf-warn{color:#ffcc00}',
      '#snf-accounts .snf-account-detail{padding:0 9px 8px}',
      '#snf-accounts .snf-account-subtitle{color:#aebcd0;font-size:12px;margin-top:3px;text-transform:uppercase;letter-spacing:.04em}',
      '#snf-accounts .snf-account-form,#snf-accounts .snf-account-confirm{display:flex;flex-direction:column;gap:6px;min-width:0}',
      '#snf-panel #snf-accounts .snf-account-field{display:flex;flex-direction:column;align-items:stretch;gap:3px;padding:0;min-height:0;font-size:12px}',
      '#snf-panel #snf-accounts .snf-account-field input{margin:0;min-height:40px;font-size:16px;width:100%}',
      '#snf-panel #snf-accounts .snf-account-check{display:flex;align-items:center;gap:8px;padding:2px 0;min-height:36px;font-size:13px}',
      '#snf-accounts .snf-account-check input{flex:0 0 auto}',
      '#snf-panel{box-sizing:border-box!important;max-width:calc(100vw - 16px)}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  // Tighten the panel even if the user preserved an older, edited core script.
  SNF.accounts = {
    current: function () {
      var me = identity();
      var name = '';
      try {
        if (android && B && B.getActive) {
          var act = parse(B.getActive(), {});
          name = clean(act.label || act.name || '');
        } else if (!android) {
          var saved = activeIos(readIos(), me);
          if (saved) name = clean(saved.name);
        }
      } catch (e) {}
      return { id: me.id, name: name || me.name || (me.anonymous ? T('Perfil anónimo') : ''), username: me.name };
    }
  };

  var observedPanel = null;
  function ensure() {
    var panel = document.getElementById('snf-panel');
    if (!panel) return;
    installStyle();
    if (!root) {
      root = document.createElement('section');
      root.id = 'snf-accounts';
      root.setAttribute('aria-label', T('Cuentas'));
    }
    var head = panel.querySelector('#snf-panel-head');
    var expected = head ? head.nextSibling : panel.firstChild;
    if (root.parentElement !== panel || (expected !== root)) {
      if (head) head.insertAdjacentElement('afterend', root);
      else panel.insertBefore(root, panel.firstChild);
      lastSig = '';
    }
    root.setAttribute('aria-label', T('Cuentas'));
    if (observedPanel !== panel) {
      observedPanel = panel;
      new MutationObserver(function () {
        if (!panel.classList.contains('snf-hide')) render(false);
      }).observe(panel, { attributes: true, attributeFilter: ['class'] });
    }
  }

  // On a fresh install, Sniffies may show only the logo on its welcome screen.
  function hookWelcomeLogo() {
    var logos = document.querySelectorAll('[data-testid="sniffiesLogo"]');
    for (var i = 0; i < logos.length; i++) {
      (function (logo) {
        if (logo.dataset.snfAccountLogo) return;
        logo.dataset.snfAccountLogo = '1';
        if (getComputedStyle(logo).position === 'static') logo.style.position = 'relative';
        if (!logo.querySelector('.snf-logo-star')) {
          var star = document.createElement('span');
          star.className = 'snf-logo-star';
          star.textContent = '★';
          star.setAttribute('aria-hidden', 'true');
          logo.appendChild(star);
        }
        logo.setAttribute('tabindex', '0');
        logo.setAttribute('role', 'button');
        logo.setAttribute('aria-label', 'Sniffies Profiles');
        logo.style.cursor = 'pointer';
        logo.addEventListener('click', function (e) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          var panel = document.getElementById('snf-panel');
          if (!panel) return;
          SNF.openPanel(panel.classList.contains('snf-hide'));
          render(false);
        }, true);
        logo.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            logo.click();
          }
        });
      })(logos[i]);
    }
  }

  function finishLogoutLogin() {
    if (android) return;
    var pending = null;
    try { pending = sessionStorage.getItem(LOGOUT_KEY); } catch (e) {}
    if (!pending) return;
    if (Date.now() - Number(pending) > 120000) {
      try { sessionStorage.removeItem(LOGOUT_KEY); } catch (e) {}
      return;
    }
    var login = loginControl();
    if (login) {
      try { sessionStorage.removeItem(LOGOUT_KEY); } catch (e) {}
      login.click();
    }
  }

  function update() {
    try {
      hookWelcomeLogo();
      ensure();
      finishLogoutLogin();
      if (!root) return;
      var panel = document.getElementById('snf-panel');
      if (!lastSig || (panel && !panel.classList.contains('snf-hide'))) render(false);
    } catch (e) {
      console.error('[SNF] Cuentas', e);
    }
  }

  SNF.onTick(update);
  try {
    if (SNF.api && SNF.api.onResponse) SNF.api.onResponse(function (r) {
      if (r && r.path === '/api/authenticate/current') setTimeout(update, 0);
    });
  } catch (e) {}
  window.addEventListener('focus', function () { setTimeout(update, 0); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) update(); });
  if (SNF.setLang) {
    var originalSetLang = SNF.setLang;
    SNF.setLang = function (pref) {
      var result = originalSetLang.apply(this, arguments);
      setTimeout(function () { render(true); }, 0);
      return result;
    };
  }
  setInterval(function () {
    var panel = document.getElementById('snf-panel');
    var pending = false;
    try { pending = !!sessionStorage.getItem(LOGOUT_KEY); } catch (e) {}
    if (!root || !root.isConnected || pending || (panel && !panel.classList.contains('snf-hide')) || document.querySelector('[data-testid="sniffiesLogo"]:not([data-snf-account-logo])')) update();
  }, 1000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', update);
  else setTimeout(update, 0);
})();
