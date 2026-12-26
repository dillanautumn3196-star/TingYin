"""One local SQLite writer. Each public action runs in one transaction."""
import json
import sqlite3
import time
from uuid import uuid4
from pathlib import Path
from . import ASSETS

class Notice(ValueError):
    def __init__(self,message,code='NOTICE'):
        super().__init__(message)
        self.code=code

def need(condition,message,code='NOTICE'):
    if not condition: raise Notice(message,code)

def uid():
    return uuid4().hex

def pack(value):
    return json.dumps(value,ensure_ascii=False,separators=(',',':'),sort_keys=True)

def unpack(value):
    return json.loads(value)

PLAN=dict(daily=30,cap=50,size=10,goal=3,review='recall',enable=True,target='',direction='en')
PREFS=dict(theme='light',commands=True,readMic=True,auto=0,readDelay=0,rate=1,volume=0.9,play=True,listenFirst=False,
           motion=True,focus=False,confidence=False,listenZh=True,listenTimes=2,listenGap=2,background=False,
           hotkeys={},micDevice='',outDevice='',presets=[],filters=[],first=True,active=1)
FIELDS=('word','ipa','pos','meaning','example','translation','category')
PROGRESS=('read','recall','guard','last','learned','due','reviewed')
DDL="""
CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE books(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, plan TEXT NOT NULL, color INTEGER DEFAULT 0,
 archived INTEGER NOT NULL DEFAULT 0, rev INTEGER DEFAULT 1, created TEXT NOT NULL);
CREATE TABLE entries(
 id INTEGER PRIMARY KEY AUTOINCREMENT, book INTEGER REFERENCES books(id) ON DELETE CASCADE,
 word TEXT NOT NULL, ipa TEXT NOT NULL, pos TEXT NOT NULL, meaning TEXT NOT NULL,
 example TEXT NOT NULL, translation TEXT NOT NULL, category TEXT NOT NULL,
 starred INTEGER NOT NULL DEFAULT 0, mastered INTEGER NOT NULL DEFAULT 0,
 snooze TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
 read INTEGER DEFAULT 0, recall INTEGER DEFAULT 0, guard INTEGER DEFAULT 0, last TEXT DEFAULT '',
 learned TEXT DEFAULT '', due TEXT DEFAULT '', reviewed TEXT DEFAULT '', batch TEXT DEFAULT '', hidden INTEGER DEFAULT 0);
CREATE INDEX on_due ON entries(book,hidden,mastered,due,id);
CREATE INDEX on_words ON entries(book,word);
CREATE TABLE lists(book INTEGER REFERENCES books ON DELETE CASCADE,day TEXT,kind TEXT,quota INTEGER,
 PRIMARY KEY(book,day,kind));
CREATE TABLE assignments(book INTEGER REFERENCES books ON DELETE CASCADE,day TEXT,kind TEXT,
 eid INTEGER REFERENCES entries ON DELETE CASCADE, seq INTEGER,status TEXT DEFAULT 'open',
 extra INTEGER DEFAULT 0,gid TEXT DEFAULT '',PRIMARY KEY(book,day,eid));
CREATE INDEX by_assignment ON assignments(book,day,kind,status,seq);
CREATE INDEX by_task ON assignments(book,eid,day);
CREATE TABLE groups(id TEXT PRIMARY KEY,book INTEGER REFERENCES books ON DELETE CASCADE, kind TEXT,
 state TEXT, stamp INTEGER, body TEXT);
CREATE INDEX active_groups ON groups(book,kind,state,stamp);
CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT,day TEXT,book INTEGER REFERENCES books ON DELETE CASCADE,
 eid INTEGER REFERENCES entries ON DELETE CASCADE,op TEXT,kind TEXT,finish TEXT DEFAULT '',finish_day TEXT NOT NULL,origin TEXT,
 gid TEXT,slot INTEGER,stamp INTEGER,undo TEXT,active INTEGER DEFAULT 1,bundle TEXT DEFAULT '',duration REAL DEFAULT 0);
CREATE INDEX history ON events(book,day,active,op);
CREATE INDEX wordhistory ON events(eid,active,id);
CREATE UNIQUE INDEX one_credit ON events(gid,slot)
 WHERE active=1 AND slot>=0 AND op IN ('read','remember','forgot','fuzzy','listen');
CREATE UNIQUE INDEX official_once ON events(book,eid,finish_day)
 WHERE active=1 AND finish IN ('new','review');
CREATE TABLE receipts(id TEXT PRIMARY KEY,body TEXT NOT NULL,answer TEXT NOT NULL,day TEXT);
CREATE TABLE attempts(id TEXT PRIMARY KEY,gid TEXT,slot INTEGER,turn INTEGER,gen INTEGER,day TEXT,state TEXT,stamp INTEGER,can_read INTEGER,commands INTEGER);
CREATE TABLE timers(id TEXT PRIMARY KEY,book INTEGER REFERENCES books ON DELETE CASCADE,day TEXT,kind TEXT,seconds REAL);
CREATE INDEX time_idx ON timers(book,day,kind);
CREATE TABLE imports(id TEXT PRIMARY KEY,book INTEGER REFERENCES books ON DELETE CASCADE,day TEXT,details TEXT);
CREATE TABLE screening(book INTEGER PRIMARY KEY REFERENCES books ON DELETE CASCADE,body TEXT);
PRAGMA user_version=1;
"""
def validate_database(db):
    need(db.execute('PRAGMA user_version').fetchone()[0]==1,'数据版本不同，请使用相应版本的听音打开。')
    need(db.execute('PRAGMA quick_check').fetchone()[0]=='ok','本地记录损坏，请从备份恢复。')
    need(not db.execute('PRAGMA foreign_key_check').fetchone(),'备份缺少关联的学习记录。')
    need(db.execute("SELECT value FROM meta WHERE key='app'").fetchone()[0]=='"TingYin-1"','这不是听音的数据库。')

