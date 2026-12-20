package com.orbit.companion;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Separate from the pairing credential. Only app-owned names are accepted.
final class Vault {
    static final String HISTORY="history",INDEX="index";
    private final File root;
    Vault(Context context){this(context,"primary");}
    private final String scope;
    Vault(Context context,String pc){
        if(!pc.matches("primary|[0-9a-f]{32}"))throw new IllegalArgumentException();
        scope=pc.equals("primary")?"":pc+"/";
        root=scope.isEmpty()?context.getNoBackupFilesDir():new File(context.getNoBackupFilesDir(),pc);
        if(!root.isDirectory()&&!root.mkdirs()&&!root.isDirectory())throw new IllegalStateException();
    }
    private AtomicFile file(String name){
        if(!INDEX.equals(name)&&!HISTORY.equals(name)&&!name.matches("thread-[0-9a-f]{64}"))throw new IllegalArgumentException();
        return new AtomicFile(new File(root,"orbit-"+name+".bin"));
    }
    private static synchronized SecretKey key()throws Exception{
        String id="OrbitPrivateData1";
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(store.containsAlias(id))return (SecretKey)store.getKey(id,null);
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        gen.init(new KeyGenParameterSpec.Builder(id,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }
    synchronized void save(String name,String json)throws Exception{
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key());
        cipher.updateAAD((scope+name).getBytes(StandardCharsets.UTF_8));
        byte[] bytes=cipher.doFinal(json.getBytes(StandardCharsets.UTF_8));
        AtomicFile dst=file(name);
        FileOutputStream out=dst.startWrite();
        try{out.write(cipher.getIV());out.write(bytes);dst.finishWrite(out);}
        catch(Exception e){dst.failWrite(out);throw e;}
    }
    synchronized JSONObject load(String name){
        try{
            byte[] bytes=file(name).readFully();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,bytes,0,12));
            cipher.updateAAD((scope+name).getBytes(StandardCharsets.UTF_8));
            return new JSONObject(new String(cipher.doFinal(bytes,12,bytes.length-12),StandardCharsets.UTF_8));
        }catch(Exception ignored){return new JSONObject();}
    }
    synchronized void clear(String name){file(name).delete();}
    private static String threadName(String id)throws Exception{
        byte[] hash=java.security.MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8));
        StringBuilder out=new StringBuilder("thread-");
        for(byte b:hash)out.append(String.format(java.util.Locale.US,"%02x",b&255));
        return out.toString();
    }
    private final java.util.HashSet<String> allowed=new java.util.HashSet<>();
    synchronized void allow(org.json.JSONArray tasks)throws Exception{
        java.util.HashSet<String> next=new java.util.HashSet<>();
        for(int i=0;i<tasks.length();i++)next.add(tasks.getJSONObject(i).getString("id"));
        if(!next.equals(allowed)){
            allowed.clear();allowed.addAll(next);
            prune(false);
        }
    }
    synchronized JSONObject readThread(String id)throws Exception{
        if(!allowed.contains(id))return new JSONObject();
        String name=threadName(id);
        JSONObject obj=load(name);
        if(!id.equals(obj.optString("id")))return new JSONObject();
        file(name).getBaseFile().setLastModified(System.currentTimeMillis());
        return obj;
    }
    synchronized void writeThread(JSONObject src)throws Exception{
        String id=src.getString("id");
        if(!allowed.contains(id))return;
        JSONObject disk=new JSONObject(src,new String[]{"id","format","messages","timeline","results"});
        String json=disk.toString();
        if(json.length()>1000000)return;
        save(threadName(id),json);
        prune(false);
    }
    synchronized void prune(boolean all)throws Exception{
        File[] files=root.listFiles((dir,name)->name.matches("orbit-thread-[0-9a-f]{64}\\.bin(?:\\.bak|\\.new)?"));
        if(files==null)return;
        java.util.HashSet<String> keep=new java.util.HashSet<>();
        if(!all)for(String id:allowed)keep.add("orbit-"+threadName(id)+".bin");
        java.util.Arrays.sort(files,(a,b)->Long.compare(b.lastModified(),a.lastModified()));
        long total=0;int count=0;
        for(File f:files){
            String name=f.getName().replaceFirst("\\.(bak|new)$","");
            if(!keep.contains(name)||count>=24||total+f.length()>12L*1024*1024){f.delete();continue;}
            total+=f.length();count++;
        }
    }
    synchronized void revoke()throws Exception{allowed.clear();clear(INDEX);prune(true);}
}
