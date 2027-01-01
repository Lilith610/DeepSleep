# QQ 官方机器人模块

本模块只接入腾讯 QQ 官方机器人开放平台：`https://api.bot.qq.com`（正式）、
`https://sandbox.api.sgroup.qq.com`（沙箱）、官方 `access_token` 接口与官方 WebSocket 事件网关。
不内置 NapCat / OneBot / SnowLuma / 容器 / QQ 二进制，不模拟个人 QQ，不包含 x86_64 Node 或 `wrapper.node`。

## 架构

```text
android/app/src/main/java/com/deepsleep/app/qqofficial/
  QqOfficialConfig.kt        AppID/AppSecret/intents/环境/人设/模型配置
  QqOfficialSecureStore.kt   Android Keystore AES-GCM 加密存储
  QqOfficialApi.kt           官方 REST、Token 加密缓存、被动回复计数、媒体/群管接口
  QqOfficialGateway.kt       单 WebSocket、op10/1/11、identify/resume、退避重连
  QqOfficialEventQueue.kt    256 容量有界队列 + 30 分钟去重
  QqOfficialService.kt       前台服务、消息处理、AI/规则调度、状态与内存指标
  QqOfficialBridge.kt        WebView ↔ 原生唯一 JS 接口
  QqOfficialStore.kt         SQLite：chats/messages/events/audit/memories/personas/stats
  QqOfficialRules.kt         本地正则规则引擎
  QqOfficialAiClient.kt      DeepSeek / OpenAI 兼容 BYOK 调用
  QqOfficialStickerCollector.kt  群图智能收藏表情包（AI 判断/打标/注释）
  QqOfficialActivity.kt      独立面板 Activity
  QqOfficialBootReceiver.kt  可选开机自启
  ../BotFloatingService.java 机器人悬浮球/管理面板（任意应用上层）
  QqOfficialLog.kt           600 条环形日志 + 脱敏
  QqOfficialHttp.kt          全局单 OkHttpClient/连接池
android/app/src/main/assets/qqofficial/
  index.html / qqofficial.css / qqofficial.js
```

## 官方能力映射

| 能力 | 状态 | 说明 |
|---|---|---|
| access_token 获取/刷新 | 已实现 | Keystore 加密缓存，过期前约 60 秒刷新 |
| WebSocket 网关 | 已实现 | intents、心跳、seq、resume、指数退避 + 抖动 |
| C2C 单聊 / 群 @ / 频道 @ / 频道私信 | 已实现 | 被动回复，按官方时效与次数限制 |
| interaction 按钮/快捷菜单 | 已实现 | type 11/12 自动 PUT 回调 |
| 主动消息 | 已实现但受限 | 需用户/群/频道允许；官方不提供剩余额度查询 |
| 图片/视频/语音/文件 | 已实现 URL 上传 | 官方 `files` + `msg_type=7`，不支持本地大文件直传 |
| Markdown | 条件实现 | `msg_type=2`；账号需有对应权限 |
| 群信息/成员/公告查询 | 条件实现 | 群信息、群公告可查；群成员列表官方标注“内邀接入中”，未获权限会返回 11253 |
| 群禁言/解除 | 已实现 | 需机器人是群管理员；最大 30 天 |
| 群批量移除 | 已实现 | 需群主授予「移除群成员」 |
| 群入群审批 / 黑名单 | 已实现 | 需管理员权限；白名单 + CONFIRM 确认 |
| 频道禁言/全员禁言/角色 | 已实现 | 需频道管理员授权 |
| 群全员禁言 | 官方未开放 | 按钮灰显并说明 |
| 群设置管理员 | 官方未开放 | 按钮灰显并说明 |
| 群公告发布/删除 | 官方未开放 | 只读；界面说明 |
| 群/单聊消息编辑 | 官方未提供 | 频道支持编辑，本模块已实现频道编辑 |
| 表情包发送 / 自动收藏 | 已实现 | AI 按概率使用本机表情库；群友发图时 AI 判断是否收藏并自动打标/注释 |
| 表情回应 | 客户端未接入 | 能力表灰显说明 |
| Ark / 按钮菜单编辑 | 客户端未接入 | 官方能力存在，但当前未提供模板/按钮编辑器，界面灰显 |
| 本机 shell/root/Shizuku/ADB | 未开放 | 群聊/普通私聊永久禁用；本版本没有执行入口 |

## 发送可靠性（对齐参考仓库 dsh-qqbot）

