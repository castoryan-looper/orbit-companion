package com.orbit.companion;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.IOException;
import java.util.*;
import org.json.JSONArray;
import org.json.JSONObject;

// Only local opaque handles enter the WebView. Never fall back to another computer.
final class Computers {
    private final Context context;
    private final SharedPreferences directory;
    private final Map<String,Peer> peers=new java.util.concurrent.ConcurrentHashMap<>();
    private final Object changes=new Object();
    private static Computers instance;
    static synchronized Computers get(Context context){
        if(instance==null)instance=new Computers(context.getApplicationContext());
        return instance;
    }
    private final class Peer {
        final String id;
        final Transport link;
        final Vault vault;
        final String session=UUID.randomUUID().toString();
        Peer(String id){
            this.id=id;
            link=new Transport(context,id);
            vault=new Vault(context,id);
        }
        JSONObject descriptor()throws Exception{
            synchronized(vault){
                JSONObject index=vault.load(Vault.INDEX);
                if(index.has("tasks"))vault.allow(index.getJSONArray("tasks"));
                return new JSONObject().put("key",id).put("cacheSession",session).put("cached",index);
            }
        }
        void saveIndex(JSONObject src)throws Exception{
            JSONArray tasks=src.getJSONArray("tasks"),index=new JSONArray();
            for(int i=0;i<tasks.length();i++){
                index.put(new JSONObject(tasks.getJSONObject(i),new String[]{"id","title","project","projectId","projectOrder","updated","status","stage","summary"}));
            }
            synchronized(vault){
                if(peers.get(id)!=this)return;
                vault.allow(index);
                JSONObject record=new JSONObject().put("tasks",index).put("host",src.optString("host"))
                    .put("background",src.optBoolean("background")).put("network",src.optString("network"))
                    .put("usage",src.opt("usage")).put("version",src.optString("version"));
                vault.save(Vault.INDEX,record
                    .put("time",System.currentTimeMillis()/1000).toString());
            }
        }
    }
    void pollDot(){
        for(Peer p:peers.values()){
            if(Thread.currentThread().isInterrupted())return;
            try{
                JSONObject args=new JSONObject().put("dotOnly",true).put("background",true).put("after",DotWatch.after(context,p.id));
                JSONObject reply=new Transport(context,p.id).request("backgroundSync",args);
                if(peers.get(p.id)==p)DotWatch.accept(context,p.id,reply);
            }catch(Exception ignored){}
        }
    }
    void refreshBackground(){
        for(Peer p:peers.values()){
            if(BackgroundSync.foreground||Thread.currentThread().isInterrupted())return;
            try{
                // A separate read-only transport avoids blocking foreground calls.
                Transport reader=new Transport(context,p.id);
                JSONObject cached=p.vault.load(Vault.INDEX);
                JSONObject args=new JSONObject().put("version",cached.optString("version"))
                    .put("withUsage",true).put("background",true);
                args.put("dotAfter",DotWatch.after(context,p.id));
                JSONObject reply=reader.request("backgroundSync",args);
                synchronized(p.vault){
                    if(BackgroundSync.foreground||Thread.currentThread().isInterrupted()||peers.get(p.id)!=p)continue;
                    if(reply.optBoolean("revoked")){
                        p.vault.revoke();
                        continue;
                    }
                    try{DotWatch.accept(context,p.id,reply);}catch(Exception ignored){}
                    if(reply.has("tasks"))p.saveIndex(reply.put("background",true));
                    else if(reply.optBoolean("unchanged")&&cached.has("tasks")&&
                        p.vault.load(Vault.INDEX).optString("version").equals(cached.optString("version"))){
                        p.saveIndex(cached.put("background",true).put("network",reply.optString("network")));
                    }
                }
            }catch(Exception ignored){ /* Keep the last successful snapshot for offline use. */ }
        }
    }
    private Computers(Context ctx){
        context=ctx;
        directory=ctx.getSharedPreferences("orbit-computers",Context.MODE_PRIVATE);
        // The original pairing keeps its encrypted prefs and cache in place.
        LinkedHashSet<String> ids=new LinkedHashSet<>();
        ids.add("primary");
        ids.addAll(directory.getStringSet("ids",Collections.emptySet()));
        for(String id:ids){
            if(!id.matches("primary|[0-9a-f]{32}"))continue;
            Peer peer=new Peer(id);
            if(peer.link.paired())peers.put(id,peer);
        }
    }
    private void persist(Set<String> ids)throws IOException{
        if(!directory.edit().putStringSet("ids",new HashSet<>(ids)).commit())throw new IOException();
    }
    private JSONObject pair(JSONObject args)throws Exception{
        synchronized(changes){
            String code=args.optString("code").trim();
            if(!Transport.validCode(code))return new JSONObject().put("error","配对串格式不对，请扫描电脑端的二维码");
            String pin=code.split("\\|")[3];
            for(Peer other:peers.values()){
                if(other.link.sameIdentity(pin))return new JSONObject().put("error","这台电脑已经添加。重新配对前，请先移除它。");
            }
            Peer peer=new Peer(UUID.randomUUID().toString().replace("-",""));
            Set<String> ids=new HashSet<>(peers.keySet());ids.add(peer.id);
            persist(ids);
            JSONObject response=peer.link.request("pair",args);
            if(!response.optBoolean("paired"))return response;
            peers.put(peer.id,peer);
            return response.put("device",peer.descriptor());
        }
    }
    private void remove(Peer p)throws Exception{
        synchronized(changes){
            synchronized(p.vault){
                if(!peers.remove(p.id,p))return;
                p.link.request("forget",new JSONObject());
                p.vault.revoke();
                persist(peers.keySet());
            }
        }
    }
    JSONObject cache(String action,JSONObject args)throws Exception{
        Peer p=peers.get(args.optString("computer"));
        JSONObject result=new JSONObject();
        if(p==null)return result;
        synchronized(p.vault){
            if(peers.get(p.id)!=p||!p.session.equals(args.optString("session")))return result;
            if(action.equals("cacheRead"))result=p.vault.readThread(args.getString("id"));
            else if(action.equals("cacheClear"))p.vault.prune(true);
            else if(action.equals("cacheWrite")){
                if(args.has("tasks"))p.saveIndex(args);
                if(args.has("thread"))p.vault.writeThread(args.getJSONObject("thread"));
            }else throw new IOException();
            return result.put("ok",true);
        }
    }
    JSONObject request(String action,JSONObject args)throws Exception{
        if(action.equals("state")||action.equals("cachedDevices")){
            JSONArray devices=new JSONArray();
            for(String id:new TreeSet<>(peers.keySet())){
                Peer p=peers.get(id);
                if(p!=null)devices.put(p.descriptor());
            }
            if(action.equals("state"))BackgroundSync.schedule(context,devices.length()>0);
            return new JSONObject().put("paired",devices.length()>0).put("devices",devices);
        }
        if(action.equals("pair")){
            JSONObject result=pair(args);
            if(result.optBoolean("paired"))BackgroundSync.schedule(context,true);
            return result;
        }
        String id=args.getString("computer");
        args.remove("computer");
        Peer p=peers.get(id);
        if(p==null)throw new IOException();
        synchronized(p){
            if(peers.get(id)!=p)throw new IOException();
            if(action.equals("forget")){remove(p);return new JSONObject();}
            if(action.equals("sync"))args.put("dotAfter",DotWatch.after(context,id));
            JSONObject response=p.link.request(action,args);
            if(action.equals("sync"))try{DotWatch.accept(context,id,response);}catch(Exception ignored){}
            if(response.optBoolean("revoked"))remove(p);
            else if(action.equals("sync")&&response.has("tasks")){
                try{p.saveIndex(response);}catch(Exception ignored){}
            }
            return response;
        }
    }
}
