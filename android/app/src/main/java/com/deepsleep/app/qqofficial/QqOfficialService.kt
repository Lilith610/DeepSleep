package com.deepsleep.app.qqofficial

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.deepsleep.app.AppWorkspace
import com.deepsleep.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.OffsetDateTime
import java.util.Random
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * 官方 QQ 机器人前台服务。
 * 生命周期与 WebView 解耦；只通过官方 HTTPS/WS 通信。群聊/私聊不执行任何本机工具。
 */
data class QqPassiveRef(val msgId: String, val eventId: String, val at: Long)

class QqOfficialService : Service(), QqOfficialGateway.Listener {
    companion object {
        @Volatile var instance: QqOfficialService? = null
        // 最近一次收到可被动回复的消息。数据库查询是主路径，内存缓存用于兜底并便于排查。
        private val lastPassive = java.util.concurrent.ConcurrentHashMap<String, QqPassiveRef>()
        private const val PASSIVE_REF_TTL_MS = 58 * 60_000L
        fun rememberPassive(conversation: String, msgId: String, eventId: String) {
            if (conversation.isBlank() || (msgId.isBlank() && eventId.isBlank())) return
            lastPassive[conversation] = QqPassiveRef(msgId, eventId, System.currentTimeMillis())
        }
        fun latestPassiveRef(conversation: String): QqPassiveRef? {
            val ref = lastPassive[conversation] ?: return null
            return if (System.currentTimeMillis() - ref.at <= PASSIVE_REF_TTL_MS) ref else null
        }
        @Volatile var statusJson: String = "{}"
        private const val CHANNEL_ID = "deepsleep_qqofficial"
        private const val NOTIF_ID = 5201
        private const val ACTION_STOP = "com.deepsleep.app.qqofficial.STOP"
        private const val ACTION_RECONNECT = "com.deepsleep.app.qqofficial.RECONNECT"
        private val IMAGE_EXT = Regex("\\.(?:jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?)(?:[?#\\s]|$)", RegexOption.IGNORE_CASE)
        private val VIDEO_EXT = Regex("\\.(?:mp4|mov|m4v|webm|avi|mkv|flv|wmv|mpe?g|3gp)(?:[?#\\s]|$)", RegexOption.IGNORE_CASE)
        private val VOICE_EXT = Regex("\\.(?:silk|amr|mp3|wav|ogg|oga|opus|m4a|aac|flac|wma)(?:[?#\\s]|$)", RegexOption.IGNORE_CASE)

        fun start(context: Context) {
            try {
                ContextCompat.startForegroundService(context, Intent(context, QqOfficialService::class.java))
            } catch (t: Throwable) {
                QqOfficialLog.add("启动官方机器人服务失败：${t.message}")
            }
        }

        fun stop(context: Context) {
            try { context.stopService(Intent(context, QqOfficialService::class.java)) } catch (_: Throwable) {}
        }

        fun reconnect() {
            instance?.gateway?.reconnectNow()
        }
    }

    private lateinit var config: JSONObject
    private lateinit var api: QqOfficialApi
    private lateinit var gateway: QqOfficialGateway
    private lateinit var store: QqOfficialStore
    private lateinit var ai: QqOfficialAiClient
    private lateinit var stickerCollector: QqOfficialStickerCollector
    private lateinit var queue: QqOfficialEventQueue
    private val main = Handler(Looper.getMainLooper())
    private val random = Random()
    private val aux = Executors.newSingleThreadExecutor()
    private val processed = AtomicInteger(0)
    private val lastReplyAt = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private val lastSmartInterject = java.util.concurrent.ConcurrentHashMap<String, Long>()
    private val proactiveCache = java.util.concurrent.ConcurrentHashMap<String, Pair<Boolean, Long>>()
    @Volatile private var running = false
    @Volatile private var workerRunning = false
    @Volatile private var botUser: JSONObject? = null
    @Volatile private var lastEventType = ""
    @Volatile private var lastEventAt = 0L
    @Volatile private var lastProactiveAllowed: Boolean? = null
    @Volatile private var lastProactiveScope = ""
    @Volatile private var lastError = ""
    private var worker: Thread? = null
    private val batchLock = Any()
    private val batchPending = HashMap<String, EventBatch>()
    private val batchTasks = HashMap<String, ScheduledFuture<*>>()
    private val digestLock = Any()
    private val digestPending = HashMap<String, DigestBatch>()
    private val digestTasks = HashMap<String, ScheduledFuture<*>>()
    private val batchTimer = Executors.newSingleThreadScheduledExecutor { r ->
        Thread(r, "qq-official-batch-timer").apply { isDaemon = true }
    }
    private val batchWorker = Executors.newCachedThreadPool { r ->
        Thread(r, "qq-official-batch-reply").apply { isDaemon = true }
    }

    private class EventBatch {
        var triggered: Boolean = false
        val items: MutableList<QqQueuedEvent> = ArrayList()
    }
    private class DigestBatch {
        val items: MutableList<QqQueuedEvent> = ArrayList()
    }
    private var wakeLock: PowerManager.WakeLock? = null
    private var lastNotifyAt = 0L
    private var lastNotifyState = ""
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    private data class ChatInfo(
        val conversation: String,
        val kind: String,
        val target: String,
        val sender: String,
        val title: String,
        val avatar: String
    )

