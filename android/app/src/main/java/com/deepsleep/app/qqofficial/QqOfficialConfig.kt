package com.deepsleep.app.qqofficial

import android.content.Context
import org.json.JSONObject

/** QQ 官方机器人配置。完整 JSON 以密文形式保存在 Keystore 加密存储中。 */
object QqOfficialConfig {
    const val INTENT_GUILDS = 1 shl 0
    const val INTENT_GUILD_MEMBERS = 1 shl 1
    const val INTENT_GUILD_MESSAGES = 1 shl 9
    const val INTENT_GUILD_REACTIONS = 1 shl 10
    const val INTENT_DIRECT_MESSAGE = 1 shl 12
    const val INTENT_GROUP_AND_C2C = 1 shl 25
    const val INTENT_INTERACTION = 1 shl 26
    const val INTENT_MESSAGE_AUDIT = 1 shl 27
    const val DEFAULT_INTENTS = INTENT_GROUP_AND_C2C or INTENT_INTERACTION

    private const val SECURE_KEY = "config"
    private const val PREFS = "qq_official_meta"
    /** 旧版默认模型；升级时只有恰好等于它才迁移，用户自定义模型不动。 */
    private const val LEGACY_DEFAULT_AI_MODEL = "deepseek-chat"
    /** 官方 V4.1 Flash 的正确模型 ID 是 deepseek-flash；v4.1-flash 是第三方命名，仅用于迁移兼容。 */
    private const val WRONG_ALIAS_AI_MODEL = "deepseek-v4.1-flash"
    private const val DEFAULT_AI_MODEL = "deepseek-flash"
    private const val MIGRATE_AI_MODEL_KEY = "migrate_ai_model_v41_done"
    private const val MIGRATE_AI_ALIAS_KEY = "migrate_ai_model_flash_alias_done"
    private const val MIGRATE_DIGEST_KEY = "migrate_digest_10_60_done"
    // 当前面板所在群；用于修复旧版误填/漏填允许群导致机器人一直“群不在 allowedGroups”。

    private fun defaults(): JSONObject = JSONObject().apply {
        put("botName", "小眠")
        put("profileName", "")
        put("profileAvatar", "")
        put("appId", "")
        put("appSecret", "")
        put("env", "sandbox")
        put("intents", DEFAULT_INTENTS)
        put("shardIndex", 0)
        put("shardCount", 1)
        put("autoStart", true)
        put("persona", "你是「小眠」，一个住在手机里的 QQ 官方机器人。说话像真人：短句、口语、会接梗，但不每句都总结，不列 1234，不主动暴露你是 AI。\n"
            + "群聊和频道里只有被 @ 或被叫到才认真回，不抢话。你记得别人说过的事，但不要反复提。\n"
            + "你只能纯文本聊天、查资料或执行官方已授权的群管。不要假装能读写本机文件、执行命令或控制手机。")
        put("replyEnabled", true)
        put("c2cEnabled", true)
        put("groupEnabled", true)
        put("channelEnabled", true)
        put("groupMode", "smart")
        put("triggerPrefix", "")
        put("allowedGroups", "")
        put("allowedChannels", "")
        put("allowedUsers", "")
        put("ownerOpenids", "")
        put("adminOpenids", "")
        put("aiEnabled", true)
        put("aiBaseUrl", "https://api.deepseek.com")
        put("aiModel", DEFAULT_AI_MODEL)
        put("aiApiKey", "")
        put("aiFreeMode", false)
        put("visionModel", "")
        put("interjectFrequency", 20)
        put("stickerSendProbability", 30)
        put("autoStickerSave", true)
        put("autoStickerDailyLimit", 20)
        put("smartInterjectCooldownSec", 90)
        put("contextLimit", 20)
        put("maxReplyChars", 1800)
        put("temperature", 0.85)
        put("randomDelayMs", 500)
        put("minReplyIntervalMs", 2000)
        put("batchEnabled", true)
        put("batchSilenceMs", 3000)
        put("batchMaxMsgs", 10)
        put("digestEnabled", false)
        put("digestIntervalSec", 60)
        put("digestMaxMsgs", 10)
        put("digestMaxImages", 6)
        put("digestMentionsImmediate", true)
        put("highPassiveQuotaGroups", "")
        put("activeGroupDailyLimit", 1000)
        put("activeC2cDailyLimit", 4)
        put("allowAiRecall", false)
        put("welcomeEnabled", false)
        put("welcomeMessage", "你好，我是小眠。有什么想聊的？")
        put("accent", "violet")
        put("lowMemoryMode", "auto")
        put("panelIdC2c", "")
        put("panelIdGroup", "")
    }

