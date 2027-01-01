import { chromium } from '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/playwright/index.mjs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(process.cwd());
const panel = pathToFileURL(path.join(root, 'android/app/src/main/assets/qqofficial/index.html')).href;
const outDir = path.join(root, 'preview');
const output = path.join(outDir, 'qq-floating-panel-preview.png');

const now = Date.now();
const convs = [
  { kind: 'group', conversation: 'group:A1B2C3D4E5F60718293A4B5C6D7E8F90', target: 'A1B2C3D4E5F60718293A4B5C6D7E8F90', title: '摸鱼研究所', count: 128, lastAt: now - 120000 },
  { kind: 'group', conversation: 'group:B2C3D4E5F60718293A4B5C6D7E8F90A1', target: 'B2C3D4E5F60718293A4B5C6D7E8F90A1', title: '深夜代码互助', count: 64, lastAt: now - 3600000 },
  { kind: 'group', conversation: 'group:C3D4E5F60718293A4B5C6D7E8F90A1B2', target: 'C3D4E5F60718293A4B5C6D7E8F90A1B2', title: 'DeepSleep 测试群', count: 19, lastAt: now - 86400000 }
];
const histories = {
  [convs[0].conversation]: [
    { id: 101, role: 'user', content: '今晚谁开黑？', meta: 'sender:1234567890;msgid:preview-1', ts: now - 180000 },
    { id: 102, role: 'assistant', content: '我来，等我十分钟，先把手头的 bug 收个尾。', meta: 'manual:ai', ts: now - 60000 }
  ],
  [convs[1].conversation]: [
    { id: 201, role: 'user', content: '这个 UI 卡得有点奇怪', meta: 'sender:2468135790;msgid:preview-2', ts: now - 3700000 },
    { id: 202, role: 'assistant', content: '我看看，可能是重绘太多了。', meta: 'manual:ai', ts: now - 3600000 }
  ],
  [convs[2].conversation]: [
    { id: 301, role: 'user', content: '在吗，测试一下', meta: 'sender:1357924680;msgid:preview-3', ts: now - 86500000 },
    { id: 302, role: 'assistant', content: '在，发吧。', meta: 'manual:ai', ts: now - 86400000 }
  ]
};

const browser = await chromium.launch({ headless: true, executablePath: '/root/.cache/ms-playwright/chromium-1243/chrome-linux-arm64/chrome', args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 380, height: 660 }, deviceScaleFactor: 2, locale: 'zh-CN' });
const page = await context.newPage();
await page.addInitScript(({ convs, histories }) => {
  const cfg = {
    appId: '1029123456', hasAppSecret: true, botName: '眠眠', allowedGroups: '',
    groupMode: 'smart', digestEnabled: true, digestMaxMsgs: 10, digestIntervalSec: 180,
    hasAiApiKey: true, aiModel: 'deepseek-flash', aiBaseUrl: 'https://api.deepseek.com',
    autoStickerSave: true, autoStickerDailyLimit: 20, ownerOpenids: '', profileAvatar: ''
  };
  const status = { connected: true, running: true, wsState: 'online', botName: '眠眠', avatar: '' };
  const ok = (extra) => Object.assign({ ok: true }, extra || {});
  const bridge = {
    getTheme: () => ({ mode: 'dark' }),
    getConfig: () => cfg,
    status: () => status,
    tokenStatus: () => ({ ok: true, expiresAt: Date.now() + 3600000 }),
    capabilities: () => [],
    listConversations: () => convs,
    getHistory: (conv) => histories[conv] || [],
    getRules: () => [],
    featureCatalog: () => [],
    listStickers: () => [],
    listMemories: () => [],
    logs: () => [],
    listAudit: () => [],
    latestPassive: () => null,
    batteryStatus: () => ({ ok: true, level: 76, charging: false }),
    getGroupInfo: () => ({ ok: false, message: '预览模式' }),
    getGroupBotState: () => ({ ok: false, message: '预览模式' }),
    getGroupMembers: () => ({ ok: false, message: '预览模式' }),
    getGroupAnnounces: () => ({ ok: false, message: '预览模式' }),
    listOfficialPanels: () => [],
    saveConfig: (json) => { try { Object.assign(cfg, JSON.parse(json || '{}')); } catch (_) {} return ok({ config: cfg }); },
    saveProfile: () => ok({ config: cfg }),
    saveRules: () => ok(),
    testConnection: () => ok(),
    start: () => ok({ status }),
    stop: () => ok(),
    reconnect: () => ok(),
    manage: () => ({ ok: false, message: '预览模式' }),
    sendMessage: () => ({ ok: false, message: '预览模式' }),
    sendSticker: () => ({ ok: false, message: '预览模式' }),
    sendArk: () => ({ ok: false, message: '预览模式' }),
    sendLocalMedia: () => ({ ok: false, message: '预览模式' }),
    recallMessage: () => ({ ok: false, message: '预览模式' }),
    registerCommands: () => ok(),
    saveSticker: () => ok(),
    updateSticker: () => ok(),
    deleteSticker: () => ok(),
    addMemory: () => ok(),
    deleteMemory: () => ok(),
    exportData: () => ({ ok: false, message: '预览模式' }),
    clearLogs: () => ok(),
    openAppSettings: () => ok(),
    openOfficialPlatform: () => ok(),
    requestBatteryExemption: () => ok(),
    aiGenerateFeature: () => ({ ok: false, message: '预览模式' })
  };
  window.DeepSleepQqOfficial = bridge;
}, { convs, histories });

await page.goto(panel, { waitUntil: 'load' });
await page.addStyleTag({ content: '::-webkit-scrollbar{display:none!important} *{scrollbar-width:none!important}' });
await page.waitForSelector('#panel-groups');
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(600);
await page.screenshot({ path: output });
console.log(output);
await browser.close();
