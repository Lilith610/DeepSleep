package com.deepsleep.app.qqofficial

import android.os.Handler
import android.os.Looper
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.Random
import java.util.concurrent.Executors

/**
 * QQ 官方机器人 WebSocket 事件网关。
 * 单连接、op10/op1/op11 心跳、op2 identify / op6 resume、seq、指数退避 + 随机抖动无限重连。
 */
class QqOfficialGateway(
    private val api: QqOfficialApi,
    private val config: () -> JSONObject,
    private val listener: Listener
) {
    interface Listener {
        fun onState(state: String, detail: String)
        fun onReady(user: JSONObject?)
        fun onDispatch(eventType: String, event: JSONObject)
        fun onHeartbeat(intervalMs: Long, ackAt: Long)
    }

    @Volatile var state: String = "stopped"
        private set
    @Volatile var connected = false
        private set
    @Volatile var sessionId: String = ""
        private set
    @Volatile var lastSeq: Long? = null
        private set
    @Volatile var reconnectCount = 0
        private set
    @Volatile var heartbeatIntervalMs = 0L
        private set
    @Volatile var lastHeartbeatAt = 0L
        private set
    @Volatile var lastHeartbeatAckAt = 0L
        private set
    @Volatile var lastError = ""
        private set
    @Volatile var identifiedAt = 0L
        private set
    @Volatile var botUser: JSONObject? = null
        private set

    private val main = Handler(Looper.getMainLooper())
    private val random = Random()
    private val lock = Any()
    /** 取 Token / 网关地址都是阻塞网络调用，绝不能放在主线程。 */
    private val connector = Executors.newSingleThreadExecutor { r ->
        Thread(r, "qq-gateway-connect").apply { isDaemon = true }
    }
    private var socket: WebSocket? = null
    @Volatile private var generation = 0
    @Volatile private var running = false
    private var reconnectAttempt = 0
    private var lastConnectStart = 0L
    private var botUserId = ""

    fun start() {
        synchronized(lock) {
            if (running && (state == "online" || state == "connecting" || state == "authenticating")) return
            running = true
            reconnectAttempt = 0
            main.removeCallbacksAndMessages(null)
            connect()
        }
    }

    fun stop() {
        synchronized(lock) {
            running = false
            generation += 1
            main.removeCallbacksAndMessages(null)
            closeSocket("stop")
            state = "stopped"
            connected = false
            listener.onState("stopped", "已停止")
        }
    }

    /** 服务销毁时真正释放连接线程；之后不会再重新 start。 */
    fun destroy() {
        stop()
        connector.shutdownNow()
    }

    fun reconnectNow() {
        synchronized(lock) {
            if (!running) {
                start()
                return
            }
            generation += 1
            main.removeCallbacksAndMessages(null)
            closeSocket("manual reconnect")
            reconnectAttempt = 0
            reconnectCount += 1
            connect()
        }
    }

    private fun setState(next: String, detail: String) {
        state = next
        connected = next == "online"
        listener.onState(next, detail)
    }

    private fun closeSocket(reason: String) {
        val old = socket
        socket = null
        try { old?.close(1000, reason) } catch (_: Throwable) {}
    }

    private fun connect() {
        val myGeneration: Int
        synchronized(lock) {
            if (!running) return
            val now = System.currentTimeMillis()
            if (now - lastConnectStart < 600L && state == "connecting") return
            lastConnectStart = now
            myGeneration = ++generation
        }
        setState("connecting", "正在获取网关地址")
        try {
            connector.execute { connectBlocking(myGeneration) }
        } catch (t: Throwable) {
            lastError = "连接线程不可用：${t.message ?: t.javaClass.simpleName}"
            QqOfficialLog.add(lastError)
            scheduleReconnect(lastError)
        }
    }

    /** 在专用线程里完成 Token / 网关地址请求，再回到锁内建立 WebSocket。 */
    private fun connectBlocking(myGeneration: Int) {
        if (!running || myGeneration != generation) return
        val token = api.accessToken()
        if (token.isNullOrBlank()) {
            if (!running || myGeneration != generation) return
            lastError = api.authError.ifBlank { "缺少 access_token 或配置错误" }
            scheduleReconnect(lastError)
            return
        }
        if (!running || myGeneration != generation) return
        val gateway = api.getGateway()
        if (!running || myGeneration != generation) return
        if (!gateway.ok) {
            lastError = gateway.message
            scheduleReconnect("获取网关失败：${gateway.message}")
            return
        }
        val url = (gateway.json as? JSONObject)?.optString("url", "").orEmpty()
        if (url.isBlank()) {
            lastError = "网关响应缺少 url"
            scheduleReconnect(lastError)
            return
        }
        synchronized(lock) {
            if (myGeneration != generation || !running) return
            closeSocket("reconnect")
            setState("connecting", "连接 WebSocket")
            socket = QqOfficialHttp.client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    if (myGeneration != generation) return
                    setState("authenticating", "已连接，等待 op10 Hello")
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (myGeneration != generation) return
                    try {
                        handlePayload(text, token)
                    } catch (t: Throwable) {
                        lastError = "解析网关消息失败：${t.message}"
                        QqOfficialLog.add(lastError)
                    }
                }

                override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                    if (myGeneration != generation) return
                    try { webSocket.close(1000, null) } catch (_: Throwable) {}
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (myGeneration != generation) return
                    socket = null
                    if (code == 4004) {
                        // Token 已失效：必须丢缓存，否则重连会拿同一个坏 Token 死循环。
                        api.invalidateToken()
                    }
                    lastError = closeCodeMessage(code, reason)
                    QqOfficialLog.add(lastError)
                    scheduleReconnect(lastError)
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (myGeneration != generation) return
                    socket = null
                    val detail = response?.let { "HTTP ${it.code}" }.orEmpty()
                    lastError = "网关错误：" + (t.message ?: t.javaClass.simpleName) + (if (detail.isNotBlank()) "（$detail）" else "")
                    QqOfficialLog.add(lastError)
                    scheduleReconnect(lastError)
                }
            })
        }
    }

    private fun handlePayload(text: String, token: String) {
        val payload = JSONObject(text)
        val op = payload.optInt("op", -1)
        when (op) {
            10 -> {
                heartbeatIntervalMs = payload.optJSONObject("d")?.optLong("heartbeat_interval", 0L) ?: 0L
                lastHeartbeatAt = System.currentTimeMillis()
                lastHeartbeatAckAt = 0L
                scheduleHeartbeat()
                if (sessionId.isNotBlank() && lastSeq != null) sendResume(token) else sendIdentify(token)
                listener.onHeartbeat(heartbeatIntervalMs, lastHeartbeatAckAt)
            }
            11 -> {
                lastHeartbeatAckAt = System.currentTimeMillis()
                listener.onHeartbeat(heartbeatIntervalMs, lastHeartbeatAckAt)
            }
            1 -> sendHeartbeat()
            7 -> {
                lastError = "服务端要求重连"
                reconnectNow()
            }
            9 -> {
                sessionId = ""
                lastSeq = null
                lastError = "会话无效，重新鉴权"
                QqOfficialLog.add(lastError)
                reconnectNow()
            }
            0 -> {
                val type = payload.optString("t", "")
                val event = payload.optJSONObject("d") ?: JSONObject()
                payload.optString("id", "").takeIf { it.isNotBlank() }?.let { outer ->
                    if (!event.has("_event_id")) event.put("_event_id", outer)
                }
                payload.optLongOrNull("s")?.let { lastSeq = it }
                when (type) {
                    "READY" -> {
                        sessionId = event.optString("session_id", "")
                        botUser = event.optJSONObject("user")
                        botUserId = botUser?.optString("id", "") ?: ""
                        reconnectAttempt = 0
                        identifiedAt = System.currentTimeMillis()
                        setState("online", "网关已就绪：${botUser?.optString("username", "").orEmpty()}")
                        QqOfficialLog.add("网关 READY，机器人：${botUser?.optString("username", "未知")}")
                        listener.onReady(botUser)
                    }
                    "RESUMED" -> {
                        identifiedAt = System.currentTimeMillis()
                        setState("online", "会话已恢复")
                        QqOfficialLog.add("网关 RESUMED")
                    }
                    else -> {
                        if (state != "online") setState("online", "网关在线")
                        listener.onDispatch(type, event)
                    }
                }
            }
        }
    }

    private fun sendIdentify(token: String) {
        val cfg = config()
        val intents = cfg.optInt("intents", QqOfficialConfig.DEFAULT_INTENTS)
        val shardIndex = cfg.optInt("shardIndex", 0)
        val shardCount = cfg.optInt("shardCount", 1).coerceAtLeast(1)
        val data = JSONObject()
            .put("token", "QQBot $token")
            .put("intents", intents)
            .put("shard", org.json.JSONArray().put(shardIndex).put(shardCount))
            .put("properties", JSONObject().put("\$os", "android").put("\$browser", "deepsleep").put("\$device", "DeepSleep Android"))
        send(JSONObject().put("op", 2).put("d", data))
        QqOfficialLog.add("发送 IDENTIFY，intents=$intents shard=$shardIndex/$shardCount")
    }

    private fun sendResume(token: String) {
        val data = JSONObject().put("token", "QQBot $token").put("session_id", sessionId).put("seq", lastSeq)
        send(JSONObject().put("op", 6).put("d", data))
        QqOfficialLog.add("发送 RESUME，seq=$lastSeq")
    }

    private fun sendHeartbeat() {
        val now = System.currentTimeMillis()
        lastHeartbeatAt = now
        if (lastHeartbeatAckAt > 0 && heartbeatIntervalMs > 0 && now - lastHeartbeatAckAt > heartbeatIntervalMs * 2 + 10_000L) {
            lastError = "心跳超过两个周期无 ACK，重连"
            QqOfficialLog.add(lastError)
            reconnectNow()
            return
        }
        val current = lastSeq
        send(JSONObject().put("op", 1).put("d", current ?: JSONObject.NULL))
        scheduleHeartbeat()
    }

    private fun scheduleHeartbeat() {
        main.removeCallbacks(heartbeatTask)
        val interval = heartbeatIntervalMs
        if (!running || interval <= 0) return
        main.postDelayed(heartbeatTask, interval.coerceAtLeast(1000L))
    }

    private val heartbeatTask = Runnable {
        if (running && socket != null) sendHeartbeat()
    }

    private fun send(obj: JSONObject) {
        val current = socket
        if (current == null) {
            lastError = "WebSocket 尚未连接"
            return
        }
        try { current.send(obj.toString()) } catch (t: Throwable) {
            lastError = "发送网关消息失败：${t.message}"
            QqOfficialLog.add(lastError)
        }
    }

    private fun scheduleReconnect(reason: String) {
        synchronized(lock) {
            if (!running) return
            connected = false
            state = "reconnecting"
            reconnectCount += 1
            reconnectAttempt += 1
            val exp = (1L shl reconnectAttempt.coerceAtMost(6)) * 1000L
            val delay = exp.coerceAtMost(60_000L) + random.nextInt(1000).toLong()
            listener.onState("reconnecting", "${reason.take(120)}，${delay / 1000}s 后重连")
            QqOfficialLog.add("将在 ${delay}ms 后重连（第 $reconnectAttempt 次）：$reason")
            main.postDelayed({
                if (running) {
                    synchronized(lock) { connect() }
                }
            }, delay)
        }
    }

    private fun closeCodeMessage(code: Int, reason: String): String {
        val hint = when (code) {
            4004 -> "Token 已失效，已清缓存，将重新获取"
            4010 -> "Shard 序号不合法"
            4011 -> "当前机器人需要分片"
            4012 -> "网关版本不合法"
            4013 -> "Intents 不合法"
            4014 -> "Intents 未被授权（检查群聊/单聊或频道能力订阅）"
            4900 -> "网关异常断开，准备重连"
            else -> "网关关闭"
        }
        return "$hint（$code）" + (if (reason.isNotBlank()) " ${reason.take(120)}" else "")
    }

    private fun JSONObject.optLongOrNull(key: String): Long? =
        if (has(key) && !isNull(key)) optLong(key) else null
}
