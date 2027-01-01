package com.orbit.companion;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.provider.MediaStore;
import java.util.ArrayList;
import org.json.JSONArray;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.webkit.*;
import android.view.WindowManager;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private WebView view;
    private Computers computers;
    private String voiceComputer="";
    private Updates updates;
    private final ExecutorService updater=Executors.newSingleThreadExecutor();
    private final ExecutorService disk=Executors.newSingleThreadExecutor();
    private final ExecutorService worker=Executors.newFixedThreadPool(6);
    private String scanId;
    private String mediaId;
    private Uri photo;
    private Voice voice;
    private boolean resumed;
    private static final int UPDATE_INSTALL=24;
    private String installingVersion;
    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        DotWatch.setup(this);
        if(saved!=null)installingVersion=saved.getString("installingVersion");
        java.io.File[] old=getCacheDir().listFiles((dir,name)->name.matches("shot-[0-9a-f-]{36}\\.jpg"));
        if(old!=null)for(java.io.File file:old)file.delete();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        updates=new Updates(this);
        computers=Computers.get(this);
        view=new WebView(this);
        view.setBackgroundColor(0xffffffff);
        WebSettings s=view.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setBlockNetworkLoads(true);
        s.setAllowUniversalAccessFromFileURLs(false);s.setAllowFileAccessFromFileURLs(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setDomStorageEnabled(true);
        view.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req){
                Uri url=req.getUrl();
                if(req.isForMainFrame() && req.hasGesture() && ("https".equals(url.getScheme()) || "http".equals(url.getScheme()))){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(ActivityNotFoundException ignored){}
                }
                return true;
            }
        });
        view.addJavascriptInterface(new Phone(),"Orbit");
        setContentView(view);
        view.loadUrl("file:///android_asset/index.html");
    }
    private void connectTailscale(String id){
        if(isFinishing() || !hasWindowFocus()){fail(id,"请在 Orbit 前台重试");return;}
        try{
            android.net.ConnectivityManager cm=getSystemService(android.net.ConnectivityManager.class);
            for(android.net.Network network:cm.getAllNetworks()){
                android.net.NetworkCapabilities cap=cm.getNetworkCapabilities(network);
                if(cap!=null && cap.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)){
                    reply(id,new JSONObject().put("activeVpn",true));return;
                }
            }
            Intent intent=new Intent("com.tailscale.ipn.CONNECT_VPN").setPackage("com.tailscale.ipn");
            if(intent.resolveActivity(getPackageManager())!=null){
                startActivity(intent);
            }else if(!getPackageManager().queryBroadcastReceivers(intent,0).isEmpty()){
                sendBroadcast(intent);
            }else{
                fail(id,"请安装或更新 Tailscale，登录并完成 VPN 授权");return;
            }
            reply(id,new JSONObject());
        }catch(Exception e){fail(id,"无法启动 Tailscale，请检查登录和 VPN 授权");}
    }
    private void reply(String id,JSONObject result){
        String b64=Base64.encodeToString(result.toString().getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP);
        runOnUiThread(()->{if(view!=null)view.evaluateJavascript("window.receive("+JSONObject.quote(id)+",'"+b64+"')",null);});
    }
    private void fail(String id,String message) {
        try{reply(id,new JSONObject().put("error",message));}catch(Exception ignored){}
    }
    private void request(String id,String action,String data) {
        worker.execute(()->{
            try {
                JSONObject response=computers.request(action,new JSONObject(data));
                if(action.equals("state")){
                    boolean available=Edge.hasModels(getApplicationContext());
                    response.put("installedVersion",updates.installedVersion()).put("edge",available&&Edge.canChat).put("offlineSpeech",available);
                    Edge.prepare(getApplicationContext());
                }
                reply(id,response);
            }
            catch(javax.net.ssl.SSLException e){fail(id,"电脑证书不匹配或已过期，请核对电脑并重新配对");}
            catch(Exception e){fail(id,action.equals("send")?"未确认送达，请先检查队列，避免重复发送":"无法连接，请检查电脑端窗口和网络，确认两端在同一局域网或私有 VPN");}
        });
    }
    public final class Phone {
        @JavascriptInterface public void call(String id,String action,String data) {
            if("fileThumb".equals(action)){
                worker.execute(()->{
                    try{reply(id,RemoteFile.thumb(MainActivity.this,new JSONObject(data)));}
                    catch(Exception e){fail(id,"暂时无法读取封面");}
                });
            }else if("viewFile".equals(action)){
                runOnUiThread(()->{
                    try{
                        JSONObject args=new JSONObject(data);
                        if(!args.getString("key").matches("[0-9a-f-]{36}")||args.getLong("size")<=0)throw new Exception();
                        startActivity(new Intent(MainActivity.this,FileActivity.class).putExtra("source",data));
                        reply(id,new JSONObject());
                    }catch(Exception e){fail(id,"请刷新后重新打开文件");}
                });
            }else if("connectTail".equals(action)){runOnUiThread(()->connectTailscale(id));}
            else if("otaCancel".equals(action)){
                updates.cancelled.set(true);reply(id,new JSONObject());
            }else if("otaCheck".equals(action)||"otaDownload".equals(action)||"otaInstall".equals(action)){
                updater.execute(()->{
                    try{
                        String version=new JSONObject(data).optString("version");
                        if("otaCheck".equals(action))reply(id,updates.check());
                        else if("otaDownload".equals(action))reply(id,updates.download(version,pct->runOnUiThread(()->{
                            if(view!=null)view.evaluateJavascript("window.otaProgress && window.otaProgress("+pct+")",null);
                        })));
                        else{
                            Intent intent=updates.installer(version);
                            runOnUiThread(()->{
                                try{
                                    if(!resumed){fail(id,"请在前台确认安装");return;}
                                    boolean permission=android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES.equals(intent.getAction());
                                    if(permission)startActivity(intent);
                                    else{
                                        if(installingVersion!=null){fail(id,"系统安装器正在运行");return;}
                                        startActivityForResult(intent,UPDATE_INSTALL);
                                        installingVersion=version;
                                    }
                                    reply(id,new JSONObject().put("permission",permission));
                                }catch(Exception e){fail(id,"无法打开系统安装页面");}
                            });
                        }
                    }catch(Exception e){
                        fail(id,"otaCheck".equals(action)?"未能从 GitHub 获取正式版本，请检查网络后重试":
                            updates.cancelled.get()?"已取消下载":"更新包下载或验证失败，未安装。请重新检查更新");
                    }
                });
            }else if("cacheRead".equals(action)||"cacheWrite".equals(action)||"cacheClear".equals(action)){
                disk.execute(()->{
                    try{
                        reply(id,computers.cache(action,new JSONObject(data)));
                    }catch(Exception e){fail(id,"无法读写手机缓存");}
                });
            }else if("dotSettings".equals(action)){
                runOnUiThread(()->{DotWatch.settings(MainActivity.this);reply(id,new JSONObject());});
            }else if("nextIntent".equals(action)){
                try{
                    JSONObject info=new JSONObject(data);
                    Edge.classify(MainActivity.this,info.optString("title"),info.optString("answer"),intent->{
                        try{reply(id,new JSONObject().put("intent",intent));}catch(Exception e){fail(id,"未能识别建议类型");}
                    });
                }catch(Exception e){fail(id,"未能识别建议类型");}
            }else if("gallery".equals(action)||"camera".equals(action)||"clipboard".equals(action)||"voice".equals(action)){
                runOnUiThread(()->{
                    if("voice".equals(action)&&mediaId==null){
                        try{voiceComputer=new JSONObject(data).optString("computer");}
                        catch(Exception e){fail(id,"请重新选择电脑");return;}
                    }
                    launchInput(id,action);
                });
            }else if("voiceStop".equals(action)||"voiceCancel".equals(action)){
                runOnUiThread(()->{if(voice!=null)voice.stop("voiceCancel".equals(action));reply(id,new JSONObject());});
            }else if("scan".equals(action)){
                runOnUiThread(()->{
                    if(scanId!=null){fail(id,"相机已打开");return;}
                    scanId=id;
                    if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)openScanner();
                    else requestPermissions(new String[]{Manifest.permission.CAMERA},10);
                });
            }else request(id,action,data);
        }
    }
    private void launchInput(String id,String action){
        if(mediaId!=null||!resumed){fail(id,"请先回到当前输入框");return;}
        mediaId=id;
        try{
            if("voice".equals(action)||"camera".equals(action)){
                boolean mic="voice".equals(action);
                String permission=mic?Manifest.permission.RECORD_AUDIO:Manifest.permission.CAMERA;
                if(checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED)
                    requestPermissions(new String[]{permission},mic?21:22);
                else if(mic)startVoice();else takePhoto();
            }else if("gallery".equals(action)){
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
                startActivityForResult(pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),23);
            }else{
                ClipData clip=getSystemService(ClipboardManager.class).getPrimaryClip();
                if(clip==null||clip.getItemCount()==0||clip.getItemAt(0).getUri()==null){abortMedia("剪贴板中没有图片");return;}
                readPhotos(new Intent().setData(clip.getItemAt(0).getUri()));
            }
        }catch(Exception e){abortMedia("设备无法打开这个输入方式");}
    }
    private void abortMedia(String message){
        String id=mediaId;mediaId=null;
        CaptureProvider.clear(this,photo);photo=null;
        if(id!=null){if(message==null)reply(id,new JSONObject());else fail(id,message);}
    }
    private void takePhoto()throws Exception{
        photo=CaptureProvider.prepare(this);
        Intent camera=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,photo);
        camera.setClipData(ClipData.newRawUri("photo",photo));
        camera.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        startActivityForResult(camera,22);
    }
    private void readPhotos(Intent data){
        ArrayList<Uri> uris=new ArrayList<>();
        if(photo!=null)uris.add(photo);
        else if(data!=null&&data.getClipData()!=null){
            ClipData c=data.getClipData();
            if(c.getItemCount()>4){abortMedia("一次最多选择 4 张图片");return;}
            for(int i=0;i<c.getItemCount();i++)uris.add(c.getItemAt(i).getUri());
        }else if(data!=null)uris.add(data.getData());
        final Uri capture=photo;photo=null;
        String id=mediaId;mediaId=null;
        worker.execute(()->{
            try{
                JSONArray images=new JSONArray();
                for(Uri uri:uris)images.put(Photo.encode(getContentResolver(),uri));
                reply(id,new JSONObject().put("images",images));
            }catch(Exception|OutOfMemoryError e){fail(id,"无法读取图片，请尝试其他照片");}
            finally{CaptureProvider.clear(this,capture);}
        });
    }
    private void startVoice(){
        String id=mediaId;
        voice=new Voice();
        voice.start(this,new Voice.Listener(){
            public void level(int volume,int seconds){
                runOnUiThread(()->{if(view!=null&&voice!=null)view.evaluateJavascript("window.micLevel("+volume+","+seconds+")",null);});
            }
            public void partial(String text){
                runOnUiThread(()->{if(view!=null&&voice!=null)view.evaluateJavascript("window.heard("+JSONObject.quote(text)+")",null);});
            }
            public void done(String audio,String error,boolean local){
                runOnUiThread(()->{
                    voice=null;mediaId=null;
                    if(view==null)return;
                    if(error!=null){fail(id,error);return;}
                    if(audio==null){reply(id,new JSONObject());return;}
                    if(local){
                        try{reply(id,new JSONObject().put("text",audio));}catch(Exception e){fail(id,"听写未完成");}
                        return;
                    }
                    view.evaluateJavascript("window.micLevel(-1,0)",null);
                    request(id,"dictate","{\"computer\":"+JSONObject.quote(voiceComputer)+",\"audio\":\""+audio+"\"}");
                });
            }
        });
    }
    private void openScanner(){startActivityForResult(new Intent(this,ScanActivity.class),11);}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result) {
        super.onRequestPermissionsResult(request,permissions,result);
        if((request==21||request==22)&&mediaId!=null){
            if(result.length==0||result[0]!=PackageManager.PERMISSION_GRANTED){
                abortMedia(request==21?"没有麦克风权限，可使用键盘语音输入":"没有相机权限，可从相册选择");return;
            }
            try{if(request==21)startVoice();else takePhoto();}
            catch(Exception e){abortMedia("无法启动输入");}
            return;
        }
        if(request==10){
            if(result.length>0 && result[0]==PackageManager.PERMISSION_GRANTED)openScanner();
            else{fail(scanId,"未开启相机，可改用粘贴配对串");scanId=null;}
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if(code==UPDATE_INSTALL){reportUpdateResult();return;}
        if((code==22||code==23)&&mediaId!=null){
            if(result==RESULT_OK)readPhotos(data);else abortMedia(null);
            return;
        }
        if(code==11&&scanId!=null) {
            if(result==RESULT_OK&&data!=null)request(scanId,"pair","{\"code\":"+JSONObject.quote(data.getStringExtra("code"))+"}");
            else fail(scanId,"扫码未完成，可重试或粘贴配对串");
            scanId=null;
        }
    }
    private void reportUpdateResult(){
        String target=installingVersion;
        installingVersion=null;
        if(view==null)return;
        try{
            String version=updates.readInstalledVersion();
            view.evaluateJavascript("window.otaFinished("+JSONObject.quote(version)+","+JSONObject.quote(target==null?"":target)+")",null);
        }catch(Exception ignored){}
    }
    @Override protected void onSaveInstanceState(Bundle out){
        super.onSaveInstanceState(out);
        out.putString("installingVersion",installingVersion);
    }
    @Override public void onBackPressed(){
        if(view!=null)view.evaluateJavascript("window.backOrbit ? window.backOrbit() : false",value->{if(!"true".equals(value))moveTaskToBack(true);});
    }
    @Override protected void onPause(){
        BackgroundSync.foreground=false;
        resumed=false;if(voice!=null)voice.stop(true);
        if(view!=null){view.evaluateJavascript("window.pauseOrbit && window.pauseOrbit(true)",null);view.onPause();}
        super.onPause();
    }
    @Override protected void onResume(){
        super.onResume();
        BackgroundSync.foreground=true;
        resumed=true;
        if(view!=null){view.onResume();view.evaluateJavascript("window.pauseOrbit && window.pauseOrbit(false)",null);}
    }
    @Override protected void onDestroy(){
        if(voice!=null)voice.stop(true);
        updates.cancelled.set(true);updater.shutdownNow();disk.shutdown();worker.shutdownNow();view.removeJavascriptInterface("Orbit");view.destroy();view=null;super.onDestroy();
    }
}
