/* Render only known tokens. Never insert Markdown HTML, URLs or attributes as markup. */
(()=>{
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const inline=s=>escape(s).replace(/&amp;(amp|lt|gt|quot|#39);/g,'&$1;');
  function tokens(list,depth=0){
    if(depth>40)throw Error('deep Markdown');
    const sub=xs=>tokens(xs,depth+1);
    return list.map(t=>{
      const body=()=>t.tokens?sub(t.tokens):inline(t.text);
      switch(t.type){
        case 'space':return '';
        case 'br':return '<br>';
        case 'hr':return '<hr>';
        case 'heading':return '<h'+t.depth+'>'+body()+'</h'+t.depth+'>';
        case 'paragraph':return '<p>'+body()+'</p>';
        case 'strong':case 'em':case 'del':case 'blockquote':
          return '<'+t.type+'>'+body()+'</'+t.type+'>';
        case 'code':return '<pre><code>'+escape(t.text)+'</code></pre>';
        case 'codespan':return '<code>'+escape(t.text)+'</code>';
        case 'list':{
          const tag=t.ordered?'ol':'ul';
          return '<'+tag+(t.ordered?' start="'+Number(t.start)+'"':'')+'>'+sub(t.items)+'</'+tag+'>';
        }
        case 'list_item':return '<li>'+body()+'</li>';
        case 'checkbox':return t.checked?'☑ ':'☐ ';
        case 'table':{
          const row=(cells,tag)=>'<tr>'+cells.map((c,i)=>'<'+tag+' class="md-'+(['left','right','center'].includes(t.align[i])?t.align[i]:'left')+'">'+sub(c.tokens)+'</'+tag+'>').join('')+'</tr>';
          return '<div class="mdScroll"><table><thead>'+row(t.header,'th')+'</thead><tbody>'+t.rows.map(r=>row(r,'td')).join('')+'</tbody></table></div>';
        }
        case 'image':case 'link':{
          const label=body()||escape(t.href);
          if(!/^https?:\/\//i.test(t.href))return '<span class="mdLink">'+label+'</span>';
          return '<a class="mdLink" href="'+escape(t.href)+'" rel="noreferrer noopener">'+label+'</a>';
        }
        case 'text':return body();
        case 'escape':return escape(t.text);
        default:return escape(t.raw);
      }
    }).join('');
  }
  window.orbitMarkdown=value=>{
    const text=String(value??'');
    try{return '<div class="md">'+tokens(marked.lexer(text,{gfm:true,breaks:true}))+'</div>'}
    catch{return '<div class="mdPlain">'+escape(text)+'</div>'}
  };
})();