class Store:
    def connect(self):
        fresh=not self.path.exists()
        if fresh and (self.folder/'initialized').exists():
            raise Notice('未找到以前的数据库，请恢复备份。')
        self.db=sqlite3.connect(self.path,timeout=6,check_same_thread=False)
        self.db.row_factory=sqlite3.Row
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.execute('PRAGMA trusted_schema=OFF')
        self.db.execute('PRAGMA synchronous=FULL')
        if fresh:
            with self.db:
                self.db.executescript('BEGIN IMMEDIATE;\n'+DDL)
                self.setmeta('app','TingYin-1')
                self.setmeta('prefs',PREFS)
                self.setmeta('epoch',uid())
                sample=unpack((ASSETS/'sample.json').read_text('utf-8-sig'))
                self.create_book('供应链英语',sample['words'])
        validate_database(self.db)
        self.db.execute('PRAGMA journal_mode=WAL')
        (self.folder/'initialized').touch(exist_ok=True)
        with self.db:
            self.db.execute("UPDATE attempts SET state='abandoned' WHERE state='pending'")
        self.epoch=self.meta('epoch')

    def close(self):
        with self.lock:
            if getattr(self,'db',None) is not None:
                self.db.close()
                self.db=None

    def one(self,sql,*args):
        row=self.db.execute(sql,args).fetchone()
        return dict(row) if row else None
    def all(self,sql,*args):
        return [dict(x) for x in self.db.execute(sql,args)]
    def val(self,sql,*args):
        x=self.db.execute(sql,args).fetchone()
        return x[0] if x else None
    def put(self,table,**pairs):
        names=','.join(pairs)
        marks=','.join('?'*len(pairs))
        return self.db.execute(f'INSERT INTO {table} ({names}) VALUES({marks})',tuple(pairs.values())).lastrowid
    def update(self,table,key,**pairs):
        names=','.join(k+'=?' for k in pairs)
        self.db.execute(f'UPDATE {table} SET {names} WHERE id=?',(*pairs.values(),key))
    def meta(self,key,default=None):
        v=self.val('SELECT value FROM meta WHERE key=?',key)
        return unpack(v) if v else default
    def setmeta(self,key,value):
        self.db.execute('INSERT OR REPLACE INTO meta VALUES(?,?)',(key,pack(value)))
    def prefs(self):
        saved=self.meta('prefs',{})
        p=dict(PREFS,**saved)
        if 'readDelay' not in saved:
            # 1.0 shared a single delay between reading and recall. Only
            # upgrade the old stock hands-free combination. Keep named
            # presets, manual progression and explicit alternate timings.
            fields=('commands','readMic','auto','play','listenFirst')
            stock=tuple(p[k] for k in fields)==(True,True,1.5,True,False)
            named=any(isinstance(item,dict) and all(item.get(k)==p[k] for k in fields)
                      for item in p['presets'])
            p['readDelay']=.18 if stock and not named else p['auto']
        return p
    def create_book(self,name,words=(),batch='',plan=None):
        book=self.put('books',name=name,plan=pack(plan or PLAN),created=self.day,color=self.val('SELECT COUNT(*) FROM books')%5)
        self.insert_entries(book,words,batch)
        return book
    def insert_entries(self,book,words,batch):
        self.db.executemany('INSERT INTO entries(book,batch,'+','.join(FIELDS)+') VALUES(?,?,?,?,?,?,?,?,?)',
                            [(book,batch,*(item.get(k,'') for k in FIELDS)) for item in words])
    def book(self,key):
        b=self.one('SELECT * FROM books WHERE id=?',key)
        need(b,'没有找到这本词书。','MISSING')
        b['plan']=dict(PLAN,**unpack(b['plan']))
        return b
    def entry(self,e,book=None):
        x=self.one('SELECT * FROM entries WHERE id=?',e)
        need(x and (book is None or book==x['book']),'词条不在这本词书中。','MISSING')
        x['tags']=unpack(x['tags'])
        return x
    def group(self,gid):
        body=self.val('SELECT body FROM groups WHERE id=?',gid)
        need(body,'练习已结束，请回到首页。','STALE')
        return unpack(body)
    def persist(self,g):
        if g['current']<0:
            active=any(s['state'] in ('open','skip','pending','hold') for s in g['slots'])
            state='rest' if active else 'done'
        else:state='live'
        g['state']=state
        g['rev']=g.get('rev',0)+1
        self.db.execute('INSERT INTO groups(id,book,kind,state,stamp,body) VALUES(?,?,?,?,?,?) '
                        'ON CONFLICT(id) DO UPDATE SET state=excluded.state,stamp=excluded.stamp,body=excluded.body',
                        (g['id'],g['book'],g['kind'],state,time.time_ns(),pack(g)))
    def log(self,e,op,*,kind='',gid='',slot=-1,finish='',origin='manual',before=None,bundle='',day=None,duration=0,finish_day=None):
        return self.put('events',day=day or self.day,book=e['book'],eid=e['id'],op=op,kind=kind,gid=gid,
                        slot=slot,finish=finish,finish_day=finish_day or day or self.day,origin=origin,stamp=int(time.time()*1000),
                        undo=pack(before) if before else '',bundle=bundle,duration=duration)
