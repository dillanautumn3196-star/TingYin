import {$,$$,esc,btn,ib,icon,toast,dialog,close,modeOf} from './kit.js'
import {state as s,api,prefs,preferences,word,task,current} from './client.js'
import {footer,input,choose,field,toggle,row,grid,opt,note,get,checked,ensure,tagItems,daysFrom,ask} from './forms.js'
import {laterDialog,untilDate} from './library.js'
import * as media from './media.js'
import {keyDefs,binding,pretty,shortcut} from './keys.js'
const reserved=['escape','tab','control','shift','alt','meta','f11','capslock','process','unidentified','dead','delete','backspace']

export const cleanKey=k=>k===' '?'Space':k.length===1?k.toUpperCase():k
export function hotkeys(){
 const v={}
 for(const k in keyDefs)v[binding(k).toLowerCase()]=k
 return v
}
const commands={Next:'下一词',Previous:'上一词',Repeat:'重听',Hint:'提示',Save:'收藏',Mastered:'已掌握',Skip:'明天再学',Pause:'暂停并监听 Resume',Resume:'继续',Confirm:'确认',Cancel:'取消',Undo:'撤销',Finish:'结束学习',Show:'揭晓答案',Forgot:'忘记了','Not sure':'模糊',Remember:'记得'}
export function shortcutEditor(){
 dialog('操控与快捷键',note('选中键位后按下一个新键。输入文字时不会触发学习快捷键。')+
 '<div class="shortcut-fields">'+Object.entries(keyDefs).map(([k,[label]])=>{
  const v=binding(k)
  return row(label,'',`<input data-hotkey="${k}" class="key" value="${esc(pretty(v))}" data-key="${esc(v)}" readonly>`)
 }).join('')+'</div>'+note('Ctrl + Z 撤销，F11 全屏，Esc 关闭弹层。')+
 '<details><summary>查看离线语音口令</summary><div class="shortcut-fields">'+Object.entries(commands).map(([k,v])=>row(v,'','<b>'+k+'</b>')).join('')+'</div></details>',
 btn('resetKeys','恢复默认','','quiet')+footer('saveKeys','保存快捷键'),'wide')
 for(const x of $$('[data-hotkey]'))x.onkeydown=e=>{
   if(e.key==='Tab'||e.key==='Escape')return
   e.preventDefault()
   const k=cleanKey(e.key)
   if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||reserved.includes(k.toLowerCase())||!(/^[A-Z0-9]$/.test(k)||['Enter','Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(k)))return
   x.dataset.key=k;x.value=pretty(k)
 }
}
const combos=[
 ['自由混合','开麦识别跟读与口令，由你翻词',true,true,0,0,true,false],
 ['开麦跟读，按键前进','只识别跟读，按 → 或 F 前进',true,false,0,0,true,false],
 ['全语音跟读','读完快速切词，随时可用按键',true,true,.18,1.5,true,false],
 ['安静学习','关闭麦克风与自动发音，手动推进',false,false,0,0,false,false]
]
function allPresets(){return [...combos,...prefs().presets.map(p=>[p.name,'个人预设',p.readMic,p.commands,p.readDelay??p.auto,p.auto,p.play,p.listenFirst])]}
function timing(id,value,fast=false){
 const items=fast?[0,.18,.6,1.5,3]:[0,.6,1.5,3]
 return `<select id="${id}">${items.map(n=>`<option value="${n}"${value===n?' selected':''}>${!n?'手动':n===.18?'快速 · 0.18 秒':n+' 秒'}</option>`).join('')}</select>`
}
function selectedPreset(){
 const presets=allPresets()
 $$('.preset').forEach((el,i)=>{
  const [,,m,c,readDelay,auto,play,listenFirst]=presets[i]
  const selected=checked('readMic')===m&&checked('commands')===c&&+get('auto')===readDelay&&+get('reviewAuto')===auto&&checked('autoPlay')===play&&checked('listenFirst')===listenFirst
  el.classList.toggle('selected',selected)
  el.setAttribute('aria-pressed',String(selected))
 })
}
export function inputDialog(){
 const p=prefs()
 dialog('操控与节奏',`<div class="preset-grid">${allPresets().map(([t,desc],i)=>
 `<button data-a="combo" data-v="${i}" class="preset"><b>${esc(t)}</b><small>${esc(desc)}</small></button>`).join('')}</div>`+
 row('识别跟读','已匹配就记录，不需要等待评分',toggle('readMic',p.readMic))+
 row('识别语音口令','Next、Repeat、Save 等',toggle('commands',p.commands))+
 row('自动播放发音','认识和联想时播放示范音',toggle('autoPlay',p.play))+
 row('先听后看','播放结束再显示单词',toggle('listenFirst',p.listenFirst))+
 row('跟读后前进','快速时，独立跟读完成后直接切词，按需重听',timing('auto',p.readDelay,true))+
 row('自评后前进','只影响回忆练习',timing('reviewAuto',p.auto))+
 field('另存为预设（选填）',input('presetName','','placeholder="给这套习惯起个名字" maxlength="24"'))+
 note('保存设置不会自动打开麦克风。进入学习后，点击右上角开麦。'),
 btn('keys','快捷键','keyboard','quiet')+footer('saveInput','保存'),'wide')
 selectedPreset()
 for(const el of $$('#modal .option input, #modal .option select'))el.onchange=selectedPreset
}
function modeMenu(){
 const g=s.v.g,e=word()
 if(!e)return
 const extra=!!s.returnTo.length
 const info=extra?'临时练习单独记录，返回后继续原任务。':g.kind==='demo'?'试学不会改变正式记录。':'临时切换不会完成或替换原来的学习任务。'
 dialog('学习方式',note(info)+opt('controls','操控与节奏','跟读识别、语音口令、自动推进','tune')+
 (extra?opt('restoreTask','回到原任务','继续之前的学习进度','back'):'')+
 (!extra&&g.kind!=='demo'?Object.keys(modeOf).filter(k=>k!==task().method).map(k=>
 opt('temp','临时'+modeOf[k],k==='listen'?'播放本组的单词':'只练习当前词',k==='listen'?'head':k==='read'?'mic':'cards',k)).join(''):'')+
 (['new','review'].includes(g.kind)&&task().status==='open'&&!task().changed?
 opt('askConvert','转换本词剩余任务','改为一次'+(task().method==='read'?'回忆自评':'跟读')+'，原有记录保留','shuffle'):''))
}
function options(){
 const e=word(),v=s.v
 dialog('学习选项',opt('controls','操控与节奏','调整麦克风用途、自动前进','tune')+
 (e&&v.g.kind!=='demo'?opt('recent','最近学习','查看本组最近学过的词','clock')+
 opt('later','暂时搁置','延后学习，保留原有次数','clock')+
 opt('markTricky',e.tags.includes('易忘')?'取消易忘标记':'标为易忘','方便集中练习，不改变学习计划','repeat')+
 opt('studyTags','编辑标签',e.tags.join('、')||'给当前义项添加个人标签','cards'):'')+
 opt('focus',prefs().focus?'退出专注显示':'专注显示','收起次要工具栏','expand')+
 (e?opt('pause',s.paused?'继续学习':'暂停学习','按 '+esc(shortcut('pause'))+' 快速切换','pause'):'')+
 opt('keys','快捷键与语音口令','','keyboard')+opt('undo','撤销上次操作','Ctrl + Z','undo')+
 opt('finish','结束本次学习','退出后可以从原位置继续','back'))
}
function recent(){
 const g=s.v.g
 const rows=g.recent.map(id=>{
  const e=s.v.words[id]
  const t=g.tasks[id]
  const n=g.slots.filter(x=>x.e===id&&x.state==='done'&&!x.prior).length
  const title=s.v.canRevisit.includes(id)?btn('revisit',esc(e.word),'','link',id,'aria-label="回看 '+esc(e.word)+'"'):'<b>'+esc(e.word)+'</b>'
  return `<div class="between recent"><div>${title}　<small>${esc(e.ipa)}</small>
   <p>${esc(e.meaning)} · ${t.status==='master'?'已掌握':t.status==='later'?'已延后':n+' / '+t.goal}</p></div>
   <div class="row mini">${ib('playRecent','重听','speaker',id)}${ib('favRecent','收藏','star',id,e.starred?'gold':'')}${ib('tagRecent','标签','cards',id)}</div></div>`
 })
 dialog('最近学习',rows.join('')||note('已经学过的单词会出现在这里。回看不会增加练习次数。'),btn('close','继续学习','','primary'))
}
function tags(id){
 const e=s.v.words[id]
 dialog(e.word+' · 标签',field('个人标签',input('studyTagInput',e.tags.join('，'),'placeholder="易忘，物流，采购"'),'多个标签用逗号分隔。'),footer('saveStudyTags','保存','primary',id))
}
export const controlActs='mode more senses chooseSense practiceSense controls saveInput combo keys resetKeys saveKeys recent playRecent favRecent tagRecent later laterApply markTricky studyTags saveStudyTags focus temp restoreTask askConvert convert finish confirmFinish skip skipTomorrow'.split(' ')
export async function controlAction(a,val,ctx){
 switch(a){
 case 'controls':return inputDialog()
 case 'combo':{
  const [,,m,c,readDelay,auto,play,listenFirst]=allPresets()[val]
  $('#readMic').checked=m;$('#commands').checked=c;$('#auto').value=readDelay;$('#reviewAuto').value=auto;$('#autoPlay').checked=play??(+val!==3)
  $('#listenFirst').checked=listenFirst??false
  selectedPreset();return
 }
 case 'saveInput':{
  const name=get('presetName')
  const patch={readMic:checked('readMic'),commands:checked('commands'),readDelay:+get('auto'),auto:+get('reviewAuto'),play:checked('autoPlay'),listenFirst:checked('listenFirst')}
  if(name)patch.presets=[{...patch,name},...prefs().presets.filter(x=>x.name!==name)].slice(0,8)
  await preferences(patch)
  if(!patch.readMic&&!patch.commands)media.mute()
  close();ctx.render();toast('操控习惯已保存');return
 }
 case 'keys':return shortcutEditor()
 case 'saveKeys':case 'resetKeys':{
  const keys=a==='resetKeys'?{}:Object.fromEntries($$('[data-hotkey]').map(x=>[x.dataset.hotkey,x.dataset.key]))
  ensure(new Set(Object.values(keys)).size===Object.keys(keys).length,'按键有重复，请换一个未使用的键。')
  await preferences({hotkeys:keys});close();ctx.render();toast('快捷键已保存');return
 }
 case 'mode':return modeMenu()
 case 'senses':{
  const e=word()
  const rows=s.v.senses.map(x=>{
   const own=x.id===e.id
   const info=(x.category?x.category+' · ':'')+(x.pos?x.pos+' ':'')+x.meaning
   if(own)return row('当前义项',info,icon('check',18))
   if(x.available)return opt('chooseSense','本组先练这个义项',info,'shuffle',x.id)
   if(s.returnTo.length)return row('其他义项',info,'')
   return opt('practiceSense','单独练习这个义项',info,'cards',x.id)
  })
  return dialog('区分 '+e.word+' 的含义',note('本组切换只调整先后顺序，单独练习会保留原任务。')+rows.join(''),btn('close','继续当前义项','','primary'))
 }
 case 'chooseSense':close();return ctx.act('sense',{eid:+val})
 case 'practiceSense':{
  const {g}=s.v
  const parent={kind:g.kind,book:g.book,gid:g.id}
  await api('cancelAudio',{gid:g.id})
  s.returnTo.push(parent)
  try{await ctx.enter({kind:'practice',book:g.book,method:task().method,direction:g.direction,ids:[+val]})}catch(err){s.returnTo.pop();throw err}
  return
 }
 case 'more':return options()
 case 'recent':return recent()
 case 'playRecent':return media.playSample(s.v.words[val])
 case 'favRecent':await ctx.act('toggle',{eid:+val});return recent()
 case 'markTricky':{
  const w=word(),remove=w.tags.includes('易忘')
  await ctx.act('tags',{tags:remove?w.tags.filter(x=>x!=='易忘'):[...w.tags,'易忘']})
  close();toast(remove?'已取消易忘标记':'已标为易忘，可在「反复忘记」中练习','undo');return
 }
 case 'studyTags':return tags(word().id)
 case 'tagRecent':return tags(+val)
 case 'saveStudyTags':await ctx.act('tags',{eid:+val,tags:tagItems(get('studyTagInput'))});close();toast('标签已保存','undo');return
 case 'focus':await preferences({focus:!prefs().focus});close();ctx.render();return
 case 'later':return laterDialog()
 case 'skip':return ask('明天再学','今天不再出现这个词，已完成的次数会保留。','skipTomorrow','','明天再学')
 case 'laterApply':case 'skipTomorrow':{
   const until=a==='skipTomorrow'?daysFrom(1):untilDate()
   close();await ctx.act('later',{until});toast('已暂时搁置','undo');return
 }
 case 'temp':{
   const g=s.v.g,e=word(),ids=val==='listen'?[...new Set(g.slots.map(x=>x.e))]:[e.id]
   const parent={kind:g.kind,book:g.book,gid:g.id}
   await api('cancelAudio',{gid:g.id})
   s.returnTo.push(parent)
   try{await ctx.enter({kind:val==='listen'?'listen':'practice',book:g.book,method:val,ids})}catch(err){s.returnTo.pop();throw err}
   toast('临时练习 · 原任务已保留');return
 }
 case 'restoreTask':{
   const p=s.returnTo.pop()
   if(!p)return ctx.nav()
   try{await ctx.enter(p)}catch(err){await ctx.nav();toast('原任务已结清或不在今天的清单内。')}
   return
 }
 case 'askConvert':{
  const m=task().method==='read'?'recall':'read'
  return ask('转换本词任务','仅改变 '+word().word+' 的本次剩余任务。保留已经完成的记录，改为一次'+(m==='read'?'跟读':'重新回忆并自评')+'。','convert',m,'确认转换')
 }
 case 'convert':close();await ctx.act('convert',{method:val});toast('本词已转换','undo');return
 case 'finish':return ask('结束本次学习','已保存的进度会保留。未完成的位置可稍后继续。','confirmFinish','','保存并退出')
 case 'confirmFinish':s.returnTo=[];return ctx.nav()
 }
}
let focusTimer
function wake(){
 clearTimeout(focusTimer)
 document.querySelector('.focus')?.classList.remove('resting')
 if(s.view==='study'&&prefs().focus)focusTimer=setTimeout(()=>document.querySelector('.focus')?.classList.add('resting'),2500)
}
for(const ev of ['pointermove','keydown','focusin'])window.addEventListener(ev,wake)
export {wake}
