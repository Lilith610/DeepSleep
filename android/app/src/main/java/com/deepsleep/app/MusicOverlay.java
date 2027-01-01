package com.deepsleep.app;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.deepsleep.app.core.Store;

/**
 * 灵动岛：同一个顶部胶囊，音乐时显示「圆形封面 + 渐变小波浪 + 歌词」，
 * 工作模式时换成「DeepSleep 图标 + 滚动任务进度」。
 * 关闭灵动岛后这里什么都不显示，只保留通知栏。
 */
public class MusicOverlay {
    private static MusicOverlay instance;

    public static synchronized MusicOverlay get(Context context) {
        if (instance == null) instance = new MusicOverlay(context.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final WindowManager windowManager;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private LinearLayout root;
    private LinearLayout musicGroup;
    private LinearLayout workGroup;
    private ImageView coverView;
    private WaveView waveView;
    private TextView lyricView;
    private ImageView workIcon;
    private TextView workText;
    private WindowManager.LayoutParams params;
    private boolean showing = false;
    private boolean enabled = true;

    private boolean musicActive = false;
    private String musicLyric = "";
    private Bitmap musicCover = null;
    private boolean musicPlaying = false;
    private boolean workActive = false;
    private String workTextValue = "";

    private Bitmap lastCover = null;
    private String currentLyric = "";
    private String lastWorkText = "";
    private final Runnable fadeOut = new Runnable() {
        @Override public void run() {
            if (lyricView == null) return;
            lyricView.animate().alpha(0f).setDuration(420).withEndAction(new Runnable() {
                @Override public void run() {
                    handler.postDelayed(fadeInAgain, 700);
                }
            }).start();
        }
    };
    private final Runnable fadeInAgain = new Runnable() {
        @Override public void run() {
            if (root != null && !workActive && musicActive && !musicLyric.isEmpty()) {
                animateLyric(musicLyric, true);
            }
        }
    };

    private MusicOverlay(Context context) {
        this.context = context;
        this.windowManager = (WindowManager) context.getSystemService(Context.WINDOW_SERVICE);
        try {
            Store.INSTANCE.init(context);
            enabled = Store.INSTANCE.getIslandEnabled();
        } catch (Throwable ignored) {
            // ignore
        }
    }

    public void setEnabled(boolean value) {
        enabled = value;
        render();
    }

    public boolean canShow() {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(context);
    }

    /** 音乐播放服务调用：歌词/封面变化时更新。 */
    public void showOrUpdate(String lyric, Bitmap cover, boolean playing) {
        musicActive = true;
        musicLyric = lyric == null ? "" : lyric.trim();
        musicCover = cover;
        musicPlaying = playing;
        if (!workActive) renderMusic();
    }

    public void hideMusic() {
        musicActive = false;
        if (!workActive) hide();
    }

    /** 工作模式调用：显示 DeepSleep 图标 + 滚动任务进度。 */
    public void showWork(String text) {
        workActive = true;
        workTextValue = text == null ? "" : text.trim();
        if (workTextValue.isEmpty()) workTextValue = "DeepSleep 工作中…";
        // 补一段尾巴保证文字比胶囊宽，marquee 才会一直滚
        workTextValue = workTextValue + "        ·        ";
        renderWork();
    }

    public void hideWork() {
        workActive = false;
        workTextValue = "";
        if (musicActive) renderMusic(); else hide();
    }

    private void render() {
        if (!enabled || !canShow() || (!musicActive && !workActive)) {
            hide();
            return;
        }
        if (workActive) renderWork();
        else renderMusic();
    }

    private void renderMusic() {
        if (!enabled || !canShow() || !musicActive) {
            hide();
            return;
        }
        if (root == null) build();
        if (root == null) return;
        musicGroup.setVisibility(View.VISIBLE);
        workGroup.setVisibility(View.GONE);

        if (lastCover != musicCover) {
            lastCover = musicCover;
            if (musicCover != null) {
                coverView.setImageBitmap(musicCover);
                coverView.clearColorFilter();
            } else {
                coverView.setImageResource(R.drawable.ic_music);
                coverView.setColorFilter(0xFFB9B0D6);
            }
        }
        if (waveView != null) waveView.setPlaying(musicPlaying);
        animateLyric(musicLyric, false);
        showRoot();
    }

    private void renderWork() {
        if (!enabled || !canShow() || !workActive) {
            hide();
            return;
        }
        if (root == null) build();
        if (root == null) return;
        musicGroup.setVisibility(View.GONE);
        workGroup.setVisibility(View.VISIBLE);
        if (!workTextValue.equals(lastWorkText)) {
            lastWorkText = workTextValue;
            if (workText != null) {
                workText.setText(workTextValue);
                workText.setSelected(true);
            }
        } else if (workText != null) {
            workText.setSelected(true);
        }
        showRoot();
    }

    private void showRoot() {
        if (root == null || showing) return;
        try {
            windowManager.addView(root, params);
            showing = true;
        } catch (Throwable ignored) {
            showing = false;
        }
    }

    /** 歌词浮出来停留一会儿再淡出，随后再浮出来；换句则立即重来。 */
    private void animateLyric(String text, boolean force) {
        String value = text == null ? "" : text.trim();
        boolean changed = !value.equals(currentLyric);
        if (!changed && !force) return;
        currentLyric = value;
        handler.removeCallbacks(fadeOut);
        handler.removeCallbacks(fadeInAgain);
        if (lyricView == null) return;
        lyricView.animate().cancel();
        lyricView.setText(value);
        if (value.isEmpty()) {
            lyricView.setAlpha(0f);
            return;
        }
        lyricView.setAlpha(0f);
        lyricView.animate()
                .alpha(1f)
                .setDuration(260)
                .setInterpolator(new DecelerateInterpolator())
                .withEndAction(() -> {
                    handler.removeCallbacks(fadeOut);
                    handler.postDelayed(fadeOut, 2300);
                })
                .start();
    }

    private void hide() {
        handler.removeCallbacks(fadeOut);
        handler.removeCallbacks(fadeInAgain);
        if (root != null && showing && windowManager != null) {
            try {
                windowManager.removeView(root);
            } catch (Throwable ignored) {
                // ignore
            }
        }
        showing = false;
    }

    private void build() {
        int width = Math.min(dp(226), context.getResources().getDisplayMetrics().widthPixels - dp(24));
        if (width < dp(180)) width = dp(180);

        root = new LinearLayout(context);
        root.setOrientation(LinearLayout.HORIZONTAL);
        root.setGravity(Gravity.CENTER_VERTICAL);
        root.setPadding(dp(5), dp(4), dp(11), dp(4));
        root.setBackground(new IslandBackgroundDrawable(dp(20), dp(1.5f)));
        root.setElevation(dp(10));
        root.setClickable(false);
        root.setFocusable(false);

        musicGroup = new LinearLayout(context);
        musicGroup.setOrientation(LinearLayout.HORIZONTAL);
        musicGroup.setGravity(Gravity.CENTER_VERTICAL);
        musicGroup.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        coverView = new ImageView(context);
        coverView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        coverView.setImageResource(R.drawable.ic_music);
        coverView.setColorFilter(0xFFB9B0D6);
        GradientDrawable coverBg = new GradientDrawable();
        coverBg.setShape(GradientDrawable.RECTANGLE);
        coverBg.setCornerRadius(dp(12));
        coverBg.setColor(0xFF2A2438);
        coverView.setBackground(coverBg);
        coverView.setClipToOutline(true);
        coverView.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override public void getOutline(View view, android.graphics.Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(12));
            }
        });
        musicGroup.addView(coverView, new LinearLayout.LayoutParams(dp(24), dp(24)));

