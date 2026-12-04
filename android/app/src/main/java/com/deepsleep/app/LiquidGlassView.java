package com.deepsleep.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.RenderEffect;
import android.graphics.Shader;
import android.graphics.SweepGradient;
import android.os.Build;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;
import android.widget.FrameLayout;

/**
 * 原生液态玻璃容器：
 * - 底层 BackdropView 画渐变光斑，API 31+ 用 RenderEffect 做实时高斯模糊（硬件合成，60/120fps）；
 * - 上层自绘半透明玻璃面板 + SweepGradient 旋转流光描边（只描边，中间掏空）；
 * - 内容（输入框、按钮）通过 addView 放进来，不受模糊影响。
 */
public class LiquidGlassView extends FrameLayout {

    private final Paint panelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint innerHighlightPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF bounds = new RectF();
    private final Matrix shaderMatrix = new Matrix();

    private final BackdropView backdrop;
    private Shader borderShader;
    private ValueAnimator spin;
    private float angle = 0f;

    private float cornerRadius = 0f;
    private float borderWidth = 0f;
    private float blurRadius = 22f;
    private boolean animated = true;

    private static final int[] BORDER_COLORS = {
            0xFF4F7CFF, // 蓝
            0xFF22D3EE, // 青
            0xFFA855F7, // 紫
            0xFFFF7AB6, // 粉
            0xFF4F7CFF, // 回到蓝，首尾闭合
    };

    public LiquidGlassView(Context context) {
        super(context);
        backdrop = new BackdropView(context);
        init();
    }

    public LiquidGlassView(Context context, AttributeSet attrs) {
        super(context, attrs);
        backdrop = new BackdropView(context);
        init();
    }

