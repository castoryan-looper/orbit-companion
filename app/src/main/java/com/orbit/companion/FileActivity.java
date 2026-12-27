package com.orbit.companion;

import android.app.Activity;
import android.content.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.view.*;
import android.widget.*;
import android.webkit.MimeTypeMap;
import org.json.JSONObject;
import java.io.*;
import java.util.Locale;
import java.util.concurrent.*;

public final class FileActivity extends Activity {
    final ExecutorService jobs=Executors.newSingleThreadExecutor();
    JSONObject args;
    String name,kind,mime;
    LinearLayout root,header,footer;
    FrameLayout stage;
    TextView status;
    Button save;
    RemoteFile source;
    volatile RemoteFile download;
    volatile boolean stopped;
    boolean full,prepared,loading;
    MediaPlayer player;
    MediaController controls;
    TextureView video;
    Surface surface;
    File temp;
    int page,pages;
    int dp(int v){return Math.round(getResources().getDisplayMetrics().density*v);}
    Button button(LinearLayout parent,String title,Runnable action){
        Button b=new Button(this);b.setText(title);b.setTextColor(0xffd0e1ff);b.setTextSize(14);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setPadding(dp(12),0,dp(12),0);
        b.setBackgroundColor(Color.TRANSPARENT);b.setOnClickListener(v->action.run());
        parent.addView(b,-2,dp(52));return b;
    }
    TextView label(String text){
        TextView t=new TextView(this);t.setText(text);t.setTextColor(Color.WHITE);t.setTextSize(14);
        t.setGravity(Gravity.CENTER);t.setPadding(dp(8),dp(6),dp(8),dp(6));return t;
    }
    void note(String text){runOnUiThread(()->{if(!stopped)status.setText(text);});}
    void job(Callable<Void> task){
        jobs.submit(()->{try{task.call();}catch(Exception e){note("读取失败，请刷新任务或检查电脑连接");}return null;});
    }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().getDecorView().setSystemUiVisibility(0);
        getWindow().setStatusBarColor(0xff11141b);getWindow().setNavigationBarColor(0xff11141b);
        try{
            args=new JSONObject(getIntent().getStringExtra("source"));name=args.getString("name");kind=args.getString("kind");
            mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT));
            if(mime==null)mime="application/octet-stream";
            source=new RemoteFile(this,args);
        }catch(Exception e){finish();return;}
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(0xff11141b);
        header=new LinearLayout(this);header.setGravity(Gravity.CENTER_VERTICAL);root.addView(header,-1,-2);
        button(header,"返回",this::finish);
        TextView title=label(name);title.setMaxLines(2);title.setEllipsize(android.text.TextUtils.TruncateAt.MIDDLE);
        header.addView(title,new LinearLayout.LayoutParams(0,-2,1));
        save=button(header,"下载原件",()->new android.app.AlertDialog.Builder(this).setTitle("下载原文件").setMessage(String.format(Locale.ROOT,"将传输约 %.1f MB，是否继续？",args.optLong("size")/1048576.0)).setNegativeButton("取消",null).setPositiveButton("下载",(d,w)->saveAs()).show());
        stage=new FrameLayout(this);root.addView(stage,new LinearLayout.LayoutParams(-1,0,1));
        status=label("正在读取…");root.addView(status,-1,-2);
        footer=new LinearLayout(this);footer.setGravity(Gravity.CENTER);root.addView(footer,-1,-2);
        setContentView(root);
        if(kind.equals("image")||kind.equals("video")){
            if(args.optBoolean("original",false))openMedia();
            else{
                button(footer,"打开原件",()->new android.app.AlertDialog.Builder(this).setTitle("加载原文件？").setMessage(String.format(Locale.ROOT,"原文件 %.1f MB，视频码率较高时加载可能较慢。",args.optLong("size")/1048576.0)).setNegativeButton("取消",null).setPositiveButton("加载原件",(d,w)->{try{JSONObject copy=new JSONObject(args.toString()).put("original",true);startActivity(new Intent(this,FileActivity.class).putExtra("source",copy.toString()));finish();}catch(Exception e){note("无法打开");}}).show());
                job(()->{
                    note("电脑正在准备省流预览…首次生成需要时间，可返回稍后再试");
                    for(int attempt=0;attempt<300&&!stopped;attempt++){
                        JSONObject request=new JSONObject(args.toString()).put("prepare","preview");
                        JSONObject ready=Computers.get(this).request("file",request);
                        if(ready.optBoolean("pending")){Thread.sleep(2000);continue;}
                        if(ready.has("error")||ready.optBoolean("unavailable")){note("电脑端省流预览不可用；请启用 FFmpeg，或明确选择打开原件");return null;}
                        ready.put("computer",args.getString("computer")).put("id",args.getString("id"));
                        source.close();source=new RemoteFile(this,ready);
                        if(stopped){source.close();return null;}
                        if(kind.equals("image"))show(source.image(1600),"省流预览 · 双指缩放 · 下载保存原件");
                        else runOnUiThread(()->{if(!stopped)movie();});
                        return null;
                    }
                    if(!stopped)note("预览仍在生成，请稍后重新打开；没有自动下载原视频");return null;
                });
            }
        }
        else if(kind.equals("pdf")){
            button(footer,"上一页",()->page(page-1));button(footer,"下一页",()->page(page+1));
            if(source.getSize()>200L*1024*1024){note("PDF 超过 200 MB，请下载查看");return;}
            job(()->{
                File[] stale=getCacheDir().listFiles((dir,n)->n.startsWith("orbit-preview-")&&n.endsWith(".pdf"));
                if(stale!=null)for(File f:stale)if(f.lastModified()<System.currentTimeMillis()-86400000L)f.delete();
                temp=File.createTempFile("orbit-preview-", ".pdf",getCacheDir());
                try(OutputStream out=new FileOutputStream(temp)){copy(source,out,"加载 PDF");}
                if(stopped){temp.delete();return null;}
                try(PdfRenderer pdf=pdf()){pages=pdf.getPageCount();}
                runOnUiThread(()->{if(!stopped)page(0);});return null;
            });
        }else{
            TextView file=label(name+"\n\n"+String.format(Locale.ROOT,"%.2f MB",source.getSize()/1048576.0));
            stage.addView(file,-1,-1);note("点击右上角下载，选择保存位置");
        }
    }
    void openMedia(){
        if(kind.equals("image"))job(()->{show(source.image(3072),"原图 · 双指缩放");return null;});
        else movie();
    }
    PdfRenderer pdf()throws IOException{
        return new PdfRenderer(ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY));
    }
    void page(int n){
        if(n<0||n>=pages||loading)return;
        loading=true;note("正在排版…");
        job(()->{
            try(PdfRenderer doc=pdf();PdfRenderer.Page p=doc.openPage(n)){
                float scale=2400f/Math.max(p.getWidth(),p.getHeight());
                Bitmap img=Bitmap.createBitmap(Math.max(1,(int)(p.getWidth()*scale)),Math.max(1,(int)(p.getHeight()*scale)),Bitmap.Config.ARGB_8888);
                img.eraseColor(Color.WHITE);p.render(img,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                runOnUiThread(()->page=n);show(img,"第 "+(n+1)+" / "+pages+" 页 · 双指缩放");
            }finally{runOnUiThread(()->loading=false);}
            return null;
        });
    }
    void show(Bitmap img,String caption){
        runOnUiThread(()->{
            if(stopped){img.recycle();return;}
            stage.removeAllViews();stage.addView(new Zoom(this,img),-1,-1);note(caption);
        });
    }
    static final class Zoom extends ImageView {
        float zoom=1,x,y,lastX,lastY;
        final ScaleGestureDetector pinch;
        final GestureDetector tap;
        Zoom(Context c,Bitmap b){
            super(c);setImageBitmap(b);setScaleType(ScaleType.MATRIX);
            pinch=new ScaleGestureDetector(c,new ScaleGestureDetector.SimpleOnScaleGestureListener(){
                public boolean onScale(ScaleGestureDetector d){
                    float prev=zoom;zoom=Math.max(1,Math.min(8,zoom*d.getScaleFactor()));
                    x+=(d.getFocusX()-getWidth()/2f-x)*(1-zoom/prev);
                    y+=(d.getFocusY()-getHeight()/2f-y)*(1-zoom/prev);position();return true;
                }
            });
            tap=new GestureDetector(c,new GestureDetector.SimpleOnGestureListener(){
                public boolean onDown(MotionEvent e){return true;}
                public boolean onDoubleTap(MotionEvent e){x=y=0;zoom=zoom==1?2:1;position();return true;}
            });
        }
        void position(){
            float w=getDrawable().getIntrinsicWidth(),h=getDrawable().getIntrinsicHeight();
            float s=Math.min(getWidth()/w,getHeight()/h)*zoom;
            float dx=(getWidth()-w*s)/2f,dy=(getHeight()-h*s)/2f;
            x=dx>=0?0:Math.max(dx,Math.min(-dx,x));y=dy>=0?0:Math.max(dy,Math.min(-dy,y));
            Matrix m=new Matrix();m.setScale(s,s);m.postTranslate(dx+x,dy+y);setImageMatrix(m);
        }
        protected void onSizeChanged(int w,int h,int ow,int oh){super.onSizeChanged(w,h,ow,oh);position();}
        public boolean onTouchEvent(MotionEvent e){
            pinch.onTouchEvent(e);tap.onTouchEvent(e);
            if(e.getPointerCount()==1&&e.getActionMasked()==MotionEvent.ACTION_MOVE&&!pinch.isInProgress()){
                x+=e.getX()-lastX;y+=e.getY()-lastY;position();
            }
            int i=e.getActionMasked()==MotionEvent.ACTION_POINTER_UP&&e.getActionIndex()==0?1:0;
            lastX=e.getX(i);lastY=e.getY(i);return true;
        }
    }
    void movie(){
        video=new TextureView(this);stage.addView(video,-1,-1);
        controls=new MediaController(this);controls.setAnchorView(stage);
        button(footer,"播放 / 暂停",()->{if(prepared){if(player.isPlaying())player.pause();else player.start();controls.show();}});
        button(footer,"全屏",()->fullscreen(true));
        stage.setOnClickListener(v->{if(prepared){if(controls.isShowing())controls.hide();else controls.show();}});
        stage.addOnLayoutChangeListener((v,l,t,r,b,a,c,d,e)->fit());
        video.setSurfaceTextureListener(new TextureView.SurfaceTextureListener(){
            public void onSurfaceTextureAvailable(SurfaceTexture s,int w,int h){
                surface=new Surface(s);
                if(player!=null){player.setSurface(surface);return;}
                player=new MediaPlayer();
                player.setSurface(surface);
                player.setOnErrorListener((m,a,b)->{prepared=false;controls.hide();fullscreen(false);note("无法播放，请检查连接或下载后使用其他播放器");return true;});
                player.setOnVideoSizeChangedListener((m,x,y)->fit());
                player.setOnPreparedListener(m->{
                    if(stopped)return;
                    prepared=true;fit();note(args.optBoolean("original",false)?"原视频 · 点击显示进度条":"省流预览 · 点击显示进度条 · 下载保存原件");
                    controls.setMediaPlayer(new MediaController.MediaPlayerControl(){
                        public void start(){if(prepared)m.start();}
                        public void pause(){if(prepared)m.pause();}
                        public int getDuration(){return prepared?m.getDuration():0;}
                        public int getCurrentPosition(){return prepared?m.getCurrentPosition():0;}
                        public void seekTo(int ms){if(prepared)m.seekTo(ms);}
                        public boolean isPlaying(){return prepared&&m.isPlaying();}
                        public int getBufferPercentage(){return 0;}
                        public boolean canPause(){return true;}
                        public boolean canSeekBackward(){return true;}
                        public boolean canSeekForward(){return true;}
                        public int getAudioSessionId(){return m.getAudioSessionId();}
                    });
                    if(active){m.start();controls.show();}
                });
                player.setOnCompletionListener(m->{if(!stopped)controls.show(0);});
                job(()->{if(!stopped){player.setDataSource(source);player.prepareAsync();}return null;});
            }
            public void onSurfaceTextureSizeChanged(SurfaceTexture s,int w,int h){fit();}
            public void onSurfaceTextureUpdated(SurfaceTexture s){}
            public boolean onSurfaceTextureDestroyed(SurfaceTexture s){
                if(!stopped&&player!=null)player.setSurface(null);
                if(surface!=null){surface.release();surface=null;}return true;
            }
        });
    }
    void fit(){
        if(!prepared||stopped||video.getWidth()==0||video.getHeight()==0)return;
        float w=video.getWidth(),h=video.getHeight(),vw=player.getVideoWidth(),vh=player.getVideoHeight();
        if(vw<=0||vh<=0)return;
        float s=Math.min(w/vw,h/vh);
        Matrix m=new Matrix();m.setScale(s*vw/w,s*vh/h,w/2,h/2);video.setTransform(m);
    }
    void fullscreen(boolean on){
        full=on;int v=on?View.GONE:View.VISIBLE;
        header.setVisibility(v);footer.setVisibility(v);status.setVisibility(v);
        getWindow().getDecorView().setSystemUiVisibility(on?View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY:0);
    }
    public void onBackPressed(){if(full)fullscreen(false);else super.onBackPressed();}
    boolean active;
    protected void onResume(){super.onResume();active=true;}
    protected void onPause(){active=false;if(prepared&&player.isPlaying())player.pause();if(controls!=null)controls.hide();super.onPause();}
    void copy(RemoteFile src,OutputStream out,String action)throws IOException{
        long total=0;byte[] buf=new byte[65536];int pct=-1;
        while(total<src.getSize()){
            if(stopped)throw new IOException();
            int n=src.readAt(total,buf,0,buf.length);if(n<=0)throw new IOException();
            out.write(buf,0,n);total+=n;
            int next=(int)(100*total/src.getSize());
            if(next!=pct){pct=next;note(action+" "+pct+"%");}
        }
        out.flush();
    }
    void saveAs(){
        if(prepared&&player.isPlaying())player.pause();
        if(kind.equals("image")&&Build.VERSION.SDK_INT>=29){
            saveFile(null);return;
        }
        try{startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(mime).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,name),34);}
        catch(Exception e){note("未找到系统文件选择器");}
    }
    protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(code==34&&result==RESULT_OK&&data!=null&&data.getData()!=null)saveFile(data.getData());
    }
    void saveFile(Uri target){
        save.setEnabled(false);note("准备下载…");
        job(()->{
            ContentResolver cr=getContentResolver();Uri dest=target;boolean done=false;
            try(RemoteFile src=new RemoteFile(this,args)){
                download=src;
                if(dest==null){
                    ContentValues v=new ContentValues();v.put("_display_name",name);v.put("mime_type",mime);
                    v.put("relative_path","Pictures/Orbit");v.put("is_pending",1);
                    dest=cr.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,v);
                }
                if(dest==null)throw new IOException();
                try(OutputStream out=cr.openOutputStream(dest,"w")){if(out==null)throw new IOException();copy(src,out,"正在保存");}
                if(target==null){ContentValues v=new ContentValues();v.put("is_pending",0);if(cr.update(dest,v,null,null)<1)throw new IOException();}
                done=true;note(target==null?"已保存到相册 · Orbit":"已保存到所选位置");
            }finally{
                if(!done&&target==null&&dest!=null)try{cr.delete(dest,null,null);}catch(Exception ignored){}
                download=null;runOnUiThread(()->save.setEnabled(true));
            }
            return null;
        });
    }
    protected void onDestroy(){
        stopped=true;prepared=false;
        if(source!=null)source.close();if(download!=null)download.close();
        if(controls!=null)controls.hide();
        jobs.execute(()->{if(player!=null)player.release();if(temp!=null)temp.delete();});
        jobs.shutdown();super.onDestroy();
    }
}
