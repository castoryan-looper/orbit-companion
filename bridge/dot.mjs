import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';

const day=86400000;
export function isDot(xml){
  const title=xml.match(/<text\b[^>]*>([^<]*)<\/text>/i)?.[1]?.trim()||'';
  return /^(?:(?:chatgpt|codex)\s*[-·:：]\s*)?(?:your |来自\s*)?dot(?:$|\s*[:：·—-]|\s+sent you\b|\s*有新消息)/i.test(title)
    || /<toast\b[^>]*\blaunch=["'][^"']*(?:\/dot(?:[/?#"'&]|$)|[?&;]source=dot(?:&|["']))/i.test(xml);
}
// Retain only opaque event IDs and times. Never forward notification text.
export function dotFeed(dir,file=join(process.env.LOCALAPPDATA,'Microsoft/Windows/Notifications/wpndatabase.db')){
  const path=join(dir,'dot-events.json');
  let events=[],ok=false;
  try{events=JSON.parse(readFileSync(path,'utf8')).filter(e=>/^[a-f0-9]{32}$/.test(e.id)&&Number.isSafeInteger(e.at))}catch{}
  function scan(){
    let db;
    try{
      db=new DatabaseSync(file,{readOnly:true});
      const since=Date.now()-7*day;
      const rows=db.prepare(`SELECT n.Id AS id,cast(n.ArrivalTime/10000 as integer)-11644473600000 AS at,n.Payload AS payload
        FROM Notification n JOIN NotificationHandler h ON n.HandlerId=h.RecordId
        WHERE h.PrimaryId IN ('OpenAI.Codex_2p2nqsd0c76g0!App','OpenAI.ChatGPT-Desktop_2p2nqsd0c76g0!ChatGPT')
        AND n.Type='toast' AND n.ArrivalTime>=? ORDER BY n.ArrivalTime DESC LIMIT 128`).all((since+11644473600000)*10000);
      const next=new Map(events.filter(e=>e.at>=since).map(e=>[e.id,e]));
      for(const r of rows){
        const bytes=Buffer.from(r.payload);
        if(!isDot(bytes.toString(bytes[1]===0?'utf16le':'utf8')))continue;
        const id=createHash('sha256').update(r.id+':'+r.at).digest('hex').slice(0,32);
        next.set(id,{id,at:r.at});
      }
      const list=[...next.values()].sort((a,b)=>a.at-b.at).slice(-128);
      if(JSON.stringify(list)!==JSON.stringify(events)){
        writeFileSync(path+'.tmp',JSON.stringify(list));renameSync(path+'.tmp',path);events=list;
      }
      ok=true;
    }catch{ok=false}finally{db?.close()}
  }
  return {scan,read:(after=0)=>({dotReady:ok,dotNow:Date.now(),dotEvents:events.filter(e=>e.at>after)})};
}
