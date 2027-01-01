package com.deepsleep.app.qqofficial

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.deepsleep.app.AppWorkspace
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * 本地 SQLite 存储：会话、消息、事件、审计、记忆、人设、统计。
 * 不联网，不上传；所有内容都在 App 私有数据库。
 */
class QqOfficialStore(context: Context) : SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {
    private val appContext: Context = context.applicationContext
    companion object {
        private const val DB_NAME = "qq_official.db"
        private const val DB_VERSION = 4
        private const val MAX_MESSAGES_PER_CHAT = 600
        private const val MAX_EVENTS = 2500
        private const val MAX_AUDIT = 1500
        private var eventInserts = 0
    }

    override fun onConfigure(db: SQLiteDatabase) {
        super.onConfigure(db)
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE chats(conversation TEXT PRIMARY KEY, kind TEXT, target TEXT, title TEXT, avatar TEXT, last_at INTEGER, message_count INTEGER DEFAULT 0)")
        db.execSQL("CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT, conversation TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, ts INTEGER NOT NULL, meta TEXT)")
        db.execSQL("CREATE INDEX idx_messages_conv_ts ON messages(conversation, ts)")
        db.execSQL("CREATE INDEX idx_messages_ts ON messages(ts)")
        db.execSQL("CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT UNIQUE, type TEXT, conversation TEXT, payload TEXT, ts INTEGER)")
        db.execSQL("CREATE INDEX idx_events_ts ON events(ts)")
        db.execSQL("CREATE INDEX idx_events_type ON events(type)")
        db.execSQL("CREATE TABLE audit(id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, action TEXT NOT NULL, target TEXT, result TEXT, detail TEXT, operator TEXT)")
        db.execSQL("CREATE INDEX idx_audit_ts ON audit(ts)")
        db.execSQL("CREATE TABLE memories(id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, content TEXT NOT NULL, ts INTEGER NOT NULL)")
        db.execSQL("CREATE INDEX idx_memories_scope ON memories(scope)")
        db.execSQL("CREATE TABLE chat_personas(conversation TEXT PRIMARY KEY, persona TEXT NOT NULL)")
        db.execSQL("CREATE TABLE stats(key TEXT PRIMARY KEY, value INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE stickers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, mime TEXT, path TEXT NOT NULL, tags TEXT, note TEXT, size INTEGER DEFAULT 0, ts INTEGER NOT NULL)")
        db.execSQL("CREATE INDEX idx_stickers_ts ON stickers(ts)")
        createGroupMembers(db)
    }

