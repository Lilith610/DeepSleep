package com.deepsleep.app.qqofficial

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.deepsleep.app.BotFloatingService
import com.deepsleep.app.core.Store

/** 可选开机自启。只在用户配置 autoStart 且已有 AppID/Secret 时尝试。 */
class QqOfficialBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent == null || Intent.ACTION_BOOT_COMPLETED != intent.action) return
        try {
            // 机器人悬浮球独立于机器人网关开关：只要用户开启且已授权悬浮窗，开机也恢复。
            Store.init(context)
            if (Store.botFloatEnabled && BotFloatingService.canDrawOverlays(context)) {
                BotFloatingService.start(context)
            }
        } catch (_: Throwable) {
            // 悬浮窗恢复失败不影响机器人自启
        }
        try {
            val cfg = QqOfficialConfig.load(context)
            if (cfg.optBoolean("autoStart", false) &&
                cfg.optString("appId").isNotBlank() && cfg.optString("appSecret").isNotBlank()
            ) {
                QqOfficialService.start(context)
                QqOfficialLog.add("开机自启官方机器人")
            }
        } catch (t: Throwable) {
            QqOfficialLog.add("开机自启失败：${t.message}")
        }
    }
}
