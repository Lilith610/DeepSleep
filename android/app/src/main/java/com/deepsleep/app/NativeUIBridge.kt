package com.deepsleep.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.deepsleep.app.core.Store
import org.json.JSONObject

/**
 * 原生 UI 壳 ↔ 网页逻辑 的桥（window.DeepSleepUI）。
 * 网页里的 React 逻辑仍然是唯一业务层，这里只负责「共享状态 + 触发原生动作」。
 */
class NativeUIBridge(private val activity: MainActivity, private val webView: WebView) {

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    /** 主题当前状态：{ mode, accent, hasBg } */
    @JavascriptInterface
    fun getTheme(): String {
        val o = JSONObject()
        o.put("mode", Store.themeMode)
        o.put("accent", Store.accent)
        o.put("hasBg", Store.customBgPath.isNotEmpty())
        return o.toString()
    }

    @JavascriptInterface
    fun setTheme(mode: String?) {
        val m = when (mode) {
            "dark", "light", "system", "custom" -> mode!!
            else -> "dark"
        }
        Store.setThemeMode(m)
    }

    @JavascriptInterface
    fun setAccent(color: Int) {
        Store.setAccent(color)
    }

    /** 账号：{ name, loggedIn, avatar } */
    @JavascriptInterface
    fun getAccount(): String {
        val o = JSONObject()
        o.put("name", Store.accountName)
        o.put("loggedIn", Store.loggedIn)
        o.put("avatar", Store.avatarPath)
        return o.toString()
    }

    @JavascriptInterface
    fun setAccountName(name: String?) {
        Store.updateAccount(name = name ?: "本地账号")
    }

    @JavascriptInterface
    fun getIslandEnabled(): Boolean = Store.islandEnabled

    @JavascriptInterface
    fun setIslandEnabled(enabled: Boolean) {
        Store.setIslandEnabled(enabled)
        webView.post {
            activity.runOnUiThread {
                MusicOverlay.get(activity).setEnabled(enabled)
                if (enabled && Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(activity)) {
                    try {
                        activity.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:" + activity.packageName)))
                    } catch (_: Throwable) {}
                }
            }
        }
    }

    @JavascriptInterface
    fun getBotFloatEnabled(): Boolean = Store.botFloatEnabled

    /** 机器人悬浮球开关：检查悬浮窗权限，有权限就启停 BotFloatingService。 */
    @JavascriptInterface
    fun setBotFloatEnabled(enabled: Boolean) {
        Store.setBotFloatEnabled(enabled)
        webView.post {
            activity.runOnUiThread {
                if (!enabled) {
                    BotFloatingService.stop(activity)
                    return@runOnUiThread
                }
                if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(activity)) {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + activity.packageName)
                    )
                    try {
                        activity.startActivity(intent)
                    } catch (_: Throwable) {
                        try { activity.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)) } catch (_: Throwable) {}
                    }
                    activity.toastOnUi("请先允许「显示在其他应用上层」权限，返回后即会显示悬浮球")
                    return@runOnUiThread
                }
                // Android 13+ 没有通知权限时前台服务仍可运行，只是通知不显示；这里顺便请求一次。
                if (Build.VERSION.SDK_INT >= 33
                    && ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED
                ) {
                    try {
                        ActivityCompat.requestPermissions(
                            activity,
                            arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                            2205
                        )
                    } catch (_: Throwable) {}
                }
                BotFloatingService.start(activity)
            }
        }
    }

    @JavascriptInterface
    fun openMusic() {
        webView.post { activity.runOnUiThread { activity.openMusicPlayer() } }
    }

    @JavascriptInterface
    fun toast(message: String?) {
        if (message.isNullOrEmpty()) return
        webView.post { activity.runOnUiThread { activity.toastOnUi(message) } }
    }

    /** 原生改了主题/账号后，主动通知网页刷新 UI。 */
    fun notifyWeb(key: String) {
        val payload = if (key == "account") getAccount() else getTheme()
        val script = "window.dispatchEvent(new CustomEvent('ds:" + key + "',{detail:" + payload + "}));"
        webView.post { webView.evaluateJavascript(script, null) }
    }
}
