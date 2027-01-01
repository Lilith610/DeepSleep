package com.deepsleep.app;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.ImageButton;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.deepsleep.app.qqofficial.QqOfficialBridge;

import java.util.ArrayList;

/**
 * DeepSleep Android WebView wrapper.
 *
 * 权限边界：
 * - 文件选择走系统 SAF，不直接申请全盘读取；
 * - 工作模式真实执行命令需要用户显式确认，并且必须已授予 Root 或 Shizuku；
 * - 普通浏览器版不会启用这一桥接。
 */
public class MainActivity extends AppCompatActivity {
    private static final int REQUEST_FILE_CHOOSER = 2201;
    private static final int REQUEST_AUDIO_PERMISSION = 2202;

    private WebView webView;
    private LiquidGlassView glassBar;
    private EditText nativeInput;
    private ImageButton nativeSend;
    private ValueCallback<Uri[]> filePathCallback;
    private DeviceBridge deviceBridge;
    private BroadcastReceiver musicReceiver;

    private final BroadcastReceiver musicStateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            final String state = intent.getStringExtra(MusicPlaybackService.EXTRA_STATE);
            if (state == null || webView == null) return;
            final String script = "window.__dsMusicState && window.__dsMusicState("
                    + org.json.JSONObject.quote(state) + ");";
            webView.post(() -> webView.evaluateJavascript(script, null));
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        com.deepsleep.app.core.Store.INSTANCE.init(this);
        try {
            org.json.JSONObject qq = com.deepsleep.app.qqofficial.QqOfficialConfig.INSTANCE.load(this);
            if (qq.optBoolean("autoStart", true)
                    && !qq.optString("appId", "").isEmpty()
                    && !qq.optString("appSecret", "").isEmpty()) {
                com.deepsleep.app.qqofficial.QqOfficialService.Companion.start(this);
            }
        } catch (Throwable ignored) {}

