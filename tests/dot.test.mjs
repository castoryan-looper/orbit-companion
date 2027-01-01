import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {dotFeed,isDot} from '../bridge/dot.mjs';

test('Dot must be the sender or explicit destination',()=>{
  assert.ok(isDot('<toast><text>Dot</text></toast>'));
  assert.ok(isDot('<toast launch="chatgpt://chat/dot?id=1"><text>提醒</text></toast>'));
  assert.equal(isDot('<toast><text>任务完成</text><text>Dot</text></toast>'),false);
  assert.equal(isDot('<text>Dotnet</text>'),false);
});
test('Only recent Dot events from a supported app survive restart without their content',t=>{
  const dir=mkdtempSync(join(tmpdir(),'orbit-dot-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'sample.db'), db=new DatabaseSync(path);
  db.exec("create table NotificationHandler(RecordId,PrimaryId);insert into NotificationHandler values(1,'OpenAI.Codex_2p2nqsd0c76g0!App'),(2,'other');create table Notification(Id,HandlerId,Type,ArrivalTime INTEGER,Payload)");
  const add=db.prepare("insert into Notification values(?,?,'toast',?,?)");
  const time=BigInt(Date.now()+11644473600000)*10000n;
  const msg=Buffer.from('<toast><text>Dot</text><text>PRIVATE</text></toast>');
  add.run(1,1,time,msg);add.run(2,2,time,msg);add.run(3,1,time-8n*864000000000n,msg);
  const feed=dotFeed(dir,path);feed.scan();feed.scan();
  const r=feed.read();assert.ok(r.dotReady);assert.equal(r.dotEvents.length,1);
  assert.ok(!JSON.stringify(r).includes('PRIVATE'));
  assert.deepEqual(feed.read(r.dotEvents[0].at).dotEvents,[]);
  db.exec('delete from Notification');db.close();
  const next=dotFeed(dir,path);next.scan();assert.deepEqual(next.read().dotEvents,r.dotEvents);
  const missing=dotFeed(dir,join(dir,'missing'));missing.scan();assert.equal(missing.read().dotReady,false);
});
