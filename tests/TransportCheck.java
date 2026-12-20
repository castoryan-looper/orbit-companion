package com.orbit.companion;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import org.json.JSONObject;
import java.util.*;
import java.io.*;
import javax.net.ssl.SSLException;

public final class TransportCheck {
    public static void main(String[] args) throws Exception {
        if(!Transport.tailAddress("100.64.0.1")||!Transport.tailAddress("100.127.255.255"))throw new AssertionError("valid tail address");
        for(String s:new String[]{"100.63.1.2","100.128.1.2","100.87.0.256","100.100.1.01","100.87.0.1:80","8.8.8.8"})
            if(Transport.tailAddress(s))throw new AssertionError("invalid tail address");
        BufferedReader input=new BufferedReader(new InputStreamReader(System.in,"UTF-8"));
        int n=Integer.parseInt(input.readLine());
        int w=(n+8)*6;
        byte[] y=new byte[w*w];Arrays.fill(y,(byte)255);
        for(int row=0;row<n;row++){
            String bits=input.readLine();
            for(int col=0;col<n;col++) if(bits.charAt(col)=='1'){
                for(int k=0;k<6;k++){
                    int p=((row+4)*6+k)*w+(col+4)*6;
                    Arrays.fill(y,p,p+6,(byte)0);
                }
            }
        }
        PlanarYUVLuminanceSource frame=new PlanarYUVLuminanceSource(y,w,w,0,0,w,w,false);
        String code=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(frame))).getText();
        if(!Transport.validCode(code)||Transport.validCode(code.replace("192.168.1.1","8.8.8.8")))throw new AssertionError("QR");
        String[] p=code.split("\\|");
        JSONObject cfg=new JSONObject().put("ip","127.0.0.1").put("pin","bad").put("key",p[4]);
        try{Transport.post(cfg,"pair",new JSONObject());throw new AssertionError("pin bypass");}
        catch(SSLException expected){}
        cfg.put("pin",p[3]);
        JSONObject result=Transport.post(cfg,"pair",new JSONObject());
        String token=result.getString("key");
        if(!Transport.post(cfg,"pair",new JSONObject()).has("error"))throw new AssertionError("replay");
        if(!Transport.post(cfg,"sync",new JSONObject()).has("error"))throw new AssertionError("auth");
        cfg.put("key",token);
        if(!Transport.post(cfg,"sync",new JSONObject()).getString("title").equals("随行"))throw new AssertionError("sync");
        File speech=new File("build/voice.pcm");
        if(speech.isFile()){
            String pcm=Base64.getEncoder().encodeToString(java.nio.file.Files.readAllBytes(speech.toPath()));
            String transcript=Transport.post(cfg,"dictate",new JSONObject().put("audio",pcm)).getString("text");
            if(!transcript.contains("图片"))throw new AssertionError("local speech");
            System.out.println("Mandarin dictation over pinned TLS passed");
        }
        char[] padding=new char[400000];Arrays.fill(padding,'A');
        JSONObject body=new JSONObject().put("text","确认").put("images",new org.json.JSONArray().put(new String(padding)));
        if(!Transport.post(cfg,"send",body).getBoolean("ok"))throw new AssertionError("send");
        if(!Transport.post(cfg,"sync",new JSONObject()).has("error"))throw new AssertionError("revoke");
        System.out.println("QR decode, pin, TLS pair, replay, authorization, UTF-8 sync/send and revoke passed");
    }
}