        waveView = new WaveView(context);
        LinearLayout.LayoutParams waveLp = new LinearLayout.LayoutParams(dp(14), dp(18));
        waveLp.leftMargin = dp(6);
        musicGroup.addView(waveView, waveLp);

        lyricView = new TextView(context);
        lyricView.setTextColor(0xFFF7F4FF);
        lyricView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        lyricView.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        lyricView.setSingleLine(true);
        lyricView.setEllipsize(TextUtils.TruncateAt.END);
        lyricView.setAlpha(0f);
        LinearLayout.LayoutParams lyricLp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        lyricLp.leftMargin = dp(6);
        musicGroup.addView(lyricView, lyricLp);
        root.addView(musicGroup);

        workGroup = new LinearLayout(context);
        workGroup.setOrientation(LinearLayout.HORIZONTAL);
        workGroup.setGravity(Gravity.CENTER_VERTICAL);
        workGroup.setVisibility(View.GONE);
        workGroup.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

        workIcon = new ImageView(context);
        workIcon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        try {
            workIcon.setImageDrawable(context.getPackageManager().getApplicationIcon(context.getApplicationInfo()));
        } catch (Throwable ignored) {
            workIcon.setImageResource(R.mipmap.ic_launcher);
        }
        workIcon.setClipToOutline(true);
        workIcon.setOutlineProvider(new android.view.ViewOutlineProvider() {
            @Override public void getOutline(View view, android.graphics.Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(7));
            }
        });
        workGroup.addView(workIcon, new LinearLayout.LayoutParams(dp(22), dp(22)));

        workText = new TextView(context);
        workText.setTextColor(0xFFF7F4FF);
        workText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        workText.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        workText.setSingleLine(true);
        workText.setEllipsize(TextUtils.TruncateAt.MARQUEE);
        workText.setMarqueeRepeatLimit(-1);
        workText.setHorizontallyScrolling(true);
        workText.setSelected(true);
        LinearLayout.LayoutParams workLp = new LinearLayout.LayoutParams(0,
                ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        workLp.leftMargin = dp(7);
        workGroup.addView(workText, workLp);
        root.addView(workGroup);

        params = new WindowManager.LayoutParams(
                width,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Build.VERSION.SDK_INT >= 26
                        ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                        : WindowManager.LayoutParams.TYPE_PHONE,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                        | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
                        | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.y = dp(4);
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                params.flags |= WindowManager.LayoutParams.FLAG_BLUR_BEHIND;
                params.setBlurBehindRadius(dp(18));
            } catch (Throwable ignored) {
                // 某些 ROM 不支持窗口背景模糊，退回半透明玻璃
            }
        }
        if (Build.VERSION.SDK_INT >= 28) {
            params.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
    }

    private int dp(float value) {
        return (int) (value * context.getResources().getDisplayMetrics().density + 0.5f);
    }

    /** 深色液态玻璃 + 渐变描边 + 顶部高光。 */
    private class IslandBackgroundDrawable extends Drawable {
        private final float radius;
        private final float strokeWidth;
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint stroke = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint highlight = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint gloss = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint innerLine = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();

        IslandBackgroundDrawable(float radius, float strokeWidth) {
            this.radius = radius;
            this.strokeWidth = strokeWidth;
            fill.setStyle(Paint.Style.FILL);
            stroke.setStyle(Paint.Style.STROKE);
            stroke.setStrokeWidth(strokeWidth);
            highlight.setStyle(Paint.Style.STROKE);
            highlight.setStrokeWidth(dp(1));
            gloss.setStyle(Paint.Style.FILL);
            innerLine.setStyle(Paint.Style.STROKE);
            innerLine.setStrokeWidth(dp(0.8f));
        }

        @Override public void draw(Canvas canvas) {
            rect.set(getBounds());
            float w = rect.width();
            float h = rect.height();
            if (w <= 0 || h <= 0) return;

            fill.setShader(new LinearGradient(0, 0, 0, h,
                    new int[]{0xA63A2C55, 0x8C241C36, 0x99120F1C}, null, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(rect, radius, radius, fill);

            RectF glossRect = new RectF(rect.left + dp(2), rect.top + dp(1.6f),
                    rect.right - dp(2), rect.top + h * 0.56f);
            gloss.setShader(new LinearGradient(0, glossRect.top, 0, glossRect.bottom,
                    new int[]{0x40FFFFFF, 0x14FFFFFF, 0x00FFFFFF}, null, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(glossRect, radius - dp(2), radius - dp(2), gloss);

            float inset = strokeWidth / 2f;
            RectF border = new RectF(rect.left + inset, rect.top + inset,
                    rect.right - inset, rect.bottom - inset);
            stroke.setShader(new LinearGradient(0, 0, w, 0,
                    new int[]{0xFFFFA9E6, 0xFFC4A7FF, 0xFF8FDBFF}, null, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(border, radius - inset, radius - inset, stroke);

            float innerInset = dp(2.2f);
            RectF inner = new RectF(rect.left + innerInset, rect.top + innerInset,
                    rect.right - innerInset, rect.bottom - innerInset);
            innerLine.setShader(new LinearGradient(0, 0, w, 0,
                    new int[]{0x66FFFFFF, 0x22FFFFFF, 0x55FFFFFF}, null, Shader.TileMode.CLAMP));
            canvas.drawRoundRect(inner, radius - innerInset, radius - innerInset, innerLine);

            RectF glow = new RectF(rect.left + dp(14), rect.top + dp(1.4f),
                    rect.right - dp(14), rect.top + dp(1.4f));
            highlight.setShader(new LinearGradient(0, 0, w, 0,
                    new int[]{0x00FFFFFF, 0x99FFFFFF, 0x00FFFFFF}, null, Shader.TileMode.CLAMP));
            canvas.drawLine(glow.left, glow.top, glow.right, glow.top, highlight);
        }

        @Override public void setAlpha(int alpha) {}
        @Override public void setColorFilter(ColorFilter colorFilter) {}
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }

    /** 播放时上下跳动的渐变小波浪，暂停时静止。 */
    private static class WaveView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Handler handler = new Handler(Looper.getMainLooper());
        private boolean playing = false;
        private final Runnable tick = new Runnable() {
            @Override public void run() {
                if (playing) {
                    invalidate();
                    handler.postDelayed(this, 70);
                }
            }
        };

        WaveView(Context context) {
            super(context);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeCap(Paint.Cap.ROUND);
            paint.setStrokeWidth(dp(2.1f));
        }

        void setPlaying(boolean value) {
            if (playing == value) return;
            playing = value;
            handler.removeCallbacks(tick);
            if (playing) handler.post(tick); else invalidate();
        }

        @Override protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            paint.setShader(new LinearGradient(0, 0, 0, h,
                    new int[]{0xFFFFA9E6, 0xFFC4A7FF, 0xFF8FDBFF}, null, Shader.TileMode.CLAMP));
        }

        @Override protected void onDetachedFromWindow() {
            handler.removeCallbacks(tick);
            super.onDetachedFromWindow();
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            long t = android.os.SystemClock.uptimeMillis();
            float mid = h / 2f;
            float minH = h * 0.25f;
            float maxH = h * 0.92f;
            for (int i = 0; i < 4; i++) {
                float phase = t / 170f + i * 1.15f;
                float ratio = playing
                        ? (0.25f + 0.75f * Math.abs((float) Math.sin(phase)))
                        : 0.45f;
                float barH = minH + (maxH - minH) * Math.min(1f, ratio);
                float x = w * (i + 0.5f) / 4f;
                canvas.drawLine(x, mid - barH / 2f, x, mid + barH / 2f, paint);
            }
        }

        private float dp(float value) {
            return value * getResources().getDisplayMetrics().density;
        }
    }
}
