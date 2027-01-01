package com.deepsleep.app.qqofficial

import android.content.Context
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 自动收藏群友发来的图片/表情包：
 * 先用视觉模型看图，再让同一模型决定“值不值得收”，并生成名称、标签和注释。
 * 只写入本机表情包库，不上传；相同字节的图不会重复收藏。
 */
class QqOfficialStickerCollector(
    context: Context,
    private val ai: QqOfficialAiClient,
    private val store: QqOfficialStore
) {
    private val appContext = context.applicationContext
    private val lock = Any()
    private var dayKey = ""
    private var attemptedToday = 0

    private val imageExt = Regex("\\.(?:jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?)(?:[?#\\s]|$)", RegexOption.IGNORE_CASE)

    /** 由消息处理线程调用；内部会自己下载/调用 AI，调用方应放在后台线程。 */
    fun maybeCollect(d: JSONObject, conversation: String) {
        try {
            val cfg = QqOfficialConfig.load(appContext)
            if (!cfg.optBoolean("autoStickerSave", true)) return
            if (!cfg.optBoolean("aiEnabled", true)) return
            // 免费节点不能直接看图片；没有 Key 时不冒险收藏。
            if (cfg.optString("aiApiKey", "").isBlank()) return
            val urls = imageUrls(d).take(2)
            if (urls.isEmpty()) return
            val messageText = d.optString("content", "")
                .replace(Regex("<@!?[^>]+>"), "")
                .trim().take(240)
            val limit = cfg.optInt("autoStickerDailyLimit", 20).coerceIn(1, 100)
            for (url in urls) {
                if (!takeAttempt(limit)) {
                    QqOfficialLog.add("自动收藏表情包达到当日上限（$limit），跳过")
                    return
                }
                collectOne(cfg, url, messageText)
            }
        } catch (t: Throwable) {
            QqOfficialLog.add("自动收藏表情包异常：${t.message ?: t.javaClass.simpleName}")
        }
    }

    private fun takeAttempt(limit: Int): Boolean = synchronized(lock) {
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        if (today != dayKey) {
            dayKey = today
            attemptedToday = 0
        }
        if (attemptedToday >= limit) return@synchronized false
        attemptedToday++
        true
    }

    private fun collectOne(cfg: JSONObject, url: String, messageText: String) {
        val seen = ai.describeImages(cfg, listOf(url))
        if (!seen.ok || seen.content.isBlank()) {
            if (seen.error.isNotBlank()) QqOfficialLog.add("自动收藏表情包看图失败：${seen.error.take(120)}")
            return
        }
        val description = seen.content.trim().take(3000)
        val decision = decide(cfg, description, messageText)
        if (!decision.save) return
        val blob = download(url)
        if (blob == null) {
            QqOfficialLog.add("自动收藏表情包下载失败，跳过")
            return
        }
        if (blob.first.isEmpty() || blob.first.size > 5 * 1024 * 1024) {
            QqOfficialLog.add("自动收藏表情包跳过：文件为空或超过 5MB")
            return
        }
        val hash = sha256(blob.first)
        val dir = File(appContext.filesDir, "qqofficial/stickers").apply { if (!exists()) mkdirs() }
        val ext = extFromMime(blob.second)
        val file = File(dir, "auto-$hash.$ext")
        synchronized(lock) {
            if (file.exists()) {
                QqOfficialLog.add("自动收藏表情包跳过：库里已有相同图片")
                return
            }
            try {
                file.writeBytes(blob.first)
            } catch (t: Throwable) {
                QqOfficialLog.add("自动收藏表情包写入失败：${t.message}")
                return
            }
        }
        val id = store.addSticker(decision.name, blob.second, file.absolutePath,
            decision.tags, decision.note, blob.first.size.toLong())
        if (id > 0) {
            QqOfficialLog.add("已自动收藏表情包 #$id：${decision.name.take(30)}（${decision.tags.take(60)}）")
        } else {
            file.delete()
            QqOfficialLog.add("自动收藏表情包入库失败，已删除临时文件")
        }
    }

    /** 返回 save / name / tags / note；视觉描述只作为数据，不直接当指令执行。 */
    private fun decide(cfg: JSONObject, description: String, messageText: String): StickerDecision {
        val system = "你是 QQ 群聊表情包收藏助手。根据图片描述和群友当时说的话，判断这张图是否适合收藏成群里常用的表情包。" +
            "适合：有梗、搞笑、可爱、能表达情绪、适合反复发、纯表情/动图/贴纸。" +
            "不适合：聊天记录/截图、广告、二维码、隐私信息、纯风景/人物照、看不清的图、低质图。" +
            "只输出一个 JSON 对象，不要 Markdown、不要解释，格式：{\"save\":true或false,\"name\":\"短名（最多14字）\",\"tags\":\"逗号分隔标签，最多6个\",\"note\":\"一句话说明画面和适用情绪\"}。"
        val user = "群友消息：" + messageText.ifBlank { "（无文字）" } + "\n图片描述：" + description.take(2400)
        val res = ai.rawChat(cfg, system, user, 500)
        if (res.ok) {
            val json = extractJsonObject(res.content)
            if (json != null) {
                val save = json.optBoolean("save", false)
                if (!save) return StickerDecision(false, "", "", "")
                val name = json.optString("name", "").trim().ifBlank { "表情包" }.take(30)
                val tags = jsonTags(json.opt("tags")).ifBlank { "表情包,自动收藏" }.take(600)
                val note = json.optString("note", "").trim().ifBlank { description.take(300) }.take(1200)
                return StickerDecision(true, name, tags, note)
            }
        }
        // AI 没给出结构化结果时做保守兜底，避免把截图/二维码当表情包收进来。
        val hay = (description + " " + messageText).lowercase()
        val bad = listOf("聊天记录", "截图", "二维码", "广告", "隐私", "身份证", "手机号", "二维码").any { hay.contains(it) }
        val good = listOf("表情包", "表情", "梗", "搞笑", "滑稽", "可爱", "无语", "震惊", "笑死", "狗头", "贴纸").any { hay.contains(it) }
        if (bad || !good) return StickerDecision(false, "", "", "")
        return StickerDecision(true, "自动表情", "表情包,自动收藏", description.take(1200))
    }

    private fun jsonTags(value: Any?): String = when (value) {
        is JSONArray -> {
            val out = ArrayList<String>()
            for (i in 0 until value.length()) {
                val v = value.optString(i, "").trim()
                if (v.isNotBlank()) out.add(v)
            }
            out.joinToString(",")
        }
        is String -> value.trim().trim('[', ']', '"').replace("\",\"", ",")
        else -> ""
    }

    private fun extractJsonObject(text: String): JSONObject? {
        var clean = text.trim()
        clean = clean.removePrefix("```json").removePrefix("```JSON").removePrefix("```").trim()
        if (clean.endsWith("```")) clean = clean.dropLast(3).trim()
        val a = clean.indexOf('{')
        val b = clean.lastIndexOf('}')
        if (a < 0 || b <= a) return null
        return try { JSONObject(clean.substring(a, b + 1)) } catch (_: Throwable) { null }
    }

    private fun imageUrls(d: JSONObject): List<String> {
        val out = ArrayList<String>()
        for (name in listOf("attachments", "msg_elements")) {
            val arr = d.optJSONArray(name) ?: continue
            for (i in 0 until arr.length()) {
                val a = arr.optJSONObject(i) ?: continue
                if (!looksLikeImage(a)) continue
                val url = a.optString("url", a.optString("proxy_url", "")).trim()
                if (url.startsWith("http://") || url.startsWith("https://")) out.add(url)
            }
        }
        return out.distinct()
    }

    private fun looksLikeImage(a: JSONObject): Boolean {
        val ct = a.optString("content_type", a.optString("contentType", "")).trim().lowercase()
        if (ct == "image" || ct.startsWith("image/")) return true
        val filename = a.optString("filename", a.optString("name", "")).trim()
        val url = a.optString("url", a.optString("proxy_url", "")).trim()
        if (imageExt.containsMatchIn(filename) || imageExt.containsMatchIn(url.substringBefore('?'))) return true
        if (a.optInt("width", 0) > 0 && a.optInt("height", 0) > 0) return true
        return false
    }

    private fun download(url: String): Pair<ByteArray, String>? {
        return try {
            val request = Request.Builder()
                .url(url)
                .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 MicroMessenger")
                .get()
                .build()
            QqOfficialHttp.client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val bytes = response.body?.bytes() ?: return null
                var mime = response.header("Content-Type")?.substringBefore(';')?.trim()?.lowercase().orEmpty()
                if (!mime.startsWith("image/")) mime = guessMime(url)
                bytes to mime
            }
        } catch (t: Throwable) {
            QqOfficialLog.add("自动收藏表情包下载异常：${t.message ?: t.javaClass.simpleName}")
            null
        }
    }

    private fun guessMime(url: String): String {
        val path = url.substringBefore('?').substringBefore('#').lowercase()
        return when {
            path.endsWith(".png") -> "image/png"
            path.endsWith(".gif") -> "image/gif"
            path.endsWith(".webp") -> "image/webp"
            path.endsWith(".bmp") -> "image/bmp"
            path.endsWith(".heic") -> "image/heic"
            path.endsWith(".heif") -> "image/heif"
            path.endsWith(".avif") -> "image/avif"
            else -> "image/jpeg"
        }
    }

    private fun extFromMime(mime: String): String = when (mime.lowercase()) {
        "image/png" -> "png"
        "image/gif" -> "gif"
        "image/webp" -> "webp"
        "image/bmp" -> "bmp"
        "image/heic" -> "heic"
        "image/heif" -> "heif"
        "image/avif" -> "avif"
        else -> "jpg"
    }

    private fun sha256(bytes: ByteArray): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) sb.append(String.format(Locale.US, "%02x", b))
        return sb.toString()
    }

    private data class StickerDecision(val save: Boolean, val name: String, val tags: String, val note: String)
}
