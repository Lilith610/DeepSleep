package com.deepsleep.app;

import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageManager;
import android.Manifest;
import android.content.pm.PackageManager;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.os.Bundle;
import android.os.Build;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import com.deepsleep.app.core.Store;

import java.io.BufferedReader;
import java.lang.reflect.Method;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.Locale;
import java.util.ArrayList;

import rikka.shizuku.Shizuku;

/**
 * DeepSleep 原生桥：
 * - 查询/请求文件访问、Root、Shizuku；
 * - 用户从工作模式显式确认后，执行 shell 命令；
 * - 结果通过 window.DeepSleepNativeEvent 回传。
 *
 * 安全说明：不要在此桥中自动执行模型生成的命令；必须经过前端确认。
 */
public class DeviceBridge {
    private static final int SHIZUKU_REQUEST_CODE = 4701;
    /** 单条 shell 命令的默认上限；前端可传 timeout_ms 放宽到 MAX_COMMAND_TIMEOUT_MS。 */
    private static final long COMMAND_TIMEOUT_MS = 45_000L;
    private static final long MAX_COMMAND_TIMEOUT_MS = 120_000L;
    /** 回传给前端的输出上限，双侧都要有，别让一条 cat 把内存和上下文撑爆。 */
    private static final int MAX_TOOL_OUTPUT_CHARS = 200_000;
    /** 记住上次成功过的通道，避免每条命令都先去试 su/Shizuku 白等几秒。 */
    private volatile String preferredChannel = "";
    private final MainActivity activity;
    private final WebView webView;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    /** 联网请求单独一个池：网页/搜索互不排队，也不占 shell 通道。 */
    private final ExecutorService httpExecutor = Executors.newFixedThreadPool(4);
    /** 单次网页抓取的字符上限，别把几百 KB 的页面塞进模型上下文。 */
    private static final int MAX_FETCH_CHARS = 200_000;
    private static final String FETCH_UA =
            "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/120.0 Mobile Safari/537.36";
    private volatile boolean rootAvailable = false;
    /** Shizuku 权限检查走 binder，每轮工具调用都问一次会有几百毫秒抖动，这里做个短缓存。 */
    private volatile long shizukuCacheAt = 0L;
    private volatile boolean shizukuCacheGranted = false;
    private static final long SHIZUKU_CACHE_MS = 3_000L;
    /** 反射拿到的 Shizuku.newProcess，每次现找也很浪费。 */
    private static Method shizukuNewProcessMethod;
    /** 通道探测结果：谁最快就用谁，别每条命令都试一轮。 */
    private volatile long channelProbeAt = 0L;
    private volatile String probedChannel = "";
    private volatile int probedUid = -1;
    /** 当前正在跑的工具进程，停止按钮用它真把命令掐掉。 */
    private volatile Process activeProcess = null;
    private volatile boolean cancelRequested = false;
    private final Shizuku.OnRequestPermissionResultListener shizukuListener;

