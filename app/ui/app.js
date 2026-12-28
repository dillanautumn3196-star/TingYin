import {$,$$,esc,toast,ib,btn,dialog,close,hideToast,drawWave} from './kit.js'
import {state as s,api,refresh,post,boot,preferences,prefs,word,task,current,target} from './client.js'
import {settings,recovery,settingsActs,settingAction,setupSettingsChange} from './settings.js'
import {statistics,loadStats,progressActs,progressAction,taskInfo} from './progress.js'
import {controlActs,controlAction,hotkeys,cleanKey,wake} from './controls.js'
import {imports,handleImport} from './importer.js'
import {libraryActions,libraryAction,loadWords,books,vocab,openFree} from './library.js'
import {tick,flush} from './time.js'
import * as media from './media.js'
import {theme,dark,home,study} from './views.js'
import {shortcut} from './keys.js'
const modal=$('#modal'),app=$('#app')
function fail(e){
 if(!e.code&&e.name!=='NotAllowedError')console.error(e)
 if(e.code==='PAUSED'&&word()){freeze(e.message);return}
 if(e.code==='BUSY'||e.code==='EPOCH'){
   media.clearAudio();close()
   app.innerHTML=`<div class="empty"><h2>${esc(e.message)}</h2><br>${btn('take','在这个窗口继续','','primary')}</div>`
   s.v=null;s.h=null;s.view='home';return
 }
 if(modal.open){
  let err=$('.dialog-error')
  if(!err){err=document.createElement('p');err.className='dialog-error';$('.dbody').prepend(err)}
  err.textContent=e.message;err.scrollIntoView({block:'nearest'})
 }else toast(e.message)
}
function render(){
 theme()
 if(s.fault){app.innerHTML=recovery();return}
 const views={study,home,books,vocab,stats:statistics,settings}
 app.innerHTML=(views[s.view]||home)()
 drawWave();tick();if(s.v){media.sync();wake()}
}
async function enter(args){
 hideToast();media.stopTurn();await flush()
 const v=await api('start',args)
 close()
 s.view='study'
 show(v)
}
function show(v){
 s.v=v;s.paused=false;s.voiceMode='';s.confidence=null
 s.hint=false;s.reveal=false;s.example=false;s.mask=false;s.audioMissing=false
 if(word()){
  const n=v.g.slots.filter(x=>x.e===word().id&&x.state==='done'&&!x.prior).length
  s.stage=task().goal===1||!n?1:task().goal===2?3:Math.min(n+1,3)
  s.mask=!!(prefs().listenFirst&&prefs().play&&task().method==='read'&&s.stage!==3&&!['done','pending','void'].includes(current().state))
 }
 render();tick(true);media.prepare()
}
async function act(op,args={}){
 const at=target()
 const leave=['confirm','next','previous','revisit','sense','convert','master','later','undo','repair','listen'].includes(op)
 if(leave){
  const {promise,uncertain}=media.stopTurn()
  if(op==='next'&&uncertain)args.uncertain=true
  if(promise)await promise.catch(()=>{})
 }
 try{
  const v=await api('action',{...at,op,duration:media.duration(),...args})
  if(at.gid!==s.v?.g.id)return
  if(v.g.turn!==s.v.g.turn)show(v)
  else{s.v=v;render();if(leave)media.listenAgain();if(['forgot','fuzzy','remember'].includes(op))media.feedback()}
 }catch(e){
  if(e.code==='STALE'){show(await api('group',{gid:at.gid}));return}
  freeze('未保存 · 请检查后重试');throw e
 }
}
const ctx={nav,run,render,act,enter,repaintPage,init}
async function repaintPage(reset=false){
 const scroll=reset?0:$('.page')?.scrollTop||0
 if(s.view==='vocab')await loadWords(reset)
 if(s.view==='stats')await loadStats()
 render()
 if($('.page'))$('.page').scrollTop=scroll
}
async function nav(page='home',book=s.book){
 media.clearAudio();close();hideToast();await flush();await refresh(book)
 s.view=page;s.v=null;s.returnTo=[]
 await repaintPage(true)
}
async function perform(a,val,el){
 if(!s.h&&a!=='take')return
 if(a==='voice'){tick(true);return spoken(val)}
 if(settingsActs.includes(a))return settingAction(a,val,ctx)
 if(progressActs.includes(a))return progressAction(a,val,ctx)
 if(controlActs.includes(a))return controlAction(a,val,ctx)
 if(a==='take')return init(true)
 if(a==='close')return close()
 if(a==='nav')return nav(val)
 if(imports.includes(a))return handleImport(a,val,ctx)
 if(libraryActions.includes(a))return libraryAction(a,val,ctx)
 if(a==='theme'){
   const v=dark()?'light':'dark'
   await preferences({theme:v});render();return
 }
 if(a==='demo'&&s.h.demo)return enter({kind:'demo',book:s.book,ids:[s.h.demo]})
 if(a==='task'||a==='start'){
    if(!val)return openFree()
    if(!s.h[val].open)return taskInfo(val)
    return enter({book:s.book,kind:val})
 }
 if(s.view==='study'){
    const g=s.v.g
    if(a==='leave')return s.returnTo.length?controlAction('restoreTask','',ctx):nav()
    if(a==='undo'){close();hideToast();await act('undo');toast('已撤销');return}
    if(a==='settle')return act('settle',{eid:val})
    if(a==='pause'){
       close()
       if(s.paused){s.paused=false;hideToast();render();media.unpause()}
       else freeze('已暂停')
       return
    }
    if(a==='another'){
       await refresh()
       if(!s.h[g.kind].open)return nav()
       return enter({book:g.book,kind:g.kind,another:true})
    }
    if(a==='demoDone')return s.h.new.open?enter({book:s.book,kind:'new'}):nav()
    if(a==='repair')return act('repair')
    if(a==='screen')return document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
    if(!word())return
    if(a==='mic'){if(s.voiceMode==='pause'){media.mute();media.sync();return}if(s.paused){s.paused=false;render();media.unpause()}void media.microphone().catch(fail);return}
    if(a==='sound'){s.paused=false;media.replay('en',true);return}
    if(a==='star'||a==='save'){
       const w=word().word;await act(a==='save'?'star':'toggle')
       toast((word().starred?'已收藏 ':'已取消收藏 ')+w,a==='save'?'':'undo');return
    }
    if(a==='master'){const w=word().word;await act('master');toast('已掌握 '+w,'undo');return}
    if(a==='next')return act('next')
    if(a==='revisit'){hideToast();close();return act('revisit',{eid:+val})}
    if(a==='previous'){
       if(!s.v.canPrevious){toast('已经是本轮第一个词');return}
       hideToast();return act('previous')
    }
    if(a==='confirm'&&task().method==='read')return act('confirm')
    if(a==='hint'||(a==='reveal'&&task().method==='read')){
       if(task().method==='read')s.mask=false
       s.hint=true;render();return
    }
    if(a==='example'){s.example=!s.example;render();return}
    if(a==='reveal'&&task().method==='recall'){s.reveal=true;render();return}
    if(a==='rate'&&s.reveal)return act(val)
 }
}
let chain=Promise.resolve()
function run(a,val='',el=null,bound=null){
 const job=async()=>{
  if(typeof bound==='function'){if(!bound())return}
  else if(bound&&bound!==s.v?.g.id+':'+s.v?.g.turn)return
  try{await perform(a,val,el)}catch(e){fail(e)}
 }
 chain=chain.then(job,job);return chain
}
let down='',pointerFocus=false
document.addEventListener('pointerdown',e=>{
 pointerFocus=!!s.v
 if(s.v&&e.target.closest('button[data-a]'))media.cancelAuto()
 down=s.v&&e.target.closest('.study')?s.v.g.id+':'+s.v.g.turn:''
})
document.addEventListener('click',e=>{
 const el=e.target.closest('button[data-a]')
 if(!el||el.disabled)return
 if(s.v&&!e.detail)media.cancelAuto()
 if(e.detail&&['next','confirm'].includes(el.dataset.a)&&performance.now()-lastVoiceMove<300)return
 run(el.dataset.a,el.dataset.v,el,e.detail?down:'')
})

