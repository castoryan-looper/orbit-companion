package com.orbit.companion;

import android.content.Context;
import android.media.*;
import android.util.Base64;
import java.io.ByteArrayOutputStream;

final class Voice {
    interface Listener {
        void level(int volume,int seconds);
        void partial(String text);
        void done(String audio,String error,boolean local);
    }
    private volatile boolean cancelled,finished;
    void stop(boolean cancel){if(cancel)cancelled=true;finished=true;}
    void start(Context context,Listener listener){
        new Thread(()->{
            AudioRecord mic=null;
            Edge.Dictation local=Edge.hasModels(context)?new Edge.Dictation(context,listener):null;
            String error=null,audio=null;
            try{
                int mono=AudioFormat.CHANNEL_IN_MONO,pcm=AudioFormat.ENCODING_PCM_16BIT;
                int size=Math.max(AudioRecord.getMinBufferSize(16000,mono,pcm),16384);
                mic=new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,mono,pcm,size);
                mic.startRecording();
                if(mic.getRecordingState()!=AudioRecord.RECORDSTATE_RECORDING)throw new IllegalStateException();
                byte[] bytes=new byte[3200];
                int recorded=0;
                ByteArrayOutputStream stream=local==null?new ByteArrayOutputStream():null;
                while(!finished&&recorded<1920000){
                    int n=mic.read(bytes,0,Math.min(bytes.length,1920000-recorded));
                    if(n<=0)throw new IllegalStateException();
                    recorded+=n;
                    if(local!=null)local.accept(bytes,n);
                    else stream.write(bytes,0,n);
                    int peak=0;
                    for(int i=0;i+1<n;i+=2)peak=Math.max(peak,Math.abs((bytes[i+1]<<8)|(bytes[i]&255)));
                    listener.level(Math.min(100,peak/120),recorded/32000);
                }
                if(!cancelled){
                    if(recorded<9600)error="录音时间太短";
                    else if(local==null)audio=Base64.encodeToString(stream.toByteArray(),Base64.NO_WRAP);
                }
            }catch(Exception e){error="麦克风不可用，请检查录音权限或使用键盘语音输入";}
            finally{if(mic!=null){try{mic.stop();}catch(Exception ignored){}mic.release();}}
            if(local!=null)local.finish(cancelled,error);
            else listener.done(cancelled?null:audio,cancelled?null:error,false);
        },"OrbitDictation").start();
    }
}