        webView = findViewById(R.id.webview);
        WebSettings settings = webView.getSettings();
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

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest request) {
                String url = request == null || request.getUrl() == null ? "" : request.getUrl().toString();
                // 非 http(s)/file 的 scheme（mqqapi://、mqq://、weixin:// 等）交给系统 App。
                if (!url.isEmpty() && !url.startsWith("http") && !url.startsWith("file")
                        && !url.startsWith("javascript") && !url.startsWith("about")) {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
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
                logWeb("page-finished " + url);
                view.evaluateJavascript(
                        "try{document.documentElement&&document.documentElement.classList.add('has-native-composer')}catch(e){console.error('inject '+e)}", null);
                view.evaluateJavascript(
                        "(function(){try{var r=document.getElementById('root');"
                        + "return 'rootChildren=' + (r?r.children.length:-1);}catch(e){return 'probe-error '+e;}})()",
                        value -> logWeb("probe " + value));
                // 主界面和 QQ 面板是两个 file:// 页面，localStorage 不互通。
                // 把主界面的 API 配置同步给原生，QQ 机器人没单独填 Key 时自动复用。
                view.evaluateJavascript(
                        "(function(){try{function sync(){try{var raw=localStorage.getItem('dsc.api.config');"
                        + "var cfg=raw?JSON.parse(raw):{};"
                        + "cfg.model=localStorage.getItem('dsc.model')||'';"
                        + "if(window.DeepSleepAndroid&&window.DeepSleepAndroid.saveSharedAiConfig){"
                        + "window.DeepSleepAndroid.saveSharedAiConfig(JSON.stringify(cfg));}}catch(e){}}"
                        + "if(!window.__dsAiSharedHook){window.__dsAiSharedHook=1;"
                        + "try{var orig=Storage.prototype.setItem;"
                        + "Storage.prototype.setItem=function(k,v){orig.call(this,k,v);"
                        + "if(this===localStorage&&(k==='dsc.api.config'||k==='dsc.model'))sync();};}catch(e){}"
                        + "window.addEventListener('focus',sync);}sync();}catch(e){}})()", null);
            }

            @Override
            public void onReceivedError(WebView view, android.webkit.WebResourceRequest request,
                                        android.webkit.WebResourceError error) {
                super.onReceivedError(view, request, error);
                logWeb("resource-error " + request.getUrl() + " :: " + error.getDescription());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = callback;
                Intent intent = params.createIntent();
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                }
                try {
                    startActivityForResult(Intent.createChooser(intent, "选择文件"), REQUEST_FILE_CHOOSER);
                    return true;
                } catch (Exception error) {
                    filePathCallback = null;
                    return false;
                }
            }

            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage message) {
                logWeb("console[" + message.messageLevel() + "] " + message.message()
                        + " @" + message.sourceId() + ":" + message.lineNumber());
                return true;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                            == PackageManager.PERMISSION_GRANTED) {
                        request.grant(request.getResources());
                    } else {
                        ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.RECORD_AUDIO},
                                REQUEST_AUDIO_PERMISSION
                        );
                        request.deny();
                    }
                });
            }
        });

        // 后台公告/更新提醒：App 没打开也能收到系统通知
        NoticeService.schedule(this);

        deviceBridge = new DeviceBridge(this, webView);
        webView.addJavascriptInterface(deviceBridge, "DeepSleepAndroid");
        webView.addJavascriptInterface(new NativeUIBridge(this, webView), "DeepSleepUI");
        // 主界面只读 QQ 机器人会话，用来同步“默认隐藏”的机器人对话。
        webView.addJavascriptInterface(new QqOfficialBridge(this), "DeepSleepQqOfficial");

        webView.loadUrl("file:///android_asset/www/index.html");

        musicReceiver = musicStateReceiver;
        try {
            androidx.core.content.ContextCompat.registerReceiver(
                    this,
                    musicReceiver,
                    new IntentFilter(MusicPlaybackService.ACTION_STATE),
                    androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED
            );
        } catch (Throwable ignored) {
            // 低版本 / 厂商 ROM 允许降级为不注册通知状态同步。
        }

        if (Build.VERSION.SDK_INT >= 33) {
            ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2203);
        }
    }

    /** 网页侧日志写到外部私有目录，出问题可以直接取回来定位（不需要任何权限）。 */
    private void logWeb(String line) {
        try {
            java.io.File dir = getExternalFilesDir("logs");
            if (dir == null) dir = getFilesDir();
            if (!dir.exists()) dir.mkdirs();
            java.io.File file = new java.io.File(dir, "web.log");
            boolean big = file.exists() && file.length() > 512 * 1024;
            try (java.io.FileWriter writer = new java.io.FileWriter(file, !big)) {
                writer.write(new java.text.SimpleDateFormat("HH:mm:ss.SSS", java.util.Locale.US)
                        .format(new java.util.Date()) + " " + line + "\n");
            }
        } catch (Throwable ignored) {
            // 日志失败不影响主流程
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == DeviceBridge.RECORD_AUDIO_REQUEST || requestCode == REQUEST_AUDIO_PERMISSION) {
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (deviceBridge != null) deviceBridge.onAudioPermissionResult(granted);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == DeviceBridge.VOICE_INTENT_REQUEST && deviceBridge != null) {
            deviceBridge.onVoiceIntentResult(resultCode, data);
            return;
        }
        if (requestCode != REQUEST_FILE_CHOOSER || filePathCallback == null) return;
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                results = new Uri[count];
                for (int i = 0; i < count; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    public boolean hasAllFilesAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            return android.os.Environment.isExternalStorageManager();
        }
        return ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    public void openAllFilesSettings() {
        if (Build.VERSION.SDK_INT >= 30) {
            Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
            intent.setData(Uri.parse("package:" + getPackageName()));
            try {
                startActivity(intent);
                return;
            } catch (Exception ignored) {
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                } catch (Exception error) {
                    Toast.makeText(this, "无法打开文件访问设置", Toast.LENGTH_SHORT).show();
                }
            }
        } else {
            ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE, Manifest.permission.READ_EXTERNAL_STORAGE},
                    2204
            );
        }
    }

    public void openAccessibilitySettings() {
        try {
            startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
            toastOnUi("请在列表里找到「DeepSleep AI 操控」并打开开关");
        } catch (Exception error) {
            toastOnUi("打开无障碍设置失败，请手动去系统设置里找");
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (deviceBridge != null) deviceBridge.notifyAccessibilityChange();
        // 用户刚在系统设置里授予悬浮窗权限返回时，把之前已勾选的机器人悬浮球真正拉起来。
        try {
            if (com.deepsleep.app.core.Store.INSTANCE.getBotFloatEnabled()
                    && BotFloatingService.canDrawOverlays(this)
                    && !BotFloatingService.isRunning()) {
                BotFloatingService.start(this);
            }
        } catch (Throwable ignored) {
            // 权限或服务状态异常时不影响主界面
        }
    }

    public void openMusicPlayer() {
        startActivity(new Intent(this, MusicActivity.class));
    }

    public void openQqBot() {
        startActivity(new Intent(this, com.deepsleep.app.qqofficial.QqOfficialActivity.class));
    }

    public void toastOnUi(final String message) {
        runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_SHORT).show());
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (musicReceiver != null) {
            try {
                unregisterReceiver(musicReceiver);
            } catch (Throwable ignored) {
                // ignore
            }
            musicReceiver = null;
        }
        if (deviceBridge != null) deviceBridge.destroy();
        if (webView != null) {
            webView.removeJavascriptInterface("DeepSleepAndroid");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
