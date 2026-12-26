import {state as s,word,api,post} from './client.js'

let at=performance.now(),active=at,last=null
const totals=new Map()
function eligible(){
 return s.v&&s.h&&!s.paused&&!document.hidden&&word()&&['new','review','free','practice'].includes(s.v.g.kind)&&!document.querySelector('dialog[open]')
}
export function tick(engaged=false){
 const now=performance.now()
 if(last){
  const dt=(Math.min(now,active+60000)-at)/1000
  if(dt>0&&dt<6){
   const row=totals.get(last.id)||last
   row.seconds+=dt;totals.set(last.id,row)
  }
 }
 if(engaged)active=now
 const g=eligible()?s.v.g:null
 last=g?{id:g.id,kind:g.kind,book:g.book,seconds:0}:null
 at=now
}
export function flush(keep=false){
 tick()
 last=null
 const requests=[]
 for(const [k,o] of totals){
   if(!o.seconds)continue
   const args={kind:o.kind,book:o.book,seconds:Math.min(o.seconds,3600)}
   totals.delete(k)
   const id=crypto.randomUUID()
   const promise=keep?post('call',{cmd:'time',id,epoch:s.epoch,args},true):api('time',args,id)
   requests.push(promise.catch(()=>{}))
 }
 return Promise.all(requests)
}
setInterval(()=>tick(),1000)
setInterval(()=>{flush();tick()},15000)
for(const name of ['keydown','pointerdown'])document.addEventListener(name,()=>tick(true),true)
document.addEventListener('visibilitychange',()=>tick())
window.addEventListener('pagehide',()=>flush(true))
