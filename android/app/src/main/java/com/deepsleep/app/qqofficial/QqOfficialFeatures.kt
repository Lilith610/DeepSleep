package com.deepsleep.app.qqofficial

import android.content.Context
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URLEncoder
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.Random
import java.util.concurrent.TimeUnit

/** 一条功能命令的静态描述（用于一键安装到规则表和官方指令面板）。 */
data class QqFeatureCommand(
    val command: String,
    val name: String,
    val desc: String,
    val permission: String = "everyone"
)

data class QqFeaturePack(
    val id: String,
    val title: String,
    val desc: String,
    val icon: String,
    val category: String,
    val commands: List<QqFeatureCommand>
)

data class QqFeatureResult(
    val text: String = "",
    val audioBytes: ByteArray? = null,
    val audioName: String = "",
    val link: String = ""
)

/**
 * QQ 官方机器人的内置玩法：点歌、猜拳、每日签到、每日运势、漂流瓶。
 * 这些功能不需要用户再写代码；在“功能扩展”里勾选开关即写入规则，并自动注册到官方指令面板。
 */
object QqOfficialFeatures {
    private val ZONE = ZoneId.of("Asia/Shanghai")
    private val DATE_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.CHINA)
    private val http = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    private val PACKS = listOf(
        QqFeaturePack(
            id = "checkin", title = "每日签到", desc = "每天签到领积分，连续签到有额外加成", icon = "📅", category = "日常",
            commands = listOf(QqFeatureCommand("/签到", "签到", "每日签到领积分"))
        ),
        QqFeaturePack(
            id = "fortune", title = "每日运势", desc = "每天一签：宜忌、幸运色、五维评分", icon = "🔮", category = "日常",
            commands = listOf(QqFeatureCommand("/运势", "运势", "今日运势，带宜忌与幸运色"))
        ),
        QqFeaturePack(
            id = "rps", title = "猜拳", desc = "和机器人石头剪刀布，输赢都有台词", icon = "✊", category = "群聊小游戏",
            commands = listOf(QqFeatureCommand("/猜拳", "猜拳", "和机器人石头剪刀布"))
        ),
        QqFeaturePack(
            id = "bottle", title = "漂流瓶", desc = "匿名投瓶、捞瓶、回信，只给匿名瓶子", icon = "🌊", category = "群聊小游戏",
            commands = listOf(QqFeatureCommand("/漂流瓶", "漂流瓶", "匿名丢一句话进海里"))
        ),
        QqFeaturePack(
            id = "music", title = "点歌", desc = "搜歌并发送音频；取不到音频就给歌曲链接", icon = "🎵", category = "影音娱乐",
            commands = listOf(QqFeatureCommand("/点歌", "点歌", "搜歌，机器人发送音频"))
        )
    )

    private fun featureDir(context: Context): File =
        File(context.filesDir, "qqofficial/features").apply { if (!exists()) mkdirs() }

    private fun today(): LocalDate = LocalDate.now(ZONE)
    private fun dayKey(): String = today().format(DATE_FMT)

    private fun readJson(file: File): JSONObject = try {
        if (file.exists()) JSONObject(file.readText(Charsets.UTF_8)) else JSONObject()
    } catch (_: Throwable) { JSONObject() }

    private fun writeJson(file: File, json: JSONObject) {
        try {
            file.parentFile?.let { if (!it.exists()) it.mkdirs() }
            file.writeText(json.toString(), Charsets.UTF_8)
        } catch (t: Throwable) {
            QqOfficialLog.add("功能数据保存失败：${t.message ?: t.javaClass.simpleName}")
        }
    }

    private fun commandsOf(pack: QqFeaturePack): List<JSONObject> = pack.commands.mapIndexed { index, cmd ->
        JSONObject()
            .put("id", "feature-${pack.id}-$index")
            .put("kind", "command")
            .put("enabled", true)
            .put("name", cmd.name)
            .put("command", cmd.command)
            .put("desc", cmd.desc)
            .put("reply", "")
            .put("permission", cmd.permission)
            .put("cooldownSec", 0)
            .put("action", "feature")
            .put("featureId", pack.id)
            .put("prefix", cmd.command)
            .put("scope", "all")
            .put("pattern", "^" + java.util.regex.Pattern.quote(cmd.command) + "(?:\\s|$)")
    }

    fun catalog(context: Context): JSONArray {
        val rules = QqOfficialRules.load(context)
        val installed = HashSet<String>()
        for (i in 0 until rules.length()) {
            val r = rules.optJSONObject(i) ?: continue
            val id = r.optString("featureId", "")
            if (id.isNotBlank() && r.optBoolean("enabled", true)) installed.add(id)
        }
        val out = JSONArray()
        for (p in PACKS) {
            val commands = JSONArray()
            p.commands.forEach { commands.put(it.command) }
            out.put(JSONObject()
                .put("id", p.id)
                .put("title", p.title)
                .put("desc", p.desc)
                .put("icon", p.icon)
                .put("category", p.category)
                .put("commands", commands)
                .put("installed", installed.contains(p.id)))
        }
        return out
    }

    @Synchronized
    fun install(context: Context, id: String): JSONObject {
        val pack = PACKS.firstOrNull { it.id == id }
            ?: return JSONObject().put("ok", false).put("message", "没有这个功能包：$id")
        val old = QqOfficialRules.load(context)
        val kept = JSONArray()
        for (i in 0 until old.length()) {
            val r = old.optJSONObject(i) ?: continue
            if (r.optString("featureId", "") == id) continue
            kept.put(r)
        }
        // 新玩法命令排在前面，保证同名命令由玩法接管；禁用玩法后原来的自定义命令会重新生效。
        val merged = JSONArray()
        commandsOf(pack).forEach { merged.put(it) }
        for (i in 0 until kept.length()) merged.put(kept.get(i))
        val saved = QqOfficialRules.save(context, merged)
        if (!saved.optBoolean("ok", false)) return saved
        QqOfficialLog.add("已启用玩法：${pack.title}（${pack.commands.size} 个命令）")
        return JSONObject().put("ok", true).put("id", id).put("title", pack.title)
            .put("commands", JSONArray(pack.commands.map { it.command }))
    }

    @Synchronized
    fun uninstall(context: Context, id: String): JSONObject {
        val pack = PACKS.firstOrNull { it.id == id }
        val old = QqOfficialRules.load(context)
        val kept = JSONArray()
        var removed = 0
        for (i in 0 until old.length()) {
            val r = old.optJSONObject(i) ?: continue
            if (r.optString("featureId", "") == id) { removed++; continue }
            kept.put(r)
        }
        val saved = QqOfficialRules.save(context, kept)
        if (!saved.optBoolean("ok", false)) return saved
        QqOfficialLog.add("已关闭玩法：${pack?.title ?: id}（移除 $removed 个命令）")
        return JSONObject().put("ok", true).put("id", id).put("removed", removed)
    }

    /* ------------------------------ 实际玩法 ------------------------------ */

    fun handle(
        context: Context, config: JSONObject, featureId: String,
        kind: String, conversation: String, sender: String, target: String,
        body: String, msgId: String
    ): QqFeatureResult {
        return try {
            when (featureId) {
                "checkin" -> checkin(context, sender)
                "fortune" -> fortune(context, conversation, sender, body)
                "rps" -> rps(body)
                "bottle" -> bottle(context, sender, body)
                "music" -> music(body)
                else -> QqFeatureResult("这个玩法还没有实现：$featureId")
            }
        } catch (t: Throwable) {
            QqOfficialLog.add("玩法执行失败（$featureId）：${t.message ?: t.javaClass.simpleName}")
            QqFeatureResult("这个功能刚刚卡了一下，稍后再试试。")
        }
    }

    private fun commandArgs(body: String, command: String): String =
        body.trim().removePrefix(command).trim()

    private fun weekText(): String = when (today().dayOfWeek.value) {
        1 -> "周一"; 2 -> "周二"; 3 -> "周三"; 4 -> "周四"; 5 -> "周五"; 6 -> "周六"; else -> "周日"
    }

    private fun checkin(context: Context, sender: String): QqFeatureResult = synchronized(this) {
        val who = sender.ifBlank { "unknown" }
        val file = File(featureDir(context), "checkin.json")
        val root = readJson(file)
        val users = root.optJSONObject("users") ?: JSONObject()
        val user = users.optJSONObject(who) ?: JSONObject()
        val today = dayKey()
        val yesterday = today().minusDays(1).format(DATE_FMT)
        if (user.optString("last", "") == today) {
            return@synchronized QqFeatureResult(
                "📅 你今天已经签过到啦。\n已连续 ${user.optInt("streak", 1)} 天，积分 ${user.optInt("points", 0)}。明天再来～"
            )
        }
        val streak = if (user.optString("last", "") == yesterday) user.optInt("streak", 0) + 1 else 1
        val reward = 5 + minOf(streak - 1, 5) + Random().nextInt(4)
        val points = user.optInt("points", 0) + reward
        val total = user.optInt("total", 0) + 1
        user.put("last", today).put("streak", streak).put("points", points).put("total", total)
        users.put(who, user)
        root.put("users", users)
        writeJson(file, root)
        val bonus = if (streak >= 7) "\n连签 ${streak} 天，额外加成已经偷偷塞进去了。" else ""
        QqFeatureResult("📅 签到成功！+${reward} 积分\n已连续 ${streak} 天，共签到 ${total} 次，当前 ${points} 积分。$bonus")
    }

    private fun fnv(s: String): Int {
        var h = 0x811c9dc5.toInt()
        for (ch in s) {
            h = h xor ch.code
            h *= 0x01000193
        }
        return h
    }

    private fun fortune(context: Context, conversation: String, sender: String, body: String): QqFeatureResult {
        val target = commandArgs(body, "/运势").take(20)
        val who = if (target.isNotBlank()) target else "你"
        val seed = "fortune:${target.ifBlank { sender }}:${dayKey()}"
        val rng = Random(fnv(seed).toLong().and(0xffffffffL))
        val levels = listOf(
            Triple("大吉", "🌟", "今天你身上有光，别急着证明什么，顺着走就好。"),
            Triple("吉", "🍀", "运气不吵不闹，安安静静地站在你这边。"),
            Triple("中吉", "✨", "中规中矩的好日子，适合把搁着的小事拎出来做掉。"),
            Triple("小吉", "🌤", "小顺利藏在细节里，多留意一点点。"),
            Triple("末吉", "🌙", "慢一点也没关系，今天适合收尾，不适合冲刺。"),
            Triple("平", "☁️", "平平的一天，也挺好的，至少没人来烦你。")
        )
        val level = levels[rng.nextInt(levels.size)]
        val overall = 55 + rng.nextInt(45)
        val dims = listOf("💗 感情", "📚 学业", "💰 财气", "🍃 心情", "🫀 身体").map { label ->
            label + " " + (maxOf(50, minOf(99, overall + rng.nextInt(25) - 12)))
        }
        val colors = listOf("赤红", "雾蓝", "象牙白", "苔绿", "麦金", "墨黑", "樱粉", "烟灰紫", "琥珀", "雨青")
        val good = listOf("早睡", "喝热水", "说真话", "整理桌面", "听旧歌", "给喜欢的人发消息", "安静地吃完一顿饭", "走一段路", "把想说的话写完", "抱抱自己", "吃甜的", "看雨")
        val bad = listOf("硬撑", "熬夜", "跟人抬杠", "空腹喝咖啡", "想太多", "翻旧账", "半夜做决定", "把情绪憋着", "连轴转", "和傻子讲道理", "勉强自己营业", "拿别人惩罚自己")
        val text = buildString {
            appendLine("🔮 今日运势 · $who（${today().format(DATE_FMT)} ${weekText()}）")
            appendLine("${level.second} ${level.first} · 综合 $overall 分")
            appendLine(dims.joinToString("｜"))
            appendLine("宜：${good[rng.nextInt(good.size)]}　忌：${bad[rng.nextInt(bad.size)]}")
            appendLine("幸运色：${colors[rng.nextInt(colors.size)]}　幸运数字：${1 + rng.nextInt(9)}")
            append("> ${level.third}")
        }
        return QqFeatureResult(text)
    }

    private fun rps(body: String): QqFeatureResult {
        val raw = commandArgs(body, "/猜拳").trim().lowercase(Locale.ROOT)
        val hands = listOf("石头", "剪刀", "布")
        val alias = mapOf(
            "石头" to "石头", "拳" to "石头", "石" to "石头", "rock" to "石头", "r" to "石头",
            "剪刀" to "剪刀", "剪" to "剪刀", "刀" to "剪刀", "scissors" to "剪刀", "s" to "剪刀",
            "布" to "布", "布布" to "布", "paper" to "布", "p" to "布"
        )
        val mine = alias[raw] ?: hands[Random().nextInt(3)]
        val hers = hands[Random().nextInt(3)]
        val result = when {
            mine == hers -> "draw"
            (hers == "剪刀" && mine == "石头") || (hers == "布" && mine == "剪刀") || (hers == "石头" && mine == "布") -> "win"
            else -> "lose"
        }
        val lines = when (result) {
            "win" -> listOf("嘿嘿，我赢啦。你手气不太行哦。", "又是我赢～要不要再来一局。", "赢你一下下，就一下下。")
            "lose" -> listOf("唔……这局算你的。", "啊，输了。手滑，真的手滑。", "你运气好而已，再来一次。")
            else -> listOf("平了，我们想到一块去了。", "一样诶，有点巧。", "又没分出胜负，下一局吧。")
        }
        val emoji = mapOf("石头" to "✊", "剪刀" to "✌️", "布" to "🖐")
        return QqFeatureResult("我出 ${emoji[hers]} $hers，你出 ${emoji[mine]} $mine。\n${lines[Random().nextInt(lines.size)]}")
    }

    private fun bottle(context: Context, sender: String, body: String): QqFeatureResult = synchronized(this) {
        val who = sender.ifBlank { "unknown" }
        val file = File(featureDir(context), "bottles.json")
        val root = readJson(file)
        var next = root.optLong("next", 1L)
        val bottles = root.optJSONArray("bottles") ?: JSONArray()
        val daily = root.optJSONObject("daily") ?: JSONObject()
        val raw = commandArgs(body, "/漂流瓶").trim()
        val help = "🌊 漂流瓶\n" +
            "/漂流瓶 丢 <一句话>　把心事装瓶扔出去\n" +
            "/漂流瓶 捞　从海里捞一个别人的瓶子\n" +
            "/漂流瓶 回 <瓶号> <内容>　给捞到的瓶子回话\n" +
            "/漂流瓶 我的　看看自己的瓶子有没有人回\n" +
            "都是匿名的，不会告诉别人是谁写的。"
        if (raw.isBlank()) return@synchronized QqFeatureResult(help)
        val parts = raw.split(Regex("\\s+"), limit = 2)
        val sub = parts[0]
        val rest = parts.getOrElse(1) { "" }.trim()
        if (sub == "我的" || sub == "mine" || sub == "列表" || sub == "list") {
            val mine = ArrayList<JSONObject>()
            for (i in 0 until bottles.length()) {
                val b = bottles.optJSONObject(i) ?: continue
                if (b.optString("owner", "") == who) mine.add(b)
            }
            if (mine.isEmpty()) return@synchronized QqFeatureResult("你还没扔过瓶子。试试：/漂流瓶 丢 今天想说的话")
            val lines = arrayListOf("🍾 你的瓶子")
            mine.takeLast(5).reversed().forEach { b ->
                val replies = b.optJSONArray("replies") ?: JSONArray()
                val brief = b.optString("text", "").replace('\n', ' ').take(24)
                val tail = if (brief.length < b.optString("text", "").length) "…" else ""
                lines.add("${b.optString("id")} $brief$tail　${if (replies.length() > 0) "💌 有 ${replies.length()} 条回信" else "· 还没人回"}")
            }
            lines.add("想看全部回信：/漂流瓶 看 <瓶号>")
            return@synchronized QqFeatureResult(lines.joinToString("\n"))
        }
        if (sub == "看" || sub == "read") {
            val id = rest.split(Regex("\\s+")).firstOrNull().orEmpty().uppercase(Locale.ROOT)
            val b = findBottle(bottles, id)
                ?: return@synchronized QqFeatureResult("没有这个瓶号。")
            if (b.optString("owner", "") != who) return@synchronized QqFeatureResult("别人的瓶子不能翻哦，只能捞。")
            val replies = b.optJSONArray("replies") ?: JSONArray()
            val lines = arrayListOf("🍾 ${b.optString("id")}", "> ${b.optString("text", "").replace('\n', ' ')}")
            if (replies.length() == 0) lines.add("还没有回信。")
            else for (i in maxOf(0, replies.length() - 10) until replies.length()) {
                val r = replies.optJSONObject(i) ?: continue
                lines.add("💌 ${r.optString("text", "").replace('\n', ' ')}")
            }
            return@synchronized QqFeatureResult(lines.joinToString("\n"))
        }
        val dailyKey = dayKey()
        val dailyRecord = daily.optJSONObject(who) ?: JSONObject()
        val rec = if (dailyRecord.optString("day", "") == dailyKey) dailyRecord else JSONObject().put("day", dailyKey)
        if (sub == "丢" || sub == "扔" || sub == "投" || sub == "write") {
            val text = rest.trim()
            if (text.isBlank()) return@synchronized QqFeatureResult("瓶子里总得装点什么呀，比如：/漂流瓶 丢 今天有点想家")
            if (text.length > 200) return@synchronized QqFeatureResult("太长了，瓶子装不下（最多 200 字）。")
            if (rec.optInt("throw", 0) >= 5) return@synchronized QqFeatureResult("今天扔够啦，海面都被你占满了，明天再来吧。")
            val id = next.toString(36).uppercase(Locale.ROOT).padStart(3, '0')
            next++
            bottles.put(JSONObject()
                .put("id", id).put("text", text).put("owner", who)
                .put("at", System.currentTimeMillis()).put("replies", JSONArray()))
            // JSONArray 没有 remove；用新数组保留最新 500 个。
            if (bottles.length() > 500) {
                val compact = JSONArray()
                for (i in bottles.length() - 500 until bottles.length()) compact.put(bottles.get(i))
                root.put("bottles", compact)
            } else {
                root.put("bottles", bottles)
            }
            rec.put("throw", rec.optInt("throw", 0) + 1)
            daily.put(who, rec)
            root.put("next", next).put("daily", daily)
            writeJson(file, root)
            return@synchronized QqFeatureResult("🍾 扔出去啦，瓶号 $id。\n它会漂到谁手里，我也不知道。")
        }
        if (sub == "捞" || sub == "捡" || sub == "pick") {
            val now = System.currentTimeMillis()
            val last = rec.optLong("lastPickAt", 0L)
            if (now - last < 5000L) return@synchronized QqFeatureResult("慢点捞，手会酸……过几秒再来。")
            val pool = ArrayList<JSONObject>()
            for (i in 0 until bottles.length()) {
                val b = bottles.optJSONObject(i) ?: continue
                if (b.optString("owner", "") != who) pool.add(b)
            }
            if (pool.isEmpty()) return@synchronized QqFeatureResult("海面上什么都没有，你先扔一个进去？")
            val b = pool[Random().nextInt(pool.size)]
            rec.put("lastPickAt", now)
            daily.put(who, rec)
            root.put("daily", daily)
            writeJson(file, root)
            return@synchronized QqFeatureResult(
                "🍾 捞到一个瓶子 · 瓶号 ${b.optString("id")}\n> ${b.optString("text", "").replace('\n', ' ')}\n\n想回话就发：/漂流瓶 回 ${b.optString("id")} 你的话"
            )
        }
        if (sub == "回" || sub == "reply") {
            val m = Regex("^([0-9A-Za-z]{1,6})\\s+([\\s\\S]+)$").find(rest)
                ?: return@synchronized QqFeatureResult("格式不对哦：/漂流瓶 回 001 想说的话")
            val id = m.groupValues[1].uppercase(Locale.ROOT)
            val text = m.groupValues[2].trim()
            if (text.isBlank()) return@synchronized QqFeatureResult("回话不能是空的。")
            if (text.length > 200) return@synchronized QqFeatureResult("太长了（最多 200 字）。")
            val b = findBottle(bottles, id)
                ?: return@synchronized QqFeatureResult("没找到瓶号 $id，可能已经漂远了。")
            if (b.optString("owner", "") == who) return@synchronized QqFeatureResult("这是你自己的瓶子呀，回去自己读两遍吧。")
            if (rec.optInt("reply", 0) >= 20) return@synchronized QqFeatureResult("今天回够了，剩下的明天再说。")
            val replies = b.optJSONArray("replies") ?: JSONArray()
            replies.put(JSONObject().put("text", text).put("at", System.currentTimeMillis()))
            b.put("replies", replies)
            rec.put("reply", rec.optInt("reply", 0) + 1)
            daily.put(who, rec)
            root.put("daily", daily)
            writeJson(file, root)
            return@synchronized QqFeatureResult("✉️ 放进 $id 里了。\n它读到的时候会知道的。")
        }
        QqFeatureResult(help)
    }

    private fun findBottle(bottles: JSONArray, id: String): JSONObject? {
        for (i in 0 until bottles.length()) {
            val b = bottles.optJSONObject(i) ?: continue
            if (b.optString("id", "").uppercase(Locale.ROOT) == id) return b
        }
        return null
    }

    /* ------------------------------ 点歌 ------------------------------ */

    private fun httpText(url: String, maxBytes: Int): String? = try {
        val req = Request.Builder().url(url)
            .header("Referer", "https://music.163.com/")
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36")
            .build()
        http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@use null
            val body = res.body ?: return@use null
            val bytes = readLimited(body.byteStream(), maxBytes) ?: return@use null
            String(bytes, Charsets.UTF_8)
        }
    } catch (_: Throwable) { null }

    private fun httpBytes(url: String, maxBytes: Int): ByteArray? = try {
        val req = Request.Builder().url(url)
            .header("Referer", "https://music.163.com/")
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36")
            .build()
        http.newCall(req).execute().use { res ->
            if (!res.isSuccessful) return@use null
            val body = res.body ?: return@use null
            readLimited(body.byteStream(), maxBytes)
        }
    } catch (_: Throwable) { null }

    private fun readLimited(input: java.io.InputStream, maxBytes: Int): ByteArray? {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        var total = 0
        try {
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
                if (total > maxBytes) return null
                out.write(buf, 0, n)
            }
        } finally { try { input.close() } catch (_: Throwable) {} }
        return out.toByteArray()
    }

    private fun music(body: String): QqFeatureResult {
        val keyword = commandArgs(body, "/点歌").trim()
        if (keyword.isBlank()) return QqFeatureResult("🎵 点歌：/点歌 歌名\n例如：/点歌 晴天")
        val url = "https://music.163.com/api/search/get/web?type=1&limit=5&offset=0&s=" +
            URLEncoder.encode(keyword, "UTF-8")
        val raw = httpText(url, 2 * 1024 * 1024)
            ?: return QqFeatureResult("点歌搜索连不上海，稍后再试试。")
        val songs = try {
            JSONObject(raw).optJSONObject("result")?.optJSONArray("songs")
        } catch (_: Throwable) { null }
        val song = songs?.optJSONObject(0)
            ?: return QqFeatureResult("没搜到「$keyword」，换个关键词试试？")
        val name = song.optString("name", keyword)
        val artists = song.optJSONArray("artists")?.let { arr ->
            (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.optString("name", "")?.takeIf { n -> n.isNotBlank() } }.joinToString(" / ")
        } ?: ""
        val id = song.optLong("id", 0L)
        val durationSec = (song.optLong("duration", 0L) / 1000L).toInt()
        val link = "https://music.163.com/#/song?id=$id"
        val time = if (durationSec > 0) "（${durationSec / 60}:${String.format(Locale.CHINA, "%02d", durationSec % 60)}）" else ""
        val header = "🎵 点歌 · $name\n$artists$time\n$link"
        if (id <= 0L) return QqFeatureResult(header)
        val audioUrl = "https://music.163.com/song/media/outer/url?id=$id.mp3"
        val bytes = httpBytes(audioUrl, 5 * 1024 * 1024 - 200_000)
        if (bytes == null || bytes.size < 50_000) {
            return QqFeatureResult("$header\n\n（音频没取到，可能这首需要会员或太大，点链接听吧）")
        }
        val safe = name.replace(Regex("[\\\\/:*?\"<>|\\r\\n]"), "_").take(40)
        return QqFeatureResult(
            text = header,
            audioBytes = bytes,
            audioName = "点歌_$safe.mp3",
            link = link
        )
    }
}