window.addEventListener('keydown',e=>{
 if(e.key==='Tab')pointerFocus=false
 if(s.view!=='study'||e.isComposing||modal.open||e.altKey||e.metaKey||e.target.closest('input,select,textarea,[contenteditable]'))return
 const key=cleanKey(e.key).toLowerCase()
 const op=e.ctrlKey?(key==='z'?'undo':null):hotkeys()[key]
 // Chromium switches a mouse-focused replay button to :focus-visible as
 // Enter is pressed. Only deliberate keyboard focus should own that key.
 if(e.target.closest('button')&&['enter','space'].includes(key)&&e.target.matches(':focus-visible')&&
    !(pointerFocus&&op==='reveal'&&e.target.closest('.study')))return
 if(!op)return
 e.preventDefault()
 if(e.repeat)return
 media.cancelAuto()
 const gid=s.v.g.id,turn=gid+':'+s.v.g.turn,voice=lastVoiceMove,power=s.pauseId
 if(['next','confirm'].includes(op)&&(performance.now()-voice<300||turn===lastVoiceTurn))return
 // Separate key releases mean separate skips, even with a slow disk. Voice
 // transitions, overlays, group changes and machine locks invalidate the queue.
 const bound=['next','previous'].includes(op)?()=>s.v?.g.id===gid&&voice===lastVoiceMove&&power===s.pauseId&&!!word()&&!modal.open:turn
 if(['forgot','fuzzy','remember'].includes(op))run('rate',op,null,bound)
 else run(op,'',null,bound)
})
async function init(take=false){
 try{await boot(take);s.view='home';s.v=null;s.returnTo=[];render()}catch(e){fail(e)}
}
window.addEventListener('pagehide',()=>{if(s.h)post('bye',{},true).catch(()=>{})})
setInterval(async()=>{
 if(!s.h)return
 try{
  const v=await post('ping',{});s.voice=v.voice
  if(s.pauseId!==v.pauseId){s.pauseId=v.pauseId;freeze('电脑已锁定或休眠，请确认设备后再继续')}
  if(v.epoch!==s.epoch)throw Object.assign(Error('本地数据已恢复，请重新打开。'),{code:'EPOCH'})
  if(!s.fault&&v.day!==s.h.day&&s.view==='home'&&!modal.open)await nav()
 }catch(e){fail(e)}
},1600)
let lastVoiceMove=-10000,lastVoiceTurn='',lastNext=null
function freeze(message){
 if(!word())return
 s.paused=true;media.stopTurn();media.mute()
 s.mask=false;render();media.status(message+' · 按 '+shortcut('pause')+' 继续')
}
async function spoken({answer:r,key}){
 if(!s.v)return
 if(r.control){
  if(s.voiceMode!==r.control)return
  const k=r.action
  if(r.control==='pause'){
    if(k==='resume')return perform('pause')
  }else if(modal.open){
    if(['cancel','resume'].includes(k))return close()
    if(k==='confirm'&&['skip','finish'].includes(r.control))return perform(r.control==='skip'?'skipTomorrow':'confirmFinish')
  }
  media.listenAgain()
  return
 }
 if(s.paused||modal.open)return
 const g=s.v.g,here=g.id+':'+g.turn===key
 if(r.v&&r.v.g.id===g.id&&r.v.g.rev>g.rev&&r.v.g.turn===g.turn){
  s.v=r.v
  if(!here)render()
 }
 if(!here||!word())return
 const a=r.action
 if(a==='reheard'){media.listenAgain();media.heardAgain(r.manual);return}
 // With playback off a repeated Next can already be starting as the new
 // card appears. Suppress only that same command at the turn boundary.
 // Word matches, a different command, and deliberate later skips still work.
 if(a==='next'&&lastNext?.key===key&&r.began<lastNext.until){
  media.listenAgain();media.resumeAuto();return
 }
 if(a==='fallback'){s.audioMissing=true;render();return}
 if(a==='unmask'){if(s.mask){s.mask=false;render()}return}
 if(a==='match'){s.confidence=r.confidence??null;render();media.feedback(r.manual);return}
 if(a==='pause'&&media.live()){
   media.stopTurn();s.paused=true;s.voiceMode='pause';render();media.listenAgain();return
 }
 if(['skip','finish'].includes(a)&&media.live()){
   s.voiceMode=a
   await perform(a)
   if(modal.open){
    const tip=document.createElement('p');tip.className='note'
    tip.textContent='麦克风开 · 说 Confirm 确认，Cancel 取消'
    $('.dbody').prepend(tip)
    media.listenAgain()
   }else s.voiceMode=''
   return
 }
 if(a==='next'||a==='previous'||a==='auto'||a==='listened'){lastVoiceMove=performance.now();lastVoiceTurn=key}
 if(a==='retry'||a==='unknown'||a==='stale'){
   media.listenAgain()
   if(current().state==='done'){media.resumeAuto();return}
   const retry=task().method==='read'&&prefs().readMic?'未匹配到当前词 · 再读一遍或按 '+shortcut('confirm')+' 确认':'没听清口令 · 可以再说一次'
   media.status(a==='unknown'?'暂不支持这个词的识别 · 可按 '+shortcut('confirm')+' 确认':r.cut?'持续收到声音，未听清完整词组 · 可重读或按 '+shortcut('confirm')+' 确认':retry)
   return
 }
 const previous=a==='auto'&&task().method==='read'&&prefs().readDelay===.18&&current().origin==='mic'?
   {text:word().word,confidence:s.confidence}:null
 const op=({auto:'next',listened:'listened',repeat:'sound',forgot:'rate',fuzzy:'rate',remember:'rate'})[a]||a
 try{
  if(op==='listened')return await act('listen')
  await perform(op,a)
 }finally{if(lastVoiceTurn===key)lastVoiceTurn=''}
 if(a==='next'&&s.v?.g.id===g.id&&s.v.g.turn===g.turn+1){
  lastNext={key:g.id+':'+s.v.g.turn,until:performance.now()+150}
 }
 if(previous&&s.v?.g.id===g.id&&s.v.g.turn===g.turn+1)media.showPrevious(previous.text,previous.confidence)
 if(word()&&s.v.g.turn===g.turn&&!s.paused&&!modal.open&&op!=='sound'){
   media.listenAgain()
   if(['hint','reveal'].includes(a))media.cancelAuto()
   else media.resumeAuto()
 }
}
setupSettingsChange(run)
media.configure((answer,key)=>run('voice',{answer,key},null,answer.valid),freeze)
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&s.v){
  if(task()?.method==='listen'&&prefs().background)media.mute()
  else freeze('切回窗口后继续')
 }
})
window.addEventListener('blur',()=>{if(media.requesting()&&!media.live()&&!document.hidden)return
 if(word()&&!(task()?.method==='listen'&&prefs().background)&&(!modal.open||s.voiceMode))freeze('已暂停')})
document.addEventListener('fullscreenchange',()=>{if(s.v)render()})
new MutationObserver(()=>{tick();if(s.v)media.panel(modal.open)}).observe(modal,{attributeFilter:['open']})
init()
