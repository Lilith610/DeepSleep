package com.deepsleep.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.text.TextUtils;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.concurrent.TimeUnit;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/**
 * 免费体验：公共接口池 + 每日额度。
 *
 * 池子由 api_pool.json 下发（[{"url","key","model"}]），原生层请求没有 CORS，
 * 所以随机挑节点、自动换节点都放在这边做。
 * 额度只在这里扣，前端只在每一轮用户提问时调用一次 consumeQuota ——
 * Agent 自动化连续发起的多轮请求共享同一份额度。
 */
public final class FreeApi {
    static final int DAILY_LIMIT = 20;
    static final String DEFAULT_POOL_URL =
            "https://raw.githubusercontent.com/Lilith610/DeepSleep/main/api_pool.json";

    /**
     * 内置节点：不填接口池地址也能直接用。
     * 全部是免鉴权的 OpenAI 兼容网关（2025-12 实测），限流不重，够 20 次/天用。
     */
    private static final String DEFAULT_POOL_JSON = "["
            + "{\"url\":\"https://api.kilo.ai/api/gateway\",\"key\":\"\",\"model\":\"kilo-auto/free\"},"
            + "{\"url\":\"https://text.pollinations.ai/openai\",\"key\":\"\",\"model\":\"openai\"},"
            + "{\"url\":\"https://oai.endpoints.kepler.ai.cloud.ovh.net/v1\",\"key\":\"\",\"model\":\"gpt-oss-120b\"},"
            + "{\"url\":\"https://oai.endpoints.kepler.ai.cloud.ovh.net/v1\",\"key\":\"\",\"model\":\"DeepSeek-V4.1-Flash-1017\"},"
            + "{\"url\":\"https://vireonix.ai/v1\",\"key\":\"\",\"model\":\"auto\"}"
            + "]";

