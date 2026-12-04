package com.deepsleep.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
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

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

/**
 * 前台音乐服务：让在线音乐在退出播放器/退出应用后继续播放，
 * 并在通知栏提供上一首、播放/暂停、下一首和关闭。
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

    public static final String EXTRA_QUEUE = "queue";
    public static final String EXTRA_INDEX = "index";
    public static final String EXTRA_POSITION = "position";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_STATE = "state";
    public static final String EXTRA_MODE = "mode";

    private static final String CHANNEL_ID = "deepsleep_music";
    private static final int NOTIFICATION_ID = 4107;
    private static final int MAX_TITLE = 60;

    public static volatile String lastState = "{}";
    /** 服务是否已经跑起来（避免对未启动的服务用 startForegroundService 触发崩溃）。 */
    public static volatile boolean running = false;
    /** 服务没跑时先把模式记下来，等真正开始播放时再套用。 */
    public static volatile int pendingMode = 0;

    /** 0=顺序播放 1=单曲循环 2=随机播放 */
    private volatile int playMode = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final List<Track> queue = new ArrayList<>();
    private MediaPlayer player;
    private MediaSession session;
    private int index = -1;
    private boolean prepared = false;
    private boolean playing = false;
    private int durationMs = 0;
    private String errorMessage = "";
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (player != null && prepared) {
                broadcastState();
                handler.postDelayed(this, 1000);
            }
        }
    };

    public static class Track {
        String id = "";
        String title = "";
        String artist = "";
        String album = "";
        String cover = "";
        String url = "";

        static Track fromJson(JSONObject object) {
            Track track = new Track();
            track.id = object.optString("id", "");
            track.title = object.optString("title", "未知歌曲");
            track.artist = object.optString("artist", "");
            track.album = object.optString("album", "");
            track.cover = object.optString("cover", "");
            track.url = object.optString("url", "");
            return track;
        }

        JSONObject toJson() {
            JSONObject object = new JSONObject();
            try {
                object.put("id", id);
                object.put("title", title);
                object.put("artist", artist);
                object.put("album", album);
                object.put("cover", cover);
                object.put("url", url);
                object.put("remote", true);
                object.put("preview", false);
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
        createChannel();
        session = new MediaSession(this, "DeepSleepMusic");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(); }
            @Override public void onSkipToNext() { next(); }
            @Override public void onSkipToPrevious() { previous(); }
            @Override public void onSeekTo(long pos) { seekTo((int) pos); }
            @Override public void onStop() { stopPlayback(); }
        });
        session.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_STICKY;
        String action = intent.getAction();
        try {
            if (!ACTION_SET_QUEUE.equals(action) && queue.isEmpty()) {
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
        durationMs = 0;
        releasePlayer();
        ensureForeground(track, false);
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build());
            player.setVolume(0.8f, 0.8f);
            if (track.url == null || track.url.isEmpty()) {
                throw new IllegalArgumentException("没有可播放的音频源");
            }
            Uri uri = Uri.parse(track.url);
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
            });
            player.setOnCompletionListener(mp -> {
                if (playMode == 1) {
                    try {
                        mp.seekTo(0);
                        mp.start();
                        playing = true;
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
                errorMessage = "播放失败，换一首试试";
                updateNotification(track, false);
                broadcastState();
                return true;
            });
            player.prepareAsync();
            updateMetadata(track);
            updateNotification(track, false);
            broadcastState();
        } catch (Throwable error) {
            prepared = false;
            playing = false;
            errorMessage = error.getMessage() == null ? "播放失败" : error.getMessage();
            updateNotification(track, false);
            broadcastState();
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
            updateNotification(queue.get(index), true);
            broadcastState();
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
        if (index >= 0 && index < queue.size()) updateNotification(queue.get(index), false);
        broadcastState();
    }

    private void setPlayMode(int mode) {
        playMode = Math.max(0, Math.min(2, mode));
        if (index >= 0 && index < queue.size()) updateNotification(queue.get(index), playing);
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
            broadcastState();
        }
    }

    private void setVolume(float volume) {
        if (player != null) {
            float value = Math.max(0f, Math.min(1f, volume));
            player.setVolume(value, value);
        }
    }

    private void updateMetadata(Track track) {
        try {
            session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, track.title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, track.artist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, track.album)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs)
                    .build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO
                    | PlaybackState.ACTION_STOP;
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                            positionMs(), playing ? 1f : 0f)
                    .build());
        } catch (Throwable ignored) {
            // ignore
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
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | pendingFlags());

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            builder = new Notification.Builder(this, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(this);
        }
        String title = track == null ? "DeepSleep 音乐" : track.title;
        String artist = track == null ? "准备播放" : track.artist;
        builder.setSmallIcon(R.drawable.ic_music)
                .setContentTitle(trim(title, MAX_TITLE))
                .setContentText(trim(artist, MAX_TITLE))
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
        if (Build.VERSION.SDK_INT >= 21) {
            builder.setStyle(new Notification.MediaStyle()
                    .setMediaSession(session.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2));
        }
        return builder.build();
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
        manager.createNotificationChannel(channel);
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
        try {
            session.setActive(false);
        } catch (Throwable ignored) {
            // ignore
        }
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        releasePlayer();
        if (session != null) {
            try {
                session.release();
            } catch (Throwable ignored) {
                // ignore
            }
            session = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
