package com.deepsleep.app.qqofficial

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import android.webkit.JavascriptInterface
import com.deepsleep.app.BotFloatingService
import com.deepsleep.app.core.Store
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter

/** qqofficial/index.html ↔ 官方机器人服务、配置、存储、官方 API 的唯一桥。 */
class QqOfficialBridge(private val context: Context) {
    init { QqOfficialLog.init(context) }
    private val store by lazy { QqOfficialStore(context) }
    private val config get() = QqOfficialConfig.load(context)
    private val api by lazy { QqOfficialApi(context) { config } }
    private val ai by lazy { QqOfficialAiClient(context) }

    private fun result(result: QqApiResult): JSONObject = JSONObject().apply {
        put("ok", result.ok)
        put("status", result.status)
        put("code", result.code)
        put("message", result.message)
        put("data", result.json ?: JSONObject.NULL)
        put("raw", if (result.ok) "" else result.raw.take(1800))
    }

    private fun err(message: String, code: String = "ERROR"): JSONObject =
        JSONObject().put("ok", false).put("message", message).put("code", code)

    @JavascriptInterface
    fun getConfig(): String = QqOfficialConfig.publicJson(context).toString()

    /** 与 DeepSleep 主界面共用同一个原生主题模式，不再让机器人页单独切主题。 */
    @JavascriptInterface
    fun getTheme(): String {
        return JSONObject().put("mode", Store.themeMode).put("accent", Store.accent).toString()
    }

    private fun decodeDataUrl(dataUrl: String): Pair<ByteArray, String>? {
        try {
            val comma = dataUrl.indexOf(',')
            if (!dataUrl.startsWith("data:") || comma <= 0) return null
            val head = dataUrl.substring(5, comma)
            val mime = head.substringBefore(';').ifBlank { "application/octet-stream" }
            val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
            return bytes to mime
        } catch (_: Throwable) { return null }
    }

    private fun extFromMime(mime: String, fallback: String): String {
        return when (mime.lowercase()) {
            "image/png" -> "png"
            "image/jpeg", "image/jpg" -> "jpg"
            "image/gif" -> "gif"
            "image/webp" -> "webp"
            "audio/mpeg", "audio/mp3" -> "mp3"
            "audio/wav", "audio/x-wav" -> "wav"
            "audio/ogg" -> "ogg"
            "audio/silk" -> "silk"
            "video/mp4" -> "mp4"
            else -> fallback
        }
    }

