package com.orbit.companion;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;
import java.util.UUID;

// Each camera intent gets a grant for a single random file in private cache.
public final class CaptureProvider extends ContentProvider {
    static final String AUTHORITY="com.orbit.companion.photo";
    static Uri prepare(Context ctx)throws IOException{
        File f=new File(ctx.getCacheDir(),"shot-"+UUID.randomUUID()+".jpg");
        if(!f.createNewFile())throw new IOException();
        return Uri.parse("content://"+AUTHORITY+"/"+f.getName());
    }
    private static File file(Context ctx,Uri uri){
        if(!AUTHORITY.equals(uri.getAuthority())||!uri.getPath().matches("/shot-[0-9a-f-]{36}\\.jpg"))throw new SecurityException();
        return new File(ctx.getCacheDir(),uri.getLastPathSegment());
    }
    static void clear(Context ctx,Uri uri){
        if(uri==null)return;
        ctx.revokeUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        file(ctx,uri).delete();
    }
    public boolean onCreate(){return true;}
    public String getType(Uri uri){return "image/jpeg";}
    public ParcelFileDescriptor openFile(Uri uri,String mode)throws FileNotFoundException{
        return ParcelFileDescriptor.open(file(getContext(),uri),mode.equals("r")?ParcelFileDescriptor.MODE_READ_ONLY:
            ParcelFileDescriptor.MODE_READ_WRITE|ParcelFileDescriptor.MODE_TRUNCATE);
    }
    public Cursor query(Uri uri,String[] columns,String where,String[] args,String sort){
        File f=file(getContext(),uri);
        MatrixCursor cursor=new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE});
        cursor.addRow(new Object[]{f.getName(),f.length()});return cursor;
    }
    public Uri insert(Uri u,ContentValues v){throw new UnsupportedOperationException();}
    public int delete(Uri u,String w,String[] a){throw new UnsupportedOperationException();}
    public int update(Uri u,ContentValues v,String w,String[] a){throw new UnsupportedOperationException();}
}
