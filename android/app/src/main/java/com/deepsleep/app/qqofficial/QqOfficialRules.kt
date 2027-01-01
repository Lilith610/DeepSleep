package com.deepsleep.app.qqofficial

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.regex.Pattern

/** 本地正则规则引擎：按群/前缀/作用域分桶、捕获组、变量、条件、权限、冷却。 */
object QqOfficialRules {
    private const val FILE_NAME = "rules.json"
    private val lastFired = ConcurrentHashMap<String, Long>()

    private fun dir(context: Context): File =
        File(context.filesDir, "qqofficial").apply { if (!exists()) mkdirs() }

    @Synchronized
    fun load(context: Context): JSONArray {
        return try {
            val file = File(dir(context), FILE_NAME)
            if (!file.exists()) JSONArray() else JSONArray(file.readText(Charsets.UTF_8))
        } catch (_: Throwable) { JSONArray() }
    }

    @Synchronized
    fun save(context: Context, rules: JSONArray): JSONObject {
        return try {
            val clean = JSONArray()
            for (i in 0 until rules.length()) {
                val r = rules.optJSONObject(i) ?: continue
                if (r.optString("name").isBlank()) r.put("name", "规则 ${i + 1}")
                if (r.optString("id").isBlank()) r.put("id", "rule-" + System.currentTimeMillis().toString(36) + "-" + i)
                // 先编译检查，坏规则不写盘。
                Pattern.compile(r.optString("pattern", ""), flags(r))
                clean.put(r)
            }
            File(dir(context), FILE_NAME).writeText(clean.toString(2), Charsets.UTF_8)
            JSONObject().put("ok", true).put("count", clean.length()).put("rules", clean)
        } catch (t: Throwable) {
            JSONObject().put("ok", false).put("message", "规则无效：" + (t.message ?: "正则表达式错误"))
        }
    }

    private fun flags(rule: JSONObject): Int {
        val f = rule.optString("flags", "")
        var out = 0
        if (f.contains("i")) out = out or Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE
        if (f.contains("m")) out = out or Pattern.MULTILINE
        if (f.contains("s")) out = out or Pattern.DOTALL
        return out
    }

    private fun allowed(rule: JSONObject, sender: String, config: JSONObject): Boolean {
        val permission = rule.optString("permission", "everyone")
        return when (permission) {
            "owner" -> QqOfficialConfig.csvContains(config.optString("ownerOpenids"), sender)
            "admin" -> QqOfficialConfig.csvContains(config.optString("ownerOpenids"), sender) ||
                QqOfficialConfig.csvContains(config.optString("adminOpenids"), sender)
            else -> true
        }
    }

    private fun conditions(rule: JSONObject, text: String): Boolean {
        val min = rule.optInt("lengthMin", 0)
        val max = rule.optInt("lengthMax", 0)
        if (min > 0 && text.length < min) return false
        if (max > 0 && text.length > max) return false
        val contains = rule.optString("contains", "")
        if (contains.isNotBlank() && !text.contains(contains, ignoreCase = true)) return false
        val containsNot = rule.optString("containsNot", "")
        if (containsNot.isNotBlank() && text.contains(containsNot, ignoreCase = true)) return false
        return true
    }

    private fun scopeOk(rule: JSONObject, scope: String): Boolean {
        val s = rule.optString("scope", "all")
        return s == "all" || s == scope
    }

    private fun render(rule: JSONObject, text: String, matcher: java.util.regex.Matcher, sender: String, groupId: String): String {
        var out = rule.optString("reply", "")
        out = try { matcher.replaceAll(out) } catch (_: Throwable) { out }
        return out.replace("\${user}", sender)
            .replace("\${message}", text)
            .replace("\${group}", groupId)
            .replace("\${name}", rule.optString("name", ""))
    }

    /** 返回第一条命中的规则（含渲染后的回复）。prefix/scope 命中才继续。 */
    fun match(context: Context, config: JSONObject, conversation: String, scope: String, sender: String, text: String): JSONObject? {
        val rules = load(context)
        val globalPrefix = config.optString("triggerPrefix", "")
        val groupId = conversation.substringAfter(':', "")
        for (i in 0 until rules.length()) {
            val rule = rules.optJSONObject(i) ?: continue
            if (!rule.optBoolean("enabled", true)) continue
            if (!scopeOk(rule, scope)) continue
            val prefix = rule.optString("prefix", "")
            if (prefix.isNotBlank()) {
                if (!text.startsWith(prefix)) continue
                // 若全局也配置了前缀，以规则前缀优先。
            } else if (globalPrefix.isNotBlank() && !text.startsWith(globalPrefix)) {
                continue
            }
            if (!conditions(rule, text)) continue
            if (!allowed(rule, sender, config)) continue
            val whitelist = rule.optString("allowedOpenids", "")
            if (whitelist.isNotBlank() && !QqOfficialConfig.csvContains(whitelist, sender)) continue
            val matcher = try {
                Pattern.compile(rule.optString("pattern", ""), flags(rule)).matcher(text)
            } catch (_: Throwable) { continue }
            if (!matcher.find()) continue
            val cool = rule.optLong("cooldownSec", 0) * 1000L
            val key = rule.optString("id", "r$i") + "|" + conversation
            val now = System.currentTimeMillis()
            val previous = lastFired[key] ?: 0L
            if (cool > 0 && now - previous < cool) continue
            lastFired[key] = now
            // find() 后需要从匹配开始处重新渲染；replaceAll 会替换所有匹配。
            val action = rule.optString("action", "reply")
            val reply = if (action == "reply") render(rule, text, matcher, sender, groupId) else ""
            return JSONObject()
                .put("ruleId", rule.optString("id", "r$i"))
                .put("name", rule.optString("name", ""))
                .put("action", action)
                .put("reply", reply)
                .put("stickerId", rule.optLong("stickerId", 0L))
                .put("ark", rule.optJSONObject("ark") ?: JSONObject.NULL)
                .put("mediaUrl", rule.optString("mediaUrl", ""))
                .put("fileType", rule.optInt("fileType", 1))
                .put("featureId", rule.optString("featureId", ""))
                .put("permission", rule.optString("permission", "everyone"))
        }
        return null
    }

    /** 仅测试，不触发冷却。返回命中详情、捕获组与条件结果。 */
    fun test(context: Context, ruleJson: JSONObject, text: String, scope: String = "group"): JSONObject {
        return try {
            val pattern = Pattern.compile(ruleJson.optString("pattern", ""), flags(ruleJson))
            val m = pattern.matcher(text)
            if (!m.find()) return JSONObject().put("matched", false).put("reason", "未匹配正则")
            val groups = JSONObject()
            for (i in 0..m.groupCount()) groups.put(i.toString(), m.group(i) ?: "")
            if (!conditions(ruleJson, text)) return JSONObject().put("matched", false).put("reason", "正则命中但条件不满足")
            if (!scopeOk(ruleJson, scope)) return JSONObject().put("matched", false).put("reason", "作用域不匹配")
            JSONObject()
                .put("matched", true)
                .put("groups", groups)
                .put("rendered", render(ruleJson, text, pattern.matcher(text), "test-user", "test-group"))
        } catch (t: Throwable) {
            JSONObject().put("matched", false).put("reason", t.message ?: "规则错误")
        }
    }

    fun clearCooldowns() = lastFired.clear()
}
