"""Local recognition policy and a restartable, isolated Vosk worker."""
import base64, hashlib, json, math, os, queue, re, subprocess, sys, threading, time
from . import ROOT,ASSETS
from .store import need,Notice,pack
COMMANDS={k:k for k in ('next','previous','hint','repeat','pause','resume','save','skip','undo','confirm','cancel','finish')}
COMMANDS.update({'mastered':'master','remember':'remember','forgot':'forgot','not sure':'fuzzy','show':'reveal'})

def normalized(text):
    return ' '.join(text.lower().replace('’',"'").replace('-',' ').split())

def classify(heard,word,c,verified,read,commands):
    heard=normalized(heard)
    target=normalized(word)
    if not heard or not math.isfinite(c):return 'retry'
    if read and target:
        n=len(target.split())
        parts=heard.split()
        if len(parts)%n==0 and all(parts[i:i+n]==target.split() for i in range(0,len(parts),n)):return 'match'
    key=COMMANDS.get(heard)
    if not commands or not key:return 'retry'
    if c<(.91 if key in ('master','confirm','finish','forgot','remember','fuzzy','undo') else .78):return 'retry'
    if key=='master' and not verified:return 'retry'
    return key

def worker():
    from .decoder import Decoder
    data=json.loads((ASSETS/'models.json').read_text('utf8'))['en']['files']
    for key,h in data.items():
        if hashlib.sha256((ASSETS/'en'/key).read_bytes()).hexdigest()!=h:raise ValueError('model')
    decoder=Decoder()
    print('ready',flush=True)
    for line in sys.stdin.buffer:
        try:
            request=json.loads(line)
            word=normalized(request['word'])
            read=request['read']
            audio=base64.b64decode(request['pcm'])
            ok=bool(re.fullmatch("[a-z']+( [a-z']+)*",word)) and all(decoder.model_find_word(decoder.en,w.encode())>=0 for w in word.split())
            heard,c,_,_,_,verified,_=decoder.assess(audio,word,read and ok)
            action=classify(heard,word,c,verified,read and ok,request['commands'])
            if read and not ok and (action=='retry' or heard in word.split()):action='unknown'
            result=dict(action=action)
            if action=='match' and math.isfinite(c) and 0<=c<=1:
                result['confidence']=round(c*100)
            print(pack(result),flush=True)
        except Exception:
            print('{"action":"retry"}',flush=True)

class Recognition:
    def __init__(self):
        self.lock=threading.Lock()
        self.pending=threading.BoundedSemaphore(3)
        self.proc=None
        self.state='off'
        self.reload()
    def reload(self):
        with self.lock:
            if self.state in ('loading','ready'):return
            self.state='loading'
            threading.Thread(target=self._boot,daemon=True).start()
    def _boot(self):
        try:
            self.proc=subprocess.Popen([str(ROOT/'python/python.exe'),'-B','-X','utf8','-m','tingyin.speech'],
                stdout=subprocess.PIPE,stdin=subprocess.PIPE,stderr=subprocess.DEVNULL,cwd=ROOT,creationflags=subprocess.CREATE_NO_WINDOW)
            self.lines=queue.Queue()
            proc,lines=self.proc,self.lines
            def read():
                try:
                    for line in proc.stdout:lines.put(line.strip())
                finally:
                    lines.put(b'')
                    if self.proc==proc and self.state!='off':self.state='error'
            threading.Thread(target=read,daemon=True).start()
            if lines.get(timeout=30)!=b'ready':raise ValueError()
            self.state='ready'
        except Exception:self.close('error')
    def run(self,audio,word,read,commands,*,details=False):
        need(self.state=='ready','语音模型未就绪，可以按 F 手动确认。','NOMODEL')
        need(self.pending.acquire(False),'识别任务较多，请手动确认。','OVERLOAD')
        try:
            started=time.monotonic()
            with self.lock:
                need(time.monotonic()-started<2,'识别超时，请手动确认。','OVERLOAD')
                try:
                    line=pack(dict(word=word,read=read,commands=commands,pcm=base64.b64encode(audio).decode('ascii')))
                    self.proc.stdin.write(line.encode()+b'\n')
                    self.proc.stdin.flush()
                    r=json.loads(self.lines.get(timeout=6))
                    return r if details else r['action']
                except Exception:
                    self.close('error')
                    raise Notice('本地识别已暂停，可重试或按 F 继续。','NOMODEL')
        finally:self.pending.release()
    def close(self,status='off'):
        self.state=status
        if self.proc:
            try:self.proc.terminate()
            except OSError:pass

if __name__=='__main__':worker()
