package com.orbit.companion;

import android.content.Context;
import android.media.MediaDataSource;
import android.graphics.*;
import android.media.MediaMetadataRetriever;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;

final class RemoteFile extends MediaDataSource {
    private final Computers computers;
    private final String computer,id,key,variant;
    private final long size;
    private volatile boolean stopped;
    private long start=-1;
    private byte[] bytes;
    private final java.util.LinkedHashMap<Long,byte[]> chunks=new java.util.LinkedHashMap<Long,byte[]>(16,.75f,true);
    RemoteFile(Context c,JSONObject f)throws Exception{
        computers=Computers.get(c);
        computer=f.getString("computer");id=f.getString("id");key=f.getString("key");size=f.getLong("size");variant=f.optString("variant","");
    }
    public long getSize(){return size;}
    public void close(){stopped=true;}
    public synchronized int readAt(long pos,byte[] buffer,int offset,int count)throws IOException{
        if(stopped||pos<0)throw new IOException();
        if(count==0)return 0;
        if(pos>=size)return -1;
        if(bytes==null||pos<start||pos>=start+bytes.length){
            long block=(pos/524288)*524288;
            bytes=chunks.get(block);start=block;
            if(bytes==null)try{
                JSONObject r=computers.request("file",new JSONObject().put("computer",computer).put("id",id).put("key",key).put("offset",block).put("variant",variant.isEmpty()?JSONObject.NULL:variant));
                if(stopped||r.getLong("offset")!=block||r.getLong("size")!=size)throw new IOException();
                byte[] b=Base64.decode(r.getString("data"),Base64.DEFAULT);
                if(b.length==0||b.length>size-block)throw new IOException();
                bytes=b;start=block;chunks.put(block,b);if(chunks.size()>16)chunks.remove(chunks.keySet().iterator().next());
            }catch(Exception ex){throw new IOException(ex);}
        }
        int i=(int)(pos-start),n=Math.min(bytes.length-i,count);
        System.arraycopy(bytes,i,buffer,offset,n);
        return n;
    }
    InputStream stream(){
        return new InputStream(){
            long pos;
            public int read()throws IOException{byte[] b=new byte[1];return read(b,0,1)==1?b[0]&255:-1;}
            public int read(byte[] buf,int off,int len)throws IOException{
                int n=readAt(pos,buf,off,len);if(n>0)pos+=n;return n;
            }
            public long skip(long n){long k=Math.max(0,Math.min(n,size-pos));pos+=k;return k;}
        };
    }
    Bitmap image(int limit)throws IOException{
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        BitmapFactory.decodeStream(stream(),null,o);
        if(o.outWidth<=0||o.outHeight<=0)throw new IOException();
        o.inJustDecodeBounds=false;o.inSampleSize=1;
        while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>limit)o.inSampleSize*=2;
        Bitmap b=BitmapFactory.decodeStream(stream(),null,o);
        if(b==null)throw new IOException();
        return b;
    }
    Bitmap poster()throws Exception{
        MediaMetadataRetriever r=new MediaMetadataRetriever();
        try{
            r.setDataSource(this);
            String w=r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH);
            String h=r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT);
            double ratio=Double.parseDouble(w)/Double.parseDouble(h);
            if(!(ratio>0))throw new IOException();
            if(android.os.Build.VERSION.SDK_INT<27){
                if(Double.parseDouble(w)*Double.parseDouble(h)>8500000)return null;
                Bitmap full=r.getFrameAtTime(500000,MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                if(full==null)return null;
                float k=Math.min(1f,640f/Math.max(full.getWidth(),full.getHeight()));
                Bitmap small=Bitmap.createScaledBitmap(full,Math.max(1,(int)(full.getWidth()*k)),Math.max(1,(int)(full.getHeight()*k)),true);
                if(small!=full)full.recycle();
                return small;
            }
            return r.getScaledFrameAtTime(500000,MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
                Math.max(1,(int)(640*Math.min(1,ratio))),Math.max(1,(int)(640*Math.min(1,1/ratio))));
        }finally{r.release();}
    }
    static JSONObject thumb(Context context,JSONObject args)throws Exception{
        JSONObject request=new JSONObject(args.toString()).put("prepare","thumb");
        // Never fall back to reading the original image/video to draw a list cover.
        return Computers.get(context).request("file",request);
    }
}
