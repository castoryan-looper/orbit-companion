package com.orbit.companion;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.nio.charset.StandardCharsets;
import org.json.*;

public final class UpdateCheck {
    static void check(boolean condition){if(!condition)throw new AssertionError();}
    static void reject(JSONObject response)throws Exception{
        try{Updates.parse(response,"0.6.0",false,false);throw new AssertionError();}
        catch(IOException expected){}
    }
    public static void main(String[] args)throws Exception{
        check(Updates.newer("0.10.0","0.9.0"));
        String digest=new String(new char[64]).replace('\0','a');
        check(Updates.apkName("0.10.1",digest).matches(Updates.APK_NAME));
        check(!Updates.apkName("0.10.1",digest).equals(Updates.apkName("0.10.0",digest)));
        check(!Updates.apkName("0.10.1",digest).equals(Updates.apkName("0.10.1",digest.replace('a','b'))));
        try{Updates.apkName("../0.10.1",digest);throw new AssertionError();}
        catch(IllegalArgumentException expected){}
        check(!Updates.newer("0.7.0","0.7.0"));
        check(!Updates.newer("0.6.9","0.7.0"));
        check(!Updates.newer("0.8.0-rc","0.7.0"));
        JSONObject release=new JSONObject().put("tag_name","v0.7.0");
        JSONArray assets=new JSONArray();release.put("assets",assets);
        for(String part:new String[]{"","-ARM64","-ARM64-OTA-74a4da8c-3af8b0e7"}){
            String name="Orbit-0.7.0"+part+".apk";
            assets.put(new JSONObject().put("name",name).put("size",1200000).put("state","uploaded")
                .put("digest","sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
                .put("browser_download_url","https://github.com/"+Updates.REPO+"/releases/download/v0.7.0/"+name));
        }
        check(Updates.parse(release,"0.6.0",true,true).url.contains("-OTA-"));
        check(Updates.parse(release,"0.6.0",true,false).url.endsWith("-ARM64.apk"));
        check(!Updates.parse(release,"0.7.0",false,false).newer);
        reject(new JSONObject(release.toString()).put("draft",true));
        reject(new JSONObject(release.toString()).put("prerelease",true));
        JSONObject bad=new JSONObject(release.toString());
        bad.getJSONArray("assets").getJSONObject(0).put("digest","bad");
        reject(bad);
        assets.getJSONObject(0).put("browser_download_url","https://example.org/app.apk");reject(release);
        if(args.length>0){
            JSONObject live=new JSONObject(new String(Files.readAllBytes(Paths.get(args[0])),StandardCharsets.UTF_8));
            for(int i=0;i<3;i++){
                Updates.Release result=Updates.parse(live,"0.6.0",i>0,i==2);
                check(result.newer&&!Updates.parse(live,result.version,i>0,i==2).newer);
                System.out.println("Live release "+result.version+" "+result.size);
            }
        }
        System.out.println("Release selection, bad URLs, missing digests, prerelease and downgrade rejection passed");
    }
}
