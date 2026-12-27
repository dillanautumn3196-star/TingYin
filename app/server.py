"""Windows offline host for 听音. Only the application page can send commands."""
import json, os, sys, secrets, mimetypes, threading, time, re, sqlite3, urllib.request
import webbrowser, traceback, subprocess, ctypes
from http.server import ThreadingHTTPServer,BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse
from tingyin import ROOT,ASSETS,VERSION,PROFILE
from tingyin.speech import Recognition
from tingyin.desktop import launch,monitor,selfcheck,power_events
from tingyin.audio import audio_for
import base64
from tingyin.app import Library, Notice
from tingyin.store import need,pack,unpack
os.chdir(ROOT)
TOKEN=secrets.token_urlsafe(32)
BUILD='TingYin-Windows-1-2-preview'
class Lease:
    def __init__(self):
        self.lock=threading.RLock()
        self.client=None
        self.ping=time.monotonic()
    def claim(self,client,take=False):
        with self.lock:
            if client!=self.client:
                need(take or not self.client or time.monotonic()-self.ping>15,'听音已在另一个窗口运行。','BUSY')
                self.client=client
            self.ping=time.monotonic()

class Web(ThreadingHTTPServer):
    daemon_threads=True
    request_queue_size=40
    def setup_app(self,folder,test):
        self.visited=False
        self.pause_id=0
        self.folder=folder
        self.test=test
        self.host='127.0.0.1:'+str(self.server_address[1])
        self.url='http://'+self.host
        self.lease=Lease()
        self.lib=Library(folder)
        self.voice=Recognition()
    @property
    def state(self):return self.voice.state
    def require_awake(self,data):
        need(data.get('pauseId')==self.pause_id,'电脑已锁定或休眠，请确认设备后继续。','PAUSED')
    def dispatch(self,api,data,client):
        if api=='boot':
            self.lease.claim(client,data.get('take') is True)
            self.visited=True
            if self.lib.fault:return dict(epoch=self.lib.epoch,fault=self.lib.fault,voice=self.state,version=VERSION)
            return dict(home=self.lib.handle('home'),pauseId=self.pause_id,epoch=self.lib.epoch,voice=self.state,version=VERSION)
        with self.lease.lock:
            need(self.lease.client==client,'请在当前听音窗口中继续。','BUSY')
            self.lease.ping=time.monotonic()
            if api=='bye':
                self.lease.client=None
                return {}
        if api=='ping':
            return dict(day=self.lib.today(),pauseId=self.pause_id,epoch=self.lib.epoch,voice=self.state)
        if api=='export':
            return self.lib.backup_bytes(data['name'])
        if api=='folder':
            if not self.test:os.startfile(self.folder)
            return dict(ok=True)
        if api=='health':
            return dict(version=VERSION,speech=self.state,dataVersion=1,
                        size=self.lib.path.stat().st_size if self.lib.path.is_file() else 0,
                        backups=len(self.lib.backup_list()['items']),store='error' if self.lib.fault else 'ok')
        if api=='reload':
            self.voice.reload()
            return dict(voice=self.state)
        if api=='sound':
            return audio_for(self.lib,data['epoch'],int(data['entry']),data['lang'],data.get('compact') is True)
        if api=='voice':
            self.require_awake(data)
            need(self.lib.epoch==data['epoch'],'窗口已过期。','EPOCH')
            attempt=data['attempt']
            word,read,cmds=self.lib.audio_target(attempt)
            pcm=base64.b64decode(data['pcm'],validate=True)
            need(800<=len(pcm)<=220000 and len(pcm)%2==0,'请重新跟读。')
            # Rehearsing a credited word still needs the word in the grammar.
            # This kind of recognition can never create a second credit.
            again=not read and data.get('rehearse') is True and not (cmds and word.strip().lower()=='next')
            decoded=self.voice.run(pcm,word,read or again,cmds,details=True)
            if again and decoded['action']=='match':decoded={'action':'reheard'}
            with self.lease.lock:
                need(client==self.lease.client and self.lib.epoch==data['epoch'],'窗口已切换。','STALE')
                self.require_awake(data)
                result=self.lib.settle(attempt,decoded['action'],float(data.get('duration',0)))
                if result.get('active') and result['action']=='match' and 'confidence' in decoded:
                    result['confidence']=decoded['confidence']
                return result
        if api=='call':
            cmd=data['cmd']
            need(isinstance(cmd,str) and not cmd.startswith('_'),'无效的请求。')
            with self.lease.lock:
                need(self.lease.client==client,'请在当前听音窗口中继续。','BUSY')
                if cmd in ('seal','start','action'):self.require_awake(data)
                return self.lib.handle(cmd,request_id=data.get('id'),epoch=data['epoch'],**data.get('args',{}))
        raise Notice('不支持此操作。')

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def setup(self):
        super().setup()
        self.connection.settimeout(15)
    def send(self,b=b'',kind='text/plain; charset=utf-8',status=200,save=None):
        self.send_response(status)
        self.send_header('Content-Type',kind)
        self.send_header('Content-Length',str(len(b)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        if save:self.send_header('Content-Disposition','attachment; filename="'+save+'"')
        self.end_headers()
        try:self.wfile.write(b)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):pass
    def json(self,v,status=200):
        self.send(pack(v).encode(),'application/json; charset=utf-8',status)
    def do_GET(self):
        if self.headers.get('Host')!=self.server.host:return self.send(status=403)
        path=urlparse(self.path).path
        if path=='/health':return self.send(BUILD.encode())
        if path in ('/','/index.html'):
            h=(ROOT/'ui/index.html').read_text(encoding='utf8').replace('@@TOKEN@@',TOKEN)
            return self.send(h.encode(),'text/html; charset=utf-8')
        if re.fullmatch('/[a-zA-Z0-9_-]+[.](js|css|svg)',path):
            f=ROOT/'ui'/path[1:]
            if f.is_file():
                kind={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'}[f.suffix]
                return self.send(f.read_bytes(),kind)
        if re.fullmatch('/audio/[a-zA-Z-]+[.]wav',path):
            f=ASSETS/path[1:]
            if f.is_file():return self.send(f.read_bytes(),'audio/wav')
        self.send(status=404)
    def do_POST(self):
        s=self.server
        if self.headers.get('Host')!=s.host or self.headers.get('Origin')!=s.url or self.headers.get('X-Tingyin')!=TOKEN:
            return self.send(status=403)
        client=self.headers.get('X-Window','')
        try:
            need(bool(re.fullmatch(r'[\w-]{8,80}',client)),'窗口标识已过期。')
            n=int(self.headers.get('Content-Length','0'))
            need(0<n<=64000000,'文件为空或太大。')
            raw=self.rfile.read(n)
            api=self.path.lstrip('/')
            data=json.loads(raw)
            need(isinstance(data,dict),'输入无效。')
            result=s.dispatch(api,data,client)
            if api=='sound':return self.send(result,'audio/wav')
            if api=='export':return self.send(result,'application/octet-stream')
            return self.json(result)
        except Notice as ex:return self.json(dict(error=str(ex),code=ex.code),409)
        except (sqlite3.Error,OSError) as ex:
            if s.test:traceback.print_exc()
            self.json(dict(error='数据未能保存，请检查本机磁盘空间和读写权限。',code='DISK'),503)
        except Exception:
            if s.test:traceback.print_exc()
            self.json(dict(error='处理未完成，请检查输入并重试。',code='FAILED'),400)

def checked_host(addr,folder):
    server=Web(addr,Handler)
    server.setup_app(folder,True)
    return server

def main():
    if '--check' in sys.argv:return selfcheck(checked_host)
    test=len(sys.argv)==4 and sys.argv[1]=='--test'
    folder=Path(sys.argv[2]).resolve() if test else Path(os.environ['LOCALAPPDATA'])/PROFILE/'data'
    port=int(sys.argv[3]) if test else 18768
    try:host=Web(('127.0.0.1',port),Handler)
    except OSError:
        if test:raise
        url='http://127.0.0.1:'+str(port)
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url+'/health',timeout=2) as reply:
            if reply.read(60)==BUILD.encode():return launch(url,folder,duplicate=True)
        raise Notice('电脑本地端口被占用，请关闭其他听音窗口后再试。')
    with host:
        host.setup_app(folder,test)
        if not test:
            threading.Thread(target=power_events,args=(host,),daemon=True).start()
            proc=launch(host.url,folder)
            threading.Thread(target=monitor,args=(host,proc),daemon=True).start()
        try:host.serve_forever(poll_interval=.3)
        finally:host.voice.close();host.lib.close()

if __name__=='__main__':
    try:main()
    except Exception as ex:
        if '--test' in sys.argv or '--check' in sys.argv:raise
        msg=str(ex) if isinstance(ex,Notice) else '启动失败，原有数据已保留。请检查文件是否完整、数据目录能否写入。'
        ctypes.windll.user32.MessageBoxW(0,msg,'听音',16)
