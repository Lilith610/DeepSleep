package com.deepsleep.app;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 无障碍服务：给 AI 提供「读屏 + 操作手机」的能力。
 *
 * 用户必须在「系统设置 → 无障碍」里手动开一次，App 只负责跳过去那一页；
 * 不开的时候所有调用都返回 ready=false，绝不假装成功。
 *
 * 能做的事：
 * - dumpJson()：把当前界面节点（文字/描述/坐标/可点击/可输入）整理成 JSON；
 * - tapText / tapXY / longPress / swipe / inputText / globalKey。
 */
public class ScreenAccessibilityService extends AccessibilityService {
    private static volatile ScreenAccessibilityService instance;
    /** 单次读屏最多回传的节点数，再多对模型没意义还烧 token。 */
    private static final int MAX_NODES = 220;
    private static final int MAX_LABEL_CHARS = 160;
    private static final long TREE_TIMEOUT_MS = 5_000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    @Override
    public void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
    }

    @Override
    public boolean onUnbind(android.content.Intent intent) {
        if (instance == this) instance = null;
        return super.onUnbind(intent);
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public void onInterrupt() {
        // 不需要处理：我们只做按需查询，不监听事件。
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        // 只在被调用时读屏，不做常驻监听，省电也省隐私。
    }

    public static boolean isReady() {
        return instance != null;
    }

    /* ------------------------------ 公共 API（静态，供 DeviceBridge 调用） ------------------------------ */

    public static String statusJson() {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("ready", isReady());
            out.put("sdk", Build.VERSION.SDK_INT);
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    public static String dumpJson() {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("dump");
        String result = service.onMain(service::buildDump, TREE_TIMEOUT_MS);
        return result != null ? result : errorJson("dump", "读取界面超时，目标界面可能正在加载");
    }

    public static String tapText(String text, int occurrence) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("tap_text");
        if (text == null || text.isEmpty()) return errorJson("tap_text", "缺少要点击的文字");
        String result = service.onMain(() -> service.doTapText(text, Math.max(1, occurrence)), TREE_TIMEOUT_MS);
        sleep(320);
        return result != null ? result : errorJson("tap_text", "点击超时，界面可能刚切换，重新 dump 一次再试");
    }

    public static String tapXY(int x, int y) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("tap");
        Boolean ok = service.onMain(() -> service.dispatchTap(x, y, 60L), 2_000L);
        if (ok == null || !ok) return errorJson("tap", "手势派发失败（无障碍服务可能刚被关闭）");
        sleep(180);
        return okJson("tap", "已点击 (" + x + ", " + y + ")");
    }

    public static String longPress(int x, int y, int ms) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("long_press");
        long duration = Math.max(350L, Math.min(3_000L, ms));
        Boolean ok = service.onMain(() -> service.dispatchTap(x, y, duration), 2_000L);
        if (ok == null || !ok) return errorJson("long_press", "手势派发失败");
        sleep(duration + 120);
        return okJson("long_press", "已长按 (" + x + ", " + y + ") " + duration + "ms");
    }

    public static String swipe(int x1, int y1, int x2, int y2, int ms) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("swipe");
        long duration = Math.max(80L, Math.min(3_000L, ms));
        Boolean ok = service.onMain(() -> service.dispatchSwipe(x1, y1, x2, y2, duration), 2_000L);
        if (ok == null || !ok) return errorJson("swipe", "手势派发失败");
        sleep(duration + 150);
        return okJson("swipe", "已滑动 (" + x1 + ", " + y1 + ") → (" + x2 + ", " + y2 + ")");
    }

    public static String inputText(String text, String target) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("input");
        if (text == null) return errorJson("input", "缺少要输入的文字");
        String result = service.onMain(() -> service.doInputText(text, target), TREE_TIMEOUT_MS);
        return result != null ? result : errorJson("input", "输入失败：没有找到可输入的位置，请先点一下输入框");
    }

    public static String globalKey(String name) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("key");
        int action = -1;
        String key = name == null ? "" : name.trim().toLowerCase();
        if (key.equals("back") || key.equals("返回")) {
            action = GLOBAL_ACTION_BACK;
        } else if (key.equals("home") || key.equals("桌面")) {
            action = GLOBAL_ACTION_HOME;
        } else if (key.equals("recents") || key.equals("recent") || key.equals("多任务")) {
            action = GLOBAL_ACTION_RECENTS;
        } else if (key.equals("notifications") || key.equals("notification") || key.equals("通知栏")) {
            action = GLOBAL_ACTION_NOTIFICATIONS;
        } else if (key.equals("quicksettings") || key.equals("settings") || key.equals("快捷设置")) {
            action = GLOBAL_ACTION_QUICK_SETTINGS;
        }
        if (action == -1) return errorJson("key", "只支持 back / home / recents / notifications / quicksettings");
        final int resolved = action;
        Boolean ok = service.onMain(() -> service.performGlobalAction(resolved), 2_000L);
        if (ok == null || !ok) return errorJson("key", "按键派发失败");
        sleep(200);
        return okJson("key", "已按下 " + key);
    }

    /* ------------------------------ 主线程调度 ------------------------------ */

    private <T> T onMain(Callable<T> task, long timeoutMs) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            try {
                return task.call();
            } catch (Exception error) {
                return null;
            }
        }
        final CountDownLatch latch = new CountDownLatch(1);
        final AtomicReference<T> ref = new AtomicReference<>();
        mainHandler.post(() -> {
            try {
                ref.set(task.call());
            } catch (Exception ignored) {
                // ignore
            } finally {
                latch.countDown();
            }
        });
        try {
            if (!latch.await(timeoutMs, TimeUnit.MILLISECONDS)) return null;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            return null;
        }
        return ref.get();
    }

    /* ------------------------------ 读屏 ------------------------------ */

    private String buildDump() {
        JSONObject out = new JSONObject();
        try {
            DisplayMetrics metrics = getResources().getDisplayMetrics();
            Rect screen = new Rect(0, 0, metrics.widthPixels, metrics.heightPixels);
            JSONObject screenJson = new JSONObject();
            screenJson.put("width", metrics.widthPixels);
            screenJson.put("height", metrics.heightPixels);
            out.put("screen", screenJson);

            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                out.put("ok", false);
                out.put("error", "当前没有可读取的窗口（可能正在播放全屏视频或界面刚切换）");
                return out.toString();
            }
            CharSequence pkgChar = root.getPackageName();
            String pkg = pkgChar == null ? "" : pkgChar.toString();
            out.put("ok", true);
            out.put("package", pkg);
            String appName = appLabel(pkg);
            if (!appName.isEmpty()) out.put("app", appName);

            List<AccessibilityNodeInfo> all = new ArrayList<>();
            collect(root, all, 0, pkg, screen, true);
            if (all.size() < 3) {
                // 极少数界面所有节点都自报不可见（刚切窗、正在动画），放宽成只看坐标是否在屏幕内。
                all.clear();
                collect(root, all, 0, pkg, screen, false);
            }

            AccessibilityNodeInfo focused = null;
            try {
                focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            } catch (Exception ignored) {
                // ignore
            }

            JSONArray nodes = new JSONArray();
            JSONArray inputs = new JSONArray();
            java.util.HashSet<String> seen = new java.util.HashSet<>();
            int emitted = 0;
            int fieldIndex = 0;
            for (AccessibilityNodeInfo node : all) {
                if (emitted >= MAX_NODES) break;
                JSONObject item = describe(node, focused);
                if (item == null) continue;
                // Compose/WebView 里同一段文字常被父子节点各报一次，按「文字+位置」去重。
                String key = item.optString("text") + "|" + item.optString("bounds") + "|" + item.optString("class");
                if (!seen.add(key)) continue;
                nodes.put(item);
                emitted += 1;
                if (item.optBoolean("editable", false)) {
                    JSONObject field = new JSONObject();
                    field.put("index", fieldIndex);
                    field.put("hint", item.optString("hint"));
                    field.put("text", item.optString("text"));
                    field.put("bounds", item.optString("bounds"));
                    field.put("x", item.optInt("x"));
                    field.put("y", item.optInt("y"));
                    if (item.has("id")) field.put("id", item.optString("id"));
                    if (item.optBoolean("focused", false)) field.put("focused", true);
                    inputs.put(field);
                    fieldIndex += 1;
                }
            }
            out.put("nodes", nodes);
            out.put("node_count", emitted);
            out.put("inputs", inputs);
            out.put("truncated", all.size() > emitted);
            out.put("hint", "只返回当前屏幕上真正可见的节点（没打开的抽屉、后台窗口不会出现）。"
                    + "坐标是屏幕坐标，点带文字的控件优先用 screen_click 的 text；"
                    + "要输入文字时看 inputs，有多个输入框就传 target 指名，或先点一下目标框。");
        } catch (Exception error) {
            try {
                out.put("ok", false);
                out.put("error", "读屏失败：" + error.getMessage());
            } catch (Exception ignored) {
                // ignore
            }
        }
        return out.toString();
    }

    /**
     * 广度收集节点。visibleOnly=true 时整棵不可见子树直接跳过——
     * 之前会读到没打开的侧边抽屉里的会话列表，就是因为它虽然不在屏上但节点还挂在树上。
     */
    private void collect(AccessibilityNodeInfo node, List<AccessibilityNodeInfo> out, int depth,
                         String pkg, Rect screen, boolean visibleOnly) {
        if (node == null || depth > 60 || out.size() > 4000) return;
        Rect bounds = new Rect();
        if (!boundsOf(node, screen, bounds)) return;
        if (visibleOnly && !isNodeVisible(node)) return;
        CharSequence nodePkg = node.getPackageName();
        if (pkg != null && !pkg.isEmpty() && nodePkg != null && !pkg.contentEquals(nodePkg)) return;
        out.add(node);
        int count = node.getChildCount();
        for (int i = 0; i < count; i += 1) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) collect(child, out, depth + 1, pkg, screen, visibleOnly);
        }
    }

    private boolean isNodeVisible(AccessibilityNodeInfo node) {
        try {
            return node.isVisibleToUser();
        } catch (Exception error) {
            return true;
        }
    }

    /** 节点在屏幕上的范围；完全在屏外（还没展开的抽屉、被顶走的旧窗口）就当不存在。 */
    private boolean boundsOf(AccessibilityNodeInfo node, Rect screen, Rect out) {
        try {
            node.getBoundsInScreen(out);
            if (out.width() <= 0 || out.height() <= 0) return false;
            Rect visible = new Rect(out);
            return visible.intersect(screen);
        } catch (Exception error) {
            return false;
        }
    }

    private String appLabel(String pkg) {
        if (pkg == null || pkg.isEmpty()) return "";
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
        } catch (Exception error) {
            return "";
        }
    }

    /** 只保留「有信息量」的节点，避免几百个空容器把模型上下文塞满。 */
    private JSONObject describe(AccessibilityNodeInfo node, AccessibilityNodeInfo focused) {
        String text = str(node.getText());
        String desc = str(node.getContentDescription());
        String hint = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? str(node.getHintText()) : "";
        boolean editable = node.isEditable();
        boolean clickable = node.isClickable();
        boolean scrollable = node.isScrollable();
        boolean checked = node.isCheckable() || node.isChecked();
        String viewId = str(node.getViewIdResourceName());
        if (text.isEmpty() && desc.isEmpty() && hint.isEmpty() && !editable && !clickable && !scrollable) {
            return null;
        }
        Rect bounds = new Rect();
        node.getBoundsInScreen(bounds);
        if (bounds.width() <= 0 || bounds.height() <= 0) return null;
        JSONObject item = new JSONObject();
        try {
            String label = !text.isEmpty() ? text : (!desc.isEmpty() ? desc : hint);
            item.put("text", label);
            if (!desc.isEmpty() && !desc.equals(text)) item.put("desc", desc);
            if (!hint.isEmpty()) item.put("hint", hint);
            item.put("class", shortClass(str(node.getClassName())));
            if (!viewId.isEmpty()) item.put("id", viewId);
            item.put("bounds", bounds.left + "," + bounds.top + "," + bounds.right + "," + bounds.bottom);
            item.put("x", (bounds.left + bounds.right) / 2);
            item.put("y", (bounds.top + bounds.bottom) / 2);
            item.put("clickable", clickable);
            if (editable) item.put("editable", true);
            if (fieldContainsFocus(node) || (focused != null && node.equals(focused))) item.put("focused", true);
            if (scrollable) item.put("scrollable", true);
            if (checked) item.put("checked", node.isChecked());
            if (!node.isEnabled()) item.put("enabled", false);
            if (node.isSelected()) item.put("selected", true);
        } catch (Exception ignored) {
            return null;
        }
        return item;
    }

    private boolean fieldContainsFocus(AccessibilityNodeInfo node) {
        try {
            return node.isFocused();
        } catch (Exception error) {
            return false;
        }
    }

    /* ------------------------------ 操作 ------------------------------ */

    private String doTapText(String wanted, int occurrence) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return errorJson("tap_text", "当前没有可操作的窗口");
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        Rect screen = new Rect(0, 0, metrics.widthPixels, metrics.heightPixels);
        String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        collect(root, all, 0, pkg, screen, true);
        if (all.size() < 3) {
            all.clear();
            collect(root, all, 0, pkg, screen, false);
        }

        List<AccessibilityNodeInfo> exact = new ArrayList<>();
        List<AccessibilityNodeInfo> loose = new ArrayList<>();
        for (AccessibilityNodeInfo node : all) {
            String label = labelOf(node);
            if (label.isEmpty()) continue;
            if (label.equalsIgnoreCase(wanted)) exact.add(node);
            else if (label.contains(wanted)) loose.add(node);
        }
        List<AccessibilityNodeInfo> matches = exact.size() >= occurrence ? exact : (loose.isEmpty() ? exact : loose);
        if (matches.isEmpty()) {
            return errorJson("tap_text", "当前屏幕上没找到「" + wanted + "」，先 screen_read 一次看看现在是什么界面");
        }
        if (matches.size() < occurrence) {
            return errorJson("tap_text", "屏幕上只有 " + matches.size() + " 个「" + wanted + "」，没有第 " + occurrence + " 个");
        }
        AccessibilityNodeInfo target = matches.get(occurrence - 1);

        Rect bounds = new Rect();
        target.getBoundsInScreen(bounds);
        String method = "accessibility";
        boolean clicked = false;
        AccessibilityNodeInfo clickable = target;
        for (int i = 0; i < 6 && clickable != null; i += 1) {
            if (clickable.isClickable() && clickable.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
                clicked = true;
                break;
            }
            clickable = clickable.getParent();
        }
        if (!clicked) {
            int x = (bounds.left + bounds.right) / 2;
            int y = (bounds.top + bounds.bottom) / 2;
            if (x <= 0 && y <= 0) return errorJson("tap_text", "「" + wanted + "」没有可用坐标");
            Boolean ok = dispatchTap(x, y, 60L);
            if (ok == null || !ok) return errorJson("tap_text", "找到了「" + wanted + "」但点击失败");
            method = "gesture";
        }
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("action", "tap_text");
            out.put("target", wanted);
            out.put("occurrence", occurrence);
            out.put("method", method);
            out.put("matched", matches.size());
            out.put("at", (bounds.left + bounds.right) / 2 + "," + (bounds.top + bounds.bottom) / 2);
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    private String doInputText(String text, String targetArg) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return errorJson("input", "当前没有可操作的窗口");
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        Rect screen = new Rect(0, 0, metrics.widthPixels, metrics.heightPixels);
        String pkg = root.getPackageName() == null ? "" : root.getPackageName().toString();
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        collect(root, all, 0, pkg, screen, true);
        if (all.size() < 3) {
            all.clear();
            collect(root, all, 0, pkg, screen, false);
        }

        List<AccessibilityNodeInfo> fields = new ArrayList<>();
        for (AccessibilityNodeInfo node : all) {
            try {
                if (node.isEditable()) fields.add(node);
            } catch (Exception ignored) {
                // ignore
            }
        }
        if (fields.isEmpty()) {
            return errorJson("input", "当前屏幕上看不到输入框：先 screen_click 点一下要输入的框，再调 screen_input");
        }

        String target = targetArg == null ? "" : targetArg.trim();
        AccessibilityNodeInfo picked = null;
        if (!target.isEmpty()) {
            picked = pickFieldByTarget(fields, target);
            if (picked == null) {
                return errorJson("input", "屏幕上没找到和「" + target + "」对得上的输入框。现有输入框："
                        + fieldSummary(fields) + "。换个 target（用 hint / id 里的词），或者先点一下目标输入框");
            }
        }
        if (picked == null) picked = pickField(fields, screen);

        String via = "set_text";
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        boolean ok = picked.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        if (!ok) {
            // 有些输入框要先真的被点一下才肯收文字。
            Rect bounds = new Rect();
            picked.getBoundsInScreen(bounds);
            dispatchTap((bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2, 60L);
            sleep(240);
            AccessibilityNodeInfo again = null;
            AccessibilityNodeInfo latest = getRootInActiveWindow();
            if (latest != null) {
                try {
                    again = latest.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
                } catch (Exception ignored) {
                    // ignore
                }
            }
            AccessibilityNodeInfo targetNode = (again != null && again.isEditable()) ? again : picked;
            ok = targetNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
            via = "tap+set_text";
        }
        if (!ok) {
            // 有些控件不认 SET_TEXT，退回「聚焦 + 粘贴」。
            picked.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            android.content.ClipboardManager clipboard =
                    (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard != null) {
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("deepsleep", text));
                ok = picked.performAction(AccessibilityNodeInfo.ACTION_PASTE);
                via = "paste";
            }
        }
        if (!ok) return errorJson("input", "输入失败：输入框不接受写入，请手动输入或用 shell 的 input text");

        JSONObject out = new JSONObject();
        Rect bounds = new Rect();
        picked.getBoundsInScreen(bounds);
        try {
            out.put("ok", true);
            out.put("action", "input");
            out.put("chars", text.length());
            out.put("via", via);
            out.put("field_hint", Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? str(picked.getHintText()) : "");
            String id = str(picked.getViewIdResourceName());
            if (!id.isEmpty()) out.put("field_id", id);
            out.put("field_at", (bounds.left + bounds.right) / 2 + "," + (bounds.top + bounds.bottom) / 2);
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    /** 按 hint / 描述 / id / 附近文字挑输入框。 */
    private AccessibilityNodeInfo pickFieldByTarget(List<AccessibilityNodeInfo> fields, String target) {
        String needle = target.toLowerCase();
        AccessibilityNodeInfo best = null;
        int bestScore = 0;
        for (AccessibilityNodeInfo node : fields) {
            int score = 0;
            String own = (str(node.getText()) + " " + str(node.getContentDescription()) + " "
                    + (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? str(node.getHintText()) : "") + " "
                    + str(node.getViewIdResourceName())).toLowerCase();
            if (own.contains(needle)) score += 100;
            AccessibilityNodeInfo parent = node.getParent();
            for (int i = 0; i < 3 && parent != null; i += 1) {
                String around = (labelOf(parent) + " " + str(parent.getViewIdResourceName())).toLowerCase();
                if (around.contains(needle)) {
                    score += 45;
                    break;
                }
                parent = parent.getParent();
            }
            if (score > bestScore) {
                bestScore = score;
                best = node;
            }
        }
        return best;
    }

    /**
     * 没指定 target 时怎么选：默认挑「像聊天框」的那个。
     * 搜索框会被压分，屏幕下半部分的、更宽的、带「发消息/说点什么」提示的会加分，已聚焦的优先。
     */
    private AccessibilityNodeInfo pickField(List<AccessibilityNodeInfo> fields, Rect screen) {
        AccessibilityNodeInfo best = null;
        int bestScore = Integer.MIN_VALUE;
        for (AccessibilityNodeInfo node : fields) {
            Rect bounds = new Rect();
            node.getBoundsInScreen(bounds);
            int score = fieldScore(node, screen, bounds);
            if (score > bestScore) {
                bestScore = score;
                best = node;
            }
        }
        return best;
    }

    private int fieldScore(AccessibilityNodeInfo node, Rect screen, Rect bounds) {
        String haystack = (str(node.getText()) + " " + str(node.getContentDescription()) + " "
                + (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? str(node.getHintText()) : "") + " "
                + str(node.getViewIdResourceName())).toLowerCase();
        int score = 0;
        if (haystack.contains("搜索") || haystack.contains("search") || haystack.contains("查找")) {
            score -= 45;
        } else {
            score += 20;
        }
        try {
            if (node.isFocused()) score += 25;
        } catch (Exception ignored) {
            // ignore
        }
        if (bounds.top > screen.height() * 55 / 100) score += 25;
        score += Math.min(20, bounds.width() * 20 / Math.max(1, screen.width()));
        if (haystack.contains("发消息") || haystack.contains("说点什么") || haystack.contains("输入")
                || haystack.contains("聊天")) {
            score += 15;
        }
        return score;
    }

    private String fieldSummary(List<AccessibilityNodeInfo> fields) {
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < fields.size() && i < 6; i += 1) {
            AccessibilityNodeInfo node = fields.get(i);
            String label = labelOf(node);
            if (label.isEmpty()) {
                Rect bounds = new Rect();
                node.getBoundsInScreen(bounds);
                label = "(" + ((bounds.left + bounds.right) / 2) + "," + ((bounds.top + bounds.bottom) / 2) + ")";
            }
            if (i > 0) builder.append("；");
            builder.append("#").append(i).append(" 《").append(label).append("》");
        }
        return builder.toString();
    }

    private boolean dispatchTap(int x, int y, long durationMs) {
        Path path = new Path();
        path.moveTo(x, y);
        return dispatchPath(path, durationMs);
    }

    private boolean dispatchSwipe(int x1, int y1, int x2, int y2, long durationMs) {
        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        return dispatchPath(path, durationMs);
    }

    private boolean dispatchPath(Path path, long durationMs) {
        try {
            GestureDescription.StrokeDescription stroke =
                    new GestureDescription.StrokeDescription(path, 0, Math.max(1L, durationMs));
            GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
            return dispatchGesture(gesture, null, null);
        } catch (Exception error) {
            return false;
        }
    }

    /* ------------------------------ 小工具 ------------------------------ */

    private static String labelOf(AccessibilityNodeInfo node) {
        String text = str(node.getText());
        if (!text.isEmpty()) return text;
        String desc = str(node.getContentDescription());
        if (!desc.isEmpty()) return desc;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) return str(node.getHintText());
        return "";
    }

    private static String str(CharSequence value) {
        if (value == null) return "";
        String text = value.toString().trim().replaceAll("\\s+", " ");
        if (text.length() > MAX_LABEL_CHARS) text = text.substring(0, MAX_LABEL_CHARS) + "…";
        return text;
    }

    private static String shortClass(String name) {
        int dot = name.lastIndexOf('.');
        return dot >= 0 ? name.substring(dot + 1) : name;
    }

    private static void sleep(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    private static String okJson(String action, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("action", action);
            out.put("message", message);
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    private static String errorJson(String action, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("action", action);
            out.put("error", message);
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    private static String notReadyJson(String action) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("action", action);
            out.put("ready", false);
            out.put("error", "无障碍服务没开启：去「设置 → 设备能力 → 无障碍（AI 操控手机）」点一下，"
                    + "在系统页面里找到 DeepSleep 打开开关");
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    /** 给外部（设置页按钮）用的一句话状态。 */
    public static String readyText() {
        return isReady() ? "无障碍服务已开启" : "无障碍服务未开启";
    }

    public static String packageOfActiveWindow() {
        ScreenAccessibilityService service = instance;
        if (service == null) return "";
        String pkg = service.onMain(() -> {
            AccessibilityNodeInfo root = service.getRootInActiveWindow();
            CharSequence name = root == null ? null : root.getPackageName();
            return name == null ? "" : name.toString();
        }, 1_500L);
        return pkg == null ? "" : pkg;
    }
}
