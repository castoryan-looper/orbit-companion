package com.orbit.companion;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

// The update path never uses the desktop transport, credentials or task content.
final class Updates {
    static final String REPO="castoryan-looper/orbit-companion";
    private static final String API="https://api.github.com/repos/"+REPO+"/releases/latest";
    private static final String WEB="https://github.com/"+REPO+"/releases/download/";
    private static final String COMPACT="-ARM64-OTA-74a4da8c-3af8b0e7";
    private static final long LIMIT=800L*1024*1024;
    private final Context app;
    private final PackageManager pm;
    private final PackageInfo current;
    private Release release;
    final AtomicBoolean cancelled=new AtomicBoolean();
    interface Progress {void update(int pct);}
    static final class Release {
        String version,url,sha,kind,notes;
        boolean newer;
        long size;
        JSONObject info()throws Exception{
            return new JSONObject().put("version",version).put("newer",newer).put("size",size)
                .put("kind",kind).put("notes",notes);
        }
    }
    Updates(Context context){
        app=context.getApplicationContext();pm=app.getPackageManager();
        try{current=pm.getPackageInfo(app.getPackageName(),PackageManager.GET_SIGNATURES);}
        catch(Exception e){throw new IllegalStateException(e);}
        cleanDownloads();
    }
    static boolean newer(String version,String old){
        if(!version.matches("[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}")||!old.matches("[0-9]+\\.[0-9]+\\.[0-9]+"))return false;
        String[] a=version.split("\\."),b=old.split("\\.");
        for(int i=0;i<3;i++){
            int diff=Integer.parseInt(a[i])-Integer.parseInt(b[i]);
            if(diff!=0)return diff>0;
        }
        return false;
    }
    static Release parse(JSONObject json,String installed,boolean nativeLib,boolean ready)throws Exception{
        String tag=json.getString("tag_name");
        if(json.optBoolean("prerelease")||json.optBoolean("draft")||!tag.matches("v[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}"))throw new IOException();
        Release r=new Release();r.version=tag.substring(1);r.newer=newer(r.version,installed);
        String body=json.optString("body","");r.notes=body.substring(0,Math.min(500,body.length()));
        JSONArray assets=json.getJSONArray("assets");
        String[] variants=nativeLib?(ready?new String[]{COMPACT,"-ARM64"}:new String[]{"-ARM64"}):new String[]{""};
        for(String variant:variants){
            String name="Orbit-"+r.version+variant+".apk";
            for(int i=0;i<assets.length();i++){
                JSONObject asset=assets.getJSONObject(i);
                if(!name.equals(asset.getString("name")))continue;
                r.url=WEB+tag+"/"+name;
                String digest=asset.optString("digest","");
                r.size=asset.getLong("size");
                if(!r.url.equals(asset.getString("browser_download_url"))||!"uploaded".equals(asset.optString("state"))||
                   !digest.matches("sha256:[0-9a-f]{64}")||r.size<10000||r.size>LIMIT)throw new IOException();
                r.sha=digest.substring(7);r.kind=variant.isEmpty()?"轻量版":variant.equals(COMPACT)?"复用手机已有模型":"ARM64 完整版";
                return r;
            }
        }
        throw new IOException();
    }
    private static HttpsURLConnection open(String url)throws Exception{
        URL next=new URL(url);
        for(int i=0;i<5;i++){
            String host=next.getHost();
            if(!"https".equals(next.getProtocol())||next.getUserInfo()!=null||next.getPort()!=-1||
                !(host.equals("api.github.com")||host.equals("github.com")||host.equals("release-assets.githubusercontent.com")||
                  host.equals("objects.githubusercontent.com")))throw new IOException();
            HttpsURLConnection c=(HttpsURLConnection)next.openConnection();
            c.setRequestProperty("User-Agent","Orbit-Android");
            c.setRequestProperty("Accept-Encoding","identity");
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(30000);c.setUseCaches(false);
            int status=c.getResponseCode();
            if(status==200)return c;
            String location=c.getHeaderField("Location");c.disconnect();
            if(status<300||status>399||location==null)throw new IOException();
            next=new URL(next,location);
        }
        throw new IOException();
    }
    JSONObject check()throws Exception{
        release=null;
        HttpsURLConnection connection=open(API);
        try(InputStream in=connection.getInputStream()){
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();
            byte[] bytes=new byte[8192];int n;
            while((n=in.read(bytes))!=-1){
                if(buffer.size()+n>1024*1024)throw new IOException();
                buffer.write(bytes,0,n);
            }
            release=parse(new JSONObject(new String(buffer.toByteArray(),StandardCharsets.UTF_8)),current.versionName,Edge.installed,Edge.saved(app));
            return release.info();
        }finally{connection.disconnect();}
    }
    String installedVersion(){return current.versionName;}
    String readInstalledVersion()throws Exception{
        return pm.getPackageInfo(app.getPackageName(),0).versionName;
    }
    static final String APK_NAME="Orbit-([0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6})-[0-9a-f]{64}\\.apk";
    static String apkName(String version,String sha){
        String name="Orbit-"+version+"-"+sha+".apk";
        if(!name.matches(APK_NAME))throw new IllegalArgumentException("Invalid update name");
        return name;
    }
    private File ready(Release release){return new File(app.getCacheDir(),apkName(release.version,release.sha));}
    private void cleanDownloads(){
        File[] cached=app.getCacheDir().listFiles();
        if(cached==null)return;
        long expired=System.currentTimeMillis()-7L*24*60*60*1000;
        for(File file:cached){
            String name=file.getName();
            if(name.equals("verified-update.apk")||name.equals("pending-update.apk")||name.startsWith("orbit-update-")&&name.endsWith(".part.apk")){
                file.delete();
                continue;
            }
            java.util.regex.Matcher matcher=java.util.regex.Pattern.compile(APK_NAME).matcher(name);
            if(matcher.matches()&&(!newer(matcher.group(1),current.versionName)||file.lastModified()<expired))file.delete();
        }
    }
    private void verify(File file,Release r)throws Exception{
        if(!r.newer||!newer(r.version,current.versionName)||file.length()!=r.size)throw new IOException();
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        try(InputStream in=new BufferedInputStream(new FileInputStream(file))){
            byte[] bytes=new byte[131072];int n;
            while((n=in.read(bytes))!=-1)digest.update(bytes,0,n);
        }
        StringBuilder actual=new StringBuilder();
        for(byte b:digest.digest())actual.append(String.format(Locale.US,"%02x",b&255));
        if(!r.sha.equals(actual.toString()))throw new SecurityException();
        PackageInfo apk=pm.getPackageArchiveInfo(file.getAbsolutePath(),PackageManager.GET_SIGNATURES);
        if(apk==null||!current.packageName.equals(apk.packageName)||!r.version.equals(apk.versionName)||
            apk.versionCode<=current.versionCode||apk.signatures==null||apk.signatures.length!=1||
            current.signatures==null||current.signatures.length!=1||!current.signatures[0].equals(apk.signatures[0]))throw new SecurityException();
    }
    JSONObject download(String version,Progress progress)throws Exception{
        Release r=release;
        if(r==null||!r.newer||!r.version.equals(version))throw new IOException();
        cancelled.set(false);
        if(ready(r).isFile()&&ready(r).length()==r.size){
            try{verify(ready(r),r);return r.info().put("ready",true);}catch(Exception ignored){}
        }
        File temp=File.createTempFile("orbit-update-",".part.apk",app.getCacheDir());
        HttpsURLConnection connection=null;
        try{
            connection=open(r.url);
            try(InputStream in=connection.getInputStream();OutputStream out=new BufferedOutputStream(new FileOutputStream(temp))){
                int n,last=-1;long total=0;
                byte[] bytes=new byte[65536];
                while((n=in.read(bytes))!=-1){
                    total+=n;if(cancelled.get()||total>r.size)throw new IOException();
                    out.write(bytes,0,n);
                    int pct=(int)(total*100/r.size);
                    if(last!=pct){progress.update(pct);last=pct;}
                }
            }
            verify(temp,r);
            if(cancelled.get()||!temp.renameTo(ready(r)))throw new IOException();
            return r.info().put("ready",true);
        }finally{if(connection!=null)connection.disconnect();temp.delete();}
    }
    Intent installer(String version)throws Exception{
        Release r=release;
        if(r==null||!r.version.equals(version))throw new IOException();
        verify(ready(r),r);
        if(!pm.canRequestPackageInstalls())return new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+app.getPackageName()));
        Uri uri=Uri.parse("content://"+app.getPackageName()+".updates/"+ready(r).getName());
        return new Intent(Intent.ACTION_INSTALL_PACKAGE).setDataAndType(uri,"application/vnd.android.package-archive")
            .putExtra(Intent.EXTRA_RETURN_RESULT,true)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    }
}