    override fun onCreate() {
        super.onCreate()
        instance = this
        QqOfficialLog.init(this)
        config = QqOfficialConfig.load(this)
        store = QqOfficialStore(this)
        api = QqOfficialApi(this) { config }
        ai = QqOfficialAiClient(this)
        stickerCollector = QqOfficialStickerCollector(this, ai, store)
        queue = QqOfficialEventQueue(256)
        gateway = QqOfficialGateway(api, { config }, this)
        createChannel()
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DeepSleep:QqOfficial").apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Throwable) {}
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (running && !gateway.connected && gateway.state !in setOf("connecting", "authenticating", "online")) {
                        QqOfficialLog.add("网络恢复，尝试重连官方网关")
                        gateway.reconnectNow()
                    }
                }
            }
            networkCallback = cb
            cm?.registerNetworkCallback(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb)
        } catch (_: Throwable) {}
        QqOfficialLog.add("官方机器人服务已创建")
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_RECONNECT -> gateway.reconnectNow()
        }
        startForegroundInternal()
        if (!running) {
            running = true
            config = QqOfficialConfig.load(this)
            startWorker()
            gateway.start()
            QqOfficialLog.add("官方机器人启动")
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        workerRunning = false
        try { gateway.destroy() } catch (_: Throwable) {}
        try { networkCallback?.let { getSystemService(Context.CONNECTIVITY_SERVICE)?.let { cm -> (cm as ConnectivityManager).unregisterNetworkCallback(it) } } } catch (_: Throwable) {}
        networkCallback = null
        queue.clear()
        synchronized(batchLock) {
            batchTasks.values.forEach { try { it.cancel(false) } catch (_: Throwable) {} }
            batchTasks.clear()
            batchPending.clear()
        }
        synchronized(digestLock) {
            digestTasks.values.forEach { try { it.cancel(false) } catch (_: Throwable) {} }
            digestTasks.clear()
            digestPending.clear()
        }
        try { batchTimer.shutdownNow() } catch (_: Throwable) {}
        try { batchWorker.shutdownNow() } catch (_: Throwable) {}
        try { worker?.interrupt() } catch (_: Throwable) {}
        try { aux.shutdownNow() } catch (_: Throwable) {}
        try { store.close() } catch (_: Throwable) {}
        try { wakeLock?.release() } catch (_: Throwable) {}
        wakeLock = null
        try { stopForeground(true) } catch (_: Throwable) {}
        if (instance === this) instance = null
        statusJson = status().toString()
        QqOfficialLog.add("官方机器人服务已停止")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    /** 用户从最近任务划掉 App 时，只要还是机器人在线就重新拉起同一个前台服务。 */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (running) {
            try { startForegroundInternal() } catch (_: Throwable) {}
            QqOfficialService.start(applicationContext)
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            store.trimCaches(keepEvents = 400, keepPerChat = 40)
            QqOfficialLog.add("系统内存吃紧，已清理事件/消息缓存")
        }
    }

    fun reloadConfig() {
        config = QqOfficialConfig.load(this)
        if (running) gateway.reconnectNow()
    }

    fun noteProactiveAllowed(scope: String, allowed: Boolean) {
        lastProactiveScope = scope
        lastProactiveAllowed = allowed
        proactiveCache[scope] = allowed to System.currentTimeMillis()
    }

    /** 主动消息权限：群查 bot_state，单聊查用户 info；未知时现查并缓存 5 分钟。 */
    private fun canSendProactive(info: ChatInfo): Boolean {
        if (info.kind != "group" && info.kind != "c2c") return true
        val scope = info.conversation
        val now = System.currentTimeMillis()
        proactiveCache[scope]?.let { (allowed, at) ->
            if (now - at < 5 * 60_000L) return allowed
        }
        val res = if (info.kind == "group") api.getGroupBotState(info.target) else api.getUserInfo(info.target)
        val data = res.json as? JSONObject
        if (res.ok && data != null) {
            val allowed = data.optBoolean("allow_proactive_msg", false)
            noteProactiveAllowed(scope, allowed)
            return allowed
        }
        QqOfficialLog.add("查询${if (info.kind == "group") "群" else "用户"}主动消息权限失败：${res.message}，按未授权处理")
        return false
    }

    private fun activeDailyLimit(info: ChatInfo): Int = when (info.kind) {
        "group" -> config.optInt("activeGroupDailyLimit", 1000).coerceIn(0, 100000)
        "c2c" -> config.optInt("activeC2cDailyLimit", 4).coerceIn(0, 1000)
        else -> 1000
    }

    /** 主动消息发送前的统一闸门：权限、开关、本地当日剩余额度。返回非空表示禁止发送。 */
    fun activeSendBlock(kind: String, target: String): String? {
        val info = ChatInfo("$kind:$target", kind, target, "", "", "")
        if (!canSendProactive(info)) {
            val reason = "没有主动消息权限或对方关闭了主动消息（${info.conversation}）"
            QqOfficialLog.add("主动消息已停止：$reason")
            return reason
        }
        val limit = activeDailyLimit(info)
        val used = store.activeSendCount(info.conversation)
        if (used >= limit) {
            val reason = "主动消息当日额度已用完（$used/$limit，${info.conversation}）"
            QqOfficialLog.add("主动消息已停止：$reason")
            return reason
        }
        return null
    }

    fun noteActiveSend(kind: String, target: String) {
        store.bumpActiveSend("$kind:$target")
    }

    /** 群角色/权限变化时同步失效 API 缓存与主动权限缓存。 */
    private fun invalidateGroupCaches(gid: String) {
        if (gid.isBlank()) return
        api.invalidateGroupRoleCache(gid)
        proactiveCache.remove("group:$gid")
    }

    private fun startWorker() {
        if (worker?.isAlive == true) return
        workerRunning = true
        worker = thread(name = "qq-official-worker", isDaemon = true) {
            while (workerRunning) {
                val item = queue.poll(800L) ?: continue
                try {
                    processEvent(item)
                } catch (t: Throwable) {
                    lastError = "处理事件失败：${t.message}"
                    QqOfficialLog.add("${lastError}（${item.type}）")
                }
            }
        }
    }

    /* ------------------------------ 通知 ------------------------------ */

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < 26) return
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(CHANNEL_ID, "QQ 官方机器人", NotificationManager.IMPORTANCE_LOW).apply {
            description = "DeepSleep 的 QQ 官方机器人在后台运行时显示"
            setShowBadge(false)
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val open = Intent(this, QqOfficialActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val openPending = PendingIntent.getActivity(this, 1, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val reconnectIntent = Intent(this, QqOfficialService::class.java).setAction(ACTION_RECONNECT)
        val reconnectPending = PendingIntent.getService(this, 2, reconnectIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val stopIntent = Intent(this, QqOfficialService::class.java).setAction(ACTION_STOP)
        val stopPending = PendingIntent.getService(this, 3, stopIntent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val today = store.todayMessages()
        val text = if (gateway.connected) "在线 · 今日 $today 条 · 重连 ${gateway.reconnectCount} 次"
        else when (gateway.state) {
            "connecting", "authenticating" -> "正在连接官方网关…"
            "reconnecting" -> "网关重连中（第 ${gateway.reconnectCount} 次）"
            "stopped" -> "已停止"
            else -> "等待连接"
        }
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("QQ 官方机器人")
            .setContentText(text)
            .setSubText("仅官方 API · 本地处理")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openPending)
            .addAction(0, "重连", reconnectPending)
            .addAction(0, "停止", stopPending)
            .build()
    }

    private fun startForegroundInternal() {
        try {
            val notification = buildNotification()
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIF_ID, notification)
            }
            lastNotifyAt = System.currentTimeMillis()
        } catch (t: Throwable) {
            lastError = "启动前台服务失败：${t.message}"
            QqOfficialLog.add(lastError)
            stopSelf()
        }
    }

    private fun maybeUpdateNotification(force: Boolean = false, state: String = gateway.state) {
        val now = System.currentTimeMillis()
        if (!force && now - lastNotifyAt < 5_000L) return
        if (!force && state == lastNotifyState && now - lastNotifyAt < 60_000L) return
        lastNotifyAt = now
        lastNotifyState = state
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(NOTIF_ID, buildNotification())
        } catch (_: Throwable) {}
    }

    /* ------------------------------ 网关回调 ------------------------------ */

    override fun onState(state: String, detail: String) {
        QqOfficialLog.add("网关状态：$state — ${QqOfficialLog.redact(detail)}")
        maybeUpdateNotification(force = true, state = state)
        statusJson = status().toString()
    }

    override fun onReady(user: JSONObject?) {
        botUser = user
        lastError = ""
        maybeUpdateNotification(force = true, state = "online")
        aux.execute {
            try {
                val res = api.getSelf()
                if (res.ok) {
                    val self = res.json as? JSONObject
                    if (self != null) {
                        botUser = self
                        maybeUpdateNotification(force = true, state = "online")
                        statusJson = status().toString()
                    }
                }
            } catch (_: Throwable) {}
        }
    }

    override fun onDispatch(eventType: String, event: JSONObject) {
        lastEventType = eventType
        lastEventAt = System.currentTimeMillis()
        if (!queue.offer(eventType, event)) {
            QqOfficialLog.add("重复事件已忽略：$eventType")
        }
    }

    override fun onHeartbeat(intervalMs: Long, ackAt: Long) {
        // 心跳本身不写日志，避免刷屏；UI 从 status 读取。
    }

    /* ------------------------------ 事件处理 ------------------------------ */

    private fun parseTs(value: String): Long = try {
        OffsetDateTime.parse(value).toInstant().toEpochMilli()
    } catch (_: Throwable) { System.currentTimeMillis() }

    private fun chatInfo(type: String, d: JSONObject): ChatInfo? {
        val author = d.optJSONObject("author")
        return when (type) {
            "C2C_MESSAGE_CREATE" -> {
                val id = author?.optString("user_openid", "").orEmpty().ifBlank { author?.optString("id", "") ?: "" }
                if (id.isBlank()) return null
                ChatInfo("c2c:$id", "c2c", id, id, author?.optString("username", "") ?: "", author?.optString("avatar", "") ?: "")
            }
            "GROUP_AT_MESSAGE_CREATE", "GROUP_MESSAGE_CREATE" -> {
                val gid = d.optString("group_openid", "")
                if (gid.isBlank()) return null
                ChatInfo("group:$gid", "group", gid, author?.optString("member_openid", author?.optString("id", "") ?: "") ?: "", "", "")
            }
            "AT_MESSAGE_CREATE", "MESSAGE_CREATE" -> {
                val cid = d.optString("channel_id", "")
                if (cid.isBlank()) return null
                ChatInfo("channel:$cid", "channel", cid, author?.optString("id", "") ?: "", "", author?.optString("avatar", "") ?: "")
            }
            "DIRECT_MESSAGE_CREATE" -> {
                val gid = d.optString("guild_id", "")
                if (gid.isBlank()) return null
                ChatInfo("dm:$gid", "dm", gid, author?.optString("id", "") ?: "", "", "")
            }
            else -> null
        }
    }

    private fun processEvent(item: QqQueuedEvent) {
        val type = item.type
        val d = item.event
        val outer = d.optString("_event_id", "")
        val conversation = chatInfo(type, d)?.conversation ?: ""
        val eventId = outer.ifBlank { d.optString("id", "") }.ifBlank {
            type + ":" + d.optString("timestamp", "") + ":" + d.toString().hashCode()
        }
        val ts = parseTs(d.optString("timestamp", ""))
        if (!store.recordEvent(eventId, type, conversation, d, ts)) {
            return
        }
        processed.incrementAndGet()
        when {
            type == "C2C_MESSAGE_CREATE" || type == "GROUP_AT_MESSAGE_CREATE" || type == "GROUP_MESSAGE_CREATE" ||
                type == "AT_MESSAGE_CREATE" || type == "DIRECT_MESSAGE_CREATE" || type == "MESSAGE_CREATE" ->
                enqueueMessageForBatch(item, conversation)
            type == "INTERACTION_CREATE" -> handleInteraction(d)
            type == "FRIEND_ADD" -> {
                QqOfficialLog.add("官方事件：用户添加好友")
                welcome(d, "c2c", d.optString("openid", ""), outer)
            }
            type == "GROUP_ADD_ROBOT" -> {
                val gid = d.optString("group_openid", "")
                if (gid.isNotBlank()) store.upsertChat("group:$gid", "group", gid, "")
                invalidateGroupCaches(gid)
                QqOfficialLog.add("官方事件：机器人被加入群聊")
                welcome(d, "group", gid, outer)
            }
            type == "GROUP_JOIN_REQUEST" -> QqOfficialLog.add("官方事件：新的入群申请（需管理员在白名单内手动审批）")
            type == "GROUP_MEMBER_ROLE_CHANGE" || type == "GROUP_BOT_PERMISSION_CHANGE" ||
                type == "GROUP_RECV_SCOPE_CHANGE" -> {
                val gid = d.optString("group_openid", "")
                invalidateGroupCaches(gid)
                QqOfficialLog.add("官方事件：$type（已清理该群权限/高配额缓存）")
            }
            type == "GROUP_DEL_ROBOT" -> {
                val gid = d.optString("group_openid", "")
                invalidateGroupCaches(gid)
                if (gid.isNotBlank()) proactiveCache["group:$gid"] = false to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：机器人被移出群聊")
            }
            type == "GROUP_MSG_REJECT" -> {
                val gid = d.optString("group_openid", "")
                if (gid.isNotBlank()) proactiveCache["group:$gid"] = false to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：群关闭主动消息（已停止该群主动发送）")
            }
            type == "GROUP_MSG_RECEIVE" -> {
                val gid = d.optString("group_openid", "")
                if (gid.isNotBlank()) proactiveCache["group:$gid"] = true to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：群重新开启主动消息")
            }
            type == "C2C_MSG_REJECT" -> {
                val uid = d.optString("openid", "")
                if (uid.isNotBlank()) proactiveCache["c2c:$uid"] = false to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：用户关闭主动消息（已停止该用户主动发送）")
            }
            type == "C2C_MSG_RECEIVE" -> {
                val uid = d.optString("openid", "")
                if (uid.isNotBlank()) proactiveCache["c2c:$uid"] = true to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：用户重新开启主动消息")
            }
            type == "FRIEND_DEL" -> {
                val uid = d.optString("openid", "")
                if (uid.isNotBlank()) proactiveCache["c2c:$uid"] = false to System.currentTimeMillis()
                QqOfficialLog.add("官方事件：用户删除好友")
            }
            else -> if (type.isNotBlank()) QqOfficialLog.add("官方事件：$type")
        }
        if (processed.get() % 20 == 0) maybeUpdateNotification(false)
    }

    /**
     * 从 @zaofan/dsh-qqbot 的 debounce 移植：消息先入窗口，沉默一段时间或攒够条数后
     * 才整批处理。最后一条作为「当前」，前面所有消息只入库、进历史，不逐条触发 AI。
     * 这样连发 N 句只会得到一次综合回复，频率也不再是一条消息一次。
     */
    private fun enqueueMessageForBatch(item: QqQueuedEvent, conversation: String) {
        if (conversation.isBlank()) {
            handleMessage(item.type, item.event, item.event.optString("_event_id", ""))
            return
        }
        // 群聊定时汇总：非 @ 消息只入库并进入汇总桶，等固定间隔到了一次性交给 AI，
        // 不再每来一条就调用一次模型。@ 默认仍走原来的即时回复，可在设置里关闭。
        if (conversation.startsWith("group:") && config.optBoolean("digestEnabled", false)) {
            val digestDirect = item.type == "GROUP_AT_MESSAGE_CREATE" || item.type == "C2C_MESSAGE_CREATE" ||
                item.type == "AT_MESSAGE_CREATE" || item.type == "DIRECT_MESSAGE_CREATE"
            val immediate = digestDirect && config.optBoolean("digestMentionsImmediate", true)
            if (!immediate) {
                handleMessage(item.type, item.event, item.event.optString("_event_id", ""), storeOnly = true)
                enqueueDigest(item, conversation)
                return
            }
        }
        val enabled = config.optBoolean("batchEnabled", true)
        if (!enabled) {
            handleMessage(item.type, item.event, item.event.optString("_event_id", ""))
            return
        }
        val direct = item.type == "C2C_MESSAGE_CREATE" || item.type == "GROUP_AT_MESSAGE_CREATE" ||
            item.type == "AT_MESSAGE_CREATE" || item.type == "DIRECT_MESSAGE_CREATE"
        val text = item.event.optString("content", "")
        val prefix = config.optString("triggerPrefix", "")
        val triggered = direct || (prefix.isNotBlank() && text.startsWith(prefix))
        val maxMsgs = config.optInt("batchMaxMsgs", 10).coerceIn(1, 50)
        val silence = config.optInt("batchSilenceMs", 3000).coerceIn(0, 15000).toLong()
        val flushNow: EventBatch?
        synchronized(batchLock) {
            val batch = batchPending.getOrPut(conversation) { EventBatch() }
            batch.items.add(item)
            if (triggered) batch.triggered = true
            try { batchTasks.remove(conversation)?.cancel(false) } catch (_: Throwable) {}
            if (batch.items.size >= maxMsgs) {
                flushNow = batch
                batchPending.remove(conversation)
            } else {
                flushNow = null
                batchTasks[conversation] = batchTimer.schedule({
                    val ready: EventBatch?
                    synchronized(batchLock) {
                        ready = batchPending.remove(conversation)
                        batchTasks.remove(conversation)
                    }
                    if (ready != null) batchWorker.execute { runBatch(ready) }
                }, silence, TimeUnit.MILLISECONDS)
            }
        }
        if (flushNow != null) batchWorker.execute { runBatch(flushNow) }
        QqOfficialLog.add("消息进入聚合窗口：${conversation.substringBefore(':')} 阈值=${maxMsgs} 等待=${silence}ms")
    }

    private fun enqueueDigest(item: QqQueuedEvent, conversation: String) {
        val interval = config.optInt("digestIntervalSec", 60).coerceIn(10, 3600)
        val maxMsgs = config.optInt("digestMaxMsgs", 10).coerceIn(1, 500)
        var flushNow: DigestBatch? = null
        synchronized(digestLock) {
            val batch = digestPending.getOrPut(conversation) { DigestBatch() }
            batch.items.add(item)
            if (batch.items.size >= maxMsgs) {
                flushNow = batch
                digestPending.remove(conversation)
                try { digestTasks.remove(conversation)?.cancel(false) } catch (_: Throwable) {}
            } else if (batch.items.size == 1) {
                digestTasks[conversation] = batchTimer.schedule({
                    var ready: DigestBatch? = null
                    synchronized(digestLock) {
                        ready = digestPending.remove(conversation)
                        digestTasks.remove(conversation)
                    }
                    if (ready != null) batchWorker.execute { flushDigest(conversation, ready!!) }
                }, interval.toLong(), TimeUnit.SECONDS)
            } else {
                // 还没到阈值、也不是第一条，继续等定时器。
            }
        }
        QqOfficialLog.add("群消息进入定时汇总：${conversation.substringBefore(':')} 间隔=${interval}s 最多=${maxMsgs}条")
        if (flushNow != null) {
            QqOfficialLog.add("群消息达到汇总上限，提前处理")
            batchWorker.execute { flushDigest(conversation, flushNow!!) }
        }
    }

    /**
     * 把一段时间内的群消息合成一条“当前消息”交给 AI；每批只调用一次对话模型。
     * 图片/表情的 QQ URL 会原样附上并交给 visionModel 识别，视频/语音/文件只附路径，不伪造识别结果。
     */
    private fun flushDigest(conversation: String, batch: DigestBatch) {
        if (batch.items.isEmpty()) return
        try {
            val items = batch.items
            val media = JSONArray()
            val digestIds = JSONArray()
            val seen = HashSet<String>()
            val lines = ArrayList<String>()
            for ((index, item) in items.withIndex()) {
                val e = item.event
                val author = e.optJSONObject("author")
                val who = author?.optString("member_openid", author?.optString("id", "") ?: "").orEmpty()
                val label = if (who.isNotBlank()) "群友·" + who.takeLast(6) else "群友"
                var content = e.optString("content", "").replace(Regex("<@!?[^>]+>"), "").trim()
                if (content.isBlank()) content = "[空消息或只@了机器人]"
                val addressed = item.type == "GROUP_AT_MESSAGE_CREATE" || item.type == "C2C_MESSAGE_CREATE"
                lines.add("${index + 1}. $label: " + (if (addressed) "[@了你] " else "") + content)
                val quote = quoteSummary(e, conversation)
                if (quote.isNotBlank()) lines.add("   $quote")
                val att = attachmentSummary(e)
                if (att.isNotBlank()) att.lines().forEach { lines.add("   $it") }
                val mid = e.optString("id", "")
                if (mid.isNotBlank()) digestIds.put(mid)
                for (name in listOf("attachments", "msg_elements")) {
                    val arr = e.optJSONArray(name) ?: continue
                    for (i in 0 until arr.length()) {
                        val a = arr.optJSONObject(i) ?: continue
                        val url = a.optString("url", a.optString("proxy_url", "")).trim()
                        val filename = a.optString("filename", a.optString("name", "")).trim()
                        val key = url.ifBlank { filename + "|" + a.optString("content_type", "") }
                        if (key.isNotBlank() && seen.add(key)) media.put(JSONObject(a.toString()))
                    }
                }
            }
            val header = "以下是最近 ${items.size} 条群消息（按时间顺序，来自每 ${config.optInt("digestMaxMsgs", 10)} 条或每 ${config.optInt("digestIntervalSec", 60)} 秒结算一次的群聊汇总，不是用户单独对你说的话）。" +
                "请结合上下文，像群里的一员自然地回应一次，不要逐条回复，不要重复大家已经说过的话。" +
                "图片/表情会另行给出识别结果；视频/语音/文件目前只有路径，不能假装看过内容。" +
                "如果这些内容不值得回应，只输出 [SILENT]。"
            val digestText = (header + "\n\n" + lines.joinToString("\n")).take(6000)
            val lastEvent = items.last().event
            val synthetic = JSONObject()
                .put("group_openid", conversation.removePrefix("group:"))
                .put("id", lastEvent.optString("id", ""))
                .put("_event_id", lastEvent.optString("_event_id", ""))
                .put("content", digestText)
                .put("timestamp", lastEvent.optString("timestamp", ""))
                .put("author", lastEvent.optJSONObject("author") ?: JSONObject().put("member_openid", ""))
                .put("attachments", media)
                .put("_digest", true)
                .put("_digest_msg_ids", digestIds)
            // 汇总发群属于主动消息：没有主动权限时不能调用 AI / 发群，只把这段汇总写进本地上下文，
            // 下次被 @ 时随历史读给模型（meta=digestcontext）。
            val digestInfo = ChatInfo(conversation, "group", conversation.removePrefix("group:"), "", "", "")
            if (!canSendProactive(digestInfo)) {
                val contextText = ("【群聊汇总 · 仅作上下文】当时机器人没有主动发言权限，所以没有在群里回复。" +
                    "以下是群里最近的 ${items.size} 条消息，供你之后被 @ 时参考：\n\n" + lines.joinToString("\n")).take(16000)
                store.addMessage(conversation, "user", contextText, "digestcontext;digest:${items.size}",
                    "group", digestInfo.target, "", "")
                QqOfficialLog.add("群聊汇总未发送：没有主动消息权限，已写入本地上下文（${conversation.substringBefore(':')}，${items.size} 条）")
                return
            }
            QqOfficialLog.add("群聊汇总触发：消息=${items.size} 条 媒体=${media.length()} 个 聊天=${conversation.substringBefore(':')}")
            handleMessage("GROUP_MESSAGE_CREATE", synthetic, lastEvent.optString("_event_id", ""),
                storeOnly = false, forceTrigger = true)
        } catch (t: Throwable) {
            lastError = "群聊汇总失败：${t.message}"
            QqOfficialLog.add(lastError)
        }
    }

    private fun runBatch(batch: EventBatch) {
        if (batch.items.isEmpty()) return
        try {
            val last = batch.items.size - 1
            for ((index, item) in batch.items.withIndex()) {
                handleMessage(
                    item.type,
                    item.event,
                    item.event.optString("_event_id", ""),
                    storeOnly = index != last,
                    forceTrigger = batch.triggered && index == last
                )
            }
        } catch (t: Throwable) {
            lastError = "批量处理失败：${t.message}"
            QqOfficialLog.add(lastError)
        }
    }

    /**
     * 推断 QQ 附件的真实媒体类型。
     * 实测群聊里图片/表情的 content_type 常常是 "file"（不是用 image 开头的类型），
     * 必须再结合扩展名、宽高和 QQ 媒体 URL 的 appid 判断，否则根本不会进识图流程。
     * 判定顺序与 zaofan/dsh-qqbot 的 inferMediaKind 保持一致。
     */
    private fun inferMediaKind(a: JSONObject): String {
        val ct = a.optString("content_type", a.optString("contentType", "")).trim().lowercase()
        if (ct == "voice" || ct.startsWith("audio/")) return "voice"
        if (ct == "image" || ct.startsWith("image/")) return "image"
        if (ct == "video" || ct.startsWith("video/")) return "video"
        val filename = a.optString("filename", a.optString("name", "")).trim()
        val url = a.optString("url", a.optString("proxy_url", "")).trim()
        val hay = "$filename $url"
        if (IMAGE_EXT.containsMatchIn(hay)) return "image"
        if (VIDEO_EXT.containsMatchIn(hay)) return "video"
        if (VOICE_EXT.containsMatchIn(hay)) return "voice"
        if (a.optInt("width", 0) > 0 && a.optInt("height", 0) > 0) return "image"
        if (url.isNotBlank()) {
            if (Regex("[?&]orgfmt=", RegexOption.IGNORE_CASE).containsMatchIn(url)) return "video"
            val appid = Regex("[?&]appid=(\\d+)").find(url)?.groupValues?.getOrNull(1).orEmpty()
            if (appid in setOf("1403")) return "voice"
            if (appid in setOf("1406", "1407")) return "image"
            if (appid == "1415") return "video"
        }
        return "file"
    }

    /** 把 QQ 的图片/表情/文件/语音附件转成可读摘要，既进面板历史，也进 AI 上下文。 */
    private fun attachmentSummary(d: JSONObject): String {
        val out = ArrayList<String>()
        fun add(listName: String) {
            val arr = d.optJSONArray(listName) ?: return
            for (i in 0 until arr.length()) {
                val a = arr.optJSONObject(i) ?: continue
                val filename = a.optString("filename", a.optString("name", "")).trim()
                val url = a.optString("url", a.optString("proxy_url", "")).trim()
                val kind = inferMediaKind(a)
                val animated = a.optString("content_type", "").lowercase().contains("gif") ||
                    filename.endsWith(".gif", true) || url.contains(".gif", true)
                val label = when (kind) {
                    "image" -> if (animated) "表情" else "图片"
                    "video" -> "视频"
                    "voice" -> "语音"
                    else -> if (filename.isNotBlank() && filename != "null") "文件" else "附件"
                }
                val sb = StringBuilder("[").append(label).append("]")
                if (filename.isNotBlank() && filename != "null") sb.append(" ").append(filename)
                if (url.isNotBlank()) sb.append(" ").append(url)
                val desc = a.optString("description", "").trim()
                if (desc.isNotBlank()) sb.append("（").append(desc).append("）")
                out.add(sb.toString())
            }
        }
        add("attachments")
        add("msg_elements")
        // 同一条附件可能同时出现在两个数组里，按整行去重。
        return out.distinct().joinToString("\n")
    }

    private val timeHeads = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** 同一会话同一分钟只注入一次时间头，格式与插件一致：[YYYY-MM-DD 周X HH:MM]。 */
    private fun groupTimeHead(conversation: String): String {
        val now = java.util.Calendar.getInstance()
        val wd = arrayOf("周日", "周一", "周二", "周三", "周四", "周五", "周六")[now.get(java.util.Calendar.DAY_OF_WEEK) - 1]
        val stamp = String.format(
            java.util.Locale.CHINA, "%04d-%02d-%02d %s %02d:%02d",
            now.get(java.util.Calendar.YEAR), now.get(java.util.Calendar.MONTH) + 1,
            now.get(java.util.Calendar.DAY_OF_MONTH), wd,
            now.get(java.util.Calendar.HOUR_OF_DAY), now.get(java.util.Calendar.MINUTE)
        )
        if (timeHeads[conversation] == stamp) return ""
        timeHeads[conversation] = stamp
        return "[$stamp]"
    }

    private fun imageUrls(d: JSONObject, limit: Int = 4): List<String> {
        val out = ArrayList<String>()
        for (name in listOf("attachments", "msg_elements")) {
            val arr = d.optJSONArray(name) ?: continue
            for (i in 0 until arr.length()) {
                val a = arr.optJSONObject(i) ?: continue
                val url = a.optString("url", a.optString("proxy_url", "")).trim()
                if (inferMediaKind(a) == "image" && url.startsWith("http")) out.add(url)
            }
        }
        return out.distinct().take(limit.coerceIn(1, 12))
    }

    private fun quoteSummary(d: JSONObject, conversation: String): String {
        val ref = d.optJSONObject("message_reference") ?: d.optJSONObject("quote") ?: return ""
        val id = ref.optString("message_id", ref.optString("id", "")).trim()
        if (id.isBlank()) return ""
        // QQ 的引用事件常常只给 message_id，不给原文。先从本地台账补，补不到再退回 id。
        val content = ref.optString("content", "").trim().ifBlank {
            store.findByQqMsgId(conversation, id)?.optString("content", "")?.trim().orEmpty()
        }
        return if (content.isNotBlank()) "[引用] $content" else "[引用消息 $id]"
    }

    private fun handleMessage(
        type: String, d: JSONObject, outerEventId: String,
        storeOnly: Boolean = false, forceTrigger: Boolean = false
    ) {
        val info = chatInfo(type, d) ?: return
        val author = d.optJSONObject("author")
        if (author?.optBoolean("bot", false) == true) return
        val isDigest = d.optBoolean("_digest", false)
        // 群成员本地名册：只要收到群消息就记一笔（含只入库/汇总里的消息），不依赖官方成员接口。
        if (info.kind == "group" && !isDigest) {
            val nickname = author?.optString("username", "").orEmpty()
                .ifBlank { author?.optString("member_name", "").orEmpty() }
                .ifBlank { author?.optString("nickname", "").orEmpty() }
            store.recordGroupMember(info.target, info.sender, nickname)
            // 群友发图时，后台让 AI 判断是否值得收进表情包库；不影响当前消息回复速度。
            if (config.optBoolean("autoStickerSave", true)) {
                aux.execute {
                    try { stickerCollector.maybeCollect(d, info.conversation) }
                    catch (t: Throwable) { QqOfficialLog.add("自动收藏表情包后台异常：${t.message ?: t.javaClass.simpleName}") }
                }
            }
        }
        val msgId = d.optString("id", "")
        // 官方文档允许用 msg_id 或 event_id 被动回复；没有 msg_id 时用外层事件 id 兜底。
        val replyEventId = if (msgId.isBlank()) outerEventId else ""
        val passiveId = msgId.ifBlank { replyEventId }
        if (passiveId.isNotBlank()) rememberPassive(info.conversation, msgId, replyEventId)
        var text = d.optString("content", "").trim()
        val attachments = if (isDigest) "" else attachmentSummary(d)
        val quoted = quoteSummary(d, info.conversation)
        val messageType = d.optInt("message_type", 0)
        if (messageType == 104) text = if (text.isBlank()) "[戳一戳]" else text
        // 群聊/频道里的 @ 标记不进入 AI 文本；@ 已由官方事件触发。
        text = text.replace(Regex("<@!?[^>]+>"), "").trim()
        // 官方指令面板插入的指令常不带 @；以“/”开头时即使 mention 模式也放行到规则匹配。
        val slashCommand = text.startsWith("/")
        var directInteraction = type == "C2C_MESSAGE_CREATE" || type == "GROUP_AT_MESSAGE_CREATE" ||
            type == "AT_MESSAGE_CREATE" || type == "DIRECT_MESSAGE_CREATE"
        if (!directInteraction) {
            val mentions = d.optJSONArray("mentions")
            val selfId = botUser?.optString("id", "").orEmpty()
            if (mentions != null) {
                for (i in 0 until mentions.length()) {
                    val m = mentions.optJSONObject(i) ?: continue
                    val isYou = m.optBoolean("is_you", false) || m.optString("is_you", "") == "true"
                    val mid = m.optString("id", m.optString("member_openid", ""))
                    if (isYou || (selfId.isNotBlank() && mid == selfId)) { directInteraction = true; break }
                }
            }
        }
        QqOfficialLog.add("消息：type=$type kind=${info.kind} direct=$directInteraction storeOnly=$storeOnly force=$forceTrigger len=${text.length}")
        // 群里 @ 机器人时，记录与会话里都显式保留“@机器人”，不要只留正文。
        val botLabel = config.optString("profileName", "").trim()
            .ifBlank { botUser?.optString("username", "").orEmpty().trim() }
            .ifBlank { config.optString("botName", "机器人") }
        val mentionPrefix = if (directInteraction && (info.kind == "group" || info.kind == "channel")) "@$botLabel" else ""
        val storedParts = ArrayList<String>()
        if (mentionPrefix.isNotBlank()) storedParts.add(mentionPrefix)
        if (text.isNotBlank()) storedParts.add(text)
        if (quoted.isNotBlank()) storedParts.add(quoted)
        if (attachments.isNotBlank()) storedParts.add(attachments)
        if (storedParts.isEmpty()) {
            // 纯 @（没有附带文字）同样是一次明确的互动，不能只记一条空消息就结束。
            if (mentionPrefix.isBlank()) storedParts.add(if (directInteraction) "[@了你]" else "[空消息]")
            if (!directInteraction && attachments.isBlank() && !isDigest) {
                store.addMessage(info.conversation, "user", storedParts.joinToString("\n"), "event:$type;sender:${info.sender};msgid:${passiveId}", info.kind, info.target, info.title, info.avatar)
                return
            }
        }
        val storedMessage = storedParts.joinToString("\n")
        val storedId = if (isDigest) 0L else store.addMessage(info.conversation, "user", storedMessage, "event:$type;sender:${info.sender};msgid:${passiveId}", info.kind, info.target, info.title, info.avatar)
        // 聚合窗口里的前面几条只入库；最后一条才真正决定要不要回复。
        if (storeOnly) return
        if (text.isBlank() && quoted.isBlank() && attachments.isBlank() && !directInteraction && !forceTrigger) return
        if (!config.optBoolean("replyEnabled", true)) { QqOfficialLog.add("未回复：replyEnabled=false"); return }

        // 白名单 / 开关
        if (info.kind == "c2c" && !config.optBoolean("c2cEnabled", true)) { QqOfficialLog.add("未回复：c2cEnabled=false"); return }
        if (info.kind == "group" && !config.optBoolean("groupEnabled", true)) { QqOfficialLog.add("未回复：groupEnabled=false"); return }
        if ((info.kind == "channel" || info.kind == "dm") && !config.optBoolean("channelEnabled", true)) { QqOfficialLog.add("未回复：channelEnabled=false"); return }
        val allowedUsers = QqOfficialConfig.csvList(config.optString("allowedUsers"))
        if (allowedUsers.isNotEmpty() && info.sender !in allowedUsers) { QqOfficialLog.add("未回复：发送者不在 allowedUsers"); return }
        if (info.kind == "group") {
            val allowed = QqOfficialConfig.csvList(config.optString("allowedGroups"))
            if (allowed.isNotEmpty() && info.target !in allowed) { QqOfficialLog.add("未回复：群不在 allowedGroups"); return }
        }
        if (info.kind == "channel") {
            val allowed = QqOfficialConfig.csvList(config.optString("allowedChannels"))
            if (allowed.isNotEmpty() && info.target !in allowed) return
        }

        // 触发条件：私聊直接触发；群 @ 触发；smart（旧 all 已并入）允许群消息进入智能判断；
        // mention 模式只放行 @ / 全局前缀 / “/”指令；频道只在 @ 事件触发。
        val globalPrefix = config.optString("triggerPrefix", "")
        val prefixHit = globalPrefix.isNotBlank() && text.startsWith(globalPrefix)
        // 旧随机频率逻辑（all）已视为 smart；这里再兜底一次，避免旧配置绕过 sanitize。
        val groupSmart = config.optString("groupMode", "smart").trim() != "mention"
        if (type == "GROUP_MESSAGE_CREATE") {
            if (!directInteraction && !groupSmart && !prefixHit && !slashCommand && !forceTrigger) {
                QqOfficialLog.add("未回复：群消息未 @ 机器人，且当前触发模式是“@ / 前缀”")
                return
            }
        }
        if (type == "MESSAGE_CREATE") return
        var body = text
        // 全局前缀只在“@ / 前缀”模式下充当前置触发条件；@ 消息、smart、
        // 智能插话和定时汇总不受它拦截。消息确实以它开头时仍然去掉前缀再交给 AI。
        if (!isDigest && globalPrefix.isNotBlank() && body.isNotBlank()) {
            if (body.startsWith(globalPrefix)) {
                body = body.removePrefix(globalPrefix).trim()
                if (body.isEmpty()) return
            } else if (!directInteraction && !groupSmart && !slashCommand) {
                return
            }
        }
        if (body.isBlank()) {
            // 官方群 @ 事件的 content 有时为空或只有 mention 标记；给模型一个明确的互动提示。
            body = if (attachments.isBlank()) "（对方只@了你，没有说别的。请用你的口吻自然接一句。）" else "（对方@了你并发送了附件。）"
        }
        if (quoted.isNotBlank()) body += "\n" + quoted
        if (attachments.isNotBlank()) body += "\n" + attachments
        if (mentionPrefix.isNotBlank() && !body.startsWith(mentionPrefix)) {
            body = (mentionPrefix + " " + body).trim()
        }
        val msgTs = parseTs(d.optString("timestamp", ""))
        val now = System.currentTimeMillis()
        val maxPassiveAge = if (info.kind == "channel" || info.kind == "dm") 4 * 60_000L else 58 * 60_000L
        if (msgTs > 0 && now - msgTs > maxPassiveAge) {
            QqOfficialLog.add("消息已超过被动回复时效，忽略：${info.kind}")
            return
        }

        // 1) 本地规则优先
        // @ 消息的正文前面带“@机器人”前缀；规则（如 ^/help）按去掉前缀后的正文匹配。
        val ruleText = if (mentionPrefix.isNotBlank() && body.startsWith(mentionPrefix)) {
            body.removePrefix(mentionPrefix).trim()
        } else body
        val rule = QqOfficialRules.match(this, config, info.conversation, info.kind, info.sender, ruleText)
        if (rule != null) {
            when (rule.optString("action", "reply")) {
                "ignore" -> return
                "reply" -> {
                    val reply = rule.optString("reply", "")
                    if (reply.isNotBlank()) sendChunked(info, reply, msgId, "rule:${rule.optString("name", "")}", passiveId, eventId = replyEventId)
                    return
                }
                "sticker" -> {
                    sendSticker(info, rule.optLong("stickerId", 0L), msgId, "rule:${rule.optString("name", "")}")
                    return
                }
                "ark" -> {
                    val ark = rule.optJSONObject("ark")
                    if (ark != null) sendArk(info, ark, msgId, "rule:${rule.optString("name", "")}")
                    return
                }
                "media" -> {
                    val url = rule.optString("mediaUrl", "")
                    if (url.startsWith("http://") || url.startsWith("https://")) sendMediaUrl(info, url, rule.optInt("fileType", 1), msgId, "rule:${rule.optString("name", "")}")
                    return
                }
                "feature" -> {
                    val fid = rule.optString("featureId", "")
                    val out = QqOfficialFeatures.handle(this, config, fid, info.kind, info.conversation, info.sender, info.target, body, msgId)
                    if (out.text.isNotBlank()) {
                        sendChunked(info, out.text, msgId, "feature:$fid", passiveId, eventId = replyEventId)
                    }
                    val audio = out.audioBytes
                    if (audio != null) {
                        // 音频优先按“语音”发；失败再按文件发，链接已经写在正文里，最坏也能点开听。
                        val voice = api.sendMediaData(info.kind, info.target, 3, audio, out.audioName, msgId = msgId, msgSeq = 2)
                        val sent = if (voice.ok) voice else api.sendMediaData(info.kind, info.target, 4, audio, out.audioName, msgId = msgId, msgSeq = 3)
                        if (sent.ok) {
                            store.addMessage(info.conversation, "assistant", "[点歌音频] ${out.audioName}", "source:feature:$fid;msg:$msgId", info.kind, info.target, info.title, info.avatar)
                        } else {
                            QqOfficialLog.add("点歌音频发送失败：${sent.message}")
                        }
                    }
                    return
                }
            }
        }

        // 非 @ 的“/”指令只走本地规则（各触发模式一致）；没命中规则就不给 AI 回复。
        if (slashCommand && !directInteraction && !forceTrigger) {
            QqOfficialLog.add("未回复：“/”指令未命中本地规则")
            return
        }

        // 2) 默认 AI 纯聊天
        // 给这条用户消息挂上本地消息号，AI 回复时可用 [rf:消息号] 引用它。
        // 消息号只对 AI 可见（也会在面板历史里显示），不改变前面规则命令的匹配文本。
        if (storedId > 0) {
            val refTag = "[#$storedId]"
            body = "$refTag $body"
            store.appendMessageContent(storedId, "\n$refTag")
        }
        if (!config.optBoolean("aiEnabled", true)) { QqOfficialLog.add("未回复：aiEnabled=false"); return }
        // 主界面可能刚把 API Key 共享过来，而服务启动早于那次保存；Key 为空时重新读一次。
        if (config.optString("aiApiKey", "").isBlank()) config = QqOfficialConfig.load(this)
        if (config.optString("aiApiKey", "").isBlank() && !config.optBoolean("aiFreeMode", false)) {
            QqOfficialLog.add("收到消息，但未配置 AI Key，未自动回复")
            val notice = "（自动回复没发出：还没有配置 AI 模型 Key。请在 DeepSleep → 设置 → QQ 官方机器人 → 人设/模型里填写，主界面的 API Key 会自动同步。）"
            sendChunked(info, notice, msgId, "ai:no-key", passiveId, keepOnFailure = true, eventId = replyEventId)
            return
        }
        val minInterval = config.optLong("minReplyIntervalMs", 2000L)
        val previous = lastReplyAt[info.conversation] ?: 0L
        if (minInterval > 0 && now - previous < minInterval) {
            QqOfficialLog.add("会话限频中，跳过自动回复")
            return
        }
        lastReplyAt[info.conversation] = now
        val delay = config.optInt("randomDelayMs", 500)
        if (delay > 0) {
            try { Thread.sleep(random.nextInt(delay + 1).toLong()) } catch (_: InterruptedException) { Thread.currentThread().interrupt(); return }
        }
        val pics = imageUrls(d, if (isDigest) config.optInt("digestMaxImages", 6) else 4)
        var visionOk = false
        if (pics.isNotEmpty()) {
            // 先走和 DeepSeek 官方客户端同一条识图链（Files API），
            // 成功结果写回这条用户消息：既能在面板里看到，后续轮次也会进入上下文。
            val seen = ai.describeImages(config, pics)
            if (seen.ok) {
                visionOk = true
                val seenBlock = "\n[图片识别结果]\n" + seen.content.take(3000)
                body += seenBlock
                store.appendMessageContent(storedId, seenBlock)
                QqOfficialLog.add("已识别 ${pics.size} 张图片/表情")
            } else {
                QqOfficialLog.add("图片识别失败，改由对话模型兜底：${seen.error}")
            }
        }
        if (info.kind == "group") {
            val head = groupTimeHead(info.conversation)
            if (head.isNotBlank()) body = "$head\n\n$body"
        }
        val contextLimit = config.optInt("contextLimit", 20)
        val history = store.history(info.conversation, contextLimit + 1)
        if (isDigest) {
            val ids = d.optJSONArray("_digest_msg_ids")
            if (ids != null) {
                val skip = HashSet<String>()
                for (i in 0 until ids.length()) {
                    val id = ids.optString(i, "").trim()
                    if (id.isNotBlank()) skip.add(id)
                }
                for (i in history.length() - 1 downTo 0) {
                    val row = history.optJSONObject(i) ?: continue
                    if (skip.contains(qqIdFromMeta(row.optString("meta", "")))) history.remove(i)
                }
            }
        }
        if (history.length() > 0) {
            val last = history.optJSONObject(history.length() - 1)
            if (last != null && last.optString("role") == "user" && last.optString("content").startsWith(storedMessage)) {
                history.remove(history.length() - 1)
            }
        }
        // 新会话还没有自己的覆写时，把面板里的全局人设同步进来，保证新对话也继承同一人设。
        val persona = store.persona(info.conversation).ifBlank {
            val globalPersona = config.optString("persona", "")
            if (globalPersona.isNotBlank()) store.setPersona(info.conversation, globalPersona)
            globalPersona
        }
        val smartInterject = groupSmart && type == "GROUP_MESSAGE_CREATE" && !directInteraction && !prefixHit &&
            !slashCommand && !forceTrigger
        if (smartInterject) {
            // 智能插话是“主动消息”：没有主动消息权限就不调用 AI、不发群；这条消息已经入库。
            if (!canSendProactive(info)) {
                QqOfficialLog.add("智能插话已跳过：没有主动消息权限或对方关闭了主动消息（${info.conversation}）")
                return
            }
            val cooldownMs = config.optInt("smartInterjectCooldownSec", 90).coerceIn(0, 3600) * 1000L
            val now = System.currentTimeMillis()
            // 检查与占位放在同一个锁里，避免两条并发批次同时通过冷却后重复插话。
            val allowed = synchronized(lastSmartInterject) {
                val last = lastSmartInterject[info.conversation] ?: 0L
                if (cooldownMs > 0 && now - last < cooldownMs) false
                else { lastSmartInterject[info.conversation] = now; true }
            }
            if (!allowed) {
                QqOfficialLog.add("智能插话冷却中，跳过")
                return
            }
            body += "\n\n[主动插话判断] 这是群里的普通消息，你没有被 @，也没有人点名要求你回复。" +
                "请结合上下文自行判断此刻是否适合自然地插一句话：" +
                "适合就用你的口吻简短接一句，不要解释你在判断，不要复述全部内容；" +
                "不适合就只输出 [SILENT]，不要发任何消息。"
        }
        val stickerProb = config.optInt("stickerSendProbability", 30).coerceIn(0, 100)
        val allowSticker = stickerProb >= 100 || (stickerProb > 0 && random.nextInt(100) < stickerProb)
        QqOfficialLog.add("开始 AI 回复：kind=${info.kind} key=${config.optString("aiApiKey", "").isNotBlank()} free=${config.optBoolean("aiFreeMode", false)} model=${config.optString("aiModel", "")} sticker=${if (allowSticker) "on" else "off"}($stickerProb%)")
        val reply = ai.chat(config, info.conversation, history, body, persona, if (visionOk) emptyList() else pics, info.sender, allowSticker)
        QqOfficialLog.add("AI 回复结果：ok=${reply.ok} len=${reply.content.length} error=${reply.error.take(160)}")
        if (!reply.ok) {
            lastError = "AI 回复失败：${reply.error}"
            QqOfficialLog.add(lastError)
            // 不让对话静默消失：把失败原因压成一条短消息真正发出去，同时留在面板会话里。
            val notice = "（自动回复失败：${reply.error.take(160)}）"
            sendChunked(info, notice, msgId, "ai:error", passiveId, keepOnFailure = true, eventId = replyEventId)
            return
        }
        sendAiReply(info, reply.content, msgId, passiveId, replyEventId, allowSticker)
    }

    private fun handleInteraction(d: JSONObject) {
        val id = d.optString("id", "")
        val type = d.optInt("type", 0)
        QqOfficialLog.add("收到官方互动事件 type=$type")
        if (id.isBlank()) return
        if (type == 11 || type == 12) {
            val result = api.interactionCallback(id, 0)
            if (!result.ok) {
                lastError = "互动回调失败：${result.message}"
                QqOfficialLog.add(lastError)
            }
        }
    }

    private fun welcome(d: JSONObject, kind: String, target: String, eventId: String) {
        if (!config.optBoolean("welcomeEnabled", false)) return
        if (target.isBlank() || eventId.isBlank()) return
        val text = config.optString("welcomeMessage", "").trim().take(config.optInt("maxReplyChars", 1800))
        if (text.isBlank()) return
        val res = api.sendText(kind, target, text, eventId = eventId, msgSeq = 1)
        if (res.ok) {
            val conv = "$kind:$target"
            store.addMessage(conv, "assistant", text, "welcome", kind, target, "", "")
            QqOfficialLog.add("已发送欢迎消息")
        } else {
            QqOfficialLog.add("欢迎消息发送失败：${res.message}")
        }
    }

    private fun sendSticker(info: ChatInfo, stickerId: Long, msgId: String, source: String) {
        val sticker = store.sticker(stickerId) ?: return
        val file = File(sticker.optString("path", ""))
        if (!file.exists()) {
            QqOfficialLog.add("表情文件不存在：$stickerId")
            return
        }
        try {
            val bytes = file.readBytes()
            val res = api.sendMediaData(info.kind, info.target, 1, bytes, sticker.optString("name", "sticker") + ".png", msgId = msgId)
            if (res.ok) {
                store.addMessage(info.conversation, "assistant", "[表情] ${sticker.optString("name", "")}", "source:$source;msg:$msgId", info.kind, info.target, "", "")
                QqOfficialLog.add("已发送表情：${sticker.optString("name", "")}")
            } else {
                lastError = "表情发送失败：${res.message}"
                QqOfficialLog.add(lastError)
            }
        } catch (t: Throwable) {
            lastError = "表情发送异常：${t.message}"
            QqOfficialLog.add(lastError)
        }
    }

    private fun sendArk(info: ChatInfo, ark: JSONObject, msgId: String, source: String) {
        val res = api.sendArk(info.kind, info.target, ark, msgId = msgId)
        if (res.ok) {
            store.addMessage(info.conversation, "assistant", "[Ark 卡片] ${ark.optString("template_id", "")}", "source:$source;msg:$msgId", info.kind, info.target, "", "")
            QqOfficialLog.add("已发送 Ark 卡片")
        } else {
            lastError = "Ark 卡片发送失败：${res.message}"
            QqOfficialLog.add(lastError)
        }
    }

    private fun sendMediaUrl(info: ChatInfo, url: String, fileType: Int, msgId: String, source: String) {
        val res = api.sendMedia(info.kind, info.target, fileType, url, msgId = msgId)
        if (res.ok) {
            store.addMessage(info.conversation, "assistant", "[媒体消息] $url", "source:$source;msg:$msgId", info.kind, info.target, "", "")
            QqOfficialLog.add("已发送媒体 URL")
        } else {
            lastError = "媒体发送失败：${res.message}"
            QqOfficialLog.add(lastError)
        }
    }

    private fun splitText(text: String, maxLen: Int, maxChunks: Int): List<String> {
        val clean = text.trim()
        if (clean.isEmpty()) return emptyList()
        val limit = maxLen.coerceAtLeast(200)
        val total = limit * maxChunks
        val limited = if (clean.length > total) clean.take(total - 1) + "…" else clean
        val out = ArrayList<String>()
        var index = 0
        while (index < limited.length && out.size < maxChunks) {
            var end = minOf(limited.length, index + limit)
            if (end < limited.length) {
                val newline = limited.lastIndexOf('\n', end - 1)
                val sentence = maxOf(limited.lastIndexOf('。', end - 1), limited.lastIndexOf('！', end - 1), limited.lastIndexOf('？', end - 1))
                val cut = maxOf(newline, sentence)
                if (cut > index + limit / 2) end = cut + 1
            }
            out.add(limited.substring(index, end).trim())
            index = end
        }
        return out.filter { it.isNotBlank() }
    }

    /**
     * 从插件移植的发送兜底：先走被动回复；明确失败（过期/配额/引用/消息号被拒）时
     * 去掉 msg_id/event_id 再以主动消息重发。网络超时属于“投递不确定”，不重发，避免双发。
     */
    private fun sendTextWithFallback(
        info: ChatInfo, text: String, msgId: String, eventId: String, quoteMsgId: String = ""
    ): QqApiResult {
        val first = api.sendText(info.kind, info.target, text, msgId = msgId, eventId = eventId,
            quoteMsgId = quoteMsgId)
        if (first.ok) return first
        val uncertain = first.status == 0 && first.code == -1
        if (uncertain || first.status == 401 || (msgId.isBlank() && eventId.isBlank())) return first
        // 引用块被官方拒绝时，先保留被动凭据、只去掉引用再试一次。
        if (quoteMsgId.isNotBlank()) {
            val noQuote = api.sendText(info.kind, info.target, text, msgId = msgId, eventId = eventId)
            if (noQuote.ok) {
                QqOfficialLog.add("去掉引用后被动回复成功")
                return noQuote
            }
            QqOfficialLog.add("去掉引用后仍失败：${noQuote.message}")
        }
        if (!passiveFailureAllowsActive(first)) {
            QqOfficialLog.add("被动回复失败但不满足转主动条件，已停止：code=${first.code} err_code=${first.errCode} ${first.message}")
            return first
        }
        val block = activeSendBlock(info.kind, info.target)
        if (block != null) return first
        QqOfficialLog.add("被动窗口/次数已用完，去掉 msg_id 转主动重发：${first.message}")
        val second = api.sendText(info.kind, info.target, text)
        if (second.ok) {
            noteActiveSend(info.kind, info.target)
            QqOfficialLog.add("转主动重发成功")
        } else {
            QqOfficialLog.add("转主动重发也失败：${second.message}")
        }
        return second
    }

    /** 只有被动窗口过期/次数用尽（含本地计数）才允许转主动；其他错误不盲目消耗主动额度。 */
    private fun passiveFailureAllowsActive(res: QqApiResult): Boolean {
        val code = res.errCode.ifBlank { res.code.toString() }
        if (code in setOf("304103", "40034005", "40054005", "304023")) return true
        val m = res.message
        return m.contains("被动回复") && (m.contains("过期") || m.contains("时效") ||
            m.contains("次数") || m.contains("上限") || m.contains("超限") || m.contains("限制"))
    }

    private fun sendMediaUrlWithFallback(
        info: ChatInfo, fileType: Int, url: String, msgId: String, eventId: String
    ): QqApiResult {
        val first = api.sendMedia(info.kind, info.target, fileType, url, msgId = msgId, eventId = eventId)
        if (first.ok) return first
        val uncertain = first.status == 0 && first.code == -1
        if (uncertain || first.status == 401 || (msgId.isBlank() && eventId.isBlank())) return first
        if (!passiveFailureAllowsActive(first)) {
            QqOfficialLog.add("被动媒体失败但不满足转主动条件，已停止：code=${first.code} ${first.message}")
            return first
        }
        val block = activeSendBlock(info.kind, info.target)
        if (block != null) return first
        QqOfficialLog.add("被动媒体窗口/次数已用完，转主动重发：${first.message}")
        val second = api.sendMedia(info.kind, info.target, fileType, url)
        if (second.ok) noteActiveSend(info.kind, info.target)
        if (!second.ok) QqOfficialLog.add("媒体转主动也失败：${second.message}")
        return second
    }

    private fun sendMediaDataWithFallback(
        info: ChatInfo, fileType: Int, bytes: ByteArray, fileName: String,
        msgId: String, eventId: String
    ): QqApiResult {
        val first = api.sendMediaData(info.kind, info.target, fileType, bytes, fileName,
            msgId = msgId, eventId = eventId)
        if (first.ok) return first
        val uncertain = first.status == 0 && first.code == -1
        if (uncertain || first.status == 401 || (msgId.isBlank() && eventId.isBlank())) return first
        if (!passiveFailureAllowsActive(first)) {
            QqOfficialLog.add("被动媒体失败但不满足转主动条件，已停止：code=${first.code} ${first.message}")
            return first
        }
        val block = activeSendBlock(info.kind, info.target)
        if (block != null) return first
        QqOfficialLog.add("被动媒体窗口/次数已用完，转主动重发：${first.message}")
        val second = api.sendMediaData(info.kind, info.target, fileType, bytes, fileName)
        if (second.ok) noteActiveSend(info.kind, info.target)
        if (!second.ok) QqOfficialLog.add("媒体转主动也失败：${second.message}")
        return second
    }

    private fun sendChunked(
        info: ChatInfo,
        text: String,
        msgId: String,
        source: String,
        eventIdForLog: String,
        keepOnFailure: Boolean = false,
        eventId: String = "",
        quoteMsgId: String = ""
    ) {
        val maxChunks = when (info.kind) {
            "c2c" -> 4
            "channel", "dm" -> 5
            else -> 5
        }
        val chunks = splitText(text, config.optInt("maxReplyChars", 1800), maxChunks)
        if (chunks.isEmpty()) return
        val sent = StringBuilder()
        var firstSentId = ""
        val sentIds = ArrayList<String>()
        // 默认不引用：QQ 对 message_reference 的校验比普通被动回复严格，之前每条自动回复
        // 都带引用，会让本来能发的被动回复整条失败。只有 AI 明确写了 [rf:消息号] 才引用。
        val quote = quoteMsgId
        for ((index, chunk) in chunks.withIndex()) {
            val res = sendTextWithFallback(info, chunk, msgId, eventId,
                if (index == 0) quote else "")
            if (res.ok) {
                val sentId = try { (res.json as? JSONObject)?.optString("id", "").orEmpty() } catch (_: Throwable) { "" }
                if (sentId.isNotBlank()) sentIds.add(sentId)
                if (firstSentId.isBlank()) firstSentId = sentId
            }
            if (!res.ok) {
                lastError = "发送失败：${res.message}"
                QqOfficialLog.add("发送${info.kind}消息失败：${res.message}")
                break
            }
            if (sent.isNotEmpty()) sent.append("\n")
            sent.append(chunk)
        }
        if (sent.isNotEmpty() || (keepOnFailure && text.isNotBlank())) {
            // 发送是我们的事，聊天记录属于对话本身；即使 QQ 发送失败，AI 这句话也保留。
            val stored = if (keepOnFailure) text.trim() else sent.toString()
            val meta = "source:$source;msg:$eventIdForLog" +
                (if (firstSentId.isNotBlank()) ";msgid:$firstSentId" else "") +
                (if (sentIds.isNotEmpty()) ";msgids:" + sentIds.joinToString(",") else "") +
                (if (sent.isEmpty()) ";sendFailed" else "")
            store.addMessage(info.conversation, "assistant", stored, meta, info.kind, info.target, "", "")
            maybeUpdateNotification(false)
        }
    }

    /* ------------------------------ 富媒体 / 引用 / 撤回 ------------------------------ */

    private val recalledIds: MutableSet<String> =
        java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<String, Boolean>())

    private fun qqIdFromMeta(meta: String): String {
        Regex("(?:^|;)msgid:([^;]+)").find(meta)?.groupValues?.getOrNull(1)?.trim()?.let {
            if (it.isNotBlank()) return it
        }
        Regex("(?:^|;)msgids:([^;]+)").find(meta)?.groupValues?.getOrNull(1)?.split(",")?.firstOrNull()?.trim()?.let {
            if (it.isNotBlank()) return it
        }
        return ""
    }

    private fun sentIdsFromMeta(meta: String): List<String> {
        val multi = Regex("(?:^|;)msgids:([^;]+)").find(meta)?.groupValues?.getOrNull(1)
        if (!multi.isNullOrBlank()) return multi.split(",").map { it.trim() }.filter { it.isNotBlank() }
        val one = Regex("(?:^|;)msgid:([^;]+)").find(meta)?.groupValues?.getOrNull(1)?.trim().orEmpty()
        return if (one.isBlank()) emptyList() else listOf(one)
    }

    private fun resolveQuoteTarget(info: ChatInfo, ref: String): String {
        val r = ref.trim().trimStart('#').trim()
        if (r.isBlank()) return ""
        r.toLongOrNull()?.let { id ->
            val row = store.messageById(id)
            if (row != null && row.optString("conversation", "") == info.conversation) {
                val qq = qqIdFromMeta(row.optString("meta", ""))
                if (qq.isNotBlank()) return qq
            }
        }
        return qqIdFromMeta(store.findByQqMsgId(info.conversation, r)?.optString("meta", "") ?: "")
    }

    private fun sendAiReply(info: ChatInfo, raw: String, msgId: String, passiveId: String, replyEventId: String, allowSticker: Boolean = true) {
        val rich = QqOfficialRich.parse(raw)
        if (rich.silent) {
            QqOfficialLog.add("AI 选择静默，不发送")
            return
        }
        // 默认不执行模型输出的 [RECALL]：之前消息发完又消失，就是模型把撤回标记
        // 混进正文导致的。只有配置显式打开 allowAiRecall 才允许撤回。
        if (config.optBoolean("allowAiRecall", false)) {
            for (n in rich.recalls) recallRecent(info, n)
            if (rich.recalls.isNotEmpty()) QqOfficialLog.add("按回复标记撤回消息：${rich.recalls.joinToString("+")}")
        } else if (rich.recalls.isNotEmpty()) {
            QqOfficialLog.add("忽略模型撤回标记（allowAiRecall=false）")
        }

        val quote = resolveQuoteTarget(info, rich.quoteRef)
        // @全体成员 是群管理级特权，不能让模型被群友诱导后直接群发。
        // 只允许在群管理页由操作者二次确认发送；AI 输出里的标记一律移除。
        val atAllRe = Regex("<qqbot-at-everyone\\s*/?>|<@everyone>|@everyone", RegexOption.IGNORE_CASE)
        var safeText = rich.text
        if (atAllRe.containsMatchIn(safeText)) {
            safeText = atAllRe.replace(safeText, "").trim()
            QqOfficialLog.add("AI 输出含 @全体成员 标记，已移除；请到群管理页手动发送")
        }
        if (safeText.isNotBlank()) {
            sendChunked(info, safeText, msgId, "ai", passiveId, keepOnFailure = true,
                eventId = replyEventId, quoteMsgId = quote)
        }
        for (item in rich.media) {
            if (item.type == "sticker" && !allowSticker) {
                QqOfficialLog.add("本轮发表情包概率未命中，忽略 AI 的表情标记")
                continue
            }
            sendRichMedia(info, item, msgId, passiveId, replyEventId)
        }
        if (rich.text.isBlank() && rich.media.isEmpty() && rich.recalls.isEmpty()) {
            QqOfficialLog.add("AI 回复解析后为空，未发送")
        }
    }

    private fun recallRecent(info: ChatInfo, count: Int) {
        val rows = store.recentAssistantMessages(info.conversation, 30)
        val candidates = ArrayList<Pair<Long, String>>()
        for (i in 0 until rows.length()) {
            val row = rows.optJSONObject(i) ?: continue
            val ids = sentIdsFromMeta(row.optString("meta", ""))
            // 同一轮分片按发送顺序记录，撤回要从最后一条开始。
            for (id in ids.asReversed()) candidates.add(row.optLong("id", 0L) to id)
        }
        var done = 0
        for ((rowId, qqId) in candidates) {
            if (done >= count.coerceIn(1, 10)) break
            if (qqId.isBlank() || qqId.startsWith("manual") || recalledIds.contains(qqId)) continue
            val res = api.recallMessage(info.kind, info.target, qqId)
            if (res.ok) {
                recalledIds.add(qqId)
                done++
                QqOfficialLog.add("已按标记撤回机器人消息 $qqId")
                // 一轮的所有分片都撤完才标记整行，避免漏掉剩余分片。
                val row = store.messageById(rowId)
                val rowIds = sentIdsFromMeta(row?.optString("meta", "") ?: "")
                if (rowIds.isNotEmpty() && rowIds.all { recalledIds.contains(it) }) {
                    store.appendMeta(rowId, ";recalled")
                }
            } else {
                QqOfficialLog.add("按标记撤回失败：${res.message}")
            }
        }
    }

    private fun mediaFileType(type: String): Int = when (type) {
        "image" -> 1
        "video" -> 2
        "voice" -> 3
        "file" -> 4
        else -> 4
    }

    private fun allowedMediaRoots(): List<File> {
        val roots = ArrayList<File>()
        try { roots.add(AppWorkspace.dir(this)) } catch (_: Throwable) {}
        try { roots.add(filesDir) } catch (_: Throwable) {}
        try { roots.add(cacheDir) } catch (_: Throwable) {}
        return roots
    }

    private fun resolveLocalMedia(source: String): File? {
        val raw = source.trim().removePrefix("file://").trim('"').trim()
        if (raw.isBlank()) return null
        var file = File(raw)
        if (!file.isAbsolute) {
            val rel = raw.removePrefix("workspace/").trimStart('/', '\\')
            file = File(AppWorkspace.dir(this), rel)
        }
        return try {
            val canonical = file.canonicalFile
            val ok = allowedMediaRoots().any { root ->
                val rp = root.canonicalPath
                canonical.path == rp || canonical.path.startsWith(rp + File.separator)
            }
            if (ok && canonical.isFile) canonical else null
        } catch (_: Throwable) { null }
    }

    private fun sendRichMedia(info: ChatInfo, media: QqRichMedia, msgId: String, passiveId: String, eventId: String) {
        val source = media.source.trim()
        if (media.type == "sticker") {
            sendStickerByQuery(info, source, msgId, passiveId, eventId)
            return
        }
        val fileType = mediaFileType(media.type)
        val isUrl = source.startsWith("http://") || source.startsWith("https://")
        if (isUrl) {
            val name = source.substringBefore('?').substringBefore('#').substringAfterLast('/')
                .ifBlank { media.type }
            val res = sendMediaUrlWithFallback(info, fileType, source, msgId, eventId)
            if (res.ok) {
                store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}] $source",
                    "source:ai:media;msg:$passiveId", info.kind, info.target, "", "")
                QqOfficialLog.add("已按 AI 标记发送${mediaLabel(fileType)}（URL）")
            } else {
                QqOfficialLog.add("AI 标记媒体发送失败：${res.message}")
                store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}发送失败] $source",
                    "source:ai:media;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            }
            return
        }
        val file = resolveLocalMedia(source)
        if (file == null) {
            QqOfficialLog.add("AI 标记里的本地文件不可访问（只允许工作区/App 私有目录）：${source.take(120)}")
            store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}未发送] ${source.take(200)}",
                "source:ai:media;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        val bytes = try { file.readBytes() } catch (t: Throwable) {
            QqOfficialLog.add("读取 AI 标记文件失败：${t.message}")
            store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}发送失败] ${file.name}",
                "source:ai:media;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        if (bytes.size > 5 * 1024 * 1024) {
            QqOfficialLog.add("AI 标记文件超过 5MB 直传上限，已跳过：${file.name}")
            store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}过大未发送] ${file.name}",
                "source:ai:media;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        val res = sendMediaDataWithFallback(info, fileType, bytes, file.name, msgId, eventId)
        if (res.ok) {
            store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}] ${file.name}",
                "source:ai:media;msg:$passiveId", info.kind, info.target, "", "")
            QqOfficialLog.add("已按 AI 标记发送本地${mediaLabel(fileType)}：${file.name}")
        } else {
            QqOfficialLog.add("AI 标记本地媒体发送失败：${res.message}")
            store.addMessage(info.conversation, "assistant", "[${mediaLabel(fileType)}发送失败] ${file.name}",
                "source:ai:media;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
        }
    }

    private fun mediaLabel(fileType: Int): String = when (fileType) {
        1 -> "图片"; 2 -> "视频"; 3 -> "语音"; else -> "文件"
    }

    private fun sendStickerByQuery(info: ChatInfo, source: String, msgId: String, passiveId: String, eventId: String) {
        val raw = source.trim().trimStart('#')
        val id = raw.toLongOrNull()
        val sticker = if (id != null) store.sticker(id) else store.stickers(raw).optJSONObject(0)
        if (sticker == null) {
            QqOfficialLog.add("表情库没有匹配「$source」的图，跳过发送")
            store.addMessage(info.conversation, "assistant", "[表情未发送] 图库没有匹配「$source」",
                "source:ai:sticker;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        val file = File(sticker.optString("path", ""))
        if (!file.isFile) {
            QqOfficialLog.add("表情文件不存在：${sticker.optString("name", "")}")
            store.addMessage(info.conversation, "assistant", "[表情发送失败] 文件已丢失：${sticker.optString("name", "")}",
                "source:ai:sticker;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        val bytes = try { file.readBytes() } catch (t: Throwable) {
            QqOfficialLog.add("读取表情失败：${t.message}")
            return
        }
        if (bytes.size > 5 * 1024 * 1024) {
            QqOfficialLog.add("表情文件超过 5MB，已跳过")
            store.addMessage(info.conversation, "assistant", "[表情发送失败] 超过 5MB：${sticker.optString("name", "")}",
                "source:ai:sticker;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
            return
        }
        val res = sendMediaDataWithFallback(info, 1, bytes, file.name, msgId, eventId)
        if (res.ok) {
            store.addMessage(info.conversation, "assistant", "[表情] ${sticker.optString("name", "")}",
                "source:ai:sticker;msg:$passiveId", info.kind, info.target, "", "")
            QqOfficialLog.add("已按 AI 标记发送表情：${sticker.optString("name", "")}")
        } else {
            QqOfficialLog.add("AI 标记表情发送失败：${res.message}")
            store.addMessage(info.conversation, "assistant", "[表情发送失败] ${sticker.optString("name", "")}",
                "source:ai:sticker;sendFailed;msg:$passiveId", info.kind, info.target, "", "")
        }
    }

    /* ------------------------------ 状态 ------------------------------ */

    fun status(): JSONObject {
        val out = JSONObject()
        try {
            val cfg = config
            val self = botUser
            val rt = Runtime.getRuntime()
            val used = rt.totalMemory() - rt.freeMemory()
            val max = rt.maxMemory()
            val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            val lowRam = am?.isLowRamDevice == true
            out.put("running", running)
            out.put("connected", gateway.connected)
            out.put("wsState", gateway.state)
            out.put("appId", cfg.optString("appId", ""))
            out.put("env", cfg.optString("env", "sandbox"))
            val localName = cfg.optString("profileName", "").trim()
            val officialName = self?.optString("username", "").orEmpty()
            val localAvatar = cfg.optString("profileAvatar", "").trim()
            out.put("botName", localName.ifBlank { officialName.ifBlank { cfg.optString("botName", "小眠") } })
            out.put("officialBotName", officialName)
            out.put("nameOverridden", localName.isNotBlank())
            out.put("botId", self?.optString("id", "") ?: "")
            out.put("avatar", localAvatar.ifBlank { self?.optString("avatar", "") ?: "" })
            out.put("officialAvatar", self?.optString("avatar", "") ?: "")
            out.put("avatarOverridden", localAvatar.isNotBlank())
            out.put("shareUrl", self?.optString("share_url", "") ?: "")
            out.put("heartbeatInterval", gateway.heartbeatIntervalMs)
            out.put("lastHeartbeatAt", gateway.lastHeartbeatAt)
            out.put("lastHeartbeatAckAt", gateway.lastHeartbeatAckAt)
            out.put("lastSeq", gateway.lastSeq ?: 0)
            out.put("sessionActive", gateway.sessionId.isNotBlank())
            out.put("identifiedAt", gateway.identifiedAt)
            out.put("reconnectCount", gateway.reconnectCount)
            out.put("todayMessages", store.todayMessages())
            out.put("activeSentToday", store.todayActive())
            out.put("proactiveAllowed", lastProactiveAllowed)
            out.put("proactiveScope", lastProactiveScope)
            out.put("activeQuotaNote", "官方接口不提供剩余主动消息额度查询；这里只记录本地发送数。")
            out.put("lastError", lastError.ifBlank { gateway.lastError })
            out.put("lastEventType", lastEventType)
            out.put("lastEventAt", lastEventAt)
            out.put("queueSize", queue.size())
            out.put("queueDropped", queue.dropped)
            out.put("processed", processed.get())
            out.put("memoryUsedMB", used / 1024 / 1024)
            out.put("memoryMaxMB", max / 1024 / 1024)
            out.put("lowMemory", lowRam || (max > 0 && used.toDouble() / max > 0.82))
            out.put("lowMemoryMode", cfg.optString("lowMemoryMode", "auto"))
            out.put("token", api.tokenStatus())
            out.put("authError", api.authError)
            out.put("intents", cfg.optInt("intents", QqOfficialConfig.DEFAULT_INTENTS))
            out.put("aiEnabled", cfg.optBoolean("aiEnabled", true))
            out.put("aiModel", cfg.optString("aiModel", ""))
            out.put("hasAiKey", cfg.optString("aiApiKey", "").isNotBlank())
            out.put("threadCount", Thread.activeCount())
        } catch (t: Throwable) {
            try { out.put("statusError", t.message) } catch (_: Throwable) {}
        }
        return out
    }
}
