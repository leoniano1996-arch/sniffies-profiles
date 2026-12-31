// ==UserScript==
// @name         Ocultar chateados
// @summary      Oculta de la lista los chats con los que ya hubo mensajes usando IDs reales de la API.
// @description  Recibe IDs exactos de usuarios chateados desde API compartida (chat-data y mensajes) y los guarda en snf.chats.v1. Usa su propia clase CSS (.snf-hide-chatted) para no interferir con otros filtros. Depende de Núcleo y API compartida.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.chats.v1';
  var chatted = SNF.storage.get(K, {}) || {};
  var saveTimer = null;

  function persistSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var keys = Object.keys(chatted).sort(function (a, b) { return chatted[b] - chatted[a]; }).slice(0, 800);
      var pruned = {};
      keys.forEach(function (k) { pruned[k] = chatted[k]; });
      chatted = pruned;
      SNF.storage.set(K, chatted);
    }, 1500);
  }

  function noteChat(id, ts) {
    if (!id || chatted[id]) return;
    chatted[id] = ts || Date.now();
    persistSoon();
  }

  if (SNF.api && SNF.api.onResponse) {
    SNF.api.onResponse(function (ev) {
      if (ev.path === '/api/v2/post-authentication/chat-data' && ev.data) {
        var norm = SNF.api.normalizeInbox(ev.data, SNF.api.myId());
        Object.keys(norm.chattedIds).forEach(function (uid) { noteChat(uid, norm.chattedIds[uid]); });
      } else if (ev.path === '/api/messages' && ev.data && Array.isArray(ev.data.messages)) {
        var me = SNF.api.myId();
        ev.data.messages.forEach(function (m) {
          if (m && m.author && String(m.author) !== me) noteChat(String(m.author), Date.now());
        });
      }
    });
  }

  SNF.onStorage(function (key, val) {
    if (key === K) chatted = val || {};
  });

  SNF.onRow(function (row, id) {
    if (!id) return;
    var active = SNF.settings.get('hideChatted', false) === true;
    var hide = !!(active && chatted[id]);
    row.classList.toggle('snf-hide-chatted', hide);
    var unit = SNF.unitOf(row);
    if (unit !== row) unit.classList.toggle('snf-hide-chatted', hide);
  });

  function mount() {
    if (document.getElementById('snf-chatted-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Chateados');
    var t = SNF.addPanelToggle('hideChatted', 'Ocultar chateados', false);
    t.id = 'snf-chatted-toggle';
    section.appendChild(t);
  }
  SNF.onTick(mount);
})();
