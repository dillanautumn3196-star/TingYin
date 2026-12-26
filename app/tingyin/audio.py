"""Recorded samples first, then local Windows voices only."""
import threading,subprocess
from functools import lru_cache
from . import ROOT, ASSETS
from .store import unpack,need,Notice
WORDS=unpack((ASSETS/'words.json').read_text('utf8'))
LESSONS=unpack((ASSETS/'lessons.json').read_text('utf8'))
EXTRA={e['word']:e for rows in LESSONS.values() for e in rows}
SPEAK=threading.BoundedSemaphore(2)

@lru_cache(maxsize=48)
def pronounce(lang,text,word):
    need(lang in ('zh','en'),'不支持的语言。')
    key=word.lower()
    meaning=WORDS[key][1] if key in WORDS else EXTRA.get(key,{}).get('meaning')
    if meaning and (lang=='en' or text==meaning):
        path=ASSETS/'audio'/(key+('-zh' if lang=='zh' else '')+'.wav')
        if path.is_file():return path.read_bytes()
    with SPEAK:
        try:
            res=subprocess.run([str(ROOT/'runtime/VoiceHost.exe'),lang],input=text.encode(),
                   stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=9,creationflags=subprocess.CREATE_NO_WINDOW)
            if res.returncode==0 and res.stdout[:4]==b'RIFF':return res.stdout
        except (OSError,subprocess.TimeoutExpired):pass
    raise Notice('本机缺少可用的'+('英文' if lang=='en' else '中文')+'发音。','NOAUDIO')

def audio_for(lib,epoch,entry,lang):
    with lib.lock:
        need(epoch==lib.epoch,'数据已更新，请刷新页面。','EPOCH')
        e=lib.entry(entry)
    return pronounce(lang,e['meaning'] if lang=='zh' else e['word'],e['word'])
