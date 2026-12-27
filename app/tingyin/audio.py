"""Recorded samples first, then local Windows voices only."""
import io, threading, subprocess, wave, hashlib
from functools import lru_cache
from . import ROOT, ASSETS
from .store import unpack,need,Notice
CLIPS=unpack((ASSETS/'clips.json').read_text('utf8'))
SPEAK=threading.BoundedSemaphore(2)

@lru_cache(maxsize=48)
def pronounce(lang,text,word):
    need(lang in ('zh','en'),'不支持的语言。')
    key=hashlib.sha256((lang+'\0'+(text.lower() if lang=='en' else text)).encode()).hexdigest()
    if key in CLIPS:
        path=ASSETS/'audio'/CLIPS[key]
        if path.is_file():return path.read_bytes()
    with SPEAK:
        try:
            res=subprocess.run([str(ROOT/'runtime/VoiceHost.exe'),lang],input=text.encode(),
                   stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,timeout=9,creationflags=subprocess.CREATE_NO_WINDOW)
            if res.returncode==0 and res.stdout[:4]==b'RIFF':return res.stdout
        except (OSError,subprocess.TimeoutExpired):pass
    raise Notice('本机缺少可用的'+('英文' if lang=='en' else '中文')+'发音。','NOAUDIO')

def compact_silence(data):
    """Cut only complete zero-valued PCM frames at the edges. Keep real
    samples, internal pauses and the original cached audio untouched."""
    try:
        with wave.open(io.BytesIO(data),'rb') as source:
            if source.getsampwidth()!=2 or source.getcomptype()!='NONE':return data
            params=source.getparams()
            samples=source.readframes(source.getnframes())
        frame=params.nchannels*params.sampwidth
        keep=int(params.framerate*.032)
        first=max(0,(len(samples)-len(samples.lstrip(b'\0')))//frame-keep)
        last=max(0,(len(samples)-len(samples.rstrip(b'\0')))//frame-keep)
        if not first+last or first+last>=params.nframes:return data
        result=io.BytesIO()
        with wave.open(result,'wb') as dest:
            dest.setparams(params)
            dest.writeframes(samples[first*frame:len(samples)-last*frame])
        return result.getvalue()
    except (wave.Error,EOFError,ValueError):
        return data

def audio_for(lib,epoch,entry,lang,compact=False):
    with lib.lock:
        need(epoch==lib.epoch,'数据已更新，请刷新页面。','EPOCH')
        e=lib.entry(entry)
    raw=pronounce(lang,e['meaning'] if lang=='zh' else e['word'],e['word'])
    return compact_silence(raw) if compact and lang=='en' else raw
