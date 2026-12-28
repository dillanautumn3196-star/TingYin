import {state as s, prefs, word, current,task} from './client.js'
import {esc,bar,icon,ib,btn,nameOf,modeOf,pct} from './kit.js'
import {shortcut} from './keys.js'
const pages={home:['home','今日学习'],books:['books','我的词书'],vocab:['cards','单词管理'],stats:['chart','学习统计'],settings:['settings','设置']}
export function theme(){
 let t=prefs().theme
 document.documentElement.dataset.theme=t==='auto'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):t
 document.documentElement.classList.toggle('still',!prefs().motion)
}
export const dark=()=>document.documentElement.dataset.theme==='dark'
const switchTheme=()=>ib('theme',dark()?'切换浅色':'切换深色',dark()?'sun':'moon')
export function shell(html,extra=''){
 const item=k=>btn('nav',pages[k][1],pages[k][0],'nav-item '+(s.view===k?'selected':''),k)
 const date=new Date(s.h.day+'T12:00:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})
 return `<div class="shell"><aside>
 <div class="brand"><img src="/logo.svg" width="38"><b>听音</b></div>
 <nav>${Object.keys(pages).slice(0,4).map(item).join('')}</nav>
 <div class="bottom-nav">${item('settings')}<div class="offline">${icon('shield',16)}<span>仅本机存储</span></div></div>
 </aside><main class="page"><div class="wrap">
 <header class="top"><h1>${pages[s.view][1]}</h1><div class="row">${extra}${s.view==='home'?`<span class="date">${icon('calendar',17)}${date}</span>`:''}${switchTheme()}</div></header>
 ${html}</div></main></div>`
}
export function empty(title,body,cta=''){
 return `<div class="empty"><span class="tile">${icon('book',30)}</span><h2>${esc(title)}</h2><p>${esc(body)}</p>${cta}</div>`
}
const title=(ic,label,detail,a)=>`<button data-a="${a}" class="shortcut"><i>${icon(ic,23)}</i><div><b>${label}</b><small>${detail}</small></div>${icon('right',17)}</button>`
function taskCard(k){
 const info=s.h[k],p=s.h.book.plan,rev=k==='review',total=info.assigned-info.withdrawn
 let hint=rev?(p.enable?(s.h.due?'还有 '+s.h.due+' 个词到期':'暂无到期词'):'间隔复习已暂停'):('每词跟读 '+p.goal+' 次')
 if(info.master||info.later)hint='完成 '+info.complete+' · 已会 '+info.master+' · 延后 '+info.later
 const sub=info.open===0?(rev&&s.h.due||!rev&&s.h.fresh?'加练':'查看'):'开始'
 return `<button class="card task ${k}" data-a="task" data-v="${k}" aria-label="${sub}${nameOf[k]}">
 <div class="between"><div class="row"><span class="tile">${icon(rev?'repeat':'book',22)}</span><b>${nameOf[k]}</b></div>
 <span class="task-go">${icon('arrow',18)}</span></div>
 <div class="between end"><div class="num">${info.processed}<small> / ${total}</small></div><small>${hint}</small></div>
 ${bar(info.processed,total)}</button>`
}
export function home(){
 const h=s.h,b=h.book
 if(!b)return shell(`<section class="hero welcome">
  <canvas aria-hidden="true" id="seascape" width="1536" height="600"></canvas>
  <div class="hero-content"><span class="welcome-kicker">${icon('books',18)} 我的词书</span>
   <h2>${h.books.length?'选择下一本词书':'从自己的资料开始'}</h2>
   <p>${h.books.length?'可以导入新词书，也可以恢复已归档的词书。':'用提示词请 AI 整理单词和短语，回来粘贴就能预览。'}</p>
   <div class="row hero-actions">${btn('addBook',h.books.length?'导入词书':'导入第一本词书','upload','primary')}
    ${h.books.length?btn('nav','查看已归档','','ghost','books'):''}</div>
  </div></section>
  <div class="welcome-foot">${icon('shield',17)}<span>听音只在本机检查和保存词书。使用哪款 AI、提供哪些资料，都由你决定。</span></div>`)
 const resume=h.resume.find(x=>['new','review'].includes(x.kind)&&h[x.kind].open)
 const covered=h.books.find(x=>x.id===b.id).covered
 const next=resume?resume.kind:h.new.open?'new':h.review.open?'review':''
 const demo=h.prefs.first&&h.demo
 return shell(`<section class="hero">
 <canvas aria-hidden="true" id="seascape" width="1536" height="600"></canvas>
 <div class="hero-content">
 <button class="book-name" data-a="switch" title="切换词书">${icon('books',16)}当前词书 ${icon('down',15)}</button>
 <h2 title="${esc(b.name)}">${esc(b.name)}</h2>
 <div class="hero-meta">${resume?`<span>上次学到 <b>${esc(resume.word)}</b></span><i></i><span>${resume.state==='rest'?'还有词待补练':'已完成 '+resume.count+' / '+resume.goal+' 次'}</span>`:`<span>已学 ${covered} / ${h.total} 词</span><i></i><span>掌握 ${h.mastered} 词</span>`}</div>
 <div class="row hero-actions">${btn('start',(resume?'继续学习':next?'开始学习':'自由练习')+icon('arrow',18),'','primary',next)}
 ${demo?btn('demo','试学一词','head','ghost'):''}</div>
 </div></section>
 <div class="section-head"><h2>今日任务${h.estimate?`<small>预计剩余 ${h.estimate} 分钟</small>`:''}</h2>${btn('plan','学习计划','tune','quiet')}</div>
 <div class="two">${taskCard('new')}${taskCard('review')}</div>
 <div class="section-head"><h2>更多练习</h2></div>
 <div class="two shortcuts">${title('shuffle','自由练习','按范围挑选单词','free')}${title('head','纯听模式','连续播放单词和释义','listen')}</div>`)
}
function checkProgress(t,slot){
 const a=s.v.g.slots.filter(x=>x.e===slot.e&&x.state==='done'&&!x.prior).length
 return `<div class="dots" aria-label="已完成 ${a} / ${t.goal} 次">${Array.from({length:t.goal},(_,i)=>`<i class="${i<a?'done':i===a?'now':''}"></i>`).join('')}</div>`
}
export function study(){
 const {g,summary}=s.v,e=word(),t=task(),slot=current()
 const name=s.h.books.find(b=>b.id===g.book)?.name||''
 const count=Object.keys(g.tasks).length,processed=summary.completed+summary.master+summary.later
 const head=`<header class="study-head">
 <div class="row head-left">${ib('leave','返回','back')}<span>${esc(name)}</span><em>/</em>${(t?btn('mode',modeOf[t.method]+icon('down',15),'','quiet'):'')}</div>
 <div class="pos">${g.kind==='demo'?'试学一词':'本组 <b>'+processed+'</b> / '+count+' 词'}${bar(processed,count)}</div>
 <div class="row head-right">${g.current>=0?btn('mic','开启麦克风','micOff','mic'):''}${switchTheme()}${ib('screen','全屏 · F11',document.fullscreenElement?'collapse':'expand')}${ib('more','更多','more')}</div>
 </header>`
 if(!e)return `<main class="study">${head}${endScreen(g,summary,count)}</main>`
 const recall=t.method==='recall',listen=t.method==='listen',done=['done','void'].includes(slot.state),revealed=done||s.hint||s.reveal
 const stage=s.stage||1
 let seeEn=(!recall||g.direction==='en'||s.audioMissing||revealed)&&!s.mask
 let seeZh=(recall?g.direction==='zh':stage===1||listen)||revealed
 const showPronounce=seeEn&&(!recall||revealed||g.direction==='en')
 const content=s.mask?'听一听':seeEn?e.word:g.direction==='audio'?'听音回忆':e.meaning
 const dots=recall?'':checkProgress(t,slot)
 const multi=!s.mask&&s.v.senses?.length>1
 const senses=multi?btn('senses',s.v.senses.length+' 个义项'+icon('down',14),'','link'):''
 let clue=''
 if(multi&&recall&&!revealed&&g.direction!=='zh'&&!e.category&&e.example){
  let text=e.example,idx=text.toLowerCase().indexOf(e.word.toLowerCase())
  if(idx>=0){
   let result=''
   while(idx>=0){
    result+=text.slice(0,idx)+'____'
    text=text.slice(idx+e.word.length)
    idx=text.toLowerCase().indexOf(e.word.toLowerCase())
   }
   clue='<span class="sense-clue">'+esc(result+text)+'</span>'
  }
 }
 const label=listen?'纯听':s.audioMissing?'无音频 · 看英文，想词义':recall?({en:'看英文，想中文',zh:'看中文，想英文',audio:'听发音，想词义'}[g.direction]):stage===1?'认识单词':stage===2?'回想词义':'独立跟读'
 const hint=btn('hint','显示释义 <kbd>'+esc(shortcut('reveal'))+'</kbd>','down','quiet hint')
 let foot=''
 if(s.paused)foot=btn('pause','继续学习','play','primary large')
 else if(recall){
  if(done)foot=btn('next','下一词','arrow','primary large')
  else if(!s.reveal)foot=btn('reveal','显示答案 <kbd>'+esc(shortcut('reveal'))+'</kbd>','','primary large')
  else foot=[['forgot','忘记了'],['fuzzy','模糊'],['remember','记得']].map(([k,v],i)=>btn('rate',v+'<kbd>'+esc(shortcut(k))+'</kbd>','',i===2?'primary':'secondary',k)).join('')
 }else if(listen)foot=btn('pause',s.paused?'继续播放':'暂停播放',s.paused?'play':'pause','primary large')
 else foot=btn('confirm',(done?'继续学习':'已跟读并继续')+' <kbd>'+esc(shortcut('confirm'))+'</kbd>',done?'arrow':'check','primary large')
 const prevLabel=esc('上一词 · '+shortcut('previous'))
 const back=btn('previous','','left','ib step','',`aria-label="${prevLabel}" title="${prevLabel}" ${s.v.canPrevious?'':'disabled'}`)
 const next=ib('next','下一词，不计次数 · '+shortcut('next'),'right','','step')
 return `<main class="study ${prefs().focus?'focus':''}">
 ${head}
 <section class="stage">
   <div class="wordbox">
    <div class="word-label">${dots} ${label}${e.category&&!s.mask?' · '+esc(e.category):''}${senses}</div>
    <h1 class="word ${content.length>13?'long':''}" lang="${seeEn?'en':'zh'}">${esc(content)}</h1>
    <div class="phonetic">${showPronounce?esc(e.ipa):''}${ib('sound','重听 · '+shortcut('sound'),'speaker','','sound')}</div>
    <div class="meaning">${seeZh&&!s.mask&&(seeEn||g.direction!=='zh')?`<span>${esc(e.pos)}</span> ${esc(e.meaning)}`:recall||s.mask?'':hint}</div>
    <div class="example">${clue}${e.example&&!s.mask&&(!recall||revealed)?s.example?`<button data-a="example">${esc(e.example)}<small>${esc(e.translation)}</small></button>`:btn('example','例句 '+icon('down',14),'','quiet'):''}</div>
   </div>
 </section>
 <div class="feedback"><canvas id="meter" width="520" height="72"></canvas><div id="status" role="status">${done?'已记录':listen?'准备播放':recall?'想好后揭晓答案':'跟读后按 '+esc(shortcut('confirm'))+' 继续'}</div><div id="timer"></div></div>
 <footer class="dock"><div class="control-row">
 ${back}
 <div class="dock-actions">${btn('sound','重听','repeat','flat')}${foot}
 ${g.kind!=='demo'?btn('star','收藏','star','flat '+(e.starred?'gold':''))+btn('master','已会','known','flat'):''}</div>
 ${next}</div>
 <div class="shortline">${s.returnTo.length?btn('restoreTask','回到原任务','back','quiet'):btn('recent','最近学习','clock','quiet')}<span>${s.returnTo.length?'临时练习 · 原任务已保留':nameOf[g.kind]}</span>${btn('keys','快捷键','keyboard','quiet')}</div></footer>
 </main>`
}
function endScreen(g,z,count){
 const demo=g.kind==='demo'
 const debt=Object.keys(g.tasks).filter(e=>g.slots.some(x=>x.e==e&&['skip','pending','open'].includes(x.state)))
 return `<section class="end-screen">
 <div class="finish-icon">${icon(z.missing?'clock':'check',30)}</div>
 <h1>${demo?'试学结束':z.missing?'本轮已结束':'本组已完成'}</h1>
 <p>${demo?'试学记录不会计入学习进度。':'共 '+count+' 词 · 完成 '+z.completed+' 词'+(z.reads?' · 有效跟读 '+z.reads+' 次':'')+(z.master?' · 直接掌握 '+z.master+' 词':'')+(z.later?' · 已延后 '+z.later+' 词':'')}</p>
 ${debt.length?`<div class="debts">${debt.map(id=>`<div class="between"><strong>${esc(s.v.words[id].word)}</strong><span>还差 ${g.slots.filter(x=>x.e==id&&['skip','pending','open'].includes(x.state)).length} 次</span>${g.slots.some(x=>x.e==id&&x.state==='pending')?btn('settle','确认已读','','link',id):''}</div>`).join('')}</div>`:''}
 <div class="row end-acts">${btn('leave',s.returnTo.length?'回到原任务':z.missing?'稍后继续':'回到首页','','secondary')}${z.missing&&!demo?btn('repair','补练 '+z.missing+' 次','repeat','primary'):''}${demo?btn('demoDone','开始正式学习','arrow','primary'):z.more?btn('another','下一组','arrow',z.missing?'secondary':'primary'):''}</div>
 </section>`
}
