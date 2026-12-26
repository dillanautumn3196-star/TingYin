"""Validated SQLite snapshots. Restores invalidate all old browser sessions."""
from contextlib import contextmanager,closing
from functools import lru_cache
from pathlib import Path
from datetime import datetime
import sqlite3, io, tempfile, shutil, base64, zipfile, hashlib, os, time, re
from .store import validate_database,uid,pack,unpack,need,Notice,DDL
from . import VERSION

def layout(db):
    return db.execute("SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").fetchall()

@lru_cache(maxsize=1)
def reference_layout():
    with closing(sqlite3.connect(':memory:')) as db:
        db.executescript(DDL)
        return layout(db)

def counts(db):
    return {table:db.execute('SELECT count(*) FROM '+table).fetchone()[0] for table in ('books','entries','events')}

def valid_state(db):
    need(layout(db)==reference_layout(),'备份的数据结构与本版不兼容。')
    validate_database(db)
    for key in ('prefs','epoch'):
        val=db.execute('SELECT value FROM meta WHERE key=?',(key,)).fetchone()
        need(val and unpack(val[0]),'备份缺少必要信息。')
    entries={x[0]:x[1] for x in db.execute('SELECT id,book FROM entries')}
    for sid,book,body in db.execute('SELECT id,book,body FROM groups'):
        g=unpack(body)
        need(g['id']==sid and g['book']==book and -1<=g['current']<len(g['slots']),'学习位置无效。')
        need(all(entries.get(x['e'])==book and str(x['e']) in g['tasks'] for x in g['slots']),'备份中存在跨书学习记录。')

