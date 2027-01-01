package com.deepsleep.app;

import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.OvershootInterpolator;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import com.deepsleep.app.core.Store;
import com.deepsleep.app.qqofficial.QqOfficialBridge;
import com.deepsleep.app.qqofficial.QqOfficialConfig;

import org.json.JSONObject;

import java.io.File;

/**
 * 机器人悬浮球前台服务。
 *
 * 负责三件事：
 * 1) 常驻的 56dp 圆形悬浮球（机器人头像），长按/拖动后可吸附到屏幕边缘；
 * 2) 点击后播放 300ms 的 Overshoot 放大回弹，并弹出圆角半透明管理面板；
 * 3) 管理面板直接复用 assets/qqofficial 的 QQ 机器人页面，注入 QqOfficialBridge。
 *
 * 和 MusicOverlay 完全独立：不共用窗口、不读写 island 开关，关闭时把本服务的所有 window 移除。
 */
public class BotFloatingService extends Service {
    private static final String TAG = "BotFloat";
    private static final String CHANNEL_ID = "deepsleep_botfloat";
    private static final int NOTIF_ID = 5210;
    private static final String ACTION_STOP = "com.deepsleep.app.botfloat.STOP";
    private static final String QQ_BRIDGE_NAME = "DeepSleepQqOfficial";
    private static final String QQ_URL = "file:///android_asset/qqofficial/floating.html";
    private static final int BALL_WINDOW_DP = 64;
    private static final int BALL_VIEW_DP = 56;
    private static final int CLOSE_ROW_DP = 34;
    private static final int LONG_PRESS_MS = 340;
    private static final int PANEL_MAX_WIDTH_PORTRAIT_DP = 460;
    private static final int PANEL_MAX_WIDTH_LANDSCAPE_DP = 930;
    private static final int PANEL_MAX_HEIGHT_PORTRAIT_DP = 780;
    private static final int PANEL_MAX_HEIGHT_LANDSCAPE_DP = 500;

    private static volatile BotFloatingService instance;
    private static volatile boolean running = false;

    /** 悬浮页面打开完整面板前，先把悬浮窗收起，避免盖在 Activity 上。 */
    public static void hidePanelForBridge() {
        BotFloatingService s = instance;
        if (s == null) return;
        try {
            s.main.post(s::hidePanel);
        } catch (Throwable ignored) {
            // 服务可能正在销毁
        }
    }

    public static void start(Context context) {
        try {
            Context ctx = context.getApplicationContext();
            ContextCompat.startForegroundService(ctx, new Intent(ctx, BotFloatingService.class));
        } catch (Throwable t) {
            Log.w(TAG, "start BotFloatingService failed", t);
        }
    }

    public static void stop(Context context) {
        try {
            Context ctx = context.getApplicationContext();
            ctx.stopService(new Intent(ctx, BotFloatingService.class));
        } catch (Throwable ignored) {
            // ignore
        }
    }

    public static boolean isRunning() {
        return running;
    }

