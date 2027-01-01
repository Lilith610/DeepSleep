package com.deepsleep.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import androidx.core.content.ContextCompat;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * music.html ↔ 原生播放服务（MusicPlaybackService）的桥。
 * 页面里的“播放”全部交给前台服务：退出播放页甚至划掉任务后，音乐和通知栏都还在。
 */
public class MusicBridge {
    private final Activity activity;

    public MusicBridge(Activity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public boolean isAvailable() {
        return true;
    }

    @JavascriptInterface
    public void setQueue(String queueJson, int index) {
        Intent intent = new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_SET_QUEUE)
                .putExtra(MusicPlaybackService.EXTRA_QUEUE, queueJson)
                .putExtra(MusicPlaybackService.EXTRA_INDEX, index);
        start(intent);
    }

    @JavascriptInterface
    public void toggle() {
        send(MusicPlaybackService.ACTION_TOGGLE);
    }

    @JavascriptInterface
    public void next() {
        send(MusicPlaybackService.ACTION_NEXT);
    }

    @JavascriptInterface
    public void prev() {
        send(MusicPlaybackService.ACTION_PREV);
    }

    @JavascriptInterface
    public void seek(int ms) {
        if (!MusicPlaybackService.running) return;
        start(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_SEEK)
                .putExtra(MusicPlaybackService.EXTRA_POSITION, Math.max(0, ms)));
    }

    @JavascriptInterface
    public void setMode(int mode) {
        MusicPlaybackService.pendingMode = Math.max(0, Math.min(2, mode));
        if (!MusicPlaybackService.running) return;
        start(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_MODE)
                .putExtra(MusicPlaybackService.EXTRA_MODE, Math.max(0, Math.min(2, mode))));
    }

    @JavascriptInterface
    public void stop() {
        if (!MusicPlaybackService.running) return;
        send(MusicPlaybackService.ACTION_STOP);
    }

    @JavascriptInterface
    public String state() {
        return MusicPlaybackService.lastState;
    }

    /** 整首歌的歌词时间轴：[{t:毫秒,s:"歌词"}]，交给服务自己按进度滚动。 */
    @JavascriptInterface
    public void setLyrics(String lyricsJson) {
        String payload = lyricsJson == null ? "[]" : lyricsJson;
        // 服务可能还没被 setQueue 拉起来（歌词走缓存时会瞬间完成），先记下来别丢。
        if (!MusicPlaybackService.running) {
            MusicPlaybackService.pendingLyricsJson = payload;
            return;
        }
        start(new Intent(activity, MusicPlaybackService.class)
                .setAction(MusicPlaybackService.ACTION_SET_LYRICS)
                .putExtra(MusicPlaybackService.EXTRA_LYRICS, payload));
    }

    /** 歌词接口直连用：绕开 WebView 的 CORS 限制。 */
    @JavascriptInterface
    public String httpGet(String urlText) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(urlText);
            String protocol = url.getProtocol();
            if (!"https".equals(protocol) && !"http".equals(protocol)) {
                return "{\"error\":\"unsupported protocol\"}";
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(10000);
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
                    if (output.length() > 2 * 1024 * 1024) break;
                }
                return output.toString();
            }
        } catch (Throwable error) {
            String message = error.getMessage() == null ? "network error" : error.getMessage();
            return "{\"error\":\"" + message.replace("\"", "'") + "\"}";
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    @JavascriptInterface
    public boolean hasOverlayPermission() {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(activity);
    }

    /** 跳到系统的「显示在其他应用上方」授权页。 */
    @JavascriptInterface
    public void requestOverlayPermission() {
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + activity.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (Throwable ignored) {
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(intent);
                } catch (Throwable ignoredAgain) {
                    // ignore
                }
            }
        });
    }

    @JavascriptInterface
    public void pickLocalSongs() {
        activity.runOnUiThread(() -> {
            if (activity instanceof MusicActivity) {
                ((MusicActivity) activity).pickLocalSongs();
            }
        });
    }

    @JavascriptInterface
    public void openQueue() {
        Intent intent = new Intent(activity, MusicActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        intent.putExtra(MusicPlaybackService.EXTRA_OPEN_QUEUE, true);
        activity.startActivity(intent);
    }

    private void send(String action) {
        if (!MusicPlaybackService.running) return;
        start(new Intent(activity, MusicPlaybackService.class).setAction(action));
    }

    private void start(Intent intent) {
        try {
            if (MusicPlaybackService.running) {
                activity.startService(intent);
            } else if (MusicPlaybackService.ACTION_SET_QUEUE.equals(intent.getAction())) {
                ContextCompat.startForegroundService(activity, intent);
            }
        } catch (Throwable ignored) {
            try {
                activity.startService(intent);
            } catch (Throwable ignoredAgain) {
                // ignore
            }
        }
    }
}
