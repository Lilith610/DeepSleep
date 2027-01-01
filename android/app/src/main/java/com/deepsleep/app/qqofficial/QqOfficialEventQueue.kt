package com.deepsleep.app.qqofficial

import org.json.JSONObject
import java.util.ArrayDeque
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

data class QqQueuedEvent(val type: String, val event: JSONObject)

/** 有界环形事件队列（容量 256），按事件 id 去重，过载时丢最旧并记录。 */
class QqOfficialEventQueue(private val capacity: Int = 256) {
    private val lock = ReentrantLock()
    private val condition = lock.newCondition()
    private val queue = ArrayDeque<QqQueuedEvent>()
    private val seen = LinkedHashMap<String, Long>()
    var dropped = 0
        private set

    private fun key(event: QqQueuedEvent): String {
        val id = event.event.optString("id", "")
        return if (id.isNotBlank()) event.type + ":" + id
        else event.type + ":" + event.event.optString("timestamp", "") + ":" + event.event.toString().hashCode()
    }

    fun offer(type: String, event: JSONObject): Boolean {
        val item = QqQueuedEvent(type, event)
        lock.withLock {
            val k = key(item)
            val now = System.currentTimeMillis()
            val previous = seen[k]
            if (previous != null && now - previous < 30 * 60_000L) return false
            seen[k] = now
            if (seen.size > 2000) {
                val iterator = seen.entries.iterator()
                var remove = seen.size - 1500
                while (iterator.hasNext() && remove > 0) { iterator.next(); iterator.remove(); remove-- }
            }
            if (queue.size >= capacity) {
                queue.pollFirst()
                dropped++
                if (dropped == 1 || dropped % 50 == 0) QqOfficialLog.add("事件队列已满，丢弃最旧事件（累计 $dropped）")
            }
            queue.addLast(item)
            condition.signal()
        }
        return true
    }

    fun poll(timeoutMs: Long): QqQueuedEvent? {
        lock.withLock {
            if (queue.isEmpty()) {
                try { condition.await(timeoutMs, TimeUnit.MILLISECONDS) } catch (_: InterruptedException) { Thread.currentThread().interrupt() }
            }
            return queue.pollFirst()
        }
    }

    fun size(): Int = lock.withLock { queue.size }
    fun clear() = lock.withLock { queue.clear(); seen.clear() }
    fun clearDedupe() = lock.withLock { seen.clear() }
}
