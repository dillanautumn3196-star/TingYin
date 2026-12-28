import {$,icon,toast} from './kit.js'
import {api,post,state as s,prefs,word,task,current,target} from './client.js'

import {shortcut} from './keys.js'
const clips=new Map()
let output,player,analyser,playEnd,playId=0,stream,input,capture,request=0,gate=0
let speaking=false,reading=false,frame=0,meter=0,seal=null,emit,pcmEpoch=1,pending=0,phraseTail=null
let advance=null,probe=null,probeId=0,intervention=0,unlock=0,loop=0,started=0,lastDevice='',lastPlay=0
let onPause,modal=false,preparing=false,opening=0,lostFocus=false,onset=0,rehearsal=''
const wait=n=>new Promise(r=>setTimeout(r,n))
export const live=()=>!!stream
export const requesting=()=>opening!==0&&opening===request
export const busy=()=>!!player||speaking||reading
export const duration=()=>Math.max(0,Math.min(60,(performance.now()-started)/1000))
export const status=text=>{const t=$('#status');if(t)t.textContent=text}
const playable=()=>word()&&!s.paused&&!modal&&s.view==='study'
const listens=()=>playable()&&(!document.hidden||task().method==='listen'&&prefs().background)
const now=()=>s.v?.g.id+':'+s.v?.g.turn
const loaded=()=>['done','void'].includes(current()?.state)
const afterRead=()=>task()?.method==='read'&&loaded()
const delaySeconds=()=>task()?.method==='read'?prefs().readDelay:prefs().auto
const rehearse=()=>!s.voiceMode&&afterRead()&&prefs().readMic
const awaitingReread=()=>rehearsal===now()&&rehearse()
const canHear=()=>playable()||(word()&&s.voiceMode&&live())
const sample=()=>!s.voiceMode&&task()?.method==='read'&&!loaded()&&prefs().readMic
function base64(buffer){
 const a=new Uint8Array(buffer);let binary=''
 for(let i=0;i<a.length;i+=8192)binary+=String.fromCharCode(...a.subarray(i,i+8192))
 return btoa(binary)
}
export function configure(onVoice,pause){
 emit=onVoice;onPause=pause
 window.addEventListener('blur',()=>{if(requesting())lostFocus=true})
 window.addEventListener('focus',()=>{lostFocus=false})
 navigator.mediaDevices?.addEventListener('devicechange',async()=>{
  if(!word()||requesting())return
  const token=request
  const devices=await navigator.mediaDevices.enumerateDevices().catch(()=>[])
  if(requesting()||token!==request||!word())return
  const currentDefault=devices.find(d=>d.kind==='audiooutput'&&d.deviceId==='default')?.groupId
  if(!devices.length||!lastDevice||lastDevice!==currentDefault||prefs().outDevice&&!devices.some(d=>d.deviceId===prefs().outDevice))pause('音频设备发生变化，请确认后继续。')
 })
}
function micButton(){
 const m=$('.mic')
 if(!m)return
 m.classList.toggle('live',live())
 m.innerHTML=icon(live()?'mic':'micOff',18)+(live()?'麦克风开':'开启麦克风')
 m.title=live()?'点击关闭麦克风':s.voice==='error'?'本地模型未就绪，点击重试':'点击申请麦克风权限'
}
function draw(){
 const cv=$('#meter')
 if(!cv)return
 const c=cv.getContext('2d'),spectrum=new Uint8Array(128),root=getComputedStyle(document.documentElement)
 if(player&&analyser){
  analyser.getByteFrequencyData(spectrum)
  meter=Math.max(...spectrum)/255
 }
 c.clearRect(0,0,520,72)
 c.fillStyle=root.getPropertyValue('--accent')
 for(let i=0;i<53;i++){
  const f=Math.sin((i+1)/54*Math.PI)
  const val=player&&analyser?spectrum[i*2]/255:meter
  const amp=prefs().motion?(Math.cos(i*1.45+performance.now()*.011)+1.5)*.4:0
  const h=Math.min(68,3+62*f*f*amp*Math.sqrt(Math.min(1,val*1.4)))
  c.globalAlpha=(.16+.74*f)*(live()||player?1:.37)
  c.beginPath();c.roundRect(52+i*8,36-h/2,4,h,2);c.fill()
 }
}
function wave(){
 cancelAnimationFrame(frame)
 let t=0
 function tick(ts){
  if(!$('#meter'))return
  if(!t||ts-t>=30){draw();t=ts}
  if(prefs().motion&&(live()||player))frame=requestAnimationFrame(tick)
 }
 tick(0)
}
export function sync(){
 micButton();wave()
 if(!word())return
 if(s.paused)status(s.voiceMode==='pause'?'暂停中 · 麦克风仅听 Resume · 可点击关麦':'已暂停 · 按 '+shortcut('pause')+' 继续')
 else if(player)status('正在播放')
 else if(reading)status(afterRead()?'已记录 · 正在识别':'正在识别 · 可直接下一词')
 else if(speaking)status(afterRead()?'已记录 · 正在听':'正在听')
 else if(live()&&awaitingReread())status('已记录 · 再读一遍或按 '+shortcut('next')+' 继续')
 else if(loaded()){
   const count=s.v.g.slots.filter(x=>x.e===word().id&&x.state==='done'&&!x.prior).length
   const extra=prefs().confidence&&current().origin==='mic'&&Number.isInteger(s.confidence)?'识别置信度 '+s.confidence+'/100':'可以继续'
   status(task().method==='read'?'已记录 '+count+' / '+task().goal+' · '+extra:'已记录本次自评')
   if(s.v.g.forward?.length){
     const state=task().status==='master'?'已掌握':task().status==='later'?'已延后':'已记录'
     status(state+' · 回看不重复计次，按 '+shortcut('next')+' 继续')
   }
 }else if(current().state==='pending')status('上次收音待确认 · 可以重读或按 '+shortcut('confirm')+' 确认')
 else if(task().method==='listen')status('纯听模式')
 else if(task().method==='recall')status(s.reveal?'请选择实际记忆情况':'想好后揭晓答案')
 else status(live()&&prefs().readMic?'可以跟读':'跟读后按 '+shortcut('confirm')+' 继续')
}
function idleCapture(){
 gate++;capture?.port.postMessage(null);meter=0;speaking=false
}
function listen(){
 idleCapture()
 if(!capture||!canHear()||document.hidden||preparing||player||reading)return
 if(performance.now()<unlock){const next=gate;setTimeout(()=>{if(gate===next)listen()},Math.max(1,unlock-performance.now()+1));return}
 if(!sample()&&!prefs().commands&&!awaitingReread())return
 const wordCount=(sample()||awaitingReread())?word().word.trim().split(/[\s-]+/).filter(Boolean).length:0
 const afterPhrase=afterRead()&&!wordCount&&phraseTail?.key===now()
 capture.port.postMessage({type:'arm',generation:gate,phrase:wordCount>1||task()?.method==='recall',wordCount,
   afterPhrase,afterFloor:afterPhrase?phraseTail.floor:0})
}
export function mute(cancel=true){
 cancelAuto()
 s.voiceMode=''
 request++
 if(cancel){
  pcmEpoch++
  if(s.v&&s.epoch)api('cancelAudio',{gid:s.v.g.id}).catch(()=>{})
 }
 idleCapture()
 if(stream)for(const tr of stream.getTracks()){tr.onended=null;tr.stop()}
 stream=null;capture=null;phraseTail=null;input?.close().catch(()=>{});input=null
 reading=false;micButton();wave()
}
export async function microphone(){
 if(live()||requesting()){mute();sync();return}
 if(!word())return
 if(s.voice!=='ready'){
  s.voice=(await post('ping',{})).voice
  if(s.voice==='loading'){
    status('正在准备本地语音模型…')
    for(let i=0;i<32&&s.voice==='loading'&&playable();i++){await wait(150);s.voice=(await post('ping',{})).voice}
   }
   if(s.voice!=='ready'){
    if(s.voice==='error')post('reload',{}).catch(()=>{})
    const tip=task()?.method==='read'?'跟读后按 '+shortcut('confirm')+' 继续':'仍可手动操作'
    status('本地模型未就绪 · '+tip);micButton()
    toast('本地模型未就绪，请稍后再开麦。'+tip+'。');return
   }
 }
 if(!playable())return
 if(!prefs().commands&&!prefs().readMic){toast('请先在操控设置里启用跟读识别或语音口令。');return}
 const id=++request
 opening=id;lostFocus=false
 try{
  status('正在打开麦克风…')
  const track=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true,...(prefs().micDevice?{deviceId:{exact:prefs().micDevice}}:{})}})
  if(id!==request||document.hidden||!playable()){track.getTracks().forEach(t=>t.stop());return}
  stream=track
  const ctx=input=new AudioContext({sampleRate:16000})
  await ctx.audioWorklet.addModule('/capture.js')
  if(id!==request)return
  await ctx.resume()
  if(id!==request)return
  const source=ctx.createMediaStreamSource(track)
  const node=capture=new AudioWorkletNode(ctx,'capture')
  node.port.onmessage=message
  source.connect(node);node.connect(ctx.destination)
  stream.getAudioTracks()[0].onended=()=>onPause('麦克风已断开')
  lastDevice=(await navigator.mediaDevices.enumerateDevices()).find(d=>d.kind==='audiooutput'&&d.deviceId==='default')?.groupId
  if(id===request){
   if(lostFocus&&!document.hasFocus())await wait(350)
   if(id!==request)return
   if(document.hidden||(lostFocus&&!document.hasFocus())){onPause('请在听音窗口中开启麦克风');return}
   listen();sync()
  }
 }catch(e){
  if(id!==request)return
  mute();sync();toast(e.name==='NotAllowedError'?'麦克风权限未开启，仍可按 '+shortcut('confirm')+' 确认。':'麦克风暂不可用，请检查设备或使用手动学习。')
 }finally{if(opening===id)opening=0}
}
async function checkPhrase(d){
 const node=capture,stamp=now()
 if(!node||reading||(!sample()&&!awaitingReread()))return
 try{
  const result=await post('phraseEnd',{epoch:s.epoch,pauseId:s.pauseId,...target(),pcm:base64(d.audio),commands:prefs().commands,continuous:!!d.continuous})
  if(result.complete&&d.generation===gate&&node===capture&&stamp===now()&&canHear()&&!player&&!preparing)
   node.port.postMessage({type:'phraseEnd',generation:d.generation,id:d.id})
 }catch{ /* The worklet retains the audio until the normal end of the pause. */ }
}
function message({data:d}){
 if(d.generation!==gate||!canHear()||preparing||player)return
 if(d.type==='meter'){meter=d.peak*4;return}
 if(d.type==='phraseCheck'){void checkPhrase(d);return}
 if(d.type==='checkpoint'){if(probe?.seq===d.seq)probe.done(d.active?'busy':'idle');return}
 if(d.type==='onset'){onset=performance.now();speaking=true;holdAuto();status(afterRead()?'已记录 · 正在听':'正在听');return}
 if(!d.pcm)return
 const stamp=now(),epoch=pcmEpoch,pauseId=s.pauseId,t=target(),elapsed=duration(),control=s.voiceMode||'',manual=intervention
 const again=rehearse(),began=onset
 if(d.multi)phraseTail={key:stamp,floor:d.afterFloor}
 speaking=false
 idleCapture()
 if((d.cut&&!d.multi)||pending>=3){
  listen()
  if(loaded()){sync();resumeAuto()}
  else status(d.cut?'持续收到声音 · 停顿后再试或按 '+shortcut('confirm')+' 确认':'识别任务较多，请按 '+shortcut('confirm')+' 手动确认')
  return
 }
 reading=true;pending++;sync()
 const reg=api('seal',{...t,read:sample(),commands:prefs().commands})
 seal=reg
 reg.then(({attempt})=>post('voice',{epoch:s.epoch,pauseId,attempt,pcm:base64(d.pcm),duration:elapsed,rehearse:again,cut:!!d.cut})).then(answer=>{
  if(epoch!==pcmEpoch)return
  if(stamp===now())reading=false
  if((s.voiceMode||'')!==control){listen();return}
  return emit({...answer,control,manual,began,cut:!!d.cut},stamp)
 }).catch(err=>{
  if(epoch===pcmEpoch&&stamp===now()){
   reading=false
   if(err.code==='PAUSED'){onPause(err.message);return}
   if(err.code==='NOMODEL')mute()
   listen()
   if(loaded()&&err.code==='STALE'){sync();resumeAuto()}
   else{cancelAuto();status(err.code==='STALE'?'可以继续':err.message)}
  }
 }).finally(()=>{pending--;if(seal===reg)seal=null})
}
// One completed turn owns the deadline. Speech can interrupt it while we
// resolve a possible command. Explicit user actions revoke it permanently.
function holdAuto(){
 if(!advance)return
 advance.held=true
 clearTimeout(advance.timer)
 probe?.done('cancelled')
 $('#timer')?.replaceChildren()
}
export function cancelAuto(){
 intervention++
 rehearsal=''
 holdAuto()
 advance=null
}
function canAdvance(a){
 return advance===a&&!a.held&&a.key===now()&&loaded()&&playable()&&!document.hidden&&!busy()&&!preparing
}
function checkpoint(){
 if(!live()||!prefs().commands)return Promise.resolve('idle')
 return new Promise(resolve=>{
  const seq=++probeId
  const done=result=>{
   if(probe?.seq!==seq)return
   clearTimeout(timer);probe=null;resolve(result)
  }
  const timer=setTimeout(()=>done('timeout'),180)
  probe={seq,done}
  capture?.port.postMessage({type:'checkpoint',seq})
 })
}
async function advanceWhenQuiet(a){
 if(!canAdvance(a))return
 const state=await checkpoint()
 if(!canAdvance(a)||state==='cancelled')return
 if(state==='idle'){
  emit({action:'auto',valid:()=>canAdvance(a)},a.key)
  return
 }
 // A click shorter than the onset threshold never produces an ASR result.
 // Probe again until it clears, but never navigate on a dead microphone.
 if((state==='timeout'&&++a.timeouts>=3)||++a.probes>40){
  cancelAuto();status('已记录 · 按 '+shortcut('next')+' 继续');return
 }
 a.timer=setTimeout(()=>advanceWhenQuiet(a),40)
}
function schedule(a,ms){
 advance=a
 a.probes=0;a.timeouts=0
 const line=$('#timer')
 if(line){
  const bar=document.createElement('i');line.replaceChildren(bar)
  bar.animate([{transform:'scaleX('+Math.min(1,ms/a.total)+')'},{transform:'scaleX(0)'}],{duration:ms,fill:'forwards'})
 }
 a.timer=setTimeout(()=>advanceWhenQuiet(a),ms)
}
export function resumeAuto(){
 if(!advance?.held||advance.key!==now()||!loaded()||!playable()||busy()||preparing)return
 const {key,due,total}=advance
 schedule({key,due,total},Math.max(60,due-performance.now()))
}
export function heardAgain(manual){
 if(intervention!==manual||!rehearse())return
 if(awaitingReread()){rehearsal='';listen();sync();auto()}
 else resumeAuto()
}
export function auto(){
 cancelAuto()
 if(s.v?.g.forward?.length)return
 const total=delaySeconds()*1000
 if(!total||!loaded()||!playable()||busy()||preparing)return
 schedule({key:now(),due:performance.now()+total,total},total)
}
function clip(e,lang){
 const compact=lang==='en'&&task()?.method==='read'&&prefs().readMic
 const key=[s.epoch,e.id,lang,e.word,e.meaning,compact].join('/')
 if(!clips.has(key)){
  if(clips.size>=8)clips.delete(clips.keys().next().value)
  const p=post('sound',{entry:e.id,lang,epoch:s.epoch,compact}).catch(err=>{clips.delete(key);throw err})
  clips.set(key,p)
 }
 return clips.get(key)
}
function prefetch(){
 if(!word())return
 const g=s.v.g
 for(const i of g.order.slice(g.order.indexOf(g.current)+1,g.order.indexOf(g.current)+3)){
  const e=s.v.words[g.slots[i].e]
  if(g.slots[i].state==='open')clip(e,'en').catch(()=>{})
 }
}
function cut(){
 playId++;preparing=false
 if(player)player.pause()
 if(playEnd)playEnd(false)
 player=null;meter=0;analyser=null
}
export function clearAudio(){
 ++loop;cancelAuto();cut();idleCapture();mute();clips.clear()
 if(output){output.close().catch(()=>{});output=null}
}
export function stopTurn(){
 const uncertain=speaking
 ++loop;cancelAuto();cut();idleCapture();reading=false
 const promise=seal
 seal=null
 return {uncertain,promise}
}
export function panel(open){
 modal=open
 if(open){
  ++loop;cancelAuto();cut();idleCapture()
  if(s.voiceMode==='pause')mute()
  if(s.voiceMode)listen()
 }else{
  if(s.voiceMode!=='pause')s.voiceMode=''
  if(playable()){if(s.mask)emit({action:'unmask'},now());sync();listen();if(task()?.method==='listen')pure()}
 }
}
async function audio(e,lang){
 cut();idleCapture();cancelAuto()
 const ticket=playId
 preparing=true
 status('正在准备发音…')
 try{
  const blob=await clip(e,lang)
  if(ticket!==playId)return false
  const a=player=new Audio(),url=URL.createObjectURL(blob)
  let mediaSource,localAnalyser
  a.src=url;a.playbackRate=prefs().rate;a.volume=prefs().volume
  try{
   if(prefs().outDevice){
    if(!a.setSinkId)throw Error('无法选择此输出设备，请重新选择。')
    await a.setSinkId(prefs().outDevice)
   }else{
    try{
     if(!output||output.state==='closed')output=new AudioContext()
     if(output.state==='suspended')await Promise.race([output.resume(),wait(150)])
     if(output.state==='running'&&ticket===playId){
      localAnalyser=analyser=output.createAnalyser();analyser.fftSize=256
      mediaSource=output.createMediaElementSource(a);mediaSource.connect(analyser).connect(output.destination)
     }
    }catch{}
   }
   if(ticket!==playId)return false
   const end=new Promise((resolve,reject)=>{
    playEnd=resolve;a.onended=()=>resolve(true);a.onerror=()=>reject(Error('无法播放这段发音。'))
   })
   idleCapture();preparing=false
   await a.play()
   if(ticket!==playId){a.pause();return false}
   lastPlay=performance.now()
   status('正在播放');wave()
   const complete=await end
   if(task()?.method==='listen'&&a.currentTime>0){
      api('time',{book:e.book,kind:'listen',seconds:Math.min(a.currentTime/a.playbackRate,60)}).catch(()=>{})
   }
   return complete
  }finally{
   mediaSource?.disconnect();localAnalyser?.disconnect();a.pause();a.onended=null;a.onerror=null;URL.revokeObjectURL(url)
   if(ticket===playId){player=null;playEnd=null;analyser=null;meter=0;wave()}
  }
 }finally{
  if(ticket===playId){
   preparing=false;unlock=performance.now()+115
   await wait(125)
   if(ticket===playId)listen()
  }
 }
}
export async function playSample(e,lang='en'){
 await audio(e,lang)
}
export async function replay(lang='en',requested=false){
 if(!word()||s.paused)return
 if(task().method==='listen')return pure()
 const id=now()
 try{
   const playing=audio(word(),lang),guard=intervention
   if(await playing&&id===now()){
    if(requested&&guard===intervention&&rehearse()&&delaySeconds()&&playable()){
      rehearsal=id
      listen()
    }
    sync();if(s.mask)emit({action:'unmask'},id)
   }
 }catch(e){if(id===now()){if(s.mask)emit({action:'unmask'},id);if(task()?.method==='recall'&&s.v.g.direction==='audio')emit({action:'fallback'},id);const noModel=s.voice==='error'
   const message=noModel?'本地模型未就绪，发音暂不可用':e.message
   status(message+(task()?.method==='read'?' · 可按 '+shortcut('confirm')+' 继续':''))
   toast(noModel?'发音与语音识别均不可用，可用文字和按键继续。':'发音不可用，可以使用文字或手动跟读。')}}
}
async function pure(){
 if(!listens())return
 const order=++loop,key=now(),e=word()
 const valid=()=>order===loop&&listens()&&now()===key
 async function gap(n){
  const till=performance.now()+n*1000
  status('纯听 · 间隔')
  do{await wait(70)}while(valid()&&(performance.now()<till||speaking||reading))
 }
 try{
   for(let i=0;i<prefs().listenTimes&&valid();i++){
    if(!await audio(e,'en')||!valid())return
    await gap(i===0?prefs().listenGap:1)
    if(i===0&&prefs().listenZh&&valid()){
     try{if(!await audio(e,'zh'))return;await gap(.5)}catch{if(valid())toast('中文音色不可用，继续播放英文。')}
    }
   }
   if(valid())emit({action:'listened'},key)
 }catch(e){if(valid()){onPause('此词没有可用发音，可跳过或改用文字。')}}
}
export function listenAgain(){
 if(!canHear())return
 listen();sync()
}
export function prepare(){
 started=performance.now();s.paused=false;modal=false
 if(!word()){mute(false);return}
 sync()
 const k=task().method
 if(k==='listen'){pure();return}
 if(!loaded()&&((k==='read'&&(s.stage!==3&&prefs().play||s.v.g.kind==='demo'))||(k==='recall'&&s.v.g.direction==='audio'))){
  replay()
 }else{listen();if(loaded())auto()}
 prefetch()
}
export async function feedback(manual=intervention){
 const k=now()
 sync()
 if(manual!==intervention){if(!player&&!preparing)listen();return}
 if(afterRead()&&s.stage===3&&prefs().play&&delaySeconds()!==.18){
  const playing=replay(),guard=intervention
  await playing
  if(guard!==intervention)return
 }
 if(k===now()&&playable()&&!busy()&&!preparing){listen();auto()}
}
export function showPrevious(text,confidence){
 const holder=$('.feedback')
 if(!holder||!playable()||!prefs().confidence||!Number.isInteger(confidence))return
 const label=document.createElement('div')
 label.className='last-read'
 label.textContent='上个词 '+text+' · 识别置信度 '+confidence+'/100'
 holder.append(label)
 setTimeout(()=>label.remove(),2250)
}
export function unpause(){
 s.paused=false;s.voiceMode=''
 if(task()?.method==='listen')pure()
 else{listen();sync();if(loaded())auto()}
}
