// ==UserScript==
// @name         Archivo de chats
// @summary      Guarda una copia local de los mensajes de chat que llegan a esta sesión.
// @description  Suscrito a API compartida (sin duplicar ganchos de red). Guarda conversaciones con IDs, nombres y marcas de tiempo reales en snf.archive.v1 y los muestra en el panel. Depende de Núcleo y API compartida.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.archive.v1';
  var chats = SNF.storage.get(K, {}) || {};
  var lastSig = '';
  var saveTimer = null;

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      var ids = Object.keys(chats).sort(function (a, b) { return (chats[b].last || 0) - (chats[a].last || 0); }).slice(0, 200);
      var pruned = {};
      ids.forEach(function (id) { pruned[id] = chats[id]; });
      chats = pruned;
      SNF.storage.set(K, chats);
      render();
    }, 800);
  }

  function saveMessage(convId, msg, nameHint) {
    if (!convId || !msg) return;
    if (!chats[convId]) chats[convId] = { name: nameHint || '', messages: [], last: Date.now() };
    if (nameHint && !chats[convId].name) chats[convId].name = nameHint;
    var list = chats[convId].messages;
    var id = msg.id || msg._id || '';
    if (id && list.some(function (m) { return m.id === id; })) return;
    var text = msg.text || msg.body || msg.message || '';
    var photo = msg.photo || msg.file || msg.media || null;
    if (!text && !photo) return;
    var ts = msg.at || Date.now();
    list.push({ id: id || String(ts), from: msg.author || '', text: String(text).slice(0, 500), photo: photo, ts: ts });
    if (list.length > 300) list.splice(0, list.length - 300);
    if (ts > (chats[convId].last || 0)) chats[convId].last = ts;
    saveSoon();
  }

  if (SNF.api && SNF.api.onResponse) {
    SNF.api.onResponse(function (ev) {
      if (ev.path === '/api/v2/post-authentication/chat-data' && ev.data) {
        var norm = SNF.api.normalizeInbox(ev.data, SNF.api.myId());
        norm.conversations.forEach(function (c) {
          if (!chats[c.conversationId]) chats[c.conversationId] = { name: c.name, userId: c.userId, messages: [], last: c.lastAt || Date.now() };
          else {
            if (c.name) chats[c.conversationId].name = c.name;
            if (c.userId) chats[c.conversationId].userId = c.userId;
            if (c.lastAt && c.lastAt > (chats[c.conversationId].last || 0)) chats[c.conversationId].last = c.lastAt;
          }
        });
        saveSoon();
      } else if (ev.path === '/api/messages' && ev.data) {
        var cid = '';
        try { cid = new URL(ev.url, location.origin).searchParams.get('conversationId') || ''; } catch (e) {}
        var msgs = SNF.api.normalizeMessages(ev.data, SNF.api.myId());
        msgs.forEach(function (m) {
          var key = cid || (m.author ? ('c_' + m.author) : '');
          var nameHint = m.author ? SNF.api.lookupName(m.author) : '';
          saveMessage(key, m, nameHint);
        });
      }
    });
  }

  var section = null;
  function render() {
    if (!section) return;
    var list = section.querySelector('.snf-plist');
    if (!list) return;
    var ids = Object.keys(chats).sort(function (a, b) { return (chats[b].last || 0) - (chats[a].last || 0); }).slice(0, 40);
    var sig = JSON.stringify(ids.map(function (id) { return [id, chats[id].name || '', (chats[id].messages || []).length, chats[id].last || 0]; }));
    if (sig === lastSig) return;
    lastSig = sig;
    list.innerHTML = '';
    if (!ids.length) {
      list.innerHTML = '<div class="snf-empty">Todavía no hay mensajes archivados.</div>';
      return;
    }
    ids.forEach(function (id) {
      var it = document.createElement('div');
      it.className = 'snf-pitem';
      var nm = document.createElement('span');
      nm.className = 'snf-pname';
      var msgs = chats[id].messages || [];
      var last = msgs.length ? (msgs[msgs.length - 1].text || 'foto') : '';
      nm.textContent = (chats[id].name || id.slice(0, 8)) + ' · ' + msgs.length + (last ? ' · ' + String(last).slice(0, 28) : '');
      it.appendChild(nm);
      list.appendChild(it);
    });
  }

  function mount() {
    if (section || !document.getElementById('snf-panel')) return;
    section = SNF.addPanelSection('Archivo de chats');
    var list = document.createElement('div');
    list.className = 'snf-plist';
    section.appendChild(list);
    render();
  }
  SNF.onTick(function () { mount(); render(); });
})();
