package com.orbit.companion;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.*;
import android.os.SystemClock;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import javax.net.ssl.*;

final class Transport {
    private final SharedPreferences prefs;
    private String lastGood;
    private long retryTailAt;
    private String startupPin="",startupAddress="";
    private static final String ALIAS="OrbitDeviceV1";
    Transport(Context ctx,String computer) {
        prefs=ctx.getSharedPreferences("primary".equals(computer)?"device":"device-"+computer,Context.MODE_PRIVATE);
        // Optional per-installation hint, consisting only of the public certificate
        // digest and the overlay IP. It cannot create or replace a pairing.
        try(BufferedReader input=new BufferedReader(new InputStreamReader(
                ctx.getAssets().open("route.txt"),StandardCharsets.US_ASCII))){
            String fingerprint=input.readLine(), address=input.readLine();
            if(fingerprint!=null && fingerprint.matches("[0-9a-f]{64}") && tailAddress(address)){
                startupPin=fingerprint;startupAddress=address;
            }
        }catch(IOException ignored){}
    }
    boolean paired(){return prefs.contains("sealed");}
    boolean sameIdentity(String pin) throws Exception {return paired()&&pin.equals(load().getString("pin"));}
    private static synchronized SecretKey keystore() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if(ks.containsAlias(ALIAS)) return (SecretKey)ks.getKey(ALIAS,null);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    private void save(JSONObject obj) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE,keystore());
        byte[] content=c.doFinal(obj.toString().getBytes(StandardCharsets.UTF_8));
        String sealed=Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(content,Base64.NO_WRAP);
        if(!prefs.edit().putString("sealed",sealed).commit()) throw new IOException();
    }
    private JSONObject load() throws Exception {
        String[] chunks=prefs.getString("sealed","").split("\\.");
        if(chunks.length!=2) throw new IOException();
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,keystore(),new GCMParameterSpec(128,Base64.decode(chunks[0],Base64.NO_WRAP)));
        return new JSONObject(new String(c.doFinal(Base64.decode(chunks[1],Base64.NO_WRAP)),StandardCharsets.UTF_8));
    }
    private static void checkPin(X509Certificate cert,String expected) throws CertificateException {
        try {
            cert.checkValidity();
            byte[] d=MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
            StringBuilder hex=new StringBuilder();
            for(byte b:d)hex.append(String.format(java.util.Locale.US,"%02x",b&255));
            if(!hex.toString().equals(expected))throw new CertificateException("pin");
        }catch(GeneralSecurityException e){throw new CertificateException(e);}
    }
    static JSONObject post(JSONObject cfg,String route, JSONObject body) throws Exception {
        return postTo(cfg,route,body,cfg.getString("ip"));
    }
    static JSONObject postTo(JSONObject cfg,String route, JSONObject body,String host) throws Exception {
        final String pin=cfg.getString("pin");
        SSLContext tls=SSLContext.getInstance("TLS");
        tls.init(null,new TrustManager[]{new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] chain,String type) throws CertificateException {throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] chain,String type) throws CertificateException {
                if(chain==null||chain.length==0)throw new CertificateException();
                checkPin(chain[0],pin);
            }
        }},null);
        URL url=new URL("https://"+host+":48731/"+route);
        HttpsURLConnection c=(HttpsURLConnection)url.openConnection(java.net.Proxy.NO_PROXY);
        try {
            c.setSSLSocketFactory(tls.getSocketFactory());
            c.setHostnameVerifier((name,session)->{
                try {checkPin((X509Certificate)session.getPeerCertificates()[0],pin);return url.getHost().equals(name);}
                catch(Exception e){return false;}
            });
            c.setConnectTimeout(6000);
            c.setReadTimeout(body.optBoolean("background")?12000:"dictate".equals(route)?45000:30000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST"); c.setRequestProperty("Content-Type","application/json; charset=utf-8");
            c.setRequestProperty("Authorization","Bearer "+cfg.getString("key"));
            if("sync".equals(route))c.setRequestProperty("Accept-Encoding","gzip");
            c.setDoOutput(true);
            byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(bytes.length);
            try(OutputStream out=c.getOutputStream()){out.write(bytes);}
            int status=c.getResponseCode();
            InputStream raw=status==200?c.getInputStream():c.getErrorStream();
            try(InputStream in=raw!=null&&"gzip".equalsIgnoreCase(c.getContentEncoding())?new java.util.zip.GZIPInputStream(raw):raw){
                if(status==401)return new JSONObject().put("revoked",!route.equals("pair")).put("error",route.equals("pair")?"配对码已失效，请在电脑上刷新":"配对已解除，请在连接页清除配对后重连");
                if(in==null)throw new IOException();
                ByteArrayOutputStream buffer=new ByteArrayOutputStream();
                byte[] chunk=new byte[8192]; int n;
                while((n=in.read(chunk))!=-1){
                    if(buffer.size()+n>4*1024*1024)throw new IOException();
                    buffer.write(chunk,0,n);
                }
                return new JSONObject(buffer.toString("UTF-8"));
            }
        }finally{c.disconnect();}
    }
    static boolean validCode(String code){
        if(code==null||code.length()>200)return false;
        String[] parts=code.trim().split("\\|",-1);
        if(parts.length!=5 || !parts[0].equals("orbit1") || !parts[2].equals("48731") ||
          !parts[3].matches("[a-f0-9]{64}") || !parts[4].matches("[a-f0-9]{64}")) return false;
        if(!parts[1].matches("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}"))return false;
        int[] a=new int[4]; int k=0;
        for(String part:parts[1].split("\\.")){
            int n=Integer.parseInt(part);if(n>255||!Integer.toString(n).equals(part))return false;
            a[k++]=n;
        }
        return a[0]==10 || a[0]==192&&a[1]==168 || a[0]==172&&a[1]>=16&&a[1]<=31 || a[0]==100&&a[1]>=64&&a[1]<=127;
    }
    static boolean tailAddress(String ip){
        if(ip==null || !ip.matches("100\\.(?:6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\.(?:0|[1-9][0-9]{0,2})\\.(?:0|[1-9][0-9]{0,2})"))return false;
        String[] chunks=ip.split("\\.");
        return Integer.parseInt(chunks[2])<=255 && Integer.parseInt(chunks[3])<=255;
    }
    // A second address is accepted only inside a pinned, authenticated sync.
    // Retries are limited to reads. A send always uses the last working path once.
    private JSONObject sync(JSONObject cfg,JSONObject args) throws Exception {
        String base=cfg.getString("ip"),tail=cfg.optString("tailHost","");
        if(tail.isEmpty() && !startupPin.isEmpty() && startupPin.equals(cfg.getString("pin")))tail=startupAddress;
        boolean hasTail=tailAddress(tail)&&!tail.equals(base);
        boolean preferTail=hasTail && SystemClock.elapsedRealtime()>=retryTailAt;
        String host=preferTail?tail:base;
        JSONObject response;
        try {response=postTo(cfg,args.optBoolean("dotOnly")?"dot":"sync",args,host);}
        catch(IOException first){
            if(!hasTail)throw first;
            host=preferTail?base:tail;
            response=postTo(cfg,args.optBoolean("dotOnly")?"dot":"sync",args,host);
            if(preferTail)retryTailAt=SystemClock.elapsedRealtime()+45000;
        }
        if(response.has("error"))return response;
        lastGood=host;
        if(tailAddress(host))retryTailAt=0;
        String announced=response.optString("tailHost","");
        response.remove("tailHost");
        if(!args.optBoolean("background") && tailAddress(announced) && !announced.equals(cfg.optString("tailHost",""))){
            cfg.put("tailHost",announced);
            save(cfg);
            retryTailAt=0;
            if(!announced.equals(host))response.put("routeDiscovered",true);
        }
        return response.put("network",tailAddress(host)?"Tailscale":"LAN");
    }
    JSONObject request(String action,JSONObject args) throws Exception {
        switch(action) {
            case "pair":
                String code=args.optString("code").trim();
                if(!validCode(code)) return new JSONObject().put("error","配对串格式不对，请扫描 Orbit 电脑端显示的二维码");
                String[] parts=code.split("\\|");
                JSONObject cfg=new JSONObject().put("ip",parts[1]).put("pin",parts[3]).put("key",parts[4]);
                JSONObject reply=post(cfg,"pair",new JSONObject());
                if(reply.has("error"))return reply;
                if(!reply.getString("key").matches("[0-9a-f]{64}"))throw new IOException();
                cfg.put("key",reply.getString("key"));save(cfg);lastGood=null;retryTailAt=0;
                return new JSONObject().put("paired",true);
            case "forget":
                lastGood=null;retryTailAt=0;
                if(!prefs.edit().remove("sealed").commit())throw new IOException();
                return new JSONObject();
            case "state":
                return new JSONObject().put("paired",prefs.contains("sealed"));
            case "tail":
                String address=args.optString("address").trim();
                if(!tailAddress(address))return new JSONObject().put("error","请输入电脑的 Tailscale IPv4 地址");
                JSONObject linked=load();
                JSONObject check=postTo(linked,"sync",new JSONObject(),address);
                if(check.has("error"))return new JSONObject().put("error",check.getString("error"));
                if(!check.has("tasks"))throw new IOException();
                linked.put("tailHost",address);save(linked);
                retryTailAt=0;lastGood=address;
                return new JSONObject().put("verified",true);
            case "queue/run":
            case "history":
            case "file":
            case "photo":
            case "dictate":
            case "send":
                if(lastGood==null)throw new IOException();
                return postTo(load(),action,args,lastGood);
            case "sync":
            case "backgroundSync":
                return sync(load(),args);
            default:throw new IOException();
        }
    }
}
