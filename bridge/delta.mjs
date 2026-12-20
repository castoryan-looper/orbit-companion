import {createHash} from 'node:crypto';

const keyOf=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0,22);
// Only row fingerprints are retained. When a base is evicted or Orbit
// restarts, a matching section remains reusable and a changed one is resent.
export class Delta {
  bases=new Map();
  clear(){this.bases.clear()}
  encode(snapshot,{id='',since={}}={}){
    const {tasks,detail,version,...info}=snapshot;
    const patch={v:1,id,hasDetail:!!detail,sections:{}};
    const add=(field,value)=>{
      const array=Array.isArray(value);
      const hashes=array?value.map(keyOf):null;
      const scope=['tasks','info'].includes(field)?'':id;
      const key=keyOf([scope,field,hashes||value]);
      const base=since?.[field];
      if(array){
        const prev=typeof base==='string'?this.bases.get(base):null;
        this.bases.delete(key);
        this.bases.set(key,{scope,field,hashes});
        if(this.bases.size>320)this.bases.delete(this.bases.keys().next().value);
        if(key===base)return;
        if(prev&&prev.scope===scope&&prev.field===field){
          const lookup=new Map(prev.hashes.map((h,i)=>[h,i]));
          const rows=hashes.map((h,i)=>lookup.get(h)??value[i]);
          patch.sections[field]={key,base,rows};return;
        }
      }
      if(key!==base)patch.sections[field]={key,value};
    };
    add('tasks',tasks);add('info',info);
    if(detail){
      const {messages,results,timeline,...state}=detail;
      add('state',state);add('timeline',timeline);add('results',results);
      if(messages)add('messages',messages);
      patch.hasMessages=!!messages;
    }
    return {patch,version};
  }
}
