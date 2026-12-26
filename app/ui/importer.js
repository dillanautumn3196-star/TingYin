import {$,esc,icon,btn,ib,toast,dialog,close,select} from './kit.js'
import {footer,input,choose,field,toggle,row,grid,opt,note,titles,fields,idList,get,checked,ensure,file64,pages,dlWords} from './forms.js'
import {state as s,api,refresh} from './client.js'
const prompt=`请把我接下来提供的学习资料整理成可导入听音的英文词书。
只保留资料中出现的单词和完整短语，保留专业语境。不同义项分行，不扩展词表。
仅输出一个 TSV 纯文本代码块，第一行使用以下表头，列之间是实际制表符。
word	ipa	pos	meaning	example	translation	category
每行一个词义、七列、六个制表符。英文和中文释义是核心字段。音标、词性、例句、译文和分类可留空。缺失信息保留空列。无法确认的释义留空供我核对。字段内部不换行、不加制表符，不加序号和 Markdown 表格。
学习资料如下
`
let wizard=null
const pick=()=>wizard.sources[wizard.source]
function openImport(target=0){
 wizard={target,source:0,page:0,filter:'all',name:'',submitted:0}
 dialog(target?'向词书追加单词':'添加词书',
  opt('useFile','导入本地文件','Word · TXT · TSV · 听音词书 JSON','upload')+
  opt('paste','粘贴单词表','可直接从 Word 或 Excel 复制','text')+
  (!target?opt('builtin','使用内置词书','供应链、基础英语和日常英语 · 各 30 词','books')+opt('create','手动建书','先命名，再逐个添加单词','plus'):'')+
  opt('prompt','复制 AI 整理提示词','手动复制使用，听音不会代发资料','cards')+
  '<input id="file" type="file" hidden accept=".docx,.txt,.tsv,.json">')
 $('#file').onchange=async ev=>{
  const file=ev.target.files[0]
  if(!file)return
  try{await begin({name:file.name,data:await file64(file)})}catch(e){error(e.message)}
  ev.target.value=''
 }
}
function error(msg){
 if(!$('#modal').open)return
 let v=$('.dialog-error')
 if(!v){v=document.createElement('p');v.className='dialog-error';$('.dbody').prepend(v)}
 v.textContent=msg;v.scrollIntoView({block:'nearest'})
}
async function begin(args){
 const ref=wizard
 const r=await api('parse',args)
 if(wizard!==ref||!$('#modal').open)return
 Object.assign(wizard,r,{source:0,name:r.name||'我的词书'})
 await remap()
}
function sourceRows(){
 const t=pick(),map=t.mapping
 return t.rows.map((r,i)=>{
  let v={}
  map.forEach((key,k)=>{if(key)v[key]=String(r[k]??'')})
  return v
 })
}
async function remap(){
 wizard.page=0;wizard.rows=sourceRows()
 wizard.autofill=pick().mapping.length===1
 await check()
}
const payload=()=>({book:wizard.target||null,name:wizard.target?'':wizard.name,rows:wizard.rows,autofill:wizard.autofill})
async function check(){
 const ref=wizard
 const result=await api('preview',payload())
 if(ref!==wizard||!$('#modal').open)return
 wizard.preview=result
 wizard.dirty=false;wizard.id=crypto.randomUUID()
 preview()
}
function dirty(){
 wizard.dirty=true
 const b=$('[data-a=commitImport]')
 if(b){b.disabled=true;b.title='修改后请先重新检查'}
}
function preview(){
 const w=wizard,t=pick(),r=w.preview.rows,count=status=>r.filter(x=>x.status===status).length
 const ok=count('ok'),bad=count('issue'),conf=count('conflict'),dup=count('duplicate')
 const rows=r.filter(x=>w.filter==='all'||w.filter===x.status)
 const n=20
 w.page=Math.max(0,Math.min(w.page,Math.ceil(rows.length/n)-1))
 const dest={'0':'新建词书',...Object.fromEntries(idList().map(b=>[b.id,'追加到「'+b.name+'」']))}
 let map=t.mapping.map((m,i)=>field(t.heads[i]||'第 '+(i+1)+' 列',`<select data-column="${i}">${select({'':'忽略',...titles},m)}</select>`)).join('')
 let table=rows.slice(w.page*n,(w.page+1)*n).map(({index:i,status,reason,...v})=>{
  const edit=k=>`<input class="cell" aria-label="第 ${i+1} 行${titles[k]}" data-row="${i}" data-field="${k}" value="${esc(v[k])}" placeholder="${titles[k]}">`
  return `<tr><td>${i+(t.header?2:1)}</td><td>${edit('word')}</td><td>${edit('meaning')}</td><td><span class="${status}">${esc(reason)}</span>${status==='conflict'?btn('acceptSense','保留新义','','link',i):''}</td><td>${ib('editRow','原始内容与更多字段','edit',i)}</td></tr>`
 }).join('')
 dialog('导入预览',
 (w.submitted?note('已导入 '+w.submitted+' 个词义。已保存的行会显示为重复，可继续修正问题行。'):'')+
 grid(field('导入位置',choose('targetBook',dest,w.target)),!w.target?field('词书名称',input('bookName',w.name,'maxlength="64"')):note('仅追加新词义，不覆盖已有学习进度。'))+
 (w.sources.length>1?field('文档内容',choose('sourceTable',Object.fromEntries(w.sources.map((x,i)=>[i,x.name+' · '+x.rows.length+' 行'])),w.source)):'')+
 `<details class="mapping"><summary>列对应关系 · ${t.mapping.map(k=>titles[k]||'忽略').join(' / ')}</summary><div class="grid">${map}</div>${row('用本地词库补全','仅限指向明确的内置词条',toggle('autofill',w.autofill))}${btn('map','应用列设置','','secondary')}</details>
 <div class="tabs import-tabs">${Object.entries({all:'全部 '+r.length,ok:'可用 '+ok,duplicate:'重复 '+dup,conflict:'多义 '+conf,issue:'问题 '+bad}).map(([k,v])=>btn('rows',v,'',w.filter===k?'selected':'',k)).join('')}</div>
 <div class="scroll"><table class="import"><thead><tr><th>行</th><th>英文</th><th>中文释义</th><th>检查结果</th><th></th></tr></thead>
 <tbody>${table}</tbody></table></div>${pages(w.page,rows.length,n,'rowsPage')}
 ${rows.length?'':note('此分类没有数据。')}`,
 (bad+conf?btn('saveIssues','保存问题行','download','quiet'):'')+btn('close',w.submitted?'完成':'取消','','quiet')+
 btn('checkImport','重新检查','','secondary')+
 btn('commitImport',(bad+conf?'仅导入可用项':'确认导入')+' · '+ok,'','primary','',!ok||w.dirty?'disabled':''),
 'wide import-modal')
 const name=$('#bookName')
 if(name)name.oninput=()=>{w.name=name.value}
 $('#targetBook').onchange=()=>{w.target=Number(get('targetBook'));check().catch(e=>error(e.message))}
 if($('#sourceTable'))$('#sourceTable').onchange=()=>{w.source=Number(get('sourceTable'));remap().catch(e=>error(e.message))}
 for(const i of document.querySelectorAll('[data-field]')){
  i.oninput=()=>{w.rows[i.dataset.row][i.dataset.field]=i.value;w.rows[i.dataset.row].accept=false;dirty()}
 }
 for(const i of document.querySelectorAll('[data-column],#autofill'))i.onchange=dirty
}
function rowEditor(i){
 const t=pick()
 const target=wizard.preview.rows[i]
 const original=t.rows[i].join(' · ')
 const body=note('原始内容　'+original)+grid(...fields.map(k=>field(titles[k],input('imp-'+k,wizard.rows[i][k]??target[k]))))
 dialog('检查第 '+(i+(t.header?2:1))+' 行',body,btn('goPreview','返回','','quiet')+btn('rowDone','应用并检查','','primary',i),'wide')
}
export const imports=['addBook','append','useFile','paste','parseText','prompt','copyPrompt','builtin','addBuilt','create','created','commitImport','checkImport','acceptSense','editRow','rowDone','goPreview','rows','rowsPage','map','saveIssues']
export async function handleImport(a,val,ctx){
 const w=wizard
 switch(a){
 case 'addBook':return openImport()
 case 'append':return openImport(+val)
 case 'useFile':$('#file').click();return
 case 'paste':return dialog('粘贴单词表',note('支持两列英汉对照、七列 TSV 或一行一个英文词。短语内部保留空格。')+'<textarea id="inputText" spellcheck="false" rows="10" placeholder="cargo&#9;货物&#10;lead time&#9;提前期"></textarea>',footer('parseText','预览'))
 case 'parseText':return begin({text:$('#inputText').value})
 case 'prompt':return dialog('AI 整理提示词',note('只复制下方文字。词书和学习记录不会上传。')+'<textarea id="promptText" rows="11" readonly>'+esc(prompt)+'</textarea>',footer('copyPrompt','复制提示词'))
 case 'copyPrompt':
  try{await navigator.clipboard.writeText(prompt)}catch{$('#promptText').select();ensure(document.execCommand('copy'),'请按 Ctrl + C 复制。')}
  close();toast('提示词已复制');return
 case 'builtin':return dialog('选择内置词书',opt('addBuilt','供应链英语','30 词 · 采购、仓储与运输','book','supply')+opt('addBuilt','基础英语','30 词 · 校园与学习','book','basic')+opt('addBuilt','日常英语','30 词 · 餐饮、出行与生活','book','daily'))
 case 'addBuilt':return begin({built:val})
 case 'create':return dialog('手动建书',field('词书名称',input('newName','','maxlength="64" autofocus placeholder="例如，专业英语"')),footer('created','新建词书'))
 case 'created':{
  let r=await api('book',{op:'create',name:get('newName')});await ctx.nav('vocab',r.book);return
 }
 case 'rows':w.filter=val;w.page=0;return preview()
 case 'rowsPage':w.page=+val;return preview()
 case 'map':{
  const map=[...document.querySelectorAll('[data-column]')].map(v=>v.value),used=map.filter(Boolean)
  ensure(used.includes('word')&&new Set(used).size===used.length,'请选择英文列，每个字段只能对应一列。')
  pick().mapping=map;w.rows=sourceRows();w.autofill=checked('autofill');return check()
 }
 case 'acceptSense':w.rows[val].accept=true;return check()
 case 'editRow':return rowEditor(+val)
 case 'goPreview':return preview()
 case 'rowDone':w.rows[val]=Object.fromEntries(fields.map(k=>[k,get('imp-'+k)]));return check()
 case 'checkImport':return check()
 case 'saveIssues':return dlWords(w.preview.rows.filter(x=>['conflict','issue'].includes(x.status)),'待修正单词')
 case 'commitImport':{
  ensure(!w.dirty,'请重新检查修改。')
  ensure(w.target||w.name.trim(),'请输入词书名称。')
  const before=w.preview.rows.map(x=>x.status).join('|')
  const v=await api('preview',payload())
  ensure(v.rows.map(x=>x.status).join('|')===before,'词书内容已变化，请重新检查。')
  const r=await api('commit',{ticket:v.ticket,...payload()},w.id)
  w.submitted+=r.count;w.target=r.book
  if(v.rows.some(x=>['issue','conflict'].includes(x.status))){
    await refresh(r.book);await ctx.repaintPage();w.filter='all';return check()
  }
  close();await ctx.nav('books',r.book);toast('已导入 '+r.count+' 个词义');return
 }
 }
}