- **失败诊断**：每次消息请求日志包含环境、完整 URL（不含 Token）、被动/主动模式、`msg_id`、`msg_seq`、HTTP 状态、`code`、`err_code`、`trace_id` 与脱敏请求体；成功也会记录 `response_id`。
- **被动额度**：单聊 4 条；普通群 5 条；高配额群 48 条（官方资格上限 50，参考仓库保守留 2 条余量）。高配额来源：配置 `highPassiveQuotaGroups`（群 openid，逗号分隔，支持 `*`），未配置时用 `ownerOpenids` 首位探测其是否为群主/管理员；结果缓存 10 分钟。
- **msg_seq**：同一被动凭据每次请求都推进 `msg_seq`，包括失败；Token 失效（401/40011027）只刷新后换新 `msg_seq` 重试一次，不复用旧值。
- **只对明确失败降级**：仅被动窗口过期/次数用尽（含本地计数）才去掉 `msg_id` 转主动；其他 4xx 不盲目转主动。
- **主动发送闸门**：发送前查群/用户 `allow_proactive_msg`，并检查本地当日额度；默认单聊 4 条/日、群 1000 条/日，可用 `activeC2cDailyLimit` / `activeGroupDailyLimit` 调整；未授权或额度为 0 立即停止并写日志。
- **禁止重复投递**：消息 POST 遇到网络异常不自动重放；分片、引用失败重试都有上限。
- **缓存失效**：`GROUP_MEMBER_ROLE_CHANGE`、`GROUP_BOT_PERMISSION_CHANGE`、`GROUP_RECV_SCOPE_CHANGE` 到达时清理该群 `bot_state`/高配额缓存。

## 群聊参与模式

- **@ / 前缀（mention）**：只有 @ 机器人、消息以触发前缀开头，或正文以 `/` 开头的官方指令才进入规则；最省 Token，不想让机器人主动插话时选它。
- **智能插话（smart）**：默认模式，不再有“随机插话/全部消息”。非 @ 消息先聚合，再由 AI 结合上下文决定是否接话；适合时自然接一句，不适合时输出 `[SILENT]`。智能插话属于主动发言，必须先有群的主动消息权限；没有权限时不会发群，消息仍入库，等 @ 时再读上下文。
- **消息汇总（digest）**：非 @ 群消息每 N 条（`digestMaxMsgs`，默认 10，1–500）或最多等 `digestIntervalSec` 秒汇总一次；图片/表情会带上 QQ 地址并交给识图，再连同汇总文本交给 AI。有主动权限时由 AI 回复；没有主动权限时不调用 AI、不发群，只把汇总写进本地上下文（`meta=digestcontext`），下次 @ 时随历史读入。
- 未 @ 时收到消息，需要在手机 QQ 的群里打开「获取群内全部消息」。@ 与前缀必回，智能插话受主动权限限制。
- 每个群是否允许自动回复由「群 / 频道」页的群聊白名单控制；未勾选的群仍会入库和显示，但不会自动回复。

## 群管理能力边界

- **群成员列表 / 成员信息**：官方文档标注“该能力正在内邀接入中”。未获内邀返回 `11253`；应用会把本机收到过群消息的发言人记进本地名册（`group_members`），官方接口失败时群管理页回退显示这些“聊过”的成员，补昵称、最近发言时间和消息数。名册不等于官方完整成员列表。
- **群公告**：官方群接口目前只提供 `GET /v2/groups/{group_openid}/announces` 查询列表，没有发布/删除接口。群管理页可查看现有公告；发布群公告需在 QQ 客户端操作。频道公告是另一套接口，不适用于 QQ 群。
- **@全体成员**：文本消息中嵌入 `<qqbot-at-everyone />`；要求机器人是该群管理员，且每个群每天只能发送 1 次。群管理页提供发送入口，发送前会二次确认，并在成功后记录本机当天已发。
- **群待办**：当前官方 QQ 群机器人接口未提供，客户端无法创建或修改群待办。
- 群全员禁言、设置/取消群管理员仍属官方未开放能力。

## 安全与隐私