    @Synchronized
    fun load(context: Context): JSONObject {
        val out = defaults()
        val raw = QqOfficialSecureStore.get(context, SECURE_KEY)
        if (!raw.isNullOrBlank()) {
            try {
                val saved = JSONObject(raw)
                val keys = saved.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    out.put(key, saved.get(key))
                }
            } catch (_: Throwable) {
                // 密文损坏时回到默认配置；不会回退到明文。
            }
        }
        // 机器人面板和主界面 localStorage 不互通。如果机器人还没单独填 AI Key，
        // 自动复用主应用共享过来的那一份；用户手动填过则永远以机器人自己的为准。
        applySharedMainAi(context, out)
        val cleaned = sanitize(out)
        // 一次性迁移：必须在 merge 完用户配置之后判断，且用独立标记避免反复覆盖。
        migrateLegacyDefaults(context, cleaned)
        return cleaned
    }

    private fun applySharedMainAi(context: Context, out: JSONObject) {
        if (out.optString("aiApiKey", "").isNotBlank()) return
        try {
            val raw = QqOfficialSecureStore.get(context, "main_ai_config") ?: return
            val main = JSONObject(raw)
            val key = main.optString("apiKey", "").trim()
            val model = main.optString("model", "").trim()
            val custom = main.optString("customModel", "").trim()
            // 主应用用免费节点时，QQ 机器人也走同一条原生 FreeApi，不再要求 Key。
            if (model == "free") out.put("aiFreeMode", true)
            if (key.isNotBlank()) {
                out.put("aiApiKey", key)
                val base = main.optString("baseUrl", "").trim().trimEnd('/')
                if (base.startsWith("https://") || base.startsWith("http://")) out.put("aiBaseUrl", base)
                if (model == "custom" && custom.isNotBlank()) out.put("aiModel", custom)
                else if (model.isNotBlank() && model != "free") out.put("aiModel", model)
                out.put("aiFreeMode", false)
            }
        } catch (_: Throwable) {
            // 共享配置损坏或不存在时，保持机器人自己的配置。
        }
    }

    /**
     * 旧默认值迁移（只跑一次）：
     * - aiModel 恰好等于旧默认 deepseek-chat（或曾写错的 deepseek-v4.1-flash）时改用官方新默认，自定义模型不覆盖；
     * - digestMaxMsgs/digestIntervalSec 恰好是旧默认 80/120 时改成 10/60。
     * groupMode 的 all→smart 在 sanitize 里做（旧“全部消息”随机插话语义已并入 smart）。
     */
    private fun migrateLegacyDefaults(context: Context, o: JSONObject) {
        try {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            var changed = false
            if (!prefs.getBoolean(MIGRATE_AI_MODEL_KEY, false)) {
                val model = o.optString("aiModel", "").trim()
                if (model == LEGACY_DEFAULT_AI_MODEL || model == WRONG_ALIAS_AI_MODEL) {
                    o.put("aiModel", DEFAULT_AI_MODEL)
                    changed = true
                }
                prefs.edit().putBoolean(MIGRATE_AI_MODEL_KEY, true).apply()
            }
            // 已经写过错误别名（deepseek-v4.1-flash）的配置也纠正为官方 ID。
            if (!prefs.getBoolean(MIGRATE_AI_ALIAS_KEY, false)) {
                if (o.optString("aiModel", "").trim() == WRONG_ALIAS_AI_MODEL) {
                    o.put("aiModel", DEFAULT_AI_MODEL)
                    changed = true
                }
                prefs.edit().putBoolean(MIGRATE_AI_ALIAS_KEY, true).apply()
            }
            if (!prefs.getBoolean(MIGRATE_DIGEST_KEY, false)) {
                if (o.optInt("digestMaxMsgs", 0) == 80) {
                    o.put("digestMaxMsgs", 10)
                    changed = true
                }
                if (o.optInt("digestIntervalSec", 0) == 120) {
                    o.put("digestIntervalSec", 60)
                    changed = true
                }
                prefs.edit().putBoolean(MIGRATE_DIGEST_KEY, true).apply()
            }
            if (changed) QqOfficialSecureStore.put(context, SECURE_KEY, sanitize(o).toString())
        } catch (_: Throwable) {
            // 迁移失败不阻断启动；标记已写入，避免反复覆盖用户之后的显式选择。
        }
    }

    @Synchronized
    fun save(context: Context, input: JSONObject) {
        val merged = load(context)
        val keys = input.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            merged.put(key, input.get(key))
        }
        QqOfficialSecureStore.put(context, SECURE_KEY, sanitize(merged).toString())
    }

    fun sanitize(o: JSONObject): JSONObject {
        try {
            o.put("intents", Math.max(0, o.optInt("intents", DEFAULT_INTENTS)))
            o.put("shardIndex", Math.max(0, o.optInt("shardIndex", 0)))
            o.put("shardCount", Math.max(1, Math.min(32, o.optInt("shardCount", 1))))
            o.put("contextLimit", Math.max(2, Math.min(60, o.optInt("contextLimit", 20))))
            o.put("maxReplyChars", Math.max(200, Math.min(2000, o.optInt("maxReplyChars", 1800))))
            o.put("temperature", Math.max(0.0, Math.min(1.5, o.optDouble("temperature", 0.85))))
            o.put("randomDelayMs", Math.max(0, Math.min(5000, o.optInt("randomDelayMs", 500))))
            o.put("minReplyIntervalMs", Math.max(0, Math.min(60000, o.optInt("minReplyIntervalMs", 2000))))
            o.put("batchSilenceMs", Math.max(0, Math.min(15000, o.optInt("batchSilenceMs", 3000))))
            o.put("batchMaxMsgs", Math.max(1, Math.min(50, o.optInt("batchMaxMsgs", 10))))
            o.put("digestIntervalSec", Math.max(10, Math.min(3600, o.optInt("digestIntervalSec", 60))))
            o.put("digestMaxMsgs", Math.max(1, Math.min(500, o.optInt("digestMaxMsgs", 10))))
            // 旧 groupMode=all（随机频率插话）统一并入 smart；mention 保留。
            val groupMode = o.optString("groupMode", "smart").trim().lowercase()
            o.put("groupMode", if (groupMode == "mention") "mention" else "smart")
            o.put("digestMaxImages", Math.max(1, Math.min(8, o.optInt("digestMaxImages", 6))))
            o.put("activeGroupDailyLimit", Math.max(0, Math.min(100000, o.optInt("activeGroupDailyLimit", 1000))))
            o.put("activeC2cDailyLimit", Math.max(0, Math.min(1000, o.optInt("activeC2cDailyLimit", 4))))
            o.put("interjectFrequency", Math.max(0, Math.min(100, o.optInt("interjectFrequency", 20))))
            o.put("stickerSendProbability", Math.max(0, Math.min(100, o.optInt("stickerSendProbability", 30))))
            o.put("autoStickerSave", o.optBoolean("autoStickerSave", true))
            o.put("autoStickerDailyLimit", Math.max(1, Math.min(100, o.optInt("autoStickerDailyLimit", 20))))
            o.put("smartInterjectCooldownSec", Math.max(0, Math.min(3600, o.optInt("smartInterjectCooldownSec", 90))))
            o.put("visionModel", o.optString("visionModel", "").trim().take(80))
            if (!"production".equals(o.optString("env"), true) && !"sandbox".equals(o.optString("env"), true)) {
                o.put("env", "sandbox")
            }
        } catch (_: Throwable) {}
        return o
    }

    /** 给 WebView 的配置：密钥永远不回传，只说明是否已保存。 */
    fun publicJson(context: Context): JSONObject {
        val o = load(context)
        val secret = o.optString("appSecret", "")
        val aiKey = o.optString("aiApiKey", "")
        try {
            o.put("appSecret", "")
            o.put("aiApiKey", "")
            o.put("hasAppSecret", secret.isNotBlank())
            o.put("hasAiApiKey", aiKey.isNotBlank())
            o.put("secretStorage", "Android Keystore AES-GCM")
        } catch (_: Throwable) {}
        return o
    }

    /** 保存来自 UI 的配置：留空密钥表示“保持不变”，避免误清空。 */
    @Synchronized
    fun saveFromUi(context: Context, input: JSONObject): JSONObject {
        val current = load(context)
        val next = JSONObject()
        val keys = input.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            when (key) {
                "appSecret", "aiApiKey" -> {
                    val value = input.optString(key, "")
                    if (value.isNotBlank()) next.put(key, value.trim())
                }
                else -> next.put(key, input.get(key))
            }
        }
        val appId = next.optString("appId", current.optString("appId", "")).trim()
        if (appId.isNotEmpty() && !Regex("^\\d{5,24}$").matches(appId)) {
            return JSONObject().put("ok", false).put("message", "AppID 应为开放平台上的纯数字 AppID")
        }
        routePrefix(next, "aiBaseUrl")
        val secretChanged = next.has("appSecret") && next.optString("appSecret", "") != current.optString("appSecret", "")
        val merged = JSONObject(current.toString())
        val nextKeys = next.keys()
        while (nextKeys.hasNext()) {
            val key = nextKeys.next()
            merged.put(key, next.get(key))
        }
        QqOfficialSecureStore.put(context, SECURE_KEY, sanitize(merged).toString())
        // AppID 或 AppSecret 任一变化都要清掉旧 Token，否则重连会一直复用失效 Token。
        if (appId != current.optString("appId", "") || secretChanged) QqOfficialApi.invalidateToken(context)
        return JSONObject().put("ok", true).put("config", publicJson(context))
    }

    /** 仅用于旧入口升级：保存原始字段（测试/内部）。 */
    fun saveRaw(context: Context, input: JSONObject) {
        save(context, input)
    }

    private fun routePrefix(o: JSONObject, key: String) {
        val url = o.optString(key, "").trim().trimEnd('/')
        if (url.isEmpty()) return
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            throw IllegalArgumentException("AI 接口地址需要以 http:// 或 https:// 开头")
        }
        o.put(key, url)
    }

    fun csvContains(csv: String?, value: String?): Boolean {
        if (csv.isNullOrBlank() || value.isNullOrBlank()) return false
        return csv.split(Regex("[,，\\s]+")).any { it.trim() == value.trim() }
    }

    fun csvList(csv: String?): List<String> =
        csv.orEmpty().split(Regex("[,，\\s]+")).map { it.trim() }.filter { it.isNotEmpty() }
}