    public LiquidGlassView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        backdrop = new BackdropView(context);
        init();
    }

    private void init() {
        setWillNotDraw(false);
        setClipChildren(true);
        setClipToPadding(false);
        float density = getResources().getDisplayMetrics().density;
        cornerRadius = 26f * density;
        borderWidth = 1.2f * density;

        LayoutParams params = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
        addView(backdrop, 0, params);
        backdrop.setRadius(cornerRadius);

        applyBlurEffect();

        panelPaint.setStyle(Paint.Style.FILL);
        innerHighlightPaint.setStyle(Paint.Style.FILL);
        borderPaint.setStyle(Paint.Style.STROKE);
        borderPaint.setStrokeWidth(borderWidth);
        borderPaint.setDither(true);
    }

    /** 模糊强度（dp），小于 0.5 视为关闭。 */
    public void setBlurRadius(float dp) {
        blurRadius = dp;
        applyBlurEffect();
        invalidate();
    }

    public void setAnimatedBorder(boolean value) {
        animated = value;
        if (!value && spin != null) {
            spin.cancel();
            angle = 0f;
            updateShaderMatrix();
            invalidate();
        } else if (value) {
            startSpin();
        }
    }

    private void applyBlurEffect() {
        if (Build.VERSION.SDK_INT >= 31) {
            float radius = Math.max(0.1f, blurRadius) * getResources().getDisplayMetrics().density;
            if (blurRadius < 0.5f) {
                backdrop.setRenderEffect(null);
            } else {
                backdrop.setRenderEffect(RenderEffect.createBlurEffect(radius, radius, Shader.TileMode.CLAMP));
            }
        } else {
            backdrop.setAlpha(0.72f); // 低版本降级：不模糊，压低不透明度
        }
    }

    private void startSpin() {
        if (!animated) return;
        if (spin != null && spin.isRunning()) return;
        if (spin == null) {
            spin = ValueAnimator.ofFloat(0f, 360f);
            spin.setDuration(5200L);
            spin.setRepeatCount(ValueAnimator.INFINITE);
            spin.setInterpolator(new LinearInterpolator());
            spin.addUpdateListener(animation -> {
                angle = (float) animation.getAnimatedValue();
                updateShaderMatrix();
                invalidate();
            });
        }
        spin.start();
    }

    private void updateShaderMatrix() {
        if (borderShader == null) return;
        shaderMatrix.reset();
        shaderMatrix.setRotate(angle, bounds.width() / 2f, bounds.height() / 2f);
        borderShader.setLocalMatrix(shaderMatrix);
    }

    /**
     * 背景层是 MATCH_PARENT，不能让它把 wrap_content 的容器撑满屏幕，
     * 所以高度只由「非背景」的内容决定。
     */
    @Override
    protected void onMeasure(int widthMeasureSpec, int heightMeasureSpec) {
        int widthSize = MeasureSpec.getSize(widthMeasureSpec);
        int heightSize = MeasureSpec.getSize(heightMeasureSpec);
        int heightMode = MeasureSpec.getMode(heightMeasureSpec);
        int availW = Math.max(0, widthSize - getPaddingLeft() - getPaddingRight());

        int contentHeight = 0;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            if (child == backdrop) continue;
            LayoutParams lp = (LayoutParams) child.getLayoutParams();
            int childWidth = getChildMeasureSpec(
                    MeasureSpec.makeMeasureSpec(availW, MeasureSpec.EXACTLY),
                    lp.leftMargin + lp.rightMargin, lp.width);
            int childHeight = getChildMeasureSpec(
                    MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED), 0, lp.height);
            child.measure(childWidth, childHeight);
            contentHeight = Math.max(contentHeight,
                    child.getMeasuredHeight() + lp.topMargin + lp.bottomMargin);
        }

        int height = contentHeight + getPaddingTop() + getPaddingBottom();
        if (heightMode == MeasureSpec.AT_MOST) height = Math.min(height, heightSize);
        else if (heightMode == MeasureSpec.EXACTLY) height = heightSize;

        setMeasuredDimension(widthSize, height);

        if (backdrop != null) {
            backdrop.measure(
                    MeasureSpec.makeMeasureSpec(availW, MeasureSpec.EXACTLY),
                    MeasureSpec.makeMeasureSpec(
                            Math.max(0, height - getPaddingTop() - getPaddingBottom()),
                            MeasureSpec.EXACTLY));
        }
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldw, int oldh) {
        super.onSizeChanged(w, h, oldw, oldh);
        bounds.set(0f, 0f, w, h);
        updateShaders();
        updateShaderMatrix();
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        startSpin();
    }

    @Override
    protected void onDetachedFromWindow() {
        if (spin != null) spin.cancel();
        super.onDetachedFromWindow();
    }

    private void updateShaders() {
        float w = bounds.width();
        float h = bounds.height();
        if (w <= 0 || h <= 0) return;

        borderShader = new SweepGradient(w / 2f, h / 2f, BORDER_COLORS, null);

        panelPaint.setShader(new LinearGradient(0f, 0f, w, h,
                new int[]{0x22FFFFFF, 0x0DFFFFFF, 0x14000000},
                new float[]{0f, 0.55f, 1f}, Shader.TileMode.CLAMP));

        innerHighlightPaint.setShader(new LinearGradient(0f, 0f, 0f, h * 0.42f,
                new int[]{0x40FFFFFF, 0x00FFFFFF}, null, Shader.TileMode.CLAMP));

        borderPaint.setShader(borderShader);
    }

    @Override
    protected void dispatchDraw(Canvas canvas) {
        float radius = Math.min(cornerRadius, Math.min(bounds.width(), bounds.height()) / 2f);

        // 1) 玻璃面板
        panelPaint.setAlpha(255);
        canvas.drawRoundRect(bounds, radius, radius, panelPaint);

        // 2) 顶部内高光（视觉上的玻璃厚度）
        canvas.save();
        android.graphics.Path clip = new android.graphics.Path();
        clip.addRoundRect(bounds, radius, radius, android.graphics.Path.Direction.CW);
        canvas.clipPath(clip);
        canvas.drawRect(0f, 0f, bounds.width(), bounds.height() * 0.45f, innerHighlightPaint);
        canvas.restore();

        // 3) 流光描边（只描边，中间由 clipPath 保证不填充）
        if (borderShader != null) {
            borderPaint.setShader(borderShader);
        }
        canvas.drawRoundRect(bounds, radius, radius, borderPaint);

        super.dispatchDraw(canvas);
    }

    /* --------------------------------------------------------------------- */

    /** 玻璃后面的背景：深色底 + 蓝/青/紫光斑，被 RenderEffect 实时模糊。 */
    private static final class BackdropView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Path clipPath = new android.graphics.Path();
        private final RectF clipRect = new RectF();
        private float radius = 0f;

        void setRadius(float value) {
            radius = value;
            invalidate();
        }

        BackdropView(Context context) {
            super(context);
            setLayerType(LAYER_TYPE_HARDWARE, null);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            if (w <= 0 || h <= 0) return;

            clipPath.reset();
            clipRect.set(0f, 0f, w, h);
            clipPath.addRoundRect(clipRect, radius, radius, android.graphics.Path.Direction.CW);
            canvas.save();
            canvas.clipPath(clipPath);

            paint.setShader(null);
            paint.setColor(0xFF101219);
            canvas.drawRect(0f, 0f, w, h, paint);

            paint.setShader(new RadialGradient(w * 0.16f, h * 0.18f, w * 0.62f,
                    new int[]{0xAA3B63FF, 0x00000000}, null, Shader.TileMode.CLAMP));
            canvas.drawRect(0f, 0f, w, h, paint);

            paint.setShader(new RadialGradient(w * 0.86f, h * 0.34f, w * 0.58f,
                    new int[]{0x9922D3EE, 0x00000000}, null, Shader.TileMode.CLAMP));
            canvas.drawRect(0f, 0f, w, h, paint);

            paint.setShader(new RadialGradient(w * 0.52f, h * 1.06f, w * 0.66f,
                    new int[]{0x99A855F7, 0x00000000}, null, Shader.TileMode.CLAMP));
            canvas.drawRect(0f, 0f, w, h, paint);
            canvas.restore();
        }
    }
}