    private static final String POOL_PREFS = "ds_free_pool";
    private static final String QUOTA_PREFS = "ds_free_quota";
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final MediaType JSON_TYPE = MediaType.get("application/json; charset=utf-8");
    private static final Random RANDOM = new Random();
    private static final int MAX_ATTEMPTS = 3;
    /** 连续打同一个节点时强制歇一会儿，免得被上游一秒封。 */
    private static final long SAME_ENDPOINT_COOLDOWN_MS = 2000L;
    private static volatile String lastEndpoint = "";
    private static volatile long lastEndpointAt = 0L;

    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .connectTimeout(7, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(false)
            .build();

    private FreeApi() {
    }

    /* ------------------------------ 设备指纹 ------------------------------ */

    static String deviceId(Context context) {
        try {
            String id = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
            if (id == null || id.isEmpty()) id = "unknown-device";
            return id;
        } catch (Throwable ignored) {
            return "unknown-device";
        }
    }

    /* ------------------------------- 额度 ------------------------------- */

    private static Calendar calendarNow(long effectiveTime) {
        Calendar calendar = Calendar.getInstance();
        calendar.setTimeInMillis(effectiveTime);
        return calendar;
    }

    private static String dayKey(long time) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(time));
    }

    /**
     * 防改时间：系统时间往回拨时不重置额度，而是记住最大的时间戳继续算。
     * （离线环境挡不住「往前拨到明天」，所以额度判断只用于防误触和防普通刷量。）
     */
    private static long effectiveNow(SharedPreferences prefs) {
        long now = System.currentTimeMillis();
        long lastSeen = prefs.getLong("lastSeen", 0L);
        long skew = prefs.getLong("skew", 0L);
        if (lastSeen > 0 && now < lastSeen - 5 * 60 * 1000L) {
            skew = Math.max(skew, lastSeen - now);
            prefs.edit().putLong("skew", skew)
                    .putInt("tamper", prefs.getInt("tamper", 0) + 1)
                    .apply();
        }
        return now + skew;
    }

    static synchronized JSONObject quotaState(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(QUOTA_PREFS, Context.MODE_PRIVATE);
        long effective = effectiveNow(prefs);
        String day = dayKey(effective);
        String storedDay = prefs.getString("day", "");
        int used = prefs.getInt("used", 0);
        if (!day.equals(storedDay)) {
            used = 0;
            prefs.edit().putString("day", day).putInt("used", 0).apply();
        }
        if (used < 0) used = 0;
        if (used > DAILY_LIMIT) used = DAILY_LIMIT;
        prefs.edit().putLong("lastSeen", effective).apply();

        Calendar midnight = calendarNow(effective);
        midnight.add(Calendar.DAY_OF_MONTH, 1);
        midnight.set(Calendar.HOUR_OF_DAY, 0);
        midnight.set(Calendar.MINUTE, 0);
        midnight.set(Calendar.SECOND, 0);
        midnight.set(Calendar.MILLISECOND, 0);

        JSONObject out = new JSONObject();
        try {
            out.put("available", true);
            out.put("deviceId", mask(deviceId(context)));
            out.put("day", day);
            out.put("limit", DAILY_LIMIT);
            out.put("used", used);
            out.put("remaining", Math.max(0, DAILY_LIMIT - used));
            out.put("resetAt", midnight.getTimeInMillis());
            out.put("tamper", prefs.getInt("tamper", 0));
        } catch (Throwable ignored) {
            // ignore
        }
        return out;
    }

    /** 每轮用户提问调用一次：Agent 内部多次请求共用这一份额度。 */
    static synchronized JSONObject consumeQuota(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(QUOTA_PREFS, Context.MODE_PRIVATE);
        long effective = effectiveNow(prefs);
        String day = dayKey(effective);
        String storedDay = prefs.getString("day", "");
        int used = prefs.getInt("used", 0);
        if (!day.equals(storedDay)) {
            used = 0;
            prefs.edit().putString("day", day).putInt("used", 0).apply();
        }
        boolean ok = used < DAILY_LIMIT;
        if (ok) {
            used += 1;
            prefs.edit().putInt("used", used).putLong("lastSeen", effective).apply();
        } else {
            prefs.edit().putLong("lastSeen", effective).apply();
        }
        JSONObject out = quotaState(context);
        try {
            out.put("ok", ok);
            if (!ok) out.put("code", "QUOTA_EXHAUSTED");
        } catch (Throwable ignored) {
            // ignore
        }
        return out;
    }

    private static String mask(String value) {
        if (value == null || value.length() <= 6) return value;
        return value.substring(0, 3) + "****" + value.substring(value.length() - 3);
    }

    /* -------------------------------- 池子 -------------------------------- */

    static JSONObject poolState(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(POOL_PREFS, Context.MODE_PRIVATE);
        JSONObject out = new JSONObject();
        List<JSONObject> list = loadPool(context);
        try {
            out.put("count", list.size());
            out.put("source", prefs.getString("source", "").isEmpty() ? "内置节点" : prefs.getString("source", ""));
            out.put("updatedAt", prefs.getLong("updatedAt", 0L));
            out.put("error", prefs.getString("error", ""));
            JSONArray endpoints = new JSONArray();
            for (JSONObject item : list) {
                JSONObject row = new JSONObject();
                row.put("host", hostOf(item.optString("url", "")));
                row.put("model", item.optString("model", ""));
                endpoints.put(row);
            }
            out.put("endpoints", endpoints);
        } catch (Throwable ignored) {
            // ignore
        }
        return out;
    }

    private static List<JSONObject> loadPool(Context context) {
        List<JSONObject> result = new ArrayList<>();
        SharedPreferences prefs = context.getSharedPreferences(POOL_PREFS, Context.MODE_PRIVATE);
        String raw = prefs.getString("json", "");
        if (TextUtils.isEmpty(raw)) raw = DEFAULT_POOL_JSON;
        try {
            JSONArray array = new JSONArray(raw);
            for (int i = 0; i < array.length(); i += 1) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) continue;
                String url = item.optString("url", "").trim();
                if (!(url.startsWith("http://") || url.startsWith("https://"))) continue;
                result.add(item);
            }
        } catch (Throwable ignored) {
            // 坏数据当空池处理
        }
        return result;
    }

    /** 拉取并保存接口池；返回保存条数，失败时 error 里带原因。 */
    static int refreshPool(Context context, String url, String[] error) {
        String target = url == null ? "" : url.trim();
        if (target.isEmpty()) target = DEFAULT_POOL_URL;
        try {
            Request request = new Request.Builder()
                    .url(target)
                    .header("User-Agent", UA)
                    .header("Accept", "application/json,*/*")
                    .get()
                    .build();
            try (Response response = CLIENT.newCall(request).execute()) {
                ResponseBody body = response.body();
                String text = body == null ? "" : body.string();
                if (!response.isSuccessful()) {
                    throw new IOException("HTTP " + response.code());
                }
                JSONArray array = new JSONArray(text);
                int count = 0;
                for (int i = 0; i < array.length(); i += 1) {
                    JSONObject item = array.optJSONObject(i);
                    if (item != null && item.optString("url", "").startsWith("http")) count += 1;
                }
                SharedPreferences prefs = context.getSharedPreferences(POOL_PREFS, Context.MODE_PRIVATE);
                prefs.edit()
                        .putString("json", array.toString())
                        .putString("source", target)
                        .putLong("updatedAt", System.currentTimeMillis())
                        .putString("error", "")
                        .apply();
                return count;
            }
        } catch (Throwable failure) {
            String message = failure.getMessage() == null ? "拉取接口池失败" : failure.getMessage();
            context.getSharedPreferences(POOL_PREFS, Context.MODE_PRIVATE)
                    .edit().putString("source", target).putString("error", message).apply();
            if (error != null && error.length > 0) error[0] = message;
            return -1;
        }
    }

    private static String hostOf(String url) {
        try {
            return new java.net.URL(url).getHost();
        } catch (Throwable ignored) {
            return url;
        }
    }

    /* -------------------------------- 对话 -------------------------------- */


    /** 逐节点探活：给设置页的「测速」用，返回每个节点的延迟/错误。 */
    static JSONArray probePool(Context context) {
        JSONArray out = new JSONArray();
        for (JSONObject endpoint : loadPool(context)) {
            String url = endpoint.optString("url", "").trim();
            String model = endpoint.optString("model", "deepseek-chat");
            JSONObject row = new JSONObject();
            long start = System.currentTimeMillis();
            try {
                JSONObject body = new JSONObject();
                body.put("model", model);
                body.put("stream", false);
                body.put("max_tokens", 8);
                JSONArray list = new JSONArray();
                JSONObject user = new JSONObject();
                user.put("role", "user");
                user.put("content", "ping");
                list.put(user);
                body.put("messages", list);
                Request request = new Request.Builder()
                        .url(chatEndpoint(url))
                        .header("User-Agent", UA)
                        .header("Content-Type", "application/json")
                        .post(RequestBody.create(body.toString(), JSON_TYPE))
                        .build();
                try (Response response = CLIENT.newCall(request).execute()) {
                    row.put("ok", response.isSuccessful());
                    row.put("status", response.code());
                    ResponseBody rb = response.body();
                    if (rb != null) rb.close();
                }
            } catch (Throwable failure) {
                try {
                    row.put("ok", false);
                    row.put("status", 0);
                    row.put("error", failure.getMessage() == null ? "网络失败" : failure.getMessage());
                } catch (Throwable ignored) {
                    // ignore
                }
            }
            try {
                row.put("host", hostOf(url));
                row.put("model", model);
                row.put("ms", System.currentTimeMillis() - start);
            } catch (Throwable ignored) {
                // ignore
            }
            out.put(row);
        }
        return out;
    }

    public static JSONObject chat(Context context, JSONArray messages, String systemPrompt) {
        JSONObject out = new JSONObject();
        List<JSONObject> pool = loadPool(context);
        if (pool.isEmpty()) {
            safePut(out, "ok", false);
            safePut(out, "code", "NO_POOL");
            safePut(out, "error", "免费接口池是空的，去设置里刷新一下");
            return out;
        }
        JSONObject quota = quotaState(context);
        if (quota.optInt("remaining", 0) <= 0) {
            safePut(out, "ok", false);
            safePut(out, "code", "QUOTA_EXHAUSTED");
            safePut(out, "error", "今日免费额度已用完");
            return out;
        }

        List<JSONObject> candidates = new ArrayList<>(pool);
        String lastError = "";
        int lastCode = 0;
        for (int attempt = 0; attempt < MAX_ATTEMPTS && !candidates.isEmpty(); attempt += 1) {
            JSONObject endpoint = candidates.remove(RANDOM.nextInt(candidates.size()));
            String url = endpoint.optString("url", "").trim();
            String key = endpoint.optString("key", "");
            String model = endpoint.optString("model", "deepseek-chat");
            try {
                applyCooldown(url);
                JSONObject body = new JSONObject();
                body.put("model", model);
                body.put("stream", false);
                body.put("temperature", 0.7);
                body.put("max_tokens", 4096);
                JSONArray list = new JSONArray();
                if (!TextUtils.isEmpty(systemPrompt)) {
                    JSONObject system = new JSONObject();
                    system.put("role", "system");
                    system.put("content", systemPrompt);
                    list.put(system);
                }
                for (int i = 0; i < messages.length(); i += 1) {
                    JSONObject message = messages.optJSONObject(i);
                    if (message != null) list.put(message);
                }
                body.put("messages", list);

                Request.Builder builder = new Request.Builder()
                        .url(chatEndpoint(url))
                        .header("User-Agent", UA)
                        .header("Accept", "application/json")
                        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                        .post(RequestBody.create(body.toString(), JSON_TYPE));
                if (!TextUtils.isEmpty(key)) builder.header("Authorization", "Bearer " + key);
                try (Response response = CLIENT.newCall(builder.build()).execute()) {
                    lastCode = response.code();
                    ResponseBody responseBody = response.body();
                    String text = responseBody == null ? "" : responseBody.string();
                    if (!response.isSuccessful()) {
                        lastError = "HTTP " + response.code();
                        continue;
                    }
                    JSONObject payload = new JSONObject(text);
                    JSONObject message = payload.optJSONArray("choices") == null
                            ? null
                            : payload.optJSONArray("choices").optJSONObject(0) == null
                                    ? null
                                    : payload.optJSONArray("choices").optJSONObject(0).optJSONObject("message");
                    String content = message == null ? "" : message.optString("content", "");
                    String reasoning = message == null ? "" : message.optString("reasoning_content", "");
                    if (content.isEmpty()) {
                        lastError = "接口返回了空内容";
                        continue;
                    }
                    safePut(out, "ok", true);
                    safePut(out, "content", content);
                    safePut(out, "reasoning", reasoning);
                    safePut(out, "model", model);
                    safePut(out, "host", hostOf(url));
                    safePut(out, "remaining", quota.optInt("remaining", 0));
                    lastEndpoint = url;
                    lastEndpointAt = System.currentTimeMillis();
                    return out;
                }
            } catch (Throwable failure) {
                lastError = failure.getMessage() == null ? "请求失败" : failure.getMessage();
            }
        }
        safePut(out, "ok", false);
        safePut(out, "code", lastCode == 429 ? "RATE_LIMITED" : "UPSTREAM_FAILED");
        safePut(out, "error", lastError.isEmpty() ? "免费节点暂时都不可用" : lastError);
        return out;
    }

    private static void applyCooldown(String url) {
        if (url.equals(lastEndpoint)) {
            long elapsed = System.currentTimeMillis() - lastEndpointAt;
            long wait = SAME_ENDPOINT_COOLDOWN_MS - elapsed;
            if (wait > 0) {
                try {
                    Thread.sleep(wait);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }
        }
    }

    private static String chatEndpoint(String base) {
        String url = base.trim();
        while (url.endsWith("/")) url = url.substring(0, url.length() - 1);
        if (url.endsWith("/chat/completions")) return url;
        return url + "/chat/completions";
    }

    private static void safePut(JSONObject target, String key, Object value) {
        try {
            target.put(key, value);
        } catch (Throwable ignored) {
            // ignore
        }
    }
}
