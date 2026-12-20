package com.orbit.companion;

import android.app.Activity;
import android.content.Intent;
import android.graphics.SurfaceTexture;
import android.hardware.Camera;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.concurrent.*;

@SuppressWarnings("deprecation")
public final class ScanActivity extends Activity implements TextureView.SurfaceTextureListener {
    private TextureView preview;
    private Camera camera;
    private final ExecutorService decoder=Executors.newSingleThreadExecutor();
    private final QRCodeReader reader=new QRCodeReader();
    private int w,h;
    private volatile boolean busy;
    @Override protected void onCreate(Bundle state){
        super.onCreate(state);
        FrameLayout container=new FrameLayout(this);
        preview=new TextureView(this);preview.setSurfaceTextureListener(this);
        container.addView(preview);
        TextView hint=new TextView(this);
        hint.setText("将电脑上的配对码放在画面中央\n轻触这里返回");
        hint.setTextSize(17);hint.setGravity(Gravity.CENTER);hint.setTextColor(0xffffffff);
        hint.setBackgroundColor(0xc5102925);hint.setPadding(24,60,24,60);
        hint.setOnClickListener(v->finish());
        container.addView(hint,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        setContentView(container);
    }
    private void start(){
        if(camera!=null||!preview.isAvailable())return;
        try{
            camera=Camera.open();
            Camera.Parameters p=camera.getParameters();
            Camera.Size size=p.getPreviewSize();
            int best=Integer.MAX_VALUE;
            for(Camera.Size s:p.getSupportedPreviewSizes()){
                int score=Math.abs(1280-s.width)+Math.abs(720-s.height);
                if(score<best){size=s;best=score;}
            }
            w=size.width;h=size.height;
            p.setPreviewSize(w,h);
            if(p.getSupportedFocusModes().contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(p); camera.setDisplayOrientation(90);
            camera.setPreviewTexture(preview.getSurfaceTexture());
            camera.setPreviewCallback((bytes,source)->{
                if(busy||bytes==null||bytes.length<w*h)return;
                busy=true;
                int width=w,height=h;
                final byte[] y=java.util.Arrays.copyOf(bytes,width*height);
                decoder.execute(()->{
                    try{
                        PlanarYUVLuminanceSource frame=new PlanarYUVLuminanceSource(y,width,height,0,0,width,height,false);
                        String code=reader.decode(new BinaryBitmap(new HybridBinarizer(frame))).getText();
                        if(Transport.validCode(code))runOnUiThread(()->{
                            if(camera!=null){setResult(RESULT_OK,new Intent().putExtra("code",code));finish();}
                        });
                    }catch(ReaderException|RuntimeException ignored){}finally{reader.reset();busy=false;}
                });
            });
            camera.startPreview();
        }catch(Exception ex){stop();finish();}
    }
    private void stop(){if(camera!=null){camera.setPreviewCallback(null);camera.stopPreview();camera.release();camera=null;}}
    public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){start();}
    public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
    public void onSurfaceTextureUpdated(SurfaceTexture t){}
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t){stop();return true;}
    @Override protected void onPause(){stop();super.onPause();}
    @Override protected void onResume(){super.onResume();start();}
    @Override protected void onDestroy(){decoder.shutdownNow();super.onDestroy();}
}
