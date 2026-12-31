package com.orbit.companion;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import java.util.concurrent.FutureTask;

/** A short, read-only synchronization window managed by Android. */
public final class BackgroundSync extends JobService {
    private static final int JOB_ID=48731;
    static volatile boolean foreground;
    private FutureTask<Void> running;
    private JobParameters active;

    static void schedule(Context context,boolean paired){
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(scheduler==null)return;
        if(!paired){scheduler.cancel(JOB_ID);return;}
        if(scheduler.getPendingJob(JOB_ID)!=null)return;
        scheduler.schedule(new JobInfo.Builder(JOB_ID,new ComponentName(context,BackgroundSync.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setRequiresBatteryNotLow(true)
            .setPeriodic(15*60*1000L)
            .setPersisted(true)
            .build());
    }

    @Override public boolean onStartJob(JobParameters params){
        if(foreground)return false;
        active=params;
        running=new FutureTask<>(()->{
            try{Computers.get(this).refreshBackground();}
            finally{new android.os.Handler(getMainLooper()).post(()->{
                if(active==params){
                    active=null;
                    running=null;
                    jobFinished(params,false);
                }
            });}
            return null;
        });
        new Thread(running,"Orbit background sync").start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params){
        active=null;
        if(running!=null){running.cancel(true);running=null;}
        return false;
    }
}
