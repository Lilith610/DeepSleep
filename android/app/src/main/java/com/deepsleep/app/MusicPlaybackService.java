package com.deepsleep.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.MediaDescription;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import com.deepsleep.app.core.Store;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 前台音乐服务：让在线音乐在退出播放器/退出应用后继续播放，
 * 并在通知栏提供上一首、播放/暂停、下一首和播放列表；
 * 拿到「显示在其他应用上方」权限后，还会挂一个灵动岛式的悬浮播放胶囊。
 */
public class MusicPlaybackService extends Service {
    public static final String ACTION_SET_QUEUE = "com.deepsleep.app.music.SET_QUEUE";
    public static final String ACTION_TOGGLE = "com.deepsleep.app.music.TOGGLE";
    public static final String ACTION_NEXT = "com.deepsleep.app.music.NEXT";
    public static final String ACTION_PREV = "com.deepsleep.app.music.PREV";
    public static final String ACTION_SEEK = "com.deepsleep.app.music.SEEK";
    public static final String ACTION_VOLUME = "com.deepsleep.app.music.VOLUME";
    public static final String ACTION_STOP = "com.deepsleep.app.music.STOP";
    public static final String ACTION_STATE = "com.deepsleep.app.music.STATE";
    public static final String ACTION_MODE = "com.deepsleep.app.music.MODE";
    public static final String ACTION_CYCLE_MODE = "com.deepsleep.app.music.CYCLE_MODE";
    public static final String ACTION_REFRESH = "com.deepsleep.app.music.REFRESH";
    public static final String ACTION_SET_LYRICS = "com.deepsleep.app.music.SET_LYRICS";
    public static final String ACTION_SET_LYRIC = "com.deepsleep.app.music.SET_LYRIC";
    public static final String ACTION_PLAY_INDEX = "com.deepsleep.app.music.PLAY_INDEX";

    public static final String EXTRA_QUEUE = "queue";
    public static final String EXTRA_INDEX = "index";
    public static final String EXTRA_POSITION = "position";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_STATE = "state";
    public static final String EXTRA_MODE = "mode";
    public static final String EXTRA_OPEN_QUEUE = "openQueue";
    public static final String EXTRA_LYRICS = "lyrics";
    public static final String EXTRA_LYRIC = "lyric";

    private static final String CHANNEL_ID = "deepsleep_music";
    private static final String PLAYLIST_CHANNEL_ID = "deepsleep_playlist";
    private static final int NOTIFICATION_ID = 4107;
    private static final int PLAYLIST_NOTIFICATION_ID = 4108;
    private static final String GROUP_KEY = "deepsleep_music";
    private static final int[] PLAYLIST_ROWS = {
            R.id.plRow1, R.id.plRow2, R.id.plRow3, R.id.plRow4, R.id.plRow5, R.id.plRow6
    };
    private static final int MAX_TITLE = 60;

    public static volatile String lastState = "{}";
    /** 服务是否已经跑起来（避免对未启动的服务用 startForegroundService 触发崩溃）。 */
    public static volatile boolean running = false;
    /** 服务没跑时先把模式记下来，等真正开始播放时再套用。 */
    public static volatile int pendingMode = 0;
    /** 服务还没起来时网页先发来的歌词，等队列建好再套用。 */
    public static volatile String pendingLyricsJson = null;

    /** 0=顺序播放 1=单曲循环 2=随机播放 */
    private volatile int playMode = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Track> queue = new ArrayList<>();
    private MediaPlayer player;
    private MediaSession session;
    private int index = -1;
    private int urlIndex = 0;
    private boolean prepared = false;
    private boolean playing = false;
    private int durationMs = 0;
    private String errorMessage = "";
    private String currentLyric = "";
    private String lyricTrackId = "";
    private final List<LyricLine> lyricLines = new ArrayList<>();
    private MusicOverlay overlay;
    private Bitmap currentCover;
    private String coverUrlFor = "";
    private int coverRequestSeq = 0;
    private final ExecutorService coverExecutor = Executors.newSingleThreadExecutor();

