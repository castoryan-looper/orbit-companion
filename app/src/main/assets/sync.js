(()=>{
'use strict';
const fields=['tasks','info','state','timeline','results','messages'];
const globalField=k=>k==='tasks'||k==='info';
const arrays=['tasks','timeline','results','messages'];
const validKey=k=>typeof k==='string'&&/^[\w-]{22}$/.test(k);
class OrbitSync {
  constructor(){this.clear()}
  clear(){this.index={};this.threads=new Map()}
  remember(id,frames){
    this.threads.delete(id);this.threads.set(id,frames);
    if(this.threads.size>24)this.threads.delete(this.threads.keys().next().value);
  }
  restore(id,disk){
    if(!id||disk?.id!==id||disk.format!==1||this.threads.has(id))return;
    const frames={};
    for(const k of ['messages','timeline','results']){
      const f=disk[k];
      if(f&&validKey(f.key)&&Array.isArray(f.value)&&f.value.every(r=>r&&typeof r==='object'))frames[k]=f;
    }
    if(Object.keys(frames).length)this.remember(id,frames);
  }
  cached(id){
    const f=this.threads.get(id);
    if(!f)return;
    return {cached:true,actions:[],queue:[],timeline:f.timeline?.value||[],results:f.results?.value||[],messages:f.messages?.value||[]};
  }
  disk(id){
    const f=this.threads.get(id);
    if(f)return {format:1,id,messages:f.messages,timeline:f.timeline,results:f.results};
  }
  since(id){
    const frames={...this.index,...this.threads.get(id)};
    return Object.fromEntries(Object.entries(frames).map(([k,f])=>[k,f.key]));
  }
  apply(reply,id){
    const p=reply.patch;
    if(p?.v!==1||id!==p.id||!p.sections)throw Error('同步目标已变');
    const staged={...this.index,...this.threads.get(id)};
    for(const [k,s] of Object.entries(p.sections)){
      if(!fields.includes(k)||!validKey(s.key))throw Error('无效的同步数据');
      let value=s.value;
      if(s.base){
        const old=staged[k];
        if(!arrays.includes(k)||old?.key!==s.base||!Array.isArray(s.rows))throw Error('需要重新同步');
        value=s.rows.map(row=>Number.isInteger(row)?old.value[row]:row);
      }
      if(arrays.includes(k)?!Array.isArray(value)||value.some(r=>!r||typeof r!=='object'):!value||typeof value!=='object')throw Error('同步数据不完整');
      staged[k]={key:s.key,value};
    }
    const required=p.hasDetail?['tasks','info','state','results','timeline',...(p.hasMessages?['messages']:[])]:['tasks','info'];
    if(required.some(k=>!staged[k]))throw Error('缺少缓存');
    const tasks=staged.tasks.value.map(t=>({...t}));
    const allowed=new Set(tasks.map(t=>t.id));
    if(p.hasDetail&&!allowed.has(id))throw Error('任务已移除');
    let detail=null;
    if(p.hasDetail){
      detail={...staged.state.value,timeline:staged.timeline.value,results:staged.results.value};
      if(p.hasMessages)detail.messages=staged.messages.value;
      else if(staged.messages&&reply.patch.hasMessages===false)detail.previousMessages=staged.messages.value;
    }
    // Commit only after all references have resolved. UI state never mutates the bases.
    this.index={info:staged.info,tasks:staged.tasks};
    for(const old of this.threads.keys())if(!allowed.has(old))this.threads.delete(old);
    if(p.hasDetail)this.remember(id,Object.fromEntries(Object.entries(staged).filter(([k])=>!globalField(k))));
    return {...staged.info.value,tasks,detail,version:reply.version,network:reply.network,routeDiscovered:reply.routeDiscovered};
  }
}
globalThis.OrbitSync=OrbitSync;
})();
