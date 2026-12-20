package com.orbit.companion;

import android.content.ContentResolver;
import android.graphics.*;
import android.media.ExifInterface;
import android.net.Uri;
import android.util.Base64;
import java.io.*;

final class Photo {
    static String encode(ContentResolver resolver,Uri uri)throws IOException{
        if(uri==null||!"content".equals(uri.getScheme()))throw new IOException();
        BitmapFactory.Options options=new BitmapFactory.Options();
        options.inJustDecodeBounds=true;
        try(InputStream in=resolver.openInputStream(uri)){BitmapFactory.decodeStream(in,null,options);}
        int width=options.outWidth,height=options.outHeight;
        if(width<1||height<1||width>48000||height>48000)throw new IOException();
        int orientation=1;
        try(InputStream in=resolver.openInputStream(uri)){
            orientation=new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
        }catch(IOException ignored){}
        options.inJustDecodeBounds=false;
        options.inSampleSize=1;
        while(Math.max(width,height)/options.inSampleSize>3000)options.inSampleSize*=2;
        Bitmap original;
        try(InputStream in=resolver.openInputStream(uri)){original=BitmapFactory.decodeStream(in,null,options);}
        if(original==null)throw new IOException();
        Matrix transform=new Matrix();
        switch(orientation){
            case 2:transform.setScale(-1,1);break;
            case 3:transform.setRotate(180);break;
            case 4:transform.setScale(1,-1);break;
            case 5:transform.setRotate(90);transform.postScale(-1,1);break;
            case 6:transform.setRotate(90);break;
            case 7:transform.setRotate(-90);transform.postScale(-1,1);break;
            case 8:transform.setRotate(-90);break;
        }
        float scale=Math.min(1f,1800f/Math.max(original.getWidth(),original.getHeight()));
        transform.postScale(scale,scale);
        RectF area=new RectF(0,0,original.getWidth(),original.getHeight());
        transform.mapRect(area);transform.postTranslate(-area.left,-area.top);
        Bitmap b=Bitmap.createBitmap(Math.max(1,Math.round(area.width())),Math.max(1,Math.round(area.height())),Bitmap.Config.ARGB_8888);
        Canvas canvas=new Canvas(b);
        canvas.drawColor(Color.WHITE);
        canvas.drawBitmap(original,transform,new Paint(Paint.FILTER_BITMAP_FLAG));
        original.recycle();
        try{
            ByteArrayOutputStream out=new ByteArrayOutputStream();
            for(int quality:new int[]{88,78,65,50,35}){
                out.reset();
                if(b.compress(Bitmap.CompressFormat.JPEG,quality,out)&&out.size()<=1048576)
                    return "data:image/jpeg;base64,"+Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP);
            }
            throw new IOException();
        }finally{b.recycle();}
    }
}
