import {$,$$,esc,btn,ib,icon,dialog,close,toast} from './kit.js'
import {input,num,toggle,choose,field,opt,note,row,grid,footer,download,file64,ensure,get,checked} from './forms.js'
import {state as s,prefs,api,post,preferences} from './client.js'
import {shell,theme} from './views.js'
import {playSample} from './media.js'
let restoreArgs=null,old=null,diag=null,cfg='study',lastKey=0
const voiceText=()=>({ready:'本地模型已就绪',loading:'模型加载中',error:'模型不可用',off:'语音已停用'})[s.voice]||'准备中'
const section=(title,body)=>'<h2 class="pref-title">'+title+'</h2><section class="card settings-list">'+body+'</section>'
const autoName=p=>!p.commands&&!p.readMic?'手动操控':p.readMic&&!p.commands?'开麦跟读':p.commands&&!p.readMic?'仅语音口令':p.readDelay?'全语音跟读':'自由混合'
const pace=p=>!p.readMic||!p.readDelay?'手动前进':p.readDelay===.18?'跟读后快速前进':'跟读后 '+p.readDelay+' 秒前进'
export function settings(){
 const p=prefs()
 const tabs=[['study','学习与外观'],['sound','语音与音频'],['data','数据与备份']]
 let view=''
 if(cfg==='study'){
  view=section('学习偏好',
   (s.book?opt('plan','学习计划',s.h.book.name+' · 每天新学 '+s.h.book.plan.daily+' 词，复习上限 '+s.h.book.plan.cap+' 词','calendar'):'')+
   opt('controls','操控与节奏',autoName(p)+' · '+pace(p),'tune')+
   opt('keys','快捷键与语音口令','更改常用按键，查看可用口令','keyboard'))+
   section('外观',row('主题','切换时沿用当前进度',choose('appearance',{light:'浅色',dark:'深色',auto:'跟随系统'},p.theme))+
   row('专注显示','学习时自动收起次要工具栏',toggle('focusOpt',p.focus))+
   row('动态声波','根据声音变化，关闭后仅显示状态',toggle('motionOpt',p.motion)))+
   section('本地数据',opt('backup','创建本地备份','立即保存完整词书、计划和学习记录','download')+
   opt('backups','管理备份与恢复','查看本机快照，导出到其他位置或恢复数据','folder'))
 }else if(cfg==='sound'){
  view=section('发音与麦克风',
   opt('devices','音频设备','选择播放和录音设备，试听示范音','head')+
   row('音量','仅调整听音的播放音量',input('volume',Math.round(p.volume*100),'min="0" max="100" step="1"','range'))+
   row('语速','用于单词发音和纯听',choose('rate',Object.fromEntries([.7,.8,.9,1,1.1,1.2,1.3,1.5].map(k=>[k,k+' ×'])),p.rate))+
   row('显示识别置信度','跟读匹配后显示模型对识别文字的把握程度。仅供参考，不评价发音，也不影响进度。',toggle('confOpt',p.confidence))+
   opt('controls','跟读识别与口令','点击开麦才开始采集，录音不写入磁盘','mic'))+
   section('纯听模式',row('英文次数','每个单词的播放次数',choose('listenTimes',{1:'1 次',2:'2 次',3:'3 次'},p.listenTimes))+
   row('播放中文释义','英文播放之后加入中文',toggle('listenZh',p.listenZh))+
   row('首次播放后停留','给自己留出回忆时间',choose('listenGap',{0:'不停留',1:'1 秒',2:'2 秒',3:'3 秒',5:'5 秒',8:'8 秒'},p.listenGap))+
   row('允许后台播放','仅限纯听，切到后台时始终关闭麦克风',toggle('background',p.background)))
 }else{
  view=section('备份与迁移',opt('backup','创建本地备份','完整备份包括词书、进度、历史和偏好','download')+
  opt('backups','管理备份与恢复','查看本机快照，导出或选择 .tybak 备份','folder')+
  opt('migrate','迁入旧版记录','从 0.7 系列程序导出的完整进度 JSON','upload')+
  opt('openFolder','打开本地数据目录','程序更新后保留此处的数据库','folder'))+
  section('运行状态',opt('diagnose','本地诊断',voiceText()+' · 隐私信息不会自动上传','shield')+
  opt('reloadVoice','检查离线语音','模型异常时重新加载，不影响手动使用','repeat'))+
  note('每天首次写入前自动保存一份快照，保留最近七天。手动备份不会自动清理。建议将重要备份另存到其他磁盘。')
 }
 return shell(`<div class="tabs settings-tabs">${tabs.map(([k,t])=>btn('settingsTab',t,'',cfg===k?'selected':'',k)).join('')}</div>${view}
 <div class="about">听音　${esc(s.version)}　·　Windows 离线版</div>`)
}
export function recovery(){
 return `<section class="empty"><img src="/logo.svg" width="54"><h2>需要恢复本地数据</h2><p>${esc(s.fault)}</p>${btn('backups','选择备份','folder','primary')} ${btn('openFolder','打开数据目录','','secondary')}</section>`
}
export function setupSettingsChange(run){
 document.addEventListener('change',ev=>{
  if(s.view!=='settings'||$('#modal').open)return
  const el=ev.target
  const key=({appearance:'theme',confOpt:'confidence',motionOpt:'motion',focusOpt:'focus',volume:'volume',rate:'rate',listenZh:'listenZh',listenTimes:'listenTimes',listenGap:'listenGap',background:'background'})[el.id]
  if(!key)return
  let value=el.type==='checkbox'?el.checked:el.value
  if(key==='volume')value=+value/100
  if(['rate','listenTimes','listenGap'].includes(key))value=+value
  run('applySetting',{[key]:value})
 })
 matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(s.h?.prefs.theme==='auto')theme()})
}
const when=f=>f.name.startsWith('daily-')?'每日快照':f.name.startsWith('before-restore')?'上次恢复之前':f.name.startsWith('before-')?'上次变更之前':'手动备份'
const bytes=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB'
function pickFile(fn){
 const file=$('#loadFile')
 file.onchange=async()=>{
  if(!file.files[0])return
  try{await fn(file.files[0])}catch(e){
   const msg=document.createElement('p')
   msg.className='dialog-error';msg.textContent=e.message;$('.dbody')?.prepend(msg)
  }
  file.value=''
 }
}
async function backups(){
 const {items}=await api('backups')
 dialog('管理备份与恢复',note('恢复前会核对内容。已有可读数据库时，会额外保留恢复前的版本。')+
  '<input type="file" id="loadFile" accept=".tybak" hidden>'+
  (items.length?items.map(f=>`<div class="between backup-file"><div><b>${when(f)}</b><small>${f.time} · ${bytes(f.size)}</small></div><div class="row mini">${ib('downloadBackup','导出此备份','download',f.name)}${btn('inspectBackup','恢复','','secondary',f.name)}</div></div>`).join(''):note('此处还没有备份，请从其他位置选择。')),
  btn('fromFile','选择外部备份','upload','primary'))
 pickFile(async f=>inspect({data:await file64(f)}))
}
async function inspect(args){
 const r=await api('inspectBackup',args)
 restoreArgs={...args,ticket:r.ticket}
 dialog('恢复至 '+r.created.replace('T',' '),note('完整性检查通过。备份包含 '+r.books+' 本词书、'+r.entries+' 个词义、'+r.events+' 条历史。')+'<p>将用这份备份替换所有当前进度与设置。恢复完成后回到首页。</p>',footer('applyBackup','确认恢复','primary danger'))
}
async function devices(){
 const d=await navigator.mediaDevices.enumerateDevices()
 const items=kind=>Object.fromEntries([['','跟随 Windows 默认设备'],...d.filter(x=>x.kind===kind&&x.deviceId&&x.deviceId!=='default').map((x,i)=>[x.deviceId,x.label||'设备 '+(i+1)])])
 dialog('音频设备',field('麦克风',choose('micDevice',items('audioinput'),prefs().micDevice))+
  field('播放设备',choose('outDevice',items('audiooutput'),prefs().outDevice))+
  note('如未列出设备，请先在学习页点击开麦并允许权限。试听使用当前已保存的设备。'),
  btn('testSound','试听','speaker','quiet')+footer('saveDevices','保存'))
}
async function migration(){
 dialog('迁入旧版记录',note('在旧版听音导出完整进度 JSON，再选择这个文件。迁入的词书单独保存，不覆盖现有词书。')+
  '<input type="file" id="loadFile" accept=".json" hidden><p>旧版的未匹配不算遗忘，熟练状态不自动转为掌握。保留原到期日。缺少旧版跟读明细的词不会补造跟读次数。</p>',footer('fromFile','选择旧版备份'))
 pickFile(async f=>{
  ensure(f.size<=8*1024*1024,'文件过大，请检查是否为完整旧版备份。')
  const data=JSON.parse((await f.text()).replace(/^\uFEFF/,''))
  const p=await api('migration',{data})
  old={data,ticket:p.ticket}
  dialog('核对旧版进度',note(p.existing?'这份备份已经迁入，无需再次导入。':'将新增 '+p.books+' 本独立词书，共 '+p.entries+' 个词义。')+
    `<p>已学 ${p.learned} 词，收藏 ${p.starred} 词，已掌握 ${p.mastered} 词，未完学习组 ${p.sessions} 组。</p>
    <p>每日新学 ${Number(p.daily)} 词，复习上限 ${Number(p.cap)} 词。原组中可继续的词按原顺序排入，超出上限的词可后续学习。旧版总时长单独留存，不分摊到词书。</p>`,
    p.existing?btn('close','知道了','','secondary'):footer('applyMigration','确认迁入'))
 })
}
export const settingsActs='settingsTab applySetting backup backups downloadBackup fromFile inspectBackup applyBackup migrate applyMigration diagnose exportInfo openFolder reloadVoice devices saveDevices testSound'.split(' ')
export async function settingAction(a,val,ctx){
 switch(a){
 case 'settingsTab':cfg=val;ctx.render();return
 case 'applySetting':await preferences(val);theme();return
 case 'backup':{
  const result=await api('backup')
  toast('完整备份已保存','backups','查看备份');return
 }
 case 'backups':return backups()
 case 'inspectBackup':return inspect({name:val})
 case 'fromFile':$('#loadFile').click();return
 case 'downloadBackup':{
  const blob=await post('export',{name:val});download(blob,val);return
 }
 case 'applyBackup':{
  const r=await api('restore',restoreArgs)
  s.epoch=r.epoch;restoreArgs=null
  close();await ctx.init();toast('已恢复 '+r.books+' 本词书');return
 }
 case 'migrate':return migration()
 case 'applyMigration':{
  const r=await api('migrate',old);old=null
  await ctx.nav('books',r.book);toast('旧版进度已迁入独立词书');return
 }
 case 'devices':return devices()
 case 'saveDevices':await preferences({outDevice:get('outDevice'),micDevice:get('micDevice')});close();toast('音频设备已保存');return
 case 'testSound':{
   const e=(await api('entries',{book:s.book})).rows[0]
   ensure(e,'请先添加单词。')
   return playSample(e)
 }
 case 'openFolder':return post('folder',{})
 case 'reloadVoice':s.voice=(await post('reload',{})).voice;ctx.render();toast(voiceText());return
 case 'diagnose':{
  diag=await post('health',{});s.voice=diag.speech
  dialog('本地运行诊断',row('软件版本','Windows',esc(diag.version))+row('语音识别','离线英语',voiceText())+
   row('数据库','版本 '+diag.dataVersion,bytes(diag.size))+row('本地备份','',diag.backups+' 份')+
   note('只包括上面的运行信息，不包含单词、录音、设备名称或账号信息。'),btn('exportInfo','导出诊断信息','download','secondary'));return
 }
 case 'exportInfo':download(new Blob([JSON.stringify(diag,null,2)],{type:'application/json'}),'TingYin-diagnostics.json');close();return
 }
}
