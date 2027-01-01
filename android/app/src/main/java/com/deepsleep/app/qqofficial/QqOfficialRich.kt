package com.deepsleep.app.qqofficial

/**
 * 从 @zaofan/dsh-qqbot 的「富媒体指令」移植：
 * AI 回复正文里可以夹带 [MEDIA:image|来源]、[表情:标签]、[STICKER:id]、
 * [RECALL]/[RECALL:N]、[rf:消息号]。这些标记本身不发给 QQ，而是拆成真实动作。
 */
data class QqRichMedia(val type: String, val source: String)

data class QqRichReply(
    val text: String,
    val media: List<QqRichMedia>,
    val recalls: List<Int>,
    val quoteRef: String,
    val silent: Boolean = false
)

object QqOfficialRich {
    private val mediaRe = Regex(
        "\\[\\s*MEDIA\\s*:\\s*(image|video|voice|file)\\s*\\|\\s*([^\\]]+)]",
        RegexOption.IGNORE_CASE
    )
    private val stickerRe = Regex(
        "\\[\\s*(?:STICKER|表情)\\s*[:：]\\s*([^\\]]+)]",
        RegexOption.IGNORE_CASE
    )
    private val recallRe = Regex("\\[\\s*RECALL(?:\\s*:\\s*(\\d{1,2}))?\\s*]", RegexOption.IGNORE_CASE)
    private val quoteRe = Regex("\\[\\s*rf\\s*:\\s*([^\\]]+)]", RegexOption.IGNORE_CASE)
    private val silentRe = Regex("\\[\\s*(?:SILENT|NO_REPLY|静默|不回复)\\s*]", RegexOption.IGNORE_CASE)

    fun parse(raw: String): QqRichReply {
        val media = ArrayList<QqRichMedia>()
        val recalls = ArrayList<Int>()
        var quoteRef = ""
        var silent = false
        var text = raw

        if (silentRe.containsMatchIn(text)) {
            silent = true
            text = text.replace(silentRe, "")
        }

        // 引用标记：同一段回复只认第一个。
        quoteRe.find(text)?.let {
            quoteRef = it.groupValues.getOrNull(1).orEmpty().trim()
            text = text.replace(it.value, "")
        }

        // 撤回：可写多条；N 限制到 10，避免模型误伤一大片历史。
        recallRe.findAll(text).forEach {
            val n = it.groupValues.getOrNull(1).orEmpty().toIntOrNull() ?: 1
            recalls.add(n.coerceIn(1, 10))
            text = text.replace(it.value, "")
        }

        mediaRe.findAll(text).forEach {
            val type = it.groupValues[1].lowercase()
            val source = it.groupValues[2].trim()
            if (source.isNotBlank()) media.add(QqRichMedia(type, source))
            text = text.replace(it.value, "")
        }

        stickerRe.findAll(text).forEach {
            val source = it.groupValues[1].trim()
            if (source.isNotBlank()) media.add(QqRichMedia("sticker", source))
            text = text.replace(it.value, "")
        }

        // 去掉标记后收拾一下空行与行首空格，但保留正常换行。
        text = text.replace(Regex("[ \\t]+\\n"), "\n")
            .replace(Regex("\\n{3,}"), "\n\n")
            .trim()
        return QqRichReply(text, media, recalls, quoteRef, silent)
    }

    fun describe(media: QqRichMedia): String = when (media.type) {
        "sticker" -> "表情 ${media.source}"
        "image" -> "图片 ${media.source}"
        "video" -> "视频 ${media.source}"
        "voice" -> "语音 ${media.source}"
        "file" -> "文件 ${media.source}"
        else -> media.source
    }
}
