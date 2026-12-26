import {$,$$,esc,icon,btn,ib,toast,dialog,close,select,bar,marks,nameOf} from './kit.js'
import {footer,input,num,choose,field,toggle,row,grid,opt,note,titles,fields,idList,get,checked,number,ensure,pages,dlWords,pickBook,selected,tagItems,daysFrom,ask} from './forms.js'
import {state as s,api,refresh,preferences,prefs} from './client.js'
import {shell,empty} from './views.js'
import {playSample} from './media.js'

let entries=[],results=[],chosen=new Set(),page=0,filter={},bundle,lastPage,screening,screenIds,batch,editing,freeType='free'
const pageSize=40
const states={all:'全部单词',fresh:'待学',started:'学习中',learned:'已学',due:'到期',starred:'我的收藏',repeated:'反复忘记',mastered:'已掌握',snooze:'暂时搁置'}
const filters=['all','starred','repeated','mastered','snooze']
const blank=()=>({query:'',state:'all',category:'',tags:[],every:false,forgot:false,starred:false})
const isDue=e=>!e.mastered&&e.snooze<=s.h.day&&e.due&&e.due<=s.h.day
function condition(e,k){
 switch(k){
  case 'fresh':return !e.mastered&&!e.learned&&!e.progress
  case 'started':return !e.mastered&&!e.learned&&e.progress
  case 'learned':return !!e.learned
  case 'due':return isDue(e)
  case 'snooze':return e.snooze>s.h.day
  case 'all':return true
  default:return !!e[k]
 }
}
function filtered(f){
 const q=f.query.trim().toLowerCase()
 return entries.filter(e=>(!q||(e.word+' '+e.meaning+' '+e.category+' '+e.tags.join(' ')).toLowerCase().includes(q))&&condition(e,f.state)&&(!f.category||f.category===e.category)&&(!f.forgot||e.forgot_days>0)&&(!f.starred||e.starred)&&(!f.tags.length||f.tags[f.every?'every':'some'](t=>e.tags.includes(t))))
}
const bookBy=id=>s.h.books.find(b=>b.id===+id)
const badge=(v,c='')=>'<span class="badge '+c+'">'+esc(v)+'</span>'
function stateOf(e){
 if(e.mastered)return badge('已掌握','mint')
 if(e.snooze>s.h.day)return badge('搁置中')
 if(isDue(e))return badge('到期','amber')
 if(e.learned)return badge('已学','mint')
 if(e.progress)return badge('学习中 '+e.progress,'mint')
 return badge('待学')
}
export async function loadWords(reset){
 if(reset){page=0;chosen.clear();filter=blank()}
 entries=s.book?(await api('entries',{book:s.book})).rows:[]
 results=filtered(filter.query!==undefined?filter:blank())
}
export function books(){
 function item(b){
  const active=b.id===s.book
  return `<article class="shelf-card card ${active?'current':''}">
  <div class="between"><span class="cover c${b.color}">${icon('wave',29)}</span>
  <div class="row">${active?badge('当前词书','mint'):''}${ib('bookMenu','词书操作','more',b.id)}</div></div>
  <button class="shelf-name" data-a="${b.archived?'bookMenu':'openVocab'}" data-v="${b.id}">${esc(b.name)}</button>
  <div class="between"><small>${b.covered} / ${b.total} 词已学</small><small>${b.total?Math.round(b.covered*100/b.total):0}%</small></div>${bar(b.covered,b.total)}
  <div class="between book-actions">${b.archived?btn('archive','恢复词书','repeat','quiet',b.id):btn('screenWords','预筛熟词','known','quiet',b.id)+btn(active?'openVocab':'activate',active?'管理单词':'使用这本','','secondary',b.id)}</div>
  </article>`
 }
 const archived=s.h.books.filter(b=>b.archived)
 return shell(`<section class="books-grid">${idList().map(item).join('')}
 <button class="add-shelf" data-a="addBook">${icon('plus',26)}<b>添加词书</b><small>Word、粘贴或手动建书</small></button></section>
 ${archived.length?'<div class="section-head"><h2>已归档</h2></div><section class="books-grid">'+archived.map(item).join('')+'</section>':''}`,btn('addBook','添加词书','plus','primary'))
}
function menu(b){
 const option=(a,t,tip,ic)=>opt(a,t,tip,ic,b.id)
 dialog(b.name,(b.archived?'':option('append','追加单词','从文件或剪贴板导入','upload')+option('bookPlan','学习计划','每日任务和跟读次数','tune')+option('rename','修改名称','','edit'))+
 option('export','导出 TSV','仅包含词书内容，不含进度','download')+option('batches','导入批次','查看近期批次或移出导入的词条','clock')+
 option('archive',b.archived?'恢复词书':'归档词书',b.archived?'恢复到词书列表':'暂停安排任务，保留记录','folder')+
 option('resetBook','重置学习进度','保留词条、标签和收藏','repeat')+option('deleteBook','删除词书','删除前会再确认并备份','close'))
}
function line(e){
 return `<div class="entry" data-id="${e.id}">
 <input type="checkbox" data-check="${e.id}" aria-label="选择 ${esc(e.word)}" ${chosen.has(e.id)?'checked':''}>
 <button data-a="detail" data-v="${e.id}" class="entry-word"><b>${esc(e.word)}</b><small>${esc(e.ipa)}</small></button>
 <button data-a="detail" data-v="${e.id}" class="entry-zh"><div>${esc(e.pos)} ${esc(e.meaning)}</div><small>${esc([e.category,...e.tags].filter(Boolean).join(' · '))}</small></button>
 ${stateOf(e)}
 <div class="row mini">${ib('playEntry','听发音','speaker',e.id)}${ib('fav',e.starred?'取消收藏':'收藏','star',e.id,e.starred?'gold':'')}${ib('detail','单词详情','right',e.id)}</div>
 </div>`
}
function list(){
 results=filtered(filter)
 page=Math.max(0,Math.min(page,Math.ceil(results.length/pageSize)-1))
 return `<div class="between table-head"><button class="quiet" data-a="allPage">${icon('check',16)}本页全选</button>
 <span>${chosen.size?'已选 '+chosen.size+' 词':'共 '+results.length+' 词'}</span>
 ${chosen.size?btn('allFilter','全选筛选结果','','link')+btn('clearChosen','取消','','quiet')+btn('batch','批量操作','layers','secondary'):btn('practiceFilter','练习筛选结果','play','link')}</div>
 ${results.length?results.slice(page*pageSize,(page+1)*pageSize).map(line).join(''):empty(entries.length?'没有符合条件的单词':'这本词书还没有单词',entries.length?'试试其他筛选条件。':'可以自己填写，或导入一张单词表。',entries.length?btn('clearFilter','清除筛选','','secondary'):btn('append','导入单词','upload','primary',s.book))}
 ${pages(page,results.length,pageSize,'pageWords')}`
}
function redraw(){
 if(!$('#wordList'))return
 $('#wordList').innerHTML=list()
}
export function vocab(){
 if(!s.book)return shell(empty('请选择词书','在词书中管理、查找或收藏单词。',btn('nav','我的词书','book','primary','books')))
 const names=[...new Set([...filters,filter.state])]
 return shell(`<div class="between toolbar"><div class="search">${icon('search',18)}${input('search',filter.query,'placeholder="搜索英文、中文或标签" autocomplete="off"')}</div>
 <div class="row">${btn('append','导入','upload','secondary',s.book)}${btn('addEntry','添加单词','plus','primary')}</div></div>
 <div class="between flex-wrap sub"><div class="tabs">${names.map(k=>btn('filter',states[k],'',filter.state===k?'selected':'',k)).join('')}</div>${btn('advanced','筛选','tune','quiet')}</div>
 <div class="filter-hint">${[filter.category,...filter.tags,filter.forgot?'近七天忘过':'',filter.starred?'已收藏':''].filter(Boolean).map(t=>badge(t)).join('')}${filter.state==='repeated'?'<small>未掌握，且标为「易忘」或近七天有至少两天主动选择了忘记。</small>':''}</div>
 <section id="wordList" class="card table">${list()}</section>`,pickBook())
}
function filterFields(f){
 const categories=Object.fromEntries([...new Set(entries.map(x=>x.category).filter(Boolean))].map(t=>[t,t]))
 return grid(field('学习状态',choose('wordState',states,f.state)),field('分类',choose('category',{'':'全部分类',...categories},f.category)),
 field('标签',input('tagsQuery',f.tags.join('，'),'placeholder="多个标签用逗号分隔"')),
 field('标签关系',choose('rel',{'any':'符合任一','all':'全部符合'},f.every?'all':'any')))+
 row('只看收藏','',toggle('onlyStar',f.starred))+row('近七天忘过','按主动自评统计',toggle('onlyForgot',f.forgot))
}
function readFilter(){
 return {query:filter.query||'',state:get('wordState'),category:get('category'),tags:tagItems(get('tagsQuery')),every:get('rel')==='all',starred:checked('onlyStar'),forgot:checked('onlyForgot')}
}
function advanced(f=filter){
 const fs=prefs().filters
 dialog('组合筛选',filterFields(f)+field('保存为常用筛选（选填）',input('filterName','','maxlength="32"'))+
 (fs.length?'<div class="tabs wrap-tabs">'+fs.map((x,i)=>btn('loadFilter',esc(x.name),'','',i)).join('')+'</div>':''),
 btn('clearFilter','清除条件','','quiet')+btn('useFilter','应用筛选','','primary'))
}
export async function openFree(type='free',source=false){
 ensure(s.book,'请先选择一本词书。')
 if(!source)await loadWords(true)
 freeType=type
 const current=source?filter:blank()
 const resumable=s.h.resume.filter(x=>x.kind===type)
 const selectedCount=source&&chosen.size
 const options=type==='listen'?'':grid(field('练习方式',choose('free-method',{read:'跟读',recall:'回忆英文或释义'},'read')),
 field('跟读次数',choose('free-count',{1:'一次',2:'两次',3:'三次'},1)))+field('回忆方向',choose('free-dir',{en:'英文 → 中文',zh:'中文 → 英文',audio:'听英文 → 词义'},s.h.book.plan.direction))
 dialog(type==='listen'?'纯听模式':'自由练习',
  (resumable.length&&!source?opt('resumeFree','继续上次练习','上次学到 '+resumable[0].word,'play',resumable[0].id):'')+
  note('本次练习单独记录，不改变正式学习计划和复习日。')+
  (selectedCount?note('已选择 '+selectedCount+' 个单词'):filterFields(current))+
  grid(field('最多练习多少词',num('free-limit',Math.max(1,Math.min(500,selectedCount||filtered(current).length)),1,500)),
   field('顺序',choose('free-order',{normal:'词书顺序',random:'随机打乱'},'normal')))+options+
   '<div id="range-preview" class="muted"></div>',footer('startFree','开始练习','primary',selectedCount?'chosen':''))
 const sync=()=>{
  const n=selectedCount||filtered(readFilter()).length
  $('#range-preview').textContent='符合条件 '+n+' 词，本次最多 '+Math.max(0,Math.min(n,number('free-limit')||0))+' 词'
 }
 $('.dbody').oninput=sync;sync()
}
function laterForm(){
 return field('搁置期限',choose('delayTo',{1:'明天再学',3:'三天后再学',pick:'选择日期',forever:'无限期搁置'},1))+
 field('自选日期',input('delayDate',daysFrom(7),'min="'+daysFrom(1)+'"','date'),'搁置期间不再安排，已跟读次数会保留。')
}
export function laterDialog(a='laterApply'){
 dialog('暂时搁置',laterForm(),footer(a,'确认搁置'))
}
export function untilDate(){
 let x=get('delayTo')
 return x==='forever'?'9999-12-31':x==='pick'?get('delayDate'):daysFrom(Number(x))
}
function edit(e={}){
 editing=e
 dialog(e.id?'编辑词条':'添加单词',grid(...fields.map(k=>field(titles[k]+(['word','meaning'].includes(k)?' *':''),input('w-'+k,e[k]||''))))+
 (e.id?note('纠正拼写可以保留历史。不同含义建议另存为新义项。'):''),
 (e.id?btn('saveEntry','另存为新义','','quiet','new'):'')+footer('saveEntry',e.id?'保留进度并保存':'添加'),'wide')
}
export async function detail(id,offset=0){
 const {entry:e,counts:c,history}=await api('detail',{book:s.book,eid:+id,offset})
 const h=history.map(x=>`<div class="between hist ${x.active?'':'inactive'}"><small>${x.day}</small><span>${nameOf[x.kind]||'个人操作'}</span><b>${marks[x.op]||'变更'}${x.op==='read'?x.origin==='mic'?' · 语音':' · 手动':''}${x.active?'':' · 已撤销'}</b></div>`).join('')
 const status=e.mastered?'已掌握，不再安排':e.snooze>s.h.day?e.snooze==='9999-12-31'?'无限期搁置':'搁置至 '+e.snooze:e.due?'下次复习 '+e.due+' · '+(e.guard?'遗忘保护中':e.reviewed?'上次复习 '+e.reviewed:'初学于 '+e.learned):'尚未完成初学'
 const controls=[btn('fav',e.starred?'取消收藏':'收藏','star','secondary',e.id),
 btn('trickyEntry',e.tags.includes('易忘')?'取消易忘':'标为易忘','repeat','secondary',e.id),btn('single',e.mastered?'恢复学习':'已掌握','known','secondary',(e.mastered?'restore':'master')+'/'+e.id),
 !e.mastered?btn('single',e.snooze>s.h.day?'解除搁置':'搁置','clock','secondary',(e.snooze>s.h.day?'wake':'later')+'/'+e.id):'']
 dialog('单词详情',`<div class="detail">
 <h2>${esc(e.word)} ${ib('playEntry','听发音','speaker',e.id,'sound')}</h2><p>${esc(e.ipa)}</p>
 <h3>${esc(e.pos)} ${esc(e.meaning)}</h3><p>${esc(e.example)}<br>${esc(e.translation)}</p>
 <div class="row flex-wrap">${controls.join('')}</div>${note(status)}
 <div class="detail-data">${[['跟读次数',c.reads],['主动遗忘',c.forgot],['跟读阶段',e.read],['回忆阶段',e.recall]].map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>
 <p>最近正式自评　${marks[e.last]||'尚未自评'}</p>
 ${field('标签',input('tagsEdit',e.tags.join('，'),'placeholder="例如，易忘，采购"'))}
 <h3>学习历史</h3>${h||note('暂时没有记录。')}${pages(Math.floor(offset/100),c.n,100,'moreHistory')}
 </div>`,btn('hideEntry','移出词书','','quiet',e.id)+btn('editEntry','编辑词条','edit','secondary',e.id)+btn('saveTags','保存标签','','primary',e.id))
 $('#modal').dataset.eid=e.id
}
async function marked(ids,op,args,ctx,keep=false){
 const r=await api('mark',{book:s.book,ids,op,...args})
 lastPage=s.view;bundle=r.bundle
 chosen.clear()
 if(!keep)close()
 await refresh();await ctx.repaintPage()
 if(keep)await detail(ids[0])
 else toast('已更新 '+r.count+' 个词条',r.count?'undoBatch':'')
}
function drawScreen(){
 const f=screening,i=f.i,x=entries.find(e=>e.id===screenIds[i])
 const flags=Object.entries(f.marks),known=flags.filter(([,v])=>v==='master')
 let content=x?`<div class="between"><small>第 ${i+1} / ${screenIds.length} 词</small>${btn('screenFinish','结束筛选','','link')}</div>
 ${bar(i,screenIds.length)}<div class="screenWord"><h2>${esc(x.word)}</h2><small>${esc(x.category)}</small>
 <details><summary>查看提示</summary>${esc(x.meaning)}</details></div>
 <div class="row screenBtns">${[['keep','不认识'],['unsure','不确定'],['master','已掌握']].map(([k,v])=>btn('screenPick',v,'','secondary'+selected(f.marks[x.id]===k),k)).join('')}</div>`:
 note('将移出常规队列 '+known.length+' 个熟词，增加「不确定」标签 '+flags.filter(([,v])=>v==='unsure').length+' 个，不增加跟读次数。')+
 '<p>'+esc(known.slice(0,8).map(([id])=>entries.find(y=>y.id==id)?.word).join('、'))+'</p>'
 dialog('预筛熟词',content,(i?btn('screenPrev','上一个','left','quiet'):'')+btn('close','稍后继续','','quiet')+(x?btn('screenPick','跳过','','secondary','skip'):btn('screenCommit','确认应用','','primary')))
}
export const libraryActions='switch selectBook activate openVocab bookMenu export rename renamed archive resetBook deleteBook confirmBook bookPlan screenWords screenPick screenPrev screenFinish screenCommit batches undoImport confirmImportUndo filter advanced loadFilter clearFilter useFilter pageWords allFilter clearChosen allPage practiceFilter playEntry detail moreHistory fav trickyEntry editEntry addEntry saveEntry single hideEntry dropEntry saveTags batch batchGo batchConfirm undoBatch free listen resumeFree startFree'.split(' ')
export async function libraryAction(a,val,ctx){
 const b=bookBy(val),eid=+val
 switch(a){
 case 'switch':
   return dialog('切换词书',idList().map(b=>opt('selectBook',b.name,b.covered+' / '+b.total+' 词已学',b.id===s.book?'check':'book',b.id)).join(''),btn('addBook','添加词书','plus','secondary'))
 case 'selectBook':case 'activate':case 'openVocab':case 'bookPlan':
   await preferences({active:eid})
   await ctx.nav(a==='openVocab'?'vocab':a==='selectBook'?s.view:'home',eid)
   if(a==='bookPlan')ctx.run('plan')
   return
 case 'bookMenu':return menu(b)
 case 'rename':return dialog('修改词书名称',field('词书名称',input('newName',b.name,'maxlength="64"')),footer('renamed','保存','primary',eid))
 case 'renamed':case 'archive':
   await api('book',{op:a==='renamed'?'rename':b.archived?'restore':'archive',book:eid,name:get('newName')})
   return ctx.nav('books')
 case 'resetBook':case 'deleteBook':{
   let title=a==='resetBook'?'重置学习记录':'删除整本词书'
   return dialog(title,note('操作前自动备份。'+(a==='resetBook'?'仅清除这本书的学习记录，保留单词、标签、收藏和计划。':'同时删除本书的单词和学习记录。'))+field('请输入完整书名「'+b.name+'」',input('confirmBook')),footer('confirmBook',title,'primary danger',a+'/'+eid))
 }
 case 'confirmBook':{
   const [act,id]=val.split('/')
   await api('book',{op:act==='resetBook'?'reset':'delete',book:+id,name:get('confirmBook')})
   return ctx.nav('books')
 }
 case 'batches':{
   const batches=(await api('batches',{book:eid})).rows
   return dialog('导入批次',batches.length?batches.map(x=>opt('undoImport',x.day+' · '+x.count+' 词','移出这个批次，保留已有历史','undo',eid+'/'+x.id)).join(''):note('没有仍在词书中的导入批次。'))
 }
 case 'undoImport':return ask('移出导入批次','将隐藏这一批次仍在词书中的词，学习历史会保留。','confirmImportUndo',val,'移出')
 case 'confirmImportUndo':{
  let [k,z]=val.split('/');await api('book',{book:+k,op:'undoImport',batch:z});await ctx.nav('books');toast('已移出这个批次');return
 }
 case 'export':{const r=await api('entries',{book:eid});dlWords(r.rows,b.name);close();return}
 case 'screenWords':{
  await preferences({active:eid});await ctx.nav('books',eid);await loadWords(true)
  screening=await api('screenState',{book:eid})
  screenIds=entries.filter(x=>!x.mastered).map(x=>x.id)
  ensure(screenIds.length,'暂无需要预筛的词。')
  screening.i=Math.min(screening.i,screenIds.length)
  return drawScreen()
 }
 case 'screenPrev':case 'screenFinish':case 'screenPick':
  if(a==='screenPick'){if(val!=='skip')screening.marks[screenIds[screening.i]]=val;screening.i++}
  else if(a==='screenPrev')screening.i=Math.max(0,screening.i-1)
  else{screening.before=screening.i;screening.i=screenIds.length}
  await api('screen',{book:s.book,body:screening});drawScreen();return
 case 'screenCommit':{
  const r=await api('screen',{book:s.book,body:screening,finish:true})
  bundle=r.bundle;await ctx.nav('books');toast('已确认 '+r.count+' 个熟词','undoBatch');return
 }
 case 'free':case 'listen':return openFree(a)
 case 'practiceFilter':return openFree('free',true)
 case 'resumeFree':return ctx.enter({book:s.book,kind:freeType,gid:val})
 case 'startFree':{
  let ids=val==='chosen'?[...chosen]:filtered(readFilter()).map(e=>e.id)
  const limit=number('free-limit')
  ensure(limit>=1&&limit<=500&&Number.isInteger(limit),'练习数量应为 1—500。')
  ensure(ids.length,'没有符合条件的词。')
  if(get('free-order')==='random')for(let i=ids.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]]}
  return ctx.enter({book:s.book,kind:freeType,ids:ids.slice(0,limit),method:get('free-method')||'listen',goal:Number(get('free-count'))||1,direction:get('free-dir')||'en'})
 }
 case 'filter':case 'clearFilter':case 'useFilter':
  if(a==='useFilter'){
   filter=readFilter()
   const name=get('filterName')
   if(name)await preferences({filters:[{name,filter},...prefs().filters.filter(f=>f.name!==name)].slice(0,16)})
  }else filter={...blank(),state:val||'all'}
  close();chosen.clear();page=0;ctx.render();return
 case 'loadFilter':return advanced(prefs().filters[eid].filter)
 case 'advanced':return advanced()
 case 'pageWords':page=eid;redraw();$('.page').scrollTop=0;return
 case 'allFilter':chosen=new Set(results.map(e=>e.id));return redraw()
 case 'allPage':{
   const ids=results.slice(page*pageSize,(page+1)*pageSize).map(x=>x.id)
   const all=ids.every(i=>chosen.has(i));for(const id of ids)all?chosen.delete(id):chosen.add(id)
   return redraw()
 }
 case 'clearChosen':chosen.clear();return redraw()
 case 'detail':return detail(eid)
 case 'moreHistory':return detail(+$('#modal').dataset.eid,eid*100)
 case 'playEntry':return playSample((await api('detail',{book:s.book,eid})).entry)
 case 'trickyEntry':{
  const tags=tagItems(get('tagsEdit'))
  const next=tags.includes('易忘')?tags.filter(x=>x!=='易忘'):[...tags,'易忘']
  return marked([eid],'tags',{tags:next},ctx,true)
 }
 case 'fav':return marked([eid],'toggle',{},ctx,$('#modal').open)
 case 'saveTags':return marked([eid],'tags',{tags:tagItems(get('tagsEdit'))},ctx)
 case 'hideEntry':return ask('移出单词','此词将退出当前词书和练习，已有历史保留。','dropEntry',val,'移出')
 case 'dropEntry':return marked([eid],'hide',{},ctx)
 case 'addEntry':return edit()
 case 'editEntry':return edit((await api('detail',{book:s.book,eid})).entry)
 case 'saveEntry':{
  const values=Object.fromEntries(fields.map(k=>[k,get('w-'+k)]))
  await api('edit',{row:values,book:s.book,eid:val==='new'?null:editing.id})
  close();await refresh();await ctx.repaintPage();toast('词条已保存');return
 }
 case 'undoBatch':{
  const r=await api('undo',{book:s.book,bundle})
  await refresh();await ctx.repaintPage();toast('已撤销 '+r.count+' 项改动');return
 }
 case 'single':{
  const [op,id]=val.split('/')
  if(op==='later'){batch={op,ids:[+id]};return laterDialog('batchConfirm')}
  return marked([+id],op,{},ctx)
 }
 case 'batch':
  batch={ids:[...chosen]}
  return dialog('批量操作 · '+batch.ids.length+' 词',field('操作',choose('bulkOp',{star:'加入收藏',unstar:'取消收藏',master:'标记已掌握',restore:'恢复已掌握的词',later:'暂时搁置',wake:'解除搁置',tag_add:'添加标签',tag_remove:'移除标签'},'star')),footer('batchGo','下一步'))
 case 'batchGo':
  batch.op=get('bulkOp')
  dialog('确认批量操作',note('将对选定的 '+batch.ids.length+' 个词执行「'+$('#bulkOp').selectedOptions[0].text+'」。'+(batch.op==='master'?'移出学习队列后不会自动补词。':''))+
    (batch.op.startsWith('tag')?field('标签',input('bulkTags','','placeholder="用逗号分隔"')):batch.op==='later'?laterForm():''),footer('batchConfirm','确认应用'))
  return
 case 'batchConfirm':{
  const opts=batch.op==='later'?{until:untilDate()}:batch.op.startsWith('tag')?{tags:tagItems(get('bulkTags'))}:{}
  if(opts.tags)ensure(opts.tags.length,'请填写标签。')
  return marked(batch.ids,batch.op,opts,ctx)
 }
 }
}
document.addEventListener('input',ev=>{
 if(ev.target.id!=='search')return
 filter.query=ev.target.value;page=0;chosen.clear();redraw()
})
document.addEventListener('change',ev=>{
 if(ev.target.dataset.check){
  let id=+ev.target.dataset.check;ev.target.checked?chosen.add(id):chosen.delete(id);redraw()
 }
})
