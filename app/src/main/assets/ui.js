(()=>{
'use strict';
const $=q=>document.querySelector(q);
const icons={
 orbit:'<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/><ellipse cx="12" cy="12" rx="11" ry="5.1" transform="rotate(-36 12 12)"/><circle cx="18" cy="4" r="2.4" fill="currentColor" stroke="none"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 results:'<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
 pc:'<rect x="2" y="4" width="20" height="13.5" rx="2.5"/><path d="M12 18v3m-5 0h10"/>',
 search:'<circle cx="10.5" cy="10.5" r="7.2"/><path d="m16 16 5 5"/>',
 refresh:'<path d="M20 10a8 8 0 1 0-2 7M20 4v6h-6"/>',
 next:'<path d="m9 6 6 6-6 6"/>',back:'<path d="M20 12H4m7-7-7 7 7 7"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>', up:'<path d="M5 19 19 5M6 5h13v13"/>',
 close:'<path d="m6 6 12 12M6 18 18 6"/>',check:'<path d="m4 12 5 5L20 6"/>',
 code:'<path d="m7 7-5 5 5 5m10 0 5-5-5-5m-3-2-4 14"/>',
 layout:'<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18m-11 0v12"/>',
 mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4"/>',
 chart:'<path d="M4 3v17h17M9 15v-4m5 4V6m5 9V9"/>',moon:'<path d="M20 15A9 9 0 0 1 9 3 9 9 0 1 0 20 15Z"/>',
 brief:'<rect x="3" y="6" width="18" height="15" rx="3"/><path d="M8 6V4q0-2 2-2h4q2 0 2 2v2m-13 6h18m-9-1v3"/>',
 send:'<path d="m21 3-7 18-4-7-7-4zM10 14 21 3"/>',
 scan:'<path d="M3 9V4q0-1 1-1h5m6 0h5q1 0 1 1v5m0 6v5q0 1-1 1h-5M9 21H4q-1 0-1-1v-5M3 12h18"/>',
 file:'<path d="M6 2h8l5 5v15H5V2zm8 0v6h5M9 13h6m-6 4h4"/>',
 spark:'<path d="m11 3 2.6 6.4L20 12l-6.4 2.6L11 21l-2.6-6.4L2 12l6.4-2.6zM20 2v5m-2.5-2.5h5"/>',
 chat:'<path d="M9 19H4q-2 0-2-2V6q0-2 2-2h16q2 0 2 2v11q0 2-2 2h-5l-4 3v-3M8 10h8m-8 4h5"/>',
 battery:'<rect x="2" y="6" width="17" height="12" rx="3"/><path d="M22 10v4M6 10v4m4-4v4"/>'
};
const icon=(name,n=21)=>`<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[name]||icons.orbit}</svg>`;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const btn=(act,ico,label)=>`<button class="round" data-act="${act}" aria-label="${label}">${icon(ico)}</button>`;
const native=!!window.Orbit;
const pending=new Map();
let sequence=0;
function call(action,data={}){
  return new Promise((resolve,reject)=>{
    if(!native)return reject(Error('请在 Android 应用内连接电脑'));
    const id=String(++sequence);
    const deadline=action==='sync'?setTimeout(()=>{pending.delete(id);reject(Error('同步超时，正在等待重连'));},70000):null;
    pending.set(id,{resolve,reject,deadline});
    window.Orbit.call(id,action,JSON.stringify(data));
  });
}
window.receive=(id,encoded)=>{
  const job=pending.get(id);pending.delete(id);
  if(!job)return;
  clearTimeout(job.deadline);
  try{
    const msg=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(encoded),x=>x.charCodeAt(0))));
    if(msg.error)job.reject(Object.assign(Error(msg.error),{revoked:msg.revoked,blocked:msg.blocked}));else job.resolve(msg);
  }catch{job.reject(Error('响应解析失败'));}
};
const labels={input:'等待回复',approval:'待审批',running:'执行中',recent:'最近活跃',failed:'失败',done:'已完成',stopped:'已停止',unknown:'状态未知'};
const eventNames={user:'我的指引',agent:'Codex',tool:'运行记录',file:'文件变更',answer:'Codex 回复',plan:'工作计划'};
const modeNames={queue:'排队发送',steer:'即时指引',continue:'接续执行'};
const status=s=>`<span class="status ${s}"><i></i>${labels[s]}</span>`;
const age=t=>{
  if(!t)return '';
  const m=Math.max(0,Math.floor((Date.now()/1000-t)/60));
  if(m<1)return '刚刚';
  if(m<60)return m+' 分钟前';
  if(m<1440)return Math.floor(m/60)+' 小时前';
  const d=new Date(t*1000);return (d.getMonth()+1)+' 月 '+d.getDate()+' 日';
};
const clock=t=>t?new Date(t*1000).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false}):'';
const live=t=>['recent','running'].includes(t.status);
const needs=t=>['input','approval','failed'].includes(t.status);
const running=t=>t.status==='running';
const dormant=t=>!running(t)&&!['input','approval'].includes(t.status)&&!!t.updated&&Date.now()/1000-t.updated>=7*86400;
const pick=t=>dormant(t)?5:running(t)?0:needs(t)?1:t.status==='recent'?2:t.status==='done'?4:3;
const projectKey=t=>t.computer?t.computer+':'+(t.projectId??t.project):(t.projectId??t.project);
const folded=new Set();
let data={tasks:[]},page='chat',tab='ideas',selected='',filter=0,search=false,query='',modal='',preview=null;
let demo=true,online=false,paused=false,loading=false,lastSync=0,problem='',timer,toastTimer,sending=false,connecting=false;
let epoch=0,resumeScroll=0;
const drafts=new Map();
const current=()=>data.tasks.find(t=>t.id===selected);
const slow=()=>localStorage.getItem('slow')==='yes';
const seen=r=>!!localStorage.getItem(resultKey(r.key));
// A thread id is local to its computer. Only raw ids go over that computer's wire.
const computers=new Map();
let target='',scope='',manage='',cacheNotice=false;
const multi=()=>computers.size>1;
const scoped=(pc,id)=>pc?.key&&id?pc.key+':'+id:id;
const owner=()=>computers.get(selected?current()?.computer:target);
const deviceName=pc=>pc?.info.host||pc?.name||'电脑';
function nameOf(pc){
  const name=deviceName(pc);
  return pc&&[...computers.values()].filter(x=>deviceName(x)===name).length>1?name+' · '+pc.key.slice(0,5):name;
}
function remote(pc,action,args={}){
  if(!pc||computers.get(pc.key)!==pc)return Promise.reject(Error('这台电脑已移除，请重新选择'));
  return call(action,pc.key?{...args,computer:pc.key}:args);
}
const localRow=(pc,t)=>({...t,id:scoped(pc,t.id),rawId:t.id,computer:pc.key});
function addComputer(device){
  const key=device.key||'';
  if(computers.has(key))return computers.get(key);
  if(key==='primary'){
    // Preserve bookmarks from the original single-computer installation.
    for(const old of Object.keys(localStorage)){
      if(!/^(watch_|seen_)/.test(old)||old.includes(':'))continue;
      const dest=old.replace(/^(watch_|seen_)/,'$1primary:');
      localStorage.setItem(dest,localStorage.getItem(old));localStorage.removeItem(old);
    }
  }
  const disk=device.cached||{};
  const pc={key,name:disk.host||'电脑 '+(computers.size+1),info:{usage:disk.usage},frames:new OrbitSync(),session:device.cacheSession||'',
    online:false,busy:false,last:disk.time||0,offline:!!disk.tasks?.length,error:'',rows:[],reads:new Map(),draft:{}};
  pc.rows=(disk.tasks||[]).map(t=>localRow(pc,t));
  computers.set(key,pc);
  return pc;
}
function chooseComputer(key){
  if(!computers.has(key))return;
  if(target!==key){
    const last=computers.get(target);
    if(last)last.draft={text:drafts.get(''),model:modelDrafts.get(''),pictures:attachments.get(''),projectId};
    const next=computers.get(key).draft;
    for(const [map,value] of [[drafts,next.text],[modelDrafts,next.model],[attachments,next.pictures]]){
      map.delete('');if(value)map.set('',value);
    }
    projectId=next.projectId||'';lastSubmit=null;target=key;
  }
  localStorage.setItem('orbit-target',target);
}
function combine(){
  if(demo)return;
  const pcs=[...computers.values()],tasks=pcs.flatMap(p=>p.rows);
  const pc=computers.get(selected?tasks.find(t=>t.id===selected)?.computer:target);
  data={...pc?.info,tasks};
  online=!!pc?.online;offlineIndex=!!pc?.offline;problem=pc?.error||'';lastSync=pc?.last||0;
  loading=pcs.some(p=>p.busy);
}
function dropComputer(pc){
  if(!pc||computers.get(pc.key)!==pc)return;
  if(current()?.computer===pc.key){selected='';checkedTask='';closePicker();closeSheet();page='home'}
  computers.delete(pc.key);
  for(const t of pc.rows){
    for(const map of [drafts,modelDrafts,attachments,accepted,olderHistory,modeChoices])map.delete(t.id);
  }
  for(const key of Object.keys(localStorage)){
    if(pc.key&&(key.startsWith('board_'+pc.key+':')||key.startsWith('watch_'+pc.key+':')||key.startsWith('seen_'+pc.key+':')))localStorage.removeItem(key);
  }
  fileThumbs.clear();pc.frames.clear();pc.reads.clear();pc.rows=[];pc.session='';
  consumed.clear();recentPhotos.clear();lastSubmit=null;preview=null;
  if(scope===pc.key)scope='';
  if(target===pc.key){
    drafts.delete('');modelDrafts.delete('');attachments.delete('');projectId='';
    target='';localStorage.removeItem('orbit-target');
    if(computers.size)chooseComputer(computers.keys().next().value);
  }
  if(!computers.size){
    epoch++;demo=true;online=false;offlineIndex=false;lastSync=0;problem='';page='connect';data=samples();
  }else combine();
}
function resultKey(key){return 'seen_'+scoped(owner(),key)}
function photoKey(key){return scoped(owner(),key)}
const navIcons={
 tasks:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m7 9 1 1 2-2m3 1h4M7 15l1 1 2-2m3 1h4"/>',
 watch:'<path d="M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z"/>',
 saved:'<path fill="currentColor" d="M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4z"/>',
 work:'<circle cx="12" cy="12" r="9.3" stroke-dasharray="5.2 3.15"/><path fill="currentColor" stroke="none" d="M12 6a6 6 0 0 1 0 12z"/>',
 recent:'<circle cx="12" cy="12" r="9.3"/><path d="M12 7v5l3 2"/>',
 done:'<circle cx="12" cy="12" r="9.3"/><path d="m8 12 3 3 5-6"/>',
 input:'<path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-5 3v-3a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z"/><path d="M12 8v3m0 3v.1"/>',
 failed:'<circle cx="12" cy="12" r="9.3"/><path d="M12 7v6m0 3v.1"/>',
 unknown:'<circle cx="12" cy="12" r="9.3" stroke-dasharray="3 3"/>',
 previous:'<path d="m15 6-6 6 6 6"/>',
 folder:'<path d="M3 19V6c0-1 1-2 2-2h5l2 3h7c1 0 2 1 2 2v10H3Z"/>',
 run:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7 9 3 3-3 3m6 0h4"/>',
 note:'<path d="M5 3h14v14l-4 4H5zM9 8h6M9 12h5M15 21v-4h4"/>'
};
Object.assign(icons,navIcons);
const kindNames={user:'指引',plan:'思路',agent:'思路',tool:'执行',file:'执行',answer:'结论'};
const mark=t=>icon(({running:'work',approval:'input',stopped:'unknown'})[t.status]||t.status,19);
const watching=t=>localStorage.getItem('watch_'+t.id)==='1';
const saveBtn=t=>`<button data-act="watch" data-id="${esc(t.id)}" class="save ${watching(t)?'picked':''}" aria-pressed="${watching(t)}" aria-label="${watching(t)?'取消关注':'关注'}">${icon(watching(t)?'saved':'watch',19)}</button>`;
const routeName=()=>data.network==='Tailscale'?'Tailscale':data.network==='LAN'?'局域网':'电脑已连接';
const demoPill=()=>multi()?`<button class="connection" data-act="connect">${[...computers.values()].filter(p=>p.online).length}/${computers.size} 台在线${icon('next',13)}</button>`:`<button class="connection" data-act="connect"><i class="${demo?'yellow':online?'green':'red'}"></i>${demo?'演示模式':online?routeName():'已离线'}${icon('next',13)}</button>`;
const brand=()=>`<h1>连接</h1>`;
const filters=[['全部',()=>true],['执行中',running],['已完成',t=>t.status==='done'&&!dormant(t)],['久未活跃',dormant],['待处理',needs]];
const phases={ideas:'思路',execution:'执行',results:'结论'};
let jumpList=[],pinnedTab=false;

