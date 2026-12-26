"""Application interface. No global database or shared clock in the rules."""
import threading, datetime as dt, hashlib,sqlite3
from pathlib import Path
from .store import Store, Notice, need, pack, unpack, uid
from .plans import Plans
from .study import Study
from .changes import Changes
from .books import Books,parse
from .stats import Statistics
from .backup import Backups
from .migration import Migration

class Library(Study,Changes,Books,Plans,Statistics,Backups,Migration,Store):
    def __init__(self,folder,today=None):
        self.lock=threading.RLock()
        self.today=today or (lambda:dt.date.today().isoformat())
        self.day=self.today()
        self.folder=Path(folder)
        self.folder.mkdir(parents=True,exist_ok=True)
        self.path=self.folder/'tingyin.db'
        self.backed_day=''
        self.fault=''
        try:self.connect()
        except (Notice, OSError, ValueError,sqlite3.Error,TypeError,KeyError,IndexError):
            self.fault='无法打开学习数据库。原始文件已保留，请选择有效备份恢复。'
            self.epoch=uid()
    def handle(self,cmd,request_id=None,epoch=None,**p):
        with self.lock:
            self.day=self.today()
            need(epoch is None or self.epoch==epoch,'数据已切换，请刷新页面。','EPOCH')
            if cmd=='backups':return self.backup_list()
            if cmd=='inspectBackup':return self.inspect_backup(**p)
            if cmd=='restore':return self.restore(**p)
            need(not self.fault,self.fault,'RECOVER')
            if cmd=='backup':return self.snapshot()
            if cmd=='migration':return self.migration(**p)
            if cmd=='parse':return parse(**p)
            if cmd=='preview':return self.preview(**p)
            if cmd=='detail':return self.detail(**p)
            if cmd=='stats':return self.stats(**p)
            if cmd=='batches':
                return dict(rows=self.all("""SELECT i.id,i.day,count(e.id) count FROM imports i JOIN entries e ON e.book=i.book AND e.batch=i.id
                 WHERE i.book=? AND e.hidden=0 GROUP BY i.id ORDER BY i.rowid DESC LIMIT 50""",p['book']))
            if cmd=='entries':return self.entries(**p)
            if cmd=='screenState':return self.screen_state(**p)
            if cmd=='forecast':return self.forecast(**p)
            if cmd=='home':return self.home(**p)
            if cmd=='group':return self.display(self.group(p['gid']))
            rid=request_id or uid()
            digest=hashlib.sha256(pack([cmd,p]).encode()).hexdigest()
            old=self.one('SELECT * FROM receipts WHERE id=?',rid)
            if old:
                need(old['body']==digest,'重复的操作编号与原请求不一致。','CONFLICT')
                a=unpack(old['answer'])
                if '_group' in a:return self.display(self.group(a['_group']))
                return a
            self.before_write(cmd,p)
            with self.db:
                self.db.execute('BEGIN IMMEDIATE')
                if cmd=='start':out=self.start(**p)
                elif cmd=='action':out=self.action(**p)
                elif cmd=='seal':out=self.seal(**p)
                elif cmd=='cancelAudio':out=self.cancel_audio(**p)
                elif cmd=='mark':out=self.bulk(**p)
                elif cmd=='undo':out=self.undo(**p)
                elif cmd=='prefs':out=self.preferences(**p)
                elif cmd=='plan':out=self.set_plan(**p)
                elif cmd=='extend':out=self.extend(**p)
                elif cmd=='book':out=self.book_action(**p)
                elif cmd=='commit':out=self.commit(**p)
                elif cmd=='edit':out=self.edit_entry(**p)
                elif cmd=='screen':out=self.screen(**p)
                elif cmd=='time':out=self.track_time(**p)
                elif cmd=='migrate':out=self.migrate(**p)
                else:raise Notice('未知操作。')
                ans={'_group':out['g']['id']} if 'g' in out else out
                self.put('receipts',id=rid,body=digest,answer=pack(ans),day=self.day)
            return out