    private fun createGroupMembers(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE IF NOT EXISTS group_members(group_openid TEXT NOT NULL, member_openid TEXT NOT NULL, username TEXT, last_at INTEGER, msg_count INTEGER DEFAULT 0, PRIMARY KEY(group_openid, member_openid))")
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_group_members_last ON group_members(group_openid, last_at)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("CREATE TABLE IF NOT EXISTS stickers(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, mime TEXT, path TEXT NOT NULL, tags TEXT, note TEXT, size INTEGER DEFAULT 0, ts INTEGER NOT NULL)")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_stickers_ts ON stickers(ts)")
        }
        // v3/v4 留给群成员名册与后续索引；IF NOT EXISTS 保证从任意旧版本升级都安全。
        if (oldVersion < 4) createGroupMembers(db)
    }

    private fun todayKey(prefix: String): String =
        prefix + ":" + SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

    private fun withDb(block: (SQLiteDatabase) -> Any?): Any? = try {
        block(writableDatabase)
    } catch (t: Throwable) {
        QqOfficialLog.add("本地数据库错误：${t.message}")
        null
    }

    fun upsertChat(conversation: String, kind: String, target: String, title: String = "", avatar: String = "") {
        withDb { db ->
            val cv = ContentValues()
            cv.put("conversation", conversation)
            cv.put("kind", kind)
            cv.put("target", target)
            if (title.isNotBlank()) cv.put("title", title)
            if (avatar.isNotBlank()) cv.put("avatar", avatar)
            cv.put("last_at", System.currentTimeMillis())
            val id = db.insertWithOnConflict("chats", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            if (id == -1L) {
                val update = ContentValues()
                if (title.isNotBlank()) update.put("title", title)
                if (avatar.isNotBlank()) update.put("avatar", avatar)
                update.put("last_at", System.currentTimeMillis())
                if (update.size() > 0) db.update("chats", update, "conversation=?", arrayOf(conversation))
            }
        }
    }

    fun addMessage(
        conversation: String,
        role: String,
        content: String,
        meta: String = "",
        kind: String = "",
        target: String = "",
        title: String = "",
        avatar: String = ""
    ): Long {
        val safe = content.take(16000)
        val inserted = (withDb { db ->
            if (kind.isNotBlank() || title.isNotBlank()) upsertChat(conversation, kind.ifBlank { conversation.substringBefore(':') }, target, title, avatar)
            val cv = ContentValues().apply {
                put("conversation", conversation)
                put("role", role)
                put("content", safe)
                put("ts", System.currentTimeMillis())
                put("meta", meta.take(4000))
            }
            val id = db.insert("messages", null, cv)
            if (id > 0) {
                db.execSQL(
                    "DELETE FROM messages WHERE conversation=? AND id NOT IN (SELECT id FROM messages WHERE conversation=? ORDER BY id DESC LIMIT ?)",
                    arrayOf(conversation, conversation, MAX_MESSAGES_PER_CHAT)
                )
                val count = db.rawQuery("SELECT COUNT(*) FROM messages WHERE conversation=?", arrayOf(conversation)).use {
                    if (it.moveToFirst()) it.getInt(0) else 0
                }
                val update = ContentValues().apply {
                    put("last_at", System.currentTimeMillis())
                    put("message_count", count)
                }
                db.update("chats", update, "conversation=?", arrayOf(conversation))
                bumpStat(db, todayKey("msgs"), 1)
            }
            id
        } as? Long) ?: -1L
        if (inserted > 0) syncWorkspaceConversation(conversation)
        return inserted
    }

    /** 往已有消息末尾补内容（用于把识图结果写回原消息，后续轮次也能从历史里看到）。 */
    fun appendMessageContent(id: Long, suffix: String): Boolean {
        if (id <= 0 || suffix.isBlank()) return false
        val ok = (withDb { db ->
            var conversation = ""
            var current = ""
            db.rawQuery("SELECT conversation, content FROM messages WHERE id=?", arrayOf(id.toString())).use { c ->
                if (c.moveToFirst()) {
                    conversation = c.getString(0) ?: ""
                    current = c.getString(1) ?: ""
                }
            }
            if (conversation.isBlank()) return@withDb false
            val merged = (current + suffix).take(16000)
            (db.update("messages", ContentValues().apply { put("content", merged) }, "id=?", arrayOf(id.toString())) > 0)
                .also { if (it) syncWorkspaceConversation(conversation) }
        } as? Boolean) ?: false
        return ok
    }

    /** 按本地自增 id 取一条消息（引用回复/撤回都靠它）。 */
    fun messageById(id: Long): JSONObject? {
        if (id <= 0) return null
        return try {
            readableDatabase.rawQuery(
                "SELECT id, conversation, role, content, ts, meta FROM messages WHERE id=? LIMIT 1",
                arrayOf(id.toString())
            ).use { c -> if (c.moveToFirst()) messageJson(c) else null }
        } catch (_: Throwable) { null }
    }

    /** 按 QQ 的完整 msg_id 找本地入库的那条消息（入站引用补全原文用）。 */
    fun findByQqMsgId(conversation: String, qqMsgId: String): JSONObject? {
        val id = qqMsgId.trim()
        if (id.isBlank()) return null
        return try {
            readableDatabase.rawQuery(
                "SELECT id, conversation, role, content, ts, meta FROM messages " +
                    "WHERE conversation=? AND meta LIKE ? ORDER BY id DESC LIMIT 1",
                arrayOf(conversation, "%msgid:$id%")
            ).use { c -> if (c.moveToFirst()) messageJson(c) else null }
        } catch (_: Throwable) { null }
    }

    /** 最近一条入站用户消息（手动代发失败时，用它带 msg_id 走被动回复，避开主动配额）。 */
    fun latestInbound(conversation: String, maxAgeMs: Long = 58 * 60_000L): JSONObject? {
        return try {
            readableDatabase.rawQuery(
                "SELECT id, conversation, role, content, ts, meta FROM messages " +
                    "WHERE conversation=? AND role='user' AND meta LIKE '%msgid:%' AND ts>=? ORDER BY id DESC LIMIT 1",
                arrayOf(conversation, (System.currentTimeMillis() - maxAgeMs).toString())
            ).use { c -> if (c.moveToFirst()) messageJson(c) else null }
        } catch (_: Throwable) { null }
    }

    /** 最近 N 条机器人说过的话；撤回由服务层按 meta 里的 msgid 决定，已撤回的标记为 recalled。 */
    fun recentAssistantMessages(conversation: String, limit: Int = 30): JSONArray {
        val out = JSONArray()
        try {
            readableDatabase.rawQuery(
                "SELECT id, conversation, role, content, ts, meta FROM messages " +
                    "WHERE conversation=? AND role='assistant' ORDER BY id DESC LIMIT ?",
                arrayOf(conversation, limit.coerceIn(1, 100).toString())
            ).use { c -> while (c.moveToNext()) out.put(messageJson(c)) }
        } catch (_: Throwable) {}
        return out
    }

    /** 在消息 meta 上追加一个标记，例如 ;recalled。 */
    fun appendMeta(id: Long, suffix: String): Boolean {
        if (id <= 0 || suffix.isBlank()) return false
        val current = messageById(id)?.optString("meta", "") ?: return false
        if (current.contains(suffix)) return true
        return try {
            val merged = (current + suffix).take(4000)
            (writableDatabase.update("messages", ContentValues().apply { put("meta", merged) }, "id=?", arrayOf(id.toString())) > 0)
                .also { if (it) {
                    val conv = messageById(id)?.optString("conversation", "") ?: ""
                    if (conv.isNotBlank()) syncWorkspaceConversation(conv)
                } }
        } catch (_: Throwable) { false }
    }

    /**
     * 每个 QQ 群/单聊对应一个长期会话文件，自动同步到 DeepSleep 的“应用私目录 · 工作文件”。
     * 这样 QQ 会话不会污染普通对话列表，但能在设置页工作区里打开、预览和导出。
     */
    private fun syncWorkspaceConversation(conversation: String) {
        if (conversation.isBlank()) return
        try {
            val chat = chat(conversation)
            val rows = ArrayList<JSONObject>()
            readableDatabase.rawQuery(
                "SELECT role, content, ts FROM messages WHERE conversation=? ORDER BY id DESC LIMIT 300",
                arrayOf(conversation)
            ).use { c ->
                while (c.moveToNext()) {
                    rows.add(JSONObject().put("role", c.getString(0)).put("content", c.getString(1)).put("ts", c.getLong(2)))
                }
            }
            if (rows.isEmpty()) return
            rows.reverse()
            val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
            val title = chat?.optString("title", "").orEmpty().ifBlank { conversation }
            val md = StringBuilder()
            md.append("# ").append(title).append("\n\n")
            md.append("- 会话：`").append(conversation).append("`\n")
            md.append("- 类型：").append(chat?.optString("kind", "").orEmpty()).append("\n")
            md.append("- 最近消息：").append(rows.size).append(" 条\n")
            md.append("- 同步时间：").append(fmt.format(Date())).append("\n\n")
            for (r in rows) {
                val who = when (r.optString("role")) {
                    "assistant" -> "小眠"
                    "user" -> "群友/用户"
                    else -> r.optString("role")
                }
                md.append("## ").append(who).append(" · ")
                    .append(fmt.format(Date(r.optLong("ts")))).append("\n\n")
                    .append(r.optString("content", "").take(8000)).append("\n\n")
            }
            val safe = conversation.replace(Regex("[^A-Za-z0-9_-]"), "_").take(64)
            AppWorkspace.write(appContext, "QQ会话-$safe.md", md.toString())
        } catch (_: Throwable) {
            // 工作区只是导出副本，失败不能影响消息入库或机器人回复。
        }
    }

    fun recordEvent(eventId: String, type: String, conversation: String, payload: JSONObject, ts: Long): Boolean {
        val inserted = (withDb { db ->
            val cv = ContentValues().apply {
                put("event_id", eventId.take(160))
                put("type", type.take(80))
                put("conversation", conversation.take(200))
                put("payload", payload.toString().take(12000))
                put("ts", ts)
            }
            val id = db.insertWithOnConflict("events", null, cv, SQLiteDatabase.CONFLICT_IGNORE)
            if (id > 0 && ++eventInserts >= 80) {
                eventInserts = 0
                db.execSQL("DELETE FROM events WHERE seq NOT IN (SELECT seq FROM events ORDER BY seq DESC LIMIT $MAX_EVENTS)")
            }
            id
        } as? Long) ?: -1L
        return inserted > 0
    }

    fun conversations(): JSONArray {
        val out = JSONArray()
        try {
            readableDatabase.rawQuery(
                "SELECT conversation, kind, target, title, avatar, last_at, message_count FROM chats ORDER BY last_at DESC LIMIT 200",
                null
            ).use { c ->
                while (c.moveToNext()) out.put(chatJson(c))
            }
        } catch (_: Throwable) {}
        return out
    }

    private fun chatJson(c: Cursor): JSONObject = JSONObject().apply {
        put("conversation", c.getString(0))
        put("kind", c.getString(1) ?: "")
        put("target", c.getString(2) ?: "")
        put("title", c.getString(3) ?: "")
        put("avatar", c.getString(4) ?: "")
        put("lastAt", c.getLong(5))
        put("count", c.getInt(6))
    }

    fun chat(conversation: String): JSONObject? {
        return try {
            readableDatabase.rawQuery(
                "SELECT conversation, kind, target, title, avatar, last_at, message_count FROM chats WHERE conversation=?",
                arrayOf(conversation)
            ).use { c -> if (c.moveToFirst()) chatJson(c) else null }
        } catch (_: Throwable) { null }
    }

    fun history(conversation: String, limit: Int): JSONArray {
        val out = JSONArray()
        try {
            readableDatabase.rawQuery(
                "SELECT id, conversation, role, content, ts, meta FROM messages WHERE conversation=? ORDER BY id DESC LIMIT ?",
                arrayOf(conversation, limit.coerceIn(1, 500).toString())
            ).use { c ->
                val rows = ArrayList<JSONObject>()
                while (c.moveToNext()) rows.add(messageJson(c))
                for (i in rows.indices.reversed()) out.put(rows[i])
            }
        } catch (t: Throwable) {
            QqOfficialLog.add("读取会话历史失败：${t.message ?: t.javaClass.simpleName}")
        }
        return out
    }

    private fun messageJson(c: Cursor): JSONObject = JSONObject().apply {
        put("id", c.getLong(0))
        put("conversation", c.getString(1) ?: "")
        put("role", c.getString(2) ?: "")
        put("content", c.getString(3) ?: "")
        put("ts", c.getLong(4))
        put("meta", c.getString(5) ?: "")
    }

    private fun messageJsonWithConv(c: Cursor): JSONObject = JSONObject().apply {
        put("id", c.getLong(0))
        put("conversation", c.getString(1) ?: "")
        put("role", c.getString(2) ?: "")
        put("content", c.getString(3) ?: "")
        put("ts", c.getLong(4))
        put("meta", c.getString(5) ?: "")
    }

    fun messages(limit: Int, query: String = ""): JSONArray {
        val out = JSONArray()
        try {
            val q = "%${query.trim().replace("%", "\\%").replace("_", "\\_")}%"
            val sql = if (query.isBlank()) {
                "SELECT id, conversation, role, content, ts, meta FROM messages ORDER BY id DESC LIMIT ?"
            } else {
                "SELECT id, conversation, role, content, ts, meta FROM messages WHERE content LIKE ? ESCAPE '\\' ORDER BY id DESC LIMIT ?"
            }
            val args = if (query.isBlank()) arrayOf(limit.coerceIn(1, 500).toString())
            else arrayOf(q, limit.coerceIn(1, 500).toString())
            readableDatabase.rawQuery(sql, args).use { c ->
                while (c.moveToNext()) out.put(messageJsonWithConv(c))
            }
        } catch (_: Throwable) {}
        return out
    }

    fun events(limit: Int, type: String = "", query: String = ""): JSONArray {
        val out = JSONArray()
        try {
            val conditions = ArrayList<String>()
            val args = ArrayList<String>()
            if (type.isNotBlank()) { conditions.add("type=?"); args.add(type) }
            if (query.isNotBlank()) { conditions.add("payload LIKE ?"); args.add("%$query%") }
            val where = if (conditions.isEmpty()) "" else " WHERE " + conditions.joinToString(" AND ")
            args.add(limit.coerceIn(1, 500).toString())
            readableDatabase.rawQuery(
                "SELECT seq, event_id, type, conversation, payload, ts FROM events$where ORDER BY seq DESC LIMIT ?",
                args.toTypedArray()
            ).use { c ->
                while (c.moveToNext()) {
                    val obj = JSONObject()
                        .put("seq", c.getLong(0))
                        .put("eventId", c.getString(1) ?: "")
                        .put("type", c.getString(2) ?: "")
                        .put("conversation", c.getString(3) ?: "")
                        .put("ts", c.getLong(5))
                    try { obj.put("payload", JSONObject(c.getString(4) ?: "{}")) } catch (_: Throwable) { obj.put("payload", c.getString(4) ?: "") }
                    out.put(obj)
                }
            }
        } catch (_: Throwable) {}
        return out
    }

    fun addAudit(action: String, target: String, result: String, detail: String, operator: String) {
        withDb { db ->
            val cv = ContentValues().apply {
                put("ts", System.currentTimeMillis())
                put("action", action.take(80))
                put("target", target.take(200))
                put("result", result.take(40))
                put("detail", detail.take(2000))
                put("operator", operator.take(120))
            }
            db.insert("audit", null, cv)
            db.execSQL("DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT $MAX_AUDIT)")
        }
    }

    fun audits(limit: Int): JSONArray {
        val out = JSONArray()
        try {
            readableDatabase.rawQuery(
                "SELECT id, ts, action, target, result, detail, operator FROM audit ORDER BY id DESC LIMIT ?",
                arrayOf(limit.coerceIn(1, 500).toString())
            ).use { c ->
                while (c.moveToNext()) out.put(JSONObject().apply {
                    put("id", c.getLong(0))
                    put("ts", c.getLong(1))
                    put("action", c.getString(2) ?: "")
                    put("target", c.getString(3) ?: "")
                    put("result", c.getString(4) ?: "")
                    put("detail", c.getString(5) ?: "")
                    put("operator", c.getString(6) ?: "")
                })
            }
        } catch (_: Throwable) {}
        return out
    }

    fun addMemory(scope: String, content: String): Boolean {
        if (content.isBlank()) return false
        return (withDb { db ->
            db.insert("memories", null, ContentValues().apply {
                put("scope", scope.take(200))
                put("content", content.trim().take(1200))
                put("ts", System.currentTimeMillis())
            })
            true
        } as? Boolean) ?: false
    }

    fun memories(scope: String = "", query: String = "", limit: Int = 100): JSONArray {
        val out = JSONArray()
        try {
            val conditions = ArrayList<String>()
            val args = ArrayList<String>()
            if (scope.isNotBlank()) { conditions.add("scope=?"); args.add(scope) }
            if (query.isNotBlank()) { conditions.add("content LIKE ?"); args.add("%$query%") }
            val where = if (conditions.isEmpty()) "" else " WHERE " + conditions.joinToString(" AND ")
            args.add(limit.coerceIn(1, 300).toString())
            readableDatabase.rawQuery(
                "SELECT id, scope, content, ts FROM memories$where ORDER BY id DESC LIMIT ?",
                args.toTypedArray()
            ).use { c ->
                while (c.moveToNext()) out.put(JSONObject().apply {
                    put("id", c.getLong(0))
                    put("scope", c.getString(1) ?: "")
                    put("content", c.getString(2) ?: "")
                    put("ts", c.getLong(3))
                })
            }
        } catch (_: Throwable) {}
        return out
    }

    fun deleteMemory(id: Long): Boolean = (withDb { db ->
        db.delete("memories", "id=?", arrayOf(id.toString())) > 0
    } as? Boolean) ?: false

    fun setPersona(conversation: String, persona: String) {
        withDb { db ->
            val body = persona.trim()
            if (body.isEmpty()) db.delete("chat_personas", "conversation=?", arrayOf(conversation))
            else db.insertWithOnConflict("chat_personas", null, ContentValues().apply {
                put("conversation", conversation)
                put("persona", body.take(6000))
            }, SQLiteDatabase.CONFLICT_REPLACE)
        }
    }

    fun persona(conversation: String): String {
        return try {
            readableDatabase.rawQuery("SELECT persona FROM chat_personas WHERE conversation=?", arrayOf(conversation)).use {
                if (it.moveToFirst()) it.getString(0) ?: "" else ""
            }
        } catch (_: Throwable) { "" }
    }

    fun setChatTitle(conversation: String, title: String) {
        withDb { db ->
            db.update("chats", ContentValues().apply { put("title", title.take(200)) }, "conversation=?", arrayOf(conversation))
            Unit
        }
    }

    /* ------------------------------ 群成员本地名册 ------------------------------ */

    /**
     * 记录一个在群里发过言的成员：openid 为键，维护可用昵称、最近发言时间与消息数。
     * 只来自本机收到的群消息，不联网、不代表官方完整成员列表。
     */
    fun recordGroupMember(groupOpenid: String, memberOpenid: String, username: String = "") {
        val gid = groupOpenid.trim()
        val uid = memberOpenid.trim()
        if (gid.isBlank() || uid.isBlank()) return
        withDb { db ->
            db.execSQL(
                "INSERT INTO group_members(group_openid, member_openid, username, last_at, msg_count) VALUES(?,?,?,?,1) " +
                    "ON CONFLICT(group_openid, member_openid) DO UPDATE SET " +
                    "msg_count=msg_count+1, last_at=excluded.last_at, " +
                    "username=CASE WHEN excluded.username<>'' THEN excluded.username ELSE username END",
                arrayOf(gid.take(200), uid.take(200), username.trim().take(80), System.currentTimeMillis().toString())
            )
        }
    }

    /** 按群查本地已聊成员名册（最近发言优先）。字段与官方成员兼容，额外带 local=true。 */
    fun groupMembers(groupOpenid: String, limit: Int = 200): JSONArray {
        val out = JSONArray()
        val gid = groupOpenid.trim()
        if (gid.isBlank()) return out
        try {
            readableDatabase.rawQuery(
                "SELECT member_openid, username, last_at, msg_count FROM group_members WHERE group_openid=? ORDER BY last_at DESC LIMIT ?",
                arrayOf(gid, limit.coerceIn(1, 500).toString())
            ).use { c ->
                while (c.moveToNext()) {
                    out.put(JSONObject()
                        .put("member_openid", c.getString(0) ?: "")
                        .put("username", c.getString(1) ?: "")
                        .put("member_role", "member")
                        .put("bot", false)
                        .put("local", true)
                        .put("last_at", c.getLong(2))
                        .put("msg_count", c.getInt(3)))
                }
            }
        } catch (_: Throwable) {}
        return out
    }

    /** 查本地名册里的单个成员；没有返回 null。 */
    fun groupMember(groupOpenid: String, memberOpenid: String): JSONObject? {
        val gid = groupOpenid.trim()
        val uid = memberOpenid.trim()
        if (gid.isBlank() || uid.isBlank()) return null
        return try {
            readableDatabase.rawQuery(
                "SELECT member_openid, username, last_at, msg_count FROM group_members WHERE group_openid=? AND member_openid=? LIMIT 1",
                arrayOf(gid, uid)
            ).use { c ->
                if (c.moveToFirst()) JSONObject()
                    .put("member_openid", c.getString(0) ?: "")
                    .put("username", c.getString(1) ?: "")
                    .put("member_role", "member")
                    .put("bot", false)
                    .put("local", true)
                    .put("last_at", c.getLong(2))
                    .put("msg_count", c.getInt(3))
                else null
            }
        } catch (_: Throwable) { null }
    }

    /**
     * 官方成员列表与本地名册合并：官方成员优先，本地独有成员追加并标 local=true；
     * 官方成员缺昵称时用本地记录的昵称补全。返回新数组，不改官方原数组。
     */
    fun mergeGroupMembers(groupOpenid: String, officialMembers: JSONArray?, limit: Int = 200): JSONArray {
        val out = JSONArray()
        val officialIds = HashSet<String>()
        if (officialMembers != null) {
            for (i in 0 until officialMembers.length()) {
                val m = officialMembers.optJSONObject(i) ?: continue
                val id = m.optString("member_openid", m.optString("openid", "")).trim()
                if (id.isNotBlank()) officialIds.add(id)
                out.put(JSONObject(m.toString()))
            }
        }
        val local = groupMembers(groupOpenid, limit)
        for (i in 0 until local.length()) {
            val lm = local.optJSONObject(i) ?: continue
            val id = lm.optString("member_openid", "").trim()
            if (id.isBlank()) continue
            if (officialIds.contains(id)) {
                // 官方条目已有同一个人：只在官方没给昵称时补本地昵称，不覆盖官方字段。
                for (j in 0 until out.length()) {
                    val om = out.optJSONObject(j) ?: continue
                    if (om.optString("member_openid", om.optString("openid", "")).trim() != id) continue
                    if (om.optString("username", "").isBlank() && lm.optString("username", "").isNotBlank()) {
                        om.put("username", lm.optString("username", ""))
                    }
                    break
                }
            } else {
                out.put(lm)
            }
        }
        return out
    }

    /* ------------------------------ 表情包图库 ------------------------------ */

    fun addSticker(name: String, mime: String, path: String, tags: String, note: String, size: Long): Long {
        return (withDb { db ->
            db.insert("stickers", null, ContentValues().apply {
                put("name", name.trim().take(80))
                put("mime", mime.take(80))
                put("path", path)
                put("tags", tags.trim().take(600))
                put("note", note.trim().take(1200))
                put("size", size)
                put("ts", System.currentTimeMillis())
            })
        } as? Long) ?: -1L
    }

    fun stickers(query: String = ""): JSONArray {
        val out = JSONArray()
        try {
            val q = "%${query.trim().replace("%", "\\%").replace("_", "\\_")}%"
            val sql = if (query.isBlank()) "SELECT id, name, mime, path, tags, note, size, ts FROM stickers ORDER BY ts DESC LIMIT 400"
            else "SELECT id, name, mime, path, tags, note, size, ts FROM stickers WHERE name LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR note LIKE ? ESCAPE '\\' ORDER BY ts DESC LIMIT 400"
            val args = if (query.isBlank()) null else arrayOf(q, q, q)
            readableDatabase.rawQuery(sql, args).use { c ->
                while (c.moveToNext()) out.put(stickerJson(c))
            }
        } catch (_: Throwable) {}
        return out
    }

    fun sticker(id: Long): JSONObject? {
        return try {
            readableDatabase.rawQuery("SELECT id, name, mime, path, tags, note, size, ts FROM stickers WHERE id=?", arrayOf(id.toString())).use { c ->
                if (c.moveToFirst()) stickerJson(c) else null
            }
        } catch (_: Throwable) { null }
    }

    fun updateSticker(id: Long, name: String, tags: String, note: String): Boolean = (withDb { db ->
        db.update("stickers", ContentValues().apply {
            put("name", name.trim().take(80))
            put("tags", tags.trim().take(600))
            put("note", note.trim().take(1200))
        }, "id=?", arrayOf(id.toString())) > 0
    } as? Boolean) ?: false

    fun deleteSticker(id: Long): JSONObject? {
        val old = sticker(id)
        val ok = (withDb { db -> db.delete("stickers", "id=?", arrayOf(id.toString())) > 0 } as? Boolean) ?: false
        return if (ok) old else null
    }

    private fun stickerJson(c: Cursor): JSONObject = JSONObject().apply {
        put("id", c.getLong(0))
        put("name", c.getString(1) ?: "")
        put("mime", c.getString(2) ?: "")
        val path = c.getString(3) ?: ""
        put("path", path)
        put("url", if (path.isBlank()) "" else "file://" + path)
        put("tags", c.getString(4) ?: "")
        put("note", c.getString(5) ?: "")
        put("size", c.getLong(6))
        put("ts", c.getLong(7))
    }

    fun bumpActive() = withDb { bumpStat(it, todayKey("active"), 1) }

    /** 主动消息本地记账（按会话+自然日），用于降级前的剩余额度检查。 */
    fun bumpActiveSend(conversation: String) =
        withDb { bumpStat(it, todayKey("activeSend") + ":" + conversation, 1) }

    fun activeSendCount(conversation: String): Long =
        stat(todayKey("activeSend") + ":" + conversation)

    private fun bumpStat(db: SQLiteDatabase, key: String, delta: Int) {
        db.execSQL("INSERT INTO stats(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=value+?", arrayOf(key, delta, delta))
    }

    fun stats(): JSONObject {
        val out = JSONObject()
        try {
            readableDatabase.rawQuery("SELECT key, value FROM stats", null).use { c ->
                while (c.moveToNext()) {
                    val key = c.getString(0) ?: continue
                    if (key.startsWith(todayKey("msgs").substringBefore(':'))) out.put(key, c.getLong(1))
                }
            }
        } catch (_: Throwable) {}
        return out
    }

    fun todayMessages(): Long = stat(todayKey("msgs"))
    fun todayActive(): Long = stat(todayKey("active"))

    fun stat(key: String): Long {
        return try {
            readableDatabase.rawQuery("SELECT value FROM stats WHERE key=?", arrayOf(key)).use {
                if (it.moveToFirst()) it.getLong(0) else 0L
            }
        } catch (_: Throwable) { 0L }
    }

    fun trimCaches(keepEvents: Int = 400, keepPerChat: Int = 40) {
        withDb { db ->
            db.execSQL("DELETE FROM events WHERE seq NOT IN (SELECT seq FROM events ORDER BY seq DESC LIMIT $keepEvents)")
            db.execSQL("DELETE FROM messages WHERE id NOT IN (SELECT id FROM messages m WHERE (SELECT COUNT(*) FROM messages m2 WHERE m2.conversation=m.conversation AND m2.id>=m.id) <= $keepPerChat)")
            db.execSQL("DELETE FROM audit WHERE id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 300)")
        }
    }
}