Object.assign(icons,{
  plus:'<path d="M5 12h14M12 5v14"/>',
  edit:'<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M18 3l3 3-10 10-4 1 1-4z"/>',
  photo:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 18 4-4 3 2 5-6 5 6"/>',
  camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>',
  upward:'<path d="M12 20V4M5 11l7-7 7 7"/>',
  down:'<path d="m6 9 6 6 6-6"/>'
});
let projectId='',recording=false,mediaBusy=false,returnToChat=false,chatSource='',lastSubmit=null;
let offlineSpeech=false,offlineIndex=false;
const attachments=new Map(),pictures=()=>attachments.get(selected)||[];
const recentPhotos=new Map();
function retainPhoto(key,url){
  recentPhotos.set(key,url);
  if(recentPhotos.size>8)recentPhotos.delete(recentPhotos.keys().next().value);
}
function zoom(url){
  const layer=document.createElement('button');layer.id='zoom';layer.dataset.act='unzoom';layer.setAttribute('aria-label','关闭大图');
  layer.innerHTML=`<img alt="图片预览" src="${esc(url)}">${icon('close',25)}`;document.body.appendChild(layer);
}
const fileThumbs=new Map(),filePending=new Set(),coverAttempts=new Map();
function fileOf(key){
  const d=current()?.detail;
  if(!d||d.cached)return;
  for(const row of [...d.results||[],...d.messages||[],...(olderHistory.get(selected)?.rows||[])]){
    const f=row.files?.find(x=>x.key===key);if(f)return f;
  }
}
function fileCards(row){
  return (row.files||[]).map(f=>{
    const visual=f.kind==='image'||f.kind==='video',src=fileThumbs.get(f.key);
    const action={image:'查看省流预览',video:'播放省流预览',pdf:'阅读 PDF',file:'下载文件'}[f.kind];
    const size=f.size<1048576?Math.max(1,Math.round(f.size/1024))+' KB':(f.size/1048576).toFixed(1)+' MB';
    const badge=visual?'<span class="orbitCover">'+(src&&src!=='failed'?'<img alt="" src="'+esc(src)+'">':'')+'<i>'+(f.kind==='video'?'▶':src?'':icon('photo',24))+'</i></span>':'';
    return '<button class="orbitFile" data-act="viewFile" data-id="'+esc(f.key)+'"'+(visual&&!src?' data-cover="1"':'')+'>'+badge+
      '<span class="orbitCaption"><strong>'+esc(f.name)+'</strong><small>'+size+' · '+action+'</small></span>'+icon('next',17)+'</button>';
  }).join('');
}
let fetchingCover=false;
async function loadCover(){
  if(fetchingCover||!native||paused||!owner()?.online)return;
  for(const el of document.querySelectorAll('.orbitFile[data-cover]')){
    const box=el.getBoundingClientRect(),key=el.dataset.id;
    if(!box.height||box.bottom<0||box.top>innerHeight||fileThumbs.get(key)==='failed'||filePending.has(key))continue;
    const f=fileOf(key),pc=owner(),thread=selected;
    if(!f)continue;
    fetchingCover=true;filePending.add(key);
    try{
      const reply=fileThumbs.has(key)?{src:fileThumbs.get(key)}:await remote(pc,'fileThumb',{...f,id:current().rawId});
      if(reply.pending){const n=(coverAttempts.get(key)||0)+1;coverAttempts.set(key,n);if(n>=6)fileThumbs.set(key,'failed');await new Promise(r=>setTimeout(r,1500));continue;}
      if(reply.unavailable)throw Error('preview unavailable');
      const src=reply.src;
      if(thread!==selected||!fileOf(key)||!src?.startsWith('data:image/jpeg;base64,'))continue;
      fileThumbs.set(key,src);if(fileThumbs.size>24)fileThumbs.delete(fileThumbs.keys().next().value);
      for(const node of document.querySelectorAll('.orbitFile[data-cover]')){
        if(node.dataset.id!==key)continue;
        const cover=node.querySelector('.orbitCover'),img=document.createElement('img');
        img.alt='';img.src=src;cover.prepend(img);if(f.kind==='image')cover.querySelector('i').textContent='';
        delete node.dataset.cover;
      }
    }catch{if(thread===selected&&fileOf(key))fileThumbs.set(key,'failed');if(fileThumbs.size>24)fileThumbs.delete(fileThumbs.keys().next().value)}
    finally{filePending.delete(key);fetchingCover=false;setTimeout(loadCover,120)}
    return;
  }
}
let coverTimer;
function planCovers(){clearTimeout(coverTimer);coverTimer=setTimeout(loadCover,180)}
document.addEventListener('scroll',planCovers,true);
new MutationObserver(planCovers).observe(document.body,{childList:true,subtree:true});


