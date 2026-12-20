package com.orbit.companion;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

// No sockets, WebView or remote API. One serial executor per native engine.
final class Edge {
    private static native boolean supported();
    static native int generate(String model,byte[] input,int limit,Output output);
    static native void freeChat();
    static native long startSpeech(String directory);
    static native String feed(long session,byte[] pcm);
    static native void endSpeech(long session);
    static native void freeSpeech();
    static final boolean installed,canChat;
    static {
        boolean loaded=false,capable=false;
        try{
            System.loadLibrary("orbit_edge");
            loaded=true;capable=supported();
        }catch(UnsatisfiedLinkError ignored){}
        installed=loaded;canChat=capable;
    }
    static final ScheduledExecutorService chat=Executors.newSingleThreadScheduledExecutor();
    static final ScheduledExecutorService speech=Executors.newSingleThreadScheduledExecutor();
    private static ScheduledFuture<?> unloadChat,unloadSpeech;
    static final Handler main=new Handler(Looper.getMainLooper());
    private static final java.util.concurrent.atomic.AtomicBoolean preparing=new java.util.concurrent.atomic.AtomicBoolean();
    // The paired build can include a short synthetic fixture. Prepare its two
    // models once off the UI thread. No user text, audio or output is logged.
    static void prepare(Context app){
        if(!installed||!preparing.compareAndSet(false,true))return;
        android.content.SharedPreferences state=app.getSharedPreferences("edgeReady",Context.MODE_PRIVATE);
        String version="intent-v2-74a4da8c-3af8b0e7";
        if(state.getBoolean(version,false))return;
        try(InputStream fixture=app.getAssets().open("edge/fixture.pcm")){}catch(IOException absent){return;}
        chat.execute(()->{
            long begin=SystemClock.elapsedRealtime();
            try{
                if(!canChat)throw new IllegalStateException();
                String file=model(app);
                long prepared=SystemClock.elapsedRealtime();
                byte[] example=intentPrompt("改进手机界面","已完成首页设计，提供了手机版截图，可以查看新的视觉效果。");
                long[] first={0};
                Output sink=new Output(){
                    @Override public boolean piece(byte[] data){
                        if(data.length>0&&first[0]==0)first[0]=SystemClock.elapsedRealtime();
                        return super.piece(data);
                    }
                };
                int n=generate(file,example,5,sink);
                if(n<=0||sink.intent().isEmpty())android.util.Log.w("OrbitEdge","invalid fixture classification");
                android.util.Log.i("OrbitEdge","intent · prepareMs="+(prepared-begin)+" firstMs="+Math.max(0,first[0]-prepared)+" tokens="+n+" fixture="+sink.intent());
                speech.execute(()->{
                    long engine=0;
                    try(InputStream pcm=app.getAssets().open("edge/fixture.pcm")){
                        engine=startSpeech(acoustic(app));
                        if(engine==0)throw new IllegalStateException();
                        byte[] buf=new byte[3200];
                        long start=SystemClock.elapsedRealtime();
                        StringBuilder words=new StringBuilder();
                        int length;
                        while((length=pcm.read(buf))>0)words.append(new JSONObject(feed(engine,Arrays.copyOf(buf,length))).optString("text"));
                        words.append(new JSONObject(feed(engine,null)).optString("text"));
                        String text=words.toString().replace(" ","");
                        if(text.isEmpty())throw new IllegalStateException();
                        android.util.Log.i("OrbitEdge","voice ok · decodeMs="+(SystemClock.elapsedRealtime()-start)+" matched="+text.equals("采用建议"));
                        state.edit().putBoolean(version,true).apply();
                    }catch(Exception|LinkageError e){android.util.Log.w("OrbitEdge","voice: "+e.getClass().getSimpleName());}
                    finally{if(engine!=0)endSpeech(engine);unloadSpeech=speech.schedule(Edge::freeSpeech,60,TimeUnit.SECONDS);}
                });
            }catch(Exception|LinkageError e){android.util.Log.w("OrbitEdge","text: "+e.getClass().getSimpleName());}
            finally{unloadChat=chat.schedule(Edge::freeChat,75,TimeUnit.SECONDS);}
        });
    }
    private static void copy(InputStream input,File file)throws IOException{
        byte[] buffer=new byte[131072];
        try(OutputStream out=new BufferedOutputStream(new FileOutputStream(file))){
            int n;
            while((n=input.read(buffer))!=-1)out.write(buffer,0,n);
        }
    }
    static boolean saved(Context c){
        return new File(c.getNoBackupFilesDir(),"qwen-74a4da8c.gguf").length()==491400032L&&
            new File(c.getNoBackupFilesDir(),"asr-3af8b0e7/ready").isFile()&&
            new File(c.getNoBackupFilesDir(),"asr-3af8b0e7/vosk-model-small-cn-0.22/am/final.mdl").isFile();
    }
    static boolean hasModels(Context c){
        if(!installed)return false;
        if(saved(c))return true;
        try(android.content.res.AssetFileDescriptor weights=c.getAssets().openFd("edge/qwen.gguf")){return weights.getLength()==491400032L;}
        catch(IOException missing){return false;}
    }
    static String model(Context c)throws IOException{
        File dst=new File(c.getNoBackupFilesDir(),"qwen-74a4da8c.gguf");
        if(dst.length()!=491400032L){
            File temp=new File(dst.getParent(),"weights.tmp");
            try(InputStream in=c.getAssets().open("edge/qwen.gguf",2)){copy(in,temp);}
            if(temp.length()!=491400032L||!temp.renameTo(dst))throw new IOException();
        }
        return dst.getAbsolutePath();
    }
    static String acoustic(Context c)throws IOException{
        File dir=new File(c.getNoBackupFilesDir(),"asr-3af8b0e7"),ready=new File(dir,"ready");
        if(!ready.isFile()){
            try(ZipInputStream zip=new ZipInputStream(new BufferedInputStream(c.getAssets().open("edge/cn.zip",2)))){
                ZipEntry entry;
                while((entry=zip.getNextEntry())!=null){
                    if(entry.isDirectory())continue;
                    File dest=new File(dir,entry.getName());
                    if(!dest.getCanonicalPath().startsWith(dir.getCanonicalPath()+File.separator))throw new IOException();
                    File parent=dest.getParentFile();
                    if(!parent.isDirectory()&&!parent.mkdirs())throw new IOException();
                    copy(zip,dest);
                }
            }
            if(!new File(dir,"vosk-model-small-cn-0.22/am/final.mdl").isFile()||!ready.createNewFile())throw new IOException();
        }
        return new File(dir,"vosk-model-small-cn-0.22").getAbsolutePath();
    }
    private static String message(String role,String text){
        return "<|im_start|>"+role+"\n"+text.replace("<|","< |")+"<|im_end|>\n";
    }
    private static String clip(String s,int limit){return s.substring(0,Math.min(s.length(),limit));}
    static byte[] intentPrompt(String title,String answer){
        return (message("system","你是分类器。根据任务结果，为用户选择下一步。只回答一个词：预览、验证、排错、计划、比较、总结。")+
            message("user","任务："+clip(title,56)+"\n结果："+clip(answer,160))+"<|im_start|>assistant\n").getBytes(StandardCharsets.UTF_8);
    }
    static class Output {
        volatile boolean stop;
        private final ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        String text(){return new String(bytes.toByteArray(),StandardCharsets.UTF_8);}
        String intent(){
            String answer=text().trim();
            if(answer.contains("预览")||answer.contains("查看"))return "A";
            if(answer.contains("验证")||answer.contains("测试"))return "B";
            if(answer.contains("排错")||answer.contains("修复"))return "C";
            if(answer.contains("计划")||answer.contains("规划"))return "D";
            if(answer.contains("比较")||answer.contains("对比"))return "E";
            if(answer.contains("总结")||answer.contains("概括"))return "F";
            return "";
        }
        public boolean piece(byte[] data){
            if(stop)return false;
            bytes.write(data,0,data.length);
            return !stop;
        }
    }
    // Never put model output directly into the editor. Only a category leaves this thread.
    private static volatile Output active;
    static void classify(Context context,String title,String answer,java.util.function.Consumer<String> finish){
        Context app=context.getApplicationContext();
        Output out=new Output(),last=active;
        if(last!=null)last.stop=true;
        active=out;
        chat.execute(()->{
            String code="";
            if(!out.stop&&canChat){
                if(unloadChat!=null)unloadChat.cancel(false);
                try{
                    if(generate(model(app),intentPrompt(title,answer),5,out)>0&&!out.stop)code=out.intent();
                }catch(Exception|LinkageError ignored){}
                unloadChat=chat.schedule(Edge::freeChat,45,TimeUnit.SECONDS);
            }
            final String result=code;
            main.post(()->finish.accept(result));
        });
    }
    static final class Dictation {
        private long recognizer;
        private final Context app;
        private final Voice.Listener listener;
        private final StringBuilder complete=new StringBuilder();
        volatile boolean cancelled;
        private boolean failed;
        Dictation(Context app,Voice.Listener listener){
            this.app=app.getApplicationContext();this.listener=listener;
            speech.execute(()->{
                if(unloadSpeech!=null)unloadSpeech.cancel(false);
                if(cancelled)return;
                try{recognizer=startSpeech(acoustic(this.app));failed=recognizer==0;}
                catch(Exception|LinkageError e){failed=true;}
            });
        }
        void accept(byte[] pcm,int n){
            byte[] chunk=Arrays.copyOf(pcm,n);
            speech.execute(()->{
                if(!cancelled&&!failed)decode(chunk);
            });
        }
        private void decode(byte[] chunk){
            try{
                JSONObject response=new JSONObject(feed(recognizer,chunk));
                if(response.has("text")){
                    String segment=response.optString("text").replace(" ","").trim();
                    if(!segment.isEmpty()){
                        if(complete.length()>0)complete.append('，');
                        complete.append(segment);
                    }
                }
                if(chunk!=null&&!cancelled)listener.partial(complete.toString()+response.optString("partial").replace(" ",""));
            }catch(Exception e){failed=true;}
        }
        void finish(boolean cancel,String error){
            cancelled=cancel;
            speech.execute(()->{
                try{
                    if(!cancelled&&!failed&&error==null)decode(null);
                    String text=complete.toString();
                    String issue=error!=null?error:failed?"手机语音模型不可用，录音未上传":text.isEmpty()?"没听清，请再试一次":null;
                    listener.done(cancelled||issue!=null?null:text,cancelled?null:issue,true);
                }finally{
                    if(recognizer!=0)endSpeech(recognizer);
                    unloadSpeech=speech.schedule(Edge::freeSpeech,60,TimeUnit.SECONDS);
                }
            });
        }
    }
}
