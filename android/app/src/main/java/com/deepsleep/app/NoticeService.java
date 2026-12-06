package com.deepsleep.app;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.os.Build;

import org.json.JSONArray;

/**
 * 后台定时拉公告：App 没打开也能收到「有新版本 / 宿主发通知」。
 * 6 小时一轮，只走网络，不驻留进程，省电。
 */
public class NoticeService extends JobService {

    static final int JOB_ID = 4801;

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(() -> {
            try {
                JSONArray items = NoticeCenter.load(getApplicationContext());
                NoticeCenter.notifyNew(getApplicationContext(), items);
            } catch (Throwable ignored) {
                // 没网/拉不到就等下一轮
            } finally {
                jobFinished(params, false);
            }
        }, "ds-notice-job").start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return false;
    }

    /** 首次启动或升级后调用；重复调用是安全的。 */
    static void schedule(android.content.Context context) {
        try {
            android.app.job.JobScheduler scheduler =
                    (android.app.job.JobScheduler) context.getSystemService(android.content.Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            for (android.app.job.JobInfo info : scheduler.getAllPendingJobs()) {
                if (info.getId() == JOB_ID) return;
            }
            android.content.ComponentName component = new android.content.ComponentName(context, NoticeService.class);
            android.app.job.JobInfo.Builder builder = new android.app.job.JobInfo.Builder(JOB_ID, component)
                    .setRequiredNetworkType(android.app.job.JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(6 * 60 * 60 * 1000L);
            if (Build.VERSION.SDK_INT >= 28) builder.setPersisted(true);
            scheduler.schedule(builder.build());
        } catch (Throwable ignored) {
            // 某些 ROM 限制 JobScheduler，失败也不影响 App 内公告
        }
    }
}
