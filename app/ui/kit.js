export const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)]
export const esc=v=>String(v??'').replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]))
const glyphs={
 home:'M3 10l9-7.4 9 7.4v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
 books:'M3 4h4v16H3zM8 4h4v16H8zM14 5l4-1 4 15-4 1zM4 8h2m3 8h2',
 cards:'M3 7h15v14H3zM7 3h14v14M7 12h7m-7 4h4',
 chart:'M3 3v18h18M8 16v-6m5 6V5m5 11v-4',
 settings:'M10 2h4l.6 2.5 2.2 1.2 2.4-.7 2 3.5-1.8 1.8v3.4l1.8 1.8-2 3.5-2.4-.7-2.2 1.2L14 22h-4l-.6-2.5-2.2-1.2-2.4.7-2-3.5 1.8-1.8v-3.4L2.8 8.5l2-3.5 2.4.7 2.2-1.2z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 moon:'M20.6 14.2A9 9 0 0 1 9.8 3.4a9 9 0 1 0 10.8 10.8Z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 calendar:'M4 5h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM7 3v4m10-4v4M3 10h18M7 14h2m4 0h2m-8 3h2',
 head:'M3 16v-4a9 9 0 0 1 18 0v4M3 13h4v7H5a2 2 0 0 1-2-2ZM21 13h-4v7h2a2 2 0 0 0 2-2Z',
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 1 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-3 0h6',
 micOff:'M9 5a3 3 0 0 1 6 0v6M9 9v3a3 3 0 0 0 4 3M5 10v2a7 7 0 0 0 12 5m2-4v-3M12 19v3m-3 0h6M2 2l20 20',
 speaker:'M3 9h4l5-4v14l-5-4H3ZM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 repeat:'M3 4v6h6M3.5 10a9 9 0 1 1 .7 6',
 back:'M21 12H3m7-7-7 7 7 7',arrow:'M3 12h18m-7-7 7 7-7 7',left:'M15 5l-7 7 7 7',right:'M9 5l7 7-7 7',down:'M6 9l6 6 6-6',
 check:'M4 12l5 5L20 6', close:'M5 5l14 14M5 19 19 5',plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 more:'M4 12h.25M12 12h.25M20 12h.25',expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',collapse:'M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3',
 tune:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 edit:'M4 16l12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
 play:'M7 4v16l13-8z',pause:'M8 5v14m8-14v14',
 star:'M12 2l3.1 6.5 7 1-5 5 1.1 7-6.2-3.4-6.2 3.4 1.1-7-5-5 7-1z',
 known:'M2 12l5 5L18 6M11 16l2 2 9-10',
 shuffle:'M3 6h3c5 0 6 12 11 12h4m-3-3 3 3-3 3M3 18h3q2 0 4-3M14 9q2-3 4-3h3m-3-3 3 3-3 3',
 wave:'M3 10v4m4-8v12m5-16v20m5-16v12m4-9v6',
 layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
 folder:'M2 6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2z',
 upload:'M3 15v5h18v-5M12 15V3M6 9l6-6 6 6',download:'M3 15v5h18v-5M12 3v12m-6-6 6 6 6-6',
 text:'M4 5h16M4 10h12M4 15h16M4 20h8',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
 dot:'M12 12h.01',undo:'M9 4L3 10l6 6M3 10h12a6 6 0 0 1 0 12',heart:'M12 21S2 15 2 8a5.3 5.3 0 0 1 10-2 5.3 5.3 0 0 1 10 2c0 7-10 13-10 13z',
 shield:'M12 2l8 3v6c0 6-5 9-8 11-3-2-8-5-8-11V5zM8 12l3 3 5-6',
 keyboard:'M2 5h20v14H2zM5 9h1m3 0h1m3 0h1m3 0h1M6 12h1m3 0h1m3 0h1m-7 3h8'
}
export const icon=(name,n=20,fill=false)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="'+(fill?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(name==='more'||name==='pause'?'3.2':'1.8')+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+glyphs[name]+'"/></svg>'
export const btn=(a,text,ic='',cl='',arg='',attr='')=>'<button type="button" class="'+cl+'" data-a="'+a+'" data-v="'+esc(arg)+'" '+attr+'>'+(ic?icon(ic,19):'')+text+'</button>'
export const ib=(a,label,ic,arg='',cl='')=>btn(a,'',ic,'ib '+cl,arg,'aria-label="'+esc(label)+'" title="'+esc(label)+'"')
export const pct=(v,n)=>Math.min(100,Math.max(0,n?100*v/n:0))
export const bar=(v,n)=>'<div class="bar"><i style="width:'+pct(v,n)+'%"></i></div>'
export function select(items,current){return Object.entries(items).map(([k,v])=>'<option value="'+esc(k)+'" '+(String(current)===k?'selected':'')+'>'+esc(v)+'</option>').join('')}
export const nameOf={new:'新词学习',review:'到期复习',free:'自由练习',practice:'临时练习',listen:'纯听模式',demo:'试学一词'}
export const modeOf={read:'沉浸跟读',recall:'主动回忆',listen:'纯听模式'}
export const marks={forgot:'忘记了',remember:'记得',fuzzy:'模糊',read:'跟读',listen:'纯听',star:'收藏',unstar:'取消收藏',master:'已掌握',restore:'恢复学习',tags:'修改标签',later:'暂时搁置',convert:'转换任务',legacy:'旧版记录',edit:'修改词条',wake:'解除搁置',reset:'重置进度'}
export function toast(text,action='',label='撤销',duration=3400){
 let el=$('#toast');clearTimeout(toast.timer);el.innerHTML='<span>'+esc(text)+'</span>'+(action?btn(action,label,'','link'):'');el.hidden=false
 toast.timer=setTimeout(()=>el.hidden=true,duration)
}
export function hideToast(){ $('#toast').hidden=true }
export function dialog(title,body,foot='',wide=''){
 let d=$('#modal');d.className=wide
 d.innerHTML='<div class="dhead"><h2 id="modal-title">'+esc(title)+'</h2>'+ib('close','关闭','close')+'</div><div class="dbody">'+body+'</div>'+(foot?'<div class="dfoot">'+foot+'</div>':'')
 if(!d.open)d.showModal()
 d.querySelector('.dbody').scrollTop=0
}
export const close=()=>$('#modal').close()
export function drawWave(){
 const node=$('#seascape')
 if(!node)return
 const ctx=node.getContext('2d'),w=node.width,h=node.height
 ctx.clearRect(0,0,w,h)
 const dark=document.documentElement.dataset.theme==='dark'
 ctx.lineWidth=1.55
 const g=ctx.createLinearGradient(0,0,w,0)
 for(const [p,a] of [[0,0],[.19,.08],[.49,.42],[.8,.7],[1,.52]])g.addColorStop(p,'rgba('+(dark?'104,222,192':'37,150,122')+','+a+')')
 ctx.strokeStyle=g
 for(let i=0;i<=48;i++){
  const f=i/48
  ctx.beginPath()
  for(let j=0;j<=490;j++){
   const x=j/490
   const y=.56+.115*Math.sin(10*x-1.4+f*2)+.255*Math.sin(7.9*x-1.8-f*1.5)*Math.exp(-Math.pow((x-.76)/.33,2))+.15*Math.cos(12*x+.9+f*3)*x+.25*(f-.5)
   if(!j)ctx.moveTo(0,y*h);else ctx.lineTo(x*w,y*h)
  }
  ctx.stroke()
 }
}
