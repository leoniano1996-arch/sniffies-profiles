// ==UserScript==
// @name         Anuncios
// @summary      Oculta anuncios y banners promocionales respetando el interruptor y sin romper la interfaz.
// @description  Modo suave (por defecto): oculta solo el elemento de anuncio y un envoltorio pequeño cuyo único hijo es ese anuncio. Al desactivar, restaura todo (incluidos los banners promocionales y Sniffies Gear). Ajuste ads y adsMode en snf.settings.v1. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;

  var AD = [
    'app-advertising-zone-chat-list-banner',
    'app-advertising-zone-chat-list-banner-runtime',
    'app-advertising-zone-context-menu',
    'app-advertising-zone-context-menu-runtime',
    'app-advertising-zone-global-chat',
    'app-advertising-zone-global-chat-runtime',
    'app-advertising-zone-map',
    'app-advertising-zone-map-runtime',
    'app-advertising-zone-place-list',
    'app-advertising-zone-place-list-runtime',
    'app-advertising-zone-popup',
    'app-advertising-zone-popup-runtime',
    'app-advertising-zone-profile-health-edit',
    'app-advertising-zone-profile-health-edit-runtime',
    'app-chat-list-ad',
    'app-chat-list-ad-runtime',
    'app-house-ads',
    'app-house-popup',
    '[data-testid="sniffiesChatRow"]',
    '[data-testid="ad-signifier"]',
    '.ad-list-row-item',
    'ins.adsbygoogle',
    '[data-ad-slot]',
    'iframe[src*="doubleclick"]',
    'iframe[src*="googlesyndication"]',
    'iframe[src*="trafficjunky"]',
    'iframe[src*="exoclick"]',
    'iframe[id*="google_ads"]'
  ].join(',');

  var PROTECT = [
    'app-root', 'router-outlet', 'main', 'nav', 'mat-sidenav', 'mat-sidenav-container', 'mat-sidenav-content',
    '.maplibregl-map', '.maplibregl-canvas', '.maplibregl-canvas-container', 'mgl-map',
    'app-chat-list', 'chat-list-vertical-item', 'app-profile', 'app-profile-panel',
    '#profile-photo', '#profile-image', '#app-panel', '.profile-panel', '.profile-image-container',
    '[data-testid="userProfileImage"]', '#snf-panel'
  ].join(',');

  var CONTENT = 'chat-list-vertical-item, tr.chatholder-row-item, .maplibregl-canvas, .maplibregl-map, nav, input, textarea, select, #profile-photo, .profile-image-container, [data-testid="userProfileImage"], img#profile-image, app-profile, app-profile-panel';

  var lastOn = null;
  var lastMode = null;

  function on() { return SNF.settings.get('ads', true) !== false; }
  function aggressive() { return SNF.settings.get('adsMode', 'soft') === 'aggressive'; }

  function hasSniffiesAssetImage(el) {
    if (!el) return false;
    function asset(value) {
      if (!value) return false;
      try {
        var u = new URL(String(value).trim(), location.href);
        var h = u.hostname.toLowerCase();
        return h === 'sniffiesassets.com' || h.endsWith('.sniffiesassets.com');
      } catch (e) { return false; }
    }
    var images = [];
    if (el.tagName === 'IMG') images.push(el);
    if (el.querySelectorAll) images = images.concat([].slice.call(el.querySelectorAll('img')));
    for (var i = 0; i < images.length; i++) {
      var im = images[i];
      if (asset(im.getAttribute('src')) || asset(im.currentSrc) || asset(im.getAttribute('data-src'))) return true;
      var sets = [im.getAttribute('srcset'), im.getAttribute('data-srcset')];
      for (var j = 0; j < sets.length; j++) {
        if (sets[j] && sets[j].split(',').some(function (part) { return asset(part.trim().split(/\s+/)[0]); })) return true;
      }
    }
    return false;
  }

  function restoreAdElement(el) {
    el.classList.remove('snf-ad-collapsed');
    el.classList.remove('snf-hide');
    var s = el.__snfAdSaved;
    if (s) {
      ['display', 'height', 'min-height', 'padding', 'margin'].forEach(function (p) {
        var key = p === 'min-height' ? 'minHeight' : p;
        if (s[key]) el.style.setProperty(p, s[key]);
        else el.style.removeProperty(p);
      });
      delete el.__snfAdSaved;
    }
  }

  function isProtected(el) {
    if (hasSniffiesAssetImage(el)) return true;
    if (!el || el === document.body || el === document.documentElement) return true;
    try { if (el.matches(PROTECT)) return true; } catch (e) {}
    if (el.closest && el.closest('#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet')) return true;
    return false;
  }

  function large(el) {
    var r = el.getBoundingClientRect();
    var vw = window.innerWidth || 1;
    var vh = window.innerHeight || 1;
    return (r.width * r.height) > (vw * vh * 0.5) || r.height > vh * 0.5 || (r.width > vw * 0.9 && r.height > vh * 0.35);
  }

  function hasRealContent(el, ad) {
    if (el.querySelector && el.querySelector(CONTENT)) {
      var hits = el.querySelectorAll(CONTENT);
      for (var i = 0; i < hits.length; i++) {
        if (hits[i] === ad || ad.contains(hits[i])) continue;
        if (hits[i].closest && hits[i].closest(AD) && ad.contains(hits[i])) continue;
        return true;
      }
    }
    var buttons = el.querySelectorAll ? el.querySelectorAll('button, a') : [];
    for (var b = 0; b < buttons.length; b++) {
      if (ad.contains(buttons[b])) continue;
      if (buttons[b].classList && (buttons[b].classList.contains('snf-star') || buttons[b].classList.contains('snf-fav'))) continue;
      return true;
    }
    return false;
  }

  function onlyAdChild(parent, ad) {
    if (!parent || isProtected(parent) || large(parent)) return false;
    if (hasRealContent(parent, ad)) return false;
    var kids = [].filter.call(parent.children, function (c) {
      return !(c.tagName === 'SCRIPT' || c.tagName === 'STYLE' || c.tagName === 'LINK');
    });
    if (kids.length !== 1) return false;
    var only = kids[0];
    return only === ad || only.contains(ad) || ad.contains(only);
  }

  function remember(el) {
    if (el.__snfAdSaved) return;
    el.__snfAdSaved = {
      display: el.style.getPropertyValue('display'),
      height: el.style.getPropertyValue('height'),
      minHeight: el.style.getPropertyValue('min-height'),
      padding: el.style.getPropertyValue('padding'),
      margin: el.style.getPropertyValue('margin')
    };
  }

  function collapse(el) {
    if (!el || el.classList.contains('snf-ad-collapsed') || isProtected(el) || large(el)) return;
    remember(el);
    el.classList.add('snf-ad-collapsed');
    el.style.setProperty('height', '0', 'important');
    el.style.setProperty('min-height', '0', 'important');
    el.style.setProperty('padding', '0', 'important');
    el.style.setProperty('margin', '0', 'important');
  }

  function undoAll() {
    document.querySelectorAll('.snf-ad-collapsed').forEach(function (el) {
      el.classList.remove('snf-ad-collapsed');
      el.classList.remove('snf-hide');
      var s = el.__snfAdSaved;
      if (s) {
        ['display', 'height', 'min-height', 'padding', 'margin'].forEach(function (p) {
          var key = p === 'min-height' ? 'minHeight' : p;
          if (s[key]) el.style.setProperty(p, s[key]);
          else el.style.removeProperty(p);
        });
        delete el.__snfAdSaved;
      }
    });
    document.querySelectorAll('[data-snf-gear-hidden="1"]').forEach(function (el) {
      el.style.removeProperty('display');
      delete el.dataset.snfGearHidden;
    });
  }

  function syncPromoStyle(active) {
    var existing = document.getElementById('snf-promo-style');
    if (!active) {
      if (existing) existing.remove();
      return;
    }
    if (existing) return;
    var st = document.createElement('style');
    st.id = 'snf-promo-style'; st.setAttribute('data-snf-mod', 'ads');
    st.textContent = 'app-advertising-zone-map,app-advertising-zone-map-runtime,app-advertising-zone-context-menu,app-advertising-zone-context-menu-runtime,app-newsletter-signup-card-container{display:none!important;flex:0 0 0!important;width:0!important;min-width:0!important;height:0!important;min-height:0!important;overflow:hidden!important;margin:0!important;padding:0!important}' +
      '#chat-profile-messages-container,.chat-messages-panel,chat-text-message,chat-photo-message{visibility:visible!important;opacity:1!important}';
    (document.head || document.documentElement).appendChild(st);
  }

  function hideGearCards() {
    var roots = document.querySelectorAll('app-top-menu, #top-menu-container, app-context, #context-panel');
    for (var i = 0; i < roots.length; i++) {
      var nodes = roots[i].querySelectorAll('a, button, div, li, section');
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (el.dataset.snfGearHidden === '1') continue;
        if (el.closest('chat-list-vertical-item, .maplibregl-map, #snf-panel')) continue;
        var t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!t || t.length > 180) continue;
        if (/sniffies gear/i.test(t) && el.children.length < 8) {
          var card = el.closest('a, button, li, section') || el;
          if ((card.textContent || '').length < 220 && !hasSniffiesAssetImage(card)) {
            card.style.setProperty('display', 'none', 'important');
            card.dataset.snfGearHidden = '1';
          }
        }
      }
    }
  }

  function apply() {
    if (SNF.diagnostic && SNF.diagnostic()) {
      undoAll();
      syncPromoStyle(false);
      return;
    }
    var active = on();
    var mode = aggressive() ? 'aggressive' : 'soft';
    if (lastOn !== active || lastMode !== mode) {
      undoAll();
      syncPromoStyle(active);
      lastOn = active;
      lastMode = mode;
    }
    if (!active) return;
    document.querySelectorAll('.snf-ad-collapsed').forEach(function (el) {
      if (hasSniffiesAssetImage(el)) restoreAdElement(el);
    });
    hideGearCards();
    var found = [];
    try { found = [].slice.call(document.querySelectorAll(AD)); } catch (e) { return; }
    found.forEach(function (el) {
      if (el.classList.contains('snf-ad-collapsed') || isProtected(el)) return;
      if (el.closest && el.closest('#profile-photo, .profile-image-container, [data-testid="userProfileImage"], app-profile-panel .profile-image-container')) return;
      if (el.closest && el.closest('.maplibregl-marker')) return;
      collapse(el);
      var parent = el.parentElement;
      var hops = aggressive() ? 2 : 1;
      for (var i = 0; i < hops && parent; i++) {
        if (!onlyAdChild(parent, el)) break;
        collapse(parent);
        parent = parent.parentElement;
      }
      var row = el.closest('tr');
      if (row && !row.classList.contains('snf-ad-collapsed') && !isProtected(row) && !large(row) &&
        (row.matches('[data-testid="sniffiesChatRow"]') || row.querySelector('[data-testid="sniffiesChatRow"], .ad-list-row-item')) && !row.querySelector('.avatar-img')) {
        collapse(row);
      }
    });
  }

  function mount() {
    if (document.getElementById('snf-ads-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Anuncios');
    var t = SNF.addPanelToggle('ads', 'Quitar publicidad', true);
    t.id = 'snf-ads-toggle';
    section.appendChild(t);
    var mode = document.createElement('button');
    mode.className = 'snf-mini';
    mode.id = 'snf-ads-mode';
    mode.type = 'button';
    function label() {
      mode.textContent = aggressive() ? 'Anuncios: modo agresivo' : 'Anuncios: modo suave';
    }
    mode.onclick = function () {
      SNF.settings.set('adsMode', aggressive() ? 'soft' : 'aggressive');
      label();
      apply();
    };
    label();
    section.appendChild(mode);
  }

  SNF.module('ads', { start: function () { lastOn = null; mount(); apply(); }, stop: function () { undoAll(); syncPromoStyle(false); var t = document.getElementById('snf-ads-toggle'); if (t) t.remove(); var m = document.getElementById('snf-ads-mode'); if (m) m.remove(); lastOn = null; } });
  SNF.onTick(function () { mount(); apply(); });
})();
