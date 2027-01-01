package com.deepsleep.app.qqofficial

import android.content.Context
import android.util.Base64
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

data class QqApiResult(
    val ok: Boolean,
    val status: Int,
    val json: Any?,
    val raw: String,
    val message: String,
    val code: Int,
    /** 官方 err_code（部分接口与 code 不同，例如 40011027）。 */
    val errCode: String = "",
    val traceId: String = "",
    /** 不含 Token 的完整请求地址。 */
    val endpoint: String = "",
    /** 已脱敏的请求体 JSON。 */
    val requestBody: String = "",
    val mode: String = "",
    val msgId: String = "",
    val msgSeq: Int = 0
)

/**
 * 腾讯 QQ 官方机器人 OpenAPI 客户端。
 * 只访问 api.bot.qq.com / sandbox.api.sgroup.qq.com 与 api.bot.qq.com 的取 Token 接口。
 */
class QqOfficialApi(private val context: Context, private val config: () -> JSONObject) {
    companion object {
        private const val TOKEN_KEY = "access_token_v1"
        private const val TOKEN_ENDPOINT = "https://api.bot.qq.com/app/getAppAccessToken"
        private const val PROD_BASE = "https://api.bot.qq.com"
        private const val SANDBOX_BASE = "https://sandbox.api.sgroup.qq.com"
        private val tokenLock = Any()

        @Volatile
        private var memoryToken: JSONObject? = null

        /** 最近一次取 Token 失败的可读原因（不含密钥），供界面与网关错误展示。 */
        @Volatile
        var lastAuthError: String = ""
            private set

        fun invalidateToken(context: Context) {
            memoryToken = null
            QqOfficialSecureStore.remove(context, TOKEN_KEY)
        }

        private class PassiveState(var count: Int, val expiresAt: Long, val max: Int) {
            var nextSeq = count + 1
        }

        private val passiveStates = ConcurrentHashMap<String, PassiveState>()

        private fun passiveTtl(kind: String): Long =
            if (kind == "channel" || kind == "dm") 5 * 60_000L else 60 * 60_000L
    }

    /** 开发者高配额探测缓存：ownerOpenids[0] 在该群是否为群主/管理员。 */
    private val devQuotaCache = ConcurrentHashMap<String, Pair<Boolean, Long>>()

    /** GROUP_MEMBER_ROLE_CHANGE / 群成员变动时失效高配额探测缓存。 */
    fun invalidateGroupRoleCache(groupId: String) {
        if (groupId.isBlank()) return
        devQuotaCache.keys.removeIf { it.startsWith("$groupId\u0000") }
    }

    /**
     * 开发者高配额探测（对齐参考仓库）：显式配置 highPassiveQuotaGroups 优先；
     * 否则用 ownerOpenids 首位探测该群 owner_openid / member_role，确认后放宽到 48。
     * 命中缓存 10 分钟，网络/无权限失败 60 秒后可重探。
     */
    @Synchronized
    private fun developerHighQuota(groupId: String, owner: String): Boolean {
        val key = "$groupId\u0000$owner"
        val now = System.currentTimeMillis()
        devQuotaCache[key]?.let { (hit, at) ->
            if (now - at < 10 * 60_000L) return hit
        }
        var high = false
        var definitive = false
        val info = getGroupInfo(groupId)
        val infoObj = info.json as? JSONObject
        if (info.ok && infoObj != null) {
            val groupOwner = infoObj.optString("owner_openid", "").trim()
            if (groupOwner.isNotBlank() && groupOwner == owner) {
                high = true
                definitive = true
            }
        }
        if (!high) {
            val member = getGroupMember(groupId, owner)
            val memberObj = member.json as? JSONObject
            if (member.ok && memberObj != null) {
                definitive = true
                val role = memberObj.optString("member_role", "").trim().lowercase()
                if (role == "owner" || role == "admin") high = true
            }
        }
        devQuotaCache[key] = high to now
        if (!definitive) {
            QqOfficialLog.add("开发者高配额探测未得到明确结果，暂按普通群 5 条处理")
        }
        return high
    }

