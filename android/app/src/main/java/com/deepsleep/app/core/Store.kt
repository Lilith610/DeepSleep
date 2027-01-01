package com.deepsleep.app.core

import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet

/**
 * 全应用唯一的数据源：主题、账号、接口配置全部从这里读写。
 * 设置页改完，音乐播放器、聊天页在 onResume / 回调里读到同一份值，所以天然同步。
 */
object Store {
    private const val PREF = "deepsleep"
    private val listeners = CopyOnWriteArraySet<(String) -> Unit>()

    private lateinit var sp: SharedPreferences
    private lateinit var appCtx: Context

    var systemDark: Boolean = true
        private set

    // ---------- 主题 ----------
    var themeMode: String = "dark"          // dark | light | system | custom
        private set
    var customBgPath: String = ""           // 应用私目录里的背景图
        private set
    var accent: Int = 0xFF8B5CF6.toInt()
        private set

    // ---------- 账号（应用账号，需要登录/建档）----------
    var loggedIn: Boolean = false
        private set
    var accountName: String = "本地账号"
        private set
    var avatarPath: String = ""             // 应用私目录里的头像图
        private set

    // ---------- 接口 ----------
    var apiKey: String = ""
        private set
    var baseUrl: String = "https://api.deepseek.com"
        private set
    var model: String = "deepseek-flash"
        private set
    var deepThink: Boolean = false
        private set
    var systemPrompt: String = ""
        private set
    var islandEnabled: Boolean = true
        private set
    /** 机器人悬浮球开关（悬浮球/管理面板由 BotFloatingService 负责显示）。 */
    var botFloatEnabled: Boolean = false
        private set

    fun init(context: Context) {
        appCtx = context.applicationContext
        sp = appCtx.getSharedPreferences(PREF, Context.MODE_PRIVATE)
        refresh()
    }

    /** 系统深浅色变化时调用。 */
    fun refresh() {
        systemDark = (appCtx.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
                Configuration.UI_MODE_NIGHT_YES
        themeMode = sp.getString("theme.mode", "dark") ?: "dark"
        customBgPath = sp.getString("theme.bg", "") ?: ""
        accent = sp.getInt("theme.accent", 0xFF8B5CF6.toInt())
        loggedIn = sp.getBoolean("account.loggedIn", false)
        accountName = sp.getString("account.name", "本地账号") ?: "本地账号"
        avatarPath = sp.getString("account.avatar", "") ?: ""
        apiKey = sp.getString("api.key", "") ?: ""
        baseUrl = sp.getString("api.base", "https://api.deepseek.com") ?: "https://api.deepseek.com"
        model = sp.getString("api.model", "deepseek-flash") ?: "deepseek-flash"
        deepThink = sp.getBoolean("api.think", false)
        systemPrompt = sp.getString("api.system", "") ?: ""
        islandEnabled = sp.getBoolean("island.enabled", true)
        botFloatEnabled = sp.getBoolean("botfloat.enabled", false)
    }

    fun filesDir(): File = appCtx.filesDir

    fun themeDir(): File = File(appCtx.filesDir, "theme").apply { mkdirs() }

    fun avatarFile(): File = File(appCtx.filesDir, "avatar.jpg")

    fun addListener(l: (String) -> Unit) { listeners.add(l) }
    fun removeListener(l: (String) -> Unit) { listeners.remove(l) }
    private fun notifyChanged(key: String) {
        for (l in listeners) {
            try { l(key) } catch (_: Throwable) { }
        }
    }

    fun setIslandEnabled(enabled: Boolean) {
        islandEnabled = enabled
        sp.edit().putBoolean("island.enabled", enabled).apply()
        notifyChanged("island")
    }

    fun setBotFloatEnabled(enabled: Boolean) {
        botFloatEnabled = enabled
        sp.edit().putBoolean("botfloat.enabled", enabled).apply()
        notifyChanged("botfloat")
    }

    // ---------- 主题写入 ----------
    fun setThemeMode(mode: String) {
        themeMode = mode
        sp.edit().putString("theme.mode", mode).apply()
        notifyChanged("theme")
    }

    fun setCustomBg(path: String) {
        customBgPath = path
        sp.edit().putString("theme.bg", path).apply()
        notifyChanged("theme")
    }

    fun clearCustomBg() {
        customBgPath = ""
        sp.edit().remove("theme.bg").apply()
        notifyChanged("theme")
    }

    fun setAccent(color: Int) {
        accent = color
        sp.edit().putInt("theme.accent", color).apply()
        notifyChanged("theme")
    }

    // ---------- 账号写入 ----------
    fun login(name: String, avatar: String) {
        accountName = name.trim().ifEmpty { "本地账号" }
        avatarPath = avatar
        loggedIn = true
        sp.edit()
            .putString("account.name", accountName)
            .putString("account.avatar", avatarPath)
            .putBoolean("account.loggedIn", true)
            .apply()
        notifyChanged("account")
    }

    fun updateAccount(name: String? = null, avatar: String? = null) {
        if (name != null) accountName = name.trim().ifEmpty { "本地账号" }
        if (avatar != null) avatarPath = avatar
        sp.edit()
            .putString("account.name", accountName)
            .putString("account.avatar", avatarPath)
            .apply()
        notifyChanged("account")
    }

    fun logout() {
        loggedIn = false
        sp.edit().putBoolean("account.loggedIn", false).apply()
        notifyChanged("account")
    }

    // ---------- 接口写入 ----------
    fun saveApi(key: String, base: String, model: String, think: Boolean, sysPrompt: String) {
        apiKey = key.trim()
        baseUrl = base.trim().ifEmpty { "https://api.deepseek.com" }
        this.model = model
        deepThink = think
        systemPrompt = sysPrompt
        sp.edit()
            .putString("api.key", apiKey)
            .putString("api.base", baseUrl)
            .putString("api.model", this.model)
            .putBoolean("api.think", deepThink)
            .putString("api.system", systemPrompt)
            .apply()
        notifyChanged("api")
    }
}