class Backups:
    @property
    def backups_path(self):
        return self.folder/'backups'

    def backup_list(self):
        files=sorted(self.backups_path.glob('*.tybak'),key=lambda f:f.stat().st_mtime,reverse=True)
        return dict(items=[dict(name=f.name,size=f.stat().st_size,time=datetime.fromtimestamp(f.stat().st_mtime).strftime('%Y-%m-%d %H:%M:%S')) for f in files])

    def snapshot(self,kind='manual'):
        stamp=datetime.now()
        name={'daily':'daily-'+self.day,'before':'before-change','restore':'before-restore',
              'manual':'TingYin-'+stamp.strftime('%Y%m%d-%H%M%S-')+uid()[:5]}[kind]+'.tybak'
        folder=self.backups_path
        folder.mkdir(parents=True,exist_ok=True)
        dest=folder/name
        required=self.path.stat().st_size*2+1024*1024
        need(shutil.disk_usage(folder).free>required,'没有足够空间备份，已停止本次操作。','DISK')
        with tempfile.TemporaryDirectory(dir=folder) as td:
            copy=Path(td)/'data.db'
            with closing(sqlite3.connect(copy)) as db:
                self.db.backup(db)
                db.execute('PRAGMA journal_mode=DELETE')
                db.execute("PRAGMA trusted_schema=OFF")
                validate_database(db)
                meta=dict(type='TingYin',format=1,version=VERSION,created=stamp.isoformat(timespec='seconds'),**counts(db))
            meta['digest']=hashlib.sha256(copy.read_bytes()).hexdigest()
            zipped=Path(td)/'new.tybak'
            with zipfile.ZipFile(zipped,'w',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
                z.writestr('manifest.json',pack(meta))
                z.write(copy,'tingyin.db')
            with zipfile.ZipFile(zipped) as z:
                need(z.testzip() is None,'备份校验失败，操作已停止。')
            os.replace(zipped,dest)
        if kind=='daily':
            for f in sorted(folder.glob('daily-????-??-??.tybak'),reverse=True)[7:]:
                if f!=dest:
                    try:f.unlink()
                    except OSError:pass
        return dict(name=name,**meta)

    def before_write(self,cmd,p):
        if self.backed_day!=self.day:
            if not (self.backups_path/('daily-'+self.day+'.tybak')).is_file():self.snapshot('daily')
            self.backed_day=self.day
        if cmd in ('commit','migrate') or (cmd=='book' and p['op'] in ('delete','reset','undoImport')) or (cmd=='mark' and len(p.get('ids',[]))>=20):
            self.snapshot('before')

    def backup_bytes(self,name):
        need(re.fullmatch(r'[a-zA-Z0-9_-]+\.tybak',name or ''),'请选择听音备份。')
        f=self.backups_path/name
        need(f.is_file(),'备份文件不存在。')
        return f.read_bytes()

    @contextmanager
    def open_snapshot(self,name=None,data=None):
        with tempfile.TemporaryDirectory(dir=self.folder) as td:
            try:
                raw=base64.b64decode(data,validate=True) if data else self.backup_bytes(name)
                with zipfile.ZipFile(io.BytesIO(raw)) as z:
                    need(set(z.namelist())=={'manifest.json','tingyin.db'} and len(z.namelist())==2,'请选择完整的听音备份。')
                    need(z.getinfo('manifest.json').file_size<10000 and z.getinfo('tingyin.db').file_size<=512*1024**2,'备份超出可处理范围。')
                    meta=unpack(z.read('manifest.json'))
                    need(meta['type']=='TingYin' and meta['format']==1,'不支持的备份版本。')
                    db_bytes=z.read('tingyin.db')
                    need(hashlib.sha256(db_bytes).hexdigest()==meta['digest'],'校验失败，数据没有更改。')
                f=Path(td)/'check.db'
                need(shutil.disk_usage(td).free>2*len(db_bytes)+1024**2,'恢复空间不足。','DISK')
                f.write_bytes(db_bytes)
                meta['ticket']=hashlib.sha256(raw).hexdigest()
                with closing(sqlite3.connect(f)) as db:
                    db.execute('PRAGMA trusted_schema=OFF')
                    valid_state(db)
                    need(all(meta.get(k)==v for k,v in counts(db).items()),'备份记录数量有误。')
            except Notice:raise
            except (ValueError,TypeError,KeyError,IndexError,zipfile.BadZipFile,RuntimeError,sqlite3.Error,EOFError,AttributeError):
                raise Notice('备份损坏或格式不符，原记录未更改。')
            yield f,meta

    def inspect_backup(self,**p):
        with self.open_snapshot(**p) as (_,meta):return meta

    def restore(self,ticket,**source):
        with self.open_snapshot(**source) as (f,meta):
            need(ticket==meta['ticket'],'备份内容已变化，请重新检查。')
            epoch=uid()
            with closing(sqlite3.connect(f)) as db:
                with db:
                    db.execute("UPDATE meta SET value=? WHERE key='epoch'",(pack(epoch),))
                    db.execute("UPDATE attempts SET state='abandoned' WHERE state='pending'")
                    db.execute("DELETE FROM receipts")
                valid_state(db)
                if self.fault:
                    # No previous valid connection. Keep the entire suspect set, including sidecars.
                    hold=self.folder/('saved-'+uid()[:10])
                    hold.mkdir()
                    try:self.db.close()
                    except Exception:pass
                    moved=[]
                    try:
                        for suffix in ('-wal','-shm','-journal',''):
                            src=self.path.with_name(self.path.name+suffix)
                            if src.is_file():
                                os.replace(src,hold/src.name)
                                moved.append(src)
                        replacement=self.folder/('replacement-'+uid()+'.db')
                        shutil.copyfile(f,replacement)
                        os.replace(replacement,self.path)
                        self.connect()
                        self.fault=''
                    except Exception:
                        try:self.db.close()
                        except Exception:pass
                        if self.path.exists() and self.path in moved:os.replace(self.path,hold/'failed-replacement.db')
                        for dest in reversed(moved):os.replace(hold/dest.name,dest)
                        raise
                else:
                    self.snapshot('restore')
                    # sqlite3_backup holds one transaction on the destination.
                    db.backup(self.db)
                self.epoch=epoch
                self.backed_day=''
                return dict(epoch=epoch,books=meta['books'],entries=meta['entries'])
