import {$,$$,esc,icon,btn,ib,toast,dialog,close,select,marks,nameOf} from './kit.js'
import {footer,input,num,choose,field,toggle,row,grid,opt,note,titles,fields,idList,get,checked,number,ensure,pages,pickBook,selected} from './forms.js'
import {state as s,api,refresh,prefs} from './client.js'
import {shell,empty} from './views.js'

let period=14,rateData,metric='learn',more=false
export function plan(){
 const b=s.h.book,p=b.plan
 dialog('学习计划 · '+b.name,
 grid(field('每日新词',num('daily',p.daily,0,500),'设为 0 可暂停新学'),field('每日复习上限',num('cap',p.cap,0,1000),'漏学后不会自动加量'),
 field('每组单词数',num('size',p.size,1,30)),field('新词跟读次数',choose('goal',{1:'1 次 · 认识',2:'2 次 · 认识和独立读',3:'3 次 · 认识、联想和独立读'},p.goal)))+
 row('间隔复习','关闭后保留每个单词的到期日。',toggle('enable',p.enable))+
 grid(field('复习方式',choose('planReview',{read:'继续跟读',recall:'主动回忆'},p.review)),field('回忆方向',choose('direction',{en:'看英文，想词义',zh:'看中文，想英文',audio:'听发音，想词义'},p.direction)))+
 field('目标日期（选填）',input('targetDate',p.target,'','date'))+
 '<p id="suggest" class="note"></p><p id="changePlan"></p><div id="loads"></div>',
 btn('previewPlan','预估 30 天任务','chart','quiet')+footer('savePlan','保存计划'),'wide')
 function impact(){
   const date=get('targetDate'),diff=Math.round((Date.parse(date)-Date.parse(s.h.day))/86400000)+1
   const h=s.h,remaining=h.fresh
   $('#suggest').textContent=date?(diff>0?'待学 '+remaining+' 词，含今天共 '+diff+' 天，平均每天约 '+Math.ceil(remaining/diff)+' 词。此建议不改变计划。':'目标日已过，不会追赶加量。'):'还有 '+remaining+' 词待学。目标日期仅供估算，数量由你决定。'
   const daily=number('daily'),cap=checked('enable')?number('cap'):0
   $('#changePlan').textContent='本日已处理新词 '+h.new.processed+'，复习 '+h.review.processed+'。'+(daily<p.daily||cap<p.cap?'下调后优先移出未开始的任务，保留已有记录。':'')+'分组、次数和复习方式从下一组生效。'
   $('#loads').innerHTML=''
 }
 $('.dbody').oninput=impact;impact()
}
function planValues(){
 const p={daily:number('daily'),cap:number('cap'),goal:+get('goal'),size:number('size'),review:get('planReview'),enable:checked('enable'),direction:get('direction'),target:get('targetDate')}
 ensure([...$$('.dbody input[type=number]')].every(x=>x.value!==''&&x.checkValidity()),'每日新词 0—500，复习 0—1000，每组 1—30。')
 return p
}
function duration(seconds){
 return seconds>=3600?(Math.floor(seconds/3600)+' 小时 '+Math.floor(seconds%3600/60)+' 分'):seconds>=60?Math.floor(seconds/60)+' 分 '+(seconds%60)+' 秒':seconds+' 秒'
}
export async function loadStats(){
 if(s.book)rateData=await api('stats',{book:s.book,period})
}
export function statistics(){
 if(!s.book)return shell(empty('暂无学习记录','选择一本词书即可查看。',btn('nav','我的词书','books','primary','books')))
 const {days,recent}=rateData,today=days.at(-1),sum=k=>days.reduce((a,b)=>a+b[k],0)
 const n=sum('remember')+sum('fuzzy')+sum('forgot')
 const labels={learn:'初学完成',review:'正式复习',reads:'有效跟读',seconds:'学习时长'}
 const units={learn:'词',review:'词',reads:'次',seconds:'秒'}
 const highest=Math.max(1,...days.map(r=>r[metric]))
 const picks=Object.entries(labels).map(([k,v])=>`<button class="card stat ${metric===k?'selected':''}" data-a="metric" data-v="${k}">
 <small>${v}</small><b>${k==='seconds'?duration(today[k]):today[k]+' <small>'+units[k]+'</small>'}</b>
 <span>近 ${period} 天 · ${k==='seconds'?duration(sum(k)):sum(k)+' '+units[k]}</span></button>`).join('')
 const step=period>30?15:period>14?5:2
 const xs=days.map((x,i)=>`<div class="xvalue" title="${x.day} · ${x[metric]} ${units[metric]}">
 <div class="stick"><div class="column" style="height:${100*x[metric]/highest}%;opacity:${x[metric]?'1':'.15'}"></div></div>
 <small>${(days.length-i-1)%step===0?x.day.slice(5).replace('-','/'):''}</small></div>`).join('')
 const outcome=[['remember','记得'],['fuzzy','模糊'],['forgot','忘记了']].map(([k,t])=>`<div class="between item-line">${badgeDot(k)}<span>${t}</span><b>${sum(k)} 次</b></div>`).join('')
 const logs=recent.slice(0,more?100:8).map(r=>`<button class="hist-line" data-a="detail" data-v="${r.eid}"><b>${esc(r.word)}</b><span>${nameOf[r.kind]||'个人操作'}</span><span>${marks[r.op]||'变更'}${r.op==='read'?r.origin==='mic'?' · 语音':' · 手动':''}</span><small>${r.day}</small>${icon('right',16)}</button>`).join('')
 return shell(`<div class="between"><h2>今天</h2><div class="tabs">${[7,14,30,90].map(d=>btn('period',d+' 天','',period===d?'selected':'',d)).join('')}</div></div>
 <div class="stats-grid">${picks}</div>
 <div class="stat-panels"><div class="card plot"><h3>${labels[metric]}趋势</h3>
 <small>近 ${period} 天，最高 ${highest===1&&sum(metric)===0?0:highest} ${units[metric]}</small>
 <div class="columns">${xs}</div></div>
 <div class="card plot recall-stat"><h3>正式回忆</h3><small>记得占比</small>
 <strong>${n?Math.round(sum('remember')/n*100)+'%':'—'}</strong>${outcome}</div></div>
 <div class="card fact">${icon('head',18)}近 ${period} 天纯听 ${duration(sum('audio'))} · 完整播放 ${sum('heard')} 词<span>语音跟读 ${sum('voice')} 次 · 手动确认 ${sum('reads')-sum('voice')} 次</span></div>
 <div class="section-head"><h2>近期记录</h2>${recent.length>8?btn('moreStats',more?'收起':'展开','down','quiet'):''}</div>
 ${logs?'<div class="card table">'+logs+'</div>':note('暂无学习记录。完成学习后，在这里查看每次练习的结果。')}`,pickBook())
}
function badgeDot(k){return '<i class="dot '+k+'"></i>'}
export const progressActs='period metric moreStats plan previewPlan savePlan taskInfo addExtra'.split(' ')
export function taskInfo(kind){
 const v=s.h[kind]
 const count=kind==='new'?s.h.fresh:s.h.due
 const enabled=kind==='new'||s.h.book.plan.enable
 const can=enabled&&count>v.open
 dialog(nameOf[kind],note('今天已完成 '+v.complete+' 词，直接掌握 '+v.master+' 词，延后 '+v.later+' 词。')+
 '<p>'+(enabled?(kind==='new'?'目前还有 '+count+' 词待学。':'目前还有 '+count+' 词到期。'):'当前已暂停复习。')+'</p>'+
 (can?field('这次额外安排',num('extraCount',Math.min(10,count),1,Math.min(500,count)),'只增加今天的任务，不修改每日计划。'):''),
 btn('plan','学习计划','tune','secondary')+(can?btn('addExtra','确认加练','plus','primary',kind):''))
}
export async function progressAction(a,val,ctx){
 if(a==='plan')return plan()
 if(a==='previewPlan'){
  const {rows}=await api('forecast',{book:s.book,patch:planValues()})
  $('#loads').innerHTML=`<table><thead><tr><th>日期</th><th>当天新学</th><th>到期</th><th>复习</th><th>仍到期</th></tr></thead><tbody>
  ${[6,13,29].map(i=>`<tr><td>第 ${i+1} 天</td><td>${rows[i].new}</td><td>${rows[i].due}</td><td>${rows[i].review}</td><td>${rows[i].left}</td></tr>`).join('')}</tbody></table>
  <small>按待学和当前到期数据推演每天完成计划、每次复习均成功的情况，不计未解除的搁置。仅供参考。</small>`
  $('#loads').scrollIntoView({block:'nearest'});return
 }
 if(a==='savePlan'){
  await api('plan',{book:s.book,patch:planValues()})
  close();await refresh();await ctx.repaintPage();toast('学习计划已保存');return
 }
 if(a==='addExtra'){
  const r=await api('extend',{book:s.book,kind:val,count:number('extraCount')})
  close();await refresh()
  if(r.count)return ctx.enter({book:s.book,kind:val})
  await ctx.repaintPage();toast('没有更多符合条件的词。');return
 }
 if(a==='taskInfo')return taskInfo(val)
 if(a==='period'){period=+val;await loadStats()}
 if(a==='metric')metric=val
 if(a==='moreStats')more=!more
 ctx.render()
}
