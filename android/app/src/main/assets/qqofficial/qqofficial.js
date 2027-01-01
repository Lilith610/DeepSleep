(function () {
  'use strict';
  const B = window.DeepSleepQqOfficial || null;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const ICONS = {
    groups: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/></svg>',
    stickers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
    timers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/></svg>',
    accounts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>',
    tools: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    persona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3a5 5 0 0 0-5 5v1a4 4 0 0 0-2 3.5c0 1.5.8 2.8 2 3.5V17a5 5 0 0 0 10 0v-1a4 4 0 0 0 2-3.5A4 4 0 0 0 17 9V8a5 5 0 0 0-5-5Z"/></svg>',
    connect: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="16" r="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    messages: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
  };
  const TABS = [
    ['groups', '群聊与禁言', ICONS.groups],
    ['settings', '设置与拟人', ICONS.settings],
    ['stickers', '表情包库', ICONS.stickers],
    ['timers', '定时唤醒', ICONS.timers],
    ['accounts', '账号预设', ICONS.accounts],
    ['tools', '功能扩展', ICONS.tools],
    ['persona', '人格记忆', ICONS.persona],
    ['connect', '接入运维', ICONS.connect]
  ];
  const CAP_LABEL = {
    available: ['good', '已实现'],
    conditional: ['warn', '需权限'],
    unavailable: ['bad', '官方未开放'],
    unsupported_client: ['bad', '客户端未接入']
  };
  const THEME_KEY = 'dsc.theme.mode';
  function resolveTheme(mode) {
    if (mode === 'system') {
      try { return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; } catch (_) { return 'dark'; }
    }
    return mode === 'light' ? 'light' : 'dark';
  }
  function applyTheme(forceMode) {
    let mode = forceMode;
    if (!mode) {
      const native = q('getTheme') || {};
      mode = native.mode || '';
      if (!mode) { try { mode = localStorage.getItem(THEME_KEY) || 'dark'; } catch (_) { mode = 'dark'; } }
    }
    state.themeMode = mode;
    const resolved = resolveTheme(mode);
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.classList.toggle('dark', resolved === 'dark');
    root.style.colorScheme = resolved === 'light' ? 'light' : 'dark';
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved === 'light' ? '#EEF0F4' : '#050507');
  }

  const state = {
    panel: 'groups', groupsSub: 'list',
    cfg: null, status: {}, token: null, caps: [], convs: [],
    preview: {}, groupInfoMap: {}, groupStateMap: {},
    activeConv: '', target: '', messages: [], groupInfo: null, groupState: null,
    groupStateError: '', groupInfoError: '',
    groupFilter: 'all', quote: null, ctxMode: 'on', sendText: '', pendingSend: null, sendError: '',
    groupQuery: '', settingsQuery: '',
    members: [], membersNext: '', membersLoaded: false, membersLoading: false, membersError: '', membersLocalOnly: false,
    groupAnnounces: [], groupAnnouncesNext: '', groupAnnouncesError: '',
    selected: new Set(), duration: 600, pendingManage: null,
    memScope: '', memContent: '', memories: [], memFilter: '',
    logs: [], audits: [], logMode: 'logs',
    modalOpen: false, busy: false, tick: 0,
    stickers: [], stickerQuery: '', pendingSticker: null, pendingStickerSend: null, pendingAudio: null, battery: null,
    rules: [], commands: [], features: [], editingCommand: null, aiBusy: false,
    panelChecks: {}, panelChecking: false,
    convSig: '', msgSig: '', themeMode: 'dark'
  };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function parseRaw(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }
  function q(name) {
    if (!B || typeof B[name] !== 'function') return null;
    try {
      const args = Array.prototype.slice.call(arguments, 1);
      return parseRaw(B[name].apply(B, args));
    } catch (e) {
      console.error('[qqofficial] ' + name, e);
      return null;
    }
  }
  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) + '…' : s;
  }
  function fmtTime(ts) {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (_) { return '—'; }
  }
  function fmtClock(ts) {
    if (!ts) return '—';
    try { return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); } catch (_) { return '—'; }
  }
  function ago(ts) {
    if (!ts) return '—';
    const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (s < 60) return s + ' 秒前';
    if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
    return Math.floor(s / 86400) + ' 天前';
  }
  function wsText(v) {
    return ({ online: '在线', connecting: '连接中', authenticating: '鉴权中', reconnecting: '重连中', stopped: '已停止' }[v] || v || '未知');
  }
  function toast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }
  function botName() {
    const st = state.status || {};
    const c = state.cfg || {};
    return String(st.botName || c.botName || 'QQ 官方机器人').trim() || 'QQ 官方机器人';
  }
  function modelDisplay(model) {
    const id = String(model || '').trim();
    if (!id || id === 'deepseek-flash') return 'DeepSeek V4.1 Flash（API 模型 ID：deepseek-flash）';
    return id;
  }
  function botMark() { return botName().slice(0, 1); }
  function statusMeta() {
    const c = state.cfg || {};
    const st = state.status || {};
    if (!c.appId) return { text: '未配置', cls: 'warn' };
    if (!c.hasAppSecret) return { text: '缺少密钥', cls: 'bad' };
    if (st.connected) return { text: '在线', cls: 'good' };
    if (st.running) return { text: wsText(st.wsState), cls: 'warn' };
    return { text: '已停止', cls: 'bad' };
  }
  function groups() { return (state.convs || []).filter((c) => c && c.kind === 'group'); }
  function convOf(c) { return c && c.conversation || ''; }
  function titleOf(conv) {
    const c = (state.convs || []).find((x) => x.conversation === conv);
    const info = state.groupInfoMap[conv];
    return (info && info.group_name) || (c && c.title) || ('QQ 群 · ' + String(conv || '').split(':')[1]).slice(0, 30);
  }
  function roleOf(conv) {
    const s = state.groupStateMap[conv];
    if (!s) return '';
    if (s.member_role === 'owner') return '群主';
    if (s.member_role === 'admin') return '管理员';
    return '成员';
  }
  function isAdminState(s) { return !!(s && (s.member_role === 'admin' || s.member_role === 'owner')); }
  function msgMeta(m) { return String(m && m.meta || ''); }
  function metaValue(meta, key) {
    const hit = String(meta || '').match(new RegExp('(?:^|;)' + key + ':([^;]+)'));
    return hit ? hit[1] : '';
  }
  function noCtx(m) { return /(?:^|;)noctx(?:;|$)/.test(msgMeta(m)); }
  function isBot(m) { return m && m.role === 'assistant'; }
  function isProxy(m) { return /manual:/.test(msgMeta(m)); }
  function senderName(m) {
    if (isBot(m)) return botName();
    const meta = msgMeta(m);
    const sender = metaValue(meta, 'sender');
    if (sender) return '群友 · ' + String(sender).slice(-6);
    return '群友';
  }
  function latestInboundPassive() {
    const list = state.messages || [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const m = list[i];
      if (!m || m.role === 'assistant' || m.role === 'system') continue;
      const msgid = metaValue(msgMeta(m), 'msgid');
      if (msgid) return { msgid: msgid, ts: Number(m.ts) || 0 };
    }
    return null;
  }
  function msgHasBotMention(m) {
    if (!m) return false;
    const n = botName();
    return String(m.content || '').indexOf('@' + n) >= 0 || String(m.content || '').indexOf('@' + n.replace(/\s+.+$/, '')) >= 0;
  }

  /* ------------------------------ state / shell ------------------------------ */

  function loadBase() {
    state.cfg = q('getConfig') || state.cfg || {};
    state.status = q('status') || state.status || {};
    state.token = q('tokenStatus') || state.token || {};
    state.caps = q('capabilities') || state.caps || [];
    state.convs = q('listConversations') || state.convs || [];
    applyTheme();
  }
  function loadStickers() {
    state.stickers = q('listStickers', state.stickerQuery || '') || [];
  }
  function loadRules() {
    state.rules = q('getRules') || [];
    state.commands = state.rules.filter((r) => r && r.kind === 'command' && !r.featureId).sort((a, b) => String(a.command || '').localeCompare(String(b.command || '')));
    state.features = q('featureCatalog') || [];
  }
  function loadBattery() {
    state.battery = q('batteryStatus') || null;
  }
  function loadGroups() {
    loadBase();
    state.convSig = (state.convs || []).map((c) => c.conversation + ':' + c.count + ':' + c.lastAt).join('|');
    state.preview = {};
    groups().slice(0, 30).forEach((g) => {
      state.preview[g.conversation] = q('getHistory', g.conversation, 2) || [];
    });
  }
  function loadMemories() {
    state.memories = q('listMemories', '', '') || [];
  }
  function loadLogs() {
    if (state.logMode === 'audit') state.audits = q('listAudit', 80) || [];
    else state.logs = q('logs', 140) || [];
  }
  function renderTop() {
    const name = botName();
    const meta = statusMeta();
    const gs = groups();
    const elName = $('#topBotName');
    const elSub = $('#topSubText');
    const elMark = $('#topAvatarText');
    const elImg = $('#topAvatarImg');
    const dot = $('#onlineDot');
    if (elName) elName.textContent = name;
    if (elMark) elMark.textContent = /[\u4e00-\u9fa5A-Za-z0-9]/.test(name) ? name.slice(0, 1) : '眠';
    const avatar = String((state.status || {}).avatar || '').trim();
    if (elImg) {
      if (avatar) {
        elImg.onerror = () => { elImg.hidden = true; elImg.removeAttribute('src'); };
        if (elImg.getAttribute('src') !== avatar) elImg.src = avatar;
        elImg.hidden = false;
      } else {
        elImg.hidden = true;
        elImg.removeAttribute('src');
      }
    }
    if (elMark) elMark.style.display = avatar ? 'none' : '';
    if (elSub) elSub.textContent = meta.text + ' · 本机记录 ' + gs.length + ' 个群';
    if (dot) dot.classList.toggle('off', meta.cls !== 'good');
    const ds = $('#drawerStatus');
    if (ds) { ds.textContent = meta.text; ds.className = 'pill-badge ' + meta.cls; }
  }
  function renderNav() {
    const rail = $('#primaryRail');
    if (rail) {
      rail.innerHTML = TABS.map((t) =>
        '<button type="button" class="rail-pill' + (state.panel === t[0] ? ' active' : '') + '" data-action="panel" data-panel="' + t[0] + '">' + t[2] + '<span>' + esc(t[1]) + '</span></button>'
      ).join('');
    }
    const dn = $('#drawerNav');
    if (dn) {
      dn.innerHTML = TABS.map((t) =>
        '<button type="button" class="drawer-item" data-action="panel" data-panel="' + t[0] + '">' + t[2] + '<span>' + esc(t[1]) + '</span></button>'
      ).join('');
    }
  }
  function setPanel(panel) {
    state.panel = panel;
    if (panel === 'groups') state.groupsSub = 'list';
    if (panel === 'persona') loadMemories();
    if (panel === 'connect') { loadLogs(); loadBattery(); }
    if (panel === 'stickers') loadStickers();
    if (panel === 'tools') loadRules();
    if (panel === 'groups') loadGroups();
    render();
    closeDrawer();
    const vp = $('#viewport');
    if (vp) vp.scrollTop = 0;
  }
  function render() {
    renderNav();
    renderTop();
    const vp = $('#viewport');
    if (!vp) return;
    let body = '';
    switch (state.panel) {
      case 'groups': body = renderGroups(); break;
      case 'settings': body = renderSettings(); break;
      case 'stickers': body = renderStickers(); break;
      case 'timers': body = renderTimers(); break;
      case 'accounts': body = renderAccounts(); break;
      case 'tools': body = renderTools(); break;
      case 'persona': body = renderPersona(); break;
      case 'connect': body = renderConnect(); break;
      default: body = renderGroups();
    }
    vp.innerHTML = '<section class="panel active" id="panel-' + state.panel + '">' + body + '</section>';
    if (state.panel === 'groups' && state.groupsSub === 'feed') requestAnimationFrame(scrollFeedBottom);
  }
  function scrollFeedBottom() {
    const box = $('#groupFeedBox');
    if (box) box.scrollTop = box.scrollHeight;
  }
  function openDrawer() {
    const d = $('#rightDrawer'), v = $('#drawerVeil');
    if (d) d.classList.add('open');
    if (v) v.classList.add('open');
  }
  function closeDrawer() {
    const d = $('#rightDrawer'), v = $('#drawerVeil');
    if (d) d.classList.remove('open');
    if (v) v.classList.remove('open');
  }
  function showModal(title, body, actions) {
    const root = $('#modalRoot');
    if (!root) return;
    state.modalOpen = true;
    root.innerHTML = '<div class="modal-veil" data-action="closeModal"><div class="modal-sheet" data-action="noop">' +
      '<div class="modal-title">' + esc(title) + '</div><div class="modal-body">' + body + '</div>' +
      '<div class="modal-actions">' + actions + '</div></div></div>';
  }
  function closeModal() {
    const root = $('#modalRoot');
    if (root) root.innerHTML = '';
    state.modalOpen = false;
  }

  /* ------------------------------ groups: list ------------------------------ */

  function renderGroups() {
    if (state.groupsSub === 'feed') return renderGroupFeed();
    if (state.groupsSub === 'mod') return renderGroupMod();
    return renderGroupsList();
  }
  function groupCardPreview(conv) {
    const msgs = state.preview[conv] || [];
    if (!msgs.length) return '<div class="feed-shell" style="height:46px"><div class="feed-empty">这个群还没有本机记录的消息。</div></div>';
    return '<div class="feed-shell" style="height:74px">' + msgs.map((m) =>
      '<div class="feed-msg' + (isBot(m) ? ' bot' : '') + '">' +
        '<div class="feed-msg-head"><span class="sender-tag">' + esc(clip(senderName(m), 16)) + ' <span class="role-chip">' + (isBot(m) ? 'BOT' : '群友') + '</span></span><span>' + esc(fmtClock(m.ts)) + '</span></div>' +
        '<div class="feed-msg-body">' + esc(clip(m.content, 120)) + '</div>' +
      '</div>'
    ).join('') + '</div>';
  }
  function cfgCsv(value) {
    return String(value || '').split(/[,，\s]+/).map((x) => x.trim()).filter(Boolean);
  }
  function groupWhitelistInfo(target) {
    const list = cfgCsv((state.cfg || {}).allowedGroups);
    return { list: list, limited: list.length > 0, allowed: list.length === 0 || list.indexOf(target) >= 0 };
  }
  function applyAllowedGroups(next, okText) {
    const res = q('saveConfig', JSON.stringify({ allowedGroups: next.join(',') })) || {};
    if (res.ok) {
      closeModal();
      state.cfg = res.config || q('getConfig') || state.cfg;
      toast(okText || '白名单已更新');
      render();
    } else toast((res && res.message) || '白名单保存失败');
  }
  function toggleGroupWhitelist(target) {
    const info = groupWhitelistInfo(target);
    if (!info.limited) {
      showModal('只允许白名单里的群回复',
        '<div class="modal-note">当前允许群名单为空，代表所有群都可以回复。加入本群后，将只允许名单内的群聊触发回复；其他群仍然能收到消息并显示，但不会自动回复。</div>' +
        '<div class="modal-note">只允许：<span class="mono">' + esc(target) + '</span></div>',
        '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmWhitelist" data-target="' + esc(target) + '" data-mode="only">仅允许本群</button>');
      return;
    }
    if (info.allowed) {
      const next = info.list.filter((x) => x !== target);
      if (!next.length) {
        showModal('移除最后一个白名单群',
          '<div class="modal-note">移除后允许群名单会变成空，代表恢复“所有群都可以回复”。确定要这样吗？</div>',
          '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmWhitelist" data-target="' + esc(target) + '" data-mode="clear">移除并放开全部</button>');
        return;
      }
      applyAllowedGroups(next, '已从允许群名单移除');
    } else {
      applyAllowedGroups(info.list.concat([target]), '已加入允许群名单');
    }
  }
  function confirmGroupWhitelist(target, mode) {
    if (mode === 'only') applyAllowedGroups([target], '已设为仅允许本群回复');
    else if (mode === 'clear') applyAllowedGroups([], '已清空白名单，恢复全部允许');
  }
  function renderGroupsList() {
    const gs = groups();
    const meta = statusMeta();
    const cards = gs.map((g) => {
      const conv = convOf(g);
      const role = roleOf(conv);
      const info = state.groupInfoMap[conv];
      const memberText = info && info.group_member_num ? ' · ' + info.group_member_num + ' 人' : '';
      const kw = [g.title, g.target, g.conversation, role].join(' ');
      return '<div class="card group-card" data-conv="' + esc(conv) + '" data-keywords="' + esc(kw) + '">' +
        '<div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.groups + '</div><div>' +
          '<div class="card-title">' + esc(titleOf(conv)) + (role ? ' <span class="pill-badge' + (isAdminState(state.groupStateMap[conv]) ? ' solid' : '') + '">' + esc(role) + '</span>' : '') + '</div>' +
          '<div class="card-sub mono">群 OpenID: ' + esc(g.target || '') + ' · 本机 ' + (g.count || 0) + ' 条' + esc(memberText) + '</div>' +
        '</div></div><span class="pill-badge">' + esc(ago(g.lastAt)) + '</span></div>' +
        (() => { const wl = groupWhitelistInfo(g.target); return '<div class="row-sub" style="margin:0 0 6px">允许回复：' + (wl.limited ? (wl.allowed ? '已勾选' : '未勾选（不会自动回复）') : '未限制（全部群可回复）') + '</div>'; })() +
        groupCardPreview(conv) +
        '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">' +
          '<button type="button" class="btn-solid" data-action="openGroupFeed" data-conv="' + esc(conv) + '">' + ICONS.messages + '<span>查看消息</span></button>' +
          '<button type="button" class="btn-glass" data-action="openGroupMod" data-conv="' + esc(conv) + '">' + ICONS.persona + '<span>成员与禁言</span></button>' +
          (() => { const wl = groupWhitelistInfo(g.target); return '<button type="button" class="btn-glass" data-action="toggleWhitelist" data-target="' + esc(g.target) + '"><span>' + (wl.limited ? (wl.allowed ? '✓ 已允许' : '+ 允许回复') : '仅允许本群') + '</span></button>'; })() +
        '</div>' +
      '</div>';
    }).join('');
    return '<div class="card">' +
      '<div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.groups + '</div><div><div class="card-title">机器人加入的群聊 (' + gs.length + ')</div><div class="card-sub">本机已收到并入库的群聊 · 官方不提供主动拉群列表</div></div></div><span class="pill-badge ' + (meta.cls === 'good' ? 'good' : '') + '">' + esc(meta.text) + ' · ' + gs.length + ' 群</span></div>' +
      '<div class="search-bar"><input class="input-box" id="groupSearch" type="search" placeholder="搜索群名称 / Group_OpenID..." value="' + esc(state.groupQuery) + '"></div>' +
      '<div class="row-sub">官方接口只提供“在群内”的查询，不提供“机器人所在全部群”的列表。这里显示的是本机已经记录过的群；没有记录不等于机器人不在群里，也不代表历史完整。</div>' +
      '<div class="row-sub">允许群名单：' + (() => { const n = cfgCsv((state.cfg || {}).allowedGroups).length; return n ? n + ' 个群（只有勾选的群会回复）' : '未限制（全部群都会回复）'; })() + '</div>' +
      '</div>' +
      (gs.length ? cards : '<div class="card"><div class="empty"><b>还没有群聊记录</b>让群里有人 @ 机器人，或在手机 QQ 的群机器人设置里选“获取群内全部消息”，消息才会进入本机记录。</div></div>');
  }

  /* ------------------------------ groups: feed ------------------------------ */

  function parseConv(conv) {
    const p = String(conv || '').split(':');
    return { kind: p[0] || 'group', target: p.slice(1).join(':') || '' };
  }
  function openGroup(conv, sub) {
    const p = parseConv(conv);
    state.activeConv = conv;
    state.target = p.target;
    state.groupsSub = sub || 'feed';
    state.groupFilter = 'all';
    state.quote = null;
    state.sendText = '';
    state.pendingSend = null;
    state.selected.clear();
    state.members = [];
    state.membersNext = '';
    state.membersLoaded = false;
    state.membersError = '';
    state.membersLocalOnly = false;
    state.groupAnnounces = [];
    state.groupAnnouncesNext = '';
    state.groupAnnouncesError = '';
    state.groupInfo = null;
    state.groupState = null;
    state.groupInfoError = '';
    state.groupStateError = '';
    if (state.groupsSub === 'mod') loadGroupBase(true);
    else loadGroupBase(false);
    if (state.groupsSub === 'mod') { loadMembers(''); loadGroupAnnounces(''); }
    render();
    closeDrawer();
    const vp = $('#viewport'); if (vp) vp.scrollTop = 0;
  }
  function loadGroupBase(includeMembers) {
    const conv = state.activeConv;
    const target = state.target;
    if (!conv || !target) return;
    const infoRes = q('getGroupInfo', target) || {};
    state.groupInfo = infoRes.ok ? infoRes.data : null;
    state.groupInfoError = infoRes.ok ? '' : (infoRes.message || '群信息读取失败');
    if (state.groupInfo && state.groupInfo.group_name) {
      state.groupInfoMap[conv] = state.groupInfo;
      const c = (state.convs || []).find((x) => x.conversation === conv);
      if (c && !c.title) c.title = state.groupInfo.group_name;
    }
    const stateRes = q('getGroupBotState', target) || {};
    state.groupState = stateRes.ok ? stateRes.data : null;
    state.groupStateError = stateRes.ok ? '' : (stateRes.message || '群权限探测失败');
    if (state.groupState) state.groupStateMap[conv] = state.groupState;
    state.messages = q('getHistory', conv, 500) || [];
    state.msgSig = (state.messages || []).map((m) => m.id).join(',');
    if (includeMembers) {
      state.membersLoaded = state.membersLoaded;
    }
  }
  function loadMembers(cursor) {
    if (!state.target) return;
    state.membersLoading = true;
    const res = q('getGroupMembers', state.target, cursor || '') || {};
    const data = res.data || {};
    const list = Array.isArray(data.members) ? data.members : [];
    const localOnly = !!data.local_only;
    if (res.ok) {
      if (!cursor) {
        state.members = list;
        state.membersNext = data.next_cursor || '';
        state.selected.clear();
        state.membersLocalOnly = localOnly;
      } else {
        state.members = state.members.concat(list);
        state.membersNext = data.next_cursor || '';
        if (localOnly) state.membersLocalOnly = true;
      }
      state.membersError = '';
    } else {
      const raw = res.message || '读取成员失败';
      const noPerm = Number(res.code) === 11253 || /无接口访问权限/.test(raw);
      if (!cursor) {
        if (list.length && (localOnly || noPerm)) {
          // 官方名单读不到时后端会回退到本机聊天记录名册，不再当作错误展示。
          state.members = list;
          state.membersNext = data.next_cursor || '';
          state.selected.clear();
          state.membersLocalOnly = true;
          state.membersError = '';
        } else {
          state.members = [];
          state.membersNext = '';
          state.membersLocalOnly = false;
          state.membersError = noPerm
            ? '应用无接口访问权限（11253）：群成员列表仍在官方内邀接入中，不是你的配置问题；等开放/申请内邀后才能读取。当前可先看群信息、群公告和已收到的消息。'
            : raw;
        }
      } else if (noPerm) {
        state.membersError = '应用无接口访问权限（11253）：群成员列表仍在官方内邀接入中，不是你的配置问题。';
      }
    }
    state.membersLoaded = true;
    state.membersLoading = false;
  }
  function loadGroupAnnounces(cursor) {
    if (!state.target) return;
    const res = q('getGroupAnnounces', state.target, cursor || '', 10) || {};
    if (res.ok) {
      const data = res.data || {};
      const list = Array.isArray(data.announces) ? data.announces : [];
      if (!cursor) state.groupAnnounces = list;
      else state.groupAnnounces = state.groupAnnounces.concat(list);
      state.groupAnnouncesNext = data.next_cursor || '';
      state.groupAnnouncesError = '';
    } else {
      state.groupAnnouncesError = res.message || '读取群公告失败';
      if (!cursor) { state.groupAnnounces = []; state.groupAnnouncesNext = ''; }
    }
  }
  function renderGroupFeed() {
    const conv = state.activeConv;
    const target = state.target;
    if (!conv) return renderGroupsList();
    const info = state.groupInfo;
    const st = state.groupState;
    const role = roleOf(conv);
    const title = titleOf(conv);
    const total = state.messages.length;
    const ctxCnt = state.messages.filter((m) => !noCtx(m) && m.role !== 'system').length;
    const visible = state.messages.filter((m) => {
      if (state.groupFilter === 'bot') return isBot(m);
      if (state.groupFilter === 'member') return !isBot(m) && m.role !== 'system';
      if (state.groupFilter === 'mentioned') return msgHasBotMention(m);
      return true;
    });
    const messages = visible.length ? visible.map((m) => renderFeedMessage(m)).join('') :
      '<div class="feed-empty"><b>没有符合条件的消息</b><span>这里只显示本机已经收到并入库的 ' + total + ' 条消息中的匹配项。</span></div>';
    const quote = state.quote ? '<div class="quote-preview show"><span>引用：' + esc(clip(state.quote.sender + ' - ' + state.quote.text, 80)) + '</span><button type="button" class="btn-glass" data-action="clearQuote">取消</button></div>' : '';
    const active = state.status || {};
    const activeNote = '今日本地主动发送 ' + (active.activeSentToday == null ? '—' : active.activeSentToday) + ' 次 · 官方不提供剩余额度查询';
    const canSend = state.sendText.trim().length > 0;
    return '<div class="card">' +
      '<div class="card-head"><div class="head-left"><button type="button" class="btn-glass" data-action="backToGroups">←<span>返回</span></button><div><div class="card-title">' + esc(title) + (role ? ' <span class="pill-badge' + (isAdminState(st) ? ' solid' : '') + '">' + esc(role) + '</span>' : '') + '</div><div class="card-sub mono">群 OpenID: ' + esc(target) + (info && info.group_member_num ? ' · ' + info.group_member_num + ' 人' : '') + ' · 本机 ' + total + ' 条</div></div></div><span class="pill-badge solid">可入上下文 ' + ctxCnt + ' 条</span></div>' +
      '<div class="seg-track">' +
        '<button type="button" class="seg-btn' + (state.groupFilter === 'all' ? ' active' : '') + '" data-action="groupFilter" data-filter="all">全部</button>' +
        '<button type="button" class="seg-btn' + (state.groupFilter === 'bot' ? ' active' : '') + '" data-action="groupFilter" data-filter="bot">机器人/代发</button>' +
        '<button type="button" class="seg-btn' + (state.groupFilter === 'member' ? ' active' : '') + '" data-action="groupFilter" data-filter="member">群友发言</button>' +
        '<button type="button" class="seg-btn' + (state.groupFilter === 'mentioned' ? ' active' : '') + '" data-action="groupFilter" data-filter="mentioned">@机器人</button>' +
      '</div>' +
      '<div class="row-sub">本机每个会话最多保留 600 条，界面一次读出最多 500 条。官方接口不提供历史回查；没有收到的消息不会凭空出现。</div>' +
      '</div>' +
      '<div class="feed-shell" id="groupFeedBox" style="height:440px;flex-shrink:0">' + messages + '</div>' +
      '<div class="card" style="position:sticky;bottom:0">' +
        '<div class="card-head"><div class="card-title">以机器人身份代发消息</div><span class="pill-badge">被动回复优先</span></div>' +
        quote +
        '<div class="ctx-toggle-row">' +
          '<button type="button" class="ctx-opt' + (state.ctxMode === 'on' ? ' active' : '') + '" data-action="ctxMode" data-ctx="on">计入 AI 上下文 & 长期记忆</button>' +
          '<button type="button" class="ctx-opt' + (state.ctxMode === 'off' ? ' active' : '') + '" data-action="ctxMode" data-ctx="off">仅群内发送 · 不污染上下文</button>' +
        '</div>' +
        '<div class="row-sub">' + esc(activeNote) + '</div>' +
        (state.sendError ? '<div class="warn-box" style="margin-bottom:7px">上次发送失败：' + esc(state.sendError) + '</div>' : '') +
        (!(state.cfg || {}).hasAiApiKey && (state.cfg || {}).aiEnabled !== false ? '<div class="warn-box" style="margin-bottom:7px">未配置机器人 AI Key：群里 @ 机器人时只会记录，不会自动回复。到「设置与拟人」填 Key，或在设置里点“从 DeepSleep 读取 API Key”。</div>' : '') +
        '<div class="search-bar"><input class="input-box" id="proxyMsgInput" placeholder="输入代发内容...（官方文本上限 2000 字）" value="' + esc(state.sendText) + '"><button type="button" class="btn-solid" data-action="requestSend"' + (canSend ? '' : ' disabled') + '>发送</button></div>' +
        '<div class="media-quick">' +
          '<button type="button" class="btn-glass" data-action="openStickerPicker">表情</button>' +
          '<button type="button" class="btn-glass" data-action="openArkModal">Ark 卡片</button>' +
          '<button type="button" class="btn-glass" data-action="pickAudio">语音 / MP3</button>' +
        '</div>' +
      '</div>';
  }
  function renderFeedMessage(m) {
    const bot = isBot(m);
    const proxy = isProxy(m);
    const meta = msgMeta(m);
    const msgid = metaValue(meta, 'msgid');
    const classes = 'feed-msg' + (bot ? ' bot' : '') + (proxy ? ' proxy' : '');
    const ctx = noCtx(m);
    return '<div class="' + classes + '" data-msg-id="' + esc(m.id) + '">' +
      '<div class="feed-msg-head"><span class="sender-tag">' + esc(senderName(m)) + ' <span class="role-chip">' + (bot ? (proxy ? '人工代发' : 'BOT') : '群友') + '</span></span><span class="mono">' + esc(fmtClock(m.ts)) + '</span></div>' +
      '<div class="feed-msg-body">' + esc(m.content || '') + '</div>' +
      '<div class="feed-msg-meta">' +
        (ctx ? '<span class="ctx-chip excluded">未计入上下文</span>' : (bot ? '<span class="ctx-chip">已记录</span>' : '<span class="ctx-chip">本机记录</span>')) +
        '<div class="msg-quick-actions">' +
          '<button type="button" class="mini-act" data-action="quote" data-id="' + esc(m.id) + '">引用代发</button>' +
          (bot && msgid ? '<button type="button" class="mini-act" data-action="recall" data-id="' + esc(m.id) + '">撤回</button>' : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }
  function requestSend() {
    const input = $('#proxyMsgInput');
    const text = (input ? input.value : state.sendText).trim();
    state.sendText = text;
    if (!text) { toast('请输入代发内容'); return; }
    if (text.length > 2000) { toast('官方文本上限 2000 字，请分条发送'); return; }
    const full = text;
    let replyMsgId = '';
    let replyEventId = '';
    let replyMode = 'active';
    if (state.quote && state.quote.msgid) {
      replyMsgId = state.quote.msgid;
      replyMode = 'passive';
    } else {
      let latest = latestInboundPassive();
      if (!latest) {
        const native = q('latestPassive', state.activeConv) || {};
        if (native.ok && (native.msgId || native.eventId)) {
          latest = { msgid: native.msgId || '', eventid: native.eventId || '', ts: Number(native.at) || Date.now() };
        }
      }
      if (latest && Date.now() - latest.ts < 60 * 60 * 1000) {
        replyMsgId = latest.msgid || '';
        replyEventId = latest.eventid || '';
        replyMode = 'passive';
      }
    }
    state.pendingSend = {
      content: full, addToContext: state.ctxMode === 'on',
      quoteMsgId: state.quote && state.quote.msgid ? state.quote.msgid : '',
      quoteLabel: state.quote ? (state.quote.sender + '：' + state.quote.text) : '',
      replyMsgId: replyMsgId,
      replyEventId: replyEventId,
      replyMode: replyMode
    };
    showModal('确认以机器人身份发送',
      '<div class="modal-note">' + (replyMode === 'passive'
        ? '将优先作为被动回复发送到群聊，不占用主动消息额度。'
        : '当前没有可用的入站消息，只能按主动消息发送；官方有配额和权限限制，本机也会计入今日发送数。') + '请确认目标群和内容。</div>' +
      (pQuoteId(state.pendingSend.quoteMsgId) ? '<div class="modal-note">将引用：' + esc(pQuoteId(state.pendingSend.quoteMsgId)) + '</div>' : '') +
      '<div class="modal-quote">' + esc(full) + '</div>' +
      '<div class="modal-note">' + (state.ctxMode === 'on' ? '发送后会记入 AI 上下文与长期记忆。' : '仅发送到群里，不写入上下文。') + '</div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmSend">确认发送</button>');
  }
  function confirmSend() {
    const p = state.pendingSend;
    if (!p) return;
    state.busy = true;
    const base = {
      kind: 'group', targetId: state.target, content: p.content,
      addToContext: p.addToContext, quoteMsgId: p.quoteMsgId || '', eventId: p.replyEventId || ''
    };
    let res = q('sendMessage', JSON.stringify(Object.assign({}, base, {
      confirmActive: true,
      msgId: p.replyMsgId || ''
    }))) || {};
    // 只对“被动窗口过期/次数用完”这种明确失败重试主动发送，不重放结果不明的请求。
    if (!res.ok && p.replyMsgId && /被动回复.*(时效|次数)|超过官方时效|次数已用完/.test(String(res.message || ''))) {
      res = q('sendMessage', JSON.stringify(Object.assign({}, base, { confirmActive: true }))) || {};
    }
    state.busy = false;
    closeModal();
    if (res && res.ok) {
      state.sendText = '';
      state.quote = null;
      state.pendingSend = null;
      state.sendError = '';
      loadGroupBase(false);
      render();
      scrollFeedBottom();
      toast('已发送到群聊' + (p.addToContext ? '，并记入上下文' : '（未记入上下文）'));
    } else {
      state.sendError = (res && res.message) || '发送失败';
      render();
      toast(state.sendError);
    }
  }

  /* ------------------------------ 表情 / Ark / 本地 MP3 ------------------------------ */
  function groupTargetReady() {
    if (!state.activeConv || state.activeConv.indexOf('group:') !== 0 || !state.target) {
      toast('请先打开一个群聊，再发送媒体');
      return false;
    }
    return true;
  }
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('文件读取失败'));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
  }
  function openStickerPicker() {
    if (!groupTargetReady()) return;
    loadStickers();
    const list = state.stickers || [];
    const body = list.length
      ? '<div class="sticker-grid">' + list.map((st) =>
          '<button type="button" class="sticker-card" data-action="pickSendSticker" data-id="' + esc(st.id) + '" style="text-align:left">' +
            '<img src="' + esc(st.url) + '" alt="" loading="lazy"><div class="sticker-name">' + esc(st.name || '未命名') + '</div>' +
            '<div class="sticker-tags">' + esc(st.tags || '未标注') + '</div></button>'
        ).join('') + '</div>'
      : '<div class="empty"><b>表情库还是空的</b>去「表情包库」上传图片并打标签，再回来发到群里。</div>';
    showModal('选择表情发送', '<div class="modal-note">点击表情，会以机器人身份主动发送到当前群（占用主动消息频次）。</div>' + body,
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-glass" data-action="panel" data-panel="stickers">去表情库</button>');
  }
  function requestSendSticker(id) {
    if (!groupTargetReady()) return;
    const st = (state.stickers || []).find((x) => String(x.id) === String(id));
    if (!st) { toast('表情不存在'); return; }
    state.pendingStickerSend = { id: st.id, name: st.name };
    showModal('确认发送表情',
      '<div class="modal-note">主动发送表情到当前群。官方有频次/权限限制。</div>' +
      '<div style="display:flex;align-items:center;gap:10px"><img class="media-preview" style="max-width:120px" src="' + esc(st.url) + '" alt=""><div><div class="row-text">' + esc(st.name || '') + '</div><div class="row-sub">' + esc(st.tags || '未标注') + '</div></div></div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmSendSticker">确认发送</button>');
  }
  function confirmSendSticker() {
    const p = state.pendingStickerSend;
    if (!p) return;
    const res = q('sendSticker', JSON.stringify({
      kind: 'group', targetId: state.target, stickerId: p.id,
      confirmActive: true, addToContext: state.ctxMode === 'on'
    }));
    closeModal();
    if (res && res.ok) {
      state.pendingStickerSend = null;
      loadGroupBase(false); render(); scrollFeedBottom();
      toast('表情已发送到群里');
    } else toast((res && res.message) || '表情发送失败');
  }
  function openArkModal() {
    if (!groupTargetReady()) return;
    const example = JSON.stringify([
      { key: '#DESC#', value: 'DeepSleep 机器人' },
      { key: '#PROMPT#', value: '卡片标题' },
      { key: '#LIST#', obj: [{ obj_kv: [{ key: 'desc', value: '第一行说明' }] }] }
    ], null, 2);
    showModal('发送 Ark / XML 卡片',
      '<div class="modal-note">QQ 官方用 Ark 模板发送卡片（不是 HTML）。模板 23 适合链接+文本列表；24 适合文本+缩略图。填写模板 ID 与官方 KV 数组。</div>' +
      '<div class="field"><label>template_id</label><input id="arkTemplate" class="input-box" type="number" value="23"></div>' +
      '<div class="field"><label>KV JSON 数组（官方 ark.kv）</label><textarea id="arkKv" class="input-box textarea" rows="7" placeholder="[]">' + esc(example) + '</textarea></div>' +
      '<div class="ark-example">格式：{"template_id":23,"kv":[{"key":"#DESC#","value":"..."}]}。发送的是官方 Ark，不是伪造的腾讯卡片。</div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmSendArk">确认发送</button>');
  }
  function confirmSendArk() {
    if (!groupTargetReady()) return;
    const templateId = Number((($('#arkTemplate') || {}).value || '0').trim());
    let kv;
    try { kv = JSON.parse((($('#arkKv') || {}).value || '[]').trim()); } catch (_) { toast('KV 不是合法 JSON'); return; }
    if (!templateId || !Array.isArray(kv)) { toast('需要 template_id 和 KV 数组'); return; }
    const res = q('sendArk', JSON.stringify({
      kind: 'group', targetId: state.target, ark: { template_id: templateId, kv },
      confirmActive: true, addToContext: state.ctxMode === 'on'
    }));
    closeModal();
    if (res && res.ok) { loadGroupBase(false); render(); scrollFeedBottom(); toast('Ark 卡片已发送'); }
    else toast((res && res.message) || 'Ark 卡片发送失败');
  }
  function pickAudio() {
    if (!groupTargetReady()) return;
    const el = $('#audioFile'); if (el) { el.value = ''; el.click(); }
  }
  function handleAudioFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('本地语音直传需小于 5MB；更大文件请用公网 URL'); return; }
    fileToDataUrl(file).then((dataUrl) => {
      state.pendingAudio = { dataUrl, name: file.name || 'audio.mp3', size: file.size };
      showModal('确认发送语音 / MP3',
        '<div class="modal-note">官方富媒体上传会把 MP3 展示成语音条（支持 silk/mp3/wav/ogg）。本地直传上限 5MB。</div>' +
        '<div class="modal-quote">' + esc(state.pendingAudio.name) + ' · ' + Math.ceil((file.size || 0) / 1024) + ' KB</div>' +
        '<div class="modal-note">这是主动消息，会占用官方频次。</div>',
        '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmSendAudio">确认发送</button>');
    }).catch((e) => toast(e.message || '读取音频失败'));
  }
  function confirmSendAudio() {
    const p = state.pendingAudio;
    if (!p) return;
    const res = q('sendLocalMedia', JSON.stringify({
      kind: 'group', targetId: state.target, fileType: 3, fileName: p.name, dataUrl: p.dataUrl,
      confirmActive: true, addToContext: state.ctxMode === 'on'
    }));
    closeModal();
    if (res && res.ok) {
      state.pendingAudio = null;
      loadGroupBase(false); render(); scrollFeedBottom();
      toast('语音已发送（官方按 file_type=3 展示）');
    } else toast((res && res.message) || '语音发送失败');
  }

  function quoteMessage(id) {
    const m = state.messages.find((x) => String(x.id) === String(id));
    if (!m) return;
    state.quote = {
      sender: senderName(m),
      text: String(m.content || ''),
      msgid: metaValue(msgMeta(m), 'msgid') || '',
      ts: Number(m.ts) || 0
    };
    state.groupsSub = 'feed';
    render();
    const input = $('#proxyMsgInput'); if (input) input.focus();
  }
  function requestRecall(id) {
    const m = state.messages.find((x) => String(x.id) === String(id));
    if (!m) return;
    const msgid = metaValue(msgMeta(m), 'msgid');
    if (!msgid) { toast('这条消息没有可用的官方 message_id'); return; }
    showModal('撤回这条消息？',
      '<div class="modal-note">只对机器人自己发出的消息有效；官方各端撤回时效不同，失败会返回原因。</div>' +
      '<div class="modal-quote">' + esc(clip(m.content, 160)) + '</div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmRecall" data-id="' + esc(m.id) + '">确认撤回</button>');
  }
  function confirmRecall(id) {
    const m = state.messages.find((x) => String(x.id) === String(id));
    if (!m) return;
    const msgid = metaValue(msgMeta(m), 'msgid');
    closeModal();
    if (!msgid) { toast('缺少 message_id'); return; }
    const res = q('recallMessage', JSON.stringify({ kind: 'group', targetId: state.target, messageId: msgid })) || {};
    if (res.ok) { loadGroupBase(false); render(); toast('已撤回'); }
    else toast(res.message || '撤回失败');
  }

  /* ------------------------------ groups: moderation ------------------------------ */

  function atAllDayKey() {
    const d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function requestAtAll() {
    if (!isAdminState(state.groupState)) { toast('机器人不是群管理员，不能发送 @全体成员'); return; }
    let prev = '';
    try { prev = localStorage.getItem('dsc.qq.atAll.' + state.activeConv) || ''; } catch (_) {}
    if (prev === atAllDayKey()) { toast('官方限制每个群每天 1 次，本群今天已经发过'); return; }
    showModal('发送 @全体成员',
      '<div class="modal-note">以机器人身份向本群发送一条提醒，并 @ 全体成员。官方要求机器人是群管理员，且每个群每天只能发 1 次。确认时会写入本机当天记录。</div>' +
      '<div class="field"><label>提醒内容（发送时会自动加上 @全体成员）</label><input id="atAllText" class="input-box" value="请留意群内最新消息。" placeholder="例如：今晚 8 点群活动，别忘参加"></div>' +
      '<div class="modal-note">内容会作为文本消息发送；是否成功以官方返回为准，失败会显示原因。</div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmAtAll">确认发送</button>');
  }
  function confirmAtAll() {
    const el = $('#atAllText');
    const text = String(el && el.value || '').trim();
    if (!text) { toast('请输入提醒内容'); return; }
    if (text.length > 1900) { toast('内容太长，请控制在 1900 字以内'); return; }
    state.busy = true;
    const res = q('sendMessage', JSON.stringify({
      kind: 'group', targetId: state.target,
      content: '<qqbot-at-everyone /> ' + text,
      addToContext: false, confirmActive: true
    })) || {};
    state.busy = false;
    if (res.ok) {
      try { localStorage.setItem('dsc.qq.atAll.' + state.activeConv, atAllDayKey()); } catch (_) {}
      closeModal();
      loadGroupBase(false);
      render();
      toast('已发送 @全体成员');
    } else {
      toast(res.message || '发送 @全体成员失败');
    }
  }

  function memberIsLocal(m) {
    if (!m) return false;
    return !!(state.membersLocalOnly || m.local === true || m.local === 'true' || m.local === 1 || m.local_only === true || m.local_only === 1 || m.source === 'local' || m.from_local === true || m.from_local === 1);
  }
  function renderGroupMod() {
    const conv = state.activeConv;
    const target = state.target;
    if (!conv) return renderGroupsList();
    const membersLocalOnly = !!state.membersLocalOnly;
    const st = state.groupState;
    const admin = isAdminState(st);
    const role = roleOf(conv);
    const selectedCount = state.selected.size;
    const durationChips = [
      ['1 分钟', 60], ['10 分钟', 600], ['1 小时', 3600], ['12 小时', 43200],
      ['1 天', 86400], ['7 天', 604800], ['30 天', 2592000]
    ];
    const members = state.members.map((m) => {
      const id = m.member_openid || '';
      const isOwner = m.member_role === 'owner';
      const isMemberAdmin = m.member_role === 'admin';
      const bot = !!m.bot;
      const disabled = !admin || isOwner || isMemberAdmin || bot;
      const checked = state.selected.has(id);
      const local = memberIsLocal(m);
      return '<label class="member-row' + (disabled ? ' disabled' : '') + '">' +
        '<input type="checkbox" class="member-cb" data-member="' + esc(id) + '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
        '<div class="member-main"><div class="name">' + esc(m.username || id) + (isOwner ? ' <span class="pill-badge solid">群主</span>' : isMemberAdmin ? ' <span class="pill-badge">管理员</span>' : '') + (bot ? ' <span class="pill-badge">机器人</span>' : '') + (local ? ' <span class="pill-badge good local-badge">聊过</span>' : '') + '</div><div class="sub mono">' + esc(id) + '</div></div>' +
      '</label>';
    }).join('');
    const selectedRows = state.members.filter((m) => state.selected.has(m.member_openid || '')).map((m) => m.username || m.member_openid).join('、');
    const canManage = admin && selectedCount > 0;
    const announceRows = (state.groupAnnounces || []).map((a) => {
      const kind = a.type === 'instruction' ? '入群须知' : '群公告';
      const images = Array.isArray(a.images) && a.images.length ? ' · ' + a.images.length + ' 张图' : '';
      return '<div class="card" style="padding:9px">' +
        '<div class="row-text">' + esc(kind) + (a.pinned ? ' · 置顶' : '') + '</div>' +
        '<div class="row-sub">' + esc(clip(a.content || '', 260)) + '</div>' +
        '<div class="row-sub">' + esc(a.publisher_name || a.publisher_openid || '—') + ' · ' + esc(fmtTime(a.publish_time || '')) + esc(images) + '</div>' +
      '</div>';
    }).join('');
    return '<div class="card">' +
      '<div class="card-head"><div class="head-left"><button type="button" class="btn-glass" data-action="backToGroups">←<span>返回</span></button><div><div class="card-title">' + esc(titleOf(conv)) + ' · 成员与禁言</div><div class="card-sub mono">群 OpenID: ' + esc(target) + ' · 机器人权限：' + esc(admin ? (role || '管理员') : (role || '未知/只读')) + '</div></div></div><span class="pill-badge solid">已选 ' + selectedCount + ' 人</span></div>' +
      (admin ? '' : '<div class="warn-box">没有读到管理员权限（' + esc(state.groupStateError || '可能机器人不是群管理员，或应用无权读取群状态') + '）。以下写操作会由官方接口再次校验，当前界面先禁用。</div>') +
      '<div class="row-sub" style="margin-bottom:5px">禁言时长（单独或批量勾选成员）</div>' +
      '<div class="duration-grid">' + durationChips.map(([label, sec]) => '<button type="button" class="dur-chip' + (state.duration === sec ? ' active' : '') + '" data-action="duration" data-sec="' + sec + '">' + label + '</button>').join('') + '</div>' +
      '<div class="search-bar"><input class="input-box" id="customDurInput" type="number" min="1" max="43200" placeholder="自定义分钟，如 45"><button type="button" class="btn-glass" data-action="customDuration">设定</button></div>' +
      '<div class="row-sub">官方 QQ 群禁言最长 30 天；禁言同时批量撤回和禁言提示消息暂不支持。审计会自动写入本机。</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px">' +
        '<button type="button" class="btn-solid" data-action="manage" data-op="mute"' + (canManage ? '' : ' disabled') + '>禁言选中</button>' +
        '<button type="button" class="btn-glass" data-action="manage" data-op="unmute"' + (canManage ? '' : ' disabled') + '>解除禁言</button>' +
        '<button type="button" class="btn-glass" data-action="manage" data-op="kick"' + (canManage ? '' : ' disabled') + '>踢出选中</button>' +
      '</div>' +
      (selectedRows ? '<div class="row-sub">当前选择：' + esc(clip(selectedRows, 120)) + '</div>' : '') +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">群成员列表' + (membersLocalOnly ? ' <span class="pill-badge">来自聊天记录</span>' : '') + '</div><button type="button" class="btn-glass" data-action="selectAllMembers">全选 / 反选可选</button></div>' +
        (membersLocalOnly && state.members.length ? '<div class="info-box">官方接口未开放，以下是聊过天的成员；带“聊过”徽章的账号来自本机聊天记录，不代表完整群成员。</div>' : '') +
        (!membersLocalOnly && state.membersError ? '<div class="warn-box">' + esc(state.membersError) + '</div>' : '') +
        (state.members.length ? members : (membersLocalOnly
          ? '<div class="empty"><b>还没有聊过天的成员</b>官方接口未开放群成员名单；等群里有人聊过天，本机会把 TA 记进名册并显示在这里。</div>'
          : '<div class="empty"><b>没有读取到成员</b>需要机器人是群管理员，且应用有群成员读取权限；官方未开放时会改为显示本机聊天记录里聊过天的成员。</div>')) +
        (state.membersNext ? '<button type="button" class="btn-glass" data-action="moreMembers">加载更多成员</button>' : '') +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">群公告 / @全体成员</div><span class="pill-badge">官方群接口</span></div>' +
        '<div class="row-sub">群公告：官方目前只提供查询，不支持发布或删除；下面是当前群公告列表。</div>' +
        (state.groupAnnouncesError ? '<div class="warn-box">' + esc(state.groupAnnouncesError) + '</div>' : '') +
        (announceRows || '<div class="empty"><b>没有读取到群公告</b>可能群内没有公告，或当前应用没有群公告读取权限。</div>') +
        (state.groupAnnouncesNext ? '<button type="button" class="btn-glass" data-action="loadAnnounces">加载更多群公告</button>' : '') +
        '<div class="row-sub" style="margin-top:9px">@全体成员：官方要求机器人是该群管理员，且每个群每天只能发送 1 次。发送前会再确认。</div>' +
        '<button type="button" class="btn-solid" data-action="atAll"' + (admin ? '' : ' disabled') + '>发送 @全体成员</button>' +
        (admin ? '' : '<div class="row-sub">机器人不是群管理员，无法发送 @全体成员。</div>') +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">其他群管理功能</div><span class="pill-badge">支持范围</span></div>' +
        '<div class="row-sub">下面是当前客户端可以执行的群管理操作：</div>' +
        '<div class="cap-line"><span class="pill-badge good">已接通</span><span>成员禁言/解除、踢人（需管理员权限与群主授权）</span></div>' +
        '<div class="cap-line"><span class="pill-badge warn">内邀能力</span><span>群成员列表/成员信息：官方仍在“内邀接入中”，返回 11253 表示应用无接口权限</span></div>' +
        '<div class="cap-line"><span class="pill-badge bad">官方未开放</span><span>QQ 群全员禁言、设置群管理员、发布/删除群公告、群待办</span></div>' +
        '<div class="cap-line"><span class="pill-badge bad">客户端未接入</span><span>批量撤回、群头衔、关键词自动撤回</span></div>' +
      '</div>';
  }
  function showManageModal(action) {
    if (!isAdminState(state.groupState)) { toast('机器人不是群管理员，不能执行该操作'); return; }
    if (!state.selected.size) { toast('请先勾选要操作的成员'); return; }
    const names = state.members.filter((m) => state.selected.has(m.member_openid || '')).map((m) => m.username || m.member_openid).join('、');
    const label = action === 'mute' ? '禁言' : action === 'unmute' ? '解除禁言' : '移出群聊';
    const seconds = action === 'mute' ? state.duration : 0;
    let def = '';
    try { def = localStorage.getItem('dsc.qq.operator') || ''; } catch (_) {}
    const c = state.cfg || {};
    def = def || String(c.ownerOpenids || '').split(/[\s,，]+/).filter(Boolean)[0] || String(c.adminOpenids || '').split(/[\s,，]+/).filter(Boolean)[0] || '';
    state.pendingManage = { action, seconds };
    showModal(label + '确认',
      '<div class="modal-note">官方写操作 · 目标群：<span class="mono">' + esc(state.target) + '</span><br>成员：' + esc(clip(names, 160)) + (action === 'mute' ? '<br>时长：' + Math.round(seconds / 60) + ' 分钟' : '') + '</div>' +
      '<div class="field"><label>管理员 OpenID（必须在本地主人/管理员白名单）</label><input id="mgOperator" class="input-box" value="' + esc(def) + '" placeholder="owner / admin OpenID"></div>' +
      '<div class="field"><label>二次确认（输入 CONFIRM）</label><input id="mgConfirm" class="input-box" autocomplete="off" placeholder="CONFIRM"></div>' +
      '<div class="modal-note">白名单在“设置与拟人 → 白名单与群管安全”里配置。操作结果会写入本机审计；权限不足时官方会返回错误。</div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmManage">确认执行</button>');
  }
  function confirmManage() {
    const p = state.pendingManage;
    if (!p) return;
    const op = (($('#mgOperator') || {}).value || '').trim();
    const confirmText = (($('#mgConfirm') || {}).value || '').trim();
    if (!op) { toast('请填写管理员 OpenID'); return; }
    if (confirmText !== 'CONFIRM') { toast('请输入 CONFIRM 完成二次确认'); return; }
    try { localStorage.setItem('dsc.qq.operator', op); } catch (_) {}
    const ids = Array.from(state.selected);
    let ok = 0; let fail = 0; let lastMsg = '';
    closeModal();
    state.busy = true;
    ids.forEach((member) => {
      const res = q('manage', JSON.stringify({
        scope: 'group', targetId: state.target, action: p.action,
        memberOpenid: member, seconds: p.seconds || 0,
        operatorOpenid: op, confirm: true, confirmText: 'CONFIRM'
      })) || {};
      if (res.ok) ok++; else { fail++; lastMsg = res.message || lastMsg; }
    });
    state.busy = false;
    state.pendingManage = null;
    if (ok) toast('官方接口成功 ' + ok + ' 个' + (fail ? '，失败 ' + fail + ' 个' : ''));
    else toast(lastMsg || '操作失败');
    state.selected.clear();
    loadGroupBase(true);
    loadMembers('');
    render();
  }
  function setDuration(sec) {
    const n = Number(sec) || 600;
    state.duration = Math.max(60, Math.min(30 * 24 * 3600, n));
    render();
  }

  /* ------------------------------ settings ------------------------------ */

  function accItem(title, desc, body, open, keywords) {
    return '<div class="card acc-item' + (open ? ' open' : '') + '" data-keywords="' + esc(keywords || '') + '">' +
      '<div class="acc-header" data-action="toggleAcc"><div class="acc-title-wrap"><div class="icon-tile">' + ICONS.settings + '</div><div><div class="acc-title">' + esc(title) + '</div><div class="acc-desc">' + esc(desc) + '</div></div></div>' +
      '<svg class="acc-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg></div>' +
      '<div class="acc-body">' + body + '</div></div>';
  }
  function sw(id, on) {
    return '<label class="switch' + (on ? ' on' : '') + '"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="switch-dot"></span></label>';
  }
  function rowSwitch(title, sub, id, on) {
    return '<div class="row"><div><div class="row-text">' + esc(title) + '</div><div class="row-sub">' + esc(sub) + '</div></div><div class="set-control">' + sw(id, on) + '</div></div>';
  }
  function inputRow(title, sub, id, value, type, placeholder) {
    return '<div class="row"><div><div class="row-text">' + esc(title) + '</div><div class="row-sub">' + esc(sub) + '</div></div><div class="set-control"><input id="' + id + '" class="input-box ' + (type === 'textarea' ? 'textarea' : '') + '" type="' + (type || 'text') + '" value="' + esc(value == null ? '' : value) + '" placeholder="' + esc(placeholder || '') + '"></div></div>';
  }
  function digestCountRow(value) {
    return '<div class="row digest-row"><div><div class="row-text">每多少条消息汇总一次</div><div class="row-sub">非 @ 群消息攒到该条数就合并成一次交给 AI（1–500 条）；未攒够时后端按自己的定时窗口结算。</div></div><div class="set-control"><input id="cfgDigestMax" class="input-box digest-num" type="number" min="1" max="500" value="' + esc(value) + '"><span class="digest-unit">条</span></div></div>';
  }
  function renderSettings() {
    const c = state.cfg || {};
    const meta = statusMeta();
    const acc = !!c.hasAppSecret;
    return '<div class="card">' +
      '<div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.settings + '</div><div><div class="card-title">QQ 机器人设置</div><div class="card-sub">保存后热同步 · 只渲染后端真的有字段的设置</div></div></div><span class="pill-badge ' + meta.cls + '">' + esc(meta.text) + '</span></div>' +
      '<div class="search-bar"><input class="input-box" id="settingSearch" type="search" placeholder="搜索设置项（名称 / 说明 / 键名）..." value="' + esc(state.settingsQuery) + '"></div>' +
      '<div class="seg-track"><button type="button" class="seg-btn" data-action="expandSettings">展开全部</button><button type="button" class="seg-btn" data-action="collapseSettings">收起全部</button></div>' +
      '<div class="row-sub">下列配置保存后会立即生效。</div>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="saveSettings" style="flex:1">保存设置并热同步</button></div>' +
      '</div>' +
      accItem('连接与主要开关', '自动回复、AI、三类会话、触发模式', 
        rowSwitch('自动回复总开关', '关闭后只记录事件，不自动回复', 'cfgReplyEnabled', c.replyEnabled !== false) +
        rowSwitch('AI 对话', '使用本机配置的 OpenAI 兼容模型', 'cfgAiEnabled', c.aiEnabled !== false) +
        rowSwitch('单聊回复', 'QQ 单聊消息', 'cfgC2cEnabled', c.c2cEnabled !== false) +
        rowSwitch('群聊回复', 'QQ 群消息', 'cfgGroupEnabled', c.groupEnabled !== false) +
        rowSwitch('频道回复', '频道 @ 与频道消息', 'cfgChannelEnabled', c.channelEnabled !== false) +
        rowSwitch('开机自启', '开机后恢复官方机器人前台服务', 'cfgAutoStart', !!c.autoStart) +
        '<div class="row"><div><div class="row-text">群消息触发模式</div><div class="row-sub">AI 判断是否开口；需要机器人有主动消息权限；没权限时不会在群里发，只把消息记进上下文，等 @ 时再读上下文回复。</div></div><div class="set-control"><select id="cfgGroupMode" class="input-box"><option value="mention"' + (c.groupMode === 'mention' ? ' selected' : '') + '>只响应 @ / 前缀</option><option value="smart"' + (c.groupMode === 'mention' ? '' : ' selected') + '>智能插话</option></select></div></div>' +
        inputRow('全局触发前缀', '留空表示不限制', 'cfgTriggerPrefix', c.triggerPrefix || '', 'text', '例如 /') +
        inputRow('机器人显示名', '本机覆盖；留空跟随官方，QQ 官方昵称仍需到开放平台改', 'cfgProfileName', c.profileName || '', 'text', '留空跟随官方'),
        true, '连接 主要开关 自动回复 单聊 群聊 频道 开机自启 触发模式 前缀 名称') +
      accItem('回复节奏与模型', '随机延迟、上下文长度、模型参数',
        rowSwitch('延迟聚合（防连发刷屏）', '消息先攒窗口，沉默或攒够条数后只综合回一次', 'cfgBatchEnabled', c.batchEnabled !== false) +
        inputRow('聚合等待（毫秒）', '0–15000，最后一条后等多久再回', 'cfgBatchSilence', c.batchSilenceMs == null ? 3000 : c.batchSilenceMs, 'number') +
        inputRow('聚合最大条数', '1–50，攒够立即回', 'cfgBatchMax', c.batchMaxMsgs == null ? 10 : c.batchMaxMsgs, 'number') +
        rowSwitch('消息汇总', '非 @ 群消息每 N 条合并；有主动消息权限时 AI 回复，没权限时只把汇总写进上下文等 @；图片链接/路径会一起交给 AI。', 'cfgDigestEnabled', c.digestEnabled === true) +
        digestCountRow(c.digestMaxMsgs == null ? 10 : c.digestMaxMsgs) +
        inputRow('随机延迟（毫秒）', '0–5000，模拟打字停顿', 'cfgDelay', c.randomDelayMs == null ? 500 : c.randomDelayMs, 'number') +
        inputRow('同会话最短间隔（毫秒）', '0–60000，防止连续刷屏', 'cfgMinInterval', c.minReplyIntervalMs == null ? 2000 : c.minReplyIntervalMs, 'number') +
        inputRow('上下文消息数', '2–60 条历史消息', 'cfgContext', c.contextLimit || 20, 'number') +
        inputRow('单条最大字符', '200–2000，超出会分片', 'cfgMaxChars', c.maxReplyChars || 1800, 'number') +
        inputRow('Temperature', '0–1.5', 'cfgTemp', c.temperature == null ? 0.85 : c.temperature, 'number') +
        inputRow('模型 Base URL', 'OpenAI 兼容端点', 'cfgAiBase', c.aiBaseUrl || 'https://api.deepseek.com', 'text') +
        inputRow('模型 ID', 'DeepSeek V4.1 Flash（API 模型 ID：deepseek-flash）', 'cfgAiModel', c.aiModel || 'deepseek-flash', 'text', 'deepseek-flash') +
        '<div class="row-sub">推理：已关闭（不思考）；该参数只发给 DeepSeek 官方模型 / 端点，兼容端点不会带。</div>' +
        inputRow('识图模型 ID', '留空沿用对话模型；需支持图片输入', 'cfgVisionModel', c.visionModel || '', 'text') +
        '<div class="row"><div><div class="row-text">AI API Key</div><div class="row-sub">' + (c.hasAiApiKey ? '已加密保存；留空保持不变' : '尚未保存') + '</div></div><div class="set-control"><input id="cfgAiKey" class="input-box" type="password" autocomplete="off" placeholder="' + (c.hasAiApiKey ? '已保存' : 'sk-…') + '"></div></div>' +
        '<div class="btn-row"><button type="button" class="btn-glass" data-action="importDeepSleepKey">从 DeepSleep 读取 API Key</button><span class="row-sub">同一 App 内同源 localStorage；读不到就手动填</span></div>' +
        '<div class="row-sub">要在未 @ 时也能插话 / 汇总回复：手机 QQ → 进入群 → 点机器人头像 → 设置 → 机器人可获取的群聊消息范围 → 选“获取群内全部消息”，改完重连一次机器人（默认只推送 @ 机器人的事件）。同时需要群开启“允许主动消息”；没有主动权限时机器人不会在群里发，只会把消息记进上下文，等 @ 时再读上下文回复。</div>',
        true, '回复节奏 延迟 最短间隔 上下文 最大字符 Temperature 模型 Base URL 模型 ID AI Key 消息汇总 digest 每多少条汇总一次') +
      accItem('表情包', '自动收藏群友的图 · 让 AI 按概率发表情包',
        rowSwitch('自动收藏表情包', '群友发图时，AI 先看内容再决定是否收藏；收藏后自动生成名称、标签和注释，相同图片不会重复入库。', 'cfgAutoStickerSave', c.autoStickerSave !== false) +
        inputRow('发表情包概率（%）', '0=不发，100=每轮都允许；AI 仍会按语境自己决定，不会硬刷表情。需要图库里有图。', 'cfgStickerSendProb', c.stickerSendProbability == null ? 30 : c.stickerSendProbability, 'number') +
        '<div class="row-sub">自动收藏只处理群友发来的图片/动图，免费节点不能看图因此不会自动收藏；发表情包用本机图库，支持图片/动图，单张不超过 5MB。</div>' +
        '<div class="btn-row"><button type="button" class="btn-glass" data-action="panel" data-panel="stickers">打开表情包库</button></div>',
        true, '表情包 sticker 自动收藏 发表情 概率 tags note') +
      accItem('系统人设 Prompt', '全局主性格；按会话覆写在人格记忆里',
        '<textarea id="cfgPersona" class="input-box textarea" rows="6" placeholder="描述机器人的性格、说话方式与边界…">' + esc(c.persona || '') + '</textarea>' +
        '<div class="row-sub">当前 ' + String(c.persona || '').length + ' 字符 · 上限约 6000 字符</div>' +
        '<div class="btn-row"><button type="button" class="btn-glass" data-action="pickPersonaTxt">上传 TXT 并注入人设</button><span class="row-sub">读取全文，自动更新并保存</span></div>',
        true, '人设 persona 性格 提示词 Prompt 机器人名称') +
      accItem('白名单与群管安全', '本地过滤 + 管理员白名单；群管写操作仍需二次确认',
        inputRow('允许的 QQ 群 OpenID', '留空不限制，逗号分隔', 'cfgAllowedGroups', c.allowedGroups || '', 'text') +
        inputRow('允许的频道 OpenID', '留空不限制，逗号分隔', 'cfgAllowedChannels', c.allowedChannels || '', 'text') +
        inputRow('允许的用户 OpenID', '留空不限制，逗号分隔', 'cfgAllowedUsers', c.allowedUsers || '', 'text') +
        inputRow('主人 OpenID', '群管/管理员级操作白名单', 'cfgOwners', c.ownerOpenids || '', 'text') +
        inputRow('管理员 OpenID', '群管操作白名单', 'cfgAdmins', c.adminOpenids || '', 'text'),
        false, '白名单 群管 管理员 主人 openid 安全 群号 频道 用户') +
      '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.connect + '</div><div><div class="card-title">AppID / AppSecret</div><div class="card-sub">密钥只保存在 Android Keystore，不进入本页日志与导出</div></div></div><button type="button" class="btn-glass" data-action="panel" data-panel="connect">接入运维</button></div>' +
        '<div class="row"><div><div class="row-text">AppID</div><div class="row-sub">' + (c.appId ? esc(c.appId) : '未填写') + '</div></div><div class="set-control"><input id="cfgAppId" class="input-box" inputmode="numeric" value="' + esc(c.appId || '') + '" placeholder="1020…"></div></div>' +
        '<div class="row"><div><div class="row-text">AppSecret</div><div class="row-sub">' + (acc ? '已保存；留空保持不变' : '未保存') + '</div></div><div class="set-control"><input id="cfgAppSecret" class="input-box" type="password" autocomplete="off" placeholder="' + (acc ? '已保存' : 'ClientSecret') + '"></div></div>' +
        '<div class="row"><div><div class="row-text">运行环境</div><div class="row-sub">建议先在沙箱测试</div></div><div class="set-control"><select id="cfgEnv" class="input-box"><option value="sandbox"' + ((c.env || 'sandbox') === 'sandbox' ? ' selected' : '') + '>沙箱</option><option value="production"' + (c.env === 'production' ? ' selected' : '') + '>正式</option></select></div></div>' +
      '</div>';
  }
  function saveSettings() {
    const val = (id, d) => { const el = document.getElementById(id); if (!el) return undefined; return el.value !== '' ? el.value : d; };
    const txt = (id) => { const el = document.getElementById(id); return el ? el.value : undefined; };
    const chk = (id) => { const el = document.getElementById(id); return el ? !!el.checked : undefined; };
    const partial = {};
    const nums = [['cfgContext', 'contextLimit', 2, 60], ['cfgMaxChars', 'maxReplyChars', 200, 2000], ['cfgDelay', 'randomDelayMs', 0, 5000], ['cfgMinInterval', 'minReplyIntervalMs', 0, 60000], ['cfgBatchSilence', 'batchSilenceMs', 0, 15000], ['cfgBatchMax', 'batchMaxMsgs', 1, 50], ['cfgDigestMax', 'digestMaxMsgs', 1, 500], ['cfgStickerSendProb', 'stickerSendProbability', 0, 100]];
    nums.forEach(([id, key, min, max]) => { const v = val(id); if (v !== undefined) partial[key] = Math.max(min, Math.min(max, Number(v))); });
    const temp = val('cfgTemp'); if (temp !== undefined) partial.temperature = Math.max(0, Math.min(1.5, Number(temp)));
    [['cfgAppId', 'appId'], ['cfgEnv', 'env'], ['cfgGroupMode', 'groupMode'], ['cfgTriggerPrefix', 'triggerPrefix'], ['cfgAllowedGroups', 'allowedGroups'], ['cfgAllowedChannels', 'allowedChannels'], ['cfgAllowedUsers', 'allowedUsers'], ['cfgOwners', 'ownerOpenids'], ['cfgAdmins', 'adminOpenids'], ['cfgAiBase', 'aiBaseUrl'], ['cfgAiModel', 'aiModel'], ['cfgVisionModel', 'visionModel'], ['cfgPersona', 'persona'], ['cfgProfileName', 'profileName']].forEach(([id, key]) => { const v = txt(id); if (v !== undefined) partial[key] = v; });
    [['cfgReplyEnabled', 'replyEnabled'], ['cfgAiEnabled', 'aiEnabled'], ['cfgC2cEnabled', 'c2cEnabled'], ['cfgGroupEnabled', 'groupEnabled'], ['cfgChannelEnabled', 'channelEnabled'], ['cfgAutoStart', 'autoStart'], ['cfgBatchEnabled', 'batchEnabled'], ['cfgDigestEnabled', 'digestEnabled'], ['cfgAutoStickerSave', 'autoStickerSave']].forEach(([id, key]) => { const v = chk(id); if (v !== undefined) partial[key] = v; });
    const secret = val('cfgAppSecret'); if (secret && String(secret).trim()) partial.appSecret = String(secret).trim();
    const aiKey = val('cfgAiKey'); if (aiKey && String(aiKey).trim()) partial.aiApiKey = String(aiKey).trim();
    const res = q('saveConfig', JSON.stringify(partial));
    if (res && res.ok) {
      state.cfg = res.config || q('getConfig') || state.cfg;
      state.token = q('tokenStatus') || state.token;
      state.status = q('status') || state.status;
      toast('设置已保存并热同步');
      render();
    } else toast((res && res.message) || '保存失败');
  }
  function filterSettings(value) {
    const v = String(value || '').trim().toLowerCase();
    $$('#panel-settings .acc-item').forEach((el) => {
      const hay = ((el.dataset.keywords || '') + ' ' + el.textContent).toLowerCase();
      el.style.display = !v || hay.indexOf(v) >= 0 ? '' : 'none';
    });
  }

  /* ------------------------------ honest empty pages ------------------------------ */

  function renderStickers() {
    const list = state.stickers || [];
    const cards = list.length ? '<div class="sticker-grid">' + list.map((st) =>
      '<div class="sticker-card" data-keywords="' + esc((st.name || '') + ' ' + (st.tags || '') + ' ' + (st.note || '')) + '">' +
        '<img src="' + esc(st.url) + '" alt="" loading="lazy">' +
        '<div class="sticker-name">' + esc(st.name || '未命名') + '</div>' +
        '<div class="sticker-tags">' + esc(st.tags || '未标注') + '</div>' +
        '<div class="sticker-note">' + esc(st.note || '') + '</div>' +
        '<div class="sticker-meta">' + Math.ceil((st.size || 0) / 1024) + ' KB</div>' +
        '<div class="sticker-actions">' +
          '<button type="button" class="btn-solid" data-action="sendStickerFromLib" data-id="' + esc(st.id) + '">发送</button>' +
          '<button type="button" class="btn-glass" data-action="editSticker" data-id="' + esc(st.id) + '">编辑</button>' +
          '<button type="button" class="btn-glass" data-action="deleteSticker" data-id="' + esc(st.id) + '">删除</button>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>' : '<div class="empty"><b>还没有表情</b>上传一张图，写标签和注释，就能在群聊里作为机器人表情发送。</div>';
    return '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.stickers + '</div><div><div class="card-title">表情包图库</div><div class="card-sub">本机上传 · 标签/注释 · 官方 file_data 直传</div></div></div><span class="pill-badge">' + list.length + ' 张</span></div>' +
      '<div class="search-bar"><input class="input-box" id="stickerSearch" type="search" placeholder="搜索名称 / 标签 / 注释..." value="' + esc(state.stickerQuery) + '"><button type="button" class="btn-solid" data-action="pickStickerUpload">上传</button></div>' +
      '<div class="row-sub">图片只保存在 App 私有目录；发送时走 QQ 官方 files 接口（file_type=1，5MB 内二进制直传）。标签和注释只在本机，不会同步到 QQ 官方表情商城。</div>' +
      (list.length ? cards : '') +
    '</div>';
  }
  function pickStickerUpload() {
    const el = $('#stickerFile'); if (el) { el.value = ''; el.click(); }
  }
  function handleStickerFile(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('表情图片需小于 5MB'); return; }
    fileToDataUrl(file).then((dataUrl) => {
      state.pendingSticker = { dataUrl, name: file.name.replace(/\.[^.]+$/, '') || '表情', size: file.size };
      showModal('上传表情并标注',
        '<div class="field"><label>名称</label><input id="stName" class="input-box" value="' + esc(state.pendingSticker.name) + '" maxlength="80"></div>' +
        '<div class="field"><label>标签（逗号分隔）</label><input id="stTags" class="input-box" placeholder="开心,赞同,元气" maxlength="600"></div>' +
        '<div class="field"><label>注释 / 适用场景</label><textarea id="stNote" class="input-box textarea" rows="3" placeholder="例如：适合回复“收到”“没问题”..."></textarea></div>' +
        '<div class="modal-note">只保存到本机表情库；不会上传到腾讯或同步给其他设备。</div>',
        '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmStickerUpload">保存到图库</button>');
    }).catch((e) => toast(e.message || '读取图片失败'));
  }
  function confirmStickerUpload() {
    const p = state.pendingSticker;
    if (!p) return;
    const res = q('saveSticker', JSON.stringify({
      name: (($('#stName') || {}).value || p.name).trim(),
      dataUrl: p.dataUrl,
      tags: (($('#stTags') || {}).value || '').trim(),
      note: (($('#stNote') || {}).value || '').trim()
    })) || {};
    closeModal();
    if (res.ok) {
      state.pendingSticker = null;
      loadStickers(); render();
      toast('表情已保存到本机图库');
    } else toast(res.message || '保存表情失败');
  }
  function editSticker(id) {
    const st = (state.stickers || []).find((x) => String(x.id) === String(id));
    if (!st) { toast('表情不存在'); return; }
    showModal('编辑表情标签',
      '<img class="media-preview" src="' + esc(st.url) + '" alt="">' +
      '<div class="field"><label>名称</label><input id="edStName" class="input-box" value="' + esc(st.name || '') + '" maxlength="80"></div>' +
      '<div class="field"><label>标签</label><input id="edStTags" class="input-box" value="' + esc(st.tags || '') + '" maxlength="600"></div>' +
      '<div class="field"><label>注释</label><textarea id="edStNote" class="input-box textarea" rows="3">' + esc(st.note || '') + '</textarea></div>',
      '<button type="button" class="btn-glass" data-action="closeModal">取消</button><button type="button" class="btn-solid" data-action="confirmEditSticker" data-id="' + esc(id) + '">保存标签</button>');
  }
  function confirmEditSticker(id) {
    const res = q('updateSticker', JSON.stringify({
      id: Number(id),
      name: (($('#edStName') || {}).value || '').trim(),
      tags: (($('#edStTags') || {}).value || '').trim(),
      note: (($('#edStNote') || {}).value || '').trim()
    })) || {};
    closeModal();
    if (res.ok) { loadStickers(); render(); toast('标签/注释已更新'); }
    else toast(res.message || '保存失败');
  }
  function deleteSticker(id) {
    try { if (!window.confirm('删除这个表情？只删除本机图库，不影响群里已经发出去的消息。')) return; } catch (_) {}
    const res = q('deleteSticker', Number(id)) || {};
    if (res.ok) { loadStickers(); render(); toast('已删除'); }
    else toast(res.message || '删除失败');
  }
  function sendStickerFromLib(id) {
    const st = (state.stickers || []).find((x) => String(x.id) === String(id));
    if (!st) { toast('表情不存在'); return; }
    if (!groupTargetReady()) return;
    requestSendSticker(id);
  }

  function renderTimers() {
    return '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.timers + '</div><div><div class="card-title">定时唤醒与主动提醒</div><div class="card-sub">当前客户端没有本地定时调度服务</div></div></div><span class="pill-badge">0 活跃</span></div>' +
      '<div class="empty"><b>还没有定时任务</b>当前版本暂不支持后台定时任务，所以这里没有可管理的任务。<br><br>主动消息可以在群聊代发里手动测试，但需要官方配额与权限。</div>' +
      '<div class="btn-row"><button type="button" class="btn-glass" data-action="panel" data-panel="groups">去群聊</button><button type="button" class="btn-glass" data-action="panel" data-panel="connect">检查连接</button></div>' +
    '</div>';
  }
  function renderAccounts() {
    const c = state.cfg || {};
    const meta = statusMeta();
    const token = state.token || {};
    return '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.accounts + '</div><div><div class="card-title">机器人账号</div><div class="card-sub">当前是单账号官方模式；一个 AppID 一个实例</div></div></div><span class="pill-badge ' + meta.cls + '">' + esc(meta.text) + '</span></div>' +
      '<div class="row"><div><div class="row-text">' + esc(botName()) + '</div><div class="row-sub mono">' + (c.appId ? 'AppID ' + esc(c.appId) : '等待填写 AppID') + ' · ' + (c.env === 'production' ? '正式环境' : '沙箱环境') + '</div></div><span class="pill-badge ' + meta.cls + '">' + esc(meta.text) + '</span></div>' +
      '<div class="row"><div><div class="row-text">自动回复</div><div class="row-sub">成功连上网关后才会处理事件</div></div><span class="pill-badge ' + (c.replyEnabled !== false ? 'good' : 'bad') + '">' + (c.replyEnabled !== false ? '已开启' : '已关闭') + '</span></div>' +
      '<div class="row"><div><div class="row-text">AI 模型</div><div class="row-sub">' + esc(modelDisplay(c.aiModel)) + ' · ' + (c.hasAiApiKey ? 'Key 已保存' : '未保存 Key') + '</div></div><span class="pill-badge ' + (c.aiEnabled !== false ? 'good' : 'bad') + '">' + (c.aiEnabled !== false ? '已开启' : '已关闭') + '</span></div>' +
      '<div class="row"><div><div class="row-text">Token 缓存</div><div class="row-sub">' + (token.cached ? '剩余约 ' + Math.ceil((token.remainingSec || 0) / 60) + ' 分钟' : '尚未获取') + '</div></div><span class="pill-badge">' + (token.cached ? '已缓存' : '无缓存') + '</span></div>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="start">启动机器人</button><button type="button" class="btn-glass" data-action="reconnect">重连网关</button><button type="button" class="btn-glass" data-action="stop">停止</button><button type="button" class="btn-glass" data-action="panel" data-panel="connect">编辑连接</button></div>' +
      '</div>';
  }
  function escapeRegex(v) {
    return String(v || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  function commandRule(data, id) {
    const command = String(data.command || '').trim();
    const name = String(data.name || '').trim() || command;
    return {
      id: id || ('cmd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6)),
      kind: 'command', enabled: true, name, command,
      desc: String(data.desc || '').trim(),
      reply: String(data.reply || ''),
      permission: ['owner', 'admin', 'everyone'].indexOf(data.permission) >= 0 ? data.permission : 'everyone',
      cooldownSec: Math.max(0, Math.min(3600, Number(data.cooldownSec) || 0)),
      action: 'reply', prefix: command, scope: 'all',
      pattern: '^' + escapeRegex(command) + '(?:\\s|$)'
    };
  }
  function scopeLabel(scope) { return scope === 'c2c' ? '单聊' : '群聊'; }
  /** GET /v2/panels 的记录里 panel 是嵌套对象（含 items / remark），也兼容扁平结构。 */
  function panelBodyOf(record) {
    if (record && record.panel && typeof record.panel === 'object' && !Array.isArray(record.panel)) return record.panel;
    return record || {};
  }
  function panelItemCount(record) {
    const body = panelBodyOf(record);
    if (Array.isArray(body.items)) return body.items.length;
    if (Array.isArray(body.item)) return body.item.length;
    if (body.items && typeof body.items === 'object') return Object.keys(body.items).length;
    if (record && typeof record.item_count === 'number') return record.item_count;
    if (record && typeof record.items_count === 'number') return record.items_count;
    return 0;
  }
  function normalizePanelCheck(scope, res) {
    const out = { scope: scope, loading: false, ok: false, panels: [], message: '' };
    if (!res) { out.message = '没有拿到接口返回（原生桥不可用？）'; return out; }
    if (!res.ok) { out.message = res.message || '查询官方已注册面板失败'; return out; }
    const data = res.data;
    let list = [];
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.records)) list = data.records;
    else if (data && Array.isArray(data.panels)) list = data.panels;
    else if (data && Array.isArray(data.data)) list = data.data;
    out.ok = true;
    out.panels = list;
    return out;
  }
  function refreshOfficialPanels(scope) {
    const sc = scope === 'c2c' ? 'c2c' : 'group';
    state.panelChecks[sc] = normalizePanelCheck(sc, q('listOfficialPanels', sc));
    return state.panelChecks[sc];
  }
  function checkOfficialPanels() {
    if (state.panelChecking) return;
    state.panelChecking = true;
    ['group', 'c2c'].forEach((scope) => {
      state.panelChecks[scope] = { scope: scope, loading: true, ok: true, panels: [], message: '' };
    });
    render();
    setTimeout(() => {
      ['group', 'c2c'].forEach((scope) => { refreshOfficialPanels(scope); });
      state.panelChecking = false;
      render();
      const failed = ['group', 'c2c'].filter((scope) => state.panelChecks[scope] && !state.panelChecks[scope].ok);
      if (failed.length) toast('已注册面板查询失败：' + failed.map(scopeLabel).join('、'));
    }, 50);
  }
  function existingPanelScopes() {
    const c = state.cfg || {};
    const scopes = [];
    if (String(c.panelIdGroup || '').trim()) scopes.push('group');
    if (String(c.panelIdC2c || '').trim()) scopes.push('c2c');
    return scopes;
  }
  /** 本地命令改动后只重注册已经有面板 ID 的 scope，避免无谓调用触发官方限频。 */
  function syncPanelsAfterLocalChange() {
    const scopes = existingPanelScopes();
    const errors = [];
    scopes.forEach((scope) => {
      const res = q('registerCommands', scope) || {};
      if (res.ok) {
        // 如果诊断区已经展开过，顺便刷新对应 scope 的面板列表；没展开就不额外多调一次 list。
        if (state.panelChecks[scope]) refreshOfficialPanels(scope);
      } else {
        errors.push(scopeLabel(scope) + (res.message ? '：' + res.message : ''));
      }
    });
    if (scopes.length) loadBase();
    return { changed: scopes.length > 0, ok: !errors.length, scopes: scopes, errors: errors };
  }
  function withPanelSyncMessage(base, sync) {
    if (!sync || !sync.changed) return base;
    const names = sync.scopes.map(scopeLabel).join(' / ');
    if (sync.ok) return base + '；已同步更新官方' + names + '指令面板';
    return base + '；但官方' + names + '面板更新失败：' + clip(sync.errors.join('；'), 80) + '（本地已生效）';
  }
  function renderPanelDiagnostics() {
    const scopes = [['group', '群聊'], ['c2c', '单聊']];
    const rows = scopes.filter(([scope]) => !!state.panelChecks[scope]).map(([scope, label]) => {
      const chk = state.panelChecks[scope];
      if (chk.loading) {
        return '<div class="diag-scope"><div class="diag-scope-head"><b>' + label + ' · ' + scope + '</b><span class="pill-badge">查询中…</span></div></div>';
      }
      let body = '';
      if (!chk.ok) {
        body = '<div class="warn-box">' + esc(chk.message || '查询失败') + '</div>';
      } else if (!chk.panels.length) {
        body = '<div class="row-sub">这个 scope 下还没有已注册的指令面板。</div>';
      } else {
        body = chk.panels.map((p) => {
          const items = panelItemCount(p);
          const inner = panelBodyOf(p);
          const panelId = p.panel_id || p.id || inner.panel_id || '';
          const scopeVal = p.scope || inner.scope || '—';
          const targetType = p.target_type || inner.target_type || inner.targetType || '—';
          const version = p.version != null ? p.version : inner.version;
          const remark = inner.remark || p.remark || '';
          return '<div class="diag-panel">' +
            '<div class="diag-panel-head"><span class="diag-id mono">' + esc(panelId || '—') + '</span><span class="pill-badge good">' + items + ' 项</span></div>' +
            '<div class="diag-grid">' +
              '<div class="diag-field"><span class="diag-k">panel_id</span><span class="diag-v mono">' + esc(panelId || '—') + '</span></div>' +
              '<div class="diag-field"><span class="diag-k">scope</span><span class="diag-v mono">' + esc(scopeVal) + '</span></div>' +
              '<div class="diag-field"><span class="diag-k">target_type</span><span class="diag-v mono">' + esc(targetType) + '</span></div>' +
              '<div class="diag-field"><span class="diag-k">version</span><span class="diag-v mono">' + esc(version == null || version === '' ? '—' : version) + '</span></div>' +
              '<div class="diag-field"><span class="diag-k">item 数量</span><span class="diag-v mono">' + items + '</span></div>' +
            '</div>' +
            '<div class="diag-remark">remark：' + esc(remark || '—') + '</div>' +
          '</div>';
        }).join('');
      }
      return '<div class="diag-scope"><div class="diag-scope-head"><b>' + label + ' · ' + scope + '</b><span class="pill-badge ' + (chk.ok ? 'good' : 'bad') + '">' + (chk.ok ? chk.panels.length + ' 个面板' : '查询失败') + '</span></div>' + body + '</div>';
    }).join('');
    if (!rows) return '';
    return '<div class="panel-diag"><div class="diag-title">官方已注册指令面板</div>' + rows + '</div>';
  }
  function renderTools() {
    const caps = state.caps || [];
    const counts = { available: 0, conditional: 0, unavailable: 0, unsupported_client: 0 };
    caps.forEach((x) => { if (counts[x.state] != null) counts[x.state]++; });
    const capItems = caps.map((x) => {
      const m = CAP_LABEL[x.state] || ['', x.state];
      return '<div class="row"><div><div class="row-text">' + esc(x.name || x.id) + '</div><div class="row-sub">' + esc(x.note || '') + '</div></div><span class="pill-badge ' + m[0] + '">' + esc(m[1]) + '</span></div>';
    }).join('');
    const features = state.features || [];
    const featureFallbackIcon = '<svg class="feature-spark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z"/></svg>';
    const featureRows = features.length ? features.map((f) =>
      '<div class="row feature-row"><div style="min-width:0;flex:1"><div class="row-text">' + (f.icon ? esc(f.icon) : featureFallbackIcon) + ' ' + esc(f.title || f.id) + ' <span class="pill-badge ' + (f.installed ? 'good' : '') + '">' + (f.installed ? '已启用' : '未启用') + '</span></div>' +
      '<div class="row-sub">' + esc(f.category || '') + ' · ' + esc(f.desc || '') + '</div>' +
      '<div class="row-sub">' + esc((f.commands || []).join(' ')) + '</div></div>' +
      '<div class="set-control" style="max-width:36%"><button type="button" class="' + (f.installed ? 'btn-glass' : 'btn-solid') + '" data-action="toggleFeature" data-id="' + esc(f.id) + '">' + (f.installed ? '关闭玩法' : '一键启用') + '</button></div></div>'
    ).join('') : '<div class="empty">玩法目录为空</div>';
    const commands = state.commands || [];
    const cmdRows = commands.length ? commands.map((r) =>
      '<div class="row cmd-row"><div style="min-width:0;flex:1"><div class="cmd-code">' + esc(r.command || '') + '</div><div class="cmd-desc">' + esc(r.desc || r.name || '') + '</div><div class="row-sub">' + esc(String(r.reply || '').slice(0, 80)) + (String(r.reply || '').length > 80 ? '…' : '') + '</div></div>' +
      '<div class="set-control" style="max-width:42%"><button type="button" class="btn-glass" data-action="editCommand" data-id="' + esc(r.id) + '">编辑</button><button type="button" class="btn-glass" data-action="deleteCommand" data-id="' + esc(r.id) + '">删除</button></div></div>'
    ).join('') : '<div class="empty"><b>还没有自定义斜杠命令</b>新增一个 /help 或 /签到，保存后先在本地规则里生效，再点“注册到官方”让它出现在 QQ 指令面板。</div>';
    const ed = state.editingCommand;
    const editor = ed ? '<div class="cmd-panel">' +
      '<div class="cmd-split"><div class="field"><label>命令（必须以 / 开头，≤14 字符）</label><input id="cmCommand" class="input-box" value="' + esc(ed.command || '') + '" placeholder="/help"></div>' +
      '<div class="field"><label>中文短名（≤14 字符）</label><input id="cmName" class="input-box" value="' + esc(ed.name || '') + '" placeholder="帮助"></div></div>' +
      '<div class="field"><label>描述（≤30 字，注册到官方时展示）</label><input id="cmDesc" class="input-box" value="' + esc(ed.desc || '') + '" placeholder="查看机器人可用命令"></div>' +
      '<div class="field"><label>机器人回复（支持 ${message} / ${user} / ${group}）</label><textarea id="cmReply" class="input-box textarea" rows="4" placeholder="收到。可用命令：...">' + esc(ed.reply || '') + '</textarea></div>' +
      '<div class="cmd-split"><div class="field"><label>谁可以用</label><select id="cmPermission" class="input-box"><option value="everyone"' + ((ed.permission || 'everyone') === 'everyone' ? ' selected' : '') + '>所有人</option><option value="admin"' + (ed.permission === 'admin' ? ' selected' : '') + '>管理员/主人</option><option value="owner"' + (ed.permission === 'owner' ? ' selected' : '') + '>仅主人</option></select></div>' +
      '<div class="field"><label>冷却秒数（0–3600）</label><input id="cmCooldown" class="input-box" type="number" value="' + esc(ed.cooldownSec || 0) + '"></div></div>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="saveCommand">保存命令</button><button type="button" class="btn-glass" data-action="cancelCommand">取消</button></div>' +
      '<div class="row-sub">本地规则会识别这个命令并回复；官方“指令面板”只是把命令插入输入框，真正回复仍由本机执行。</div>' +
      '</div>' : '';
    const panelIds = state.cfg || {};
    return '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.tools + '</div><div><div class="card-title">功能扩展 · 一键玩法</div><div class="card-sub">勾选即启用 · 自动写入本机命令并刷新官方指令面板</div></div></div><span class="pill-badge">' + features.filter((f) => f.installed).length + '/' + features.length + ' 已启用</span></div>' +
      '<div class="row-sub">点歌、每日签到、每日运势、猜拳、漂流瓶都在这里。关闭玩法只会移除对应命令，原有自定义命令会重新生效。</div>' +
      featureRows + '</div>' +
      '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.tools + '</div><div><div class="card-title">功能扩展 · 斜杠命令</div><div class="card-sub">用户自己编辑 · 本机执行 · 可注册到 QQ 官方指令面板</div></div></div><span class="pill-badge">' + commands.length + ' 个</span></div>' +
      '<div class="row-sub">命令是普通文本（如 /help），机器人收到后由本机规则回复。注册到官方后，群聊/单聊会出现官方指令面板；官方接口是 POST /v2/panels（body：scope / target_type / panel），更新是 PUT /v2/panels/{id}（body 只含 panel）。</div>' +
      '<div class="row-sub">官方限制：一个机器人最多 20 个指令面板，每个面板最多 20 项；本地命令超过面板项数上限时只注册前面的部分，本地规则仍全部生效。</div>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="newCommand">新增命令</button><button type="button" class="btn-glass" data-action="registerCommands" data-scope="group">注册到官方群聊</button><button type="button" class="btn-glass" data-action="registerCommands" data-scope="c2c">注册到官方单聊</button></div>' +
      '<div class="btn-row"><button type="button" class="btn-glass" data-action="checkOfficialPanels"' + (state.panelChecking ? ' disabled' : '') + '>' + (state.panelChecking ? '正在检查…' : '检查官方已注册面板') + '</button><span class="row-sub">分别查询 group / c2c 当前已注册的面板</span></div>' +
      (panelIds.panelIdGroup ? '<div class="row-sub">官方群聊面板 ID：<span class="mono">' + esc(panelIds.panelIdGroup) + '</span></div>' : '') +
      (panelIds.panelIdC2c ? '<div class="row-sub">官方单聊面板 ID：<span class="mono">' + esc(panelIds.panelIdC2c) + '</span></div>' : '') +
      renderPanelDiagnostics() +
      editor + cmdRows +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">AI 帮你写 / 改命令</div><span class="pill-badge">自然语言</span></div>' +
      '<div class="row-sub">例如：“加一个 /签到 命令，每天回复今日随机一句鼓励；再加一个 /规则 查看群规”。AI 只会生成命令 JSON，不会替你修改官方平台以外的东西。</div>' +
      '<textarea id="aiFeaturePrompt" class="input-box textarea" rows="3" placeholder="描述你想新增或修改的机器人命令…">' + esc(state.aiFeaturePrompt || '') + '</textarea>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="aiGenerateCommands"' + (state.aiBusy ? ' disabled' : '') + '>' + (state.aiBusy ? 'AI 生成中…' : 'AI 生成/修改命令') + '</button><button type="button" class="btn-glass" data-action="panel" data-panel="settings">配置 AI Key</button></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="head-left"><div class="icon-tile">' + ICONS.tools + '</div><div><div class="card-title">实际接入的工具与能力</div><div class="card-sub">来自原生 capability 表</div></div></div><span class="pill-badge">' + caps.length + ' 项</span></div>' +
      '<div class="row-sub">已实现 ' + counts.available + ' · 需权限 ' + counts.conditional + ' · 官方未开放 ' + counts.unavailable + ' · 客户端未接入 ' + counts.unsupported_client + '</div>' +
      (capItems || '<div class="empty">能力表为空</div>') +
      '</div>';
  }
  function newCommand() {
    state.editingCommand = { id: '', name: '', command: '/', desc: '', reply: '', permission: 'everyone', cooldownSec: 0 };
    render();
  }
  function editCommand(id) {
    const r = (state.commands || []).find((x) => String(x.id) === String(id));
    if (!r) return;
    state.editingCommand = { ...r };
    render();
  }
  function saveCommand() {
    const command = (($('#cmCommand') || {}).value || '').trim();
    if (!command.startsWith('/')) { toast('命令必须以 / 开头'); return; }
    if (command.length > 14) { toast('命令最多 14 字符（官方限制）'); return; }
    const data = {
      name: (($('#cmName') || {}).value || '').trim() || command,
      command,
      desc: (($('#cmDesc') || {}).value || '').trim().slice(0, 30),
      reply: (($('#cmReply') || {}).value || ''),
      permission: (($('#cmPermission') || {}).value || 'everyone'),
      cooldownSec: Number((($('#cmCooldown') || {}).value || '0'))
    };
    const id = state.editingCommand && state.editingCommand.id;
    const rule = commandRule(data, id || '');
    let rules = (state.rules || []).filter((r) => r.id !== rule.id);
    rules.push(rule);
    const res = q('saveRules', JSON.stringify(rules)) || {};
    if (res.ok) {
      state.rules = Array.isArray(res.rules) ? res.rules : rules;
      state.editingCommand = null;
      loadRules();
      const sync = syncPanelsAfterLocalChange();
      render();
      toast(withPanelSyncMessage('命令已保存，命中时会按规则回复', sync));
    } else toast(res.message || '保存命令失败');
  }
  function cancelCommand() { state.editingCommand = null; render(); }
  function deleteCommand(id) {
    try { if (!window.confirm('删除这个命令？本地规则会立即移除；如果已经注册过官方指令面板，会自动重新注册对应 scope 来更新面板内容。')) return; } catch (_) {}
    const rules = (state.rules || []).filter((r) => String(r.id) !== String(id));
    const res = q('saveRules', JSON.stringify(rules)) || {};
    if (res.ok) {
      state.rules = Array.isArray(res.rules) ? res.rules : rules;
      loadRules();
      const sync = syncPanelsAfterLocalChange();
      render();
      toast(withPanelSyncMessage('命令已删除', sync));
    } else toast(res.message || '删除失败');
  }
  function toggleFeature(id) {
    const f = (state.features || []).find((x) => String(x.id) === String(id));
    if (!f) return;
    const res = q(f.installed ? 'uninstallFeaturePack' : 'installFeaturePack', id) || {};
    if (!res.ok) { toast(res.message || '玩法开关失败'); return; }
    loadRules();
    const gp = res.groupPanel || {};
    const cp = res.c2cPanel || {};
    let msg = f.installed ? '已关闭玩法：' + (f.title || id) : '已启用玩法：' + (f.title || id);
    if (!f.installed && (!gp.ok || !cp.ok)) {
      const err = (!gp.ok && gp.message) || (!cp.ok && cp.message) || '官方指令面板刷新失败';
      msg += '（本机已生效，官方面板稍后重试：' + String(err).slice(0, 40) + '）';
    }
    toast(msg);
    render();
  }
  function registerCommands(scope) {
    if (!(state.rules || []).some((r) => r && r.kind === 'command' && r.enabled !== false)) { toast('请先启用至少一个玩法或新增命令'); return; }
    const res = q('registerCommands', scope) || {};
    if (res.ok) {
      loadBase();
      refreshOfficialPanels(scope);
      render();
      toast('官方' + scopeLabel(scope) + '指令面板已注册/更新');
    } else toast(res.message || '注册官方命令失败');
  }
  function parseAiJsonArray(text) {
    let clean = String(text || '').trim();
    clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const a = clean.indexOf('[');
    const b = clean.lastIndexOf(']');
    if (a >= 0 && b > a) clean = clean.slice(a, b + 1);
    const parsed = JSON.parse(clean);
    if (!Array.isArray(parsed)) throw new Error('AI 返回的不是数组');
    return parsed;
  }
  function aiGenerateCommands() {
    if (state.aiBusy) return;
    const prompt = (($('#aiFeaturePrompt') || {}).value || '').trim();
    if (!prompt) { toast('先写你想让 AI 增加或修改什么命令'); return; }
    state.aiFeaturePrompt = prompt;
    state.aiBusy = true;
    render();
    setTimeout(() => {
      const current = (state.commands || []).map((r) => ({
        name: r.name, command: r.command, desc: r.desc, reply: r.reply,
        permission: r.permission, cooldownSec: r.cooldownSec
      }));
      const res = q('aiGenerateFeature', prompt, JSON.stringify(current)) || {};
      state.aiBusy = false;
      if (!res.ok) { render(); showModal('AI 生成失败', '<div class="modal-note">' + esc(res.message || '未配置 AI Key 或请求失败') + '</div>', '<button type="button" class="btn-solid" data-action="closeModal">知道了</button>'); return; }
      try {
        const arr = parseAiJsonArray(res.content);
        let rules = (state.rules || []).slice();
        const touched = [];
        arr.forEach((item) => {
          if (!item || !item.command) return;
          const command = String(item.command).trim();
          if (!command.startsWith('/') || command.length > 14) return;
          const old = rules.find((r) => r.kind === 'command' && String(r.command) === command);
          const rule = commandRule(item, old && old.id ? old.id : '');
          if (old) rules = rules.filter((r) => r.id !== old.id);
          rules.push(rule);
          touched.push(command);
        });
        if (!touched.length) { render(); showModal('AI 没有给出可用命令', '<div class="modal-note">' + esc(String(res.content || '').slice(0, 1200)) + '</div>', '<button type="button" class="btn-solid" data-action="closeModal">知道了</button>'); return; }
        const saved = q('saveRules', JSON.stringify(rules)) || {};
        if (saved.ok) {
          state.rules = Array.isArray(saved.rules) ? saved.rules : rules;
          loadRules();
          const sync = syncPanelsAfterLocalChange();
          render();
          toast(withPanelSyncMessage('AI 已更新 ' + touched.length + ' 个命令：' + touched.join('、'), sync));
        } else { render(); toast(saved.message || '保存 AI 命令失败'); }
      } catch (e) {
        render();
        showModal('AI 返回内容无法解析', '<div class="modal-note">' + esc(e.message || '不是 JSON') + '</div><div class="modal-quote">' + esc(String(res.content || '').slice(0, 2000)) + '</div>', '<button type="button" class="btn-solid" data-action="closeModal">知道了</button>');
      }
    }, 60);
  }

  /* ------------------------------ persona / memory ------------------------------ */

  function renderPersona() {
    const c = state.cfg || {};
    const mem = state.memories || [];
    const filtered = mem.filter((m) => !state.memFilter || (String(m.content || '') + ' ' + String(m.scope || '')).toLowerCase().indexOf(state.memFilter.toLowerCase()) >= 0);
    const memRows = filtered.length ? filtered.map((m) =>
      '<div class="row"><div><div class="row-text">' + esc(m.scope || 'global') + '</div><div class="row-sub memory-text">' + esc(m.content || '') + '</div></div><button type="button" class="btn-glass" data-action="deleteMemory" data-id="' + esc(m.id) + '">删除</button></div>'
    ).join('') : '<div class="empty"><b>还没有长期记忆</b>写入后，AI 会在后续对话中读取；作用域可写 global / group:群号 / user:OpenID。</div>';
    const st = state.status || {};
    const avatar = st.avatar || '';
    const officialName = st.officialBotName || c.botName || '';
    const nameValue = c.profileName || '';
    return '<div class="card"><div class="card-head"><div class="card-title">机器人名称与头像</div><span class="pill-badge">' + (st.nameOverridden || st.avatarOverridden ? '本机覆盖' : '来自当前账号') + '</span></div>' +
      '<div style="display:flex;align-items:center;gap:11px">' +
        '<label class="avatar-box profile-avatar-edit" style="width:52px;height:52px;border-radius:15px;display:flex;align-items:center;justify-content:center"><input type="file" accept="image/*" aria-label="更换本机头像">' + (avatar ? '<img src="' + esc(avatar) + '" alt="">' : '<span class="avatar-letter" style="font-size:20px">' + esc(botMark()) + '</span>') + '</label>' +
        '<div style="flex:1;display:flex;flex-direction:column;gap:6px"><input id="botNameInput" class="input-box" value="' + esc(nameValue) + '" placeholder="本机显示名（留空跟随官方）" maxlength="40"><button type="button" class="btn-solid" data-action="saveBotName">保存名称与头像</button></div>' +
      '</div>' +
      '<div class="row-sub">本机覆盖会用于面板顶部、AI 人设和本机记录，不会改动 QQ 官方平台。QQ 开放平台没有提供修改机器人昵称/头像的 OpenAPI，官方资料需要到平台修改。</div>' +
      '<div class="row-sub">当前官方昵称：' + esc(officialName || '未读取到') + ' · 本机覆盖名：' + esc(nameValue || '未设置') + '</div>' +
      '<div class="btn-row"><button type="button" class="btn-glass" data-action="openOfficialPlatform">去 QQ 开放平台改官方资料</button></div>' +
    '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">系统人设 Prompt</div><span class="pill-badge">' + String(c.persona || '').length + ' 字符</span></div>' +
      '<textarea id="personaPrompt" class="input-box textarea" rows="5" placeholder="描述机器人的性格、说话方式与边界…">' + esc(c.persona || '') + '</textarea>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="savePersona">保存人设</button><button type="button" class="btn-glass" data-action="pickPersonaTxt">上传 TXT 并注入人设</button><button type="button" class="btn-glass" data-action="panel" data-panel="settings">回复节奏设置</button></div></div>' +
      '<div class="card"><div class="card-head"><div class="card-title">长期记忆库 · 群友小传</div><span class="pill-badge">' + mem.length + ' 条</span></div>' +
      '<div class="search-bar"><input class="input-box" id="memSearch" type="search" placeholder="搜索记忆内容 / 作用域..." value="' + esc(state.memFilter) + '"></div>' +
      (memRows) +
      '<div class="search-bar"><input class="input-box" id="memScopeInp" placeholder="作用域，如 global" style="flex:0.8"><input class="input-box" id="memContentInp" placeholder="要记住的事实…" style="flex:1.2"><button type="button" class="btn-solid" data-action="addMemory">写入</button></div>' +
      '<div class="row-sub">只写事实。写入后，AI 会在后续对话中读取。</div></div>';
  }
  function saveBotName() {
    const el = $('#botNameInput'); if (!el) return;
    const res = q('saveProfile', JSON.stringify({ name: el.value.trim() })) || {};
    if (res.ok) { state.cfg = res.config || q('getConfig') || state.cfg; state.status = q('status') || state.status; toast('本机显示名已保存'); render(); }
    else toast(res.message || '保存失败');
  }
  function handleAvatarFile(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('头像请小于 2MB'); return; }
    fileToDataUrl(file).then((dataUrl) => {
      const name = (($('#botNameInput') || {}).value || '').trim();
      const res = q('saveProfile', JSON.stringify({ name, avatarDataUrl: dataUrl })) || {};
      if (res.ok) { state.cfg = res.config || q('getConfig') || state.cfg; state.status = q('status') || state.status; renderTop(); toast('本机头像已更新'); }
      else toast(res.message || '保存头像失败');
    }).catch((e) => toast(e.message || '读取头像失败'));
  }
  function importDeepSleepApiKey(showToast) {
    let main = null;
    try { main = JSON.parse(localStorage.getItem('dsc.api.config') || 'null'); } catch (_) {}
    const key = main && String(main.apiKey || '').trim();
    if (!key) { if (showToast) toast('没有读到一个 DeepSleep API Key；两页可能不同源，请在机器人设置里手动填写'); return false; }
    const partial = { aiApiKey: key };
    if (main.baseUrl && /^https?:\/\//.test(String(main.baseUrl))) partial.aiBaseUrl = String(main.baseUrl).trim().replace(/\/+$/, '');
    const res = q('saveConfig', JSON.stringify(partial)) || {};
    if (res.ok) {
      state.cfg = res.config || q('getConfig') || state.cfg;
      if (showToast) toast('已使用 DeepSleep 的 API Key 作为机器人 AI Key');
      return true;
    }
    if (showToast) toast(res.message || '同步 API Key 失败');
    return false;
  }
  function savePersona() {
    const el = $('#personaPrompt'); if (!el) return;
    const res = q('saveConfig', JSON.stringify({ persona: el.value })) || {};
    if (res.ok) { state.cfg = res.config || state.cfg; toast('人设已保存'); render(); }
    else toast(res.message || '保存失败');
  }
  function applyPersonaText(raw, label) {
    const text = String(raw || '').replace(/^\uFEFF/, '').trim();
    if (!text) { toast('TXT 里没有读到文字'); return false; }
    const limited = text.slice(0, 6000);
    const res = q('saveConfig', JSON.stringify({ persona: limited })) || {};
    if (!res.ok) { toast(res.message || '人设注入失败'); return false; }
    state.cfg = res.config || q('getConfig') || state.cfg;
    const el = $('#personaPrompt') || $('#cfgPersona');
    if (el) el.value = limited;
    toast('已从 TXT 注入人设：' + String(label || 'TXT').slice(0, 40) + '（' + limited.length + ' 字符）');
    render();
    return true;
  }
  function readPersonaFile(file) {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast('TXT 请小于 2MB'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      let text = '';
      try {
        const bytes = reader.result;
        text = new TextDecoder('utf-8').decode(bytes);
        if (text.indexOf('\uFFFD') >= 0) {
          try { text = new TextDecoder('gb18030').decode(bytes); } catch (_) {}
        }
      } catch (_) { text = String(reader.result || ''); }
      applyPersonaText(text, file.name);
    };
    reader.onerror = () => toast('读取 TXT 失败');
    reader.readAsArrayBuffer(file);
  }
  function pickPersonaTxt() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) readPersonaFile(file);
      input.remove();
    });
    document.body.appendChild(input);
    input.click();
  }
  function addMemory() {
    const scope = (($('#memScopeInp') || {}).value || '').trim() || 'global';
    const content = (($('#memContentInp') || {}).value || '').trim();
    if (!content) { toast('请填写记忆内容'); return; }
    const res = q('addMemory', scope, content) || {};
    if (!res.ok) { toast('写入失败'); return; }
    loadMemories();
    render();
    toast('已写入长期记忆');
  }
  function deleteMemory(id) {
    const res = q('deleteMemory', Number(id)) || {};
    if (res.ok) { loadMemories(); render(); toast('已删除记忆'); }
    else toast('删除失败');
  }

  /* ------------------------------ connect / logs ------------------------------ */

  function renderConnect() {
    const c = state.cfg || {};
    const meta = statusMeta();
    const st = state.status || {};
    const token = state.token || {};
    const rows = state.logMode === 'audit' ? state.audits : state.logs;
    const body = rows && rows.length ? rows.map((x) => {
      if (state.logMode === 'audit') {
        return '<div class="feed-msg"><div class="feed-msg-head"><span>' + esc(x.action || '') + ' · ' + esc(x.result || '') + '</span><span class="mono">' + esc(fmtTime(x.ts)) + '</span></div><div class="feed-msg-body">目标：' + esc(x.target || '—') + '<br>操作人：' + esc(x.operator || '—') + '<br>' + esc(clip(x.detail || '', 300)) + '</div></div>';
      }
      return '<div class="feed-msg"><div class="feed-msg-head"><span>本机日志</span></div><div class="feed-msg-body">' + esc(String(x)) + '</div></div>';
    }).join('') : '<div class="feed-empty">' + (state.logMode === 'audit' ? '暂无群管审计' : '暂无运行日志') + '</div>';
    return '<div class="card"><div class="card-head"><div class="card-title">QQ 开放平台接入凭证</div><span class="pill-badge ' + meta.cls + '">' + esc(meta.text) + '</span></div>' +
      '<div class="row-sub">AppID</div><input id="connAppId" class="input-box" value="' + esc(c.appId || '') + '" inputmode="numeric" placeholder="机器人 AppID">' +
      '<div class="row-sub">AppSecret</div><input id="connAppSecret" class="input-box" type="password" autocomplete="off" placeholder="' + (c.hasAppSecret ? '已保存；留空保持不变' : 'ClientSecret') + '">' +
      '<div class="row-sub">运行环境</div><select id="connEnv" class="input-box"><option value="sandbox"' + ((c.env || 'sandbox') === 'sandbox' ? ' selected' : '') + '>沙箱</option><option value="production"' + (c.env === 'production' ? ' selected' : '') + '>正式</option></select>' +
      '<div class="btn-row"><button type="button" class="btn-solid" data-action="verifyConnect" style="flex:1">验证凭证并建立连接</button><button type="button" class="btn-glass" data-action="reconnect">仅重连</button></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">当前连接状态</div><span class="pill-badge ' + meta.cls + '">' + esc(meta.text) + '</span></div>' +
        '<div class="row"><div><div class="row-text">网关</div><div class="row-sub">' + esc(wsText(st.wsState)) + ' · 重连 ' + esc(st.reconnectCount == null ? 0 : st.reconnectCount) + ' 次</div></div><span class="pill-badge">' + (st.connected ? '已连接' : '未连接') + '</span></div>' +
        '<div class="row"><div><div class="row-text">心跳</div><div class="row-sub">间隔 ' + (st.heartbeatInterval || 0) + ' ms · seq ' + (st.lastSeq || 0) + '</div></div><span class="pill-badge">' + (st.lastHeartbeatAckAt ? '有 ACK' : '等待') + '</span></div>' +
        '<div class="row"><div><div class="row-text">今日消息 / 主动发送</div><div class="row-sub">本机计数，不是官方剩余额度</div></div><span class="pill-badge">' + (st.todayMessages || 0) + ' / ' + (st.activeSentToday || 0) + '</span></div>' +
        '<div class="row"><div><div class="row-text">Token</div><div class="row-sub">' + (token.cached ? '剩余约 ' + Math.ceil((token.remainingSec || 0) / 60) + ' 分钟' : '尚未获取') + '</div></div><span class="pill-badge">' + (token.cached ? '已缓存' : '无缓存') + '</span></div>' +
        '<div class="row-sub">' + esc(st.activeQuotaNote || '官方接口不提供剩余主动消息额度查询。') + '</div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div class="card-title">实时运行日志</div><div class="seg-track" style="margin:0"><button type="button" class="seg-btn' + (state.logMode === 'logs' ? ' active' : '') + '" data-action="logMode" data-mode="logs">日志</button><button type="button" class="seg-btn' + (state.logMode === 'audit' ? ' active' : '') + '" data-action="logMode" data-mode="audit">群管审计</button></div></div>' +
      '<div class="feed-shell" id="logBox" style="height:220px">' + body + '</div>' +
      '<div class="btn-row"><button type="button" class="btn-glass" data-action="refreshLogs">刷新</button><button type="button" class="btn-glass" data-action="clearLogs">清空运行日志</button><button type="button" class="btn-glass" data-action="exportData" data-kind="all">导出本机数据</button></div>' +
      '<div class="row-sub">这里只显示 Android 端实际日志与审计。</div></div>' +
      '<div class="card"><div class="card-head"><div class="card-title">后台常驻与省电策略</div><span class="pill-badge ' + ((state.battery && state.battery.ignoring) ? 'good' : 'warn') + '">' + ((state.battery && state.battery.ignoring) ? '已豁免' : '未豁免') + '</span></div>' +
        '<div class="row-sub">机器人用 Android 前台服务保持 WebSocket；切后台/划掉最近任务时 `stopWithTask=false` + `START_STICKY` 会尽量保持或重启。部分国产系统仍会额外杀进程，建议把 DeepSleep 加入电池白名单并允许自启动。</div>' +
        '<div class="btn-row"><button type="button" class="btn-solid" data-action="requestBattery">申请忽略电池优化</button><button type="button" class="btn-glass" data-action="appSettings">打开应用设置</button></div>' +
        '<div class="row-sub">已选择“忽略电池优化”后，这个徽章会变成已豁免。没有这个豁免时，系统深度休眠会把网络和心跳一起冻结。</div>' +
      '</div>';
  }
  function saveConnect() {
    const appId = (($('#connAppId') || {}).value || '').trim();
    const secret = (($('#connAppSecret') || {}).value || '').trim();
    const env = (($('#connEnv') || {}).value || 'sandbox').trim();
    if (!appId) { toast('请填写 AppID'); return false; }
    const partial = { appId, env };
    if (secret) partial.appSecret = secret;
    const res = q('saveConfig', JSON.stringify(partial));
    if (res && res.ok) {
      state.cfg = res.config || q('getConfig') || state.cfg;
      state.status = q('status') || state.status;
      return true;
    }
    toast((res && res.message) || '保存凭证失败');
    return false;
  }
  function verifyConnect() {
    if (!saveConnect()) return;
    const res = q('testConnection') || {};
    if (res.ok) {
      q('reconnect');
      toast(res.message || '凭证正常');
      state.status = q('status') || state.status;
      render();
    } else toast(res.message || '连接测试失败');
  }

  /* ------------------------------ actions ------------------------------ */

  function clickHandler(e) {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.dataset.action;
    if (action === 'noop') return;
    if (action === 'closeModal') { closeModal(); return; }
    if (action === 'panel') { closeModal(); setPanel(el.dataset.panel); return; }
    if (action === 'openDrawer') { openDrawer(); return; }
    if (action === 'closeDrawer') { closeDrawer(); return; }
    if (action === 'openGroupsDock') { setPanel('groups'); return; }
    if (action === 'backToGroups') { state.groupsSub = 'list'; state.activeConv = ''; loadGroups(); render(); return; }
    if (action === 'openGroupFeed') { openGroup(el.dataset.conv, 'feed'); return; }
    if (action === 'openGroupMod') { openGroup(el.dataset.conv, 'mod'); return; }
    if (action === 'atAll') { requestAtAll(); return; }
    if (action === 'confirmAtAll') { confirmAtAll(); return; }
    if (action === 'loadAnnounces') { loadGroupAnnounces(state.groupAnnouncesNext || ''); render(); return; }
    if (action === 'toggleWhitelist') { toggleGroupWhitelist(el.dataset.target || ''); return; }
    if (action === 'confirmWhitelist') { confirmGroupWhitelist(el.dataset.target || '', el.dataset.mode || ''); return; }
    if (action === 'groupFilter') { state.groupFilter = el.dataset.filter || 'all'; render(); return; }
    if (action === 'ctxMode') { state.ctxMode = el.dataset.ctx === 'off' ? 'off' : 'on'; render(); return; }
    if (action === 'clearQuote') { state.quote = null; render(); return; }
    if (action === 'requestSend') { requestSend(); return; }
    if (action === 'confirmSend') { confirmSend(); return; }
    if (action === 'quote') { quoteMessage(el.dataset.id); return; }
    if (action === 'recall') { requestRecall(el.dataset.id); return; }
    if (action === 'confirmRecall') { confirmRecall(el.dataset.id); return; }
    if (action === 'duration') { setDuration(el.dataset.sec); return; }
    if (action === 'customDuration') {
      const v = Number((($('#customDurInput') || {}).value || '').trim());
      if (!v) { toast('请输入分钟数'); return; }
      setDuration(v * 60); return;
    }
    if (action === 'selectAllMembers') {
      const selectable = state.members.filter((m) => m.member_openid && !m.bot && m.member_role !== 'owner' && m.member_role !== 'admin').map((m) => m.member_openid);
      const all = selectable.length && selectable.every((id) => state.selected.has(id));
      state.selected.clear();
      if (!all) selectable.forEach((id) => state.selected.add(id));
      render(); return;
    }
    if (action === 'moreMembers') {
      if (!state.membersNext || state.membersLoading) return;
      loadMembers(state.membersNext); render(); return;
    }
    if (action === 'manage') { showManageModal(el.dataset.op); return; }
    if (action === 'confirmManage') { confirmManage(); return; }
    if (action === 'toggleAcc') { const item = el.closest('.acc-item'); if (item) item.classList.toggle('open'); return; }
    if (action === 'expandSettings') { $$('#panel-settings .acc-item').forEach((x) => x.classList.add('open')); return; }
    if (action === 'collapseSettings') { $$('#panel-settings .acc-item').forEach((x) => x.classList.remove('open')); return; }
    if (action === 'saveSettings') { saveSettings(); return; }
    if (action === 'start') { q('start'); toast('已请求启动'); setTimeout(refreshNow, 500); return; }
    if (action === 'stop') { q('stop'); toast('已请求停止'); setTimeout(refreshNow, 400); return; }
    if (action === 'reconnect') { q('reconnect'); toast('已请求重连'); setTimeout(refreshNow, 800); return; }
    if (action === 'refresh') { refreshNow(); toast('已刷新'); return; }
    if (action === 'pickStickerUpload') { pickStickerUpload(); return; }
    if (action === 'confirmStickerUpload') { confirmStickerUpload(); return; }
    if (action === 'editSticker') { editSticker(el.dataset.id); return; }
    if (action === 'confirmEditSticker') { confirmEditSticker(el.dataset.id); return; }
    if (action === 'deleteSticker') { deleteSticker(el.dataset.id); return; }
    if (action === 'sendStickerFromLib') { sendStickerFromLib(el.dataset.id); return; }
    if (action === 'openStickerPicker') { openStickerPicker(); return; }
    if (action === 'pickSendSticker') { closeModal(); requestSendSticker(el.dataset.id); return; }
    if (action === 'confirmSendSticker') { confirmSendSticker(); return; }
    if (action === 'openArkModal') { openArkModal(); return; }
    if (action === 'confirmSendArk') { confirmSendArk(); return; }
    if (action === 'pickAudio') { pickAudio(); return; }
    if (action === 'confirmSendAudio') { confirmSendAudio(); return; }
    if (action === 'newCommand') { newCommand(); return; }
    if (action === 'editCommand') { editCommand(el.dataset.id); return; }
    if (action === 'saveCommand') { saveCommand(); return; }
    if (action === 'cancelCommand') { cancelCommand(); return; }
    if (action === 'deleteCommand') { deleteCommand(el.dataset.id); return; }
    if (action === 'registerCommands') { registerCommands(el.dataset.scope || 'group'); return; }
    if (action === 'checkOfficialPanels') { checkOfficialPanels(); return; }
    if (action === 'toggleFeature') { toggleFeature(el.dataset.id); return; }
    if (action === 'aiGenerateCommands') { aiGenerateCommands(); return; }
    if (action === 'requestBattery') {
      const res = q('requestBatteryExemption') || {};
      toast(res.ok ? '已打开电池优化设置，请选择“不限制”' : (res.message || '无法打开'));
      setTimeout(() => { loadBattery(); if (state.panel === 'connect') render(); }, 900);
      return;
    }
    if (action === 'appSettings') { q('openAppSettings'); return; }
    if (action === 'openOfficialPlatform') { q('openOfficialPlatform'); return; }
    if (action === 'importDeepSleepKey') { importDeepSleepApiKey(true); return; }
    if (action === 'pickAvatar') { const el = $('#avatarFile'); if (el) { el.value = ''; el.click(); } return; }
    if (action === 'saveBotName') { saveBotName(); return; }
    if (action === 'savePersona') { savePersona(); return; }
    if (action === 'pickPersonaTxt') { pickPersonaTxt(); return; }
    if (action === 'addMemory') { addMemory(); return; }
    if (action === 'deleteMemory') { deleteMemory(el.dataset.id); return; }
    if (action === 'verifyConnect') { verifyConnect(); return; }
    if (action === 'logMode') { state.logMode = el.dataset.mode === 'audit' ? 'audit' : 'logs'; loadLogs(); render(); return; }
    if (action === 'refreshLogs') { loadLogs(); render(); return; }
    if (action === 'clearLogs') {
      q('clearLogs');
      state.logs = [];
      render();
      toast('已清空本机日志');
      return;
    }
    if (action === 'exportData') {
      const res = q('exportData', el.dataset.kind || 'all') || {};
      toast(res.ok ? ('已导出到 ' + (res.path || res.file || 'App 私有目录')) : (res.message || '导出失败'));
      return;
    }
  }
  function refreshNow() {
    loadBase();
    if (state.panel === 'groups') loadGroups();
    if (state.panel === 'persona') loadMemories();
    if (state.panel === 'connect') loadLogs();
    render();
  }
  function inputHandler(e) {
    const t = e.target;
    if (t.id === 'groupSearch') {
      state.groupQuery = t.value;
      const v = t.value.trim().toLowerCase();
      $$('#panel-groups .group-card').forEach((card) => {
        const hay = ((card.dataset.keywords || '') + ' ' + card.textContent).toLowerCase();
        card.style.display = !v || hay.indexOf(v) >= 0 ? '' : 'none';
      });
    } else if (t.id === 'settingSearch') {
      state.settingsQuery = t.value;
      filterSettings(t.value);
    } else if (t.id === 'proxyMsgInput') {
      state.sendText = t.value;
      const btn = $('[data-action="requestSend"]');
      if (btn) btn.disabled = !t.value.trim();
    } else if (t.id === 'memSearch') {
      state.memFilter = t.value;
      render();
    } else if (t.id === 'stickerSearch') {
      state.stickerQuery = t.value;
      const v = t.value.trim().toLowerCase();
      $$('#panel-stickers .sticker-card').forEach((card) => {
        const hay = ((card.dataset.keywords || '') + ' ' + card.textContent).toLowerCase();
        card.style.display = !v || hay.indexOf(v) >= 0 ? '' : 'none';
      });
    } else if (t.id === 'aiFeaturePrompt') {
      state.aiFeaturePrompt = t.value;
    }
  }
  function changeHandler(e) {
    const t = e.target;
    if (t.id === 'stickerFile') { handleStickerFile(t.files && t.files[0]); t.value = ''; return; }
    if (t.id === 'audioFile') { handleAudioFile(t.files && t.files[0]); t.value = ''; return; }
    if (t.id === 'avatarFile') { handleAvatarFile(t.files && t.files[0]); t.value = ''; return; }
    if (t.classList && t.classList.contains('member-cb')) {
      const id = t.dataset.member || '';
      if (t.checked) state.selected.add(id); else state.selected.delete(id);
      render();
      return;
    }
    const lab = t.closest && t.closest('label.switch');
    if (lab) lab.classList.toggle('on', !!t.checked);
  }
  function pollTick() {
    if (document.hidden || state.modalOpen || state.busy) return;
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return;
    loadBase();
    if (state.panel === 'groups' && state.groupsSub === 'list') {
      if (state.convSig !== (state.convs || []).map((c) => c.conversation + ':' + c.count + ':' + c.lastAt).join('|')) {
        loadGroups();
        render();
      } else renderTop();
    } else if (state.panel === 'groups' && state.groupsSub === 'feed' && state.activeConv) {
      const fresh = q('getHistory', state.activeConv, 500) || [];
      const sig = fresh.map((m) => m.id).join(',');
      if (sig !== state.msgSig) {
        state.messages = fresh;
        state.msgSig = sig;
        render();
      } else renderTop();
    } else {
      renderTop();
    }
  }
  function boot() {
    // 从悬浮窗跳过来时带 #groups / #settings / #stickers 等定位到对应分类。
    try {
      const hash = decodeURIComponent(String(location.hash || '').replace(/^#/, '')).toLowerCase();
      const allowed = ['groups', 'settings', 'stickers', 'timers', 'accounts', 'tools', 'persona', 'connect'];
      if (hash && allowed.indexOf(hash) >= 0) state.panel = hash;
    } catch (_) {}
    loadBase();
    setPanel(state.panel);
    render();
    applyTheme();
    document.addEventListener('click', clickHandler);
    document.addEventListener('input', inputHandler);
    document.addEventListener('change', changeHandler);
    document.addEventListener('focusin', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) document.body.classList.add('kb-open');
    });
    document.addEventListener('focusout', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) setTimeout(() => document.body.classList.remove('kb-open'), 120);
    });
    document.addEventListener('ds-theme', () => applyTheme());
    window.addEventListener('focus', () => { applyTheme(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { applyTheme(); pollTick(); } });
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) mq.addEventListener('change', () => applyTheme());
    } catch (_) {}
    // 如果机器人还没有 AI Key，尝试读取同一个 DeepSleep 的 API 配置；读不到不影响手动填写。
    setTimeout(() => {
      if (!(state.cfg || {}).hasAiApiKey) {
        if (importDeepSleepApiKey(false)) { state.status = q('status') || state.status; render(); }
      }
    }, 350);
    setInterval(pollTick, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