    /**
     * 同一 msg_id 的被动回复上限（参考仓库实现）：单聊 4；群聊普通 5、
     * 高配额群 48（显式配置 highPassiveQuotaGroups，或用 ownerOpenids[0] 探测到群主/管理员）。
     */
    private fun maxPassive(kind: String, targetId: String = ""): Int = when (kind) {
        "c2c" -> 4
        "group" -> {
            val groups = QqOfficialConfig.csvList(config().optString("highPassiveQuotaGroups", ""))
            if ("*" in groups || targetId in groups) 48
            else {
                val owner = QqOfficialConfig.csvList(config().optString("ownerOpenids", "")).firstOrNull().orEmpty()
                if (owner.isNotBlank() && developerHighQuota(targetId, owner)) 48 else 5
            }
        }
        else -> 5
    }

    /** 实例侧只读别名：最近一次取 Token 失败原因。 */
    val authError: String get() = Companion.lastAuthError

    /** 当前配置下的 Token 作废（例如网关返回 4004）。 */
    fun invalidateToken() = invalidateToken(context)

    fun tokenStatus(): JSONObject {
        val cached = loadToken()
        return JSONObject().apply {
            put("cached", cached != null)
            if (cached != null) {
                put("expiresAt", cached.optLong("expiresAt", 0))
                put("remainingSec", ((cached.optLong("expiresAt", 0) - System.currentTimeMillis()) / 1000).coerceAtLeast(0))
            }
            put("storage", "Android Keystore AES-GCM")
            put("lastAuthError", lastAuthError)
            val cfg = config()
            put("configured", cfg.optString("appId").isNotBlank() && cfg.optString("appSecret").isNotBlank())
        }
    }

    @Synchronized
    private fun loadToken(): JSONObject? {
        memoryToken?.let { return it }
        val raw = QqOfficialSecureStore.get(context, TOKEN_KEY) ?: return null
        return try {
            JSONObject(raw).also { memoryToken = it }
        } catch (_: Throwable) {
            null
        }
    }

    private fun baseUrl(): String {
        val env = config().optString("env", "sandbox")
        return if ("production".equals(env, true)) PROD_BASE else SANDBOX_BASE
    }

    /** 获取/刷新 access_token，带 60 秒提前刷新与本地加密缓存。 */
    fun accessToken(forceRefresh: Boolean = false): String? {
        val cfg = config()
        val appId = cfg.optString("appId", "").trim()
        val secret = cfg.optString("appSecret", "").trim()
        if (appId.isBlank() || secret.isBlank()) {
            lastAuthError = "未配置 AppID / AppSecret"
            QqOfficialLog.add("未配置 AppID / AppSecret，无法获取 access_token")
            return null
        }
        synchronized(tokenLock) {
            val cached = loadToken()
            if (!forceRefresh && cached != null && cached.optString("appId") == appId &&
                cached.optLong("expiresAt", 0) > System.currentTimeMillis() + 60_000L
            ) {
                return cached.optString("accessToken")
            }
            return try {
                val body = JSONObject().put("appId", appId).put("clientSecret", secret).toString()
                val request = Request.Builder()
                    .url(TOKEN_ENDPOINT)
                    .header("Content-Type", "application/json")
                    .post(body.toRequestBody("application/json; charset=utf-8".toMediaType()))
                    .build()
                QqOfficialHttp.client.newCall(request).execute().use { response ->
                    val raw = response.body?.string().orEmpty()
                    if (!response.isSuccessful) {
                        lastAuthError = "获取 access_token 失败：HTTP ${response.code} ${raw.take(160)}"
                        QqOfficialLog.add(lastAuthError)
                        return null
                    }
                    val json = try { JSONObject(raw) } catch (_: Throwable) { JSONObject() }
                    val token = json.optString("access_token", "")
                    if (token.isBlank()) {
                        // 官方 Token 接口失败时 HTTP 仍可能是 200，必须看响应体 code。
                        val code = json.optInt("code", 0)
                        val serverMessage = json.optString("message", "").trim()
                        lastAuthError = when (code) {
                            100007 -> "AppID 无效，或机器人已被封禁/删除（code 100007）"
                            100016 -> "AppID 或 AppSecret 不正确，请到开放平台重新复制（code 100016）"
                            10004 -> "AppID 对应的机器人不存在（code 10004）"
                            100001 -> "请求过于频繁，请稍后重试（code 100001）"
                            else -> "获取 access_token 失败" + (if (code != 0) "：code $code" else "") +
                                (if (serverMessage.isNotBlank()) " · $serverMessage" else " · 响应缺少 access_token")
                        }
                        QqOfficialLog.add(lastAuthError + (if (raw.isNotBlank()) " · ${raw.take(180)}" else ""))
                        return null
                    }
                    lastAuthError = ""
                    val expiresIn = json.opt("expires_in")?.toString()?.toLongOrNull() ?: 7200L
                    val stored = JSONObject()
                        .put("appId", appId)
                        .put("accessToken", token)
                        .put("expiresAt", System.currentTimeMillis() + expiresIn * 1000L)
                    memoryToken = stored
                    QqOfficialSecureStore.put(context, TOKEN_KEY, stored.toString())
                    QqOfficialLog.add("access_token 已刷新，约 ${expiresIn} 秒后过期")
                    token
                }
            } catch (t: Throwable) {
                lastAuthError = "获取 access_token 异常：${t.message ?: t.javaClass.simpleName}"
                QqOfficialLog.add(lastAuthError)
                null
            }
        }
    }

