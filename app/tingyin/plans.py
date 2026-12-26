"""Daily reservations never replenish themselves after a word is handled."""
from datetime import date
from .store import need, pack, unpack, PLAN
from . import rules

class Plans:
    def candidates(self,book,kind,limit=1000000):
        common=""" FROM entries e WHERE e.book=? AND e.hidden=0 AND e.mastered=0 AND e.snooze<=?
                  AND NOT EXISTS(SELECT 1 FROM assignments a WHERE a.eid=e.id AND a.book=e.book AND a.day=? AND a.status!='released') """
        order=""" AND e.learned='' ORDER BY resuming DESC,carry DESC,e.id """ if kind=='new' else """ AND e.learned<>'' AND e.due<>'' AND e.due<=? AND e.reviewed<>? AND e.learned<>? ORDER BY e.due,e.id """
        return self.all("""SELECT e.id, EXISTS(SELECT 1 FROM meta WHERE key='carry:'||e.id) resuming, COALESCE((SELECT a.gid FROM assignments a JOIN groups g ON g.id=a.gid
                   WHERE a.eid=e.id AND a.book=e.book AND a.kind=? AND g.state!='done'
                   ORDER BY a.day DESC LIMIT 1),'') AS gid,
                   COALESCE((SELECT g.stamp FROM assignments a JOIN groups g ON g.id=a.gid
                   WHERE a.eid=e.id AND a.book=e.book AND a.kind=? AND g.state!='done'
                   ORDER BY a.day DESC LIMIT 1),0) AS carry """+common+order+' LIMIT ?',kind,kind,book,self.day,self.day,
                   *(() if kind=='new' else (self.day,)*3),limit)

    def reserve(self,book,kind,limit,extra=0):
        rows=self.candidates(book,kind,limit)
        start=self.val("SELECT COALESCE(MAX(seq),0) FROM assignments WHERE book=? AND day=? AND kind=?",book,self.day,kind)
        for seq,r in enumerate(rows,start+1):
            if r['resuming']:
                key='carry:'+str(r['id'])
                carry=self.meta(key)
                if carry['kind']==kind and self.val("SELECT 1 FROM groups WHERE id=? AND book=?",carry['gid'],book):
                    g=self.group(carry['gid'])
                    g['tasks'][str(r['id'])]['status']='open'
                    for idx in carry['slots']:
                        s=g['slots'][idx]
                        s.update(state='open',gen=s['gen']+1)
                        if idx not in g['order']:g['order'].append(idx)
                    if g['current']<0 and carry['slots']:
                        g['current']=carry['at'] if carry['at'] in carry['slots'] else carry['slots'][0]
                        g['turn']+=1
                    self.persist(g)
                    r['gid']=g['id']
                self.db.execute('DELETE FROM meta WHERE key=?',(key,))
            self.db.execute("""INSERT INTO assignments(book,day,kind,eid,seq,gid,extra) VALUES(?,?,?,?,?,?,?)
                          ON CONFLICT(book,day,eid) DO UPDATE SET seq=excluded.seq,status='open',kind=excluded.kind,
                          gid=excluded.gid,extra=excluded.extra""",(book,self.day,kind,r['id'],seq,r['gid'],extra))
        return len(rows)

    def quota(self,b,kind):
        p=b['plan']
        return p['daily'] if kind=='new' else p['cap'] if p['enable'] else 0

    def ensure_list(self,b,kind):
        if self.val("SELECT 1 FROM lists WHERE book=? AND day=? AND kind=?",b['id'],self.day,kind):return
        quota=self.quota(b,kind)
        self.put('lists',book=b['id'],day=self.day,kind=kind,quota=quota)
        self.reserve(b['id'],kind,quota)

    def list_stats(self,b,kind):
        book=b['id']
        limit=self.quota(b,kind)
        known=self.val('SELECT 1 FROM lists WHERE book=? AND day=? AND kind=?',book,self.day,kind)
        counts=dict(open=0,complete=0,master=0,later=0,withdrawn=0)
        if known:
            rows=self.all("""SELECT status,COUNT(*) n,SUM(extra) x FROM assignments
                        WHERE book=? AND day=? AND kind=? AND status!='released' GROUP BY status""",book,self.day,kind)
            counts.update({r['status']:r['n'] for r in rows})
            extra=sum(r['x'] for r in rows)
        else:
            counts['open']=len(self.candidates(book,kind,limit))
            extra=0
        return dict(**counts,quota=limit,extra=extra,assigned=sum(counts.values()),
                    processed=counts['complete']+counts['master']+counts['later'])

    def home(self,book=None):
        prefs=self.prefs()
        books=self.all("""SELECT b.id,b.name,b.color,b.archived,b.created,COUNT(e.id) total,
                    COALESCE(SUM(e.mastered OR e.learned<>''),0) covered,
                    COALESCE(SUM(e.starred),0) stars FROM books b LEFT JOIN entries e ON b.id=e.book and e.hidden=0
                    GROUP BY b.id ORDER BY b.id""")
        current=book or prefs['active']
        active=[i['id'] for i in books if not i['archived']]
        if current not in active:current=active[0] if active else None
        data=dict(day=self.day,prefs=prefs,books=books,book=None)
        if not current:return data
        b=self.book(current)
        counts=self.one("""SELECT COUNT(*) total, COALESCE(SUM(mastered),0) mastered,COALESCE(SUM(learned<>''),0) learned,
            COALESCE(SUM(starred),0) starred,COALESCE(SUM(snooze>?),0) later,
            COALESCE(SUM(mastered=0 AND learned='' AND snooze<=?),0) fresh,
            COALESCE(SUM(mastered=0 AND learned<>'' AND due<>'' AND due<=? AND snooze<=? AND reviewed<>? AND learned<>?),0) due
            FROM entries WHERE book=? AND hidden=0""",*(self.day,)*6,current)
        live=self.all("SELECT id,kind,state,body FROM groups WHERE book=? AND state!='done' ORDER BY stamp DESC LIMIT 12",current)
        resume=[]
        for row in live:
            g=unpack(row['body'])
            if g['kind']=='demo': continue
            ix=g['current']
            if ix<0:
                ix=next((i for i,s in enumerate(g['slots']) if s['state'] in ('open','pending','skip')),None)
            if ix is None:continue
            eid=g['slots'][ix]['e']
            w=self.entry(eid,current)
            resume.append(dict(id=g['id'],kind=g['kind'],day=g['day'],word=w['word'],goal=g['tasks'][str(eid)]['goal'],
                             count=sum(s['state']=='done' and s['e']==eid for s in g['slots']),state=row['state']))
        data.update(counts,book=b,new=self.list_stats(b,'new'),review=self.list_stats(b,'review'),resume=resume)
        data['demo']=self.val('SELECT id FROM entries WHERE book=? AND hidden=0 ORDER BY id LIMIT 1',current) if prefs['first'] else None
        data['estimate']=self.estimate(data)
        return data

    def preferences(self,patch):
        from .store import PREFS
        need(isinstance(patch,dict) and not set(patch)-set(PREFS),'设置项无效。')
        for k,v in patch.items():
            default=PREFS[k]
            if type(default) is bool:need(type(v) is bool,'设置项无效。')
            if isinstance(default,str):need(isinstance(v,str) and len(v)<=512,'设置项无效。')
            if isinstance(default,list):need(isinstance(v,list) and len(v)<=100,'最多保留 100 个方案。')
        p=dict(self.prefs(),**patch)
        need(p['readDelay'] in (0,.18,.6,1.5,3),'请选择支持的跟读速度。')
        need(p['theme'] in ('light','dark','auto') and p['auto'] in (0,.6,1.5,3) and p['rate'] in (.7,.8,.9,1,1.1,1.2,1.3,1.5),'请选择支持的外观与语速。')
        need(0<=p['volume']<=1 and p['listenTimes'] in (1,2,3) and 0<=p['listenGap']<=10,'播放参数超出范围。')
        keys=p['hotkeys']
        need(isinstance(keys,dict) and len(set(keys.values()))==len(keys) and all(isinstance(x,str) for x in keys.values()),'快捷键不能重复。')
        if 'active' in patch:need(not self.book(p['active'])['archived'],'请先恢复词书。')
        need(len(pack(p))<150000,'设置内容过长。')
        self.setmeta('prefs',p)
        return dict(prefs=p)

    def validate_plan(self,plan):
        need(set(plan)==set(PLAN),'计划字段有误。')
        for k,lo,hi in [('daily',0,500),('cap',0,1000),('size',1,30),('goal',1,3)]:
            need(type(plan[k]) is int and lo<=plan[k]<=hi,'请输入允许范围内的整数。')
        need(type(plan['enable']) is bool and plan['review'] in ('read','recall') and plan['direction'] in ('en','zh','audio'),'复习参数有误。')
        if plan['target']:
            need(date.fromisoformat(plan['target']).isoformat()==plan['target'],'目标日期有误。')
        return plan

    def set_plan(self,book,patch):
        b=self.book(book)
        p=self.validate_plan(dict(b['plan'],**patch))
        need(not b['archived'],'请先恢复词书。')
        self.update('books',book,plan=pack(p))
        for k in ('new','review'):
            q=(book,self.day,k)
            prior=self.val('SELECT quota FROM lists WHERE book=? AND day=? AND kind=?',*q)
            if prior is None:continue
            quota=p['daily'] if k=='new' else p['cap'] if p['enable'] else 0
            rows=self.all("""SELECT a.*,coalesce(g.stamp,0) stamp FROM assignments a LEFT JOIN groups g ON g.id=a.gid
                        WHERE a.book=? AND a.day=? AND a.kind=? AND a.status!='released' AND a.extra=0
                        ORDER BY stamp ASC,seq DESC""",*q)
            if quota<prior:
                # Keep the visible word in preference to a later, unvisited word.
                current={r['gid']:self.group(r['gid']) for r in rows if r['gid']}
                def priority(r):
                    g=current.get(r['gid'])
                    if not g:return (0,0,-r['seq'])
                    e=r['eid']
                    seen=any(v['e']==e and v['state'] not in ('open','hold','void') for v in g['slots'])
                    visible=g['current']>=0 and g['slots'][g['current']]['e']==e
                    return (3 if visible else 2 if seen else 1,r['stamp'],-r['seq'])
                released=sorted([r for r in rows if r['status']=='open'],key=priority)[:max(0,len(rows)-quota)]
                for r in released:
                    self.db.execute("UPDATE assignments SET status='released' WHERE book=? AND day=? AND eid=?",(book,self.day,r['eid']))
                for g in current.values():
                    self.align(g)
                    self.persist(g)
            elif quota>prior:self.reserve(book,k,max(0,min(quota-prior,quota-len(rows))))
            self.db.execute('UPDATE lists SET quota=? WHERE book=? AND day=? AND kind=?',(quota,*q))
        return dict(plan=p)

    def extend(self,book,kind,count):
        need(kind in ('new','review') and type(count) is int and 1<=count<=500,'请输入 1—500 之间的加练数量。')
        b=self.book(book)
        need(not b['archived'] and (kind=='new' or b['plan']['enable']),'请先启用复习。')
        self.ensure_list(b,kind)
        return dict(count=self.reserve(book,kind,count,1))

    def forecast(self,book,patch):
        b=self.book(book)
        p=self.validate_plan(dict(b['plan'],**patch))
        fresh=self.val("SELECT COUNT(*) FROM entries WHERE book=? AND hidden=0 AND mastered=0 AND learned='' AND snooze<=?",book,self.day)
        existing=[]
        for row in self.all("SELECT id,due,read,recall,guard,last FROM entries WHERE book=? AND hidden=0 AND mastered=0 AND due<>'' AND snooze<=?",book,self.day):
            existing.append(((date.fromisoformat(row['due'])-date.fromisoformat(self.day)).days,row['id'],row))
        return dict(rows=rules.forecast(fresh,existing,p['daily'],p['cap'] if p['enable'] else 0,p['review']))
