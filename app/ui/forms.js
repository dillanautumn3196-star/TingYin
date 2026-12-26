import {$,$$,esc,btn,ib,select,icon,dialog,close,toast} from './kit.js'
import {state as s} from './client.js'
export const footer=(a,label,cl='primary',v='')=>btn('close','取消','','secondary')+btn(a,label,'',cl,v)
export const input=(id,value='',attr='',type='text')=>`<input id="${id}" type="${type}" value="${esc(value)}" ${attr}>`
export const num=(id,value,min,max)=>input(id,value,'min="'+min+'" max="'+max+'" step="1"','number')
export const choose=(id,items,value)=>`<select id="${id}">${select(items,value)}</select>`
export const field=(title,control,tip='')=>`<label class="field"><span>${esc(title)}</span>${control}${tip?'<small>'+esc(tip)+'</small>':''}</label>`
export const toggle=(id,v)=>`<input class="toggle" id="${id}" type="checkbox" ${v?'checked':''}>`
export const row=(title,tip,right)=>`<label class="option"><div><b>${esc(title)}</b>${tip?'<small>'+esc(tip)+'</small>':''}</div>${right}</label>`
export const grid=(...items)=>'<div class="grid">'+items.join('')+'</div>'
export const opt=(a,label,tip,ic,v='',cl='')=>`<button class="option choose ${cl}" data-a="${a}" data-v="${esc(v)}"><i class="tile">${icon(ic,20)}</i><div><b>${esc(label)}</b>${tip?'<small>'+esc(tip)+'</small>':''}</div>${icon('right',17)}</button>`
export const note=t=>'<p class="note">'+esc(t)+'</p>'
export const titles={word:'英文',ipa:'音标',pos:'词性',meaning:'中文释义',example:'英文例句',translation:'例句翻译',category:'分类'}
export const fields=Object.keys(titles)
export const idList=()=>s.h.books.filter(b=>!b.archived)
export const pickBook=()=>btn('switch',esc(s.h.book?.name||'选择词书')+icon('down',16),'book','book-pick')
export const get=id=>$('#'+id)?.value?.trim()??''
export const number=id=>Number($('#'+id)?.valueAsNumber)
export const checked=id=>!!$('#'+id)?.checked
export const daysFrom=n=>{let d=new Date(s.h.day+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
export function ensure(x,message){if(!x)throw Object.assign(Error(message),{code:'INPUT'})}
export function download(blob,name){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(blob)
 a.download=name.replace(/[<>:"/\\|?*]/g,'-');a.click();setTimeout(()=>URL.revokeObjectURL(a.href),9000)
}
export async function file64(file){
 ensure(file,'请选择文件。');ensure(file.size<=40*1024*1024,'文件过大，请分批导入。')
 return new Promise((ok,no)=>{
  const r=new FileReader();r.onload=()=>ok(r.result.split(',')[1]);r.onerror=()=>no(r.error);r.readAsDataURL(file)
 })
}
export function pages(current,count,pageSize,a){
 let pages=Math.ceil(count/pageSize)
 if(pages<=1)return ''
 return `<div class="pager">${current>0?ib(a,'上一页','left',current-1):''}<span>${current+1} / ${pages}</span>${current<pages-1?ib(a,'下一页','right',current+1):''}</div>`
}
export const selected=(x)=>x?' selected':''
export const tagItems=text=>[...new Set(text.split(/[，,、\n]/).map(t=>t.trim()).filter(Boolean))]
export function ask(title,message,action,value,label='确认',danger=false){
 dialog(title,'<p>'+esc(message)+'</p>',footer(action,label,'primary'+(danger?' danger':''),value))
}
export function dlWords(rows,name){
 function q(str){return (String(str??'').match(/^[=+@-]/)?"'":'')+String(str??'').replace(/[\t\r\n]/g,' ')}
 const raw=[fields.join('\t'),...rows.map(e=>fields.map(k=>q(e[k])).join('\t'))].join('\r\n')
 download(new Blob(['\ufeff'+raw],{type:'text/tab-separated-values;charset=utf-8'}),name+'.tsv')
}
