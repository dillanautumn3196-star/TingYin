import {prefs} from './client.js'
export const keyDefs={next:['下一词','ArrowRight'],recent:['回看','ArrowLeft'],confirm:['已跟读并继续','F'],sound:['重听','R'],star:['收藏','S'],master:['已掌握','M'],reveal:['揭晓答案','Enter'],pause:['暂停或继续','Space'],forgot:['忘记了','1'],fuzzy:['模糊','2'],remember:['记得','3']}
export const pretty=k=>({ArrowRight:'→',ArrowLeft:'←',ArrowUp:'↑',ArrowDown:'↓',Space:'空格'}[k]||k)
export const shortcut=command=>pretty(prefs().hotkeys[command]||keyDefs[command][1])
