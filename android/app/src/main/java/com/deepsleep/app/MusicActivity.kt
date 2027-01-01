package com.deepsleep.app

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * 音乐页：直接内嵌纯前端 HTML（assets/www/music.html）。
 * 界面、登录（网易云扫码）、歌单全部由网页完成，播放交给 MusicPlaybackService，
 * 所以退出这个页面、甚至划掉任务后音乐和通知栏都还在。
 */
class MusicActivity : Activity() {

    companion object {
        private const val REQUEST_PICK_LOCAL = 2401
    }

    private var webView: WebView? = null
    private var pageLoaded = false
    private var pendingOpenQueue = false

    private val musicStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val state = intent?.getStringExtra(MusicPlaybackService.EXTRA_STATE) ?: return
            dispatchState(state)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = FrameLayout(this)
        val web = WebView(this)
        web.setBackgroundColor(android.graphics.Color.parseColor("#F4F5F9"))
        root.addView(web, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        setContentView(root)
        webView = web
        pendingOpenQueue = intent?.getBooleanExtra(MusicPlaybackService.EXTRA_OPEN_QUEUE, false) == true

        val settings: WebSettings = web.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        @Suppress("DEPRECATION")
        settings.allowFileAccessFromFileURLs = true
        @Suppress("DEPRECATION")
        settings.allowUniversalAccessFromFileURLs = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.userAgentString = settings.userAgentString + " DeepSleepMusic/1.0"

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

        web.addJavascriptInterface(MusicBridge(this), "DeepSleepMusic")

        web.webViewClient = object : WebViewClient() {
            @Suppress("DEPRECATION")
            override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
                if (url.startsWith("file://")) return false
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                    } catch (_: Throwable) {}
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                pageLoaded = true
                // 重新进入播放页时，把正在后台播放的状态同步回来
                dispatchState(MusicPlaybackService.lastState)
                if (pendingOpenQueue) {
                    pendingOpenQueue = false
                    view.evaluateJavascript(
                        "window.__dsOpenQueue && window.__dsOpenQueue();", null)
                }
            }
        }
        web.webChromeClient = WebChromeClient()

        web.setDownloadListener(DownloadListener { url, _, _, _, _ ->
            try {
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val req = DownloadManager.Request(Uri.parse(url))
                val name = "music_" + System.currentTimeMillis() + ".mp3"
                req.setTitle(name)
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                req.setDestinationInExternalPublicDir(android.os.Environment.DIRECTORY_DOWNLOADS, name)
                dm.enqueue(req)
                Toast.makeText(this, "开始下载到 Download 目录", Toast.LENGTH_SHORT).show()
            } catch (e: Throwable) {
                Toast.makeText(this, "下载失败：" + e.message, Toast.LENGTH_SHORT).show()
            }
        })

        web.loadUrl("file:///android_asset/www/music.html")
    }

    private fun dispatchState(state: String?) {
        val web = webView ?: return
        if (!pageLoaded || state.isNullOrEmpty() || state == "{}") return
        val script = "window.__dsMusicState && window.__dsMusicState("
        val quoted = org.json.JSONObject.quote(state)
        web.post { web.evaluateJavascript(script + quoted + ");", null) }
    }

    override fun onStart() {
        super.onStart()
        try {
            ContextCompat.registerReceiver(
                this,
                musicStateReceiver,
                IntentFilter(MusicPlaybackService.ACTION_STATE),
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
        } catch (_: Throwable) {
            try {
                @Suppress("DEPRECATION")
                registerReceiver(musicStateReceiver, IntentFilter(MusicPlaybackService.ACTION_STATE))
            } catch (_: Throwable) {}
        }
    }

    override fun onStop() {
        try {
            unregisterReceiver(musicStateReceiver)
        } catch (_: Throwable) {}
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(MusicPlaybackService.EXTRA_OPEN_QUEUE, false)) {
            if (pageLoaded) {
                webView?.evaluateJavascript("window.__dsOpenQueue && window.__dsOpenQueue();", null)
            } else {
                pendingOpenQueue = true
            }
        }
    }

    /** 用系统文件选择器选本地音频，拷进 App 私有目录后交给网页加到「本地音乐」。 */
    fun pickLocalSongs() {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "audio/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivityForResult(intent, REQUEST_PICK_LOCAL)
        } catch (_: Throwable) {
            try {
                val fallback = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "audio/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                startActivityForResult(Intent.createChooser(fallback, "选择本地歌曲"), REQUEST_PICK_LOCAL)
            } catch (_: Throwable) {
                Toast.makeText(this, "打不开文件选择器", Toast.LENGTH_SHORT).show()
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_PICK_LOCAL || resultCode != RESULT_OK || data == null) return
        val uris = ArrayList<Uri>()
        data.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) clip.getItemAt(i)?.uri?.let { uris.add(it) }
        }
        if (uris.isEmpty()) data.data?.let { uris.add(it) }
        if (uris.isEmpty()) return
        Thread {
            val result = JSONArray()
            for (uri in uris) {
                try {
                    val imported = importLocalSong(uri)
                    if (imported != null) result.put(imported)
                } catch (_: Throwable) {
                    // 单个文件失败不影响其它文件
                }
            }
            runOnUiThread {
                webView?.evaluateJavascript(
                    "window.__dsLocalSongs && window.__dsLocalSongs(" + result.toString() + ")", null)
                if (result.length() == 0) Toast.makeText(this, "没有导入成功的音频", Toast.LENGTH_SHORT).show()
            }
        }.start()
    }

    private fun importLocalSong(uri: Uri): JSONObject? {
        var display = "本地歌曲"
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (index >= 0) cursor.getString(index)?.let { if (it.isNotBlank()) display = it }
                }
            }
        } catch (_: Throwable) {}

        var title = display.substringBeforeLast('.')
        var artist = "本地音乐"
        var duration = 0
        var retriever: MediaMetadataRetriever? = null
        try {
            retriever = MediaMetadataRetriever()
            retriever.setDataSource(this, uri)
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE)?.let { if (it.isNotBlank()) title = it }
            retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST)?.let { if (it.isNotBlank()) artist = it }
            duration = (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L).toInt() / 1000
        } catch (_: Throwable) {
            // 读不到标签就用文件名
        } finally {
            try { retriever?.release() } catch (_: Throwable) {}
        }

        val safeName = display.replace(Regex("[\\\\/:*?\"<>|]"), "_").ifBlank { "local_${System.currentTimeMillis()}.mp3" }
        val dir = File(filesDir, "local_music").apply { if (!exists()) mkdirs() }
        val target = File(dir, safeName)
        contentResolver.openInputStream(uri)?.use { input ->
            target.outputStream().use { output -> input.copyTo(output) }
        } ?: return null
        val id = "local-" + Integer.toHexString((safeName + "_" + target.length()).hashCode())

        return JSONObject().apply {
            put("id", id)
            put("name", title)
            put("artist", artist)
            put("album", "")
            put("pic", "")
            put("duration", duration)
            put("kind", "local")
            put("local", true)
            put("url", Uri.fromFile(target).toString())
        }
    }

    override fun onResume() {
        super.onResume()
        if (MusicPlaybackService.running) {
            try {
                startService(Intent(this, MusicPlaybackService::class.java)
                    .setAction(MusicPlaybackService.ACTION_REFRESH))
            } catch (_: Throwable) {}
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 2301)
        }
    }

    override fun onBackPressed() {
        val web = webView
        if (web != null && web.canGoBack()) web.goBack() else super.onBackPressed()
    }

    override fun onDestroy() {
        webView?.let {
            it.loadUrl("about:blank")
            it.destroy()
        }
        webView = null
        super.onDestroy()
    }
}
