import {Rpc} from '../bridge/rpc.mjs';
import {Tasks} from '../bridge/tasks.mjs';
import assert from 'node:assert/strict';
const rpc=new Rpc();
try {
  await rpc.open();
  const tasks=new Tasks(rpc);
  const start=Date.now();
  const snap=await tasks.snapshot({id:process.env.CODEX_THREAD_ID});
  console.log('Read only',snap.tasks.length,'threads',Date.now()-start,'ms');
  if(process.env.CODEX_THREAD_ID){
    assert.ok(snap.detail);
    const {status,actions,timeline,results}=snap.detail;
    console.log({status,actions,events:timeline.length,previews:results.length,types:[...new Set(timeline.map(x=>x.type))]});
    assert.ok(timeline.length);
    assert.ok(actions.includes('queue'));
  }
}finally{rpc.close()}
