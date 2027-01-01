package com.deepsleep.app.qqofficial

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.ViewGroup
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/** QQ 官方机器人独立面板。视觉/交互全部在 assets/qqofficial 内，原生只负责安全桥接。 */
class QqOfficialActivity : Activity() {
    private var webView: WebView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    companion object { private const val REQ_FILE = 9001 }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        try {
            window.statusBarColor = Color.parseColor("#0D0B1A")
            window.navigationBarColor = Color.parseColor("#0D0B1A")
        } catch (_: Throwable) {}

        val root = FrameLayout(this)
        val web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0D0B1A"))
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        webView = web

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.databaseEnabled = true
        s.allowFileAccess = true
        s.allowContentAccess = true
        s.allowFileAccessFromFileURLs = true
        s.allowUniversalAccessFromFileURLs = true
        s.mediaPlaybackRequiresUserGesture = false
        s.setSupportZoom(false)
        s.setBuiltInZoomControls(false)
        s.setDisplayZoomControls(false)
        s.cacheMode = WebSettings.LOAD_DEFAULT
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW

        web.addJavascriptInterface(QqOfficialBridge(this), "DeepSleepQqOfficial")
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView?, callback: ValueCallback<Array<Uri>>?, params: FileChooserParams?): Boolean {
                try { fileCallback?.onReceiveValue(null) } catch (_: Throwable) {}
                fileCallback = callback
                val intent = params?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }
                return try {
                    startActivityForResult(intent, REQ_FILE)
                    true
                } catch (_: Throwable) {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = null
                    false
                }
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: android.webkit.WebResourceRequest?): Boolean {
                val url = request?.url?.toString().orEmpty()
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Throwable) {}
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                view?.evaluateJavascript("window.__DS_QQ_NATIVE__=true;window.dispatchEvent(new Event('ds-qq-ready'));", null)
            }
        }
        val section = intent?.getStringExtra("panel").orEmpty().trim()
        val hash = if (section.isBlank()) "" else "#" + Uri.encode(section)
        web.loadUrl("file:///android_asset/qqofficial/index.html" + hash)

        // 只要已有凭证，打开面板就确保前台服务在跑；任务被划掉时服务自身也会 START_STICKY。
        try {
            val cfg = QqOfficialConfig.load(this)
            if (cfg.optString("appId").isNotBlank() && cfg.optString("appSecret").isNotBlank()) {
                QqOfficialService.start(this)
            }
        } catch (_: Throwable) {}
    }

    override fun onResume() {
        super.onResume()
        try { webView?.evaluateJavascript("window.dispatchEvent(new Event('ds-theme'))", null) } catch (_: Throwable) {}
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_FILE) {
            val result = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            try { fileCallback?.onReceiveValue(result) } catch (_: Throwable) {}
            fileCallback = null
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onBackPressed() {
        finish()
    }

    override fun onDestroy() {
        try { fileCallback?.onReceiveValue(null) } catch (_: Throwable) {}
        fileCallback = null
        try {
            webView?.loadUrl("about:blank")
            webView?.removeAllViews()
            webView?.destroy()
        } catch (_: Throwable) {}
        webView = null
        super.onDestroy()
    }
}
