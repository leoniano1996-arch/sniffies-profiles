// ==UserScript==
// @name         Foto en el chat
// @summary      Añade «Ocultar mi foto» y «Mostrar mi foto» en el chat, usando la acción propia del sitio.
// @description  Coloca iconos compactos en app-info-window-upper-controls, junto al pin y al video, y entradas al inicio del menú de tres puntos (profileOptionsContainer). Pulsa los controles nativos hideAllPhotosButton / unhideAllPhotosButton. No guarda estado local. Se reengancha en cambios de ruta. Depende de Núcleo.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;

  function style() {
    if (document.getElementById('snf-photo-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-photo-style';
    st.textContent = '.snf-photo-actions{display:inline-flex;gap:4px;align-items:center;margin:0 4px;vertical-align:middle}' +
      '.snf-photo-actions button{width:36px;height:36px;border:1px solid rgba(255,255,255,.14);background:rgba(15,30,53,.78);color:#e6c98a;border-radius:18px;padding:0;font:16px/36px Roboto,RedactionSquare,sans-serif;cursor:pointer}' +
      '.snf-photo-menu-item{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 12px;border:0;background:transparent;color:#d4d9e4;font:15px Roboto,RedactionSquare,sans-serif;text-align:left;cursor:pointer}';
    (document.head || document.documentElement).appendChild(st);
  }

  function onChatRoute() {
    return /\/profile\/[^/]+\/chat/.test(location.pathname) || !!document.querySelector('app-profile-panel-chat, app-info-window-upper-controls');
  }

  function headerHost() {
    return document.querySelector('app-info-window-upper-controls, .info-window-upper-controls');
  }

  function waitFor(sel, ms) {
    return new Promise(function (resolve) {
      var start = Date.now();
      (function poll() {
        var el = document.querySelector(sel);
        if (el) return resolve(el);
        if (Date.now() - start > ms) return resolve(null);
        setTimeout(poll, 120);
      })();
    });
  }

  function clickNative(hide) {
    var sel = hide ? '[data-testid="hideAllPhotosButton"]' : '[data-testid="unhideAllPhotosButton"]';
    var existing = document.querySelector(sel);
    if (existing) { existing.click(); return; }
    var dots = document.querySelector('[data-testid="threedotButton"]');
    if (!dots) { SNF.toast('No está el menú de opciones de este chat'); return; }
    dots.click();
    waitFor(sel, 1800).then(function (btn) {
      if (!btn) { SNF.toast('Este chat no muestra la opción de fotos'); return; }
      btn.click();
    });
  }

  function iconButton(hide) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = hide ? '🙈' : '👁';
    b.title = hide ? 'Ocultar mi foto' : 'Mostrar mi foto';
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      clickNative(hide);
    });
    return b;
  }

  function mountHeader() {
    var host = headerHost();
    if (!host) return;
    if (host.querySelector('.snf-photo-actions')) return;
    var box = document.createElement('span');
    box.className = 'snf-photo-actions';
    box.appendChild(iconButton(true));
    box.appendChild(iconButton(false));
    var pin = host.querySelector('.snf-header-pin, .fa-thumbtack, [class*="thumbtack"]');
    var anchor = pin ? (pin.closest('button, a') || pin) : null;
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(box, anchor);
    else host.appendChild(box);
  }

  function menuItem(hide) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'snf-photo-menu-item';
    b.textContent = hide ? 'Ocultar mi foto' : 'Mostrar mi foto';
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      clickNative(hide);
    });
    return b;
  }

  function mountMenu() {
    var menu = document.querySelector('[data-testid="profileOptionsContainer"]');
    if (!menu || menu.querySelector('.snf-photo-menu')) return;
    var box = document.createElement('div');
    box.className = 'snf-photo-menu';
    box.appendChild(menuItem(true));
    box.appendChild(menuItem(false));
    menu.insertBefore(box, menu.firstChild);
  }

  function mount() {
    style();
    if (!onChatRoute()) {
      document.querySelectorAll('.snf-photo-actions').forEach(function (el) { el.remove(); });
      return;
    }
    mountHeader();
    mountMenu();
  }

  function hookRoutes() {
    if (window.__SNF_PHOTO_ROUTE__) return;
    window.__SNF_PHOTO_ROUTE__ = true;
    var push = history.pushState;
    var replace = history.replaceState;
    history.pushState = function () {
      var r = push.apply(this, arguments);
      setTimeout(mount, 50);
      setTimeout(mount, 400);
      return r;
    };
    history.replaceState = function () {
      var r = replace.apply(this, arguments);
      setTimeout(mount, 50);
      return r;
    };
    addEventListener('popstate', function () { setTimeout(mount, 50); });
  }

  hookRoutes();
  SNF.onTick(mount);
})();