    public DeviceBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        shizukuListener = (requestCode, grantResult) -> {
            if (requestCode == SHIZUKU_REQUEST_CODE) {
                invalidateShizukuCache();
                emitStatus("shizuku-permission");
            }
        };
        try {
            Shizuku.addRequestPermissionResultListener(shizukuListener);
        } catch (Throwable ignored) {
            // Shizuku 未安装 / 未运行时保持降级。
        }
        executor.execute(this::detectRoot);
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return true;
    }

    @JavascriptInterface
    public String getStatus() {
        JSONObject status = new JSONObject();
        try {
            status.put("root", rootAvailable);
            status.put("shizuku", hasShizukuPermission());
            status.put("storage", activity.hasAllFilesAccess());
            status.put("a11y", ScreenAccessibilityService.isReady());
            status.put("sdk", Build.VERSION.SDK_INT);
        } catch (Exception ignored) {
            // ignore
        }
        return status.toString();
    }

    @JavascriptInterface
    public void requestStorageAccess() {
        activity.runOnUiThread(activity::openAllFilesSettings);
    }

    /* ------------------------- 无障碍（读屏 + 操作手机） ------------------------- */

    @JavascriptInterface
    public String getAccessibilityStatus() {
        try {
            JSONObject out = new JSONObject(ScreenAccessibilityService.statusJson());
            // ready=false 但系统里其实已经勾上了：这是「已启用、还没连上」，提示不一样。
            out.put("enabled", isAccessibilityServiceEnabled());
            return out.toString();
        } catch (Throwable ignored) {
            return ScreenAccessibilityService.statusJson();
        }
    }

    private boolean isAccessibilityServiceEnabled() {
        try {
            android.view.accessibility.AccessibilityManager manager =
                    (android.view.accessibility.AccessibilityManager) activity.getSystemService(
                            android.content.Context.ACCESSIBILITY_SERVICE);
            if (manager == null) return false;
            String prefix = activity.getPackageName() + "/";
            for (android.accessibilityservice.AccessibilityServiceInfo info
                    : manager.getEnabledAccessibilityServiceList(android.accessibilityservice.AccessibilityServiceInfo.FEEDBACK_ALL_MASK)) {
                if (info.getId() != null && info.getId().startsWith(prefix)) return true;
            }
            return false;
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void openAccessibilitySettings() {
        activity.runOnUiThread(activity::openAccessibilitySettings);
    }

    /** 读屏：当前界面的文字/按钮/输入框 + 坐标。 */
    @JavascriptInterface
    public String accessibilityDump() {
        return ScreenAccessibilityService.dumpJson();
    }

    @JavascriptInterface
    public String accessibilityTapText(String text, int occurrence) {
        return ScreenAccessibilityService.tapText(text, occurrence);
    }

    @JavascriptInterface
    public String accessibilityTap(int x, int y) {
        return ScreenAccessibilityService.tapXY(x, y);
    }

    @JavascriptInterface
    public String accessibilityLongPress(int x, int y, int ms) {
        return ScreenAccessibilityService.longPress(x, y, ms);
    }

    @JavascriptInterface
    public String accessibilitySwipe(int x1, int y1, int x2, int y2, int ms) {
        return ScreenAccessibilityService.swipe(x1, y1, x2, y2, ms);
    }

    @JavascriptInterface
    public String accessibilityInput(String text, String target) {
        return ScreenAccessibilityService.inputText(text, target);
    }

    /**
     * 直接按名字/包名启动一个 App。AI 想「打开 QQ」时走这条，比在桌面上找图标稳得多。
     * 名字有多个候选时返回 need_choice + candidates，让模型挑一个再调一次。
     */
    @JavascriptInterface
    public String launchApp(final String query) {
        JSONObject out = new JSONObject();
        try {
            String q = query == null ? "" : query.trim();
            if (q.isEmpty()) {
                out.put("ok", false);
                out.put("error", "缺少要打开的 App 名字或包名");
                return out.toString();
            }
            final android.content.pm.PackageManager pm = activity.getPackageManager();
            // 包名形态（含点）就直接试，名字形态先匹配已安装的桌面应用。
            if (q.contains(".") && isPackageInstalled(q)) {
                return launchPackage(pm, q, q);
            }
            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            java.util.List<android.content.pm.ResolveInfo> resolved =
                    pm.queryIntentActivities(main, 0);
            String needle = q.toLowerCase().replace(" ", "");
            JSONArray exact = new JSONArray();
            JSONArray loose = new JSONArray();
            for (android.content.pm.ResolveInfo info : resolved) {
                if (info.activityInfo == null) continue;
                String label = String.valueOf(info.loadLabel(pm));
                String pkg = info.activityInfo.packageName;
                String haystack = (label + " " + pkg).toLowerCase().replace(" ", "");
                JSONObject item = new JSONObject();
                item.put("label", label);
                item.put("package", pkg);
                if (haystack.contains(needle)) {
                    if (label.toLowerCase().replace(" ", "").equals(needle)) exact.put(item);
                    else loose.put(item);
                }
            }
            JSONArray pool = exact.length() > 0 ? exact : loose;
            if (pool.length() == 0) {
                out.put("ok", false);
                out.put("error", "没找到叫「" + q + "」的应用，可能没装；可以改用 open_url 打开网页版");
                return out.toString();
            }
            JSONObject best = pool.getJSONObject(0);
            // 多个候选且第一个不是完全同名，就交回模型确认，别猜。
            if (pool.length() > 1) {
                JSONArray names = new JSONArray();
                for (int i = 0; i < pool.length() && i < 6; i += 1) {
                    names.put(pool.getJSONObject(i).optString("label") + " (" + pool.getJSONObject(i).optString("package") + ")");
                }
                out.put("ok", false);
                out.put("need_choice", true);
                out.put("candidates", names);
                out.put("error", "「" + q + "」匹配到多个应用：" + names.toString()
                        + "。用完整包名再调一次 open_app 即可");
                return out.toString();
            }
            return launchPackage(pm, best.optString("package"), best.optString("label"));
        } catch (Throwable error) {
            try {
                out.put("ok", false);
                out.put("error", "启动失败：" + error.getMessage());
            } catch (Exception ignored) {
                // ignore
            }
            return out.toString();
        }
    }

    private String launchPackage(final android.content.pm.PackageManager pm, final String pkg, final String label) {
        JSONObject out = new JSONObject();
        try {
            Intent launch = pm.getLaunchIntentForPackage(pkg);
            if (launch == null) {
                launch = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(pkg);
            }
            if (launch == null) {
                out.put("ok", false);
                out.put("error", "「" + label + "」没有可启动的入口");
                return out.toString();
            }
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            final Intent finalIntent = launch;
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(finalIntent);
                } catch (Throwable ignored) {
                    // ignore
                }
            });
            out.put("ok", true);
            out.put("package", pkg);
            out.put("label", label);
            out.put("message", "已启动 " + label);
        } catch (Throwable error) {
            try {
                out.put("ok", false);
                out.put("error", "启动失败：" + error.getMessage());
            } catch (Exception ignored) {
                // ignore
            }
        }
        return out.toString();
    }

    @JavascriptInterface
    public String accessibilityKey(String name) {
        return ScreenAccessibilityService.globalKey(name);
    }

    /** Activity 回到前台时刷新一次状态（用户可能刚在系统设置里开了无障碍）。 */
    public void notifyAccessibilityChange() {
        emitStatus("status");
    }

    @JavascriptInterface
    public void checkRoot() {
        executor.execute(this::detectRoot);
    }

    @JavascriptInterface
    public void requestShizuku() {
        activity.runOnUiThread(() -> {
            try {
                if (!Shizuku.pingBinder()) {
                    activity.toastOnUi("Shizuku 服务未运行");
                    emitStatus("shizuku-permission");
                    return;
                }
                if (Shizuku.isPreV11()) {
                    activity.toastOnUi("当前 Shizuku 版本过低");
                    return;
                }
                if (Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED) {
                    emitStatus("shizuku-permission");
                } else {
                    Shizuku.requestPermission(SHIZUKU_REQUEST_CODE);
                }
            } catch (Throwable error) {
                activity.toastOnUi("Shizuku 不可用");
            }
        });
    }

    /**
     * 用户已在前端确认的执行入口。默认优先 Root，其次 Shizuku。
     * 读输出必须放在独立线程里：主线程阻塞 read() 会让 waitFor 的超时永远等不到。
     */
    @JavascriptInterface
    public void runCommand(final String command, final boolean preferRoot) {
        if (command == null || command.trim().isEmpty()) return;
        executor.execute(() -> {
            long started = System.currentTimeMillis();
            try {
                Process process;
                if (preferRoot && rootAvailable) {
                    process = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
                } else if (hasShizukuPermission()) {
                    process = newShizukuProcess(command);
                } else if (rootAvailable) {
                    process = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
                } else {
                    emitCommandResult(command, -1, "需要先授权 Root 或 Shizuku");
                    return;
                }
                final Process proc = process;
                final StringBuilder out = new StringBuilder();
                Thread reader = new Thread(() -> {
                    try { out.append(readProcess(proc)); } catch (Throwable ignored) { /* ignore */ }
                });
                reader.setDaemon(true);
                reader.start();

                boolean finished;
                try {
                    finished = proc.waitFor(COMMAND_TIMEOUT_MS, TimeUnit.MILLISECONDS);
                } catch (InterruptedException interrupted) {
                    finished = false;
                }
                if (!finished) {
                    try { proc.destroyForcibly(); } catch (Throwable ignored) { /* ignore */ }
                    out.append("\n[命令执行超时（").append(COMMAND_TIMEOUT_MS / 1000).append(" 秒），已强制结束]");
                }
                reader.join(600);
                emitCommandResult(command, finished ? proc.exitValue() : -1, out.toString());
            } catch (Throwable error) {
                emitCommandResult(command, -1, error.getMessage() == null ? "命令执行失败" : error.getMessage());
            }
        });
    }

    /**
     * 通过 ADB shell（Shizuku 服务）读取设备实时快照。
     * 返回 JSON；不可用时 ok=false，前端会降级。
     */
    @JavascriptInterface
    public String getDeviceSnapshot() {
        JSONObject result = new JSONObject();
        try {
            String script = "echo __DS_BATTERY__; dumpsys battery; "
                    + "echo __DS_MODEL__; getprop ro.product.model; "
                    + "echo __DS_BRAND__; getprop ro.product.brand; "
                    + "echo __DS_RELEASE__; getprop ro.build.version.release; "
                    + "echo __DS_SDK__; getprop ro.build.version.sdk; "
                    + "echo __DS_DF__; df -k /data; echo __DS_END__";
            String output = runShellSync(script);
            String battery = section(output, "__DS_BATTERY__", "__DS_MODEL__");
            String model = section(output, "__DS_MODEL__", "__DS_BRAND__").trim();
            String brand = section(output, "__DS_BRAND__", "__DS_RELEASE__").trim();
            String release = section(output, "__DS_RELEASE__", "__DS_SDK__").trim();
            String sdk = section(output, "__DS_SDK__", "__DS_DF__").trim();
            String df = section(output, "__DS_DF__", "__DS_END__").trim();

            int level = extractInt(battery, "level", -1);
            int scale = extractInt(battery, "scale", 100);
            int status = extractInt(battery, "status", 0);
            int temperature = extractInt(battery, "temperature", 0);
            int voltage = extractInt(battery, "voltage", 0);
            int percent = level >= 0 && scale > 0 ? Math.round(level * 100f / scale) : -1;

            JSONObject batteryJson = new JSONObject();
            batteryJson.put("percent", percent);
            batteryJson.put("status", status);
            batteryJson.put("statusText", batteryStatusText(status));
            batteryJson.put("temperatureC", temperature / 10.0);
            batteryJson.put("voltageMv", voltage);

            JSONObject storage = new JSONObject();
            String[] lines = df.split("\n");
            if (lines.length >= 2) {
                String[] cols = lines[lines.length - 1].trim().split("\s+");
                if (cols.length >= 4) {
                    try {
                        long totalKb = Long.parseLong(cols[1]);
                        long usedKb = Long.parseLong(cols[2]);
                        long freeKb = Long.parseLong(cols[3]);
                        storage.put("totalBytes", totalKb * 1024L);
                        storage.put("usedBytes", usedKb * 1024L);
                        storage.put("freeBytes", freeKb * 1024L);
                    } catch (NumberFormatException ignored) {
                        // 部分 ROM 的 df 输出格式不同，忽略容量。
                    }
                }
            }

            result.put("ok", true);
            result.put("shell", hasShizukuPermission() ? "shizuku-adb" : "root");
            result.put("battery", batteryJson);
            result.put("storage", storage);
            result.put("model", model);
            result.put("brand", brand);
            result.put("release", release);
            result.put("sdk", parseIntSafe(sdk, Build.VERSION.SDK_INT));
        } catch (Throwable error) {
            try {
                result.put("ok", false);
                result.put("error", error.getMessage() == null ? "设备快照读取失败" : error.getMessage());
            } catch (Exception ignored) {
                // ignore
            }
        }
        return result.toString();
    }

    private String runShellSync(String command) throws Exception {
        Process process;
        if (hasShizukuPermission()) {
            process = newShizukuProcess(command);
        } else if (rootAvailable) {
            process = new ProcessBuilder("su", "-c", command).redirectErrorStream(true).start();
        } else {
            throw new IllegalStateException("需要先授权 Root 或 Shizuku");
        }
        String output = readProcess(process);
        if (!process.waitFor(6, TimeUnit.SECONDS)) {
            process.destroy();
            output += "\n[设备快照读取超时]";
        }
        return output;
    }

    private static String section(String text, String start, String end) {
        int from = text.indexOf(start);
        if (from < 0) return "";
        from += start.length();
        int to = text.indexOf(end, from);
        return to < 0 ? text.substring(from) : text.substring(from, to);
    }

    private static int extractInt(String text, String key, int fallback) {
        for (String line : text.split("\n")) {
            String trimmed = line.trim();
            if (trimmed.startsWith(key + ":")) {
                try {
                    return Integer.parseInt(trimmed.substring(key.length() + 1).trim());
                } catch (NumberFormatException ignored) {
                    return fallback;
                }
            }
        }
        return fallback;
    }

    private static int parseIntSafe(String text, int fallback) {
        try {
            return Integer.parseInt(text.trim());
        } catch (Exception ignored) {
            return fallback;
        }
    }

    private static String batteryStatusText(int status) {
        switch (status) {
            case 2: return "充电中";
            case 3: return "放电中";
            case 4: return "未充电";
            case 5: return "已充满";
            default: return "未知";
        }
    }

    @JavascriptInterface
    public boolean isMusicAvailable() {
        return true;
    }

    @JavascriptInterface
    public void musicSetQueue(final String queueJson, final int index) {
        Intent intent = new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_SET_QUEUE)
                .putExtra(MusicPlaybackService.EXTRA_QUEUE, queueJson)
                .putExtra(MusicPlaybackService.EXTRA_INDEX, index);
        startMusicService(intent);
    }

    @JavascriptInterface
    public void musicToggle() {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_TOGGLE));
    }

    @JavascriptInterface
    public void musicNext() {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_NEXT));
    }

    @JavascriptInterface
    public void musicPrev() {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_PREV));
    }

    /** 0=顺序 1=单曲循环 2=随机，同步给通知栏与播放服务。 */
    @JavascriptInterface
    public void musicSetMode(final int mode) {
        MusicPlaybackService.pendingMode = Math.max(0, Math.min(2, mode));
        // 服务没在跑就不用把它拉起来，否则会因为没有前台通知被杀。
        if (!MusicPlaybackService.running) return;
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_MODE)
                .putExtra(MusicPlaybackService.EXTRA_MODE, mode));
    }

    @JavascriptInterface
    public void musicSeek(final int ms) {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_SEEK)
                .putExtra(MusicPlaybackService.EXTRA_POSITION, ms));
    }

    @JavascriptInterface
    public void musicVolume(final float volume) {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_VOLUME)
                .putExtra(MusicPlaybackService.EXTRA_VOLUME, volume));
    }

    @JavascriptInterface
    public void musicStop() {
        startMusicService(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_STOP));
    }

    @JavascriptInterface
    public String musicState() {
        return MusicPlaybackService.lastState;
    }

    /** 原生 HTTP GET，用于绕开 file:// 页面的 CORS 限制（仅限 json 接口）。 */
    @JavascriptInterface
    public String httpGet(final String urlText) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(urlText);
            String protocol = url.getProtocol();
            if (!"https".equals(protocol) && !"http".equals(protocol)) {
                return "{\"error\":\"unsupported protocol\"}";
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(15000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36");
            connection.setRequestProperty("Referer", "https://music.163.com/");
            connection.setRequestProperty("Accept", "application/json,text/plain,*/*");
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) {
                return "{\"error\":\"http " + code + "\"}";
            }
            try (InputStream input = connection.getInputStream();
                 BufferedReader reader = new BufferedReader(new InputStreamReader(input, StandardCharsets.UTF_8))) {
                StringBuilder output = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    output.append(line);
                    if (output.length() > 4 * 1024 * 1024) break;
                }
                return output.toString();
            }
        } catch (Throwable error) {
            String message = error.getMessage() == null ? "network error" : error.getMessage();
            return "{\"error\":" + JSONObject.quote(message) + "}";
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void startMusicService(Intent intent) {
        // 只有「开始播放」才允许把服务从休眠状态拉起来；其它指令在服务没跑时直接丢弃，
        // 否则 startForegroundService 后 5 秒内没有 startForeground 会被系统判为崩溃。
        String action = intent == null ? null : intent.getAction();
        boolean starting = MusicPlaybackService.ACTION_SET_QUEUE.equals(action);
        if (!starting && !MusicPlaybackService.running) return;
        try {
            // 服务已经在跑：用 startService，避免 foregroundServiceDidNotStartInTime 崩溃。
            if (MusicPlaybackService.running) {
                activity.startService(intent);
                return;
            }
            ContextCompat.startForegroundService(activity, intent);
        } catch (Throwable ignored) {
            try {
                activity.startService(intent);
            } catch (Throwable ignoredAgain) {
                // ignore
            }
        }
    }

    /**
     * 在已授予 Root/Shizuku 的设备上写入文本文件，供未来的文件编辑操作使用。
     */
    @JavascriptInterface
    public void writeTextFile(final String path, final String content) {
        if (path == null || path.isEmpty()) return;
        String encoded = Base64.encodeToString(
                (content == null ? "" : content).getBytes(StandardCharsets.UTF_8),
                Base64.NO_WRAP
        );
        String safePath = path.replace("'", "'\\''");
        String command = "printf '%s' '" + encoded + "' | base64 -d > '" + safePath + "'";
        runCommand(command, false);
    }

    private static final String[] SHIZUKU_PACKAGES = {
            "moe.shizuku.privileged.api", "moe.shizuku.manager",
    };

    /** getPackageInfo 比 getLaunchIntentForPackage 稳，不受没有 LAUNCHER 入口影响。 */
    private boolean isPackageInstalled(String pkg) {
        try {
            activity.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean isShizukuInstalled() {
        for (String pkg : SHIZUKU_PACKAGES) {
            if (isPackageInstalled(pkg)) return true;
        }
        return false;
    }

    /** 打开 Shizuku 的本体 App，用户在里面把「授权给」设置好再回来。 */
    @JavascriptInterface
    public boolean openShizukuApp() {
        for (String pkg : SHIZUKU_PACKAGES) {
            try {
                Intent launch = activity.getPackageManager().getLaunchIntentForPackage(pkg);
                if (launch == null && isPackageInstalled(pkg)) {
                    // 个别版本没有 LAUNCHER 入口，直接用 ACTION_MAIN 拉起包内主界面。
                    launch = new Intent(Intent.ACTION_MAIN)
                            .setClassName(pkg, "moe.shizuku.privileged.ui.MainActivity");
                }
                if (launch != null) {
                    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(launch);
                    return true;
                }
            } catch (Throwable ignored) {
                // 换下一个候选包名继续试。
            }
        }
        // 真的没装：别默默返回 false 让人干瞪眼，直接把下载页丢出去。
        try {
            Intent web = new Intent(Intent.ACTION_VIEW,
                    Uri.parse("https://shizuku.rikka.app/download/"));
            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(web);
            activity.toastOnUi("没有检测到 Shizuku，已经帮你打开下载页");
        } catch (Throwable ignored) {
            activity.toastOnUi("没有检测到 Shizuku，请先安装");
        }
        return false;
    }

    /** Shizuku 是否已安装、是否正在运行、是否已授权。 */
    @JavascriptInterface
    public String shizukuState() {
        try {
            JSONObject state = new JSONObject();
            state.put("installed", isShizukuInstalled());
            boolean running = false;
            try {
                running = Shizuku.pingBinder();
            } catch (Throwable ignored) {
                running = false;
            }
            state.put("running", running);
            state.put("granted", hasShizukuPermission());
            state.put("uid", running ? Shizuku.getUid() : -1);
            return state.toString();
        } catch (Exception error) {
            return "{\"installed\":false,\"running\":false,\"granted\":false}";
        }
    }

    /** 打开原生音乐播放器（Kotlin + 液态玻璃）。 */
    /** 工作模式进度：true 显示灵动岛，false 收起（音乐播放时自动恢复音乐岛）。 */
    @JavascriptInterface
    public void setIslandWork(final boolean active, final String text) {
        activity.runOnUiThread(() -> {
            try {
                MusicOverlay island = MusicOverlay.get(activity);
                if (active && Store.INSTANCE.getIslandEnabled()) {
                    island.showWork(text == null ? "DeepSleep 工作中…" : text);
                } else {
                    island.hideWork();
                }
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    @JavascriptInterface
    public void openQqBot() {
        try {
            Intent intent = new Intent(activity, com.deepsleep.app.qqofficial.QqOfficialActivity.class);
            activity.startActivity(intent);
        } catch (Throwable error) {
            activity.toastOnUi("QQ 官方机器人面板打不开：" + error.getMessage());
        }
    }

    @JavascriptInterface
    public void openMusicPlayer() {
        try {
            Intent intent = new Intent(activity, MusicActivity.class);
            activity.startActivity(intent);
        } catch (Throwable error) {
            activity.toastOnUi("音乐播放器打不开：" + error.getMessage());
        }
    }

    /* ------------------------ 免费体验（公共接口池） ------------------------ */

    /** 当前额度和设备指纹（只给掩码，够展示就行）。 */
    @JavascriptInterface
    public String freeQuotaState() {
        try {
            return FreeApi.quotaState(activity).toString();
        } catch (Throwable error) {
            return "{\"available\":false}";
        }
    }

    /** 每轮用户提问扣一次；Agent 内部多次请求不再重复扣。 */
    @JavascriptInterface
    public String consumeFreeQuota() {
        try {
            return FreeApi.consumeQuota(activity).toString();
        } catch (Throwable error) {
            return "{\"available\":false,\"ok\":false}";
        }
    }

    @JavascriptInterface
    public String freePoolState() {
        try {
            return FreeApi.poolState(activity).toString();
        } catch (Throwable error) {
            return "{\"count\":0}";
        }
    }

    /**
     * 把主应用的 API 配置共享给原生 QQ 机器人。
     * QQ 面板和主界面是不同 file:// 页面，localStorage 不互通；由主页面在加载/保存配置时
     * 调用这里，原生用 Keystore 存一份，QQ 服务在没单独填 Key 时自动复用。
     */
    @JavascriptInterface
    public void saveSharedAiConfig(String raw) {
        try {
            JSONObject in = new JSONObject(raw == null || raw.isEmpty() ? "{}" : raw);
            JSONObject out = new JSONObject();
            String apiKey = in.optString("apiKey", "").trim();
            String baseUrl = in.optString("baseUrl", "").trim();
            String model = in.optString("model", "").trim();
            String customModel = in.optString("customModel", "").trim();
            out.put("apiKey", apiKey);
            out.put("baseUrl", baseUrl);
            out.put("model", model);
            out.put("customModel", customModel);
            com.deepsleep.app.qqofficial.QqOfficialSecureStore.INSTANCE.put(
                    activity, "main_ai_config", out.toString());
        } catch (Throwable ignored) {
            // 共享失败不影响主应用；QQ 面板仍可单独填写。
        }
    }

    /** 异步逐节点测速，结果回推 free-probe 事件（设置页展示）。 */
    @JavascriptInterface
    public void probeFreePool() {
        httpExecutor.execute(() -> {
            try {
                JSONObject payload = new JSONObject();
                payload.put("type", "free-probe");
                payload.put("results", FreeApi.probePool(activity));
                emit(payload);
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    /** 异步拉取 api_pool.json，结果回推 free-pool 事件。 */
    @JavascriptInterface
    public void refreshFreePool(final String configUrl) {
        httpExecutor.execute(() -> {
            String[] error = new String[]{""};
            int count = FreeApi.refreshPool(activity, configUrl, error);
            try {
                JSONObject payload = new JSONObject();
                payload.put("type", "free-pool");
                payload.put("ok", count >= 0);
                payload.put("count", Math.max(0, count));
                payload.put("error", error[0] == null ? "" : error[0]);
                payload.put("state", FreeApi.poolState(activity));
                emit(payload);
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    /**
     * 免费对话：原生层自己挑节点、自己重试，不受 CORS 限制。
     * 结果通过 free-chat 事件回传（requestId 对齐前端请求）。
     */
    @JavascriptInterface
    public void freeChat(final String requestId, final String messagesJson) {
        final String id = requestId == null ? "" : requestId;
        httpExecutor.execute(() -> {
            JSONObject result;
            try {
                JSONObject request = new JSONObject(messagesJson == null ? "{}" : messagesJson);
                JSONArray messages = request.optJSONArray("messages");
                if (messages == null) messages = new JSONArray();
                String system = request.optString("system", "");
                result = FreeApi.chat(activity, messages, system);
            } catch (Throwable error) {
                result = new JSONObject();
                try {
                    result.put("ok", false);
                    result.put("code", "BAD_REQUEST");
                    result.put("error", error.getMessage() == null ? "请求参数有误" : error.getMessage());
                } catch (Throwable ignored) {
                    // ignore
                }
            }
            try {
                result.put("type", "free-chat");
                result.put("id", id);
                JSONObject quota = FreeApi.quotaState(activity);
                result.put("quota", quota);
                emit(result);
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    /* ---------------------- 公告 / 更新提醒 ---------------------- */

    /** App 内拉公告：后台线程取，取到就回推 notice-items 事件（App 内弹窗用）。 */
    @JavascriptInterface
    public void requestNotices() {
        httpExecutor.execute(() -> {
            try {
                org.json.JSONArray all = NoticeCenter.load(activity);
                org.json.JSONArray fresh = NoticeCenter.takeUnshown(activity, all);
                NoticeCenter.notifyNew(activity, all);
                org.json.JSONObject payload = new org.json.JSONObject();
                payload.put("type", "notice-items");
                payload.put("items", fresh);
                emit(payload);
            } catch (Throwable error) {
                // 没网就不打扰用户，下一轮再说
            }
        });
    }

    /* ---------------------- 语音输入（SpeechRecognizer） ---------------------- */

    private SpeechRecognizer recognizer;
    static final int RECORD_AUDIO_REQUEST = 4802;
    /** 没有内置识别服务时走系统语音面板的 requestCode。 */
    static final int VOICE_INTENT_REQUEST = 4803;
    private volatile boolean pendingVoiceStart = false;

    /**
     * WebView 里没有 Web Speech API，这里用系统 SpeechRecognizer。
     * 没有识别服务（很多国行 ROM 没装 Google 语音）时退化到系统语音输入面板。
     * 结果通过 window.DeepSleepNativeEvent({type:"voice-*"}) 回传。
     */
    @JavascriptInterface
    public boolean startVoiceInput() {
        if (ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED) {
            // 别直接告诉前端「不行」，先申请权限，授权后自动接着录。
            pendingVoiceStart = true;
            emitSimple("voice-info", "permission-request");
            activity.runOnUiThread(() -> activity.requestPermissions(
                    new String[]{Manifest.permission.RECORD_AUDIO}, RECORD_AUDIO_REQUEST));
            return true;
        }
        return startVoiceInternal();
    }

    /** 录音权限回调：授权了就自动继续，不用用户再点一次麦克风。 */
    void onAudioPermissionResult(boolean granted) {
        if (!pendingVoiceStart) return;
        pendingVoiceStart = false;
        if (granted) startVoiceInternal();
        else emitSimple("voice-error", "permission");
    }

    private boolean startVoiceInternal() {
        if (!asrUrl.isEmpty()) return startRecording();
        boolean available;
        try {
            available = SpeechRecognizer.isRecognitionAvailable(activity);
        } catch (Throwable ignored) {
            available = false;
        }
        if (!available) {
            if (startSystemVoicePanel()) {
                emitSimple("voice-info", "system-panel");
                return true;
            }
            emitSimple("voice-error", "unavailable");
            return false;
        }
        voiceMode = VOICE_MODE_SYSTEM;
        activity.runOnUiThread(() -> {
            try {
                if (recognizer != null) {
                    recognizer.destroy();
                    recognizer = null;
                }
                recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle params) {}
                    @Override public void onBeginningOfSpeech() {}
                    @Override public void onRmsChanged(float rmsdB) {}
                    @Override public void onBufferReceived(byte[] buffer) {}
                    @Override public void onEndOfSpeech() {}

                    @Override
                    public void onError(int error) {
                        emitSimple("voice-error", "code:" + error);
                    }

                    @Override
                    public void onResults(Bundle results) {
                        ArrayList<String> list = results == null ? null
                                : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        String text = (list == null || list.isEmpty()) ? "" : list.get(0);
                        if (text == null || text.trim().isEmpty()) emitSimple("voice-error", "empty");
                        else emitSimple("voice-result", text);
                    }

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> list = partialResults == null ? null
                                : partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                        if (list != null && !list.isEmpty()) emitSimple("voice-partial", list.get(0));
                    }

                    @Override
                    public void onEvent(int eventType, Bundle params) {}
                });
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.CHINA.toLanguageTag());
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                recognizer.startListening(intent);
            } catch (Throwable error) {
                emitSimple("voice-error", "start:" + error.getMessage());
            }
        });
        return true;
    }

    /** 没有内置识别服务时，唤起系统语音输入面板（有识别服务就能用）。 */
    private boolean startSystemVoicePanel() {
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.CHINA.toLanguageTag());
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "请说话…");
            activity.startActivityForResult(intent, VOICE_INTENT_REQUEST);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** 系统语音面板的结果回传。 */
    void onVoiceIntentResult(int resultCode, Intent data) {
        ArrayList<String> list = data == null ? null : data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (list == null || list.isEmpty()) {
            emitSimple("voice-error", resultCode == android.app.Activity.RESULT_OK ? "empty" : "cancel");
            return;
        }
        String text = list.get(0);
        if (text == null || text.trim().isEmpty()) emitSimple("voice-error", "empty");
        else emitSimple("voice-result", text);
    }

    @JavascriptInterface
    public void stopVoiceInput() {
        if (voiceMode == VOICE_MODE_RECORD) {
            activity.runOnUiThread(this::stopRecordingAndTranscribe);
            return;
        }
        voiceMode = VOICE_MODE_NONE;
        activity.runOnUiThread(() -> {
            try {
                if (recognizer != null) {
                    recognizer.stopListening();
                    recognizer.destroy();
                    recognizer = null;
                }
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    /* ---------------------- 语音输入：录音 + 在线转写 ---------------------- */

    private static final int VOICE_MODE_NONE = 0;
    private static final int VOICE_MODE_SYSTEM = 1;
    private static final int VOICE_MODE_RECORD = 2;
    private volatile int voiceMode = VOICE_MODE_NONE;
    private android.media.MediaRecorder recorder;
    private java.io.File recordFile;
    /** 在线转写配置，由前端 setVoiceConfig 推进来（Key 只存在本机，不进日志）。 */
    private volatile String asrUrl = "";
    private volatile String asrKey = "";
    private volatile String asrModel = "";

    /** 前端据此决定：能走系统识别就别烦用户填 Key。 */
    @JavascriptInterface
    public boolean hasSystemSpeech() {
        try {
            return SpeechRecognizer.isRecognitionAvailable(activity);
        } catch (Throwable ignored) {
            return false;
        }
    }

    @JavascriptInterface
    public void setVoiceConfig(String url, String key, String model) {
        asrUrl = url == null ? "" : url.trim();
        asrKey = key == null ? "" : key.trim();
        asrModel = model == null ? "" : model.trim();
    }

    /** 录一段音，松手后上传转写。 */
    private boolean startRecording() {
        try {
            if (recorder != null) cleanupRecorder();
            recordFile = new java.io.File(activity.getCacheDir(), "voice-input.m4a");
            if (recordFile.exists()) recordFile.delete();
            recorder = Build.VERSION.SDK_INT >= 31
                    ? new android.media.MediaRecorder(activity)
                    : new android.media.MediaRecorder();
            recorder.setAudioSource(android.media.MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(android.media.MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(android.media.MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioSamplingRate(16000);
            recorder.setAudioEncodingBitRate(32000);
            recorder.setAudioChannels(1);
            recorder.setOutputFile(recordFile.getAbsolutePath());
            recorder.prepare();
            recorder.start();
            voiceMode = VOICE_MODE_RECORD;
            emitSimple("voice-info", "recording");
            return true;
        } catch (Throwable error) {
            cleanupRecorder();
            voiceMode = VOICE_MODE_NONE;
            emitSimple("voice-error", "record:" + describeVoiceError(error));
            return false;
        }
    }

    private void cleanupRecorder() {
        try {
            if (recorder != null) {
                recorder.reset();
                recorder.release();
            }
        } catch (Throwable ignored) {
            // ignore
        } finally {
            recorder = null;
        }
    }

    private void stopRecordingAndTranscribe() {
        final java.io.File file = recordFile;
        try {
            if (recorder != null) recorder.stop();
        } catch (Throwable ignored) {
            // 太短会抛 stop failed，下面按空结果处理
        }
        cleanupRecorder();
        voiceMode = VOICE_MODE_NONE;
        if (file == null || !file.exists() || file.length() < 1500) {
            emitSimple("voice-error", "empty");
            return;
        }
        emitSimple("voice-info", "transcribing");
        httpExecutor.execute(() -> {
            try {
                String text = transcribe(file);
                if (text == null || text.trim().isEmpty()) emitSimple("voice-error", "empty");
                else emitSimple("voice-result", text.trim());
            } catch (Throwable error) {
                emitSimple("voice-error", "asr:" + describeVoiceError(error));
            } finally {
                // 音频用完就删，别在缓存里留隐私
                try { file.delete(); } catch (Throwable ignored) { /* ignore */ }
            }
        });
    }

    /** OpenAI 兼容的 multipart 上传，返回转写文本。 */
    private String transcribe(java.io.File file) throws Exception {
        String boundary = "----DeepSleepVoice" + System.currentTimeMillis();
        java.net.URL url = new java.net.URL(asrUrl);
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(60000);
        conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        if (!asrKey.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + asrKey);

        try (java.io.OutputStream out = conn.getOutputStream()) {
            writeField(out, boundary, "model", asrModel.isEmpty() ? "whisper-1" : asrModel);
            writeField(out, boundary, "language", "zh");
            writeField(out, boundary, "response_format", "json");
            out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Disposition: form-data; name=\"file\"; filename=\"voice.m4a\"\r\n").getBytes(StandardCharsets.UTF_8));
            out.write("Content-Type: audio/m4a\r\n\r\n".getBytes(StandardCharsets.UTF_8));
            try (InputStream in = new java.io.FileInputStream(file)) {
                byte[] buffer = new byte[8192];
                int read;
                while ((read = in.read(buffer)) > 0) out.write(buffer, 0, read);
            }
            out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
            out.flush();
        }

        int code = conn.getResponseCode();
        InputStream stream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        StringBuilder body = new StringBuilder();
        if (stream != null) {
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
            }
        }
        conn.disconnect();
        if (code >= 400) {
            String detail = body.toString();
            if (detail.length() > 180) detail = detail.substring(0, 180);
            throw new IllegalStateException("HTTP " + code + " " + detail);
        }
        return extractJsonString(body.toString(), "text");
    }

    private void writeField(java.io.OutputStream out, String boundary, String name, String value) throws java.io.IOException {
        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Disposition: form-data; name=\"" + name + "\"\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write((value + "\r\n").getBytes(StandardCharsets.UTF_8));
    }

    private String extractJsonString(String json, String key) {
        try {
            JSONObject object = new JSONObject(json);
            return object.optString(key, "");
        } catch (Throwable ignored) {
            return "";
        }
    }

    /** 把异常翻成人话，前端直接显示。 */
    private String describeVoiceError(Throwable error) {
        String message = error == null ? "" : String.valueOf(error.getMessage());
        if (message.isEmpty()) message = error == null ? "unknown" : error.getClass().getSimpleName();
        if (message.toLowerCase(Locale.US).contains("http 401") || message.contains("HTTP 401")) return "key-invalid";
        if (message.contains("HTTP 402") || message.contains("HTTP 403")) return "key-forbidden";
        if (message.contains("HTTP 404")) return "endpoint-404";
        if (message.contains("HTTP 429")) return "rate-limit";
        return message;
    }

    private void emitSimple(String type, String payload) {
        try {
            JSONObject object = new JSONObject();
            object.put("type", type);
            object.put("text", payload == null ? "" : payload);
            emit(object);
        } catch (Exception ignored) {
            // ignore
        }
    }

    /* ---------------------- 语音朗读（TTS） ---------------------- */

    private TextToSpeech tts;
    private boolean ttsReady = false;

    private void ensureTts() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(activity, status -> {
                if (status == TextToSpeech.SUCCESS) {
                    try {
                        int result = tts.setLanguage(Locale.CHINA);
                        ttsReady = result != TextToSpeech.LANG_MISSING_DATA
                                && result != TextToSpeech.LANG_NOT_SUPPORTED;
                    } catch (Throwable ignored) {
                        ttsReady = false;
                    }
                }
            });
        } catch (Throwable ignored) {
            tts = null;
        }
    }

    /** 朗读一段文字；返回 false 表示本机没有可用的 TTS 引擎。 */
    @JavascriptInterface
    public boolean speak(final String text) {
        return speakWith(text, 1f, 1f);
    }

    /**
     * 带音高 / 语速的朗读，用于客户端的四种音色预设。
     * pitch: 0.5–2.0，rate: 0.5–2.0。
     */
    @JavascriptInterface
    public boolean speakWith(final String text, final float pitch, final float rate) {
        if (text == null || text.isEmpty()) return false;
        final float safePitch = Math.max(0.5f, Math.min(2f, pitch <= 0 ? 1f : pitch));
        final float safeRate = Math.max(0.5f, Math.min(2f, rate <= 0 ? 1f : rate));
        activity.runOnUiThread(() -> {
            ensureTts();
            if (tts == null || !ttsReady) return;
            try {
                tts.stop();
                tts.setPitch(safePitch);
                tts.setSpeechRate(safeRate);
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "deepsleep");
            } catch (Throwable ignored) {
                // ignore
            }
        });
        return true;
    }

    @JavascriptInterface
    public void stopSpeaking() {
        activity.runOnUiThread(() -> {
            try {
                if (tts != null) tts.stop();
            } catch (Throwable ignored) {
                // ignore
            }
        });
    }

    /* ---------------------- 应用私目录（工作区） ---------------------- */

    /** 列出 /data/data/<pkg>/files/workspace 下的文件，返回 JSON 字符串。 */
    @JavascriptInterface
    public String listAppFiles() {
        return AppWorkspace.listJson(activity);
    }

    @JavascriptInterface
    public String readAppFile(final String relativePath) {
        return AppWorkspace.read(activity, relativePath);
    }

    /** 工作模式把产物写进私目录；内容是文本，二进制请用 base64 单独处理。 */
    @JavascriptInterface
    public String writeAppFile(final String relativePath, final String content) {
        return AppWorkspace.write(activity, relativePath, content);
    }

    @JavascriptInterface
    public String deleteAppFile(final String relativePath) {
        return AppWorkspace.delete(activity, relativePath);
    }

    /** 导出到「下载/DeepSleep-Workspace」并交给系统文件管理器打开。 */
    @JavascriptInterface
    public void openAppDir() {
        activity.runOnUiThread(() -> {
            try {
                AppWorkspace.openFolder(activity, true);
            } catch (Throwable error) {
                activity.toastOnUi("无法打开目录：" + error.getMessage());
            }
        });
    }

    /** 只导出不打开，用于一键备份工作文件。 */
    @JavascriptInterface
    public void exportAppDir() {
        activity.runOnUiThread(() -> {
            try {
                AppWorkspace.openFolder(activity, true);
                activity.toastOnUi("已导出到 下载/DeepSleep-Workspace");
            } catch (Throwable error) {
                activity.toastOnUi("导出失败：" + error.getMessage());
            }
        });
    }

    @JavascriptInterface
    public String appDirPath() {
        return AppWorkspace.dir(activity).getAbsolutePath();
    }

    /**
     * 打开外部链接 / 唤起其它 App（QQ 加群、加好友等）。
     * mqqapi:// 这类自定义 scheme 在 WebView 里点不动，必须交给系统。
     */
    @JavascriptInterface
    public boolean openExternal(final String url) {
        if (url == null || url.trim().isEmpty()) return false;
        final String target = url.trim();
        activity.runOnUiThread(() -> {
            try {
                android.content.Intent intent = new android.content.Intent(android.content.Intent.ACTION_VIEW,
                        android.net.Uri.parse(target));
                intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (Throwable error) {
                try {
                    // QQ 没装或 scheme 不认：退回网页版 QQ 名片页。
                    String fallback = target;
                    if (target.contains("card_type=group")) {
                        fallback = "https://qun.qq.com/";
                    } else if (target.startsWith("mqqapi://")) {
                        fallback = "https://im.qq.com/";
                    }
                    activity.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,
                            android.net.Uri.parse(fallback))
                            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (Throwable ignored) {
                    activity.toastOnUi("没有找到可以打开该链接的应用");
                }
            }
        });
        return true;
    }

    /* ---------------------------- 系统分享 ---------------------------- */

    /**
     * 拉起系统分享面板（微信、QQ、系统应用都在里面）。
     * 这是「分享对话」真正能打开微信的那条路径；前端在 navigator.share 不可用时调用。
     */
    @JavascriptInterface
    public void shareText(final String text) {
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("text/plain");
                intent.putExtra(Intent.EXTRA_TEXT, text == null ? "" : text);
                intent.putExtra(Intent.EXTRA_SUBJECT, "DeepSleep 对话");
                Intent chooser = Intent.createChooser(intent, "分享到");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(chooser);
            } catch (Throwable error) {
                activity.toastOnUi("分享失败：" + error.getMessage());
            }
        });
    }

    /** 分享一张图片（base64 PNG/JPEG，不带 data: 前缀）。 */
    @JavascriptInterface
    public void shareImage(final String base64Data, final String fileName) {
        activity.runOnUiThread(() -> {
            try {
                byte[] bytes = Base64.decode(base64Data == null ? "" : base64Data, Base64.DEFAULT);
                java.io.File dir = new java.io.File(activity.getCacheDir(), "shared");
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                String safeName = (fileName == null || fileName.isEmpty()) ? "deepsleep.png" : fileName;
                safeName = safeName.replaceAll("[^A-Za-z0-9._\u4e00-\u9fa5-]", "_");
                java.io.File file = new java.io.File(dir, safeName);
                try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                    out.write(bytes);
                }
                android.net.Uri uri = androidx.core.content.FileProvider.getUriForFile(
                        activity, activity.getPackageName() + ".fileprovider", file);
                String mime = safeName.toLowerCase().endsWith(".jpg") ? "image/jpeg" : "image/png";
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType(mime);
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(intent, "分享图片");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                activity.startActivity(chooser);
            } catch (Throwable error) {
                activity.toastOnUi("分享图片失败：" + error.getMessage());
            }
        });
    }

    /** 把生成的媒体文件（base64）存到下载目录，返回保存路径。 */
    @JavascriptInterface
    public String saveToDownloads(final String base64Data, final String fileName, final String mime) {
        try {
            byte[] bytes = Base64.decode(base64Data == null ? "" : base64Data, Base64.DEFAULT);
            String safeName = (fileName == null || fileName.isEmpty()) ? "deepsleep.bin" : fileName;
            safeName = safeName.replaceAll("[^A-Za-z0-9._\u4e00-\u9fa5-]", "_");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(android.provider.MediaStore.MediaColumns.MIME_TYPE,
                        mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                values.put(android.provider.MediaStore.MediaColumns.RELATIVE_PATH,
                        android.os.Environment.DIRECTORY_DOWNLOADS + "/DeepSleep");
                android.net.Uri uri = activity.getContentResolver().insert(
                        android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return "{\"ok\":false,\"error\":\"无法创建下载项\"}";
                try (java.io.OutputStream out = activity.getContentResolver().openOutputStream(uri)) {
                    if (out != null) out.write(bytes);
                }
                return "{\"ok\":true,\"path\":\"Download/DeepSleep/" + safeName + "\"}";
            }
            java.io.File dir = new java.io.File(
                    android.os.Environment.getExternalStoragePublicDirectory(
                            android.os.Environment.DIRECTORY_DOWNLOADS), "DeepSleep");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            java.io.File file = new java.io.File(dir, safeName);
            try (java.io.FileOutputStream out = new java.io.FileOutputStream(file)) {
                out.write(bytes);
            }
            return "{\"ok\":true,\"path\":\"" + file.getAbsolutePath() + "\"}";
        } catch (Throwable error) {
            return "{\"ok\":false,\"error\":\"" + (error.getMessage() == null ? "" : error.getMessage())
                    .replace("\\", "\\\\").replace("\"", "\\\"") + "\"}";
        }
    }

    /**
     * 给 Agent 循环用的命令执行：分别捕获 stdout / stderr，
     * 结果通过 window.DeepSleepNativeEvent({type:"tool-result", id, ...}) 回传给前端。
     */
    @JavascriptInterface
    public void executeToolCall(final String callId, final String command, final boolean preferRoot) {
        executeToolCall(callId, command, preferRoot, COMMAND_TIMEOUT_MS);
    }

    @JavascriptInterface
    public void executeToolCall(final String callId, final String command, final boolean preferRoot,
                                final long requestedTimeoutMs) {
        final long commandTimeoutMs = Math.max(5_000L, Math.min(MAX_COMMAND_TIMEOUT_MS, requestedTimeoutMs));
        if (command == null || command.trim().isEmpty()) {
            emitToolResult(callId, -1, "", "命令为空", 0);
            return;
        }
        executor.execute(() -> {
            long started = System.currentTimeMillis();
            try {
                Process process = null;
                String channel = "";
                StringBuilder notes = new StringBuilder();
                String lastError = "";

                // 权限检查走 binder，一条命令问好几次会白等；开头问一次，后面全用这个值。
                final boolean shizukuOk = hasShizukuPermission();
                final boolean shizukuAlive = shizukuOk || shizukuRunning();
                final String fast = preferredChannel;

                // 上次成功过的是应用自身 shell，就直接用：零 binder、几乎零启动耗时。
                if (process == null && "app".equals(fast) && !preferRoot) {
                    try {
                        process = new ProcessBuilder("/system/bin/sh", "-c", command).start();
                        channel = "app";
                    } catch (Throwable error) {
                        lastError = "应用 shell 启动失败：" + error.getMessage();
                    }
                }
                if (process == null && "root".equals(fast) && rootAvailable) {
                    try {
                        process = new ProcessBuilder("su", "-c", command).start();
                        channel = "root";
                    } catch (Throwable error) {
                        lastError = "su 启动失败：" + error.getMessage();
                    }
                }
                if (process == null && "shizuku".equals(fast) && shizukuOk) {
                    try {
                        process = newShizukuProcess(command);
                        channel = "shizuku";
                    } catch (Throwable error) {
                        lastError = "Shizuku 执行失败：" + error.getMessage();
                    }
                }
                if (process == null && preferRoot && rootAvailable) {
                    try {
                        process = new ProcessBuilder("su", "-c", command).start();
                        channel = "root";
                    } catch (Throwable error) {
                        lastError = "su 启动失败：" + error.getMessage();
                    }
                }
                if (process == null && shizukuOk) {
                    try {
                        process = newShizukuProcess(command);
                        channel = "shizuku";
                    } catch (Throwable error) {
                        lastError = "Shizuku 执行失败：" + error.getMessage();
                    }
                }
                if (process == null && rootAvailable) {
                    try {
                        process = new ProcessBuilder("su", "-c", command).start();
                        channel = "root";
                    } catch (Throwable error) {
                        lastError = "su 启动失败：" + error.getMessage();
                    }
                }
                // 最后一档：应用自身权限的 shell。pm / getprop / ls 这类命令照样能用，
                // 总比直接回一句"未授权"让模型卡住要好。
                // Shizuku 已连接但没授权：主动弹一次授权，并明确告诉模型/用户该点哪里。
                if (process == null && shizukuAlive && !shizukuOk) {
                    activity.runOnUiThread(this::requestShizuku);
                    notes.append("[Shizuku 已运行但没授权，已弹出授权框，请点『允许』；这条命令先用应用权限执行]\n");
                }
                if (process == null) {
                    try {
                        process = new ProcessBuilder("/system/bin/sh", "-c", command).start();
                        channel = "app";
                        if (!rootAvailable && !shizukuOk) {
                            notes.append("[当前只有应用权限：Root / Shizuku 都没授权，系统级命令会失败]\n");
                        }
                        if (!lastError.isEmpty()) notes.append("[").append(lastError).append("]\n");
                    } catch (Throwable error) {
                        emitToolResult(callId, -1, "", "无法启动 shell：" + error.getMessage(), 0);
                        return;
                    }
                }
                final String channelName = channel;
                if (!channelName.isEmpty()) preferredChannel = channelName;
                final Process proc = process;

                final StringBuilder out = new StringBuilder();
                final StringBuilder err = new StringBuilder();
                Thread outReader = new Thread(() -> {
                    try {
                        out.append(readProcess(proc));
                    } catch (Throwable ignored) {
                        // ignore
                    }
                });
                Thread errReader = new Thread(() -> err.append(readProcess(proc.getErrorStream())));
                outReader.start();
                errReader.start();

                activeProcess = proc;
                cancelRequested = false;
                boolean finished = false;
                boolean cancelled = false;
                long deadline = System.currentTimeMillis() + commandTimeoutMs;
                while (true) {
                    if (proc.waitFor(120, TimeUnit.MILLISECONDS)) { finished = true; break; }
                    if (cancelRequested) { cancelled = true; break; }
                    if (System.currentTimeMillis() > deadline) break;
                }
                if (!finished) {
                    try { proc.destroyForcibly(); } catch (Throwable ignored) { /* ignore */ }
                    if (cancelled) err.append("\n[已按用户要求中断]");
                    else err.append("\n[命令执行超时（").append(commandTimeoutMs / 1000)
                            .append(" 秒），已强制结束；如果这条命令是写文件/生成产物，很可能其实已经写完，请用 ls -l / wc -c 验证后再下结论]");
                }
                activeProcess = null;
                outReader.join(800);
                errReader.join(800);
                String stderr = err.toString();
                StringBuilder prefix = new StringBuilder();
                if ("app".equals(channelName)) {
                    prefix.append("[通道：应用权限，未使用 Root/Shizuku]\n");
                } else if (!channelName.isEmpty()) {
                    prefix.append("[通道：").append(channelName).append("]\n");
                }
                emitToolResult(callId, finished ? proc.exitValue() : -1,
                        clipOutput(out.toString()), prefix + stderr, System.currentTimeMillis() - started);
            } catch (Throwable error) {
                emitToolResult(callId, -1, "", error.getMessage() == null ? "命令执行失败" : error.getMessage(),
                        System.currentTimeMillis() - started);
            }
        });
    }

    /** 前端点「停止」：真把正在跑的命令杀掉，而不是只断掉网络请求。 */
    @JavascriptInterface
    public void cancelToolCall() {
        cancelRequested = true;
        Process process = activeProcess;
        if (process != null) {
            try { process.destroyForcibly(); } catch (Throwable ignored) { /* ignore */ }
        }
    }

    /** 给前端一个「能不能直接跑」的快速判定，避免每次工具调用都去问权限。 */
    @JavascriptInterface
    public String executionState() {
        JSONObject state = new JSONObject();
        try {
            boolean shizuku = hasShizukuPermission();
            state.put("root", rootAvailable);
            state.put("shizuku", shizuku);
            state.put("ready", rootAvailable || shizuku);
        } catch (Throwable ignored) {
            // ignore
        }
        return state.toString();
    }

    /** 读取一个文本文件（受 Android 权限限制），供 Agent 的 read_file 工具使用。 */
    @JavascriptInterface
    public void readFileTool(final String callId, final String path) {
        executor.execute(() -> {
            long started = System.currentTimeMillis();
            try {
                java.io.File file = new java.io.File(path);
                if (!file.exists() || !file.isFile()) {
                    emitToolResult(callId, -1, "", "文件不存在：" + path, 0);
                    return;
                }
                if (file.length() > 4 * 1024 * 1024) {
                    emitToolResult(callId, -1, "", "文件超过 4 MB，请用 shell 分段读取（如 head -c 200000 / tail -c 100000）", 0);
                    return;
                }
                java.io.ByteArrayOutputStream buffer = new java.io.ByteArrayOutputStream();
                try (java.io.FileInputStream in = new java.io.FileInputStream(file)) {
                    byte[] chunk = new byte[8192];
                    int read;
                    while ((read = in.read(chunk)) > 0) buffer.write(chunk, 0, read);
                }
                emitToolResult(callId, 0, clipOutput(buffer.toString("UTF-8")), "",
                        System.currentTimeMillis() - started);
            } catch (Throwable error) {
                emitToolResult(callId, -1, "", error.getMessage() == null ? "读取失败" : error.getMessage(),
                        System.currentTimeMillis() - started);
            }
        });
    }

    /* --------------------------- 联网：抓取 / 搜索 --------------------------- */

    /**
     * 通用 HTTP GET。WebView 里直接 fetch 跨域会被 CORS 挡死，
     * 所以「联网检索 / 读网页」统一走原生，结果通过
     * window.DeepSleepNativeEvent({type:"http-result", id, code, body, error}) 回传。
     */
    @JavascriptInterface
    public void httpFetch(final String requestId, final String url) {
        final String target = url == null ? "" : url.trim();
        if (!(target.startsWith("http://") || target.startsWith("https://"))) {
            emitHttpResult(requestId, -1, "", "只支持 http/https 链接");
            return;
        }
        httpExecutor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(target).openConnection();
                connection.setRequestMethod("GET");
                connection.setConnectTimeout(12_000);
                connection.setReadTimeout(20_000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", FETCH_UA);
                connection.setRequestProperty("Accept", "text/html,application/json,text/plain,*/*");
                connection.setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8");
                int code = connection.getResponseCode();
                InputStream stream = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
                StringBuilder builder = new StringBuilder();
                if (stream != null) {
                    String charset = charsetOf(connection.getContentType());
                    try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(stream, charset))) {
                        char[] buffer = new char[8192];
                        int read;
                        while ((read = reader.read(buffer)) > 0) {
                            builder.append(buffer, 0, read);
                            if (builder.length() > MAX_FETCH_CHARS) break;
                        }
                    }
                }
                String body = builder.length() > MAX_FETCH_CHARS
                        ? builder.substring(0, MAX_FETCH_CHARS) : builder.toString();
                emitHttpResult(requestId, code, body, "");
            } catch (Throwable error) {
                emitHttpResult(requestId, -1, "",
                        error.getMessage() == null ? "网络请求失败" : error.getMessage());
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private String charsetOf(String contentType) {
        if (contentType != null) {
            java.util.regex.Matcher matcher =
                    java.util.regex.Pattern.compile("charset=([\\w-]+)", java.util.regex.Pattern.CASE_INSENSITIVE)
                            .matcher(contentType);
            if (matcher.find()) {
                try {
                    return matcher.group(1);
                } catch (Throwable ignored) {
                    // 落到 UTF-8
                }
            }
        }
        return "UTF-8";
    }

    private void emitHttpResult(String requestId, int code, String body, String error) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "http-result");
            payload.put("id", requestId == null ? "" : requestId);
            payload.put("code", code);
            payload.put("body", body == null ? "" : body);
            payload.put("error", error == null ? "" : error);
            emit(payload);
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void emitToolResult(String callId, int code, String stdout, String stderr, long elapsedMs) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "tool-result");
            payload.put("id", callId == null ? "" : callId);
            payload.put("code", code);
            payload.put("stdout", stdout == null ? "" : stdout);
            payload.put("stderr", stderr == null ? "" : stderr);
            payload.put("elapsed", elapsedMs);
            emit(payload);
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private Process newShizukuProcess(String command) throws Exception {
        Method method = shizukuNewProcessMethod;
        if (method == null) {
            method = Shizuku.class.getDeclaredMethod(
                    "newProcess", String[].class, String[].class, String.class);
            method.setAccessible(true);
            shizukuNewProcessMethod = method;
        }
        return (Process) method.invoke(null, new String[]{"sh", "-c", command}, null, null);
    }

    /** Shizuku 诊断信息，设置页用来告诉用户到底卡在哪一步。 */
    @JavascriptInterface
    public String shizukuDiag() {
        JSONObject diag = new JSONObject();
        try {
            diag.put("installed", true);
            boolean ping = false;
            try {
                ping = Shizuku.pingBinder();
            } catch (Throwable ignored) {
                // ignore
            }
            diag.put("running", ping);
            boolean granted = false;
            try {
                granted = ping && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED;
            } catch (Throwable ignored) {
                // ignore
            }
            diag.put("granted", granted);
            try {
                diag.put("uid", ping ? Shizuku.getUid() : -1);
            } catch (Throwable ignored) {
                diag.put("uid", -1);
            }
            try {
                diag.put("version", ping ? Shizuku.getVersion() : "");
            } catch (Throwable ignored) {
                diag.put("version", "");
            }
            try {
                diag.put("preV11", Shizuku.isPreV11());
            } catch (Throwable ignored) {
                diag.put("preV11", false);
            }
        } catch (Throwable error) {
            try {
                diag.put("error", error.getMessage() == null ? "unknown" : error.getMessage());
            } catch (Exception ignored) {
                // ignore
            }
        }
        return diag.toString();
    }

    private void invalidateShizukuCache() {
        shizukuCacheAt = 0L;
    }

    private boolean hasShizukuPermission() {
        long now = System.currentTimeMillis();
        if (shizukuCacheAt > 0 && now - shizukuCacheAt < SHIZUKU_CACHE_MS) return shizukuCacheGranted;
        boolean granted = false;
        try {
            granted = Shizuku.pingBinder() && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED;
        } catch (Throwable ignored) {
            granted = false;
        }
        shizukuCacheGranted = granted;
        shizukuCacheAt = now;
        return granted;
    }

    private boolean shizukuRunning() {
        try {
            return Shizuku.pingBinder();
        } catch (Throwable ignored) {
            return false;
        }
    }

    /**
     * 探测一次「现在到底能用哪条通道、uid 是多少」，结果缓存一分钟。
     * 只跑 `id` 这种毫秒级命令，三条通道全试也远快于让模型自己一条条试。
     */
    private void probeChannel(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && channelProbeAt > 0 && now - channelProbeAt < 60_000L) return;
        String channel = "app";
        int uid = -1;
        if (rootAvailable) {
            Integer suUid = runUid(new String[]{"su", "-c", "id"}, 2_500L);
            if (suUid != null && suUid == 0) {
                channel = "root";
                uid = 0;
            }
        }
        if ("app".equals(channel) && hasShizukuPermission()) {
            try {
                Process process = newShizukuProcess("id");
                String text = readProcess(process);
                process.waitFor(1_500L, TimeUnit.MILLISECONDS);
                int parsed = parseUid(text);
                if (parsed > 0) {
                    channel = "shizuku";
                    uid = parsed;
                }
            } catch (Throwable ignored) {
                // 换下一条通道
            }
        }
        if ("app".equals(channel)) {
            Integer appUid = runUid(new String[]{"/system/bin/sh", "-c", "id"}, 1_200L);
            if (appUid != null) uid = appUid;
        }
        probedChannel = channel;
        probedUid = uid;
        channelProbeAt = System.currentTimeMillis();
        if (!"app".equals(channel)) preferredChannel = channel;
    }

    private Integer runUid(String[] command, long timeoutMs) {
        try {
            Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
            String text = readProcess(process);
            boolean finished = process.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
            if (!finished) {
                try { process.destroyForcibly(); } catch (Throwable ignored) { /* ignore */ }
                return null;
            }
            int uid = parseUid(text);
            return uid >= 0 ? uid : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static int parseUid(String text) {
        if (text == null) return -1;
        java.util.regex.Matcher matcher = java.util.regex.Pattern.compile("uid=(\\d+)").matcher(text);
        if (matcher.find()) {
            try { return Integer.parseInt(matcher.group(1)); } catch (Throwable ignored) { return -1; }
        }
        return -1;
    }

    /** 给前端/Agent 的一张「现在能用什么」的总表，避免模型反复试探或声称没权限。 */
    @JavascriptInterface
    public String capabilityReport() {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("root", rootAvailable);
            out.put("shizuku_running", shizukuRunning());
            out.put("shizuku_granted", hasShizukuPermission());
            out.put("accessibility", ScreenAccessibilityService.isReady());
            out.put("accessibility_enabled", isAccessibilityServiceEnabled());
            out.put("storage", activity.hasAllFilesAccess());
            out.put("sdk", Build.VERSION.SDK_INT);
            if (channelProbeAt == 0L) {
                executor.execute(() -> probeChannel(true));
                out.put("channel", "probing");
                out.put("uid", -1);
            } else {
                out.put("channel", probedChannel);
                out.put("uid", probedUid);
            }
            out.put("shell_ready", rootAvailable || hasShizukuPermission());
        } catch (Throwable ignored) {
            // ignore
        }
        return out.toString();
    }

    @JavascriptInterface
    public void reprobeChannel() {
        executor.execute(() -> probeChannel(true));
    }

    private void detectRoot() {
        boolean available = false;
        try {
            Process process = new ProcessBuilder("su", "-c", "id")
                    .redirectErrorStream(true)
                    .start();
            String output = readProcess(process);
            boolean finished = process.waitFor(6, TimeUnit.SECONDS);
            available = finished && process.exitValue() == 0 && output.contains("uid=0");
            if (!finished) process.destroy();
        } catch (Throwable ignored) {
            available = false;
        }
        rootAvailable = available;
        invalidateShizukuCache();
        probeChannel(true);
        emitStatus("root-check");
    }

    /** 单条工具输出截断，前端还会再按模型上下文截一次；这里只防内存爆掉。 */
    private static String clipOutput(String text) {
        if (text == null) return "";
        if (text.length() <= MAX_TOOL_OUTPUT_CHARS) return text;
        return text.substring(0, MAX_TOOL_OUTPUT_CHARS)
                + "\n[... 输出过长已截断，共 " + text.length() + " 字符 ...]";
    }

    private String readProcess(InputStream input) {
        StringBuilder output = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(input))) {
            String line;
            while ((line = reader.readLine()) != null) {
                output.append(line).append('\n');
                if (output.length() > 20000) {
                    output.append("[输出截断]");
                    break;
                }
            }
        } catch (Throwable ignored) {
            // ignore
        }
        return output.toString();
    }

    private String readProcess(Process process) throws Exception {
        StringBuilder output = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(process.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                output.append(line).append('\n');
                if (output.length() > 20000) {
                    output.append("[输出截断]");
                    break;
                }
            }
        }
        return output.toString();
    }

    private void emitStatus(String type) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", type);
            payload.put("root", rootAvailable);
            payload.put("shizuku", hasShizukuPermission());
            payload.put("storage", activity.hasAllFilesAccess());
            emit(payload);
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void emitCommandResult(String command, int code, String output) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", "command-result");
            payload.put("command", command);
            payload.put("code", code);
            payload.put("output", output == null ? "" : output);
            emit(payload);
        } catch (Exception ignored) {
            // ignore
        }
    }

    private void emit(JSONObject payload) {
        final String script = "window.DeepSleepNativeEvent && window.DeepSleepNativeEvent("
                + JSONObject.quote(payload.toString()) + ");";
        webView.post(() -> webView.evaluateJavascript(script, null));
    }

    public void destroy() {
        try {
            Shizuku.removeRequestPermissionResultListener(shizukuListener);
        } catch (Throwable ignored) {
            // ignore
        }
        executor.shutdownNow();
        httpExecutor.shutdownNow();
    }
}
