package com.deepsleep.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 公告 / 更新提醒：
 * - 拉取仓库里的 announcements.json（多镜像竞速，谁先通用谁）；
 * - 顺手比一下 GitHub 最新 release，比自己新就生成一条「有新版本」；
 * - 没看过的进系统通知（App 没打开也能收到），App 内用 takeUnseenShown 弹窗。
 *
 * 宿主发公告的方式：改仓库根目录的 announcements.json，push 就行。
 */
public final class NoticeCenter {

    static final String CHANNEL_ID = "ds-notice";
    private static final String PREFS = "ds-notices";
    private static final String KEY_NOTIFIED = "notified";
    private static final String KEY_SHOWN = "shown";
    /** 已推过通知的 id 上限，避免 SharedPreferences 越滚越大。 */
    private static final int MAX_IDS = 200;

    private static final String RAW_URL = "https://raw.githubusercontent.com/Lilith610/DeepSleep/main/announcements.json";
    private static final String RELEASE_URL = "https://api.github.com/repos/Lilith610/DeepSleep/releases/latest";
    private static final String[] PREFIXES = {
            "https://gh-proxy.com/",
            "https://ghfast.top/",
            "",
    };
    private static final int TIMEOUT_MS = 12_000;

    private NoticeCenter() {
    }

    /* ------------------------------ 拉取 ------------------------------ */

    /** 公告 + 新版本，返回可能为空数组。网络失败会抛异常，由调用方决定怎么提示。 */
    static JSONArray load(Context context) throws Exception {
        JSONArray items = new JSONArray();
        Exception lastError = null;
        boolean gotSomething = false;

        String raw = fetchFirst(RAW_URL);
        if (raw != null) {
            gotSomething = true;
            JSONArray parsed = parseAnnouncements(raw);
            for (int i = 0; i < parsed.length(); i++) items.put(parsed.get(i));
        } else {
            lastError = new IllegalStateException("公告拉取失败");
        }

        String release = fetchFirst(RELEASE_URL);
        if (release != null) {
            gotSomething = true;
            JSONObject update = parseRelease(release, currentVersion(context));
            if (update != null) items.put(update);
        }

        if (!gotSomething && lastError != null) throw lastError;
        return items;
    }

    private static String fetchFirst(String url) {
        for (String prefix : PREFIXES) {
            String body = fetch(prefix + url);
            if (body != null && !body.trim().isEmpty()) return body;
        }
        return null;
    }