    private int tickCount = 0;
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (player != null && prepared) {
                refreshLyric();
                tickCount += 1;
                if (tickCount % 2 == 0) broadcastState();
                syncOverlay();
                handler.postDelayed(this, 250);
            }
        }
    };

    private static class LyricLine {
        long time;
        String text;
    }

    public static class Track {
        String id = "";
        String title = "";
        String artist = "";
        String album = "";
        String cover = "";
        String url = "";
        String kind = "";
        int durationSec = 0;
        List<String> urls = new ArrayList<>();

        static Track fromJson(JSONObject object) {
            Track track = new Track();
            track.id = object.optString("id", "");
            track.title = object.optString("title", object.optString("name", "未知歌曲"));
            track.artist = object.optString("artist", "");
            track.album = object.optString("album", "");
            track.cover = object.optString("cover", object.optString("pic", ""));
            track.url = object.optString("url", "");
            track.kind = object.optString("kind", "");
            track.durationSec = object.optInt("duration", object.optInt("durationSec", 0));
            JSONArray urls = object.optJSONArray("urls");
            if (urls != null) {
                for (int i = 0; i < urls.length(); i++) {
                    String value = urls.optString(i, "");
                    if (!value.isEmpty()) track.urls.add(value);
                }
            }
            return track;
        }

        JSONObject toJson() {
            JSONObject object = new JSONObject();
            try {
                object.put("id", id);
                object.put("title", title);
                object.put("name", title);
                object.put("artist", artist);
                object.put("album", album);
                object.put("cover", cover);
                object.put("pic", cover);
                object.put("url", url);
                object.put("kind", kind);
                object.put("duration", durationSec);
                object.put("remote", true);
                object.put("preview", false);
                JSONArray arr = new JSONArray();
                for (String item : urls) arr.put(item);
                object.put("urls", arr);
            } catch (Exception ignored) {
                // ignore
            }
            return object;
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = true;
        Store.INSTANCE.init(this);
        createChannel();
        session = new MediaSession(this, "DeepSleepMusic");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(); }
            @Override public void onSkipToNext() { next(); }
            @Override public void onSkipToPrevious() { previous(); }
            @Override public void onSeekTo(long pos) { seekTo((int) pos); }
            @Override public void onStop() { stopPlayback(); }
            @Override public void onSkipToQueueItem(long id) {
                if (queue.isEmpty()) return;
                index = (int) Math.max(0, Math.min(queue.size() - 1, id));
                playIndex();
            }
        });
        session.setSessionActivity(openQueueIntent());
        session.setActive(true);
        overlay = MusicOverlay.get(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_STICKY;
        String action = intent.getAction();
        try {
            if (!ACTION_SET_QUEUE.equals(action) && queue.isEmpty()) {
                if (ACTION_SET_LYRICS.equals(action)) {
                    pendingLyricsJson = intent.getStringExtra(EXTRA_LYRICS);
                    return START_STICKY;
                }
                // 没有队列时收到切模式/进度之类的指令：直接退出，不要挂着前台服务。
                stopSelf();
                return START_NOT_STICKY;
            }
            if (ACTION_SET_QUEUE.equals(action)) {
                setQueue(intent.getStringExtra(EXTRA_QUEUE), intent.getIntExtra(EXTRA_INDEX, 0));
            } else if (ACTION_TOGGLE.equals(action)) {
                if (playing) pause(); else resume();
            } else if (ACTION_NEXT.equals(action)) {
                next();
            } else if (ACTION_PREV.equals(action)) {
                previous();
            } else if (ACTION_SEEK.equals(action)) {
                seekTo(intent.getIntExtra(EXTRA_POSITION, 0));
            } else if (ACTION_VOLUME.equals(action)) {
                setVolume(intent.getFloatExtra(EXTRA_VOLUME, 0.8f));
            } else if (ACTION_MODE.equals(action)) {
                setPlayMode(intent.getIntExtra(EXTRA_MODE, 0));
            } else if (ACTION_CYCLE_MODE.equals(action)) {
                setPlayMode((playMode + 1) % 3);
            } else if (ACTION_REFRESH.equals(action)) {
                syncOverlay();
            } else if (ACTION_PLAY_INDEX.equals(action)) {
                int target = intent.getIntExtra(EXTRA_INDEX, -1);
                if (target >= 0 && target < queue.size()) {
                    index = target;
                    playIndex();
                }
            } else if (ACTION_SET_LYRICS.equals(action)) {
                setLyrics(intent.getStringExtra(EXTRA_LYRICS));
            } else if (ACTION_SET_LYRIC.equals(action)) {
                currentLyric = intent.getStringExtra(EXTRA_LYRIC);
                if (currentLyric == null) currentLyric = "";
                if (index >= 0 && index < queue.size()) {
                    Track track = queue.get(index);
                    updateMetadata(track);
                    updateNotification(track, playing);
                }
                syncOverlay();
                broadcastState();
            } else if (ACTION_STOP.equals(action)) {
                stopPlayback();
            }
        } catch (Throwable error) {
            errorMessage = error.getMessage() == null ? "播放服务异常" : error.getMessage();
            broadcastState();
        }
        return START_STICKY;
    }

    private void setQueue(String json, int startIndex) {
        queue.clear();
        try {
            JSONArray array = new JSONArray(json == null ? "[]" : json);
            for (int i = 0; i < array.length(); i++) {
                JSONObject object = array.optJSONObject(i);
                if (object != null) queue.add(Track.fromJson(object));
            }
        } catch (Exception ignored) {
            // ignore malformed queue
        }
        if (queue.isEmpty()) {
            stopPlayback();
            return;
        }
        index = Math.max(0, Math.min(startIndex, queue.size() - 1));
        if (pendingMode != 0) {
            playMode = pendingMode;
            pendingMode = 0;
        }
        updateSessionQueue();
        // 先用占位通知进前台，避免网络慢时超过 5 秒被判 startForeground 超时而闪退。
        try {
            ensureForeground(queue.get(index), false);
        } catch (Throwable ignored) {
            // ignore
        }
        playIndex();
    }

    private void playIndex() {
        if (queue.isEmpty()) return;
        index = (index + queue.size()) % queue.size();
        Track track = queue.get(index);
        errorMessage = "";
        prepared = false;
        playing = false;
        urlIndex = 0;
        durationMs = track.durationSec * 1000;
        if (!track.id.equals(lyricTrackId)) {
            currentLyric = "";
            lyricLines.clear();
            lyricTrackId = "";
        }
        tickCount = 0;
        loadCover(track);
        ensureForeground(track, false);
        startTrack(track);
        updatePlaylistNotification();
        String pending = pendingLyricsJson;
        pendingLyricsJson = null;
        if (pending != null && !pending.isEmpty() && !"[]".equals(pending)) {
            setLyrics(pending);
        }
        broadcastState();
        syncOverlay();
    }

    private List<String> urlsFor(Track track) {
        Set<String> all = new LinkedHashSet<>();
        if (track.url != null && !track.url.isEmpty()) all.add(track.url);
        all.addAll(track.urls);
        return new ArrayList<>(all);
    }

    /** 从当前候选地址起播；失败时由 error 回调切到下一个候选。 */
    private void startTrack(Track track) {
        List<String> urls = urlsFor(track);
        if (urls.isEmpty()) {
            prepared = false;
            playing = false;
            errorMessage = "没有可播放的音频源";
            updateNotification(track, false);
            broadcastState();
            syncOverlay();
            return;
        }
        releasePlayer();
        prepared = false;
        playing = false;
        String source = urls.get(Math.max(0, Math.min(urlIndex, urls.size() - 1)));
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build());
            player.setVolume(0.8f, 0.8f);
            Uri uri = Uri.parse(source);
            java.util.Map<String, String> headers = new java.util.HashMap<>();
            headers.put("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36");
            headers.put("Referer", "https://music.163.com/");
            player.setDataSource(this, uri, headers);
            player.setOnPreparedListener(mp -> {
                prepared = true;
                durationMs = mp.getDuration();
                updateMetadata(track);
                mp.start();
                playing = true;
                handler.removeCallbacks(ticker);
                ticker.run();
                updateNotification(track, true);
                broadcastState();
                syncOverlay();
            });
            player.setOnCompletionListener(mp -> {
                if (playMode == 1) {
                    try {
                        mp.seekTo(0);
                        mp.start();
                        playing = true;
                        updateMetadata(track);
                        updateNotification(track, true);
                        broadcastState();
                        syncOverlay();
                    } catch (Throwable ignored) {
                        next();
                    }
                    return;
                }
                next();
            });
            player.setOnErrorListener((mp, what, extra) -> {
                prepared = false;
                playing = false;
                if (urlIndex + 1 < urls.size()) {
                    urlIndex += 1;
                    startTrack(track);
                    return true;
                }
                errorMessage = "播放失败，换一首试试";
                updateNotification(track, false);
                broadcastState();
                syncOverlay();
                return true;
            });
            player.prepareAsync();
            updateMetadata(track);
            updateNotification(track, false);
            broadcastState();
            syncOverlay();
        } catch (Throwable error) {
            prepared = false;
            playing = false;
            if (urlIndex + 1 < urls.size()) {
                urlIndex += 1;
                startTrack(track);
                return;
            }
            errorMessage = error.getMessage() == null ? "播放失败" : error.getMessage();
            updateNotification(track, false);
            broadcastState();
            syncOverlay();
        }
    }

    private void resume() {
        if (player == null || !prepared) {
            if (!queue.isEmpty()) playIndex();
            return;
        }
        try {
            player.start();
            playing = true;
            ticker.run();
            updateMetadata(queue.get(index));
            updateNotification(queue.get(index), true);
            broadcastState();
            syncOverlay();
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void pause() {
        if (player != null && prepared && player.isPlaying()) {
            player.pause();
        }
        playing = false;
        handler.removeCallbacks(ticker);
        if (index >= 0 && index < queue.size()) {
            Track track = queue.get(index);
            updateMetadata(track);
            updateNotification(track, false);
            syncOverlay();
        }
        broadcastState();
    }

    private void setPlayMode(int mode) {
        playMode = Math.max(0, Math.min(2, mode));
        if (index >= 0 && index < queue.size()) {
            updateNotification(queue.get(index), playing);
            updatePlaylistNotification();
            syncOverlay();
        }
        broadcastState();
    }

    private String modeLabel() {
        if (playMode == 1) return "单曲循环";
        if (playMode == 2) return "随机播放";
        return "顺序播放";
    }

    private void next() {
        if (queue.isEmpty()) return;
        if (playMode == 1) {
            // 单曲循环：重播当前
            if (player != null && prepared) {
                player.seekTo(0);
                player.start();
                playing = true;
                updateMetadata(queue.get(index));
                updateNotification(queue.get(index), true);
                broadcastState();
                syncOverlay();
                return;
            }
        } else if (playMode == 2 && queue.size() > 1) {
            int pick = index;
            for (int attempt = 0; attempt < 12 && pick == index; attempt++) {
                pick = (int) (Math.random() * queue.size());
            }
            index = pick;
            playIndex();
            return;
        }
        index = (index + 1) % queue.size();
        playIndex();
    }

    private void previous() {
        if (queue.isEmpty()) return;
        if (player != null && prepared && player.getCurrentPosition() > 3000) {
            seekTo(0);
            return;
        }
        if (playMode == 2 && queue.size() > 1) {
            int pick = index;
            for (int attempt = 0; attempt < 12 && pick == index; attempt++) {
                pick = (int) (Math.random() * queue.size());
            }
            index = pick;
            playIndex();
            return;
        }
        index = (index - 1 + queue.size()) % queue.size();
        playIndex();
    }

    private int positionMs() {
        try {
            if (player != null && prepared) return player.getCurrentPosition();
        } catch (Throwable ignored) {
            // ignore
        }
        return 0;
    }

    private void seekTo(int ms) {
        if (player != null && prepared) {
            player.seekTo(Math.max(0, ms));
            if (index >= 0 && index < queue.size()) updateMetadata(queue.get(index));
            broadcastState();
            syncOverlay();
        }
    }

    private void setVolume(float volume) {
        if (player != null) {
            float value = Math.max(0f, Math.min(1f, volume));
            player.setVolume(value, value);
        }
    }

    private void updateSessionQueue() {
        try {
            List<MediaSession.QueueItem> items = new ArrayList<>();
            for (int i = 0; i < queue.size(); i++) {
                Track track = queue.get(i);
                MediaDescription description = new MediaDescription.Builder()
                        .setMediaId(String.valueOf(i))
                        .setTitle(track.title)
                        .setSubtitle(track.artist)
                        .build();
                items.add(new MediaSession.QueueItem(description, i));
            }
            session.setQueue(items);
            session.setQueueTitle("播放队列");
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void setLyrics(String json) {
        lyricLines.clear();
        lyricTrackId = "";
        try {
            String raw = json == null ? "[]" : json.trim();
            JSONArray array;
            if (raw.startsWith("{")) {
                JSONObject wrapper = new JSONObject(raw);
                lyricTrackId = wrapper.optString("id", "");
                array = wrapper.optJSONArray("lines");
            } else {
                array = new JSONArray(raw);
            }
            if (array != null) {
                for (int i = 0; i < array.length(); i++) {
                    JSONObject item = array.optJSONObject(i);
                    if (item == null) continue;
                    String text = item.optString("s", item.optString("text", ""));
                    if (text.isEmpty()) continue;
                    LyricLine line = new LyricLine();
                    line.time = item.optLong("t", item.optLong("time", 0));
                    line.text = text;
                    lyricLines.add(line);
                }
            }
        } catch (Throwable ignored) {
            // ignore malformed lyrics
        }
        refreshLyric();
    }

    private String lyricAt(int positionMs) {
        if (lyricLines.isEmpty()) return "";
        String found = "";
        long position = Math.max(0, positionMs);
        for (LyricLine line : lyricLines) {
            if (line.time <= position) found = line.text;
            else break;
        }
        return found;
    }

    private void refreshLyric() {
        String next = lyricAt(positionMs());
        if (next.equals(currentLyric)) return;
        currentLyric = next;
        if (index >= 0 && index < queue.size()) {
            Track track = queue.get(index);
            updateMetadata(track);
            updateNotification(track, playing);
        }
        syncOverlay();
        broadcastState();
    }

    private void updateMetadata(Track track) {
        try {
            MediaMetadata.Builder builder = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, track.album)
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, track.title)
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, track.artist)
                    .putString(MediaMetadata.METADATA_KEY_DISPLAY_DESCRIPTION,
                            currentLyric == null ? "" : currentLyric)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            if (currentCover != null && track.cover != null && track.cover.equals(coverUrlFor)) {
                builder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, currentCover);
                builder.putBitmap(MediaMetadata.METADATA_KEY_ART, currentCover);
            }
            session.setMetadata(builder.build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO
                    | PlaybackState.ACTION_SKIP_TO_QUEUE_ITEM | PlaybackState.ACTION_STOP;
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                            positionMs(), playing ? 1f : 0f)
                    .build());
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void loadCover(Track track) {
        String url = track.cover == null ? "" : track.cover;
        if (url.equals(coverUrlFor)) return;
        coverUrlFor = url;
        currentCover = null;
        coverRequestSeq += 1;
        final int seq = coverRequestSeq;
        if (url.isEmpty()) {
            updateMetadata(track);
            updateNotification(track, playing);
            syncOverlay();
            return;
        }
        coverExecutor.execute(() -> {
            Bitmap bitmap = downloadBitmap(url);
            if (seq != coverRequestSeq) return;
            currentCover = bitmap;
            handler.post(() -> {
                if (seq != coverRequestSeq || queue.isEmpty()) return;
                Track now = queue.get(Math.max(0, Math.min(queue.size() - 1, index)));
                updateMetadata(now);
                updateNotification(now, playing);
                syncOverlay();
            });
        });
    }

    private Bitmap downloadBitmap(String url) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(8000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36");
            connection.setRequestProperty("Referer", "https://music.163.com/");
            try (InputStream input = connection.getInputStream()) {
                return BitmapFactory.decodeStream(input);
            }
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void ensureForeground(Track track, boolean isPlaying) {
        Notification notification = buildNotification(track, isPlaying);
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void updateNotification(Track track, boolean isPlaying) {
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && track != null) manager.notify(NOTIFICATION_ID, buildNotification(track, isPlaying));
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private Notification buildNotification(Track track, boolean isPlaying) {
        PendingIntent contentIntent = openQueueIntent();

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }
        String title = track == null ? "DeepSleep 音乐" : track.title;
        String artist = track == null ? "准备播放" : track.artist;
        String secondLine = (currentLyric == null || currentLyric.isEmpty()) ? artist : currentLyric;
        builder.setSmallIcon(R.drawable.ic_music)
                .setContentTitle(trim(title, MAX_TITLE))
                .setContentText(trim(secondLine, MAX_TITLE))
                .setContentIntent(contentIntent)
                .setOngoing(isPlaying)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_previous, "上一首",
                        servicePending(ACTION_PREV)).build())
                .addAction(new Notification.Action.Builder(
                        isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        isPlaying ? "暂停" : "播放", servicePending(ACTION_TOGGLE)).build())
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_media_next, "下一首",
                        servicePending(ACTION_NEXT)).build())
                .addAction(new Notification.Action.Builder(
                        Icon.createWithResource(this,
                                playMode == 1 ? R.drawable.ic_repeat_one
                                        : playMode == 2 ? R.drawable.ic_shuffle
                                        : R.drawable.ic_repeat),
                        modeLabel(), servicePending(ACTION_CYCLE_MODE)).build())
                .addAction(new Notification.Action.Builder(
                        android.R.drawable.ic_menu_close_clear_cancel, "关闭",
                        servicePending(ACTION_STOP)).build());
        if (currentCover != null && track != null && track.cover != null
                && track.cover.equals(coverUrlFor)) {
            builder.setLargeIcon(currentCover);
        }
        if (Build.VERSION.SDK_INT >= 21) {
            builder.setStyle(new Notification.MediaStyle()
                    .setMediaSession(session.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2));
        }
        return builder.build();
    }

    private void updatePlaylistNotification() {
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager == null || queue.isEmpty()) return;
            RemoteViews views = new RemoteViews(getPackageName(), R.layout.notification_playlist);
            views.setTextViewText(R.id.plTitle, "播放列表 · " + queue.size() + " 首");
            int rows = PLAYLIST_ROWS.length;
            int start = Math.max(0, Math.min(index - rows / 2, Math.max(0, queue.size() - rows)));
            for (int i = 0; i < rows; i++) {
                int rowId = PLAYLIST_ROWS[i];
                int target = start + i;
                if (target >= queue.size()) {
                    views.setViewVisibility(rowId, View.GONE);
                    continue;
                }
                views.setViewVisibility(rowId, View.VISIBLE);
                Track track = queue.get(target);
                String prefix = target == index ? "▶ " : (target + 1) + ". ";
                views.setTextViewText(rowId, prefix + track.title + (track.artist.isEmpty() ? "" : " — " + track.artist));
                views.setTextColor(rowId, target == index ? 0xFFFFB3E0 : 0xD9FFFFFF);
                Intent play = new Intent(this, MusicPlaybackService.class)
                        .setAction(ACTION_PLAY_INDEX)
                        .putExtra(EXTRA_INDEX, target);
                PendingIntent pending = PendingIntent.getService(this, 500 + i, play,
                        PendingIntent.FLAG_UPDATE_CURRENT | pendingFlags());
                views.setOnClickPendingIntent(rowId, pending);
            }
            String more = queue.size() > rows ? "共 " + queue.size() + " 首，点歌名直接播放；完整列表在 App 内" : "点歌名直接播放";
            views.setTextViewText(R.id.plMore, more);

            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(this, PLAYLIST_CHANNEL_ID)
                    : new Notification.Builder(this);
            builder.setSmallIcon(R.drawable.ic_music)
                    .setContentTitle("播放列表")
                    .setContentText("共 " + queue.size() + " 首 · 点开直接切歌")
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setShowWhen(false)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                        .setCustomBigContentView(views)
                    .setStyle(new Notification.DecoratedCustomViewStyle());
            manager.notify(PLAYLIST_NOTIFICATION_ID, builder.build());
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private PendingIntent openQueueIntent() {
        Intent openIntent = new Intent(this, MusicActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(this, 1, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | pendingFlags());
    }

    private PendingIntent servicePending(String action) {
        Intent intent = new Intent(this, MusicPlaybackService.class).setAction(action);
        return PendingIntent.getService(this, action.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | pendingFlags());
    }

    private static int pendingFlags() {
        return Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
    }

    private static String trim(String value, int max) {
        if (value == null) return "";
        return value.length() > max ? value.substring(0, max - 1) + "…" : value;
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "音乐播放",
                NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("显示正在播放的歌曲并提供播放控制");
        channel.setShowBadge(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
        NotificationChannel listChannel = new NotificationChannel(PLAYLIST_CHANNEL_ID, "播放列表",
                NotificationManager.IMPORTANCE_LOW);
        listChannel.setDescription("在通知栏里展开歌曲列表并直接切歌");
        listChannel.setShowBadge(false);
        listChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(listChannel);
    }

    private void syncOverlay() {
        try {
            if (overlay == null) overlay = MusicOverlay.get(this);
            if (!Store.INSTANCE.getIslandEnabled() || !overlay.canShow()
                    || queue.isEmpty() || index < 0 || index >= queue.size()) {
                overlay.hideMusic();
                return;
            }
            Track track = queue.get(index);
            String line = currentLyric == null ? "" : currentLyric;
            overlay.showOrUpdate(line, currentCover, playing);
        } catch (Throwable ignored) {
            // 悬浮窗失败不影响播放
        }
    }

    private void broadcastState() {
        try {
            JSONObject state = new JSONObject();
            state.put("playing", playing);
            state.put("position", positionMs());
            state.put("duration", durationMs);
            state.put("index", index);
            state.put("error", errorMessage);
            state.put("mode", playMode);
            state.put("modeLabel", modeLabel());
            state.put("lyric", currentLyric == null ? "" : currentLyric);
            JSONArray tracks = new JSONArray();
            for (Track track : queue) tracks.put(track.toJson());
            state.put("queue", tracks);
            lastState = state.toString();
            Intent intent = new Intent(ACTION_STATE);
            intent.setPackage(getPackageName());
            intent.putExtra(EXTRA_STATE, lastState);
            sendBroadcast(intent);
        } catch (Throwable ignored) {
            // ignore
        }
    }

    private void releasePlayer() {
        handler.removeCallbacks(ticker);
        if (player != null) {
            try {
                player.reset();
                player.release();
            } catch (Throwable ignored) {
                // ignore
            }
            player = null;
        }
    }

    private void stopPlayback() {
        releasePlayer();
        playing = false;
        prepared = false;
        if (overlay != null) overlay.hideMusic();
        try {
            session.setActive(false);
        } catch (Throwable ignored) {
            // ignore
        }
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.cancel(PLAYLIST_NOTIFICATION_ID);
        } catch (Throwable ignored) {
            // ignore
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        if (overlay != null) overlay.hideMusic();
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) manager.cancel(PLAYLIST_NOTIFICATION_ID);
        } catch (Throwable ignored) {
            // ignore
        }
        releasePlayer();
        if (session != null) {
            try {
                session.release();
            } catch (Throwable ignored) {
                // ignore
            }
            session = null;
        }
        coverExecutor.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
