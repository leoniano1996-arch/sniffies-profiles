// ==UserScript==
// @name         Bandeja rápida
// @summary      Bandeja de entrada y lectura rápida de mensajes en modo solo lectura.
// @description  Añade «Bandeja rápida» al panel del logo. Consulta POST /api/authenticate/current, GET /api/v2/post-authentication/chat-data y GET /api/messages con paginación por earliestLoadedMessageId. Nunca marca mensajes como leídos ni envía mensajes. Alimenta con IDs, nombres y fotos reales a Chateados, Fijados, Favoritos y Archivo. Depende de Núcleo y API compartida.
// @version      1.4.5
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || !SNF.api) return;

  var INBOX_TTL = 15000;
  var THREAD_TTL = 30000;

  var conversations = [];
  var filterMode = 'all'; // all | unread | pinned
  var searchText = '';
  var loading = false;
  var statusMsg = '';
  var activeConvo = null;
  var threadMsgs = [];
  var threadLoading = false;
  var threadErr = '';
  var hasMoreOlder = true;

  function ensureStyle() {
    if (document.getElementById('snf-inbox-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-inbox-style';
    st.textContent = [
      '#snf-inbox-sheet{position:fixed;inset:0;z-index:2147483612;background:rgba(7,16,30,.97);color:#d4d9e4;display:flex;flex-direction:column;font-family:Roboto,RedactionSquare,sans-serif;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}',
      '#snf-inbox-sheet header{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid rgba(230,201,138,.18);flex-shrink:0}',
      '#snf-inbox-sheet header strong{flex:1;color:#e6c98a;font-size:16px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.snf-ib-btn{border:1px solid rgba(255,255,255,.15);background:rgba(15,30,53,.88);color:#d4d9e4;border-radius:9px;padding:7px 10px;min-height:36px;font:13px inherit;cursor:pointer;white-space:nowrap}',
      '.snf-ib-btn.snf-gold{border-color:rgba(230,201,138,.55);color:#e6c98a;background:rgba(230,201,138,.1)}',
      '.snf-ib-bar{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0;align-items:center}',
      '.snf-ib-bar input{flex:1;min-width:130px;min-height:36px;border-radius:9px;border:1px solid rgba(255,255,255,.14);background:#0f1e35;color:#fff;padding:6px 10px;font:14px inherit}',
      '.snf-ib-chip{min-height:34px;border-radius:999px;border:1px solid rgba(230,201,138,.4);background:rgba(15,30,53,.85);color:#d4d9e4;padding:5px 10px;font:12px inherit;cursor:pointer}',
      '.snf-ib-chip[aria-pressed="true"]{background:#e6c98a;color:#07101e;font-weight:600}',
      '.snf-ib-body{flex:1;overflow:auto;padding:10px 12px 24px;display:flex;flex-direction:column;gap:8px}',
      '.snf-ib-row{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;background:rgba(15,30,53,.88);border:1px solid rgba(255,255,255,.1);cursor:pointer}',
      '.snf-ib-av{width:44px;height:44px;border-radius:50%;background:#0a1526 center/cover no-repeat;flex:0 0 44px;border:1px solid rgba(230,201,138,.35);position:relative}',
      '.snf-ib-av.snf-on::after{content:"";position:absolute;right:0;bottom:0;width:10px;height:10px;border-radius:50%;background:#5ee28a;border:2px solid #0f1e35}',
      '.snf-ib-meta{flex:1;min-width:0}',
      '.snf-ib-top{display:flex;justify-content:space-between;gap:6px;align-items:baseline}',
      '.snf-ib-name{color:#fff;font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.snf-ib-time{color:#aebcd0;font-size:11px;flex-shrink:0}',
      '.snf-ib-prev{color:#aebcd0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}',
      '.snf-ib-badge{background:#e6c98a;color:#07101e;font-size:11px;font-weight:700;border-radius:999px;padding:2px 7px;flex-shrink:0}',
      '.snf-ib-ro{font-size:12px;color:#e6c98a;background:rgba(230,201,138,.09);border:1px solid rgba(230,201,138,.28);border-radius:8px;padding:6px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}',
      '.snf-ib-msgs{display:flex;flex-direction:column;gap:8px;padding:6px 0}',
      '.snf-ib-msg{box-sizing:border-box;max-width:84%;padding:8px 11px;border-radius:12px;border-bottom-left-radius:4px;font-size:14px;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere;align-self:flex-start;background:#18263b;border:1px solid rgba(255,255,255,.12);color:#eef2f8}',
      '.snf-ib-msg.snf-mine{align-self:flex-end;background:var(--snf-ib-account,#4b84e6);border-color:rgba(255,255,255,.28);border-bottom-left-radius:12px;border-bottom-right-radius:4px;color:#fff}',
      '.snf-ib-who{font-size:11px;font-weight:600;opacity:.9;margin-bottom:3px;overflow-wrap:anywhere}',
      '.snf-ib-account{display:flex;align-items:center;gap:7px;padding:8px 12px;border-bottom:3px solid var(--snf-ib-account,#4b84e6);background:#0f1e35;color:#e0e5ef;font-size:13px;flex-shrink:0;overflow-wrap:anywhere}',
      '.snf-ib-account-dot{width:9px;height:9px;border-radius:50%;background:var(--snf-ib-account,#4b84e6);flex:none}',
      '.snf-ib-msg img{max-width:220px;max-height:220px;border-radius:8px;display:block;margin-bottom:4px;object-fit:cover}',
      '.snf-ib-mtime{font-size:10px;color:inherit;opacity:.8;margin-top:3px;text-align:right}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  if (SNF.addTranslations) SNF.addTranslations({
    'Cuenta:': 'Account:',
    'Tú': 'You',
    'Cuenta activa': 'Active account'
  });
  function langT(es, en) {
    return SNF.lang && SNF.lang() === 'en' ? en : es;
  }
  function currentAccount() {
    var name = '';
    var color = '#4b84e6';
    try {
      if (SNF.accounts && SNF.accounts.current) name = SNF.accounts.current().name || '';
      if (!window.__SNF_IOS_BUNDLE__ && SNF.bridge && SNF.bridge.getActive) {
        var active = JSON.parse(SNF.bridge.getActive() || '{}');
        var id = SNF.bridge.sessionId ? SNF.bridge.sessionId() : active.id;
        var list = JSON.parse(SNF.bridge.listSessions());
        var palette = ['#4b84e6','#a855c7','#238f83','#c9653c','#b84f78','#527d32'];
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === id) { name = list[i].label || name; color = palette[i % palette.length]; }
        }
      }
    } catch (e) {}
    return { name: name || langT('Cuenta activa', 'Active account'), color: color };
  }

  function fmtTime(ms) {
    if (!ms) return '';
    try {
      var d = new Date(ms);
      var now = new Date();
      if (d.toDateString() === now.toDateString()) {
        return d.toLocaleTimeString(SNF.locale ? SNF.locale() : 'es', { hour: '2-digit', minute: '2-digit' });
      }
      return d.toLocaleDateString(SNF.locale ? SNF.locale() : 'es', { day: '2-digit', month: 'short' });
    } catch (e) { return ''; }
  }

  function syncDirectoryToScripts(norm) {
    if (!norm) return;
    // Feed chatted IDs
    var chatted = SNF.storage.get('snf.chats.v1', {}) || {};
    var changedChat = false;
    Object.keys(norm.chattedIds).forEach(function (uid) {
      if (!chatted[uid]) { chatted[uid] = norm.chattedIds[uid]; changedChat = true; }
    });
    if (changedChat) SNF.storage.set('snf.chats.v1', chatted);

    // Enrich pins with real names/avatars
    var pins = SNF.storage.get('snf.pins.v1', {}) || {};
    var changedPins = false;
    Object.keys(pins).forEach(function (uid) {
      var p = SNF.api.lookupPerson(uid);
      if (!p) return;
      if (p.name && pins[uid].n !== p.name) { pins[uid].n = p.name; changedPins = true; }
      if (p.avatar && pins[uid].avatar !== p.avatar) { pins[uid].avatar = p.avatar; changedPins = true; }
    });
    if (changedPins) SNF.storage.set('snf.pins.v1', pins);

    // Enrich favorites with real names/avatars
    var favs = SNF.storage.get('snf.favorites.v1', {}) || {};
    var changedFavs = false;
    Object.keys(favs).forEach(function (uid) {
      var p = SNF.api.lookupPerson(uid);
      if (!p) return;
      if (p.name && favs[uid].n !== p.name) { favs[uid].n = p.name; changedFavs = true; }
      if (p.avatar && favs[uid].avatar !== p.avatar) { favs[uid].avatar = p.avatar; changedFavs = true; }
    });
    if (changedFavs) SNF.storage.set('snf.favorites.v1', favs);
  }

  function applyInboxPayload(data) {
    var norm = SNF.api.normalizeInbox(data, SNF.api.myId());
    conversations = norm.conversations;
    syncDirectoryToScripts(norm);
    statusMsg = conversations.length + ' conversaciones';
    render();
  }

  SNF.api.onResponse(function (ev) {
    if (ev.path === '/api/v2/post-authentication/chat-data' && ev.data) {
      if (fb(inboxPaths)) return;
      applyInboxPayload(ev.data);
    }
  });

  function fb(paths) {
    if (!SNF.api || !SNF.api.fallback) return false;
    return paths.some(function (p) {
      return SNF.api.unavailable(p === '/api/authenticate/current' ? 'POST' : 'GET', p);
    });
  }
  function usePage(r) {
    return !!(SNF.api.fallback && r && (r.apiChanged || r.rateLimited));
  }
  function inboxFromPage() {
    loading = false;
    conversations = SNF.api.fallback.conversations();
    statusMsg = 'Mostrando contenido de la página';
    render();
  }
  function threadFromPage(convo) {
    threadLoading = false;
    threadErr = '';
    var page = SNF.api.fallback.messages(convo);
    var cached = SNF.api.cache.threads[convo.conversationId];
    // Prefer what is currently visible; retain previously loaded messages only if the page has none.
    threadMsgs = page.length ? page : (cached ? cached.messages.slice() : []);
    hasMoreOlder = false;
    render();
  }
  var inboxPaths = ['/api/authenticate/current', '/api/v2/post-authentication/chat-data'];

  var loadingMoreConvos = false;
  var hasMoreConvos = true;
  function loadMoreConversations() {
    if (loadingMoreConvos || !conversations.length) return;
    var earliest = conversations.reduce(function (min, c) {
      return (c.lastAt && (!min || c.lastAt < min)) ? c.lastAt : min;
    }, 0);
    if (!earliest) { hasMoreConvos = false; render(); return; }
    loadingMoreConvos = true;
    render();
    SNF.api.request('POST', '/api/conversations/more', { body: { earliestLoadedConversationTimestamp: earliest } }).then(function (r) {
      loadingMoreConvos = false;
      if (!r || !r.ok || !r.data) {
        hasMoreConvos = false;
        render();
        return;
      }
      var extra = SNF.api.normalizeInbox({
        conversationData: { conversations: r.data.conversations || (r.data.conversationData && r.data.conversationData.conversations) || [] },
        partialVisitorData: r.data.partialVisitorData || r.data.partialUsers || []
      }, SNF.api.myId());
      var seen = {};
      conversations.forEach(function (c) { seen[c.conversationId] = true; });
      var added = 0;
      (extra.conversations || []).forEach(function (c) {
        if (!seen[c.conversationId]) { seen[c.conversationId] = true; conversations.push(c); added++; }
      });
      if (!added) hasMoreConvos = false;
      conversations.sort(function (a, b) { return (b.lastAt || 0) - (a.lastAt || 0); });
      render();
    });
  }

  function loadInbox(force) {
    if (fb(inboxPaths)) { inboxFromPage(); return; }
    var c = SNF.api.cache;
    if (c.inbox) {
      applyInboxPayload(c.inbox);
      if (!force && (Date.now() - c.inboxAt) < INBOX_TTL) return;
    }
    loading = !conversations.length;
    statusMsg = conversations.length ? 'Actualizando…' : 'Cargando bandeja…';
    render();
    SNF.api.ensureAuth(false).then(function (auth) {
      if (usePage(auth) || fb(inboxPaths)) { inboxFromPage(); return; }
      if (!auth.ok) {
        loading = false;
        statusMsg = auth.message || 'Inicia sesión en Sniffies.';
        render();
        return;
      }
      SNF.api.request('GET', '/api/v2/post-authentication/chat-data').then(function (r) {
        loading = false;
        if (usePage(r) || fb(inboxPaths)) { inboxFromPage(); return; }
        if (!r.ok) {
          statusMsg = r.message || 'No se pudo cargar la bandeja.';
          render();
          return;
        }
        applyInboxPayload(r.data);
      });
    });
  }

  function mergeMessages(existing, incoming) {
    var map = {};
    existing.concat(incoming).forEach(function (m) {
      var k = m.id || (m.at + ':' + m.text.slice(0, 20));
      map[k] = m;
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return (a.at || 0) - (b.at || 0); });
  }

  function fetchThread(convo, earliestId, force) {
    var key = convo.conversationId;
    if (convo.fromPage || fb(inboxPaths.concat(['/api/messages']))) {
      if (convo.fromPage && !fb(inboxPaths)) {
        // A conversation read from the page has no API conversation ID.
        if (SNF.api.fallback) { threadFromPage(convo); return; }
      }
      if (fb(inboxPaths.concat(['/api/messages']))) { threadFromPage(convo); return; }
    }
    var cached = SNF.api.cache.threads[key];
    if (!earliestId && !force && cached && (Date.now() - cached.at) < THREAD_TTL) {
      threadMsgs = cached.messages.slice();
      threadLoading = false;
      hasMoreOlder = threadMsgs.length > 0;
      render();
      return;
    }
    threadLoading = true;
    threadErr = '';
    render();
    var q = { conversationId: key, earliestLoadedMessageId: earliestId || 'null' };
    if (convo.location) q.conversationLocation = convo.location;
    SNF.api.request('GET', '/api/messages', { query: q }).then(function (r) {
      threadLoading = false;
      if (!activeConvo || activeConvo.conversationId !== key) return;
      if (usePage(r) || fb(['/api/messages'])) { threadFromPage(convo); return; }
      if (!r.ok) {
        threadErr = r.message || 'No se pudieron cargar los mensajes.';
        render();
        return;
      }
      var parsed = SNF.api.normalizeMessages(r.data, SNF.api.myId());
      if (earliestId) {
        var beforeLen = threadMsgs.length;
        threadMsgs = mergeMessages(parsed, threadMsgs);
        hasMoreOlder = parsed.length > 0 && threadMsgs.length > beforeLen;
      } else {
        threadMsgs = parsed;
        hasMoreOlder = parsed.length > 0;
      }
      SNF.api.cache.threads[key] = { messages: threadMsgs.slice(), at: Date.now() };
      render();
    });
  }

  function openThread(convo) {
    activeConvo = convo;
    threadMsgs = [];
    threadErr = '';
    hasMoreOlder = true;
    fetchThread(convo, null, false);
  }

  function filteredConvos() {
    var pins = SNF.storage.get('snf.pins.v1', {}) || {};
    var q = searchText.trim().toLowerCase();
    return conversations.filter(function (c) {
      var isPinned = !!(c.nativePinned || pins[c.userId] || pins[c.conversationId]);
      if (filterMode === 'unread' && c.unread <= 0) return false;
      if (filterMode === 'pinned' && !isPinned) return false;
      if (q) {
        var hay = (c.name + ' ' + c.preview + ' ' + (c.age || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function closeSheet() {
    var el = document.getElementById('snf-inbox-sheet');
    if (el) el.remove();
    activeConvo = null;
    SNF.unregisterSheet('inbox');
  }

  function onBack() {
    if (activeConvo) {
      activeConvo = null;
      render();
      return true;
    }
    closeSheet();
    return false;
  }

  function renderThread(body) {
    var c = activeConvo;
    var account = currentAccount();
    var ro = document.createElement('div');
    ro.className = 'snf-ib-ro';
    var note = document.createElement('span');
    note.textContent = 'Solo lectura · no marca mensajes como leídos';
    var openNative = document.createElement('button');
    openNative.type = 'button';
    openNative.className = 'snf-ib-btn snf-gold';
    openNative.textContent = 'Abrir chat de Sniffies';
    openNative.onclick = function () {
      var uid = c.userId;
      closeSheet();
      location.href = uid ? ('/profile/' + encodeURIComponent(uid) + '/chat') : '/chat';
    };
    ro.appendChild(note);
    ro.appendChild(openNative);
    body.appendChild(ro);

    if (hasMoreOlder && threadMsgs.length && !threadLoading) {
      var older = document.createElement('button');
      older.type = 'button';
      older.className = 'snf-ib-btn';
      older.textContent = 'Cargar anteriores';
      older.onclick = function () { fetchThread(c, threadMsgs[0].id, true); };
      body.appendChild(older);
    }

    if (threadLoading) {
      var ld = document.createElement('div');
      ld.className = 'snf-empty';
      ld.textContent = 'Cargando mensajes…';
      body.appendChild(ld);
    }
    if (threadErr) {
      var er = document.createElement('div');
      er.className = 'snf-empty';
      er.style.color = '#ffcc00';
      er.textContent = threadErr;
      body.appendChild(er);
    }

    var list = document.createElement('div');
    list.className = 'snf-ib-msgs';
    if (!threadMsgs.length && !threadLoading && !threadErr) {
      var emp = document.createElement('div');
      emp.className = 'snf-empty';
      emp.textContent = 'Sin mensajes cargados.';
      list.appendChild(emp);
    }
    threadMsgs.forEach(function (m) {
      var b = document.createElement('div');
      b.className = 'snf-ib-msg' + (m.mine ? ' snf-mine' : '');
      var who = document.createElement('div');
      who.className = 'snf-ib-who';
      who.setAttribute('data-snf-user', '');
      who.textContent = m.mine ? langT('Tú', 'You') + ' · ' + account.name : c.name;
      b.appendChild(who);
      if (m.photo) {
        var img = document.createElement('img');
        img.src = m.photo;
        img.alt = 'Foto';
        img.loading = 'lazy';
        b.appendChild(img);
      }
      if (m.text) {
        var txt = document.createElement('div');
        txt.textContent = m.text;
        b.appendChild(txt);
      }
      if (m.at) {
        var tm = document.createElement('div');
        tm.className = 'snf-ib-mtime';
        tm.textContent = fmtTime(m.at);
        b.appendChild(tm);
      }
      list.appendChild(b);
    });
    body.appendChild(list);
  }

  function render() {
    renderInbox();
    if (SNF.api.fallback) SNF.api.fallback.notice(document.getElementById('snf-inbox-sheet'), inboxPaths.concat(['/api/messages']));
  }
  function renderInbox() {
    var sheet = document.getElementById('snf-inbox-sheet');
    if (!sheet) return;
    var title = sheet.querySelector('#snf-ib-title');
    var backBtn = sheet.querySelector('#snf-ib-back');
    var bar = sheet.querySelector('#snf-ib-bar');
    var body = sheet.querySelector('#snf-ib-body');
    var accountBar = sheet.querySelector('#snf-ib-account');
    var account = currentAccount();
    sheet.style.setProperty('--snf-ib-account', account.color);
    if (accountBar) {
      accountBar.style.display = activeConvo ? 'flex' : 'none';
      accountBar.textContent = '';
      var dot = document.createElement('span');
      dot.className = 'snf-ib-account-dot';
      var label = document.createElement('span');
      label.setAttribute('data-snf-user', '');
      label.textContent = langT('Cuenta:', 'Account:') + ' ' + account.name;
      accountBar.appendChild(dot);
      accountBar.appendChild(label);
    }

    if (activeConvo) {
      title.textContent = activeConvo.name;
      backBtn.style.display = '';
      bar.style.display = 'none';
      body.innerHTML = '';
      renderThread(body);
      return;
    }

    title.textContent = 'Bandeja rápida';
    backBtn.style.display = 'none';
    bar.style.display = 'flex';
    body.innerHTML = '';

    var st = document.createElement('div');
    st.style.cssText = 'font-size:12px;color:#aebcd0';
    st.textContent = statusMsg;
    body.appendChild(st);

    if (loading) return;
    var pins = SNF.storage.get('snf.pins.v1', {}) || {};
    var list = filteredConvos();
    if (!list.length) {
      var emp = document.createElement('div');
      emp.className = 'snf-empty';
      emp.textContent = 'No hay conversaciones para mostrar.';
      body.appendChild(emp);
      return;
    }

    list.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'snf-ib-row';
      row.onclick = function () { openThread(c); };

      var av = document.createElement('div');
      av.className = 'snf-ib-av' + (c.online ? ' snf-on' : '');
      if (SNF.api && SNF.api.photos) SNF.api.photos.render(av, c.userId, c.avatar);
      else if (c.avatar) av.style.backgroundImage = 'url("' + String(c.avatar).replace(/"/g, '') + '")';

      var meta = document.createElement('div');
      meta.className = 'snf-ib-meta';
      var top = document.createElement('div');
      top.className = 'snf-ib-top';
      var nm = document.createElement('div');
      nm.className = 'snf-ib-name';
      var isPinned = !!(c.nativePinned || pins[c.userId] || pins[c.conversationId]);
      nm.textContent = (isPinned ? '★ ' : '') + c.name + (c.age && c.name.indexOf(String(c.age)) < 0 ? (' · ' + c.age) : '');
      var tm = document.createElement('div');
      tm.className = 'snf-ib-time';
      tm.textContent = fmtTime(c.lastAt);
      top.appendChild(nm);
      top.appendChild(tm);

      var prev = document.createElement('div');
      prev.className = 'snf-ib-prev';
      prev.textContent = (c.mine ? 'Tú: ' : '') + (c.preview || 'Sin mensajes');

      meta.appendChild(top);
      meta.appendChild(prev);
      row.appendChild(av);
      row.appendChild(meta);

      if (c.unread > 0) {
        var b = document.createElement('span');
        b.className = 'snf-ib-badge';
        b.textContent = String(c.unread);
        row.appendChild(b);
      }
      body.appendChild(row);
    });
    if (hasMoreConvos && conversations.length) {
      var moreConvos = document.createElement('button');
      moreConvos.type = 'button';
      moreConvos.className = 'snf-ib-btn';
      moreConvos.id = 'snf-ib-more-convos';
      moreConvos.textContent = loadingMoreConvos ? 'Cargando…' : 'Cargar conversaciones anteriores';
      moreConvos.disabled = !!loadingMoreConvos;
      moreConvos.onclick = function () { loadMoreConversations(); };
      body.appendChild(moreConvos);
    }
  }

  function openSheet(targetUserId) {
    ensureStyle();
    closeSheet();
    if (SNF.openPanel) SNF.openPanel(false);
    var sheet = document.createElement('div');
    sheet.id = 'snf-inbox-sheet';

    var head = document.createElement('header');
    var backBtn = document.createElement('button');
    backBtn.id = 'snf-ib-back';
    backBtn.type = 'button';
    backBtn.className = 'snf-ib-btn';
    backBtn.textContent = '← Bandeja';
    backBtn.style.display = 'none';
    backBtn.onclick = function () { activeConvo = null; render(); };

    var title = document.createElement('strong');
    title.id = 'snf-ib-title';
    title.textContent = 'Bandeja rápida';

    var refBtn = document.createElement('button');
    refBtn.type = 'button';
    refBtn.className = 'snf-ib-btn';
    refBtn.textContent = 'Actualizar';
    refBtn.onclick = function () {
      if (activeConvo) fetchThread(activeConvo, null, true);
      else loadInbox(true);
    };

    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'snf-ib-btn';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Cerrar');
    close.onclick = closeSheet;

    head.appendChild(backBtn);
    head.appendChild(title);
    head.appendChild(refBtn);
    head.appendChild(close);

    var bar = document.createElement('div');
    bar.id = 'snf-ib-bar';
    bar.className = 'snf-ib-bar';

    var inp = document.createElement('input');
    inp.type = 'search';
    inp.placeholder = 'Buscar en la bandeja…';
    inp.value = searchText;
    inp.addEventListener('input', function () { searchText = inp.value; render(); });
    bar.appendChild(inp);

    [['all', 'Todos'], ['unread', 'No leídos'], ['pinned', 'Fijados']].forEach(function (pair) {
      var ch = document.createElement('button');
      ch.type = 'button';
      ch.className = 'snf-ib-chip';
      ch.textContent = pair[1];
      ch.dataset.mode = pair[0];
      ch.setAttribute('aria-pressed', filterMode === pair[0] ? 'true' : 'false');
      ch.onclick = function () {
        filterMode = pair[0];
        bar.querySelectorAll('.snf-ib-chip').forEach(function (x) {
          x.setAttribute('aria-pressed', x.dataset.mode === filterMode ? 'true' : 'false');
        });
        render();
      };
      bar.appendChild(ch);
    });

    var body = document.createElement('div');
    body.id = 'snf-ib-body';
    body.className = 'snf-ib-body';

    var accountBar = document.createElement('div');
    accountBar.id = 'snf-ib-account';
    accountBar.className = 'snf-ib-account';
    accountBar.style.display = 'none';
    sheet.appendChild(head);
    sheet.appendChild(accountBar);
    sheet.appendChild(bar);
    sheet.appendChild(body);
    document.documentElement.appendChild(sheet);
    SNF.registerSheet('inbox', onBack);
    loadInbox(false);

    if (targetUserId) {
      var found = conversations.filter(function (c) { return c.userId === targetUserId || c.conversationId === targetUserId; })[0];
      if (found) openThread(found);
    }
  }

  var inboxLang = SNF.lang ? SNF.lang() : '';
  if (SNF.onTick) SNF.onTick(function () {
    var now = SNF.lang ? SNF.lang() : '';
    if (now !== inboxLang) {
      inboxLang = now;
      if (document.getElementById('snf-inbox-sheet')) render();
    }
  });

  if (SNF.api.onHealth) SNF.api.onHealth(function () {
    if (!document.getElementById('snf-inbox-sheet')) return;
    if (activeConvo) {
      if (fb(inboxPaths.concat(['/api/messages']))) threadFromPage(activeConvo);
      else render();
    } else if (fb(inboxPaths)) inboxFromPage();
    else if (statusMsg === 'Mostrando contenido de la página') loadInbox(true);
    else render();
  });

  SNF.addPanelItem('Bandeja rápida', function () { openSheet(); }, { id: 'inbox', top: true, accent: true });
  SNF.inbox = { open: openSheet, close: closeSheet };
})();