- AppSecret、access_token、AI API Key 使用 Android Keystore AES-GCM；`getConfig()` 不回传密钥明文。
- 日志统一经过脱敏，不记录完整 Token/Key；导出文件不含密钥。
- 群聊/频道/普通私聊只用于聊天、查资料和官方已授权群管，不接入本机工具。
- 群管写操作：本地管理员白名单 + 两次操作（按钮 → 输入 CONFIRM）+ 审计日志。
- 不向任何服务器上传本地数据。AI 请求只发送到用户自己配置的 OpenAI 兼容端点。
- 自动收藏表情包只保存群友发来的图片/动图；先由视觉模型描述，再由 AI 判断是否值得收藏并生成名称/标签/注释；相同字节图片按 SHA-256 去重，单张 ≤5MB；每日最多 20 张（`autoStickerDailyLimit`），免费节点不看图、不自动收藏。
- 机器人悬浮球是独立前台服务，需要「显示在其他应用上层」权限；通知栏可停止，关闭后移除所有悬浮窗口。

## 测试步骤

1. 安装 `apk/DeepSleep-debug.apk`，打开 DeepSleep → 设置 → QQ 官方机器人。
2. 到 https://q.qq.com/ 创建机器人，取得 AppID/AppSecret；在沙箱里添加测试群/频道。
3. 「连接」填 AppID/AppSecret，环境选沙箱，保持「群聊与单聊事件」+「互动事件」；保存。
4. 点「测试 Token + 网关」，应返回 Token 与网关地址；再点「启动机器人」。
5. 总览应显示在线、心跳时间、Token 缓存；查看「日志 / 审计」。
6. 在沙箱群 @ 机器人；「消息与事件」看到事件和被动回复。未配置 AI Key 时不会自动聊天。
7. 「人设 / 模型」填 DeepSeek/OpenAI 兼容 Key，点测试 AI；默认模型为 `deepseek-flash`（官方 API 的 V4.1 Flash），思考模式默认关闭；保存；再次 @ 测试聊天。
8. 点开事件卡片查看原始 JSON，用「用此 msg_id 手动回复」测试被动回复；不填 msg_id 时需勾选主动消息确认。
9. 「群 / 频道」选择群，查看成员/权限；官方成员接口返回 11253 时，会显示本地“聊过”的成员名册。在「人设/模型 → 管理员白名单」填自己的 OpenID（不填时模型会明确说尚未登记主人）后，测试禁言/解除/移除/审批/黑名单。
10. 用长文本测试分片；查看日志中的 msg_seq 与失败原因。
11. 「日志 / 审计」导出，确认导出文件路径与脱敏。

## 已知限制

- 主动消息剩余额度官方没有查询接口，本应用只显示本地发送数，不虚报剩余额度。
- QQ 群全员禁言、设管理员、发布公告：官方群接口未开放，按要求灰显。
- 群/单聊消息编辑官方未提供；频道可编辑。表情回应与 Ark/按钮编辑器当前未接入，能力表灰显。
- 富媒体仅支持官方 URL 上传路径，不从相册选择本地文件，也不在本地缓存大图/视频；表情包收藏缓存的小图（≤5MB）是唯一例外。
- 群成员列表每页 30 条，支持「加载更多」；频道成员列表一次性最多 100 条。官方接口失败时群管理页回退本地已聊成员名册，不完整但可用于禁言/踢人。
- 管理员白名单是本地配置，用于防止误操作/群聊提权，不等同于 QQ 身份认证；最终权限仍以腾讯官方接口为准。
- 群成员列表可能返回 `11253 应用无接口访问权限`，这是官方内邀限制，不是代码或配置问题。
- 群公告只能查询，不能发布/删除；群待办没有官方群机器人接口；@全体成员受“机器人管理员 + 每群每日 1 次”限制。
- 频道能力需在开放平台获授权并订阅对应 intents；未授权时鉴权或接口会失败，UI 会显示原因。

## 性能与内存验证

- 连接：日志中只有一个网关连接；断网后观察退避间隔（2s → 4s → … → 最多 60s + 随机抖动）。
- 事件队列：总览显示队列长度/丢弃数；大量事件时 queue 上限 256，超过会丢最旧并写日志。
- 内存：总览显示 used/max MB；低内存或 used/max > 82% 时自动添加 `no-blur`，必要时清理事件/消息缓存。
- 存储：数据库消息每会话最多 160 条；事件 2500 条、审计 1500 条自动裁剪。
- 媒体：URL 直传，不把二进制读入 WebView；不在本地缓存大文件。
- UI：列表使用 `content-visibility:auto` + 分页；日志限制 450 行；页面隐藏时停止 4 秒状态轮询。
- 前台服务：通知栏低频刷新（状态变化或至少 5 秒/60 秒节流）；退出面板后机器人继续运行。
