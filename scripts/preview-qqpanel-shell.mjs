import { chromium } from '/usr/local/lib/node_modules/@deepseek-ai/dsh/node_modules/playwright/index.mjs';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const panel = pathToFileURL(path.join(root, 'android/app/src/main/assets/qqofficial/index.html')).href;
const shellPath = path.join(root, 'preview', '.panel-shell.html');
const output = path.join(root, 'preview', 'qq-floating-panel-incontext.png');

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

const shell = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  *{box-sizing:border-box}
  html,body{margin:0;width:390px;height:844px;overflow:hidden;background:#05050b;font-family:"Noto Sans CJK SC","Noto Sans SC",sans-serif}
  body{position:relative}
  .wallpaper{position:absolute;inset:0;background:
    radial-gradient(circle at 18% 10%,rgba(92,72,205,.55),transparent 40%),
    radial-gradient(circle at 88% 82%,rgba(20,128,180,.32),transparent 44%),
    radial-gradient(circle at 55% 45%,rgba(120,60,150,.18),transparent 50%),
    linear-gradient(160deg,#090713 0%,#111022 46%,#05050b 100%);}
  .wallpaper::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 50%,transparent 35%,rgba(0,0,0,.5) 100%)}
  .orb{position:absolute;border-radius:999px;filter:blur(28px);opacity:.22}
  .orb.a{width:220px;height:220px;left:-70px;top:40px;background:#7c5cff}
  .orb.b{width:260px;height:260px;right:-100px;bottom:80px;background:#1b9bd8}
  .statusbar{position:absolute;left:0;right:0;top:0;height:30px;display:flex;align-items:center;justify-content:space-between;padding:0 18px;color:#fff;font-size:11px;letter-spacing:.2px;opacity:.82;z-index:2}
  .statusbar .right{display:flex;gap:5px;align-items:center}
  .bar{width:16px;height:8px;border:1px solid rgba(255,255,255,.7);border-radius:2px;padding:1px}
  .bar i{display:block;height:100%;width:70%;background:#fff;border-radius:1px}
  .stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;z-index:3}
  .panel{position:relative;width:359px;height:608px;}
  .box{position:absolute;left:0;right:0;top:28px;bottom:0;border-radius:22px;overflow:hidden;
    background:rgba(13,11,26,.95);border:1px solid rgba(255,255,255,.20);
    box-shadow:0 26px 70px rgba(0,0,0,.62),0 0 0 1px rgba(0,0,0,.25);}
  .web{position:absolute;inset:0;width:100%;height:100%;border:0;background:#0D0B1A}
  .close{position:absolute;top:0;right:0;width:28px;height:28px;border-radius:50%;border:1px solid rgba(255,255,255,.33);
    background:rgba(30,23,48,.9);color:#fff;font:700 18px/26px system-ui,sans-serif;text-align:center;z-index:5;
    box-shadow:0 2px 8px rgba(0,0,0,.35);pointer-events:none}
  .hint{position:absolute;left:0;right:0;bottom:26px;text-align:center;color:rgba(255,255,255,.46);font-size:10px;letter-spacing:.3px;z-index:2}
</style></head><body>
  <div class="wallpaper"><div class="orb a"></div><div class="orb b"></div></div>
  <div class="statusbar"><span>16:39</span><span class="right"><span>5G</span><span class="bar"><i></i></span></span></div>
  <div class="stage"><div class="panel"><div class="box"><iframe class="web" src="${panel}"></iframe></div><div class="close">×</div></div></div>
</body></html>`;
fs.writeFileSync(shellPath, shell);

const browser = await chromium.launch({ headless: true, executablePath: '/root/.cache/ms-playwright/chromium-1243/chrome-linux-arm64/chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN' });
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
  window.DeepSleepQqOfficial = {
    getTheme: () => ({ mode: 'dark' }), getConfig: () => cfg, status: () => status,
    tokenStatus: () => ({ ok: true, expiresAt: Date.now() + 3600000 }), capabilities: () => [],
    listConversations: () => convs, getHistory: (conv) => histories[conv] || [],
    getRules: () => [], featureCatalog: () => [], listStickers: () => [], listMemories: () => [],
    logs: () => [], listAudit: () => [], latestPassive: () => null,
    batteryStatus: () => ({ ok: true, level: 76, charging: false }),
    getGroupInfo: () => ({ ok: false, message: '预览模式' }), getGroupBotState: () => ({ ok: false, message: '预览模式' }),
    getGroupMembers: () => ({ ok: false, message: '预览模式' }), getGroupAnnounces: () => ({ ok: false, message: '预览模式' }),
    listOfficialPanels: () => [], saveConfig: (json) => { try { Object.assign(cfg, JSON.parse(json || '{}')); } catch (_) {} return ok({ config: cfg }); },
    saveProfile: () => ok({ config: cfg }), saveRules: () => ok(), testConnection: () => ok(), start: () => ok({ status }), stop: () => ok(), reconnect: () => ok(),
    manage: () => ({ ok: false, message: '预览模式' }), sendMessage: () => ({ ok: false, message: '预览模式' }), sendSticker: () => ({ ok: false, message: '预览模式' }),
    sendArk: () => ({ ok: false, message: '预览模式' }), sendLocalMedia: () => ({ ok: false, message: '预览模式' }), recallMessage: () => ({ ok: false, message: '预览模式' }),
    registerCommands: () => ok(), saveSticker: () => ok(), updateSticker: () => ok(), deleteSticker: () => ok(),
    addMemory: () => ok(), deleteMemory: () => ok(), exportData: () => ({ ok: false, message: '预览模式' }), clearLogs: () => ok(),
    openAppSettings: () => ok(), openOfficialPlatform: () => ok(), requestBatteryExemption: () => ok(), aiGenerateFeature: () => ({ ok: false, message: '预览模式' })
  };
}, { convs, histories });

await page.goto(pathToFileURL(shellPath).href, { waitUntil: 'load' });
const frame = page.frames().find((f) => f.url().includes('/qqofficial/index.html'));
await frame.waitForSelector('#panel-groups');
await frame.evaluate(() => document.fonts.ready);
await page.waitForTimeout(900);
await page.screenshot({ path: output });
fs.unlinkSync(shellPath);
console.log(output);
await browser.close();