    public static boolean canDrawOverlays(Context context) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
    }

    private WindowManager windowManager;
    private final Handler main = new Handler(Looper.getMainLooper());

    /* ------------------------------ 悬浮球 ------------------------------ */
    private FrameLayout ballRoot;
    private ImageView ballView;
    private WindowManager.LayoutParams ballParams;
    private boolean ballAttached = false;
    private boolean openingPanel = false;
    private ValueAnimator snapAnimator;

    // 触摸状态：起点、按下时的窗口位置、是否已经进入拖动/长按。
    private float downRawX;
    private float downRawY;
    private int downWindowX;
    private int downWindowY;
    private boolean dragging = false;
    private boolean longPressed = false;

    private final Runnable longPressRunnable = new Runnable() {
        @Override
        public void run() {
            longPressed = true;
            if (ballView != null) {
                try {
                    ballView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS);
                } catch (Throwable ignored) {
                    // 部分 ROM 没有马达，忽略
                }
            }
        }
    };

    /* ------------------------------ 管理面板 ------------------------------ */
    private FrameLayout panelRoot;
    private WebView webView;
    private WindowManager.LayoutParams panelParams;
    private boolean panelAttached = false;
    private JsResult pendingDialog;
    private FrameLayout dialogLayer;

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        running = true;
        try {
            Store.INSTANCE.init(getApplicationContext());
        } catch (Throwable ignored) {
            // Store 未初始化时仍尽量不崩；开关状态由桥负责写入
        }
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            // 通知上的「停止」= 用户主动关闭，同时把开关写回 false，避免下次回到主界面又拉起。
            try {
                Store.INSTANCE.setBotFloatEnabled(false);
            } catch (Throwable ignored) {
                // ignore
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        // 无论有没有悬浮窗权限，都必须先 startForeground，否则系统会判定前台服务启动超时。
        startForegroundInternal();

        if (windowManager == null || !canDrawOverlays(this)) {
            try {
                Toast.makeText(getApplicationContext(),
                        "机器人悬浮球需要「显示在其他应用上层」权限", Toast.LENGTH_SHORT).show();
            } catch (Throwable ignored) {
                // ignore
            }
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!showBall()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        main.removeCallbacks(longPressRunnable);
        if (snapAnimator != null) {
            try {
                snapAnimator.cancel();
            } catch (Throwable ignored) {
                // ignore
            }
            snapAnimator = null;
        }
        // 先销毁面板（取消未完成的 JS 弹窗），再移除悬浮球，保证不留下任何 window。
        cleanupPanel(false);
        destroyBall();
        try {
            stopForeground(true);
        } catch (Throwable ignored) {
            // ignore
        }
        if (instance == this) instance = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (windowManager == null) return;
        try {
            if (ballAttached && ballRoot != null && ballParams != null) {
                ballParams.x = clamp(ballParams.x, 0, Math.max(0, screenWidth() - dp(BALL_WINDOW_DP)));
                ballParams.y = clamp(ballParams.y, 0, Math.max(0, screenHeight() - dp(BALL_WINDOW_DP)));
                windowManager.updateViewLayout(ballRoot, ballParams);
            }
            if (panelAttached && panelRoot != null && panelParams != null) {
                int[] size = panelSize();
                panelParams.width = size[0];
                panelParams.height = size[1];
                panelParams.x = Math.max(0, (screenWidth() - size[0]) / 2);
                panelParams.y = Math.max(0, (screenHeight() - size[1]) / 2);
                windowManager.updateViewLayout(panelRoot, panelParams);
            }
        } catch (Throwable ignored) {
            // 旋转/分屏时窗口偶发失效，下一次操作会重新创建
        }
    }

    /* ============================== 通知 / 前台服务 ============================== */

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null) return;
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID, "机器人悬浮窗", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("机器人悬浮球与 QQ 机器人管理面板在运行时显示");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            manager.createNotificationChannel(channel);
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPending = PendingIntent.getActivity(
                this, 5211, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent stop = new Intent(this, BotFloatingService.class).setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(
                this, 5212, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("机器人悬浮窗")
                .setContentText("悬浮球已开启，点按打开管理面板")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(openPending)
                .addAction(0, "停止", stopPending)
                .build();
    }

    private void startForegroundInternal() {
        try {
            Notification notification = buildNotification();
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, notification,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, notification);
            }
        } catch (Throwable t) {
            Log.w(TAG, "startForeground failed", t);
            stopSelf();
        }
    }

    /* ============================== 悬浮球 ============================== */

    private boolean showBall() {
        if (ballRoot == null) buildBall();
        if (ballRoot == null) return false;
        updateBallAvatar();
        if (ballAttached) return true;
        try {
            if (ballParams == null) ballParams = createBallParams();
            windowManager.addView(ballRoot, ballParams);
            ballAttached = true;
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "add ball failed", t);
            ballAttached = false;
            return false;
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private void buildBall() {
        try {
            int windowSize = dp(BALL_WINDOW_DP);
            ballRoot = new FrameLayout(this);
            ballRoot.setBackgroundColor(Color.TRANSPARENT);

            ballView = new ImageView(this);
            ballView.setScaleType(ImageView.ScaleType.CENTER_CROP);
            ballView.setClipToOutline(true);
            ballView.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setOval(0, 0, view.getWidth(), view.getHeight());
                }
            });
            GradientDrawable circle = new GradientDrawable();
            circle.setShape(GradientDrawable.OVAL);
            circle.setColor(0xE61A1428);
            ballView.setBackground(circle);
            ballView.setElevation(dp(4));
            ballView.setContentDescription("机器人悬浮球，点按打开管理面板");

            FrameLayout.LayoutParams ballLp = new FrameLayout.LayoutParams(
                    dp(BALL_VIEW_DP), dp(BALL_VIEW_DP), Gravity.CENTER);
            ballRoot.addView(ballView, ballLp);
            ballView.setOnTouchListener(new View.OnTouchListener() {
                @Override
                public boolean onTouch(View v, MotionEvent event) {
                    return handleBallTouch(v, event);
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "build ball failed", t);
            ballRoot = null;
            ballView = null;
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private boolean handleBallTouch(View v, MotionEvent event) {
        if (ballParams == null) return true;
        final int touchSlop = ViewConfiguration.get(this).getScaledTouchSlop();
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                if (snapAnimator != null) {
                    snapAnimator.cancel();
                    snapAnimator = null;
                }
                downRawX = event.getRawX();
                downRawY = event.getRawY();
                downWindowX = ballParams.x;
                downWindowY = ballParams.y;
                dragging = false;
                longPressed = false;
                main.removeCallbacks(longPressRunnable);
                main.postDelayed(longPressRunnable, LONG_PRESS_MS);
                return true;

            case MotionEvent.ACTION_MOVE: {
                float dx = event.getRawX() - downRawX;
                float dy = event.getRawY() - downRawY;
                if (!dragging) {
                    boolean longHold = longPressed;
                    if (longHold || Math.abs(dx) > touchSlop || Math.abs(dy) > touchSlop) {
                        // 长按已触发，或者手指已经明显移动：都进入拖动，不再当成点击。
                        main.removeCallbacks(longPressRunnable);
                        if (!longHold) {
                            longPressed = true;
                        }
                        dragging = true;
                    }
                }
                if (dragging) {
                    moveBallTo(downWindowX + (int) dx, downWindowY + (int) dy);
                }
                return true;
            }

            case MotionEvent.ACTION_UP: {
                main.removeCallbacks(longPressRunnable);
                boolean wasDragging = dragging;
                boolean wasLongPress = longPressed;
                dragging = false;
                longPressed = false;
                if (wasDragging) {
                    snapToEdge();
                } else if (!wasLongPress) {
                    // 点击：小变大 q 弹 300ms，然后打开管理面板
                    try {
                        v.performClick();
                    } catch (Throwable ignored) {
                        // ignore
                    }
                    animateAndOpenPanel();
                }
                return true;
            }

            case MotionEvent.ACTION_CANCEL: {
                main.removeCallbacks(longPressRunnable);
                boolean wasDragging = dragging;
                dragging = false;
                longPressed = false;
                if (wasDragging) snapToEdge();
                return true;
            }

            default:
                return true;
        }
    }

    private void moveBallTo(int x, int y) {
        if (ballParams == null || ballRoot == null || !ballAttached) return;
        int maxX = Math.max(0, screenWidth() - dp(BALL_WINDOW_DP));
        int maxY = Math.max(0, screenHeight() - dp(BALL_WINDOW_DP));
        ballParams.x = clamp(x, 0, maxX);
        ballParams.y = clamp(y, 0, maxY);
        try {
            windowManager.updateViewLayout(ballRoot, ballParams);
        } catch (Throwable ignored) {
            // 窗口被系统移除时会抛 BadTokenException，下次 showBall 会重新添加
        }
    }

    /** 松手后吸到最近的左右边缘（x 做 220ms 的减速动画，y 只做边界收敛）。 */
    private void snapToEdge() {
        if (ballParams == null || ballRoot == null || !ballAttached) return;
        int maxX = Math.max(0, screenWidth() - dp(BALL_WINDOW_DP));
        int maxY = Math.max(0, screenHeight() - dp(BALL_WINDOW_DP));
        int targetX = (ballParams.x + dp(BALL_WINDOW_DP) / 2) < screenWidth() / 2 ? 0 : maxX;
        int targetY = clamp(ballParams.y, 0, maxY);
        if (snapAnimator != null) {
            snapAnimator.cancel();
            snapAnimator = null;
        }
        int startX = ballParams.x;
        int startY = ballParams.y;
        if (startX == targetX && startY == targetY) return;
        ValueAnimator animator = ValueAnimator.ofInt(startX, targetX);
        animator.setDuration(220);
        animator.setInterpolator(new DecelerateInterpolator());
        animator.addUpdateListener(animation -> {
            if (ballParams == null || ballRoot == null || !ballAttached) return;
            ballParams.x = (Integer) animation.getAnimatedValue();
            ballParams.y = startY + (int) ((targetY - startY) * animation.getAnimatedFraction());
            try {
                windowManager.updateViewLayout(ballRoot, ballParams);
            } catch (Throwable ignored) {
                // ignore
            }
        });
        snapAnimator = animator;
        animator.start();
    }

    private void animateAndOpenPanel() {
        if (openingPanel || panelAttached) return;
        openingPanel = true;
        if (ballView == null) {
            openingPanel = false;
            showPanel();
            return;
        }
        ballView.animate().cancel();
        ballView.setScaleX(0.62f);
        ballView.setScaleY(0.62f);
        ballView.animate()
                .scaleX(1f)
                .scaleY(1f)
                .setDuration(300)
                .setInterpolator(new OvershootInterpolator(2.5f))
                .withEndAction(() -> {
                    openingPanel = false;
                    showPanel();
                })
                .start();
    }

    private void updateBallAvatar() {
        if (ballView == null) return;
        try {
            Drawable avatar = loadAvatarDrawable();
            if (avatar != null) ballView.setImageDrawable(avatar);
        } catch (Throwable ignored) {
            // 头像读取失败时保留上一次的图
        }
    }

    /** 机器人头像优先用 QqOfficialConfig 里的 profileAvatar（file:// 路径），否则退回应用图标。 */
    @SuppressLint("DiscouragedApi")
    private Drawable loadAvatarDrawable() {
        try {
            JSONObject cfg = QqOfficialConfig.INSTANCE.load(this);
            String raw = cfg.optString("profileAvatar", "").trim();
            if (!raw.isEmpty()) {
                String path = raw.startsWith("file://") ? Uri.parse(raw).getPath() : raw;
                if (path != null) {
                    File file = new File(path);
                    if (file.exists() && file.canRead()) {
                        Bitmap bitmap = decodeAvatar(file);
                        if (bitmap != null) return new BitmapDrawable(getResources(), bitmap);
                    }
                }
            }
        } catch (Throwable t) {
            Log.w(TAG, "load avatar failed", t);
        }
        try {
            return ContextCompat.getDrawable(this, R.mipmap.ic_launcher_round);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private Bitmap decodeAvatar(File file) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
            int sample = 1;
            int target = dp(128);
            if (bounds.outWidth > 0 && bounds.outHeight > 0) {
                while (bounds.outWidth / (sample * 2) >= target
                        && bounds.outHeight / (sample * 2) >= target) {
                    sample *= 2;
                }
            }
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sample;
            return BitmapFactory.decodeFile(file.getAbsolutePath(), options);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private WindowManager.LayoutParams createBallParams() {
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                dp(BALL_WINDOW_DP),
                dp(BALL_WINDOW_DP),
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = Math.max(0, screenWidth() - dp(BALL_WINDOW_DP));
        params.y = Math.max(0, (int) (screenHeight() * 0.42f));
        if (Build.VERSION.SDK_INT >= 28) {
            params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        return params;
    }

    private void removeBall() {
        main.removeCallbacks(longPressRunnable);
        if (snapAnimator != null) {
            try {
                snapAnimator.cancel();
            } catch (Throwable ignored) {
                // ignore
            }
            snapAnimator = null;
        }
        if (ballRoot != null && ballAttached && windowManager != null) {
            try {
                windowManager.removeView(ballRoot);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        ballAttached = false;
        dragging = false;
        longPressed = false;
        if (ballView != null) {
            try {
                ballView.animate().cancel();
                ballView.setScaleX(1f);
                ballView.setScaleY(1f);
            } catch (Throwable ignored) {
                // ignore
            }
        }
    }

    private void destroyBall() {
        removeBall();
        ballRoot = null;
        ballView = null;
        ballParams = null;
    }

    /* ============================== 管理面板 ============================== */

    private void showPanel() {
        if (panelAttached) return;
        if (windowManager == null || !canDrawOverlays(this)) return;
        if (panelRoot == null && !buildPanel()) {
            // 面板创建失败（极端 ROM / WebView 异常）时退回悬浮球，不影响后续使用
            showBall();
            return;
        }
        // 面板显示期间隐藏悬浮球
        removeBall();
        try {
            panelParams = createPanelParams();
            windowManager.addView(panelRoot, panelParams);
            panelAttached = true;
            // 面板本身也做一次“小变大”的回弹，和悬浮球的点击放大衔接起来。
            panelRoot.setPivotX(panelParams.width / 2f);
            panelRoot.setPivotY(panelParams.height / 2f);
            panelRoot.setScaleX(0.78f);
            panelRoot.setScaleY(0.78f);
            panelRoot.setAlpha(0f);
            panelRoot.animate()
                    .scaleX(1f)
                    .scaleY(1f)
                    // 保持 0.97 的轻微半透明，不变成完全遮住底层
                    .alpha(0.97f)
                    .setDuration(320)
                    .setInterpolator(new OvershootInterpolator(1.8f))
                    .start();
            if (webView != null) webView.requestFocus();
        } catch (Throwable t) {
            Log.w(TAG, "add panel failed", t);
            panelAttached = false;
            cleanupPanel(false);
            showBall();
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private boolean buildPanel() {
        try {
            FrameLayout root = new FrameLayout(this);
            root.setBackgroundColor(Color.TRANSPARENT);
            // 整体略微半透明，透出底层应用；没有全屏遮罩/变暗
            root.setAlpha(0.97f);

            FrameLayout box = new FrameLayout(this);
            // 玻璃底由 floating.html 自己绘制；这里只负责裁切与圆角。
            box.setBackgroundColor(Color.TRANSPARENT);
            box.setClipToOutline(true);
            box.setOutlineProvider(new ViewOutlineProvider() {
                @Override
                public void getOutline(View view, Outline outline) {
                    outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(22));
                }
            });
            FrameLayout.LayoutParams boxLp = new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
            // 页面铺满整个悬浮窗；关闭按钮作为独立覆盖层放在右上角。
            boxLp.topMargin = 0;
            root.addView(box, boxLp);

            WebView web = new WebView(this);
            web.setBackgroundColor(Color.TRANSPARENT);
            configureWebView(web);
            box.addView(web, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            ImageView close = new ImageView(this);
            close.setImageResource(R.drawable.ic_close);
            close.setScaleType(ImageView.ScaleType.CENTER);
            close.setContentDescription("关闭管理面板");
            GradientDrawable closeBg = new GradientDrawable();
            closeBg.setShape(GradientDrawable.OVAL);
            closeBg.setColor(0xE6FFFFFF);
            closeBg.setStroke(dp(1), 0x88FFFFFF);
            close.setBackground(closeBg);
            close.setElevation(dp(12));
            close.setOnClickListener(v -> hidePanel());
            FrameLayout.LayoutParams closeLp = new FrameLayout.LayoutParams(
                    dp(CLOSE_ROW_DP), dp(CLOSE_ROW_DP), Gravity.TOP | Gravity.END);
            closeLp.topMargin = dp(12);
            closeLp.rightMargin = dp(12);
            root.addView(close, closeLp);

            panelRoot = root;
            webView = web;
            web.loadUrl(QQ_URL);
            return true;
        } catch (Throwable t) {
            Log.w(TAG, "build panel failed", t);
            try {
                if (webView != null) {
                    webView.destroy();
                    webView = null;
                }
            } catch (Throwable ignored) {
                // ignore
            }
            panelRoot = null;
            return false;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void configureWebView(WebView web) {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        // Service 也有 Context，但 QqOfficialBridge 里的 startActivity 都带了 NEW_TASK，可安全使用。
        web.addJavascriptInterface(new QqOfficialBridge(getApplicationContext()), QQ_BRIDGE_NAME);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request != null && request.getUrl() != null
                        ? request.getUrl().toString() : "";
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } catch (Throwable ignored) {
                        // ignore
                    }
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                try {
                    view.evaluateJavascript(
                            "window.__DS_QQ_NATIVE__=true;window.dispatchEvent(new Event('ds-qq-ready'));",
                            null);
                } catch (Throwable ignored) {
                    // ignore
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                // Service 里没有 Activity token，不能用系统 AlertDialog，改画在面板窗口内。
                showJsDialog(message, result, false);
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                showJsDialog(message, result, true);
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message,
                                      String defaultValue, JsPromptResult result) {
                try {
                    result.cancel();
                } catch (Throwable ignored) {
                    // ignore
                }
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                // 悬浮面板不实现文件选择：回调空值，避免 WebView 等待或崩溃。
                try {
                    if (callback != null) callback.onReceiveValue(null);
                } catch (Throwable ignored) {
                    // ignore
                }
                return true;
            }
        });
    }

    private WindowManager.LayoutParams createPanelParams() {
        int[] size = panelSize();
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                size[0],
                size[1],
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                // 不加 FLAG_NOT_FOCUSABLE：键盘/输入需要窗口可聚焦；NOT_TOUCH_MODAL 让面板外仍能操作底层。
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = Math.max(0, (screenWidth() - size[0]) / 2);
        params.y = Math.max(0, (screenHeight() - size[1]) / 2);
        params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                | WindowManager.LayoutParams.SOFT_INPUT_STATE_UNSPECIFIED;
        if (Build.VERSION.SDK_INT >= 28) {
            params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        return params;
    }

    /** 跟着底层应用横竖屏：竖屏 92%×88%，横屏 92%×86%，并各自限制最大尺寸。 */
    private int[] panelSize() {
        boolean landscape = screenWidth() > screenHeight();
        int maxWidth = dp(landscape ? PANEL_MAX_WIDTH_LANDSCAPE_DP : PANEL_MAX_WIDTH_PORTRAIT_DP);
        int maxHeight = dp(landscape ? PANEL_MAX_HEIGHT_LANDSCAPE_DP : PANEL_MAX_HEIGHT_PORTRAIT_DP);
        int width = Math.min((int) (screenWidth() * 0.92f), maxWidth);
        width = Math.max(width, dp(220));
        int height = Math.min((int) (screenHeight() * (landscape ? 0.86f : 0.88f)), maxHeight);
        height = Math.max(height, dp(260));
        return new int[]{width, height};
    }

    private void hidePanel() {
        cleanupPanel(true);
    }

    /**
     * 关闭面板：取消 JS 弹窗、移除 window、销毁 WebView。
     * restoreBall=true 时恢复悬浮球（面板外的关闭按钮、以及异常回退都走这里）。
     */
    private void cleanupPanel(boolean restoreBall) {
        cancelJsDialog();
        if (panelRoot != null && panelAttached && windowManager != null) {
            try {
                windowManager.removeView(panelRoot);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        panelAttached = false;
        if (webView != null) {
            try {
                webView.loadUrl("about:blank");
                webView.stopLoading();
                webView.removeJavascriptInterface(QQ_BRIDGE_NAME);
                webView.removeAllViews();
                webView.destroy();
            } catch (Throwable ignored) {
                // ignore
            }
            webView = null;
        }
        panelRoot = null;
        panelParams = null;
        dialogLayer = null;
        if (restoreBall && running && windowManager != null && canDrawOverlays(this)) {
            showBall();
        }
    }

    /* ------------------------------ JS 确认弹窗（画在面板内） ------------------------------ */

    private void showJsDialog(String message, JsResult result, boolean withCancel) {
        if (!panelAttached || panelRoot == null) {
            try {
                result.cancel();
            } catch (Throwable ignored) {
                // ignore
            }
            return;
        }
        cancelJsDialog();
        pendingDialog = result;

        FrameLayout layer = new FrameLayout(this);
        layer.setBackgroundColor(0x99000000);
        layer.setClickable(true);
        layer.setFocusable(true);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(18), dp(16), dp(18), dp(12));
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setShape(GradientDrawable.RECTANGLE);
        cardBg.setCornerRadius(dp(16));
        cardBg.setColor(0xF21A1428);
        cardBg.setStroke(dp(1), 0x33FFFFFF);
        card.setBackground(cardBg);

        TextView text = new TextView(this);
        text.setTextColor(0xFFF7F4FF);
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        text.setLineSpacing(dp(2), 1f);
        text.setText(message == null ? "" : message);
        card.addView(text, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        rowLp.topMargin = dp(14);
        card.addView(row, rowLp);

        if (withCancel) {
            TextView cancel = makeDialogButton("取消", 0xFFB9B0D6);
            cancel.setOnClickListener(v -> finishJsDialog(result, false));
            row.addView(cancel);
        }
        TextView ok = makeDialogButton("确定", 0xFFC4A7FF);
        ok.setOnClickListener(v -> finishJsDialog(result, true));
        row.addView(ok);

        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER);
        cardLp.leftMargin = dp(18);
        cardLp.rightMargin = dp(18);
        layer.addView(card, cardLp);

        panelRoot.addView(layer, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        layer.bringToFront();
        dialogLayer = layer;
    }

    private TextView makeDialogButton(String label, int color) {
        TextView button = new TextView(this);
        button.setText(label);
        button.setTextColor(color);
        button.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        button.setPadding(dp(16), dp(8), dp(16), dp(8));
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.RECTANGLE);
        bg.setCornerRadius(dp(12));
        bg.setColor(0x1FFFFFFF);
        button.setBackground(bg);
        button.setClickable(true);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.leftMargin = dp(8);
        button.setLayoutParams(lp);
        return button;
    }

    private void finishJsDialog(JsResult result, boolean confirmed) {
        if (pendingDialog != result) return;
        pendingDialog = null;
        if (dialogLayer != null && panelRoot != null) {
            try {
                panelRoot.removeView(dialogLayer);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        dialogLayer = null;
        try {
            if (!confirmed) {
                result.cancel();
            } else if (result instanceof JsPromptResult) {
                ((JsPromptResult) result).confirm("");
            } else {
                result.confirm();
            }
        } catch (Throwable ignored) {
            // WebView 可能已经销毁
        }
    }

    private void cancelJsDialog() {
        JsResult pending = pendingDialog;
        pendingDialog = null;
        if (pending != null) {
            try {
                pending.cancel();
            } catch (Throwable ignored) {
                // ignore
            }
        }
        if (dialogLayer != null && panelRoot != null) {
            try {
                panelRoot.removeView(dialogLayer);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        dialogLayer = null;
    }

    /* ============================== 尺寸工具 ============================== */

    private int screenWidth() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                return windowManager.getCurrentWindowMetrics().getBounds().width();
            }
            DisplayMetrics metrics = new DisplayMetrics();
            windowManager.getDefaultDisplay().getRealMetrics(metrics);
            return metrics.widthPixels;
        } catch (Throwable ignored) {
            return getResources().getDisplayMetrics().widthPixels;
        }
    }

    private int screenHeight() {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                return windowManager.getCurrentWindowMetrics().getBounds().height();
            }
            DisplayMetrics metrics = new DisplayMetrics();
            windowManager.getDefaultDisplay().getRealMetrics(metrics);
            return metrics.heightPixels;
        } catch (Throwable ignored) {
            return getResources().getDisplayMetrics().heightPixels;
        }
    }

    private int dp(float value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    private static int clamp(int value, int min, int max) {
        if (value < min) return min;
        if (value > max) return max;
        return value;
    }
}
