package com.orbit.companion;

import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import android.os.SystemClock;
import java.io.InputStream;
import java.util.Arrays;
import org.json.*;

public final class EdgeCheck extends Instrumentation {
    static long now(){return SystemClock.elapsedRealtime();}
    @Override public void onCreate(Bundle config){super.onCreate(config);start();}
    @Override public void onStart(){
        Bundle result=new Bundle();
        try{
            Context c=getTargetContext();
            if(!Edge.canChat||!Edge.installed)throw new IllegalStateException("CPU / loader");
            Vault vault=new Vault(c);vault.save(Vault.HISTORY,"{\"ok\":true}");
            if(!vault.load(Vault.HISTORY).getBoolean("ok"))throw new IllegalStateException("Storage");
            vault.clear(Vault.HISTORY);
            long begin=now();
            String path=Edge.model(c);
            result.putLong("copy_ms",now()-begin);
            for(int i=0;i<2;i++){
                final long start=now();
                final long[] first={0};
                Edge.Output out=new Edge.Output(){
                    @Override public boolean piece(byte[] data){
                        if(data.length>0&&first[0]==0)first[0]=now();
                        return super.piece(data);
                    }
                };
                byte[] sample=Edge.intentPrompt("项目助手",i==0?"已经做完了手机端的布局和视觉改版，可以预览了。":"程序仍报错，缺少依赖。");
                int n=Edge.generate(path,sample,5,out);
                if(n<=0||out.text().isEmpty())throw new IllegalStateException("No tokens "+n);
                result.putLong("first_"+i+"_ms",first[0]-start);
                result.putLong("total_"+i+"_ms",now()-start);
                result.putInt("generated_"+i,n);
                result.putString("response_"+i,out.text().substring(0,Math.min(out.text().length(),86)));
            }
            Edge.freeChat();
            begin=now();
            long recognizer=Edge.startSpeech(Edge.acoustic(c));
            if(recognizer==0)throw new IllegalStateException("ASR");
            result.putLong("speech_setup_ms",now()-begin);
            begin=now();
            StringBuilder text=new StringBuilder();
            try(InputStream in=c.getAssets().open("voice.pcm")){
                byte[] buffer=new byte[3200];
                int n;
                while((n=in.read(buffer))>0)text.append(new JSONObject(Edge.feed(recognizer,Arrays.copyOf(buffer,n))).optString("text"));
                text.append(new JSONObject(Edge.feed(recognizer,null)).optString("text"));
            }
            Edge.endSpeech(recognizer);Edge.freeSpeech();
            result.putLong("speech_ms",now()-begin);
            result.putString("dictated",text.toString().replace(" ",""));
            if(text.length()==0)throw new IllegalStateException("No speech");
            finish(-1,result);
        }catch(Throwable t){result.putString("failure",t.toString());finish(0,result);}
    }
}
