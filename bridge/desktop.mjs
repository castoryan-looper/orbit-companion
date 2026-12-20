import {createRequire} from 'node:module';
import {homedir} from 'node:os';
import {join,posix,win32} from 'node:path';

// Use the server's immutable creation order for pagination. Sorting on activity
// would let a thread move across the cursor while a later page is in flight.
export async function pages(rpc,method,options={},timeout=12000){
  const rows=new Map(),seen=new Set();
  let cursor;
  do{
    const result=await rpc.call(method,{...options,limit:100,cursor},timeout);
    if(!Array.isArray(result?.data))throw Error('列表不可用');
    for(const row of result.data){
      if(!row?.id)throw Error('无效的列表记录');
      if(!rows.has(row.id)||row.updatedAt>=rows.get(row.id).updatedAt)rows.set(row.id,row);
    }
    cursor=result.nextCursor;
    if(cursor && (typeof cursor!=='string'||seen.has(cursor)))throw Error('列表分页中断');
    seen.add(cursor);
  }while(cursor);
  return [...rows.values()];
}

function key(path){
  if(!path)return '';
  if(path.startsWith('/'))return posix.normalize(path).replace(/\/$/,'')||'/';
  return win32.normalize(path.replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^\\\\\?\\/,''))
    .replace(/\\+$/,'').replaceAll('\\','/').toLowerCase();
}
export function projectIndex(projects){
  const ids=new Map(),roots=[];
  for(const [index,p] of projects.entries()){
    const group={projectId:p.id,project:p.name||'未命名项目',projectOrder:index};
    ids.set(p.id,group);
    if(p.metadata?.['codex.localProjectId'])ids.set(p.metadata['codex.localProjectId'],group);
    for(const r of p.roots||[]){
      const path=key(r.path);
      if(path)roots.push({path,group});
    }
  }
  roots.sort((a,b)=>b.path.length-a.path.length);
  return t=>{
    const path=key(t.cwd);
    return ids.get(t.projectId) || roots.find(r=>path===r.path||path.startsWith(r.path==='/'?'/':r.path+'/'))?.group
      || {projectId:'',project:'未归入项目',projectOrder:projects.length};
  };
}

// Independent app-servers can label an ongoing desktop turn "interrupted".
// Read only status metadata for IDs already authorized by thread/list. No
// rollout content, repair, or SQL writes. Unknown schema -> RPC alone.
export function activityReader(home=process.env.CODEX_HOME||join(homedir(),'.codex')){
  let DatabaseSync;
  try{({DatabaseSync}=createRequire(import.meta.url)('node:sqlite'))}catch{return ()=>null}
  return threads=>{
    if(!threads.length)return new Map();
    let db;
    try{
      db=new DatabaseSync(join(home,'thread_history_1.sqlite'),{readOnly:true});
      db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=80');
      const latest=db.prepare('SELECT turn_id,status,completed_at FROM thread_turns WHERE thread_id=? ORDER BY rollout_ordinal DESC LIMIT 1');
      const current=new Map();
      for(const {id} of threads){
        const row=latest.get(id);
        if(row?.status==='inProgress' && row.completed_at==null)current.set(id,row.turn_id);
      }
      return current;
    }catch{return null}
    finally{db?.close()}
  };
}
