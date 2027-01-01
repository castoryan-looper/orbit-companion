package com.orbit.companion;

import android.app.*;
import android.content.*;
import android.os.IBinder;
import org.json.*;
import java.util.concurrent.*;

public final class DotWatch extends Service {
    private static final String ALERT="dot.messages", STATUS="dot.watch";
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("dot-events",MODE_PRIVATE);}
    private static NotificationManager manager(Context c){return c.getSystemService(NotificationManager.class);}
    static void setup(Context c){
        NotificationManager n=manager(c);
        n.createNotificationChannel(new NotificationChannel(ALERT,"Dot 新消息",NotificationManager.IMPORTANCE_HIGH));
        n.createNotificationChannel(new NotificationChannel(STATUS,"快速监测状态",NotificationManager.IMPORTANCE_LOW));
    }
    private static Notification.Builder card(Context c,String channel,String title,String body){
        Intent launch=new Intent(c,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return new Notification.Builder(c,channel).setSmallIcon(R.drawable.ic_dot)
            .setContentTitle(title).setContentText(body).setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(PendingIntent.getActivity(c,1,launch,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT));
    }
    static long after(Context c,String id){return Math.max(0,prefs(c).getLong(id,0)-60000);}
    static synchronized void accept(Context c,String id,JSONObject data)throws Exception{
        if(!data.has("dotReady"))return;
        SharedPreferences p=prefs(c);
        if(!data.optBoolean("dotReady")){p.edit().putLong("failure",System.currentTimeMillis()).apply();return;}
        long now=data.getLong("dotNow"),last=p.getLong(id,0);
        if(now<last)return;
        JSONArray events=data.getJSONArray("dotEvents");
        java.util.Set<String> seen=new java.util.LinkedHashSet<>(p.getStringSet(id+".seen",java.util.Collections.emptySet()));
        int count=0;
        for(int i=0;i<events.length();i++){
            JSONObject e=events.getJSONObject(i);
            if(seen.add(e.getString("id"))&&last!=0&&e.getLong("at")>p.getLong(id+".start",0))count++;
        }
        if(count>0){
            if(!manager(c).areNotificationsEnabled()||manager(c).getNotificationChannel(ALERT).getImportance()==0)return;
            manager(c).notify(id,55,card(c,ALERT,"Dot 有新消息",count+" 条新提醒 · 请在电脑的 ChatGPT 或 Codex 中查看").setAutoCancel(true).build());
        }
        if(seen.size()>256){
            seen.clear();
            for(int i=0;i<events.length();i++)seen.add(events.getJSONObject(i).getString("id"));
        }
        SharedPreferences.Editor edit=p.edit().putLong(id,now).putStringSet(id+".seen",seen).putLong("checked",System.currentTimeMillis());
        if(last==0)edit.putLong(id+".start",now);
        if(count>0)edit.putLong("received",System.currentTimeMillis());
        edit.apply();
    }
    private static String time(long t){return t==0?"暂无":new java.text.SimpleDateFormat("MM-dd HH:mm",java.util.Locale.CHINA).format(new java.util.Date(t));}
    private static volatile boolean watching;
    static void settings(Activity a){
        SharedPreferences p=prefs(a);
        boolean enabled=manager(a).areNotificationsEnabled()&&manager(a).getNotificationChannel(ALERT).getImportance()>0;
        long checked=p.getLong("checked",0);
        new AlertDialog.Builder(a).setTitle("Dot 消息提醒")
            .setMessage((enabled?"通知已开启":"请在系统设置允许通知")+" · "+(watching?"快速监测中":"随任务同步检查")+
                "\n最近成功检查（任一电脑）  "+time(checked)+"\n最近提醒  "+time(p.getLong("received",0))+
                (p.getLong("failure",0)>checked?"\n电脑无法读取通知记录":"")+
                "\n\n需要电脑端 0.15.0 以上。仅识别进入 Windows 通知中心并标明 Dot 的消息。首次连接跳过旧消息。\n\n快速监测每分钟检查一次，会显示常驻通知，增加耗电和流量。省电模式可能延迟检查。")
            .setNeutralButton("通知设置",(d,w)->a.startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,a.getPackageName())))
            .setPositiveButton(watching?"停止快速监测":"开启快速监测",(d,w)->{
                Intent i=new Intent(a,DotWatch.class);
                if(watching)a.stopService(i);
                else if(enabled)a.startForegroundService(i);
                else a.startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,a.getPackageName()));
            }).setNegativeButton("关闭",null).show();
    }
    private final ScheduledExecutorService timer=Executors.newSingleThreadScheduledExecutor();
    @Override public void onCreate(){
        super.onCreate();setup(this);
        startForeground(54,card(this,STATUS,"Orbit · Dot 快速监测","每分钟尝试检查一次 · 在电脑管理页可停止").setOngoing(true).build());
        watching=true;
        timer.scheduleWithFixedDelay(()->Computers.get(this).pollDot(),0,60,TimeUnit.SECONDS);
    }
    @Override public int onStartCommand(Intent i,int flags,int id){return START_STICKY;}
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){watching=false;timer.shutdownNow();super.onDestroy();}
}
