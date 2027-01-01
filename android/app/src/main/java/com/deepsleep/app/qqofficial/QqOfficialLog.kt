package com.deepsleep.app.qqofficial

import android.content.Context
import org.json.JSONArray
import java.io.File
import java.text.SimpleDateFormat
import java.util.ArrayDeque
import java.util.Date
import java.util.Locale

/** 内存环形日志。所有日志在写入前做脱敏。 */
object QqOfficialLog {
    private const val MAX = 600
    private val lines = ArrayDeque<String>()
    private val time = SimpleDateFormat("MM-dd HH:mm:ss", Locale.CHINA)
    private val fullTime = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
    @Volatile private var file: File? = null

    /** 把日志同步写到公开 Download 目录，方便用文件管理器/ADB 取回诊断（不含密钥，写入前已脱敏）。 */
    fun init(context: Context) {
        if (file != null) return
        try {
            val dir = File("/storage/emulated/0/Download/DeepSleep")
            if (!dir.exists()) dir.mkdirs()
            file = File(dir, "qqofficial.log")
        } catch (_: Throwable) {}
    }

    @Synchronized
    fun add(message: String?) {
        val text = redact(message.orEmpty()).trim()
        if (text.isEmpty()) return
        val line = time.format(Date()) + "  " + text.take(1200)
        lines.addLast(line)
        while (lines.size > MAX) lines.removeFirst()
        try {
            val f = file
            if (f != null) {
                if (f.length() > 1024 * 1024) {
                    val old = File(f.parentFile, "qqofficial.old.log")
                    try { if (old.exists()) old.delete() } catch (_: Throwable) {}
                    try { f.renameTo(old) } catch (_: Throwable) {}
                }
                f.appendText(fullTime.format(Date()) + "  " + text.take(1200) + "\n", Charsets.UTF_8)
            }
        } catch (_: Throwable) {}
    }

    @Synchronized
    fun json(limit: Int): String {
        val max = limit.coerceIn(1, MAX)
        val skip = (lines.size - max).coerceAtLeast(0)
        val out = JSONArray()
        var index = 0
        for (line in lines) {
            if (index++ >= skip) out.put(line)
        }
        return out.toString()
    }

    @Synchronized
    fun text(): String = lines.joinToString("\n")

    @Synchronized
    fun clear() = lines.clear()

    fun redact(value: String): String {
        var out = value
        out = out.replace(Regex("(?i)(authorization\\s*[:=]\\s*)(\\S+)"), "$1[REDACTED]")
        out = out.replace(Regex("(?i)(access_token|token|clientSecret|appSecret|aiApiKey|apiKey)(\\s*[=:]\\s*)\"?([^\"\\s,}]+)\"?"), "$1$2[REDACTED]")
        out = out.replace(Regex("(?i)(Bearer\\s+)([A-Za-z0-9._~+/=-]{8,})"), "$1[REDACTED]")
        out = out.replace(Regex("(?i)(QQBot\\s+)([A-Za-z0-9._~+/=-]{8,})"), "$1[REDACTED]")
        return out
    }
}
