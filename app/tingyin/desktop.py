"""Desktop lifecycle. One local browser profile; no extensions or system-wide changes."""
import os, ctypes, subprocess, threading, shutil, time, webbrowser, tempfile
from ctypes import wintypes as wt
from pathlib import Path
from .store import pack,need,Notice
from . import PROFILE,WINDOW_TITLE

def browser():
    for supplier in (r'Google\Chrome\Application\chrome.exe',r'Microsoft\Edge\Application\msedge.exe'):
        for key in ('ProgramFiles','ProgramFiles(x86)','LOCALAPPDATA'):
            if key not in os.environ:continue
            f=Path(os.environ[key])/supplier
            if f.is_file():return f

def args(path):
    return [str(browser()),'--user-data-dir='+str(path),'--no-first-run','--no-default-browser-check','--disable-sync',
            '--disable-background-networking','--disable-extensions','--disable-component-update','--disable-background-mode',
            '--disable-session-crashed-bubble','--disable-features=msEdgeFirstRunExperience']

def foreground():
    user=ctypes.windll.user32
    wins=[]
    @ctypes.WINFUNCTYPE(wt.BOOL,wt.HWND,wt.LPARAM)
    def visit(w,_):
        if user.IsWindowVisible(w):
            title=ctypes.create_unicode_buffer(512)
            user.GetWindowTextW(w,title,512)
            if title.value==WINDOW_TITLE:wins.append(w)
        return True
    user.EnumWindows(visit,0)
    if not wins:return False
    w=wins[0]
    if user.IsIconic(w):user.ShowWindow(w,9)
    user.SetForegroundWindow(w)
    return True

def launch(url,folder,duplicate=False):
    if duplicate and foreground():return
    if not browser():
        if not webbrowser.open(url):raise Notice('请使用 Microsoft Edge 或 Google Chrome 打开听音。')
        return
    profile=folder.parent/'window'
    profile.mkdir(parents=True,exist_ok=True)
    return subprocess.Popen(args(profile)+['--app='+url,'--window-size=1280,850'],
        creationflags=subprocess.CREATE_NO_WINDOW,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)

def monitor(host,proc):
    """Stop stale hosts. Closing an app window normally posts bye before exit."""
    started=time.monotonic()
    while True:
        time.sleep(1)
        with host.lease.lock:
            remaining=time.monotonic()-host.lease.ping
            if host.lease.client is None:
                if remaining>(4 if host.visited else 120):break
            elif remaining>240 and (proc is None or proc.poll() is not None):
                break
    host.shutdown()

def power_events(host):
    # Use a hidden top-level window for lock and suspend notifications.
    u=ctypes.windll.user32
    k=ctypes.windll.kernel32
    wts=ctypes.windll.wtsapi32
    callback=ctypes.WINFUNCTYPE(ctypes.c_ssize_t,wt.HWND,wt.UINT,wt.WPARAM,wt.LPARAM)
    u.DefWindowProcW.argtypes=[wt.HWND,wt.UINT,wt.WPARAM,wt.LPARAM]
    u.DefWindowProcW.restype=ctypes.c_ssize_t
    k.GetModuleHandleW.restype=wt.HMODULE
    @callback
    def handle(hwnd,msg,arg,data):
        if (msg==0x02b1 and arg==7) or (msg==0x218 and arg in (4,7,18)):
            host.pause_id+=1
            return 1
        return u.DefWindowProcW(hwnd,msg,arg,data)
    class WC(ctypes.Structure):
        _fields_=[('style',wt.UINT),('func',callback),('ce',ctypes.c_int),('we',ctypes.c_int),('instance',wt.HINSTANCE),
                  ('icon',wt.HICON),('cursor',wt.HANDLE),('brush',wt.HBRUSH),('menu',wt.LPCWSTR),('name',wt.LPCWSTR)]
    wc=WC()
    wc.instance=k.GetModuleHandleW(None)
    wc.name='TingYinPowerMonitor'
    wc.func=handle
    if not u.RegisterClassW(ctypes.byref(wc)):return
    u.CreateWindowExW.restype=wt.HWND
    u.CreateWindowExW.argtypes=[wt.DWORD,wt.LPCWSTR,wt.LPCWSTR,wt.DWORD,ctypes.c_int,ctypes.c_int,ctypes.c_int,ctypes.c_int,wt.HWND,wt.HMENU,wt.HINSTANCE,wt.LPVOID]
    hwnd=u.CreateWindowExW(0,wc.name,'',0,0,0,0,0,None,None,wc.instance,None)
    if not hwnd:return
    wts.WTSRegisterSessionNotification(hwnd,0)
    msg=wt.MSG()
    while u.GetMessageW(ctypes.byref(msg),None,0,0)>0:
        u.TranslateMessage(ctypes.byref(msg))
        u.DispatchMessageW(ctypes.byref(msg))

def selfcheck(start_server):
    parent=Path(os.environ['LOCALAPPDATA'])/PROFILE
    parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent,ignore_cleanup_errors=True) as td:
        with start_server(('127.0.0.1',0),Path(td)/'db') as host:
            threading.Thread(target=host.serve_forever,daemon=True).start()
            monitor_thread=threading.Thread(target=power_events,args=(host,),daemon=True)
            monitor_thread.start()
            try:
                h=host.lib.handle('home')
                need(not h['books'] and h['book'] is None,'初始书架应为空。')
                need(browser(),'需要 Chrome 或 Edge。')
                cmd=args(Path(td)/'verify')+['--headless=new','--disable-gpu','--mute-audio','--dump-dom','--virtual-time-budget=4000',host.url]
                p=subprocess.run(cmd,creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=45)
                for _ in range(150):
                    if host.state!='loading':break
                    time.sleep(.05)
                test=host.lib.handle('parse',text=pack(dict(version=1,name='启动自检',words=[dict(word='test',meaning='测试')])))
                sample_args=dict(name=test['name'],rows=test['rows'])
                ticket=host.lib.handle('preview',**sample_args)['ticket']
                added=host.lib.handle('commit',ticket=ticket,**sample_args)
                a=host.lib.handle('start',book=added['book'],kind='demo',ids=[host.lib.handle('home')['demo']])
                result=dict(book=None,seen=len(h['books']),web=b'data-a="addBook"' in p.stdout,
                            model=host.state,writable=a['g']['current']==0,events=monitor_thread.is_alive())
                (parent/'check.json').write_text(pack(result),encoding='utf8')
            finally:
                host.shutdown()
                host.voice.close()
                host.lib.close()
