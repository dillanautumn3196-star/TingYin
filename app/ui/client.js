export const win=crypto.randomUUID()
const token=document.querySelector('[name=app-token]').content
export const state={epoch:null,v:null,h:null,voice:'loading',view:'home',book:null,paused:false,turned:false,hint:false,example:false,returnTo:[],reveal:false}
export async function post(path,payload,keepalive=false){
 let r
 try{
  r=await fetch('/'+path,{method:'POST',headers:{'X-Window':win,'X-Tingyin':token,'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive})
 }catch{throw Object.assign(Error('本机程序没有响应，请确认听音仍在运行。'),{code:'OFFLINE'})}
 if((path==='sound'||path==='export')&&r.ok)return r.blob()
 let body
 try{body=await r.json()}catch{throw Object.assign(Error('窗口连接已过期，请重新打开听音。'),{code:'OFFLINE'})}
 if(!r.ok)throw Object.assign(Error(body.error||'操作未完成。'),{code:body.code})
 return body
}
export async function api(cmd,args={},id=crypto.randomUUID()){
 const p={cmd,args,epoch:state.epoch,id,pauseId:state.pauseId}
 try{return await post('call',p)}
 catch(e){if(e.code==='OFFLINE'){await new Promise(r=>setTimeout(r,250));return await post('call',p)}throw e}
}
export const prefs=()=>state.h.prefs
export const current=()=>state.v?.g.slots[state.v.g.current]
export const word=()=>state.v?.words[current()?.e]
export const task=()=>state.v?.g.tasks[current()?.e]
export const target=()=>({gid:state.v.g.id,turn:state.v.g.turn,slot:state.v.g.current})
export async function boot(take=false){
 const r=await post('boot',{take})
 state.fault=r.fault||''
 if(r.fault){Object.assign(state,{epoch:r.epoch,h:{prefs:{theme:'light',motion:true},day:''}});return}
 Object.assign(state,{epoch:r.epoch,pauseId:r.pauseId,voice:r.voice,h:r.home,book:r.home.book?.id,version:r.version})
}
export async function refresh(book=state.book){
 state.h=await api('home',{book});state.book=state.h.book?.id
}
export async function preferences(patch){
 const r=await api('prefs',{patch})
 state.h.prefs=r.prefs;return r.prefs
}
