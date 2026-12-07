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

    public static String inputText(String text) {
        ScreenAccessibilityService service = instance;
        if (service == null) return notReadyJson("input");
        if (text == null) return errorJson("input", "缺少要输入的文字");
        String result = service.onMain(() -> service.doInputText(text), TREE_TIMEOUT_MS);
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
            AccessibilityNodeInfo root = getRootInActiveWindow();
            DisplayMetrics metrics = getResources().getDisplayMetrics();
            JSONObject screen = new JSONObject();
            screen.put("width", metrics.widthPixels);
            screen.put("height", metrics.heightPixels);
            out.put("screen", screen);
            if (root == null) {
                out.put("ok", false);
                out.put("error", "当前没有可读取的窗口（可能正在播放全屏视频或界面刚切换）");
                return out.toString();
            }
            CharSequence pkg = root.getPackageName();
            out.put("ok", true);
            out.put("package", pkg == null ? "" : pkg.toString());

            List<AccessibilityNodeInfo> all = new ArrayList<>();
            collect(root, all, 0);

            JSONArray nodes = new JSONArray();
            AccessibilityNodeInfo focused = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
            int emitted = 0;
            for (AccessibilityNodeInfo node : all) {
                if (emitted >= MAX_NODES) break;
                JSONObject item = describe(node, focused);
                if (item == null) continue;
                nodes.put(item);
                emitted += 1;
            }
            out.put("nodes", nodes);
            out.put("node_count", emitted);
            out.put("truncated", all.size() > emitted);
            out.put("hint", "坐标是屏幕坐标，可直接用 tap 点按 x/y；有文字的直接用 tap_text 更稳。");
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

    private void collect(AccessibilityNodeInfo node, List<AccessibilityNodeInfo> out, int depth) {
        if (node == null || out.size() > 2000) return;
        out.add(node);
        int count = node.getChildCount();
        for (int i = 0; i < count; i += 1) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) collect(child, out, depth + 1);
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
        List<AccessibilityNodeInfo> all = new ArrayList<>();
        collect(root, all, 0);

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
            return errorJson("tap_text", "界面上没找到「" + wanted + "」，先 dump 一次看看现在是什么界面");
        }
        if (matches.size() < occurrence) {
            return errorJson("tap_text", "只找到 " + matches.size() + " 个「" + wanted + "」，没有第 " + occurrence + " 个");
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
        } catch (Exception ignored) {
            // ignore
        }
        return out.toString();
    }

    private String doInputText(String text) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return errorJson("input", "当前没有可操作的窗口");
        AccessibilityNodeInfo target = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT);
        if (target == null || !target.isEditable()) {
            List<AccessibilityNodeInfo> all = new ArrayList<>();
            collect(root, all, 0);
            for (AccessibilityNodeInfo node : all) {
                if (node.isEditable()) {
                    node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
                    target = node;
                    break;
                }
            }
        }
        if (target == null) return errorJson("input", "界面上没有找到输入框，先用 tap_text / tap 点一下输入框再输入");
        Bundle args = new Bundle();
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        boolean ok = target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        if (!ok) {
            // 有些输入法控件不认 SET_TEXT，退回「聚焦 + 粘贴」。
            target.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            android.content.ClipboardManager clipboard =
                    (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (clipboard != null) {
                clipboard.setPrimaryClip(android.content.ClipData.newPlainText("deepsleep", text));
                ok = target.performAction(AccessibilityNodeInfo.ACTION_PASTE);
            }
        }
        if (!ok) return errorJson("input", "输入失败：输入框不接受直接写入，请手动输入或用 shell 的 input text");
        return okJson("input", "已输入 " + text.length() + " 个字符");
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
