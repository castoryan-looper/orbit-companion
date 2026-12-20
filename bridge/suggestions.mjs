export const cleanSuggestion=value=>typeof value==='string'&&value.trim()&&value.length<=12000&&!value.includes('\0')?value.trim():'';

// This is an input preview, never a submission. Keep the text only in RAM.
// The source turn is authoritative even if a later notification arrives first.
export class Suggestions {
  rows=new Map();
  key(id,revision){return JSON.stringify([id,revision])}
  record(id,revision,text,source){
    if(typeof id!=='string'||typeof revision!=='string'||!id||!revision)return;
    const key=this.key(id,revision);
    const previous=this.rows.get(key);
    if(previous?.until>Date.now()&&previous.source==='desktop'&&source==='codex')return;
    this.rows.delete(key);
    if(cleanSuggestion(text)){
      this.rows.set(key,{source,revision,text:cleanSuggestion(text),until:Date.now()+24*3600000});
      if(this.rows.size>128)this.rows.delete(this.rows.keys().next().value);
    }
  }
  event(event){
    const {threadId,sourceTurnId,result}=event||{};
    if(result?.type==='failed')this.record(threadId,sourceTurnId,'','codex');
    if(result?.type==='completed')this.record(threadId,sourceTurnId,result.text,'codex');
  }
  view(id,detail){
    if(detail?.status!=='done'||!detail.revision||detail.queue.length||!detail.actions.length)return;
    const key=this.key(id,detail.revision);
    const row=this.rows.get(key);
    if(!row)return;
    if(row.until<Date.now()){this.rows.delete(key);return}
    return {source:row.source,revision:row.revision,text:row.text};
  }
  forget(id,revision){this.rows.delete(this.key(id,revision))}
  clear(){this.rows.clear()}
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Shared only on the authenticated loopback management page. No clipboard monitoring.
export async function suggestionPage(req,res,route,tasks,paired){
  const finish=(status,heading,body='')=>{
    res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
      'Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
    res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Orbit · 下一轮建议</title>
      <style>body{margin:9vh auto;padding:20px;max-width:560px;color:#222;font:16px/1.65 system-ui}h1{font-size:24px}p{color:#666}select,textarea,button{box-sizing:border-box;width:100%;font:inherit;border:1px solid #ddd;border-radius:14px;padding:12px;margin:6px 0 20px}button{background:#191c22;color:white;cursor:pointer}a{color:#315ac2;margin-right:18px}</style>
      <h1>${escape(heading)}</h1>${body}<a href="${route}">返回 Orbit 管理</a></html>`);
  };
  try{
    if(!paired())return finish(403,'请先配对手机');
    if(req.method==='POST'){
      if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return finish(400,'表单无效');
      let raw='';req.setEncoding('utf8');
      for await(const chunk of req){raw+=chunk;if(raw.length>155000)return finish(413,'内容过长')}
      const form=new URLSearchParams(raw),choice=JSON.parse(form.get('task')||'null');
      if(!Array.isArray(choice)||choice.length!==2||!cleanSuggestion(form.get('text')))return finish(400,'请选择任务并填写建议');
      await tasks.shareSuggestion(choice[0],choice[1],form.get('text'),paired);
      return finish(200,'建议已就绪，等待手机同步',`<p>打开对应任务即可查看。没有提交给 Codex。建议仅对这一轮有效，配套服务重启后失效。</p><a href="${route}/suggest">继续添加</a>`);
    }
    const rows=await tasks.suggestionChoices();
    if(!paired())return finish(403,'配对已解除');
    const options=rows.map(t=>`<option value="${escape(JSON.stringify([t.id,t.revision]))}">${escape(t.project)} · ${escape(t.title)} · ${escape(t.id.slice(-6))}</option>`).join('');
    return finish(200,'把桌面建议带到手机',`<p>在桌面对话框按 Tab 填入建议，复制文字后粘贴到这里。只传给已配对的手机，不会启动新一轮。可在复制后撤销桌面输入。</p>
      <form method="post" autocomplete="off"><label>已完成的任务<select required name="task"><option value="" selected disabled>选择与桌面对应的任务</option>${options}</select></label>
      <label>建议原文<textarea name="text" rows="5" required maxlength="12000"></textarea></label><button>仅传到手机</button></form>`);
  }catch{
    return finish(409,'未添加，请重新核对轮次和连接',`<a href="${route}/suggest">重新选择</a>`);
  }
}