function bubble(m){
  const photos=(m.photos||[]).map((p,i)=>{
    const src=recentPhotos.get(photoKey(p.source||p.key));
    return `<button data-act="sentPhoto" data-id="${esc(p.key)}" data-source="${esc(p.source||p.key)}">${src?`<img alt="图片 ${i+1}" src="${esc(src)}">`:icon('photo',18)+' 图片 '+(i+1)}</button>`;
  }).join('');
  return `<div class="bubble ${m.kind==='progress'?'publicProgress ':''}${m.role==='user'?'user':'reply'}">${m.kind==='progress'?'<small>进度</small>':''}${photos?'<div class="sentPics">'+photos+'</div>':''}${m.role==='user'?esc(m.text):orbitMarkdown(m.text)+fileCards(m)}</div>`;
}
const projects=()=>data.projects||(demo?[...new Set(data.tasks.map(t=>t.project))].map(name=>({name,id:name})):[]);
const chosen=()=>projects().find(p=>p.id===projectId);
const hasDraft=()=>!!(drafts.get(selected)?.trim()||pictures().length);
const nav=()=>`<nav>${[['chat','chat','对话'],['home','tasks','任务'],['watching','watch','关注'],['library','results','成果'],['connect','pc','连接']].map(([act,ico,name])=>`<button data-act="${act}" class="${page===act?'active':''}">${icon(ico,22)}${name}</button>`).join('')}</nav>`;
const modeChoices=new Map();
function preferred(){
  if(!selected)return 'new';
  const actions=current()?.detail?.actions||[];
  const choice=modeChoices.get(selected);
  return choice&&actions.includes(choice)?choice:(actions.includes('queue')?'queue':'');
}
// A suggestion belongs to one completed turn. It is never part of the draft
// until explicitly accepted. Only show a prediction supplied by the computer.
let shownHint=null,checkedTask='',sheetRevision='';
const consumed=new Set(),accepted=new Map();
const hintKey=d=>JSON.stringify([epoch,selected,d.revision]);
function hintContext(){
  const t=current(),d=t?.detail,field=$('#message');
  if(!field||field.value||pictures().length||mediaBusy||sending||paused||
     (!demo&&(!online||selected!==checkedTask))||!selected||t?.status!=='done'||d?.status!=='done'||
     !d.revision||d.queue?.length||!d.actions?.length||consumed.has(hintKey(d)))return null;
  if(modal&&(modal!=='compose'||sheetRevision!==d.revision))return null;
  return {key:hintKey(d),t,d};
}
function refreshSuggestion(){

  const el=$('#suggestion'),ctx=hintContext();
  shownHint=null;
  if(!el)return;
  if(!ctx){el.hidden=true;return}
  const {key,t,d}=ctx,s=d.suggestion;
  const source={codex:'Codex 建议',desktop:'电脑传入',demo:'演示建议'}[s?.source];
  let label,text;
  if(source&&s.revision===d.revision&&typeof s.text==='string'&&s.text.trim()&&s.text.length<=12000){
    label=source;text=s.text;
  }else{el.hidden=true;return}
  shownHint={key,text};
  const stream=$('#chatStream'),atEnd=stream&&stream.scrollHeight-stream.scrollTop-stream.clientHeight<72;
  el.querySelector('small').textContent=label;
  el.querySelector('span').textContent=text;
  el.setAttribute('aria-label',label+'，点击填入草稿，'+text);
  el.hidden=false;
  if(atEnd)stream.scrollTop=stream.scrollHeight;
}
function acceptSuggestion(){
  const field=$('#message');
  if(!shownHint||hintContext()?.key!==shownHint.key)return;
  accepted.set(selected,shownHint.key);
  field.value=shownHint.text;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  field.focus();field.setSelectionRange(field.value.length,field.value.length);
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Tab'||e.target.id!=='message'||e.shiftKey||e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
  if(shownHint&&hintContext()?.key===shownHint.key){e.preventDefault();acceptSuggestion()}
});
// A draft choice is scoped to the thread and revision. Omitting both fields
// lets the computer inherit the existing configuration, including custom models.
const modelDrafts=new Map();
const levelNames={none:'关闭',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'很高',max:'最高',ultra:'超强',persistent:'持续'};
const levelName=key=>levelNames[key]||key||'默认';
const sendMode=preferred;
let picker=null;
function inference(){
  const d=current()?.detail,list=data.models||[],revision=d?.revision||'';
  const action=sendMode();
  const editable=action==='new'||action==='continue'||(action==='queue'&&d?.queueModel===true);
  const draft=modelDrafts.get(selected);
  const pick=draft?.revision===revision?draft:null;
  const base=d?.model?list.find(m=>m.id===d.model):list.find(m=>m.preferred)||list[0];
  const model=pick?list.find(m=>m.id===pick.model):base;
  const effort=pick?pick.effort:(d?.effort||'');
  const invalid=!!pick&&(!model||!!effort&&!model.efforts.includes(effort));
  return {d,list,editable,revision,pick,base,model,effort,invalid,action};
}
function renderPrefs(){
  const row=$('#preferences');if(!row)return;
  const {d,list,editable,model,effort,base,pick,invalid,action}=inference();
  const name=pick?(model?.name||'重新选择'):(d?.model?(base?.name||d.model):'模型 · 默认');
  const method=selected?(action?'<button data-act="sendModes" class="sendMethod">'+modeNames[action]+' ▾</button>':d?.actions?.length?'<button data-act="sendModes">选择发送方式 ▾</button>':d?'<small>当前仅可查看</small>':''):'';
  const control=(key,act,aria,text,val)=>`<button type="button" id="${key}" data-act="${act}" value="${esc(val||'')}" aria-label="${aria}，${esc(text)}" aria-haspopup="dialog" class="${invalid?'invalid':pick?'chosen':''}"><span>${esc(text)}</span>${icon('down',14)}</button>`;
  const available=!!action&&list.length;
  const controls=available?control('modelSelect','models','选择模型',name,pick?.model)+
    (model?.efforts?.length?control('effortSelect','levels','思考强度','思考 · '+levelName(effort),pick?.effort):''):
    action&&online&&Array.isArray(data.models)?'<button data-act="reloadModels">重新获取模型</button>':'';
  let notice='';
  if(pick){
    if(!editable)notice='排队沿用任务模型；如需切换，可明确选择接续或新建分支。';
    else if(action==='queue')notice='新模型从队列的下一轮开始使用。';
    else notice='发送后使用所选模型和思考强度。';
  }
  const html=controls+method;
  if(row._html!==html){row.innerHTML=html;row._html=html}
  row.hidden=!html;
  $('#modelNote').textContent=notice;
  $('#modelNote').hidden=!notice;
}
function closePicker(){
  $('#modelLayer')?.remove();
  picker=null;
  if(!modal)document.body.classList.remove('locked');
}
function pickerSheet(title,content){
  const layer=document.createElement('div');layer.id='modelLayer';layer.className='shade';
  layer.innerHTML=`<section role="dialog" aria-modal="true" aria-labelledby="modelTitle" class="sheet modelSheet">
    <div class="grip"></div><header><h2 id="modelTitle">${esc(title)}</h2>${btn('dismissPicker','close','关闭选择器')}</header>${content}</section>`;
  document.body.appendChild(layer);document.body.classList.add('locked');
  const option=layer.querySelector('[aria-pressed="true"]');
  if(option)option.scrollIntoView({block:'nearest'});
}
function openPicker(kind){
  if(picker||!$('#message'))return;
  hideMenu();$('#message').blur();
  const {d,list,model,effort,base,pick,revision,action}=inference();
  if(!list.length)return toast('暂时没有可用的模型');
  picker={id:selected,revision,kind};
  const choice=(val,title,sub,active)=>`<button data-act="choosePref" data-id="${esc(val)}" aria-pressed="${!!active}"><span class="grow">${esc(title)}${sub?`<small>${esc(sub)}</small>`:''}</span>${active?icon('check',20):''}</button>`;
  let hint,items;
  if(kind==='models'){
    items=choice('',selected?'沿用任务设置':'跟随电脑',d?.model||'',!pick)+
      list.map(m=>choice(m.id,m.name,[m.preferred?'默认模型':'',m.images===false?'仅文字':''].filter(Boolean).join(' · '),pick?.model===m.id)).join('');
  }else{
    items=model.efforts.map(k=>choice(k,levelName(k),k+(k===model.standard?' · 推荐':''),k===(effort||model.standard))).join('');
  }
  if(action==='new')hint='选择只影响这次新建的对话。';
  else if(d?.actions.includes('continue'))hint='选好后将用「接续执行」启动下一轮，点发送才会执行。';
  else if(d?.queueModel)hint='选择后改为排队发送。当前轮继续使用原模型，新设置从下一轮生效。';
  else hint='当前任务由电脑管理或已有排队消息。可先选好下一轮设置，等待接续后发送。';
  if(kind==='levels')hint=model.name+' · '+hint;
  pickerSheet(kind==='models'?'选择模型':'思考强度',`<div class="pickerHint">${esc(hint)}</div><div class="prefList">${items}</div>`);
}
function choosePref(value){
  const {d,list,model,revision}=inference(),state=picker;
  closePicker();
  if(!state||state.id!==selected||state.revision!==revision)return toast('轮次已变化，请重新选择');
  if(state.kind==='models'&&!value)modelDrafts.delete(selected);
  else{
    const m=state.kind==='levels'?model:list.find(r=>r.id===value);
    if(!m||state.kind==='levels'&&!m.efforts.includes(value))return toast('模型已变化，请重新选择');
    modelDrafts.set(selected,{revision,model:m.id,effort:state.kind==='levels'?value:m.standard||m.efforts[0]||''});
  }
  renderPrefs();growInput();
}
function pendingChoice(locked=false){
  const {d,revision,model,effort}=inference();
  if(!model||picker)return;
  picker={id:selected,revision,kind:'pending'};
  const reason=locked?'电脑仍在使用这段对话，暂时无法接续。':'当前轮次或已有队列不能切换模型。';
  const branch=d?.branchModel?`<p class="help">分支从${d.status==='done'?'已完成的这一轮':'本轮之前'}开始，保留此前的对话。两个任务共用工作目录，修改文件可能互相影响。</p>
    <button class="primary" data-act="sendBranch">新建分支并发送</button>`:'';
  pickerSheet('已保留草稿',`<p class="intro">${reason}还没有发送。已预选 ${esc(model.name)} · ${esc(levelName(effort))}。</p>${branch}
    <button class="plain" data-act="dismissPicker">保留选择，稍后接续</button>
    <button class="plain muted" data-act="discardPref">恢复原设置并返回编辑</button>`);
}
function inputBar(){
  return `<div class="composer">
    <div id="preferences" hidden></div>
    <div id="modelNote" hidden></div>
    <div id="addMenu" hidden>${[['camera','camera','拍照'],['gallery','photo','选择图片'],['clipboard','note','粘贴图片']].map(([a,i,l])=>`<button data-act="${a}">${icon(i,20)}${l}</button>`).join('')}</div>
    <div class="inputbox">
      <div id="pictures"></div>
      <button id="suggestion" data-act="acceptSuggestion" hidden type="button"><small></small><span></span><kbd>Tab</kbd></button>
      <div id="typing">
        <button data-act="attach" aria-label="添加图片" aria-expanded="false">${icon('plus',24)}</button>
        <textarea id="message" maxlength="12000" rows="1" placeholder="${selected?'补充消息…':'给 Codex 发消息'}" autocomplete="off" aria-label="消息">${esc(drafts.get(selected))}</textarea>
        <button data-act="voice" aria-label="语音转文字">${icon('mic',22)}</button>
        <button id="submit" data-act="send" aria-label="发送" disabled>${icon('upward',21)}</button>
      </div>
      <div id="record" hidden>${btn('voiceCancel','close','取消录音')}<span id="duration">准备录音</span><div id="levels"></div>${btn('voiceStop','check','完成录音')}</div>
      <div id="heard" hidden></div>
    </div>
  </div>`;
}
function growInput(){
  const field=$('#message');if(!field)return;
  field.style.height='auto';
  field.style.height=Math.min(126,field.scrollHeight)+'px';
  field.style.overflowY=field.scrollHeight>126?'auto':'hidden';
  $('#submit').disabled=sending||mediaBusy||!hasDraft()||(!online&&!demo)||(!preferred()&&modal!=='compose')||(!selected&&!!projectId&&!chosen());
  field.readOnly=sending||recording;
  for(const sel of document.querySelectorAll('#preferences button'))sel.disabled=sending||mediaBusy;
  for(const el of document.querySelectorAll('#typing [data-act="attach"],#typing [data-act="voice"]'))el.disabled=sending||mediaBusy;
  $('#submit').setAttribute('aria-label',sending?'正在发送':'发送');
  refreshSuggestion();
}
function drawPics(){
  if(!$('#pictures'))return;
  $('#pictures').innerHTML=pictures().map((src,i)=>`<div><button data-act="zoom" data-id="${i}"><img alt="附件 ${i+1}" src="${esc(src)}"></button><button data-act="remove" data-id="${i}" aria-label="移除图片 ${i+1}">${icon('close',14)}</button></div>`).join('');
  growInput();
}
function addPics(list){
  if(!list?.length)return;
  const combined=pictures().concat(list);
  if(combined.length>4)return toast('一条消息最多 4 张图片');
  attachments.set(selected,combined);drawPics();
}
function hideMenu(){
  if($('#addMenu')){$('#addMenu').hidden=true;$('[data-act="attach"]').setAttribute('aria-expanded','false')}
}
async function browserPhoto(file){
  const src=await createImageBitmap(file);
  const canvas=document.createElement('canvas'),ratio=Math.min(1,1800/Math.max(src.width,src.height));
  canvas.width=Math.max(1,Math.round(src.width*ratio));canvas.height=Math.max(1,Math.round(src.height*ratio));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(src,0,0,canvas.width,canvas.height);src.close();
  for(const q of [.87,.74,.58,.4]){
    const url=canvas.toDataURL('image/jpeg',q);
    if(url.length<1398000)return url;
  }
  throw Error('图片过大');
}
async function importFiles(files){
  if(mediaBusy||sending)return;
  if(files.length+pictures().length>4)return toast('一条消息最多 4 张图片');
  mediaBusy=true;growInput();
  try{addPics(await Promise.all(files.map(browserPhoto)))}catch{toast('图片无法读取或过大')}
  finally{mediaBusy=false;growInput()}
}
window.heard=text=>{
  if(recording&&$('#heard')){$('#heard').hidden=!text;$('#heard').textContent=text.slice(-62)}
};
window.micLevel=(level,seconds)=>{
  if(!recording||!$('#record'))return;
  $('#duration').textContent=level<0?'电脑正在转写…':`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
  if(level<0){$('#levels').innerHTML='';$('#record').classList.add('decoding');return}
  const bar=document.createElement('i');bar.style.height=(4+level*.24)+'px';
  const meter=$('#levels');meter.appendChild(bar);if(meter.children.length>28)meter.firstChild.remove();
};
async function media(action){
  hideMenu();
  const speech=action==='voice',draft=$('#message');
  if(mediaBusy||!draft)return;
  if(!native){
    if(action==='clipboard'||speech)return toast('请在已配对的 Android 客户端使用');
    const file=document.createElement('input');file.type='file';file.accept='image/*';file.multiple=true;
    file.onchange=()=>importFiles([...file.files]);file.click();return;
  }
  if(speech&&!offlineSpeech&&(demo||!online))return toast('请先连接电脑，再使用电脑听写');
  if(!speech&&pictures().length>=4)return toast('一条消息最多 4 张图片');
  const offered=speech&&hintContext()?.key===shownHint?.key?shownHint:null;
  const start=draft.selectionStart,end=draft.selectionEnd;
  mediaBusy=true;recording=speech;draft.blur();growInput();
  if(speech){
    $('#typing').hidden=true;$('#record').hidden=false;$('#record').className='';
    $('#duration').textContent='准备录音';$('#levels').innerHTML='';
  }
  try{
    const value=await (action==='voice'&&!demo?remote(owner(),action):call(action));
    if(value.images)addPics(value.images);
    if(value.text){
      if(offered&&draft===$('#message')&&!draft.value&&current()?.detail&&offered.key===hintKey(current().detail)&&
         /^(采用|采纳|填入)(这条)?建议$/.test(value.text.replace(/[\s，,。.!！]/g,''))){value.text=offered.text;accepted.set(selected,offered.key)}
      if(draft.value.length-end+start+value.text.length>12000)return toast('消息太长，请先精简文字');
      draft.setRangeText(value.text,start,end,'end');
      drafts.set(selected,draft.value);
    }
  }catch(e){toast(e.message)}
  finally{
    recording=false;mediaBusy=false;
    if($('#record')){$('#record').hidden=true;$('#typing').hidden=false;$('#heard').hidden=true}
    growInput();plan();
  }
}
const olderHistory=new Map();
async function loadOlder(){
 const t=current(),d=t?.detail;if(!t||d?.cached||!owner()?.online)return;
 let h=olderHistory.get(t.id)||{rows:[],cursor:d.historyCursor};if(!h.cursor||h.loading)return;
 h.loading=true;olderHistory.set(t.id,h);const id=t.id,pc=owner(),stream=$('#chatStream'),before=stream?.scrollHeight||0,top=stream?.scrollTop||0;
 try{
  const res=await remote(pc,'history',{id:t.rawId,cursor:h.cursor});
  h.rows=[...res.messages,...h.rows];h.cursor=res.nextCursor;h.loading=false;
  if(olderHistory.size>24)olderHistory.delete(olderHistory.keys().next().value);
  if(selected===id){render();if(stream)stream.scrollTop=top+stream.scrollHeight-before;}
 }catch(e){toast('较早记录未加载，请确认电脑端已更新后重试');}finally{h.loading=false;}
}
function recentBoard(){
  const tasks=[...data.tasks].sort((a,b)=>b.updated-a.updated);
  if(!tasks.length)return '';
  const groups=[
    {title:'正在进行',style:'active',items:tasks.filter(running)},
    {title:'待处理',style:'attention',items:tasks.filter(needs)},
    {title:'最近更新',style:'recent',items:tasks.filter(t=>!running(t)&&!needs(t)).slice(0,5)}
  ];
  const row=t=>{
    const pc=computers.get(t.computer);
    const summary=['tool','file'].includes(t.stage)||t.summary===t.title?'':t.summary;
    return `<button class="homeTask" data-act="talk" data-id="${esc(t.id)}">
      <span class="homeTaskMark ${esc(t.status)}">${mark(t)}</span>
      <span class="homeTaskText"><strong>${esc(t.title)}</strong>
        <small>${esc(t.project||'独立对话')}${pc?' · '+esc(nameOf(pc)):''}</small>
        ${summary?`<span class="homeTaskSummary">${esc(summary)}</span>`:''}
      </span><time>${age(t.updated)}</time>
    </button>`;
  };
  return `<section class="recents homeBoard"><div class="line"><h2>任务动态</h2><button data-act="home">全部任务 ${icon('next',14)}</button></div>
    ${groups.filter(g=>g.items.length).map(g=>`<section class="homeLane ${g.style}"><h3>${g.title} <span>${g.items.length}</span></h3>
    ${g.items.slice(0,6).map(row).join('')}
    ${g.items.length>6?'<button class="homeMore" data-act="home">查看更多任务</button>':''}</section>`).join('')}
  </section>`;
}
function chatBody(t){
  if(!t){
    return `<div class="welcome"><div><h1>有什么可以帮你？</h1>
      ${multi()?`<button class="choose target" data-act="targets">${icon('pc',17)}<span>${esc(nameOf(owner()))}</span>${icon('down',16)}</button>`:''}
      <button class="choose" data-act="projects">${icon('folder',17)}<span>${esc(chosen()?.name||(projectId?'重新选择项目':'选择项目'))}</span>${icon('down',16)}</button>
      ${chosen()?'<p class="sub">将在此项目中工作，可修改项目文件</p>':''}
      </div></div>
      ${recentBoard()}`;
  }
  const d=t.detail;
  if(!d){
    if(t.pendingText)return `<div class="bubble user">${esc(t.pendingText)}</div><p class="sub">正在同步新对话…</p>`;
    if(t.summary&&t.summary!==t.title)return `<div class="bubble publicProgress reply"><small>最近同步的进度</small>${esc(t.summary)}</div>`;
    return empty(data.detailError?'暂时无法读取对话':'正在同步对话…');
  }
  const base=d.messages?.length?d.messages:d.historyUnavailable&&d.previousMessages?.length?d.previousMessages:d.timeline.filter(i=>['user','agent','answer','plan'].includes(i.type)).reverse().map(i=>({role:i.type==='user'?'user':'assistant',kind:['agent','plan'].includes(i.type)?'progress':'answer',text:i.text}));
  const archive=olderHistory.get(t.id),rows=[...(archive?.rows||[]),...base];
  const unique=new Map();for(const row of rows){
    if(row.kind==='operation'||!(row.text?.trim()||row.files?.length||row.photos?.length))continue;
    unique.set(row.key||JSON.stringify([row.role,row.kind,row.text]),row);
  }
  const cursor=archive?archive.cursor:d.historyCursor;
  return (cursor?'<button class="loadHistory" data-act="olderHistory">'+(archive?.loading?'正在加载…':'加载更早的对话')+'</button>':'')+
    [...unique.values()].map(bubble).join('')+
    (d.cached&&t.summary&&t.summary!==t.title&&!rows.some(row=>row.text===t.summary)?`<div class="bubble publicProgress reply"><small>最近同步的进度</small>${esc(t.summary)}</div>`:'')+
    (d.historyUnavailable?'<p class="sub">部分历史暂不可用，请刷新</p>':'')+
    (t.status!=='done'?'<p class="sub liveStatus">'+esc(labels[t.status])+'</p>':'')+
    d.queue.map(q=>`<div class="bubble user">${esc(q)}<small>${esc(d.queueState?.message||'已排队 · 尚未确认执行')}</small></div>`).join('')+(d.queueState?`<div class="note queueState" role="status">${esc(d.queueState.message)}${d.queueState.canStart?'<button data-act="runQueue">启动已有队列 / 核对重试</button>':''}</div>`:'');
}
function renderChat(){
  const t=current(),id=selected||'new-'+target;
  const init=!$('#chatStream')||$('#chatStream').dataset.id!==id;
  if(init){
    $('#app').innerHTML=`<section class="chatPage"><header id="chatHead"></header><div id="chatWarning"></div><div id="chatStream" data-id="${esc(id)}"></div><div class="chatDock">${inputBar()}</div></section>`;
    drawPics();
  }
  $('#chatHead').innerHTML=t?`${btn('back','back','返回')}<div class="grow"><h2 class="ellipsis">${esc(t.title)}</h2><div class="sub ellipsis">${multi()?esc(nameOf(owner()))+' · ':''}${esc(t.project)} · ${labels[t.status]} · ${demo?'演示':online?routeName():'未连接'}</div></div>${btn('refresh','refresh','刷新对话')}${btn('new','edit','新对话')}`:
    `<div class="row"><h2 class="wordmark"><img src="orbit.svg" width="30" height="30" alt="">Orbit</h2>${demoPill()}</div>${btn('new','edit','新对话')}`;
  $('#chatWarning').innerHTML=warn();
  $('#nav').innerHTML=t?'':nav();
  const stream=$('#chatStream'),nearEnd=stream.scrollTop+stream.clientHeight>=stream.scrollHeight-78;
  stream.className=t?'thread':'landing';
  if(t)refreshBubbles(stream,chatBody(t),init,nearEnd);
  else stream.innerHTML=chatBody(t);
  renderPrefs();
  growInput();if(t&&(init||nearEnd))stream.scrollTop=stream.scrollHeight;
}
function talk(id=''){
  if(id&&!data.tasks.some(t=>t.id===id))return;
  chatSource=page!=='chat'?page:'';
  checkedTask='';page='chat';selected=id;filter=0;search=false;query='';returnToChat=false;
  if(!id&&!hasDraft())projectId='';
  render();sync();
}
function toast(msg){
  const el=$('#toast');el.textContent=msg;el.classList.add('on');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('on'),3000);
}
const empty=(title,body='')=>`<div class="empty">${icon('tasks',28)}<h3>${title}</h3><p>${body}</p></div>`;
function warn(){
  if(multi()&&!selected&&page!=='chat'){
    const offline=[...computers.values()].filter(p=>!p.online&&p.error&&(!scope||p.key===scope));
    return offline.length?`<button class="warning" data-act="refresh">${esc(offline.map(nameOf).join('、'))} 离线 · 显示上次状态 · 重试</button>`:'';
  }
  if(current()?.detail?.cached)return `<button class="warning" data-act="refresh">缓存内容 · ${problem?'离线，点此重试':'正在核对电脑进度…'}</button>`;
  if(current()?.detail?.historyUnavailable)return '<button class="warning" data-act="refresh">部分对话暂未更新 · 重试</button>';
  if(offlineIndex)return `<button class="warning" data-act="refresh">上次同步 · ${age(lastSync)} · ${problem?'离线，点此重试':'正在更新'}</button>`;
  const hint=problem||(data.projectsUnavailable?'项目归属暂未刷新':data.activityUnavailable?'桌面执行状态暂时无法核对':'');
  return hint?`<button class="warning" data-act="refresh">${esc(hint)}${problem&&lastSync?' · 上次同步 '+clock(lastSync):''} · 重试</button>`:'';
}
const phaseOf=t=>t.stage||t.detail?.timeline?.[0]?.type||'user';
function card(t,result=false){
  const label=needs(t)?({input:'待确认',approval:'权限',failed:'异常'})[t.status]:kindNames[phaseOf(t)]||'更新';
  const summary=t.summary===t.title?'查看本轮记录':t.summary||'查看本轮记录';
  const old=dormant(t);
  return `<div class="entry ${old?'dormant':t.status==='running'?'busy':''}">
    <button class="card" data-act="${result?'results':'open'}" data-id="${esc(t.id)}">
      <span class="symbol ${old?'sleep':t.status}">${old?icon('moon',18):mark(t)}</span>
      <span class="grow">
        <span class="line"><strong>${esc(t.title)}</strong><time>${age(t.updated)}</time></span>
        ${old?'':`<span class="summary"><em class="${needs(t)?t.status:''}">${label}</em>${esc(summary)}</span>`}
        <span class="meta">${old?'<span class="sleep">久未活跃</span> · ':''}${status(t.status)}${drafts.get(t.id)||attachments.get(t.id)?.length?'<b>草稿</b>':''}</span>
      </span>
    </button>${saveBtn(t)}
  </div>`;
}
function pool(){
  return data.tasks.filter(t=>!scope||scope===t.computer).filter(t=>page==='watching'?watching(t):page==='library'?(t.status==='done'||t.detail?.results?.length):true)
    .sort((a,b)=>pick(a)-pick(b)||b.updated-a.updated);
}
function groups(){
  const map=new Map();
  for(const t of pool()){
    if(page!=='library'&&!filters[filter][1](t))continue;
    if(search&&!(t.title+t.project+t.summary+nameOf(computers.get(t.computer))).toLowerCase().includes(query.trim().toLowerCase()))continue;
    const key=projectKey(t);
    if(!map.has(key))map.set(key,{key,name:t.project,project:t.projectId??t.project,pc:computers.get(t.computer),order:t.projectOrder??map.size,items:[],busy:0});
    const group=map.get(key);
    group.items.push(t);
    if(running(t))group.busy++;
  }
  return [...map.values()].sort((a,b)=>Number(!!b.busy)-Number(!!a.busy)||a.order-b.order);
}
const filtered=()=>groups().filter(g=>!folded.has(g.key)).flatMap(g=>g.items);
let boardMode=false,boardFilter='全部';
function workDays(sec){
  const d=new Date(sec*1000),now=new Date();
  now.setHours(0,0,0,0);d.setHours(0,0,0,0);
  let count=0;
  while(d<now&&count<5){d.setDate(d.getDate()+1);if(d.getDay()%6)count++}
  return count;
}
function boardRows(){
  return pool().map(t=>{
    const meta=t.board||{}, key='board_'+t.id;
    const saved=JSON.parse(localStorage.getItem(key)||'{}');
    const state=saved.done?'已完成':saved.until>Date.now()?'稍后':needs(t)?'待处理':running(t)||saved.track?'进行中':meta.state||(watching(t)?'已关注':'未归类');
    const idle=workDays(t.updated),wait=/阻塞|^待|等待/.test(state);
    const quiet=/已完成|阶段完成|已交付|已检查|候选|暂停|稍后|取消|未归类/.test(state);
    const rank=quiet?0:needs(t)?4:wait&&idle>=2?3:idle>=5?2:0;
    return {t,state,rank,category:meta.category||t.project||'其他',title:meta.title||t.title,note:meta.note||t.summary||'',quiet};
  }).filter(x=>!search||[x.title,x.category,x.note,x.state,x.t.title].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>b.rank-a.rank||Number(a.quiet)-Number(b.quiet)||b.t.updated-a.t.updated);
}
function boardTabs(){
  const rows=boardRows(),n=rows.filter(r=>r.rank).length;
  const items=['全部','需跟进','已收起',...new Set(rows.map(r=>r.category))];
  if(!items.includes(boardFilter))boardFilter='全部';
  return '<div class="boardTabs">'+items.map(x=>'<button data-act="boardFilter" data-id="'+esc(x)+'" aria-pressed="'+(boardFilter===x)+'">'+esc(x)+(x==='需跟进'?' '+n:'')+'</button>').join('')+'</div>';
}
function boardList(){
  const rows=boardRows(),urgent=rows.filter(x=>x.rank).slice(0,3);
  const card=x=>{
    const id=esc(x.t.id);
    return '<article class="boardCard"><button data-act="open" data-id="'+id+'"><small>'+esc(x.category)+(multi()?' · '+esc(nameOf(computers.get(x.t.computer))):'')+' · '+age(x.t.updated)+'</small><strong>'+esc(x.title)+'</strong><span>'+esc(x.note)+'</span></button><footer><b class="'+(x.rank?'due':'')+'">'+esc(x.state)+'</b><button data-act="boardEdit" data-id="'+id+'">管理 ›</button></footer></article>';
  };
  let out='';
  if(boardFilter==='全部'&&urgent.length)out='<h2 class="boardTitle">优先跟进</h2>'+urgent.map(card).join('');
  const groups=new Map();
  for(const x of rows){
    if(boardFilter==='全部'?urgent.includes(x)||x.quiet:boardFilter==='需跟进'?!x.rank:boardFilter==='已收起'?!x.quiet:x.category!==boardFilter)continue;
    if(!groups.has(x.category))groups.set(x.category,[]);
    groups.get(x.category).push(x);
  }
  for(const [name,items] of groups)out+='<h2 class="boardTitle">'+esc(name)+' · '+items.length+'</h2>'+items.map(card).join('');
  return (out||empty('暂无匹配任务','可从「已收起」加入任务，或查看其他分类'))+'<p class="sub">按最近对话估算，等待满 2 个、推进中满 5 个工作日提醒。未归类及已结束的事项默认收起。</p>';
}

function list(){
  if(boardMode&&page==='home')return boardList();
  if(page==='watching'&&!pool().length)return empty('还没有关注的任务','点任务右下角的书签，把它留在这里。');
  const sections=groups();
  if(!sections.length)return empty(loading?'正在同步…':problem&&!data.tasks.length?'暂时无法读取任务':page==='library'?'暂无可查看的成果':'没有符合条件的任务',search?'试试其他任务名或项目名':'');
  const allClosed=sections.every(g=>folded.has(g.key));
  const projects=sections.filter(g=>g.project).length;
  const hint=page==='library'?'含往期成果':filter===3?'满 7 天无更新':filter===2?'近 7 天完成':filter===4?'需要你处理':query?'搜索结果':projects+' 个项目'+(projects<sections.length?' · 含未归入项目的任务':'');
  return `<div class="overview"><span>${hint}</span><button data-act="foldAll">${allClosed?'全部展开':'全部收起'}</button></div>`+
    sections.map(g=>{
      const open=!folded.has(g.key);
      return `<section class="project">
        <h2><button class="group" data-act="fold" data-id="${esc(g.key)}" aria-expanded="${open}">
        ${icon(g.project?'folder':'chat',18)}<strong>${esc(g.name)}</strong>${multi()?'<small class="origin">'+esc(nameOf(g.pc))+'</small>':''}<span class="count">${g.items.length}</span>
        <span class="grow"></span>${g.busy?`<span class="working">${g.busy} 执行中</span>`:''}${icon('next',15)}</button></h2>
        ${open?g.items.map(t=>card(t,page==='library')).join(''):''}
      </section>`;
    }).join('');
}
function tabs(){
  if(boardMode&&page==='home')return boardTabs();
  const items=pool(),pending=items.filter(needs).length;
  if(page==='library')return '';
  return `<div class="filters">${filters.slice(0,4).map(([name,f],i)=>`<button data-act="filter" data-id="${i}" class="${i===filter?'active':''}" aria-pressed="${i===filter}">${name}<b>${items.filter(f).length}</b></button>`).join('')}</div>
    ${pending||filter===4?`<button class="attention" data-act="filter" data-id="${filter===4?0:4}">${icon('input',17)} ${pending} 项待处理<span class="grow"></span>${filter===4?'返回全部':'查看'}${icon('next',15)}</button>`:''}`;
}
function home(){
  const title=page==='watching'?'关注':page==='library'?'成果':'任务';
  return `<header class="listHead"><div class="row"><h1>${title}</h1>${page==='home'?'<button class="boardToggle" data-act="boardToggle" aria-pressed="'+boardMode+'">'+(boardMode?'列表':'看板')+'</button>':''}${demoPill()}</div><div class="row tools">${btn('search',search?'close':'search',search?'关闭搜索':'搜索任务')}${btn('refresh','refresh','刷新')}</div></header>
    ${machineTabs()}<div id="warnings">${warn()}</div>
    ${search?'<input id="q" type="search" value="'+esc(query)+'" placeholder="搜索任务或项目" autocomplete="off">':''}
    <div id="counts">${tabs()}</div>
    <div id="list">${list()}</div>`;
}
let installedVersion="0.15.0";
let updateInfo=null,updateStep='',updateMessage='',updatePercent=0;
function updateCard(){
  const u=updateInfo,checking=updateStep==='checking',downloading=updateStep==='downloading';
  const pending=checking||downloading||updateStep==='installing';
  const size=u?(u.size/1048576).toFixed(1)+' MB':'';
  const title=checking?'正在检查 GitHub…':downloading?'正在下载更新':u?.newer?'发现新版本 '+u.version:'应用更新';
  const note=updateMessage||(u?.newer?u.kind+' · '+size:'通过 GitHub Releases 检查新版本');
  return `<section class="panel updates"><div class="row"><div class="grow"><h3>Dot 消息提醒</h3><div class="sub">通知权限、最近检查与快速监测</div></div><button data-act="dotSettings">设置</button></div></section><section class="panel updates"><div class="row"><span class="glyph code">${icon('refresh',21)}</span>
    <div class="grow"><h3>${esc(title)}</h3><div class="sub" id="updateNote">${esc(note)}</div></div>
    ${!pending?'<button data-act="otaCheck">检查更新</button>':''}</div>
    ${u?.newer&&u.notes?`<details><summary>本次更新</summary><p>${esc(u.notes)}</p></details>`:''}
    ${downloading?`<progress max="100" value="${updatePercent}" id="otaBar"></progress><button class="plain" data-act="otaCancel">取消下载</button>`:
      u?.newer&&!pending?`<button class="primary" data-act="${u.ready?'otaInstall':'otaDownload'}">${u.ready?'安装 '+u.version:'下载更新 · '+size}</button>`:''}
  </section>`;
}
function paintUpdate(){
  const el=$('#updates');if(el)el.innerHTML=updateCard();
}
window.otaProgress=pct=>{
  updatePercent=pct;
  const bar=$('#otaBar');
  if(bar){bar.value=pct;$('#updateNote').textContent=pct>=100?'正在验证文件和签名…':pct+'% · '+updateInfo.kind}
};
window.otaFinished=(version,target)=>{
  installedVersion=version;
  if(target&&version===target){
    updateInfo=null;
    updateMessage='已安装 '+version;
  }else{
    updateMessage='本次更新未完成，当前安装 '+version+'。请在系统安装器中确认后重试。';
  }
  paintUpdate();
};
async function updateAction(action){
  if(!native)return toast('请在 Android 客户端检查更新');
  if(action==='otaCancel')return call(action).catch(()=>{});
  if(updateStep)return;
  if(action==='otaCheck')updateInfo=null;
  updateStep=action==='otaCheck'?'checking':action==='otaDownload'?'downloading':'installing';
  updatePercent=0;updateMessage='';paintUpdate();
  try{
    const result=await call(action,{version:updateInfo?.version||''});
    if(action==='otaInstall'){
      updateMessage=result.permission?'授权 Orbit 安装应用后，返回这里再点一次安装。':'请在 Android 安装器中确认。';
    }else{
      updateInfo=result;
      if(!result.newer)updateMessage='当前已是最新版本';
      else if(result.ready)updateMessage='已核对文件、版本和签名，等待你确认安装。';
    }
  }catch(e){updateMessage=e.message}
  finally{updateStep='';paintUpdate()}
}
function machineLine(pc){
  const state=pc.online?(pc.info.network==='Tailscale'?'Tailscale':'已连接'):pc.error?'离线':'连接中';
  const count=pc.rows.filter(running).length;
  return state+' · '+pc.rows.length+' 个任务'+(pc.online&&count?' · '+count+' 执行中':!pc.online&&pc.last?' · '+age(pc.last)+'更新':'');
}
function machinesList(act){
  return `<div class="projectPicker machines">${[...computers.values()].map(pc=>`<button data-act="${act}" data-id="${esc(pc.key)}">
    <i class="pcDot ${pc.online?'ok':pc.error?'off':''}"></i><span class="grow">${esc(nameOf(pc))}<small>${esc(machineLine(pc))}</small></span>
    ${act==='setTarget'?(target===pc.key?icon('check',18):''):icon('next',18)}</button>`).join('')}</div>`;
}
function machineTabs(){
  if(!multi())return '';
  return `<div class="machineTabs"><button data-act="scope" data-id="" aria-pressed="${!scope}">全部电脑</button>${[...computers.values()].map(pc=>`<button data-act="scope" data-id="${esc(pc.key)}" aria-pressed="${scope===pc.key}"><i class="pcDot ${pc.online?'ok':pc.error?'off':''}"></i><span>${esc(nameOf(pc))}</span></button>`).join('')}</div>`;
}
function usageCard(pc){
  const usage=pc.info.usage;
  const status=pc.online?(usage?'更新于 '+age(usage.updated):pc.info.usage===null?'暂未获取，可同步重试':'等待电脑返回额度'):(usage?'离线 · 上次更新 '+age(usage.updated):'等待电脑同步');
  const duration=n=>!n?'':n%1440===0?n/1440+' 天':n%60===0?n/60+' 小时':n+' 分钟';
  const resetTime=n=>new Date(n*1000).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  return `<section class="panel quota"><div class="line"><h3>Codex 套餐额度</h3><span class="sub">${esc(nameOf(pc))}</span></div>
    <p class="sub">${esc(status)}</p>
    ${(usage?.limits||[]).map(limit=>`<div class="quotaBucket"><strong>${esc(limit.name)}${limit.plan?' · '+esc(limit.plan):''}</strong>
      ${limit.windows.map(window=>`<div class="quotaWindow"><div class="line"><span>${duration(window.minutes)||'额度周期'}</span>
      <b>剩余 ${Math.floor(window.remaining)}%</b></div>
      <progress max="100" value="${window.remaining}" aria-label="剩余额度"></progress>
      ${window.resetsAt?`<small class="sub">${resetTime(window.resetsAt)} 重置</small>`:''}</div>`).join('')}</div>`).join('')}
  </section>`;
}
function manageComputer(pc){
  if(!pc)return;
  manage=pc.key;modal='computer';
  sheet(nameOf(pc),`<p class="sub">${esc(machineLine(pc))} · ${pc.info.allLocal?'本机全部账号':'当前账号'}</p>
    ${pc.error?`<p class="help">${esc(pc.error)}</p>`:''}
    <button class="primary" data-act="startOn" data-id="${esc(pc.key)}">在这台电脑上新建对话</button>
    <button class="plain" data-act="onlyPC" data-id="${esc(pc.key)}">查看这台电脑的任务</button>
    <button class="plain" data-act="tail" data-id="${esc(pc.key)}">设置 Tailscale 地址</button>
    <button class="plain" data-act="clearCache" data-id="${esc(pc.key)}">清除这台电脑的对话缓存</button>
    <button class="plain muted" data-act="forget" data-id="${esc(pc.key)}">移除这台电脑</button>`);
}
const autoTail=()=>localStorage.getItem('autoTail')==='1';
let tailAttempted=false,tailAttemptAt=0,tailPending=false,tailHint='';
async function requestTail(manual=false){
  if(!native||demo||paused||tailPending||(!manual&&(!autoTail()||tailAttempted||Date.now()-tailAttemptAt<15000)))return;
  tailPending=tailAttempted=true;tailAttemptAt=Date.now();
  const epochAtStart=epoch,started=tailAttemptAt;
  const linked=()=>[...computers.values()].some(pc=>pc.online&&pc.info.network==='Tailscale');
  try{
    const result=await call('connectTail');
    tailHint=result.activeVpn?'已检测到 VPN，保留当前连接':'已请求连接，正在检查电脑';
    for(const delay of [1800,5000,12000])setTimeout(()=>{
      if(paused||demo||epoch!==epochAtStart||tailAttemptAt!==started||(!manual&&!autoTail()))return;
      if(!linked()||manual&&delay===1800)sync();
      if(delay===12000&&!linked()&&![...computers.values()].some(pc=>pc.online)){
        tailHint='电脑仍离线，请检查 Tailscale 登录、VPN 授权和电脑服务';
        if(page==='connect'&&!modal)render();
      }
    },delay);

  }catch(e){tailHint=e.message;toast(tailHint)}
  finally{tailPending=false;if(page==='connect'&&!modal)render()}
}
function connection(){
  return `<header>${brand()}<span class="sub">Orbit ${esc(installedVersion)}</span></header><h1 class="title">${demo?'连接电脑':'我的电脑'}</h1>
    ${!demo?`<section class="panel pcPanel">${machinesList('manage')}
      <button data-act="refresh" class="plain">${icon('refresh',18)} 同步全部电脑</button>
      ${!multi()?`<button class="plain" data-act="tail" data-id="${esc(target)}">设置 Tailscale 地址</button>
      <button class="plain" data-act="clearCache" data-id="${esc(target)}">清除对话缓存</button>
      <button class="plain muted" data-act="forget" data-id="${esc(target)}">移除这台电脑</button>`:''}
    </section>`:''}
    <section class="panel"><h3>${demo?'连接桌面 Codex':'添加电脑'}</h3>
    <p>在 Windows 电脑上启动 Orbit，使用同一 Tailscale 网络或可信 Wi-Fi。每台电脑单独扫码，原有连接会保留。</p>
    <button class="primary" data-act="scan">${icon('scan')} ${demo?'扫描电脑配对码':'扫码添加电脑'}</button>
    <button class="plain" data-act="manual">粘贴配对串</button></section>
    ${native&&!demo?`<section class="panel"><button class="row setting" style="width:100%;text-align:left" data-act="autoTail" role="switch" aria-checked="${autoTail()}"><div class="grow"><h3>打开 Orbit 自动连接 Tailscale</h3><div class="sub">需保留已登录的 Tailscale。已有 VPN 时跳过，退出时保持连接。</div></div><span class="toggle ${autoTail()?'yes':''}"></span></button>
    <button class="plain" data-act="connectTail">立即连接并同步</button>
    <div class="sub">${[...computers.values()].some(pc=>pc.online&&pc.info.network==='Tailscale')?'已通过 Tailscale 连接电脑':esc(tailHint)}</div></section>`:''}
    ${warn()}<button class="panel setting" data-act="slow">${icon('battery',24)}<div class="grow"><h3>省电同步</h3><div class="sub">${slow()?'前台每 30 秒刷新':'前台对话约 3 秒刷新'}。后台约 15 分钟更新摘要，由系统调度。</div></div><span class="toggle ${slow()?'yes':''}"></span></button>
    ${!demo?[...computers.values()].map(usageCard).join(''):''}
    <div id="updates">${updateCard()}</div>
    <div class="fine">${offlineSpeech?'普通话听写由手机离线完成，录音不会传给电脑。':'语音输入交给目标电脑转写。'}每次最长 60 秒。每台电脑单独加密保存任务索引和最近 24 段对话，每台最多 12 MB。移除电脑会清除它的缓存。仅显示电脑传来的本轮建议。<br>电脑需保持唤醒和联网。离线时可以查看缓存，指引不会转发到其他电脑。</div>`;
}
function events(d,t){
  const entries=d.timeline.filter(i=>tab==='ideas'?['agent','plan','user'].includes(i.type):['file','tool'].includes(i.type));
  const pending=d.queue.length?`<section class="panel pending"><h3>排队中 · ${d.queue.length}</h3>${d.queue.map(q=>'<p>'+esc(q)+'</p>').join('')}</section>`:'';
  const alert=t.status==='approval'?'请在电脑端核对并处理审批。':t.status==='input'&&!demo?'此任务正在等待回复，选项类问题请在电脑处理。':'';
  const resultRows=older=>d.results.map((r,i)=>({r,i})).filter(({r})=>!!r.older===older)
    .sort((a,b)=>Number(a.r.type==='diff')-Number(b.r.type==='diff'))
    .map(({r,i})=>`<button class="panel artifact" data-act="view" data-id="${i}">
      <div class="line"><div class="row">${icon(r.type==='diff'?'code':'file',18)}<strong>${esc(r.title)}</strong></div>${icon('next',17)}</div>
      <div class="summary">${r.type==='answer'?orbitMarkdown(r.text):esc(r.text)}</div><span class="sub">${esc(r.tag||'最终回复')} · ${age(r.time)} ${seen(r)?' · 已核对':''}</span></button>${fileCards(r)}`).join('');
  const rows=older=>{
    const data=[];
    for(const item of entries.filter(i=>!!i.older===older)){
      const last=data[data.length-1];
      if(last&&item.type==='tool'&&last.type==='tool'&&last.text===item.text){last.count++;continue}
      data.push({...item,count:1});
    }
    return data.map(i=>{
      const kind={user:'你的指引',plan:'工作计划',agent:'进度说明',tool:'运行记录',file:'文件变更'}[i.type];
      const glyph={user:'chat',plan:'note',agent:'note',tool:'run',file:'file'}[i.type];
      return `<article class="event ${i.type} ${i.state==='failed'?'error':''}"><span class="dot">${icon(glyph,16)}</span>
        <div class="line"><b>${kind}${i.count>1?' × '+i.count:''}</b><time>${older?age(i.time)+' ':''}${clock(i.time)}</time></div>
        ${['agent','plan'].includes(i.type)?orbitMarkdown(i.text):'<p>'+esc(i.text)+'</p>'}</article>`;
    }).join('');
  };
  const get=tab==='results'?resultRows:rows;
  let currentRows=get(false),oldRows=get(true);
  if(tab==='results'&&!d.results.some(r=>!r.older&&r.type==='answer')&&currentRows)
    currentRows='<div class="note">本轮暂无最终回复，以下是已记录的变更。</div>'+currentRows;
  const missing={ideas:'本轮还没有公开的思路说明',execution:'本轮还没有执行记录',results:'本轮还没有结论或文件变更'};
  const past=oldRows?`<details class="history" ${historyOpen?'open':''}><summary>较早轮次的${phases[tab]}</summary>${oldRows}</details>`:'';
  return pending+(alert?'<div class="note">'+alert+'</div>':'')+(currentRows||empty(missing[tab]))+past;
}
let historyOpen=false;
function defaultTab(t){
  if(t.status==='done'||page==='library')return 'results';
  if(needs(t)&&t.status!=='failed')return 'ideas';
  const first=t.detail?.timeline.find(i=>!i.older);
  const kind=first?.type||phaseOf(t);
  return ['tool','file'].includes(kind)?'execution':kind==='answer'?'results':'ideas';
}
function detail(){
  const t=current();if(!t)return empty('正在读取…');
  const d=t.detail,index=jumpList.indexOf(selected);
  const count=d?[d.timeline.filter(i=>!i.older&&['user','agent','plan'].includes(i.type)).length,d.timeline.filter(i=>!i.older&&['tool','file'].includes(i.type)).length,d.results.filter(r=>!r.older).length]:[];
  return `<header class="detailhead">${btn('back','back','返回列表')}<div class="jumper">
    <button aria-label="上一个任务" data-act="prev" ${index<1?'disabled':''}>${icon('previous')}</button>
    <span>${index+1} / ${jumpList.length}</span>
    <button aria-label="下一个任务" data-act="next" ${index>=jumpList.length-1?'disabled':''}>${icon('next')}</button>
    </div><div class="row tools">${btn('refresh','refresh','刷新')}${saveBtn(t)}</div></header>
    ${warn()}<div class="tasksub">${status(t.status)}<span class="sub">${dormant(t)?'久未活跃 · ':''}${multi()?esc(nameOf(owner()))+' · ':''}${esc(t.project)} · ${age(t.updated)}${demo?' · 演示':''}</span></div><h1 class="tasktitle">${esc(t.title)}</h1>
    <div class="tabs">${Object.keys(phases).map((phase,i)=>`<button data-act="phase" data-id="${phase}" aria-pressed="${phase===tab}" class="${phase===tab?'active':''}">${phases[phase]}<b>${count[i]??''}</b></button>`).join('')}</div>
    ${d?events(d,t):empty(problem||data.detailError?'详情暂时无法读取':'正在读取…',data.detailError?'其他任务仍可查看，稍后将自动重试。':'')}`;
}
function showTask(id,keep=false){
  if(!id)return;
  const before=selected;
  if(!before){resumeScroll=window.scrollY;jumpList=filtered().map(t=>t.id);}
  jumpList=jumpList.filter(key=>data.tasks.some(t=>t.id===key));
  if(!jumpList.includes(id))return;
  selected=id;checkedTask='';
  if(!keep||!pinnedTab){tab=defaultTab(current());pinnedTab=page==='library'}
  historyOpen=false;render();window.scrollTo(0,0);sync();
}
function render(){
  combine();
  const scroll=window.scrollY;
  if(selected&&!current()){selected='';combine()}
  if(selected&&!current()?.detail)restoreThread(selected);
  $('#app').classList.toggle('chatApp',page==='chat');
  if(page==='chat'){renderChat();return}
  if(!selected&&page!=='connect'&&search&&document.activeElement?.id==='q'){
    // Leave the search field and IME composition intact on background refresh.
    $('.connection').outerHTML=demoPill();
    $('#warnings').innerHTML=warn();$('#counts').innerHTML=tabs();$('#list').innerHTML=list();
    window.scrollTo(0,scroll);return;
  }
  $('#app').innerHTML=selected?detail():page==='connect'?connection():home();
  $('#nav').innerHTML=selected?`<div class="composebar">${btn('talk','chat','打开对话')}<button data-act="compose" class="primary" ${!current()?.detail?.actions.length||!online&&!demo?'disabled':''}>${icon('send',18)} ${!online&&!demo?'离线，无法发送':current()?.detail&&!current().detail.actions.length?'当前任务仅可查看':hasDraft()?'继续编辑指引':'发送指引'}</button></div>`:nav();
  window.scrollTo(0,scroll);
}
document.addEventListener('toggle',e=>{if(e.target.matches('details.history')&&e.target.isConnected)historyOpen=e.target.open},true);
function sheet(title,content,full=false){
  $('#overlay').innerHTML=`<div class="shade"><section class="sheet ${full?'full':''}" role="dialog" aria-modal="true"><header><h2>${esc(title)}</h2>${btn('close','close','关闭')}</header>${content}</section></div>`;
  document.body.classList.add('locked');
}
function closeSheet(){
  if(sending||connecting)return;
  const composing=modal==='compose';
  modal='';$('#overlay').innerHTML='';document.body.classList.remove('locked');
  if(composing)render();
  else if($('#message'))refreshSuggestion();
}
function view(r){
  modal='preview';preview=r;
  const text=r.type==='diff'?r.text.split('\\n').map(line=>`<span class="${line.startsWith('+')?'add':line.startsWith('-')?'del':line.startsWith('@@')?'hunk':''}">${esc(line)||' '}</span>`).join(''):r.type==='answer'?orbitMarkdown(r.text):esc(r.text);
  sheet(r.title,`<div class="sub">${esc(r.tag||'Codex 最终回复')} · ${age(r.time)} · 仅供预览</div>
    <div class="reader ${r.type}">${text}${fileCards(r)}</div><button class="primary" data-act="review">${icon('check',18)} ${seen(r)?'撤销已核对标记':'标为已核对'}</button>`,true);
}
function compose(){
  modal='compose';sheetRevision=current().detail.revision;
  sheet('发送指引',`<div class="sub">${multi()?esc(nameOf(owner()))+' · ':''}${esc(current().title)}</div>
  ${inputBar()}
  <div class="quick"><button data-act="quick" data-id="先给我看预览，再继续。">先看预览</button><button data-act="quick" data-id="请补充测试，并列出未通过的项目。">补充测试</button></div>
  <p class="help">${demo?'仅在本次演示中模拟，不会发给 Codex。':'点箭头提交到电脑上的原任务。'}</p>`);
  renderPrefs();drawPics();
}
function plan(){
  if(timer||demo||paused)return;
  timer=setTimeout(()=>{timer=null;sync(false,true)},slow()?30000:selected?3000:6000);
}
function restoreThread(id){
  const pc=owner(),raw=current()?.rawId;
  if(!id||demo||!pc?.session||!raw||current().detail&&!current().detail.cached)return;
  const cached=pc.frames.cached(raw);
  if(cached){if(!current().detail)current().detail=cached;return}
  if(pc.reads.has(raw))return pc.reads.get(raw);
  const job=remote(pc,'cacheRead',{session:pc.session,id:raw}).then(saved=>{
    if(owner()!==pc||selected!==id||!current()||current().detail||!saved.ok)return;
    pc.frames.restore(raw,saved);
    const d=pc.frames.cached(raw);
    if(d){current().detail=d;if(!modal&&!mediaBusy)render()}
  }).catch(()=>{}).finally(()=>{if(pc.reads.get(raw)===job)pc.reads.delete(raw)});
  pc.reads.set(raw,job);
  return job;
}
function persistDelta(pc,id,patch,snap){
  if(!pc.session)return;
  const args={session:pc.session,host:snap.host,usage:snap.usage,network:snap.network};
  if(patch.sections.tasks||pc.info.host!==snap.host||pc.info.usage?.updated!==snap.usage?.updated)args.tasks=snap.tasks.map(({id,title,project,projectId,projectOrder,updated,status,stage,summary})=>({id,title,project,projectId,projectOrder,updated,status,stage,summary}));
  if(id&&patch.hasDetail&&['timeline','results','messages'].some(k=>patch.sections[k]))args.thread=pc.frames.disk(id);
  if(args.tasks||args.thread)remote(pc,'cacheWrite',args).catch(()=>{
    if(!cacheNotice){cacheNotice=true;toast('本次未能保存离线缓存，仍可在线使用')}
  });
}
function refreshBubbles(stream,html,init,nearEnd){
  const template=document.createElement('template');template.innerHTML=html;
  const before=Array.from(stream.children),after=Array.from(template.content.children);
  const top=stream.getBoundingClientRect().top;
  const anchor=!init&&!nearEnd?before.find(n=>n.getBoundingClientRect().bottom>top):null;
  const offset=anchor?.getBoundingClientRect().top;
  let first=0;
  while(first<before.length&&first<after.length&&before[first].isEqualNode(after[first]))first++;
  let b=before.length,a=after.length;
  while(b>first&&a>first&&before[b-1].isEqualNode(after[a-1])){b--;a--}
  for(let i=first;i<b;i++)before[i].remove();
  for(let i=first;i<a;i++)stream.insertBefore(after[i],before[b]||null);
  if(anchor?.isConnected)stream.scrollTop+=anchor.getBoundingClientRect().top-offset;
}
const blockingSheet=()=>!!picker||modal&&(modal!=='compose'||(!modelDrafts.has(selected)&&($('#message')?.value||pictures().length)));
function sync(force=false,scheduled=false){
  if(demo){if(force)toast('当前是演示任务，请在「连接」配对电脑');return;}
  if(paused||blockingSheet()||sending||mediaBusy||connecting){plan();return}
  combine();
  const active=owner(),now=Date.now();
  // Keep other computers fresh while the selected conversation is open.
  const list=[...computers.values()].filter(pc=>{
    if(force||!scheduled&&(!selected||pc===active))return true;
    const interval=pc.error?Math.min(30000,6000*2**Math.min(pc.failures||0,3)):selected&&pc!==active?12000:0;
    return now-(pc.attempted||0)>=interval;
  });
  plan();
  if(list.length&&autoTail()&&!tailAttempted)setTimeout(()=>requestTail(),450);
  const jobs=list.map(pc=>poll(pc,force));
  return jobs[list.indexOf(active)];
}
async function poll(pc,force){
  const taskForPeer=()=>owner()===pc?selected:'';
  const id=taskForPeer(),raw=id?current()?.rawId:'',chat=!!id&&page==='chat',token=epoch;
  if(id&&!raw)return;
  const withUsage=true;
  const changedContext=()=>id!==taskForPeer()||chat!==(!!taskForPeer()&&page==='chat');
  const context=JSON.stringify([raw,chat,withUsage]);
  if(pc.busy){
    if(force||pc.context!==context||pc.sequence!==pc.started)pc.repeat=true;
    if(force)pc.repeatForce=true;
    return;
  }
  pc.busy=true;pc.context=context;pc.started=pc.sequence;loading=true;
  pc.attempted=Date.now();
  let repaint=true;
  const removed=()=>epoch!==token||computers.get(pc.key)!==pc;
  const outdated=()=>removed()||pc.started!==pc.sequence||changedContext()||paused||sending||mediaBusy||connecting;
  try{
    if(id)await restoreThread(id);
    if(outdated())return;
    const args={id:raw,version:pc.info.version,force,chat,withModels:true,withUsage,incremental:1,since:pc.frames.since(raw)};
    let next=await remote(pc,'sync',args);
    if(outdated())return;
    if(next.patch){
      if(next.version===pc.info.version&&!Object.keys(next.patch.sections).length&&(!id||current()?.detail&&!current().detail.cached)){
        next={unchanged:true,network:next.network,routeDiscovered:next.routeDiscovered};
      }else{
        let merged;
        try{merged=pc.frames.apply(next,raw)}
        catch{
          next=await remote(pc,'sync',{...args,since:{},force:true,version:''});
          if(outdated())return;
          merged=pc.frames.apply(next,raw);
        }
        persistDelta(pc,raw,next.patch,merged);
        next=merged;
      }
    }
    if(outdated())return;
    if(id)checkedTask=id;
    const pathChanged=pc.info.network!==next.network;
    if(!next.unchanged){
      const previous=new Map(pc.rows.map(t=>[t.id,t]));
      const rows=next.tasks.map(row=>localRow(pc,row));
      for(const t of rows){
        const last=previous.get(t.id);
        if((running(t)||needs(t))&&last?.status!==t.status)folded.delete(projectKey(t));
        if(t.id===id){
          if(next.detail)t.detail=next.detail;
          else if(next.detailError)t.detail=pc.frames.cached(raw);
        }
        else if(last&&last.updated===t.updated&&last.status===t.status&&last.detail)t.detail=last.detail;
      }
      if(id&&current()?.waitingUntil>Date.now()&&!rows.some(t=>t.id===id)){rows.unshift(current());next.version='';}
      pc.rows=rows;
      pc.info={usage:pc.info.usage,...next,tasks:undefined,detail:undefined};
      combine();
      if(id&&modal==='compose'&&!blockingSheet()){
        if(next.detail?.revision!==sheetRevision||!preferred()){
          closeSheet();toast('任务已变化，请核对进度后发送');
        }else{renderPrefs();growInput()}
      }
      if(selected&&!current()){toast('此任务已不在同步范围内');selected=''}
      jumpList=jumpList.filter(key=>data.tasks.some(t=>t.id===key));
      if(selected&&!pinnedTab&&current()&&next.detail&&!modal){tab=defaultTab(current());pinnedTab=true;}
    }else if(!pathChanged&&pc.online&&!force&&page!=='connect'&&Math.floor(pc.last/60)===Math.floor(Date.now()/60000)){
      repaint=false;
    }
    if(next.host)pc.name=next.host;
    if(next.network)pc.info.network=next.network;
    if(next.routeDiscovered)setTimeout(()=>sync(),120);
    pc.online=true;pc.offline=false;pc.error='';pc.failures=0;pc.last=Date.now()/1000;
    if(force&&(!multi()||selected))toast('已同步 '+pc.rows.length+' 个任务');
  }catch(err){
    if(!removed()){
      pc.online=false;pc.error=err.message;
      pc.failures=(pc.failures||0)+1;
      pc.offline=!!pc.last&&!pc.info.version;
      if(owner()===pc)checkedTask='';
      if(err.revoked){const name=nameOf(pc);dropComputer(pc);toast(name+' 配对已解除')}
    }
  }finally{
    pc.busy=false;
    const again=pc.repeat,repeatForce=pc.repeatForce;
    pc.repeat=false;pc.repeatForce=false;
    combine();
    if(!paused&&!sending&&!mediaBusy&&!connecting&&!picker){
      if(repaint&&!modal)render();
      else if($('#message')){renderPrefs();growInput()}
    }
    if(!removed()&&(again||changedContext())&&!blockingSheet()&&!sending&&!mediaBusy&&!connecting&&!paused){
      poll(pc,!!repeatForce);
    }
    plan();
  }
}
async function pair(scan){
  if(connecting)return;
  connecting=true;toast('正在连接电脑…');
  try {
    const paired=await call(scan?'scan':'pair',scan?{}:{code:$('#code').value.trim()});
    connecting=false;closeSheet();
    if(demo){
      epoch++;drafts.clear();modelDrafts.clear();accepted.clear();consumed.clear();attachments.clear();recentPhotos.clear();projectId='';lastSubmit=null;
      data={tasks:[]};demo=false;
    }
    const pc=addComputer(paired.device||paired);
    if(computers.size===1)chooseComputer(pc.key);
    selected='';page=multi()?'home':'chat';filter=0;search=false;query='';scope='';
    render();window.scrollTo(0,0);toast('配对成功，正在读取任务');await sync(true);
  }catch(e){toast(e.message)}finally{connecting=false}
}
function uuid(){
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{
    const b=crypto.getRandomValues(new Uint8Array(1))[0]&15;
    return (c==='x'?b:(b&3)|8).toString(16);
  });
}
async function submit(branch=false){
  if(sending||mediaBusy)return;
  const text=$('#message').value.trim(),images=pictures(),t=current(),d=t?.detail;
  const action=sendMode();
  if(selected&&!demo&&(d?.cached||checkedTask!==selected))return toast('正在核对电脑进度，请稍后再发送');
  if(!action||(!online&&!demo))return toast('连接后再发送');
  if(accepted.has(selected)&&(!d||hintKey(d)!==accepted.get(selected))){
    accepted.delete(selected);return toast('任务已进入新一轮，请核对草稿再点发送');
  }
  if(!text&&!images.length)return toast('请输入消息或添加图片');
  const {pick,model,invalid,revision,editable}=inference();
  const draft=modelDrafts.get(selected);
  if(draft&&draft.revision!==revision){
    modelDrafts.delete(selected);renderPrefs();return toast('轮次已变，请核对模型设置后再发送');
  }
  if(invalid)return toast('模型或强度已变化，请重新选择');
  if(branch&&(!pick||!d?.branchModel))return toast('任务已变化，请刷新后再确认');
  if(pick&&!editable&&!branch)return pendingChoice();
  if(pick&&images.length&&!model.images)return toast('该模型不支持图片，请切换模型');
  const pc=owner();
  if(!demo&&(!pc?.online||selected&&t?.computer!==pc.key))return toast('来源电脑不可用，请重试');
  const body={id:t?.rawId||selected,mode:branch?'branch':action,text,images,revision,projectId:selected?'':projectId};
  if(pick){body.model=pick.model;if(pick.effort)body.effort=pick.effort}
  const key=JSON.stringify([pc?.key,body]);
  const nonce=lastSubmit?.key===key?lastSubmit.nonce:uuid();
  lastSubmit={key,nonce};
  sending=true;growInput();hideMenu();
  const display=[text,...images.map(()=>'［图片］')].filter(Boolean).join('\n');
  try{
    let reply={message:'仅演示，未发送给电脑'};
    if(demo){
      if(!selected)reply.id='demo-'+nonce;
      else if(action==='queue')d.queue.push(display);
      else{
        t.status='running';t.stage='user';t.updated=Math.floor(Date.now()/1000);t.summary='模拟指引已记录，打开任务查看。';
        d.timeline.unshift({type:'user',text:display,time:t.updated});d.actions=['steer','queue'];
      }
    }else{
      pc.sequence=(pc.sequence||0)+1;
      reply=await remote(pc,'send',{...body,nonce});
    }
    if((!selected||branch)&&!reply.id)throw Error('未确认新任务，请在任务列表检查');
    images.forEach((src,i)=>retainPhoto(photoKey(nonce+':'+i),src));
    accepted.delete(selected);
    modelDrafts.delete(selected);modeChoices.delete(selected);
    if(d&&!branch)consumed.add(hintKey(d));
    lastSubmit=null;drafts.delete(selected);attachments.delete(selected);
    if(!selected||branch){
      const row={id:reply.id,title:reply.title||text.slice(0,60)||'图片对话',projectId:branch?t.projectId:projectId,project:branch?t.project:chosen()?.name||'未归入项目',updated:Math.floor(Date.now()/1000),status:'running',summary:display.slice(0,90),pendingText:display};
      row.waitingUntil=Date.now()+12000;
      if(demo)row.detail={revision:reply.id,actions:['steer','queue'],timeline:[{type:'user',text:display}],results:[],queue:[]};
      if(demo)data.tasks.unshift(row);
      else{
        pc.rows=pc.rows.filter(t=>t.rawId!==reply.id);pc.rows.unshift(localRow(pc,row));
        pc.info.version='';
      }
      selected=scoped(pc,reply.id);projectId='';chatSource='';checkedTask='';
    }else{
      $('#message').value='';
      if(page==='chat')drawPics();
    }
    if(branch){page='chat';returnToChat=false}
    if(demo||branch||action==='queue'||page!=='chat')toast(reply.message);
    tab='ideas';pinnedTab=true;
    sending=false;closeSheet();render();window.scrollTo(0,0);
    const stream=$('#chatStream');if(stream)stream.scrollTop=stream.scrollHeight;
    if(!demo)await sync();
  }catch(e){
    if(e.blocked&&pick&&d?.branchModel)pendingChoice(true);
    else toast(e.message);
  }
  finally{sending=false;growInput();plan()}
}
window.backOrbit=()=>{
  if(picker){closePicker();return true}
  if($('#zoom')){$('#zoom').remove();return true}
  if(recording){call('voiceCancel').catch(()=>{});return true}
  if(sending||mediaBusy)return true;
  if($('#addMenu')&&!$('#addMenu').hidden){hideMenu();return true}
  if(modal){closeSheet();return true;}
  if(returnToChat&&selected){returnToChat=false;page='chat';render();sync();return true}
  if(selected&&page==='chat'&&chatSource){page=chatSource;chatSource='';selected='';render();sync();return true}
  if(selected){selected='';render();window.scrollTo(0,resumeScroll);sync();return true}
  if(search&&page!=='connect'){search=false;query='';render();return true;}
  if(page!=='chat'){page=page==='home'?'chat':'home';render();window.scrollTo(0,0);return true;}
  return false;
};
window.pauseOrbit=value=>{
  paused=value;
  if(paused){tailAttempted=false;clearTimeout(timer);timer=null;checkedTask='';refreshSuggestion()}
  else if(demo)refreshSuggestion();
  else {
    // A resume can race a request that started before the latest prediction.
    for(const pc of computers.values())if(pc.busy)pc.repeat=true;
    sync();
    const token=epoch;
    call('cachedDevices').then(result=>{
      if(paused||epoch!==token)return;
      let changed=false;
      for(const device of result.devices||[]){
        const pc=computers.get(device.key),disk=device.cached;
        if(!pc||!disk?.background||!Array.isArray(disk.tasks)||disk.time<=pc.last)continue;
        const rows=disk.tasks.map(t=>{
          const row=localRow(pc,t),old=pc.rows.find(r=>r.id===row.id);
          if(old?.detail)row.detail={...old.detail,cached:true,actions:[]};
          return row;
        });
        if(selected&&owner()===pc)checkedTask='';
        pc.rows=rows;pc.info.usage=disk.usage;pc.last=disk.time;pc.offline=true;
        changed=true;
      }
      if(changed&&!modal&&!sending&&!mediaBusy&&!picker)render();
    }).catch(()=>{});
  }
};
document.addEventListener('visibilitychange',()=>window.pauseOrbit(document.hidden));
window.addEventListener('online',()=>{if(!paused)sync()});
document.addEventListener('input',e=>{
  if(e.target.id==='q'){query=e.target.value;folded.clear();$('#list').innerHTML=list();}
  if(e.target.id==='message'){if(!e.target.value)accepted.delete(selected);drafts.set(selected,e.target.value);growInput()}
});
document.addEventListener('paste',e=>{
  if(e.target.id!=='message')return;
  const files=[...(e.clipboardData?.files||[])].filter(f=>f.type.startsWith('image/'));
  if(files.length){e.preventDefault();importFiles(files)}
});
let queueConfirm=null;
function askRunQueue(){
  const t=current();if(!t?.detail)return;queueConfirm={id:selected,revision:t.detail.revision};
  sheet('启动已有队列','<p>按原顺序启动已有排队消息，不复制或重发。若桌面占用，将等待释放；不会关闭桌面任务。</p><button class="primary" data-act="confirmQueue">确认启动调度</button>');
}
async function runQueue(b){
  const t=current(),d=t?.detail,pc=owner();if(!t||!d||!pc?.online)return toast('请连接来源电脑');
  if(queueConfirm?.id!==selected||queueConfirm?.revision!==d.revision)return toast('任务已变化，请重新确认');
  queueConfirm=null;closeSheet();
  b.disabled=true;try{const r=await remote(pc,'queue/run',{id:t.rawId||t.id,revision:d.revision});toast(r.message);await sync();}catch(e){toast(e.message)}finally{b.disabled=false}
}
document.addEventListener('click',e=>{
  if(!e.target.closest('#addMenu,[data-act="attach"]'))hideMenu();
  if(mediaBusy&&!e.target.closest('[data-act="voiceCancel"],[data-act="voiceStop"]'))return;
  if(picker){
    if(e.target.id==='modelLayer')return closePicker();
    const b=e.target.closest('#modelLayer button');
    if(!b)return;
    if(b.dataset.act==='choosePref')return choosePref(b.dataset.id);
    const state=picker;
    closePicker();
    if(state.id!==selected||state.revision!==inference().revision)return;
    if(b.dataset.act==='discardPref'){modelDrafts.delete(selected);renderPrefs();growInput()}
    if(b.dataset.act==='sendBranch'&&state.kind==='pending')return submit(true);
    return;
  }
  if(e.target.classList.contains('shade'))return closeSheet();
  const b=e.target.closest('button');if(!b||b.disabled||sending||connecting)return;
  const {act,id}=b.dataset;
  switch(act){
    case 'olderHistory':return loadOlder();
    case 'runQueue':return askRunQueue();
    case 'confirmQueue':return runQueue(b);
    case 'sendModes':
      modal='sendModes';return sheet('发送方式', (current()?.detail?.actions||[]).map(a=>'<button class="plain" data-act="setSendMode" data-id="'+a+'">'+modeNames[a]+'</button>').join('')+'<p class="help">默认排队，空闲且未被桌面占用时自动启动。接续和即时指引仍需明确选择；结果不明时不会自动重发。</p>');
    case 'setSendMode':
      if(!(current()?.detail?.actions||[]).includes(id))return;
      modeChoices.set(selected,id);closeSheet();renderPrefs();growInput();return;
    case 'boardToggle':boardMode=!boardMode;boardFilter='全部';render();return;
    case 'boardFilter':boardFilter=id;render();return;
    case 'boardEdit':{
      const t=data.tasks.find(x=>x.id===id);if(!t)return;
      modal='board';
      sheet(t.board?.title||t.title,'<div class="boardEdit"><p>'+esc(t.board?.note||t.summary)+'</p><p class="sub">以下设置仅保存在本机，不改变电脑任务。</p>'+[['track','加入跟进'],['later','稍后 3 天'],['done','标记完成'],['reset','恢复自动判断']].map(([action,label])=>'<button data-act="boardSave" data-id="'+esc(id)+'" data-choice="'+action+'">'+label+'</button>').join('')+'</div>');return;
    }
    case 'boardSave':{
      const choice=b.dataset.choice,key='board_'+id;
      if(choice==='reset')localStorage.removeItem(key);
      else localStorage.setItem(key,JSON.stringify(choice==='done'?{done:true}:choice==='later'?{until:Date.now()+259200000}:{track:true}));
      closeSheet();render();toast('已更新本机看板');return;
    }

    case 'back':return window.backOrbit();
    case 'acceptSuggestion':return acceptSuggestion();
    case 'chat':case 'home':case 'watching':case 'connect':case 'library':
      page=act;selected='';filter=0;query='';search=false;chatSource='';returnToChat=false;folded.clear();render();window.scrollTo(0,0);return sync();
    case 'talk':return talk(id||selected);
    case 'new':
      if(page==='chat'&&!selected){$('#message').focus();return}
      return talk();
    case 'progress':
      returnToChat=true;page='home';jumpList=[selected,...data.tasks.filter(x=>x.id!==selected).map(x=>x.id)];
      tab=defaultTab(current());pinnedTab=false;historyOpen=false;render();window.scrollTo(0,0);sync();return;
    case 'projects':
      modal='projects';
      return sheet('选择项目',`<div class="projectPicker">${[{id:'',name:'独立对话'},...projects()].map(p=>`<button data-act="project" data-id="${esc(p.id)}">${icon(p.id?'folder':'chat',19)}<span class="grow">${esc(p.name)}</span>${projectId===p.id?icon('check',19):''}</button>`).join('')}</div><p class="help">独立对话会使用新的工作目录。选中项目后，Codex 可以在项目主目录中工作。</p>`);
    case 'project':projectId=id;closeSheet();render();$('#message').focus();return;
    case 'models':case 'levels':return openPicker(act);
    case 'reloadModels':
      if(modal==='compose')closeSheet();
      return sync(true);
    case 'attach':$('#addMenu').hidden=!$('#addMenu').hidden;b.setAttribute('aria-expanded',!$('#addMenu').hidden);return;
    case 'camera':case 'gallery':case 'clipboard':case 'voice':return media(act);
    case 'voiceCancel':case 'voiceStop':return call(act).catch(err=>toast(err.message));
    case 'remove':pictures().splice(Number(id),1);drawPics();return;
    case 'zoom':return zoom(pictures()[Number(id)]);
    case 'viewFile':{
      const file=fileOf(id);
      if(!file||!owner()?.online)return toast('请连接来源电脑并刷新任务');
      return remote(owner(),'viewFile',{...file,id:current().rawId}).catch(e=>toast(e.message));
    }
    case 'sentPhoto':{
      const key=photoKey(b.dataset.source),thread=selected;
      if(recentPhotos.has(key))return zoom(recentPhotos.get(key));
      b.disabled=true;
      remote(owner(),'photo',{id:current().rawId,key:id}).then(r=>{
        if(thread!==selected||page!=='chat'||modal||$('#zoom'))return;
        retainPhoto(key,r.url);zoom(r.url);render();
      }).catch(e=>toast(e.message)).finally(()=>{b.disabled=false});
      return;
    }
    case 'unzoom':$('#zoom')?.remove();return;
    case 'dotSettings':return call('dotSettings',{}).catch(()=>toast('请在新版 Android 客户端设置'));
    case 'otaCheck':case 'otaDownload':case 'otaInstall':case 'otaCancel':return updateAction(act);
    case 'targets':modal='targets';return sheet('选择工作电脑',machinesList('setTarget')+'<p class="help">每台电脑单独保留草稿、项目和模型。已创建的对话始终由原电脑处理。</p>');
    case 'startOn':case 'setTarget':
      if(!computers.has(id))return;
      closeSheet();chooseComputer(id);selected='';page='chat';checkedTask='';scope='';render();window.scrollTo(0,0);return sync();
    case 'manage':return manageComputer(computers.get(id));
    case 'onlyPC':closeSheet();page='home';filter=0;search=false;query='';
    case 'scope':scope=id;folded.clear();render();window.scrollTo(0,0);return sync();
    case 'clearCache':{
      const pc=computers.get(id);
      if(!pc?.session)return toast('请先连接电脑');
      closeSheet();
      return remote(pc,'cacheClear',{session:pc.session}).then(r=>{
        if(r.ok===false)return toast('缓存已变化，请重试');
        for(const t of pc.rows)delete t.detail;
        pc.info.version='';pc.frames.clear();recentPhotos.clear();olderHistory.clear();fileThumbs.clear();
        toast('对话缓存已清除，保留任务索引和配对');
      }).catch(e=>toast(e.message));
    }
    case 'refresh':for(const [k,v] of fileThumbs)if(v==='failed')fileThumbs.delete(k);planCovers();return sync(true);
    case 'filter':filter=Number(id);folded.clear();render();window.scrollTo(0,0);return sync();
    case 'fold':{
      const top=b.getBoundingClientRect().top;
      if(folded.has(id))folded.delete(id);else folded.add(id);
      render();
      const row=Array.from(document.querySelectorAll('.group')).find(el=>el.dataset.id===id);
      if(row)window.scrollBy(0,row.getBoundingClientRect().top-top);
      return;
    }
    case 'foldAll':{
      const all=groups(),open=all.every(g=>folded.has(g.key));
      for(const g of all)open?folded.delete(g.key):folded.add(g.key);
      render();return;
    }
    case 'search':search=!search;query='';render();window.scrollTo(0,0);$('#q')?.focus();return;
    case 'open':case 'results':return talk(id);
    case 'phase':tab=id;pinnedTab=true;historyOpen=false;render();return;
    case 'prev':return showTask(jumpList[jumpList.indexOf(selected)-1],true);
    case 'next':return showTask(jumpList[jumpList.indexOf(selected)+1],true);
    case 'watch':{
      const key='watch_'+id;
      if(localStorage.getItem(key)){localStorage.removeItem(key);toast('已取消关注');}
      else {localStorage.setItem(key,'1');toast('已加入关注');}
      render();return;
    }
    case 'view':return view(current().detail.results[Number(id)]);
    case 'review':
      if(seen(preview))localStorage.removeItem(resultKey(preview.key));else localStorage.setItem(resultKey(preview.key),'1');
      closeSheet();render();toast('已更新手机上的核对标记');return;
    case 'compose':return compose();
    case 'quick':$('#message').value=($('#message').value+id).slice(0,12000);drafts.set(selected,$('#message').value);growInput();return;
    case 'send':return submit();
    case 'close':return closeSheet();
    case 'connectTail':return requestTail(true);
    case 'autoTail':{
      const enable=!autoTail();localStorage.setItem('autoTail',enable?'1':'0');
      tailHint='';render();if(enable)requestTail(true);return;
    }
    case 'slow':localStorage.setItem('slow',slow()?'no':'yes');clearTimeout(timer);timer=null;render();plan();return;
    case 'scan':return pair(true);
    case 'tail':manage=id;modal='tail';return sheet('Tailscale 连接','<p class="help">输入电脑的 Tailscale IPv4 地址。验证原配对证书后优先使用此地址，无法连接时仍可通过局域网同步。</p><input id="tailip" type="text" maxlength="15" placeholder="100.x.x.x" autocomplete="off" autocorrect="off" spellcheck="false"><button class="primary" data-act="verifyTail">验证并连接</button>');
    case 'verifyTail':{
      const address=$('#tailip').value.trim();
      connecting=true;b.disabled=true;b.textContent='正在验证…';
      remote(computers.get(manage),'tail',{address}).then(()=>{
        connecting=false;closeSheet();toast('已验证 Tailscale 连接');sync(true);
      }).catch(e=>{connecting=false;b.disabled=false;b.textContent='验证并连接';toast(e.message)});
      return;
    }
    case 'manual':modal='manual';return sheet('粘贴配对串','<p class="help">在电脑配对页展开“无法扫码”，只粘贴自己电脑上的完整配对串。</p><textarea id="code" rows="4" maxlength="200" placeholder="orbit1|…" autocomplete="off"></textarea><button class="primary" data-act="pair">连接电脑</button>');
    case 'pair':return pair(false);
    case 'forget':{
      const pc=computers.get(id);
      if(!pc)return;
      manage=id;modal='forget';
      return sheet('移除 '+nameOf(pc)+'？','<p class="intro">只清除这台电脑在手机上的配对、草稿和缓存。电脑上的 Codex 任务不会删除。请在该电脑的配对页解除绑定，使旧凭据失效。</p><button data-act="reset" class="primary">确认移除</button>');
    }
    case 'reset':{
      const pc=computers.get(manage);connecting=true;
      return remote(pc,'forget').then(()=>{
        connecting=false;closeSheet();dropComputer(pc);if(demo)page='chat';render();plan();
      }).catch(e=>{connecting=false;toast(e.message)});
    }
  }
});
(async()=>{
  if(native){
    try{
      const state=await call('state');
      installedVersion=state.installedVersion||installedVersion;
      offlineSpeech=!!state.offlineSpeech;
      if(state.paired){
        for(const device of state.devices||[state])addComputer(device);
        const saved=localStorage.getItem('orbit-target');
        chooseComputer(computers.has(saved)?saved:computers.has('primary')?'primary':computers.keys().next().value);
        demo=false;render();sync();return;
      }
    }catch(e){toast(e.message);}
  }
  data=samples();render();
})();
})();