    /** 本地显示名/头像覆盖。QQ 开放平台未提供修改机器人资料的 OpenAPI，官方资料仍需到平台改。 */
    @JavascriptInterface
    fun saveProfile(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val next = JSONObject()
            if (o.has("name")) next.put("profileName", o.optString("name", "").trim().take(40))
            val dataUrl = o.optString("avatarDataUrl", "")
            if (dataUrl.isNotBlank()) {
                val decoded = decodeDataUrl(dataUrl) ?: return err("头像数据格式无效").toString()
                val bytes = decoded.first
                if (bytes.size > 2 * 1024 * 1024) return err("头像请小于 2MB").toString()
                val dir = File(context.filesDir, "qqofficial").apply { if (!exists()) mkdirs() }
                val ext = extFromMime(decoded.second, "png")
                val file = File(dir, "bot-avatar." + ext)
                file.writeBytes(bytes)
                next.put("profileAvatar", "file://" + file.absolutePath)
                QqOfficialLog.add("本机机器人头像已更新（不修改 QQ 官方资料）")
            }
            val res = QqOfficialConfig.saveFromUi(context, next)
            if (res.optBoolean("ok", false)) QqOfficialService.instance?.reloadConfig()
            res.toString()
        } catch (t: Throwable) {
            err("保存资料失败：${t.message ?: t.javaClass.simpleName}").toString()
        }
    }

    /** 悬浮窗快捷入口：收起悬浮窗，打开完整面板并定位到对应分类。 */
    @JavascriptInterface
    fun openQqPanel(section: String): String {
        return try {
            BotFloatingService.hidePanelForBridge()
            val intent = Intent(context, QqOfficialActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra("panel", section.ifBlank { "groups" })
            }
            context.startActivity(intent)
            JSONObject().put("ok", true).toString()
        } catch (t: Throwable) {
            err("无法打开完整面板：${t.message ?: t.javaClass.simpleName}").toString()
        }
    }

    @JavascriptInterface
    fun openOfficialPlatform(): String {
        return try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse("https://q.qq.com/")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            JSONObject().put("ok", true).toString()
        } catch (t: Throwable) {
            err("无法打开 QQ 开放平台：${t.message}").toString()
        }
    }

    /* ------------------------------ 表情包图库 ------------------------------ */

    @JavascriptInterface
    fun listStickers(query: String): String = store.stickers(query).toString()

    @JavascriptInterface
    fun saveSticker(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val decoded = decodeDataUrl(o.optString("dataUrl", "")) ?: return err("图片数据格式无效").toString()
            val bytes = decoded.first
            if (bytes.isEmpty()) return err("图片为空").toString()
            if (bytes.size > 5 * 1024 * 1024) return err("表情图片需小于 5MB（官方本地直传硬限制）").toString()
            val dir = File(context.filesDir, "qqofficial/stickers").apply { if (!exists()) mkdirs() }
            val ext = extFromMime(decoded.second, "png")
            val file = File(dir, "sticker-" + System.currentTimeMillis() + "-" + (0..9999).random() + "." + ext)
            file.writeBytes(bytes)
            val name = o.optString("name", "").ifBlank { file.nameWithoutExtension }.take(80)
            val id = store.addSticker(name, decoded.second, file.absolutePath, o.optString("tags", ""), o.optString("note", ""), bytes.size.toLong())
            if (id <= 0) {
                file.delete()
                return err("写入表情库失败").toString()
            }
            JSONObject().put("ok", true).put("sticker", store.sticker(id) ?: JSONObject()).toString()
        } catch (t: Throwable) {
            err("保存表情失败：${t.message ?: t.javaClass.simpleName}").toString()
        }
    }

    @JavascriptInterface
    fun updateSticker(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val id = o.optLong("id", 0L)
            if (id <= 0) return err("缺少表情 id").toString()
            val ok = store.updateSticker(id, o.optString("name", ""), o.optString("tags", ""), o.optString("note", ""))
            JSONObject().put("ok", ok).put("sticker", store.sticker(id) ?: JSONObject()).toString()
        } catch (t: Throwable) { err("更新表情失败：${t.message}").toString() }
    }

    @JavascriptInterface
    fun deleteSticker(id: Long): String {
        return try {
            val old = store.deleteSticker(id)
            if (old != null) {
                try { File(old.optString("path", "")).delete() } catch (_: Throwable) {}
            }
            JSONObject().put("ok", old != null).toString()
        } catch (t: Throwable) { err("删除表情失败：${t.message}").toString() }
    }

    @JavascriptInterface
    fun sendSticker(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val id = o.optLong("stickerId", 0L)
            val kind = o.optString("kind", "group")
            val target = o.optString("targetId", "").trim()
            val msgId = o.optString("msgId", "").trim()
            if (kind.isBlank() || target.isBlank()) return err("缺少会话类型或目标").toString()
            if (msgId.isBlank() && !o.optBoolean("confirmActive", false)) return err("主动表情消息需先勾选确认").toString()
            val sticker = store.sticker(id) ?: return err("表情不存在").toString()
            val file = File(sticker.optString("path", ""))
            if (!file.exists()) return err("表情文件已丢失").toString()
            val res = api.sendMediaData(kind, target, 1, file.readBytes(), file.name, msgId = msgId)
            if (res.ok) {
                val title = store.chat("$kind:$target")?.optString("title", "") ?: ""
                val sentId = try { (res.json as? JSONObject)?.optString("id", "") ?: "" } catch (_: Throwable) { "" }
                val meta = (if (msgId.isBlank()) "manual:sticker:active" else "manual:sticker:passive") +
                    (if (o.optBoolean("addToContext", true)) "" else ";noctx") +
                    (if (sentId.isNotBlank()) ";msgid:$sentId" else "")
                store.addMessage("$kind:$target", "assistant", "[表情] ${sticker.optString("name", "")}", meta, kind, target, title, "")
                if (msgId.isBlank()) store.bumpActive()
            }
            result(res).toString()
        } catch (t: Throwable) { err("发送表情失败：${t.message}").toString() }
    }

    /* ------------------------------ 本地音频/媒体 ------------------------------ */

    @JavascriptInterface
    fun sendLocalMedia(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val kind = o.optString("kind", "")
            val target = o.optString("targetId", "").trim()
            val msgId = o.optString("msgId", "").trim()
            val fileType = o.optInt("fileType", 3)
            val fileName = o.optString("fileName", "audio.mp3").ifBlank { "audio.mp3" }
            if (kind.isBlank() || target.isBlank()) return err("缺少会话类型或目标").toString()
            if (msgId.isBlank() && !o.optBoolean("confirmActive", false)) return err("主动媒体消息需先勾选确认").toString()
            val decoded = decodeDataUrl(o.optString("dataUrl", "")) ?: return err("媒体数据格式无效").toString()
            val bytes = decoded.first
            if (bytes.size > 5 * 1024 * 1024) return err("本地文件需小于 5MB；更大文件请用公网 URL").toString()
            val res = api.sendMediaData(kind, target, fileType, bytes, fileName, msgId = msgId)
            if (res.ok) {
                val title = store.chat("$kind:$target")?.optString("title", "") ?: ""
                val sentId = try { (res.json as? JSONObject)?.optString("id", "") ?: "" } catch (_: Throwable) { "" }
                val label = when (fileType) { 2 -> "[视频]"; 3 -> "[语音]"; 4 -> "[文件]"; else -> "[图片]" }
                val meta = (if (msgId.isBlank()) "manual:media:active" else "manual:media:passive") +
                    (if (o.optBoolean("addToContext", true)) "" else ";noctx") +
                    (if (sentId.isNotBlank()) ";msgid:$sentId" else "")
                store.addMessage("$kind:$target", "assistant", "$label $fileName", meta, kind, target, title, "")
                if (msgId.isBlank()) store.bumpActive()
            }
            result(res).toString()
        } catch (t: Throwable) { err("本地媒体发送失败：${t.message}").toString() }
    }

    /* ------------------------------ Ark / XML 卡片 ------------------------------ */

    @JavascriptInterface
    fun sendArk(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val kind = o.optString("kind", "")
            val target = o.optString("targetId", "").trim()
            val ark = o.optJSONObject("ark") ?: return err("缺少 ark 对象（template_id + kv）").toString()
            if (ark.optInt("template_id", 0) <= 0) return err("Ark 需要 template_id").toString()
            val msgId = o.optString("msgId", "").trim()
            if (kind.isBlank() || target.isBlank()) return err("缺少会话类型或目标").toString()
            if (msgId.isBlank() && !o.optBoolean("confirmActive", false)) return err("主动 Ark 卡片需先勾选确认").toString()
            val res = api.sendArk(kind, target, ark, msgId = msgId)
            if (res.ok) {
                val title = store.chat("$kind:$target")?.optString("title", "") ?: ""
                val sentId = try { (res.json as? JSONObject)?.optString("id", "") ?: "" } catch (_: Throwable) { "" }
                val meta = (if (msgId.isBlank()) "manual:ark:active" else "manual:ark:passive") +
                    (if (o.optBoolean("addToContext", true)) "" else ";noctx") +
                    (if (sentId.isNotBlank()) ";msgid:$sentId" else "")
                store.addMessage("$kind:$target", "assistant", "[Ark 卡片] 模板 ${ark.optInt("template_id", 0)}", meta, kind, target, title, "")
                if (msgId.isBlank()) store.bumpActive()
            }
            result(res).toString()
        } catch (t: Throwable) { err("Ark 卡片发送失败：${t.message}").toString() }
    }

    /* ------------------------------ 功能扩展 / 官方指令面板 ------------------------------ */

    @JavascriptInterface
    fun aiGenerateFeature(prompt: String, currentJson: String): String {
        return try {
            val system = "你是 QQ 官方机器人的功能配置助手。用户会用自然语言要求新增或修改斜杠命令。" +
                "只输出严格 JSON 数组，不要 Markdown 代码围栏，不要解释。每项字段：" +
                "name(命令的中文短名), command(以/开头的命令文本，最多14字符), desc(不超过30字), " +
                "reply(机器人回复，可多行), permission(owner/admin/everyone), cooldownSec(0-3600)。" +
                "现有命令：" + currentJson.take(5000) + "。修改时保留未提及的命令；新增时结合现有命令。"
            val reply = ai.rawChat(config, system, prompt.ifBlank { "给我一个帮助命令" }, 2200)
            JSONObject().put("ok", reply.ok).put("content", reply.content).put("message", reply.error).toString()
        } catch (t: Throwable) { err("AI 生成失败：${t.message}").toString() }
    }

    @JavascriptInterface
    fun registerCommands(scope: String): String {
        return try {
            val sc = if (scope == "c2c") "c2c" else "group"
            val rules = QqOfficialRules.load(context)
            val all = ArrayList<JSONObject>()
            // 官方菜单项的名字是“给人看的短名”，真正要发送的内容在 send_message；这里按命令原文记展示名。
            val displayNames = HashMap<String, String>()
            for (i in 0 until rules.length()) {
                val r = rules.optJSONObject(i) ?: continue
                if (r.optString("kind", "") != "command" || !r.optBoolean("enabled", true)) continue
                val cmd = r.optString("command", "").trim()
                if (!cmd.startsWith("/")) continue
                if (cmd.length > 14) return err("命令「$cmd」超过官方 14 字符上限").toString()
                val name = cmd.take(14)
                val desc = r.optString("desc", "").ifBlank { r.optString("name", "") }.ifBlank { r.optString("reply", "").lineSequence().firstOrNull().orEmpty() }.take(30)
                val item = JSONObject().put("type", "command").put("name", name).put("desc", desc)
                if (r.optString("permission", "everyone") == "admin" || r.optString("permission", "everyone") == "owner") {
                    item.put("only_admin", true)
                }
                if (all.none { it.optString("name") == name }) {
                    all.add(item)
                    displayNames[cmd] = r.optString("name", "").trim().ifBlank { cmd }.take(10)
                }
            }
            if (all.isEmpty()) return err("还没有可注册的斜杠命令，请先在功能扩展里新增").toString()
            // 官方指令面板有数量上限；优先保留玩法命令和前面的命令，本地规则不受影响。
            val items = JSONArray()
            for (i in 0 until minOf(all.size, 18)) items.put(all[i])
            val panelBody = JSONObject().put("items", items).put("remark", "DeepSleep 自定义命令")
            // c2c 全局菜单（最多 10 项）：展示中文短名，点击发送的必须是 /命令 原文。
            val menuItems = JSONArray()
            if (sc == "c2c") {
                for (i in 0 until minOf(all.size, 10)) {
                    val cmd = all[i].optString("name", "").trim()
                    if (!cmd.startsWith("/")) continue
                    val display = displayNames[cmd]?.trim().orEmpty().ifBlank { cmd }.take(10)
                    menuItems.put(JSONObject()
                        .put("type", "send_message")
                        .put("name", display.take(10))
                        .put("send_message", cmd.take(64)))
                }
            }
            val cfg = QqOfficialConfig.load(context)
            val key = if (sc == "c2c") "panelIdC2c" else "panelIdGroup"
            var panelId = cfg.optString(key, "").trim()
            var res: QqApiResult
            fun create(): QqApiResult = api.createPanel(JSONObject().put("scope", sc).put("target_type", "all").put("panel", panelBody))
            if (panelId.isNotBlank()) {
                res = api.updatePanel(panelId, JSONObject().put("panel", panelBody))
                if (!res.ok) {
                    // 旧面板可能已被官方清理、或已满额：删掉重建，避免“一键启用”看起来没生效。
                    runCatching { api.deletePanel(panelId) }
                    panelId = ""
                    res = create()
                }
            } else {
                res = create()
            }
            if (!res.ok) {
                // 再兜底：清理本应用以前创建的同 scope 面板（只删 remark 属于 DeepSleep 的）。
                try {
                    val listed = api.getPanels(sc, "", 50)
                    // 官方 GET /v2/panels 实际返回 records；panels/data 只作旧字段兼容。
                    val arr = (listed.json as? JSONObject)?.optJSONArray("records")
                        ?: (listed.json as? JSONObject)?.optJSONArray("panels")
                        ?: (listed.json as? JSONObject)?.optJSONArray("data")
                    if (arr != null) {
                        for (i in 0 until arr.length()) {
                            val panel = arr.optJSONObject(i) ?: continue
                            if (panel.optString("remark", "").contains("DeepSleep")) {
                                val pid = panel.optString("panel_id", panel.optString("id", ""))
                                if (pid.isNotBlank()) runCatching { api.deletePanel(pid) }
                            }
                        }
                    }
                } catch (_: Throwable) {}
                res = create()
            }
            if (res.ok) {
                if (panelId.isBlank()) {
                    panelId = (res.json as? JSONObject)?.optString("panel_id", "") ?: ""
                }
                if (panelId.isNotBlank()) {
                    QqOfficialConfig.saveFromUi(context, JSONObject().put(key, panelId))
                }
                QqOfficialLog.add("已注册官方${if (sc == "c2c") "单聊" else "群聊"}指令面板：${items.length()} 项")
            }
            // 菜单独立于面板：即使面板创建/更新失败，构造出了 menuItems 也要尝试更新 c2c 菜单。
            var menuError = ""
            if (sc == "c2c" && menuItems.length() > 0) {
                try {
                    val menuRes = api.updateMenu(JSONObject().put("items", menuItems))
                    if (!menuRes.ok) {
                        menuError = "更新单聊指令菜单失败：${menuRes.message}"
                        QqOfficialLog.add(menuError)
                    }
                } catch (t: Throwable) {
                    menuError = "更新单聊指令菜单异常：${t.message ?: t.javaClass.simpleName}"
                    QqOfficialLog.add(menuError)
                }
            }
            val out = JSONObject(result(res).toString())
            if (menuError.isNotBlank()) out.put("menuError", menuError)
            if (res.ok && all.size > items.length()) {
                out.put("message", "官方指令面板已更新（显示前 ${items.length()} 项，本机 ${all.size} 项全部可用）")
            }
            out.put("panelId", panelId).put("scope", sc).toString()
        } catch (t: Throwable) { err("注册官方命令失败：${t.message}").toString() }
    }

    @JavascriptInterface
    fun listOfficialPanels(scope: String): String =
        result(api.getPanels(if (scope == "c2c") "c2c" else "group", "", 50)).toString()

    /* ------------------------------ 一键玩法包 ------------------------------ */

    @JavascriptInterface
    fun featureCatalog(): String = QqOfficialFeatures.catalog(context).toString()

    @JavascriptInterface
    fun installFeaturePack(id: String): String {
        val installed = QqOfficialFeatures.install(context, id)
        if (!installed.optBoolean("ok", false)) return installed.toString()
        // 勾选即生效：本机规则已写入，再自动刷新群聊/单聊的官方指令面板。
        val group = registerCommands("group")
        val c2c = registerCommands("c2c")
        installed.put("groupPanel", group)
        installed.put("c2cPanel", c2c)
        return installed.toString()
    }

    @JavascriptInterface
    fun uninstallFeaturePack(id: String): String {
        val removed = QqOfficialFeatures.uninstall(context, id)
        if (!removed.optBoolean("ok", false)) return removed.toString()
        val group = registerCommands("group")
        val c2c = registerCommands("c2c")
        removed.put("groupPanel", group)
        removed.put("c2cPanel", c2c)
        return removed.toString()
    }

    /* ------------------------------ 后台保活权限 ------------------------------ */

    @JavascriptInterface
    fun batteryStatus(): String {
        val pm = context.getSystemService(Context.POWER_SERVICE) as? android.os.PowerManager
        val ignoring = pm?.isIgnoringBatteryOptimizations(context.packageName) ?: false
        return JSONObject().put("ignoring", ignoring).put("sdk", Build.VERSION.SDK_INT).toString()
    }

    @JavascriptInterface
    fun requestBatteryExemption(): String {
        return try {
            if (Build.VERSION.SDK_INT >= 23) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + context.packageName))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(intent)
            }
            JSONObject().put("ok", true).toString()
        } catch (t: Throwable) {
            try {
                context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                JSONObject().put("ok", true).put("fallback", true).toString()
            } catch (_: Throwable) { err("无法打开电池优化设置：${t.message}").toString() }
        }
    }

    @JavascriptInterface
    fun openAppSettings(): String {
        return try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + context.packageName))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
            JSONObject().put("ok", true).toString()
        } catch (t: Throwable) { err("无法打开应用设置：${t.message}").toString() }
    }

    @JavascriptInterface
    fun saveConfig(json: String): String {
        return try {
            val result = QqOfficialConfig.saveFromUi(context, JSONObject(json.ifBlank { "{}" }))
            if (result.optBoolean("ok", false)) {
                QqOfficialService.instance?.reloadConfig()
                QqOfficialLog.add("配置已更新")
            }
            result.toString()
        } catch (t: Throwable) {
            err("保存配置失败：${t.message ?: t.javaClass.simpleName}").toString()
        }
    }

    @JavascriptInterface
    fun start() = QqOfficialService.start(context)

    @JavascriptInterface
    fun stop() = QqOfficialService.stop(context)

    @JavascriptInterface
    fun reconnect() = QqOfficialService.instance?.reloadConfig() ?: QqOfficialService.start(context)

    @JavascriptInterface
    fun status(): String {
        val out = QqOfficialService.instance?.status() ?: try { JSONObject(QqOfficialService.statusJson) } catch (_: Throwable) { JSONObject() }
        if (!out.has("running")) out.put("running", false)
        if (!out.has("connected")) out.put("connected", false)
        if (!out.has("wsState")) out.put("wsState", "stopped")
        return out.toString()
    }

    @JavascriptInterface
    fun tokenStatus(): String = api.tokenStatus().toString()

    @JavascriptInterface
    fun testConnection(): String {
        return try {
            val token = api.accessToken(true)
            if (token.isNullOrBlank()) return err(api.authError.ifBlank { "获取 access_token 失败，请检查 AppID/AppSecret、环境和网络" }).toString()
            val gateway = api.getGateway()
            if (!gateway.ok) return JSONObject().put("ok", false).put("message", "Token 已获取，但网关探测失败：${gateway.message}").toString()
            val url = (gateway.json as? JSONObject)?.optString("url", "").orEmpty()
            JSONObject().put("ok", url.isNotBlank()).put("message", if (url.isNotBlank()) "Token 与网关地址正常" else "网关响应缺少 url")
                .put("gateway", url).put("tokenExpiresAt", api.tokenStatus().optLong("expiresAt", 0)).toString()
        } catch (t: Throwable) {
            err("连接测试失败：${t.message}").toString()
        }
    }

    @JavascriptInterface
    fun logs(limit: Int): String = QqOfficialLog.json(limit)

    @JavascriptInterface
    fun clearLogs() = QqOfficialLog.clear()

    @JavascriptInterface
    fun listConversations(): String = store.conversations().toString()

    @JavascriptInterface
    fun getChat(conversation: String): String {
        return try {
            val chat = store.chat(conversation) ?: JSONObject().put("conversation", conversation)
            chat.put("persona", store.persona(conversation))
            chat.toString()
        } catch (_: Throwable) { "{}" }
    }

    @JavascriptInterface
    fun latestPassive(conversation: String): String {
        return try {
            val cached = QqOfficialService.latestPassiveRef(conversation)
            val recent = if (cached == null) store.latestInbound(conversation) else null
            val recentId = Regex("(?:^|;)msgid:([^;]+)").find(recent?.optString("meta", "").orEmpty())
                ?.groupValues?.getOrNull(1)?.trim().orEmpty()
            JSONObject().put("ok", cached != null || recentId.isNotBlank())
                .put("msgId", cached?.msgId ?: recentId)
                .put("eventId", cached?.eventId ?: "")
                .put("at", cached?.at ?: (recent?.optLong("ts", 0L) ?: 0L)).toString()
        } catch (t: Throwable) { err(t.message ?: "查询失败").toString() }
    }

    @JavascriptInterface
    fun getHistory(conversation: String, limit: Int): String = store.history(conversation, limit.coerceIn(1, 500)).toString()

    @JavascriptInterface
    fun listMessages(limit: Int, query: String): String = store.messages(limit, query).toString()

    @JavascriptInterface
    fun listEvents(limit: Int, type: String, query: String): String = store.events(limit, type, query).toString()

    @JavascriptInterface
    fun listAudit(limit: Int): String = store.audits(limit).toString()

    @JavascriptInterface
    fun listMemories(scope: String, query: String): String = store.memories(scope, query, 200).toString()

    @JavascriptInterface
    fun addMemory(scope: String, content: String): String {
        val ok = store.addMemory(scope.ifBlank { "global" }, content)
        return JSONObject().put("ok", ok).toString()
    }

    @JavascriptInterface
    fun deleteMemory(id: Long): String = JSONObject().put("ok", store.deleteMemory(id)).toString()

    @JavascriptInterface
    fun setPersona(conversation: String, persona: String): String {
        store.setPersona(conversation, persona)
        return JSONObject().put("ok", true).toString()
    }

    @JavascriptInterface
    fun getRules(): String = QqOfficialRules.load(context).toString()

    @JavascriptInterface
    fun saveRules(json: String): String {
        return try {
            val parsed = JSONArray(json.ifBlank { "[]" })
            QqOfficialRules.save(context, parsed).toString()
        } catch (t: Throwable) {
            err("规则 JSON 格式错误：${t.message}").toString()
        }
    }

    @JavascriptInterface
    fun testRule(ruleJson: String, text: String, scope: String): String {
        return try {
            QqOfficialRules.test(context, JSONObject(ruleJson), text, scope.ifBlank { "group" }).toString()
        } catch (t: Throwable) {
            err("测试失败：${t.message}").toString()
        }
    }

    @JavascriptInterface
    fun testAI(prompt: String): String {
        return try {
            val reply = ai.chat(config, "local-test", JSONArray(), prompt.ifBlank { "你好" }, "", senderOpenid = "")
            JSONObject().put("ok", reply.ok).put("content", reply.content).put("message", reply.error).toString()
        } catch (t: Throwable) {
            err("AI 测试失败：${t.message}").toString()
        }
    }

    /* ------------------------- 官方只读接口 ------------------------- */

    @JavascriptInterface
    fun getGroupInfo(groupId: String): String {
        val res = api.getGroupInfo(groupId)
        if (res.ok) {
            val data = res.json as? JSONObject
            val name = data?.optString("group_name", "") ?: ""
            if (name.isNotBlank()) store.setChatTitle("group:$groupId", name)
        }
        return result(res).toString()
    }

    @JavascriptInterface
    fun getGroupMembers(groupId: String, cursor: String): String {
        val res = api.getGroupMembers(groupId, cursor)
        val data = res.json as? JSONObject
        if (res.ok && data != null) {
            // 官方成功：把本地已聊成员名册并进来（本地独有成员会带 local=true）。
            val merged = store.mergeGroupMembers(groupId, data.optJSONArray("members"))
            if (merged.length() > 0) data.put("members", merged)
            return result(res).toString()
        }
        // 官方 11253/其它失败：首屏且本地有名册时降级，不让面板整个空白。
        val local = if (cursor.isBlank()) store.groupMembers(groupId) else JSONArray()
        if (local.length() > 0) {
            val errCode = if (res.code != 0) res.code.toString() else res.status.toString()
            val note = "官方群成员接口不可用（$errCode：${res.message.ifBlank { "未知错误" }}）；" +
                "以下为本地已聊成员名册，来自本机收到的群消息，可能不完整。"
            return JSONObject()
                .put("ok", true)
                .put("status", res.status)
                .put("code", res.code)
                .put("message", "官方成员列表读取失败，已回退本地名册")
                .put("data", JSONObject()
                    .put("members", local)
                    .put("local_only", true)
                    .put("note", note))
                .put("raw", res.raw.take(1800))
                .toString()
        }
        return result(res).toString()
    }

    @JavascriptInterface
    fun getGroupMember(groupId: String, memberId: String): String {
        val res = api.getGroupMember(groupId, memberId)
        if (res.ok) return result(res).toString()
        val local = store.groupMember(groupId, memberId)
        if (local != null) {
            return JSONObject()
                .put("ok", true)
                .put("status", res.status)
                .put("code", res.code)
                .put("message", "官方成员信息读取失败，已回退本地名册")
                .put("data", local)
                .put("raw", res.raw.take(1800))
                .toString()
        }
        return result(res).toString()
    }

    @JavascriptInterface
    fun getGroupAnnounces(groupId: String, cursor: String, limit: Int): String =
        result(api.getGroupAnnounces(groupId, cursor, limit.coerceIn(1, 50))).toString()

    @JavascriptInterface
    fun getJoinRequests(groupId: String, cursor: String, limit: Int): String =
        result(api.getGroupJoinRequests(groupId, cursor, limit.coerceIn(1, 50))).toString()

    @JavascriptInterface
    fun getGroupBotState(groupId: String): String {
        val res = api.getGroupBotState(groupId)
        if (res.ok) {
            val data = res.json as? JSONObject
            if (data != null) {
                QqOfficialService.instance?.noteProactiveAllowed("group:$groupId", data.optBoolean("allow_proactive_msg", false))
            }
        }
        return result(res).toString()
    }

    @JavascriptInterface
    fun getGroupRestrictState(groupId: String): String =
        result(api.getGroupRestrictState(groupId)).toString()

    @JavascriptInterface
    fun getUserInfo(openid: String): String {
        val res = api.getUserInfo(openid)
        if (res.ok) {
            val data = res.json as? JSONObject
            if (data != null) {
                QqOfficialService.instance?.noteProactiveAllowed("c2c:$openid", data.optBoolean("allow_proactive_msg", false))
            }
        }
        return result(res).toString()
    }

    @JavascriptInterface
    fun getGuilds(): String = result(api.getGuilds()).toString()

    @JavascriptInterface
    fun getGuild(guildId: String): String = result(api.getGuild(guildId)).toString()

    @JavascriptInterface
    fun getGuildChannels(guildId: String): String = result(api.getGuildChannels(guildId)).toString()

    @JavascriptInterface
    fun getGuildMembers(guildId: String): String = result(api.getGuildMembers(guildId)).toString()

    @JavascriptInterface
    fun getGuildRoles(guildId: String): String = result(api.getGuildRoles(guildId)).toString()

    /* ------------------------- 手动发消息 ------------------------- */

    @JavascriptInterface
    fun sendMessage(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val kind = o.optString("kind", "")
            val target = o.optString("targetId", "").trim()
            val content = o.optString("content", "").trim()
            val markdown = o.optString("markdown", "").trim()
            var msgId = o.optString("msgId", "").trim()
            var eventId = o.optString("eventId", "").trim()
            val quoteMsgId = o.optString("quoteMsgId", "").trim()
            if (kind.isBlank() || target.isBlank()) return err("请选择会话类型并填写目标 OpenID").toString()
            if (content.isBlank() && markdown.isBlank()) return err("消息内容不能为空").toString()
            if (content.length > 2000) return err("文本长度超过官方 2000 字上限，请分条发送").toString()
            // 面板没有传 msgId 时，也不要把“回复群友”错当成主动消息：
            // 最近一条入站消息仍在官方时效内，就直接用它走被动回复。
            var autoPassive = false
            if (msgId.isBlank() && eventId.isBlank()) {
                // 先查服务内存缓存（刚收到的消息一定在），再查数据库；文本主动消息在 QQ 群里可能被接受但不展示，
                // 所以手动代发必须尽量拿到最近入站凭据走被动回复。
                val cached = QqOfficialService.latestPassiveRef("$kind:$target")
                if (cached != null && (cached.msgId.isNotBlank() || cached.eventId.isNotBlank())) {
                    msgId = cached.msgId
                    eventId = cached.eventId
                    autoPassive = true
                    QqOfficialLog.add("手动代发：未指定 msg_id，命中内存缓存，自动走被动回复")
                } else {
                    val recent = store.latestInbound("$kind:$target")
                    val recentId = Regex("(?:^|;)msgid:([^;]+)").find(recent?.optString("meta", "").orEmpty())
                        ?.groupValues?.getOrNull(1)?.trim().orEmpty()
                    if (recentId.isNotBlank()) {
                        msgId = recentId
                        autoPassive = true
                        QqOfficialLog.add("手动代发：未指定 msg_id，从数据库找到最近入站消息走被动回复")
                    } else {
                        QqOfficialLog.add("手动代发：没有找到可用的最近入站消息，只能走主动消息（可能不展示）")
                    }
                }
            }
            val active = msgId.isBlank() && eventId.isBlank()
            val addToContext = o.optBoolean("addToContext", true)
            if (autoPassive) QqOfficialLog.add("手动代发将按被动回复发送：msg_id=${msgId.ifBlank { "-" }} event_id=${eventId.ifBlank { "-" }}")
            if (active && !o.optBoolean("confirmActive", false)) {
                return err("这是主动消息：官方有配额和权限限制，请先勾选确认").toString()
            }
            if (active) {
                val block = QqOfficialService.instance?.activeSendBlock(kind, target)
                if (block != null) return err("主动代发已停止：$block").toString()
            }
            var activeSent = false
            var res = if (active) api.sendActiveText(kind, target, content, markdown, quoteMsgId)
            else api.sendText(kind, target, content, msgId = msgId, eventId = eventId, markdown = markdown, quoteMsgId = quoteMsgId)
            if (active && res.ok) activeSent = true
            // 主动消息是否允许带 message_reference 由官方端点决定；被拒时退回普通主动消息，至少保证送到。
            if (!res.ok && active && quoteMsgId.isNotBlank()) {
                QqOfficialLog.add("主动消息引用失败，退回普通发送：${res.message}")
                res = api.sendActiveText(kind, target, content, markdown)
                if (res.ok) activeSent = true
            }
            // 主动消息配额/权限失败时，退回到“回复最近一条群友消息”的被动模式。
            if (!res.ok && active) {
                val recent = store.latestInbound("$kind:$target")
                val recentId = Regex("(?:^|;)msgid:([^;]+)").find(recent?.optString("meta", "").orEmpty())
                    ?.groupValues?.getOrNull(1)?.trim().orEmpty()
                if (recentId.isNotBlank()) {
                    QqOfficialLog.add("主动代发失败，改用最近入站消息被动回复：${res.message}")
                    res = api.sendText(kind, target, content, msgId = recentId, markdown = markdown, quoteMsgId = quoteMsgId)
                }
            }
            // 被动窗口过期/次数用完时，只有用户已在确认框里同意，才允许改走主动发送。
            if (!res.ok && !active && (
                res.code == "PASSIVE_EXPIRED".hashCode() || res.code == "PASSIVE_LIMIT".hashCode() ||
                    res.message.contains("时效") || res.message.contains("次数已用完")
                )) {
                if (!o.optBoolean("confirmActive", false)) {
                    QqOfficialLog.add("被动代发失效，未确认主动，不重试：${res.message}")
                    return err("被动回复失效：${res.message}。请再点一次发送以确认改走主动消息").toString()
                }
                val block = QqOfficialService.instance?.activeSendBlock(kind, target)
                if (block != null) {
                    QqOfficialLog.add("被动代发失效，主动也已停止：$block")
                    return err("被动回复失效：${res.message}；$block").toString()
                }
                QqOfficialLog.add("被动代发失效，改走主动消息：${res.message}")
                res = api.sendActiveText(kind, target, content, markdown, quoteMsgId)
                if (res.ok) activeSent = true
            }
            if (!res.ok) {
                QqOfficialLog.add("手动代发失败：${res.message}（HTTP ${res.status} / code ${res.code}）")
            }
            if (res.ok) {
                val title = store.chat("$kind:$target")?.optString("title", "") ?: ""
                val msgIdSent = try { (res.json as? JSONObject)?.optString("id", "") ?: "" } catch (_: Throwable) { "" }
                val meta = (if (activeSent) "manual:active" else "manual:passive") +
                    (if (addToContext) "" else ";noctx") +
                    (if (msgIdSent.isNotBlank()) ";msgid:$msgIdSent" else "")
                store.addMessage("$kind:$target", "assistant", if (markdown.isNotBlank()) markdown else content, meta, kind, target, title, "")
                if (activeSent) {
                    QqOfficialService.instance?.noteActiveSend(kind, target)
                    store.bumpActive()
                }
            }
            result(res).toString()
        } catch (t: Throwable) {
            err("发送失败：${t.message}").toString()
        }
    }

    @JavascriptInterface
    fun sendMedia(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            val kind = o.optString("kind", "")
            val target = o.optString("targetId", "").trim()
            val url = o.optString("url", "").trim()
            val msgId = o.optString("msgId", "").trim()
            val fileType = o.optInt("fileType", 1)
            val addToContext = o.optBoolean("addToContext", true)
            if (kind.isBlank() || target.isBlank() || url.isBlank()) return err("需要会话类型、目标和媒体 URL").toString()
            if (!url.startsWith("https://") && !url.startsWith("http://")) return err("媒体 URL 需要以 http(s) 开头").toString()
            if (msgId.isBlank() && !o.optBoolean("confirmActive", false)) return err("主动富媒体消息需先勾选确认").toString()
            val res = api.sendMedia(kind, target, fileType, url, msgId = msgId)
            if (res.ok) {
                val title = store.chat("$kind:$target")?.optString("title", "") ?: ""
                val baseMeta = if (msgId.isBlank()) "manual:media:active" else "manual:media:passive"
                val mediaMsgId = try { (res.json as? JSONObject)?.optString("id", "") ?: "" } catch (_: Throwable) { "" }
                store.addMessage("$kind:$target", "assistant", "[媒体消息] $url", baseMeta +
                    (if (addToContext) "" else ";noctx") +
                    (if (mediaMsgId.isNotBlank()) ";msgid:$mediaMsgId" else ""), kind, target, title, "")
                if (msgId.isBlank()) store.bumpActive()
            }
            result(res).toString()
        } catch (t: Throwable) {
            err("媒体发送失败：${t.message}").toString()
        }
    }

    @JavascriptInterface
    fun recallMessage(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            result(api.recallMessage(o.optString("kind", ""), o.optString("targetId", ""), o.optString("messageId", ""))).toString()
        } catch (t: Throwable) { err("撤回失败：${t.message}").toString() }
    }

    @JavascriptInterface
    fun editChannelMessage(json: String): String {
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            result(api.editChannelMessage(o.optString("channelId", ""), o.optString("messageId", ""), o.optString("content", ""))).toString()
        } catch (t: Throwable) { err("编辑失败：${t.message}").toString() }
    }

    /* ------------------------- 群管/频道管理 ------------------------- */

    private fun isAdminOperator(operator: String): Boolean {
        val cfg = config
        return QqOfficialConfig.csvContains(cfg.optString("ownerOpenids"), operator) ||
            QqOfficialConfig.csvContains(cfg.optString("adminOpenids"), operator)
    }

    private fun groupAdminState(groupId: String): JSONObject? {
        val res = api.getGroupBotState(groupId)
        if (!res.ok) return null
        return res.json as? JSONObject
    }

    @JavascriptInterface
    fun manage(json: String): String {
        var operator = ""
        var target = ""
        var action = ""
        return try {
            val o = JSONObject(json.ifBlank { "{}" })
            action = o.optString("action", "")
            operator = o.optString("operatorOpenid", "").trim()
            target = when (o.optString("scope", "")) {
                "group" -> "group:" + o.optString("targetId", "")
                "guild" -> "guild:" + o.optString("targetId", "")
                else -> o.optString("targetId", "")
            }
            if (operator.isBlank() || !isAdminOperator(operator)) {
                store.addAudit(action, target, "denied", "操作人不在本地管理员白名单", operator)
                return err("操作人不在白名单内。请先在「人设/安全」里填写管理员 OpenID。", "NOT_WHITELISTED").toString()
            }
            if (!o.optBoolean("confirm", false) || o.optString("confirmText", "") != "CONFIRM") {
                store.addAudit(action, target, "denied", "未完成二次确认", operator)
                return err("危险操作需要二次确认（输入 CONFIRM）", "CONFIRM_REQUIRED").toString()
            }
            val scope = o.optString("scope", "")
            val targetId = o.optString("targetId", "")
            val memberId = o.optString("memberOpenid", "").trim()
            val seconds = o.optLong("seconds", 600L).coerceIn(1L, 30L * 24 * 3600L)
            val res: QqApiResult = when (scope) {
                "group" -> {
                    if (action == "muteAll" || action == "unmuteAll") {
                        store.addAudit(action, target, "unsupported", "官方 QQ 群接口未开放全员禁言", operator)
                        return err("QQ 群官方接口当前未开放全员禁言；频道全员禁言可在频道管理里操作。", "OFFICIAL_UNSUPPORTED").toString()
                    }
                    if (action == "addRole" || action == "removeRole") {
                        store.addAudit(action, target, "unsupported", "官方 QQ 群接口未开放设置管理员", operator)
                        return err("QQ 群官方接口当前未开放设置/取消管理员。", "OFFICIAL_UNSUPPORTED").toString()
                    }
                    if (memberId.isBlank() && action !in setOf("joinApprove", "joinDecline")) {
                        return err("缺少 memberOpenid").toString()
                    }
                    val state = groupAdminState(targetId)
                    val role = state?.optString("member_role", "") ?: ""
                    val isAdmin = role == "admin" || role == "owner"
                    if (!isAdmin) {
                        store.addAudit(action, target, "denied", "机器人不是群管理员或无法探测权限", operator)
                        return err("机器人不是群管理员，或当前应用无权读取群状态。请群主把机器人设为管理员并打开对应权限。", "NOT_GROUP_ADMIN").toString()
                    }
                    when (action) {
                        "mute" -> {
                            val expire = OffsetDateTime.now().plusSeconds(seconds).format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
                            api.groupMute(targetId, memberId, "add", expire)
                        }
                        "unmute" -> api.groupMute(targetId, memberId, "del", "")
                        "kick" -> {
                            val permissions = state?.optJSONArray("admin_permissions")
                            var authorized = false
                            if (permissions != null) {
                                for (i in 0 until permissions.length()) {
                                    val p = permissions.optJSONObject(i) ?: continue
                                    if (p.optString("permission") == "remove_member" && p.optBoolean("group_authorized", false)) authorized = true
                                }
                            }
                            if (!authorized) {
                                store.addAudit(action, target, "denied", "群主未授予移除成员权限", operator)
                                return err("群主尚未授予机器人「移除群成员」权限，请群主在群设置里开启。", "NOT_AUTHORIZED").toString()
                            }
                            api.groupKick(targetId, listOf(memberId))
                        }
                        "joinApprove" -> api.approveJoin(
                            targetId, memberId, "approve", o.optString("joinRequestId", ""), "", false
                        )
                        "joinDecline" -> api.approveJoin(
                            targetId, memberId, "decline", o.optString("joinRequestId", ""),
                            o.optString("rejectReason", "不符合群规").take(200), o.optBoolean("addToBlacklist", false)
                        )
                        "blacklist" -> api.groupBlacklist(targetId, "add", listOf(memberId))
                        "unblacklist" -> api.groupBlacklist(targetId, "del", listOf(memberId))
                        else -> return err("未知群管动作：$action").toString()
                    }
                }
                "guild" -> {
                    if (memberId.isBlank() && action !in setOf("muteAll", "unmuteAll")) {
                        return err("缺少成员 ID").toString()
                    }
                    when (action) {
                        "mute" -> api.guildMute(targetId, memberId, seconds)
                        "unmute" -> api.guildMute(targetId, memberId, 0)
                        "kick" -> api.guildKick(targetId, memberId)
                        "muteAll" -> api.guildMuteAll(targetId, seconds)
                        "unmuteAll" -> api.guildMuteAll(targetId, 0)
                        "addRole" -> {
                            val roleId = o.optString("roleId", "")
                            if (roleId.isBlank()) return err("缺少 roleId").toString()
                            api.guildRole(targetId, memberId, roleId, o.optString("channelId", ""), true)
                        }
                        "removeRole" -> {
                            val roleId = o.optString("roleId", "")
                            if (roleId.isBlank()) return err("缺少 roleId").toString()
                            api.guildRole(targetId, memberId, roleId, o.optString("channelId", ""), false)
                        }
                        else -> return err("未知频道管理动作：$action").toString()
                    }
                }
                else -> return err("scope 必须是 group 或 guild").toString()
            }
            store.addAudit(action, target, if (res.ok) "ok" else "failed", res.message.take(300), operator)
            result(res).toString()
        } catch (t: Throwable) {
            store.addAudit(action.ifBlank { "unknown" }, target, "error", t.message ?: "异常", operator)
            err("操作失败：${t.message}").toString()
        }
    }

    /* ------------------------- 能力映射 / 导出 ------------------------- */

    @JavascriptInterface
    fun capabilities(): String {
        val arr = JSONArray()
        fun add(id: String, name: String, state: String, note: String) {
            arr.put(JSONObject().put("id", id).put("name", name).put("state", state).put("note", note))
        }
        add("token", "获取/刷新 access_token", "available", "官方接口，本地 Keystore 加密缓存")
        add("gateway", "WebSocket 网关", "available", "intents、心跳、seq、resume、指数退避")
        add("c2c", "单聊消息", "available", "被动/主动消息，官方频次限制")
        add("group_at", "QQ 群 @ 消息", "available", "被动回复，60 分钟内最多 5 次（管理员 50 次）")
        add("group_all", "QQ 群接收全部消息", "conditional", "需机器人开启接收全部消息权限；默认不主动抢话")
        add("channel", "频道 @ 消息", "conditional", "需开通频道 intents 及相关权限")
        add("interaction", "按钮/快捷菜单互动", "available", "type=11/12 自动回调 code=0")
        add("friend_event", "加好友/退群等事件", "available", "只能使用官方已订阅事件")
        add("group_info", "群信息/群成员/群公告", "conditional", "需机器人在群内且应用有权限")
        add("group_mute", "QQ 群禁言/解除", "conditional", "需机器人是群管理员；最大 30 天")
        add("group_kick", "QQ 群批量移除", "conditional", "需群主开启移除权限")
        add("group_join", "QQ 群入群审批", "conditional", "需机器人管理员权限")
        add("group_blacklist", "QQ 群黑名单", "conditional", "目标须不在群内时才能拉黑")
        add("group_all_mute", "QQ 群全员禁言", "unavailable", "官方 QQ 群接口当前未开放")
        add("group_set_admin", "设置 QQ 群管理员", "unavailable", "官方 QQ 群接口当前未开放")
        add("group_announce_edit", "发布/删除 QQ 群公告", "unavailable", "官方目前只提供查询群公告")
        add("media", "图片/视频/语音/文件", "conditional", "仅支持官方 URL 上传或 5M 内数据；按接口返回降级")
        add("markdown", "Markdown", "conditional", "账号需有 Markdown 权限")
        add("ark_menu", "Ark/按钮菜单编辑", "unsupported_client", "官方能力存在，但当前客户端未提供模板/按钮编辑器，界面灰显")
        add("recall", "撤回消息", "conditional", "仅机器人自己的消息且各端时效不同")
        add("edit", "编辑消息", "conditional", "当前只实现频道消息编辑；群/私聊官方未提供")
        add("reaction", "表情回应", "unavailable", "当前客户端未接入；界面灰显说明")
        add("sticker_send", "发表情包", "available", "AI 按概率使用本机图库；支持图片/动图，单张 ≤5MB")
        add("sticker_collect", "自动收藏表情包", "available", "群友发图时 AI 判断是否收藏并自动生成名称/标签/注释")
        add("floating_panel", "机器人悬浮窗", "conditional", "需要「显示在其他应用上层」权限；长按拖动、点按展开管理面板")
        add("shell", "本机 shell/root/Shizuku/ADB", "unavailable", "群聊与普通私聊永久禁用；仅管理员私聊白名单且需二次确认，当前版本未开放执行入口")
        arr.put(JSONObject().put("id", "group_admin_probe").put("name", "群权限探测").put("state", "available").put("note", "通过 bot_state 读取 member_role 与 admin_permissions"))
        return arr.toString()
    }

    @JavascriptInterface
    fun exportData(kind: String): String {
        return try {
            val data = JSONObject()
            data.put("exportedAt", System.currentTimeMillis())
            data.put("app", "DeepSleep")
            data.put("notice", "本文件仅保存在 App 私有目录，不上传。配置中的密钥已移除。")
            when (kind) {
                "logs" -> {
                    data.put("logs", JSONArray().put(QqOfficialLog.text()))
                    data.put("audit", store.audits(500))
                }
                "messages" -> {
                    data.put("messages", store.messages(500, ""))
                    data.put("events", store.events(300, "", ""))
                }
                else -> {
                    data.put("config", QqOfficialConfig.publicJson(context))
                    data.put("rules", QqOfficialRules.load(context))
                    data.put("messages", store.messages(300, ""))
                    data.put("events", store.events(200, "", ""))
                    data.put("audit", store.audits(300))
                    data.put("memories", store.memories("", "", 300))
                    data.put("logs", JSONArray().put(QqOfficialLog.text()))
                }
            }
            val dir = File(context.getExternalFilesDir("exports") ?: File(context.filesDir, "exports"), "qqofficial")
            if (!dir.exists()) dir.mkdirs()
            val file = File(dir, "deepsleep-qqofficial-" + kind.ifBlank { "all" } + "-" + System.currentTimeMillis() + ".json")
            file.writeText(data.toString(2), Charsets.UTF_8)
            JSONObject().put("ok", true).put("path", file.absolutePath).toString()
        } catch (t: Throwable) {
            err("导出失败：${t.message}").toString()
        }
    }
}