    /**
     * 调用官方 REST 接口。401 或 40011027 时清理 Token 后重试一次。
     */
    fun call(
        method: String,
        path: String,
        body: JSONObject? = null,
        query: Map<String, String>? = null
    ): QqApiResult {
        var last: QqApiResult? = null
        val env = config().optString("env", "sandbox")
        val bodyText = body?.toString().orEmpty()
        val msgId = body?.optString("msg_id", "").orEmpty().ifBlank { body?.optString("event_id", "").orEmpty() }
        val msgSeq = body?.optInt("msg_seq", 0) ?: 0
        val passiveBody = msgId.isNotBlank()
        val mode = if (passiveBody) "passive" else "active"
        for (attempt in 0..1) {
            val token = accessToken(attempt > 0) ?: return QqApiResult(
                false, 401, null, "", "无法获取 access_token，请检查 AppID/AppSecret 和网络", 401
            )
            val url = ((baseUrl() + path).toHttpUrlOrNull()
                ?: return QqApiResult(false, 400, null, "", "非法 API 路径", 400))
                .newBuilder()
                .apply { query?.forEach { (k, v) -> addQueryParameter(k, v) } }
                .build()
            val builder = Request.Builder().url(url).header("Authorization", "QQBot $token")
            if (body != null) {
                builder.method(method, body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            } else {
                builder.method(method, null)
            }
            var retryNext = false
            try {
                QqOfficialHttp.client.newCall(builder.build()).execute().use { response ->
                    val raw = response.body?.string().orEmpty()
                    val parsed = parseJson(raw)
                    if (!response.isSuccessful) {
                        val obj = parsed as? JSONObject
                        val message = obj?.optString("message")?.takeIf { it.isNotBlank() }
                            ?: "HTTP ${response.code} ${raw.take(180)}"
                        val code = obj?.optInt("code", response.code) ?: response.code
                        val errCode = obj?.optString("err_code", "").orEmpty()
                        val traceId = obj?.optString("trace_id", "").orEmpty()
                            .ifBlank { response.header("X-Tps-trace-ID", "").orEmpty() }
                        val result = QqApiResult(
                            false, response.code, parsed, raw, message, code,
                            errCode, traceId, url.toString(), QqOfficialLog.redact(bodyText.take(800)),
                            mode, msgId, msgSeq
                        )
                        QqOfficialLog.add(
                            "API $method $path 失败：env=$env url=$url mode=$mode" +
                                " msg_id=${msgId.ifBlank { "-" }} msg_seq=${if (msgSeq > 0) msgSeq else "-"}" +
                                " HTTP=${response.code} code=$code" +
                                (if (errCode.isNotBlank()) " err_code=$errCode" else "") +
                                (if (traceId.isNotBlank()) " trace_id=$traceId" else "") +
                                " message=$message" +
                                (if (bodyText.isNotBlank()) " request=${QqOfficialLog.redact(bodyText.take(800))}" else "")
                        )
                        val tokenInvalid = response.code == 401 || code == 40011027 || errCode == "40011027"
                        if (tokenInvalid) {
                            invalidateToken(context)
                            last = result
                            // 被动回复的 msg_seq 不能复用：这里只作废 Token，把新 seq 的重试交给 sendText。
                            if (passiveBody) return result
                            retryNext = true
                            return@use
                        }
                        return result
                    }
                    val respObj = parsed as? JSONObject
                    val traceId = respObj?.optString("trace_id", "").orEmpty()
                        .ifBlank { response.header("X-Tps-trace-ID", "").orEmpty() }
                    if (body != null && path.contains("/messages") && method == "POST") {
                        val respId = respObj?.optString("id", "").orEmpty()
                        QqOfficialLog.add(
                            "发送成功：env=$env url=$url mode=$mode" +
                                " msg_id=${msgId.ifBlank { "-" }} msg_seq=${if (msgSeq > 0) msgSeq else "-"}" +
                                (if (traceId.isNotBlank()) " trace_id=$traceId" else "") +
                                " response_id=${respId.ifBlank { "-" }} response=${QqOfficialLog.redact(raw.take(500))}"
                        )
                    }
                    return QqApiResult(
                        true, response.code, parsed, raw, "", 0,
                        "", traceId, url.toString(), QqOfficialLog.redact(bodyText.take(800)),
                        mode, msgId, msgSeq
                    )
                }
                if (retryNext) continue
            } catch (t: Throwable) {
                val message = t.message ?: t.javaClass.simpleName
                last = QqApiResult(
                    false, 0, null, "", "网络请求失败：$message", -1,
                    "", "", url.toString(), QqOfficialLog.redact(bodyText.take(800)),
                    mode, msgId, msgSeq
                )
                QqOfficialLog.add("API $method $path 异常：env=$env url=$url mode=$mode msg_id=${msgId.ifBlank { "-" }} msg_seq=${if (msgSeq > 0) msgSeq else "-"} $message")
                // 发送消息的 POST 在网络异常时投递结果不确定，禁止自动重放（会双发）；只对幂等只读请求重试。
                val sendsMessage = method == "POST" && path.contains("/messages")
                if (sendsMessage) break
                if (attempt == 0) continue
            }
        }
        return last ?: QqApiResult(false, 0, null, "", "请求失败", -1)
    }

    private fun parseJson(raw: String): Any? = try {
        val trimmed = raw.trim()
        if (trimmed.startsWith("[")) JSONArray(trimmed) else JSONObject(trimmed)
    } catch (_: Throwable) {
        null
    }

    fun getGateway(): QqApiResult = call("GET", "/gateway")
    fun getSelf(): QqApiResult = call("GET", "/users/@me")
    fun getMenu(): QqApiResult = call("GET", "/v2/menu")
    fun updateMenu(menu: JSONObject): QqApiResult = call("PUT", "/v2/menu", JSONObject().put("menu", menu))
    fun getPanels(scope: String, cursor: String, limit: Int = 50): QqApiResult =
        call("GET", "/v2/panels", query = mapOf("scope" to scope, "cursor" to cursor, "limit" to limit.coerceIn(1, 50).toString()))
    fun createPanel(body: JSONObject): QqApiResult = call("POST", "/v2/panels", body)
    fun updatePanel(panelId: String, body: JSONObject): QqApiResult = call("PUT", "/v2/panels/$panelId", body)
    fun deletePanel(panelId: String): QqApiResult = call("DELETE", "/v2/panels/$panelId")
    fun getGuilds(): QqApiResult = call("GET", "/users/@me/guilds", query = mapOf("limit" to "100"))
    fun getGuild(guildId: String) = call("GET", "/guilds/$guildId")
    fun getGuildChannels(guildId: String) = call("GET", "/guilds/$guildId/channels")
    fun getGuildMembers(guildId: String) = call("GET", "/guilds/$guildId/members", query = mapOf("limit" to "100"))
    fun getGuildRoles(guildId: String) = call("GET", "/guilds/$guildId/roles")

    fun getGroupInfo(groupId: String) = call("GET", "/v2/groups/$groupId/info")
    fun getGroupMembers(groupId: String, cursor: String) =
        call("GET", "/v2/groups/$groupId/members", query = mapOf("cursor" to cursor))
    fun getGroupMember(groupId: String, memberId: String) =
        call("GET", "/v2/groups/$groupId/members/$memberId")
    fun getGroupAnnounces(groupId: String, cursor: String, limit: Int) =
        call("GET", "/v2/groups/$groupId/announces", query = mapOf("cursor" to cursor, "limit" to limit.toString()))
    fun getGroupJoinRequests(groupId: String, cursor: String, limit: Int) =
        call("GET", "/v2/groups/$groupId/join_request_list", query = mapOf("cursor" to cursor, "limit" to limit.toString()))
    fun getGroupBotState(groupId: String) = call("GET", "/v2/groups/$groupId/bot_state")
    fun getGroupRestrictState(groupId: String) = call("GET", "/v2/groups/$groupId/restrict_chat_setting")
    fun getUserInfo(openid: String) = call("GET", "/v2/users/$openid/info")

    fun sendText(
        kind: String,
        targetId: String,
        content: String,
        msgId: String = "",
        eventId: String = "",
        msgSeq: Int? = null,
        markdown: String = "",
        quoteMsgId: String = "",
        allowTokenRetry: Boolean = true
    ): QqApiResult {
        // msg_id 与 event_id 都是官方被动回复凭据：共用同一套时效/次数/msg_seq 计数。
        val passiveKey = msgId.ifBlank { eventId }
        if (passiveKey.isNotBlank()) {
            val stateKey = passiveKey
            val now = System.currentTimeMillis()
            val state = passiveStates[stateKey]
            if (state != null && state.expiresAt < now) {
                return QqApiResult(false, 0, null, "", "被动回复已超过官方时效", "PASSIVE_EXPIRED".hashCode())
            }
            if (state != null && state.count >= state.max) {
                return QqApiResult(false, 0, null, "", "该消息被动回复次数已用完（官方限制）", "PASSIVE_LIMIT".hashCode())
            }
            val useSeq = msgSeq ?: (state?.nextSeq ?: 1)
            val body = buildMessageBody(content, msgId, eventId, useSeq, markdown, quoteMsgId)
            val result = sendTo(kind, targetId, body)
            // 每次请求都推进 msg_seq，包括 40011027/网络失败；重试用新值，避免被幂等去重。
            val next = state ?: PassiveState(0, now + passiveTtl(kind), maxPassive(kind, targetId))
            next.nextSeq = useSeq + 1
            if (result.ok) next.count += 1
            passiveStates[stateKey] = next
            val tokenInvalid = result.status == 401 || result.code == 40011027 || result.errCode == "40011027"
            if (!result.ok && tokenInvalid && allowTokenRetry) {
                invalidateToken(context)
                QqOfficialLog.add("被动回复 Token 失效（code=${result.code} err_code=${result.errCode}），已刷新并换新 msg_seq 重试一次")
                return sendText(kind, targetId, content, msgId, eventId, null, markdown, quoteMsgId, false)
            }
            return result
        }
        return sendTo(kind, targetId, buildMessageBody(content, "", eventId, msgSeq, markdown, quoteMsgId))
    }

    fun sendActiveText(kind: String, targetId: String, content: String, markdown: String = "", quoteMsgId: String = ""): QqApiResult =
        sendTo(kind, targetId, buildMessageBody(content, "", "", null, markdown, quoteMsgId))

    /** Ark / XML 风格卡片。ark 为官方 ark 对象（template_id + kv）。 */
    fun sendArk(
        kind: String, targetId: String, ark: JSONObject,
        msgId: String = "", eventId: String = "", msgSeq: Int? = null
    ): QqApiResult {
        val body = JSONObject().put("msg_type", 3).put("ark", ark)
        if (msgId.isNotBlank()) body.put("msg_id", msgId)
        if (eventId.isNotBlank()) body.put("event_id", eventId)
        if (msgSeq != null && msgSeq > 0) body.put("msg_seq", msgSeq)
        return sendTo(kind, targetId, body)
    }

    private fun buildMessageBody(content: String, msgId: String, eventId: String, msgSeq: Int?, markdown: String, quoteMsgId: String = ""): JSONObject {
        val body = JSONObject()
        if (!msgId.isNullOrBlank()) body.put("msg_id", msgId)
        if (!eventId.isNullOrBlank()) body.put("event_id", eventId)
        if (msgSeq != null && msgSeq > 0) body.put("msg_seq", msgSeq)
        // QQ 官方的“引用”是与被动回复配合的 message_reference；只填 msg_id 时客户端不一定展示引用块。
        if (!quoteMsgId.isNullOrBlank() && (msgId.isBlank() || quoteMsgId != msgId)) {
            body.put("message_reference", JSONObject()
                .put("message_id", quoteMsgId)
                .put("ignore_get_message_error", true))
        } else if (!quoteMsgId.isNullOrBlank()) {
            body.put("message_reference", JSONObject()
                .put("message_id", quoteMsgId)
                .put("ignore_get_message_error", true))
        }
        if (markdown.isNotBlank()) {
            body.put("msg_type", 2)
            body.put("markdown", JSONObject().put("content", markdown.take(4000)))
        } else {
            body.put("msg_type", 0)
            body.put("content", content)
        }
        return body
    }

    private fun sendTo(kind: String, targetId: String, body: JSONObject): QqApiResult {
        val path = when (kind) {
            "c2c" -> "/v2/users/$targetId/messages"
            "group" -> "/v2/groups/$targetId/messages"
            "channel" -> "/channels/$targetId/messages"
            "dm" -> "/dms/$targetId/messages"
            else -> return QqApiResult(false, 400, null, "", "未知会话类型", 400)
        }
        return call("POST", path, body)
    }

    fun uploadMedia(kind: String, targetId: String, fileType: Int, url: String, fileName: String = ""): QqApiResult {
        val path = when (kind) {
            "c2c" -> "/v2/users/$targetId/files"
            "group" -> "/v2/groups/$targetId/files"
            "channel" -> "/channels/$targetId/files"
            else -> return QqApiResult(false, 400, null, "", "该会话类型大文件上传需分片，当前只支持直传", 400)
        }
        val body = JSONObject()
            .put("file_type", fileType.coerceIn(1, 4))
            .put("url", url)
            .put("srv_send_msg", false)
        if (fileName.isNotBlank()) body.put("file_name", fileName)
        return call("POST", path, body)
    }

    /** 本地二进制上传（官方硬限制 5MB 内）；file_type 1=图片 2=视频 3=语音 4=文件。 */
    fun uploadMediaData(
        kind: String, targetId: String, fileType: Int, bytes: ByteArray,
        fileName: String, mime: String = ""
    ): QqApiResult {
        val path = when (kind) {
            "c2c" -> "/v2/users/$targetId/files"
            "group" -> "/v2/groups/$targetId/files"
            "channel" -> "/channels/$targetId/files"
            else -> return QqApiResult(false, 400, null, "", "该会话类型不支持本地二进制上传", 400)
        }
        if (bytes.size > 5 * 1024 * 1024) {
            return QqApiResult(false, 400, null, "", "本地文件超过官方 5MB 直传上限，请用公网 URL 或分片上传", 400)
        }
        val body = JSONObject()
            .put("file_type", fileType.coerceIn(1, 4))
            .put("file_name", fileName.ifBlank { "file" })
            .put("file_data", Base64.encodeToString(bytes, Base64.NO_WRAP))
        if (mime.isNotBlank()) body.put("mime_type", mime)
        return call("POST", path, body)
    }

    fun sendMediaData(
        kind: String, targetId: String, fileType: Int, bytes: ByteArray,
        fileName: String, msgId: String = "", eventId: String = "", msgSeq: Int? = null
    ): QqApiResult {
        val uploaded = uploadMediaData(kind, targetId, fileType, bytes, fileName)
        if (!uploaded.ok) return uploaded
        val fileInfo = (uploaded.json as? JSONObject)?.optString("file_info", "").orEmpty()
        if (fileInfo.isBlank()) {
            return QqApiResult(false, 400, uploaded.json, uploaded.raw, "上传成功但未返回 file_info", 400)
        }
        val body = JSONObject().put("msg_type", 7).put("media", JSONObject().put("file_info", fileInfo))
        if (msgId.isNotBlank()) body.put("msg_id", msgId)
        if (eventId.isNotBlank()) body.put("event_id", eventId)
        if (msgSeq != null && msgSeq > 0) body.put("msg_seq", msgSeq)
        return sendTo(kind, targetId, body)
    }

    fun sendMedia(
        kind: String,
        targetId: String,
        fileType: Int,
        url: String,
        msgId: String = "",
        eventId: String = "",
        msgSeq: Int? = null
    ): QqApiResult {
        val uploaded = uploadMedia(kind, targetId, fileType, url)
        if (!uploaded.ok) return uploaded
        val fileInfo = (uploaded.json as? JSONObject)?.optString("file_info", "").orEmpty()
        if (fileInfo.isBlank()) {
            return QqApiResult(false, 400, uploaded.json, uploaded.raw, "上传成功但未返回 file_info", 400)
        }
        val body = JSONObject().put("msg_type", 7).put("media", JSONObject().put("file_info", fileInfo))
        if (msgId.isNotBlank()) body.put("msg_id", msgId)
        if (eventId.isNotBlank()) body.put("event_id", eventId)
        if (msgSeq != null && msgSeq > 0) body.put("msg_seq", msgSeq)
        return sendTo(kind, targetId, body)
    }

    fun recallMessage(kind: String, targetId: String, messageId: String): QqApiResult {
        val path = when (kind) {
            "c2c" -> "/v2/users/$targetId/messages/$messageId"
            "group" -> "/v2/groups/$targetId/messages/$messageId"
            "channel" -> "/channels/$targetId/messages/$messageId"
            else -> return QqApiResult(false, 400, null, "", "该类型暂不支持撤回接口", 400)
        }
        return call("DELETE", path)
    }

    fun editChannelMessage(channelId: String, messageId: String, content: String): QqApiResult =
        call("PATCH", "/channels/$channelId/messages/$messageId", JSONObject().put("content", content))

    fun interactionCallback(interactionId: String, code: Int = 0): QqApiResult =
        call("PUT", "/interactions/$interactionId", JSONObject().put("code", code))

    fun groupMute(groupId: String, memberOpenid: String, op: String, expireAt: String): QqApiResult =
        call(
            "POST",
            "/v2/groups/$groupId/restrict_chat_setting",
            JSONObject().put(
                "members",
                JSONArray().put(
                    JSONObject().put("op", op).put("member_openid", memberOpenid).put("mute_expire_at", expireAt)
                )
            )
        )

    fun groupKick(groupId: String, memberOpenids: List<String>): QqApiResult =
        call("POST", "/v2/groups/$groupId/batch_remove_members", JSONObject().put("member_openids", JSONArray(memberOpenids)))

    fun groupBlacklist(groupId: String, op: String, memberOpenids: List<String>): QqApiResult =
        call("POST", "/v2/groups/$groupId/member_blacklist", JSONObject().put("op", op).put("member_openids", JSONArray(memberOpenids)))

    fun approveJoin(groupId: String, memberOpenid: String, op: String, joinRequestId: String, reason: String, blacklist: Boolean): QqApiResult {
        val body = JSONObject().put("op", op)
        if (joinRequestId.isNotBlank()) body.put("join_request_id", joinRequestId)
        if (reason.isNotBlank()) body.put("reject_reason", reason)
        if (blacklist) body.put("add_to_member_blacklist", true)
        return call("POST", "/v2/groups/$groupId/approval_join_request/$memberOpenid", body)
    }

    fun guildMute(guildId: String, userId: String, seconds: Long): QqApiResult =
        call("PATCH", "/guilds/$guildId/members/$userId/mute", JSONObject().put("mute_seconds", seconds.toString()).put("mute_end_timestamp", ""))

    fun guildMuteAll(guildId: String, seconds: Long): QqApiResult =
        call("PATCH", "/guilds/$guildId/mute", JSONObject().put("mute_seconds", seconds.toString()).put("mute_end_timestamp", ""))

    fun guildKick(guildId: String, userId: String): QqApiResult =
        call("DELETE", "/guilds/$guildId/members/$userId")

    fun guildRole(guildId: String, userId: String, roleId: String, channelId: String, add: Boolean): QqApiResult {
        val body = if (channelId.isNotBlank()) JSONObject().put("channel", JSONObject().put("id", channelId)) else JSONObject()
        return call(if (add) "PUT" else "DELETE", "/guilds/$guildId/members/$userId/roles/$roleId", body)
    }

    fun clearPassiveStates() = passiveStates.clear()
}
