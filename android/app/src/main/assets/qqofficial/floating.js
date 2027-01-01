(() => {
  'use strict';

  const B = window.DeepSleepQqOfficial || null;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const ICONS = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-8.4 8.4 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.4 8.4 0 0 1 12.4 3h.2A8.4 8.4 0 0 1 21 11.4V11.5Z"/><path d="M8 10.5h8M8 14h5"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z"/><path d="M8 9h8M8 13h5"/></svg>',
    smile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9h.01M15 9h.01"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-7 5 14L17 12h4"/></svg>',
    grid: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4Z"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    userPlus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3"/><path d="M1 14h6M9 8h6M17 16h6"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    wifi: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 7l3 3M14 10l2 2"/></svg>',
    battery: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="18" height="10" rx="2"/><path d="M22 11v2"/><path d="M5 11h6"/></svg>',
    database: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
    queue: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
    archive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="5" rx="1"/><path d="M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9Z"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/></svg>',
    file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>',
    chevronLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
    arrowUpRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><path d="M12 2v10"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    robot: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="8" width="14" height="11" rx="4"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><path d="M9 13h.01M15 13h.01M9 16h6"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>'
  };

  const TABS = [
    { id: 'chat', label: '群聊', icon: ICONS.chat, tone: 'blue' },
    { id: 'messages', label: '消息', icon: ICONS.message, tone: 'red' },
    { id: 'stickers', label: '表情', icon: ICONS.smile, tone: 'pink' },
    { id: 'run', label: '运行', icon: ICONS.activity, tone: 'green' },
    { id: 'more', label: '更多', icon: ICONS.grid, tone: 'gray' }
  ];

  // 全部用 SVG，不使用任何 emoji。
  const STICKER_FALLBACK = [ICONS.smile, ICONS.image, ICONS.sparkles];

  const state = {
    tab: 'chat',
    activeIndex: 0,
    cfg: {},
    status: {},
    token: null,
    battery: null,
    convs: [],
    groups: [],
    messages: [],
    stickers: [],
    target: null,
    query: '',
    sheet: null,
    statusSig: '',
    cardData: []
  };

  const els = {};
  const spring = { x: 0, y: 0, tx: 0, ty: 0, vx: 0, vy: 0 };
  let rafId = 0;
  let lastTime = 0;
  let resizeTimer = 0;
  let searchTimer = 0;
  let toastTimer = 0;

  function parse(raw) {
    if (raw == null || raw === '') return null;
    if (typeof raw !== 'string') return raw;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }

  function call(name) {
    if (!B || typeof B[name] !== 'function') return null;
    try {
      return parse(B[name].apply(B, Array.prototype.slice.call(arguments, 1)));
    } catch (_) {
      return null;
    }
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function fileUrl(p) {
    if (!p) return '';
    const s = String(p);
    if (/^(https?:|file:|content:|data:)/i.test(s)) return s;
    return 'file://' + (s.charAt(0) === '/' ? '' : '/') + s;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function timeShort(ts) {
    const n = Number(ts || 0);
    if (!n) return '—';
    const d = new Date(n);
    const now = new Date();
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) {
      return pad(d.getHours()) + ':' + pad(d.getMinutes());
    }
    return (d.getMonth() + 1) + '/' + d.getDate();
  }

  function relativeTime(ts) {
    const n = Number(ts || 0);
    if (!n) return '刚刚';
    const diff = Math.max(0, Date.now() - n);
    if (diff < 60000) return '刚刚';
    const mins = Math.floor(diff / 60000);
    if (mins < 60) return mins + ' 分钟前';
    const hours = Math.floor(mins / 60);
    if (hours < 24) return hours + ' 小时前';
    const days = Math.floor(hours / 24);
    if (days < 7) return days + ' 天前';
    return timeShort(n);
  }

  function isLandscape() {
    return window.innerWidth > window.innerHeight;
  }

  function targetOf(group) {
    if (!group) return null;
    return {
      kind: group.kind || 'group',
      target: group.target || '',
      title: group.title || '未命名群',
      avatar: group.avatar || '',
      count: group.count || 0
    };
  }

  function findTarget(id) {
    const tid = id || (state.target && state.target.target);
    if (!tid) return null;
    return state.groups.find((g) => String(g.target) === String(tid)) || null;
  }

  function statusSigWith(status) {
    const s = status || {};
    const t = s.token || state.token || {};
    return [
      s.running ? 1 : 0, s.connected ? 1 : 0, s.wsState || '', s.botName || '', s.avatar || '',
      s.todayMessages || 0, s.activeSentToday || 0, s.queueSize || 0, s.queueDropped || 0,
      s.processed || 0, s.memoryUsedMB || 0, s.reconnectCount || 0,
      s.aiModel || '', s.hasAiKey ? 1 : 0, t.expiresAt || 0,
      state.groups.length, state.battery ? state.battery.level : ''
    ].join('|');
  }

  function loadData() {
    state.cfg = call('getConfig') || state.cfg || {};
    state.status = call('status') || state.status || {};
    state.token = call('tokenStatus') || state.token || null;
    state.battery = call('batteryStatus') || state.battery;
    state.convs = call('listConversations') || [];
    state.groups = (state.convs || []).filter((c) => c && c.kind === 'group');
    state.messages = call('listMessages', 40, '') || [];
    state.stickers = call('listStickers', '') || [];
    if (state.target) {
      const still = state.groups.find((g) => String(g.target) === String(state.target.target));
      if (!still) state.target = null;
    }
    if (!state.target && state.groups.length) state.target = targetOf(state.groups[0]);
    state.statusSig = statusSigWith(state.status);
    updateHeader();
  }

  function pollStatus() {
    if (document.hidden || !B) return;
    const next = call('status');
    if (!next || typeof next !== 'object') return;
    const sig = statusSigWith(next);
    if (sig === state.statusSig) return;
    state.status = next;
    state.statusSig = sig;
    updateHeader();
    if (state.tab === 'run' && !state.query) updateRunCards();
  }

  function refreshStatusNow() {
    const next = call('status');
    if (next && typeof next === 'object') {
      state.status = next;
      state.statusSig = statusSigWith(next);
      updateHeader();
      if (state.tab === 'run' && !state.query) updateRunCards();
    }
  }

  function updateHeader() {
    const s = state.status || {};
    const name = s.botName || (state.cfg && state.cfg.botName) || '眠眠';
    els.botName.textContent = name;
    els.botAvatarText.textContent = (name || '眠').trim().charAt(0) || '眠';
    const avatar = s.avatar || (state.cfg && state.cfg.profileAvatar) || '';
    if (avatar) {
      if (els.botAvatarImg.dataset.src !== avatar) {
        els.botAvatarImg.dataset.src = avatar;
        els.botAvatarImg.src = fileUrl(avatar);
      }
      els.botAvatarImg.hidden = false;
      els.botAvatarText.hidden = true;
      els.botAvatarImg.onerror = () => {
        els.botAvatarImg.hidden = true;
        els.botAvatarText.hidden = false;
      };
    } else {
      els.botAvatarImg.hidden = true;
      els.botAvatarText.hidden = false;
    }
    const online = !!s.connected;
    const groups = state.groups.length;
    const queue = Number(s.queueSize || 0);
    els.statusChips.innerHTML =
      '<span class="chip" title="' + (online ? '网关已连接' : '网关未连接') + '"><i class="chip-dot' + (online ? ' online' : '') + '"></i>' + (online ? '在线' : '离线') + '</span>' +
      '<span class="chip" title="本机识别的群聊数量">' + groups + ' 群</span>' +
      '<span class="chip" title="事件队列">' + queue + ' 队列</span>';
    els.botSub.textContent = online ? 'QQ 官方 · 在线' : (s.running ? '已启动 · 未连接' : 'QQ 官方 · 离线');
  }

  /* ---------------- 卡片数据 ---------------- */

  function buildChatCards() {
    const groups = state.groups.slice(0, 3);
    const groupCards = groups.map((g) => ({
      id: 'group:' + g.target,
      icon: ICONS.users,
      tone: 'blue',
      title: g.title || '未命名群',
      sub: relativeTime(g.lastAt) + ' · ' + (g.count || 0) + ' 条',
      badge: '群',
      action: 'group',
      value: g.target,
      avatar: g.avatar || ''
    }));
    const actions = [
      { id: 'quickSend', icon: ICONS.send, tone: 'blue', title: '快速发消息', sub: '选群写一句', action: 'quickSend' },
      { id: 'quickSticker', icon: ICONS.smile, tone: 'pink', title: '发送表情', sub: '转到表情分类', action: 'tab', value: 'stickers' },
      { id: 'groupManage', icon: ICONS.shield, tone: 'red', title: '群管理', sub: '成员 / 禁言 / 公告', action: 'open', value: 'groups' },
      { id: 'join', icon: ICONS.userPlus, tone: 'green', title: '入群申请', sub: '查看待审批', action: 'open', value: 'groups' },
      { id: 'rules', icon: ICONS.list, tone: 'purple', title: '群规则', sub: '关键词与回复', action: 'open', value: 'tools' },
      { id: 'memory', icon: ICONS.book, tone: 'orange', title: '人格记忆', sub: '人设与长期记忆', action: 'open', value: 'persona' },
      { id: 'timers', icon: ICONS.clock, tone: 'blue', title: '定时唤醒', sub: '每天固定时刻', action: 'open', value: 'timers' },
      { id: 'allGroups', icon: ICONS.users, tone: 'green', title: '全部群聊', sub: '本机记录的全部群', action: 'open', value: 'groups' },
      { id: 'run', icon: ICONS.activity, tone: 'purple', title: '运行状态', sub: '连接 / 队列 / 内存', action: 'tab', value: 'run' },
      { id: 'stickers', icon: ICONS.image, tone: 'pink', title: '表情包库', sub: '收藏与自动收集', action: 'open', value: 'stickers' },
      { id: 'settings', icon: ICONS.settings, tone: 'gray', title: '设置', sub: '回复节奏与权限', action: 'open', value: 'settings' },
      { id: 'more', icon: ICONS.more, tone: 'gray', title: '更多功能', sub: '打开完整面板', action: 'open', value: 'groups' }
    ];
    return groupCards.concat(actions.slice(0, Math.max(0, 12 - groupCards.length)));
  }

  function buildMessageCards() {
    const cards = state.messages.slice(0, 12).map((m) => {
      const chat = state.convs.find((c) => (c.conversation || c.target) === m.conversation);
      const title = chat ? (chat.title || '未命名会话') : '会话';
      const assistant = m.role === 'assistant';
      return {
        id: 'msg:' + m.id,
        icon: ICONS.message,
        tone: assistant ? 'purple' : 'blue',
        title,
        sub: (assistant ? '眠眠：' : '群友：') + (m.content || ''),
        badge: timeShort(m.ts),
        action: chat && chat.kind === 'group' ? 'group' : 'open',
        value: chat && chat.kind === 'group' ? chat.target : 'groups',
        avatar: chat ? chat.avatar || '' : ''
      };
    });
    const fillers = [
      { id: 'allMessages', icon: ICONS.archive, tone: 'red', title: '全部消息', sub: '在完整面板查看', action: 'open', value: 'groups' },
      { id: 'quickSend', icon: ICONS.send, tone: 'blue', title: '快速发消息', sub: '选群写一句', action: 'quickSend' },
      { id: 'logs', icon: ICONS.file, tone: 'green', title: '运行日志', sub: '最近事件', action: 'open', value: 'connect' },
      { id: 'audit', icon: ICONS.shield, tone: 'purple', title: '审计记录', sub: '管理与发送记录', action: 'open', value: 'connect' },
      { id: 'refresh', icon: ICONS.refresh, tone: 'blue', title: '刷新', sub: '重新读取本机数据', action: 'refresh' },
      { id: 'timers', icon: ICONS.clock, tone: 'green', title: '定时唤醒', sub: '每天固定时刻', action: 'open', value: 'timers' },
      { id: 'memory', icon: ICONS.book, tone: 'orange', title: '人格记忆', sub: '人设与长期记忆', action: 'open', value: 'persona' },
      { id: 'stickers', icon: ICONS.image, tone: 'pink', title: '表情包库', sub: '收藏与自动收集', action: 'open', value: 'stickers' },
      { id: 'run', icon: ICONS.activity, tone: 'purple', title: '运行状态', sub: '连接 / 队列 / 内存', action: 'tab', value: 'run' },
      { id: 'settings', icon: ICONS.settings, tone: 'gray', title: '设置', sub: '回复节奏与权限', action: 'open', value: 'settings' },
      { id: 'groups', icon: ICONS.users, tone: 'blue', title: '群聊', sub: '最近群与群管理', action: 'open', value: 'groups' },
      { id: 'more', icon: ICONS.more, tone: 'gray', title: '更多功能', sub: '打开完整面板', action: 'open', value: 'groups' }
    ];
    return cards.concat(fillers.slice(0, Math.max(0, 12 - cards.length)));
  }

  function buildStickerCards() {
    const cards = state.stickers.slice(0, 12).map((s, i) => ({
      id: 'sticker:' + s.id,
      kind: 'sticker',
      title: s.name || '表情',
      sub: '点击发送',
      action: 'sticker',
      value: s.id,
      path: s.path || '',
      icon: STICKER_FALLBACK[i % STICKER_FALLBACK.length]
    }));
    const fillers = [
      { id: 'stickerLib', icon: ICONS.image, tone: 'pink', title: '表情包库', sub: '收藏与自动收集', action: 'open', value: 'stickers' },
      { id: 'addSticker', icon: ICONS.plus, tone: 'blue', title: '添加表情', sub: '在完整面板保存', action: 'open', value: 'stickers' },
      { id: 'autoCollect', icon: ICONS.sparkles, tone: 'purple', title: '自动收集', sub: '群友发的有梗图', action: 'open', value: 'stickers' },
      { id: 'recentSticker', icon: ICONS.clock, tone: 'green', title: '最近使用', sub: '最近发送的表情', action: 'open', value: 'stickers' },
      { id: 'allSticker', icon: ICONS.archive, tone: 'orange', title: '全部收藏', sub: '完整表情库', action: 'open', value: 'stickers' },
      { id: 'quickSend', icon: ICONS.send, tone: 'blue', title: '快速发消息', sub: '选群写一句', action: 'quickSend' },
      { id: 'groups', icon: ICONS.users, tone: 'blue', title: '群聊', sub: '最近群与群管理', action: 'open', value: 'groups' },
      { id: 'timers', icon: ICONS.clock, tone: 'green', title: '定时唤醒', sub: '每天固定时刻', action: 'open', value: 'timers' },
      { id: 'settings', icon: ICONS.settings, tone: 'gray', title: '设置', sub: '回复节奏与权限', action: 'open', value: 'settings' },
      { id: 'more', icon: ICONS.more, tone: 'gray', title: '更多功能', sub: '打开完整面板', action: 'open', value: 'groups' },
      { id: 'run', icon: ICONS.activity, tone: 'purple', title: '运行状态', sub: '连接 / 队列 / 内存', action: 'tab', value: 'run' },
      { id: 'back', icon: ICONS.chevronLeft, tone: 'gray', title: '完整面板', sub: '进入 QQ 机器人主页', action: 'open', value: 'stickers' }
    ];
    return cards.concat(fillers.slice(0, Math.max(0, 12 - cards.length)));
  }

  function buildRunCards() {
    const s = state.status || {};
    const token = s.token || state.token || {};
    const tokenOk = !!(token && token.expiresAt && Number(token.expiresAt) > Date.now());
    const mem = s.memoryUsedMB ? (Number(s.memoryUsedMB) + ' / ' + Number(s.memoryMaxMB || 0) + ' MB') : '—';
    const battery = state.battery || null;
    return [
      {
        id: 'run', icon: s.running ? ICONS.activity : ICONS.power,
        tone: s.running ? (s.connected ? 'green' : 'orange') : 'red',
        title: '运行状态',
        sub: s.running ? (s.connected ? '在线运行' : '已启动，未连接') : '已停止',
        badge: s.running ? '运行中' : '已停止',
        action: s.running ? 'stopRun' : 'startRun'
      },
      {
        id: 'gateway', icon: ICONS.wifi, tone: s.connected ? 'green' : 'orange',
        title: '网关连接', sub: s.connected ? '已连接' : (s.wsState === 'connecting' ? '连接中' : '未连接'),
        badge: s.connected ? '在线' : '离线', action: 'reconnect'
      },
      {
        id: 'token', icon: ICONS.key, tone: tokenOk ? 'blue' : 'red',
        title: '访问令牌', sub: tokenOk ? ('有效至 ' + timeShort(token.expiresAt)) : '需要刷新',
        badge: tokenOk ? '正常' : '刷新', action: 'open', value: 'connect'
      },
      {
        id: 'today', icon: ICONS.message, tone: 'blue', title: '今日消息',
        sub: Number(s.todayMessages || 0) + ' 条', badge: '今日', action: 'refresh'
      },
      {
        id: 'active', icon: ICONS.send, tone: 'purple', title: '主动发送',
        sub: Number(s.activeSentToday || 0) + ' 条', badge: '本地', action: 'open', value: 'settings'
      },
      {
        id: 'queue', icon: ICONS.queue, tone: 'orange', title: '事件队列',
        sub: Number(s.queueSize || 0) + ' 条' + (s.queueDropped ? ' · 丢弃 ' + s.queueDropped : ''),
        badge: Number(s.queueSize || 0) ? '待处理' : '空', action: 'refresh'
      },
      {
        id: 'processed', icon: ICONS.check, tone: 'green', title: '已处理事件',
        sub: Number(s.processed || 0) + ' 条', badge: '累计', action: 'refresh'
      },
      {
        id: 'memory', icon: ICONS.database, tone: 'blue', title: '内存占用',
        sub: mem, badge: s.lowMemory ? '偏高' : '正常', action: 'refresh'
      },
      {
        id: 'ai', icon: ICONS.robot, tone: 'purple', title: 'AI 模型',
        sub: s.aiModel || (s.aiEnabled === false ? '已关闭' : '未配置'),
        badge: s.hasAiKey ? '已配置' : '缺 Key', action: 'open', value: 'settings'
      },
      {
        id: 'battery', icon: ICONS.battery, tone: 'green', title: '电量',
        sub: battery ? (Number(battery.level || 0) + '%' + (battery.charging ? ' · 充电中' : '')) : '—',
        badge: '本机', action: 'refresh'
      },
      {
        id: 'logs', icon: ICONS.file, tone: 'purple', title: '运行日志',
        sub: '最近事件', badge: '查看', action: 'open', value: 'connect'
      },
      {
        id: 'settings', icon: ICONS.settings, tone: 'gray', title: '设置',
        sub: '回复节奏 / AI / 权限', badge: '配置', action: 'open', value: 'settings'
      }
    ];
  }

  function buildMoreCards() {
    return [
      { id: 'm-groups', icon: ICONS.shield, tone: 'blue', title: '群聊与禁言', sub: '群列表、成员、禁言、公告', action: 'open', value: 'groups' },
      { id: 'm-settings', icon: ICONS.settings, tone: 'red', title: '设置与拟人', sub: '回复节奏、AI、权限', action: 'open', value: 'settings' },
      { id: 'm-stickers', icon: ICONS.smile, tone: 'pink', title: '表情包库', sub: '收藏、自动收集、发送', action: 'open', value: 'stickers' },
      { id: 'm-timers', icon: ICONS.clock, tone: 'green', title: '定时唤醒', sub: '每天固定时刻', action: 'open', value: 'timers' },
      { id: 'm-accounts', icon: ICONS.user, tone: 'purple', title: '账号预设', sub: '多套 AppID / 配置', action: 'open', value: 'accounts' },
      { id: 'm-tools', icon: ICONS.list, tone: 'orange', title: '功能扩展', sub: '规则、指令、官方面板', action: 'open', value: 'tools' },
      { id: 'm-persona', icon: ICONS.book, tone: 'blue', title: '人格记忆', sub: '人设、长期记忆', action: 'open', value: 'persona' },
      { id: 'm-connect', icon: ICONS.wifi, tone: 'green', title: '接入运维', sub: 'Token、日志、审计', action: 'open', value: 'connect' },
      { id: 'm-groups2', icon: ICONS.users, tone: 'purple', title: '全部群聊', sub: '本机记录的全部群', action: 'open', value: 'groups' },
      { id: 'm-stickers2', icon: ICONS.image, tone: 'pink', title: '最近表情', sub: '收藏与最近使用', action: 'open', value: 'stickers' },
      { id: 'm-logs', icon: ICONS.file, tone: 'orange', title: '运行日志', sub: '最近事件与错误', action: 'open', value: 'connect' },
      { id: 'm-full', icon: ICONS.arrowUpRight, tone: 'gray', title: '完整面板', sub: '进入 QQ 机器人主页', action: 'open', value: 'groups' }
    ];
  }

  function buildTabCards() {
    switch (state.tab) {
      case 'messages': return buildMessageCards();
      case 'stickers': return buildStickerCards();
      case 'run': return buildRunCards();
      case 'more': return buildMoreCards();
      default: return buildChatCards();
    }
  }

  function currentCards() {
    const cards = buildTabCards();
    const q = state.query.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => ((c.title || '') + ' ' + (c.sub || '')).toLowerCase().indexOf(q) >= 0);
  }

  function cardHtml(c) {
    const value = c.value == null ? '' : c.value;
    const tone = c.tone || 'blue';
    let head;
    if (c.kind === 'sticker') {
      const src = fileUrl(c.path || '');
      head = '<span class="card-head"><span class="sticker-thumb"><span class="sticker-fallback">' + (c.icon || ICONS.smile) + '</span>' +
        (src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : '') + '</span></span>';
    } else {
      const avatar = c.avatar ? '<img src="' + esc(fileUrl(c.avatar)) + '" alt="" loading="lazy">' : '';
      head = '<span class="card-head"><span class="icon-box" data-tone="' + esc(tone) + '">' + (c.icon || '') + avatar + '</span>' +
        (c.badge ? '<span class="card-badge">' + esc(c.badge) + '</span>' : '') + '</span>';
    }
    return '<button type="button" class="card' + (c.kind === 'sticker' ? ' sticker-card' : '') + '"' +
      ' data-id="' + esc(c.id || '') + '" data-action="' + esc(c.action || '') + '" data-value="' + esc(value) + '"' +
      ' title="' + esc(c.title || '') + '">' + head +
      '<span class="card-text"><b class="card-title">' + esc(c.title || '') + '</b>' +
      '<small class="card-sub">' + esc(c.sub || '') + '</small></span></button>';
  }

  function renderCards(animate, dir) {
    const cards = currentCards();
    state.cardData = cards;
    if (!cards.length) {
      els.cardsGrid.innerHTML = '<div class="empty-card">' + ICONS.search +
        '<span>没有找到「' + esc(state.query) + '」</span></div>';
      return;
    }
    els.cardsGrid.innerHTML = cards.map(cardHtml).join('');
    if (animate) {
      const d = dir || 1;
      requestAnimationFrame(() => playCardsJelly(d));
    }
  }

  function updateRunCards() {
    if (state.tab !== 'run' || state.query) return;
    const cards = buildRunCards();
    const nodes = $$('.card', els.cardsGrid);
    cards.forEach((c, i) => {
      const el = nodes[i];
      if (!el) return;
      const title = $('.card-title', el);
      const sub = $('.card-sub', el);
      if (title) title.textContent = c.title || '';
      if (sub) sub.textContent = c.sub || '';
      let badge = $('.card-badge', el);
      if (c.badge) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'card-badge';
          const head = $('.card-head', el);
          if (head) head.appendChild(badge);
        }
        badge.textContent = c.badge;
      } else if (badge) {
        badge.remove();
      }
      el.dataset.action = c.action || '';
      el.dataset.value = c.value == null ? '' : c.value;
      el.dataset.id = c.id || '';
      if (c.id === 'run' || c.id === 'gateway' || c.id === 'token') {
        const box = $('.icon-box', el);
        if (box) {
          const key = c.id + ':' + c.tone + ':' + (c.icon === ICONS.activity ? 'a' : c.icon === ICONS.power ? 'p' : '');
          if (box.dataset.key !== key) {
            box.dataset.key = key;
            box.dataset.tone = c.tone;
            box.innerHTML = c.icon || '';
          }
        }
      }
    });
  }

  /* ---------------- 分类切换与 Q 弹动画 ---------------- */

  function renderTabs() {
    els.navTrack.innerHTML = '<div class="nav-pill" id="navPill" aria-hidden="true"></div>' +
      TABS.map((t, i) =>
        '<button type="button" class="nav-item' + (i === state.activeIndex ? ' active' : '') + '"' +
        ' data-tab="' + i + '" aria-label="' + esc(t.label) + '"' +
        (i === state.activeIndex ? ' aria-current="page"' : '') + '>' +
        '<span class="icon-box" data-tone="' + esc(t.tone) + '">' + t.icon + '</span>' +
        '<span class="nav-label">' + esc(t.label) + '</span></button>'
      ).join('');
    els.navPill = $("#navPill", els.navTrack);
    els.navItems = $$('.nav-item', els.navTrack);
  }

  function measurePill() {
    const item = els.navItems[state.activeIndex];
    if (!item || !els.navPill) return { x: 0, y: 0 };
    const trackRect = els.navTrack.getBoundingClientRect();
    const rect = item.getBoundingClientRect();
    els.navPill.style.width = rect.width + 'px';
    els.navPill.style.height = rect.height + 'px';
    return { x: rect.left - trackRect.left, y: rect.top - trackRect.top };
  }

  function applyPill() {
    if (!els.navPill) return;
    const speed = Math.hypot(spring.vx, spring.vy);
    const stretch = Math.min(speed * 0.00022, 0.15);
    const horiz = Math.abs(spring.vx) >= Math.abs(spring.vy);
    const sx = 1 + (horiz ? stretch * 0.85 : -stretch * 0.42);
    const sy = 1 + (horiz ? -stretch * 0.42 : stretch * 0.85);
    els.navPill.style.transform = 'translate3d(' + spring.x.toFixed(2) + 'px,' + spring.y.toFixed(2) + 'px,0) scale(' + sx.toFixed(3) + ',' + sy.toFixed(3) + ')';
  }

  function syncPillImmediate() {
    if (!els.navPill) return;
    const p = measurePill();
    spring.x = spring.tx = p.x;
    spring.y = spring.ty = p.y;
    spring.vx = spring.vy = 0;
    applyPill();
  }

  function wake() {
    if (rafId) return;
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function tick(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.032);
    lastTime = now;
    const stiffness = 460;
    const damping = 20;
    spring.vx += ((spring.tx - spring.x) * stiffness - spring.vx * damping) * dt;
    spring.vy += ((spring.ty - spring.y) * stiffness - spring.vy * damping) * dt;
    spring.x += spring.vx * dt;
    spring.y += spring.vy * dt;
    applyPill();
    const settled = Math.abs(spring.tx - spring.x) < 0.08 &&
      Math.abs(spring.ty - spring.y) < 0.08 &&
      Math.abs(spring.vx) < 0.08 &&
      Math.abs(spring.vy) < 0.08;
    if (settled) {
      spring.x = spring.tx;
      spring.y = spring.ty;
      spring.vx = spring.vy = 0;
      applyPill();
      rafId = 0;
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  function ensureItemVisible(item) {
    if (!item) return;
    const scroller = els.navScroll;
    const sr = scroller.getBoundingClientRect();
    const ir = item.getBoundingClientRect();
    if (isLandscape()) {
      if (ir.top < sr.top + 4) scroller.scrollBy({ top: ir.top - sr.top - 4, behavior: 'smooth' });
      else if (ir.bottom > sr.bottom - 4) scroller.scrollBy({ top: ir.bottom - sr.bottom + 4, behavior: 'smooth' });
    } else {
      if (ir.left < sr.left + 8) scroller.scrollBy({ left: ir.left - sr.left - 8, behavior: 'smooth' });
      else if (ir.right > sr.right - 8) scroller.scrollBy({ left: ir.right - sr.right + 8, behavior: 'smooth' });
    }
  }

  function playIconJelly(el) {
    const icon = el && el.querySelector('.icon-box');
    if (!icon || !icon.animate) return;
    if (icon._anim) icon._anim.cancel();
    icon._anim = icon.animate([
      { transform: 'scale(0.78, 0.82)' },
      { transform: 'scale(1.16, 1.12)', offset: 0.45 },
      { transform: 'scale(0.95, 0.96)', offset: 0.78 },
      { transform: 'scale(1, 1)' }
    ], { duration: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }

  function playCardsJelly(dir) {
    const cards = $$('.card', els.cardsGrid);
    if (!cards.length) return;
    const landscape = isLandscape();
    const cols = landscape ? 4 : 3;
    const dx = landscape ? dir * -8 : dir * 12;
    const dy = landscape ? dir * 18 : dir * -5;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      if (!card.animate) continue;
      if (card._anim) card._anim.cancel();
      const row = Math.floor(i / cols);
      const col = i % cols;
      const delay = (row * 24) + (col * 14);
      card._anim = card.animate([
        { opacity: 0.25, transform: 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(0.82,0.80) rotate(' + (dir * 1.8) + 'deg)' },
        { opacity: 1, transform: 'translate3d(' + (-dx * 0.12) + 'px,' + (-dy * 0.12) + 'px,0) scale(1.035,0.975) rotate(' + (-dir * 0.5) + 'deg)', offset: 0.58 },
        { opacity: 1, transform: 'translate3d(0,0,0) scale(0.985,1.015) rotate(0deg)', offset: 0.82 },
        { opacity: 1, transform: 'translate3d(0,0,0) scale(1,1) rotate(0deg)' }
      ], { duration: 520, delay, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' });
    }
  }

  function panelSquash(dir) {
    if (!els.panel || !els.panel.animate) return;
    if (els.panel._anim) els.panel._anim.cancel();
    els.panel._anim = els.panel.animate([
      { transform: 'scale(1, 1)' },
      { transform: dir > 0 ? 'scale(0.992, 1.007)' : 'scale(1.007, 0.993)' },
      { transform: 'scale(1, 1)' }
    ], { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
  }

  function switchTab(nextIndex) {
    if (!TABS[nextIndex]) return;
    if (nextIndex === state.activeIndex) {
      const item = els.navItems[state.activeIndex];
      playIconJelly(item);
      playCardsJelly(Math.random() > 0.5 ? 1 : -1);
      panelSquash(Math.random() > 0.5 ? 1 : -1);
      return;
    }
    const dir = nextIndex > state.activeIndex ? 1 : -1;
    state.activeIndex = nextIndex;
    state.tab = TABS[nextIndex].id;
    state.query = '';
    els.searchInput.value = '';
    els.navItems.forEach((el, i) => {
      el.classList.toggle('active', i === nextIndex);
      if (i === nextIndex) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    const activeEl = els.navItems[nextIndex];
    ensureItemVisible(activeEl);
    const p = measurePill();
    spring.tx = p.x;
    spring.ty = p.y;
    if (isLandscape()) spring.vy += dir * 95;
    else spring.vx += dir * 95;
    playIconJelly(activeEl);
    panelSquash(dir);
    renderCards(true, dir);
    wake();
  }

  function onResize() {
    cancelAnimationFrame(resizeTimer);
    resizeTimer = requestAnimationFrame(() => {
      syncPillImmediate();
      if (state.sheet) syncSheetTargets();
    });
  }

  function applyViewport() {
    const vv = window.visualViewport;
    let kb = 0;
    if (vv) kb = Math.max(0, window.innerHeight - vv.height - (vv.offsetTop || 0));
    document.documentElement.style.setProperty('--kb', Math.round(kb) + 'px');
    onResize();
  }

  /* ---------------- 操作面板 ---------------- */

  function targetChipsHtml(selectedId) {
    return '<div class="sheet-targets">' + state.groups.map((g) =>
      '<button type="button" class="target-chip' + (String(g.target) === String(selectedId) ? ' active' : '') + '"' +
      ' data-target="' + esc(g.target) + '">' + esc(g.title || '未命名群') + '</button>'
    ).join('') + '</div>';
  }

  function syncSheetTargets() {
    if (!state.sheet) return;
    const selected = state.sheet.targetId || '';
    $$('.target-chip', els.sheetBody).forEach((el) => {
      el.classList.toggle('active', String(el.dataset.target) === String(selected));
    });
  }

  function openSheet(title, html, sheet) {
    state.sheet = sheet;
    els.sheetTitle.textContent = title;
    els.sheetBody.innerHTML = html;
    els.sheet.classList.add('open');
    els.sheet.setAttribute('aria-hidden', 'false');
    els.sheetVeil.classList.add('open');
    els.sheet.scrollTop = 0;
  }

  function closeSheet() {
    if (!els.sheet.classList.contains('open')) return;
    els.sheet.classList.remove('open');
    els.sheet.setAttribute('aria-hidden', 'true');
    els.sheetVeil.classList.remove('open');
    state.sheet = null;
    setTimeout(() => {
      if (!state.sheet) els.sheetBody.innerHTML = '';
    }, 280);
  }

  function toast(message) {
    if (!message) return;
    els.toast.textContent = message;
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2300);
  }

  function openSendSheet() {
    if (!state.groups.length) {
      toast('还没有群聊记录');
      return;
    }
    const selected = state.target ? state.target.target : state.groups[0].target;
    state.sheet = { kind: 'send', targetId: selected };
    openSheet('快速发消息',
      targetChipsHtml(selected) +
      '<textarea class="sheet-textarea" id="sendText" placeholder="写一句要发送的话…" maxlength="2000"></textarea>' +
      '<label class="switch-row"><input type="checkbox" id="sendActive"><span>没有可回复的最近消息时，允许主动发送</span></label>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn-ghost" data-sheet-action="close">取消</button>' +
      '<button type="button" class="btn-primary" data-sheet-action="sendText">发送</button></div>',
      state.sheet);
    setTimeout(() => {
      const ta = $('#sendText', els.sheetBody);
      if (ta) ta.focus();
    }, 420);
  }

  function sendText() {
    const ta = $('#sendText', els.sheetBody);
    const text = ta ? String(ta.value || '').trim() : '';
    if (!text) {
      toast('先写一句要发送的话');
      return;
    }
    const group = findTarget(state.sheet && state.sheet.targetId);
    if (!group) {
      toast('先选择要发送的群');
      return;
    }
    const active = $('#sendActive', els.sheetBody);
    const res = call('sendMessage', JSON.stringify({
      kind: group.kind || 'group',
      targetId: group.target,
      content: text,
      confirmActive: !!(active && active.checked),
      addToContext: true
    }));
    if (res && res.ok) {
      state.target = targetOf(group);
      closeSheet();
      toast('已发送');
      setTimeout(() => {
        state.messages = call('listMessages', 40, '') || state.messages;
        if (state.tab === 'messages') renderCards(false);
      }, 350);
    } else {
      toast((res && res.message) || '发送失败');
    }
  }

  function openStickerSheet(stickerId) {
    if (!state.groups.length) {
      toast('还没有群聊记录');
      return;
    }
    const sticker = state.stickers.find((s) => String(s.id) === String(stickerId));
    if (!sticker) {
      toast('表情不存在');
      return;
    }
    const selected = state.target ? state.target.target : state.groups[0].target;
    const src = fileUrl(sticker.path || '');
    const fallback = STICKER_FALLBACK[Math.max(0, state.stickers.indexOf(sticker)) % STICKER_FALLBACK.length];
    state.sheet = { kind: 'sticker', targetId: selected, stickerId: sticker.id };
    openSheet('发送表情',
      targetChipsHtml(selected) +
      '<div class="sticker-preview">' + (src ? '<img src="' + esc(src) + '" alt="">' : '<span class="sticker-fallback">' + fallback + '</span>') + '</div>' +
      '<div class="sheet-note">表情会发到所选群。确保当前机器人动作是你想要的状态。</div>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn-ghost" data-sheet-action="close">取消</button>' +
      '<button type="button" class="btn-primary" data-sheet-action="sendSticker">发送</button></div>',
      state.sheet);
  }

  function sendSticker() {
    const sheet = state.sheet;
    if (!sheet || sheet.kind !== 'sticker') return;
    const sticker = state.stickers.find((s) => String(s.id) === String(sheet.stickerId));
    const group = findTarget(sheet.targetId);
    if (!sticker || !group) {
      toast('表情或群聊已不存在');
      return;
    }
    const res = call('sendSticker', JSON.stringify({
      stickerId: sticker.id,
      kind: group.kind || 'group',
      targetId: group.target,
      confirmActive: true,
      addToContext: true
    }));
    if (res && res.ok) {
      state.target = targetOf(group);
      closeSheet();
      toast('表情已发送');
      setTimeout(() => {
        state.messages = call('listMessages', 40, '') || state.messages;
        if (state.tab === 'messages') renderCards(false);
      }, 350);
    } else {
      toast((res && res.message) || '发送失败');
    }
  }

  function avatarHtml(item) {
    const name = (item && (item.title || item.title)) || '群';
    const letter = String(name).trim().charAt(0) || '群';
    const src = item && item.avatar ? fileUrl(item.avatar) : '';
    return '<div class="avatar"><span>' + esc(letter) + '</span>' + (src ? '<img src="' + esc(src) + '" alt="">' : '') + '</div>';
  }

  function openGroupSheet(targetId) {
    const group = findTarget(targetId);
    if (!group) {
      toast('这个群聊不在本机记录里');
      return;
    }
    state.sheet = { kind: 'group', targetId: group.target };
    openSheet(group.title || '未命名群',
      '<div class="group-hero">' + avatarHtml(group) +
      '<div><b>' + esc(group.title || '未命名群') + '</b><span>群 · 本机 ' + (group.count || 0) + ' 条消息</span></div></div>' +
      '<button type="button" class="sheet-row" data-sheet-action="groupSend">' +
      '<span class="icon-box" data-tone="blue">' + ICONS.send + '</span><span>发消息<small>手动代发一句</small></span><span class="chev">' + ICONS.chevronRight + '</span></button>' +
      '<button type="button" class="sheet-row" data-sheet-action="groupSticker">' +
      '<span class="icon-box" data-tone="pink">' + ICONS.smile + '</span><span>发表情<small>选一个表情发送</small></span><span class="chev">' + ICONS.chevronRight + '</span></button>' +
      '<button type="button" class="sheet-row" data-sheet-action="groupManage">' +
      '<span class="icon-box" data-tone="red">' + ICONS.shield + '</span><span>群管理<small>成员、禁言、公告、规则</small></span><span class="chev">' + ICONS.chevronRight + '</span></button>' +
      '<button type="button" class="sheet-row" data-sheet-action="groupOpen">' +
      '<span class="icon-box" data-tone="gray">' + ICONS.arrowUpRight + '</span><span>完整群面板<small>进入完整机器人页面</small></span><span class="chev">' + ICONS.chevronRight + '</span></button>',
      state.sheet);
  }

  function openStopSheet() {
    state.sheet = { kind: 'stop' };
    openSheet('停止机器人',
      '<div class="sheet-note">停止后机器人不再连接 QQ 网关，群消息也不会自动回复。悬浮窗会保留。</div>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn-ghost" data-sheet-action="close">先不停</button>' +
      '<button type="button" class="btn-danger" data-sheet-action="confirmStop">停止</button></div>',
      state.sheet);
  }

  function stopRun() {
    call('stop');
    closeSheet();
    toast('正在停止机器人…');
    setTimeout(refreshStatusNow, 650);
    setTimeout(refreshStatusNow, 1400);
  }

  function startRun() {
    call('start');
    toast('正在启动机器人…');
    setTimeout(refreshStatusNow, 900);
    setTimeout(refreshStatusNow, 1600);
  }

  function reconnect() {
    call('reconnect');
    toast('正在重连网关…');
    setTimeout(refreshStatusNow, 900);
    setTimeout(refreshStatusNow, 1600);
  }

  function refreshAll() {
    loadData();
    renderCards(false);
    toast('已刷新');
  }

  function openFull(section) {
    if (!B || typeof B.openQqPanel !== 'function') {
      toast('当前版本不支持打开完整面板');
      return;
    }
    const res = call('openQqPanel', section || 'groups');
    if (res && res.ok === false) toast(res.message || '打开完整面板失败');
  }

  function handleAction(action, value) {
    switch (action) {
      case 'tab': {
        const idx = TABS.findIndex((t) => t.id === value);
        if (idx >= 0) switchTab(idx);
        break;
      }
      case 'open': openFull(value || 'groups'); break;
      case 'quickSend': openSendSheet(); break;
      case 'group': openGroupSheet(value); break;
      case 'sticker': openStickerSheet(value); break;
      case 'refresh': refreshAll(); break;
      case 'startRun': startRun(); break;
      case 'stopRun': openStopSheet(); break;
      case 'toggleRun': {
        if (state.status && state.status.running) openStopSheet();
        else startRun();
        break;
      }
      case 'reconnect': reconnect(); break;
      default: break;
    }
  }

  function bind() {
    els.navTrack.addEventListener('click', (e) => {
      const item = e.target.closest('.nav-item');
      if (!item) return;
      switchTab(Number(item.dataset.tab));
    });

    els.cardsGrid.addEventListener('click', (e) => {
      const card = e.target.closest('.card');
      if (!card) return;
      handleAction(card.dataset.action, card.dataset.value);
    });

    els.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.query = String(els.searchInput.value || '').trim();
        renderCards(false);
      }, 70);
    });

    els.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        els.searchInput.blur();
      }
    });

    els.sheetClose.addEventListener('click', closeSheet);
    els.sheetVeil.addEventListener('click', closeSheet);

    els.sheetBody.addEventListener('click', (e) => {
      const chip = e.target.closest('.target-chip');
      if (chip && state.sheet) {
        state.sheet.targetId = chip.dataset.target;
        syncSheetTargets();
        return;
      }
      const btn = e.target.closest('[data-sheet-action]');
      if (!btn) return;
      const action = btn.dataset.sheetAction;
      if (action === 'close') { closeSheet(); return; }
      if (action === 'sendText') { sendText(); return; }
      if (action === 'sendSticker') { sendSticker(); return; }
      if (action === 'confirmStop') { stopRun(); return; }
      if (action === 'groupSend') {
        const id = state.sheet && state.sheet.targetId;
        const g = findTarget(id);
        if (g) state.target = targetOf(g);
        closeSheet();
        setTimeout(openSendSheet, 240);
        return;
      }
      if (action === 'groupSticker') {
        const id = state.sheet && state.sheet.targetId;
        const g = findTarget(id);
        if (g) state.target = targetOf(g);
        closeSheet();
        const idx = TABS.findIndex((t) => t.id === 'stickers');
        if (idx >= 0) setTimeout(() => switchTab(idx), 220);
        return;
      }
      if (action === 'groupManage') {
        openFull('groups');
        return;
      }
      if (action === 'groupOpen') {
        openFull('groups');
        return;
      }
    });

    els.navScroll.addEventListener('scroll', () => {
      const p = measurePill();
      spring.x = spring.tx = p.x;
      spring.y = spring.ty = p.y;
      spring.vx = spring.vy = 0;
      applyPill();
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeSheet();
    });

    document.addEventListener('error', (e) => {
      const t = e.target;
      if (t && t.tagName === 'IMG') t.style.display = 'none';
    }, true);

    window.addEventListener('resize', () => {
      applyViewport();
    }, { passive: true });

    window.addEventListener('orientationchange', () => {
      setTimeout(() => {
        applyViewport();
        syncPillImmediate();
        if (state.sheet) closeSheet();
      }, 140);
    });

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', applyViewport, { passive: true });
      window.visualViewport.addEventListener('scroll', applyViewport, { passive: true });
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        pollStatus();
        applyViewport();
      }
    });
  }

  function cache() {
    els.panel = $('#panel');
    els.navTrack = $('#navTrack');
    els.navScroll = $('#navScroll');
    els.cardsGrid = $('#cardsGrid');
    els.searchInput = $('#searchInput');
    els.sheet = $('#sheet');
    els.sheetVeil = $('#sheetVeil');
    els.sheetTitle = $('#sheetTitle');
    els.sheetBody = $('#sheetBody');
    els.sheetClose = $('#sheetClose');
    els.toast = $('#toast');
    els.botName = $('#botName');
    els.botSub = $('#botSub');
    els.botAvatarImg = $('#botAvatarImg');
    els.botAvatarText = $('#botAvatarText');
    els.statusChips = $('#statusChips');
  }

  function init() {
    cache();
    renderTabs();
    bind();
    loadData();
    renderCards(false);
    applyViewport();
    requestAnimationFrame(syncPillImmediate);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncPillImmediate);
    setTimeout(syncPillImmediate, 160);
    setTimeout(syncPillImmediate, 520);
    setInterval(pollStatus, 5000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