    private static String fetch(String url) {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "DeepSleep-Android");
            if (conn.getResponseCode() >= 400) return null;
            StringBuilder body = new StringBuilder();
            try (InputStream in = conn.getInputStream();
                 BufferedReader reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) body.append(line).append('\n');
            }
            return body.toString();
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static JSONArray parseAnnouncements(String raw) {
        JSONArray result = new JSONArray();
        try {
            String trimmed = raw.trim();
            JSONArray source;
            if (trimmed.startsWith("[")) {
                source = new JSONArray(trimmed);
            } else {
                JSONObject root = new JSONObject(trimmed);
                source = root.optJSONArray("items");
                if (source == null) source = new JSONArray();
            }
            for (int i = 0; i < source.length(); i++) {
                JSONObject item = source.optJSONObject(i);
                if (item == null) continue;
                String title = item.optString("title", "").trim();
                if (title.isEmpty()) continue;
                String id = item.optString("id", "").trim();
                if (id.isEmpty()) id = "notice-" + title.hashCode();
                JSONObject out = new JSONObject();
                out.put("id", id);
                out.put("title", title);
                out.put("body", item.optString("body", ""));
                out.put("url", item.optString("url", ""));
                out.put("kind", item.optString("kind", "notice"));
                result.put(out);
            }
        } catch (Throwable ignored) {
            // 格式不对就当没有
        }
        return result;
    }

    private static String currentVersion(Context context) {
        try {
            String name = context.getPackageManager()
                    .getPackageInfo(context.getPackageName(), 0).versionName;
            return name == null ? "" : name;
        } catch (Throwable ignored) {
            return "";
        }
    }

    /** GitHub release → 只有在比当前版本新时才返回条目。 */
    private static JSONObject parseRelease(String raw, String currentVersion) {
        try {
            JSONObject root = new JSONObject(raw);
            String tag = root.optString("tag_name", "").trim();
            if (tag.isEmpty()) return null;
            String version = tag.startsWith("v") || tag.startsWith("V") ? tag.substring(1) : tag;
            if (currentVersion == null || currentVersion.isEmpty() || compareVersion(version, currentVersion) <= 0) return null;
            String notes = root.optString("body", "");
            if (notes.length() > 400) notes = notes.substring(0, 400) + "…";
            JSONObject item = new JSONObject();
            item.put("id", "update-" + version);
            item.put("title", "DeepSleep " + version + " 可以更新了");
            item.put("body", notes);
            item.put("url", root.optString("html_url", "https://github.com/Lilith610/DeepSleep/releases/latest"));
            item.put("kind", "update");
            return item;
        } catch (Throwable ignored) {
            return null;
        }
    }

    static int compareVersion(String left, String right) {
        String[] a = String.valueOf(left).split("[^0-9]+");
        String[] b = String.valueOf(right).split("[^0-9]+");
        int size = Math.max(a.length, b.length);
        for (int i = 0; i < size; i++) {
            int x = i < a.length && !a[i].isEmpty() ? safeInt(a[i]) : 0;
            int y = i < b.length && !b[i].isEmpty() ? safeInt(b[i]) : 0;
            if (x != y) return x < y ? -1 : 1;
        }
        return 0;
    }

    private static int safeInt(String value) {
        try {
            return Integer.parseInt(value);
        } catch (Throwable ignored) {
            return 0;
        }
    }

    /* ------------------------------ 通知 ------------------------------ */

    /** 把没推过的条目推成系统通知（App 在后台/没打开时也能收到）。 */
    static void notifyNew(Context context, JSONArray items) {
        if (items == null || items.length() == 0) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String notified = prefs.getString(KEY_NOTIFIED, "");
        StringBuilder append = new StringBuilder(notified == null ? "" : notified);
        boolean changed = false;

        NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        ensureChannel(context, manager);

        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "");
            if (id.isEmpty() || containsId(notified, id)) continue;
            post(context, manager, item);
            append.append(',').append(id);
            changed = true;
        }
        if (changed) prefs.edit().putString(KEY_NOTIFIED, trimIds(append.toString())).apply();
    }

    private static void post(Context context, NotificationManager manager, JSONObject item) {
        String title = item.optString("title", "DeepSleep");
        String body = item.optString("body", "");
        String url = item.optString("url", "");
        Intent intent = new Intent(context, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!url.isEmpty()) intent.putExtra("ds_notice_url", url);
        PendingIntent pending = PendingIntent.getActivity(
                context,
                Math.abs(title.hashCode()),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(context, CHANNEL_ID)
                : new Notification.Builder(context);
        builder.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setContentIntent(pending)
                .setAutoCancel(true)
                .setWhen(System.currentTimeMillis());
        try {
            manager.notify(Math.abs(title.hashCode()), builder.build());
        } catch (Throwable ignored) {
            // 没通知权限就算了，App 里还能看到
        }
    }

    private static void ensureChannel(Context context, NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID, "公告与更新", NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("软件更新提醒和宿主发的公告");
        manager.createNotificationChannel(channel);
    }

    /* ------------------------------ App 内弹窗 ------------------------------ */

    /** 取「还没在 App 里弹过」的条目，并标记为已弹。 */
    static JSONArray takeUnshown(Context context, JSONArray items) {
        JSONArray result = new JSONArray();
        if (items == null || items.length() == 0) return result;
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String shown = prefs.getString(KEY_SHOWN, "");
        StringBuilder append = new StringBuilder(shown == null ? "" : shown);
        boolean changed = false;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item == null) continue;
            String id = item.optString("id", "");
            if (id.isEmpty() || containsId(shown, id)) continue;
            result.put(item);
            append.append(',').append(id);
            changed = true;
        }
        if (changed) prefs.edit().putString(KEY_SHOWN, trimIds(append.toString())).apply();
        return result;
    }

    private static boolean containsId(String list, String id) {
        if (list == null || list.isEmpty()) return false;
        for (String part : list.split(",")) {
            if (part.trim().equals(id)) return true;
        }
        return false;
    }

    private static String trimIds(String list) {
        String[] parts = list.split(",");
        StringBuilder keep = new StringBuilder();
        int start = Math.max(0, parts.length - MAX_IDS);
        for (int i = start; i < parts.length; i++) {
            String part = parts[i].trim();
            if (part.isEmpty()) continue;
            if (keep.length() > 0) keep.append(',');
            keep.append(part);
        }
        return keep.toString();
    }
}
