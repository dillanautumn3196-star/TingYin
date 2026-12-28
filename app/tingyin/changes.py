"""Per-entry changes, with conflict-checked reversals and no history rewriting."""
import copy
from datetime import date
from .store import need,Notice,pack,unpack,uid,PROGRESS
from .study import UNFINISHED,FORMAL,READS

def tags_list(items):
    need(isinstance(items,list) and all(isinstance(x,str) and 0<len(x.strip())<=32 for x in items),'标签长度应为 1—32 个字。')
    result=list(dict.fromkeys(t.strip() for t in items))
    need(len(result)<=36,'一个词最多保留 36 个标签。')
    return result

def invalidate(s,state):
    s.update(state=state,gen=s['gen']+1)

def reopen(g,index):
    g.pop('forward',None)
    g['current']=index
    if index not in g['order']:
        g['order'].insert(0,index)
    g['turn']+=1

class Changes:
    def related(self,book,eid,active=None):
        if active and str(eid) in active['tasks']:yield active
        ids=self.all("""SELECT DISTINCT a.gid FROM assignments a JOIN groups g ON a.gid=g.id
                       WHERE a.book=? AND a.eid=? AND g.state!='done'""",book,eid)
        for r in ids:
            if not active or active['id']!=r['gid']:yield self.group(r['gid'])

    def mark(self,book,eid,op,*,active=None,until=None,tags=None,bundle='',origin='manual'):
        e=self.entry(eid,book)
        need(not e['hidden'],'该词已移除。')
        before={}
        if op in ('star','unstar','save','toggle'):
            star=1-e['starred'] if op=='toggle' else int(op!='unstar')
            if e['starred']==star:return False
            op='star' if star else 'unstar'
            changes={'starred':star}
        elif op in ('tags','tag_add','tag_remove'):
            items=tags_list(tags)
            if op=='tag_add':items=tags_list(e['tags']+items)
            if op=='tag_remove':items=[k for k in e['tags'] if k not in items]
            if items==e['tags']:return False
            op='tags'
            changes={'tags':pack(items)}
        elif op in ('master','later','hide'):
            if op=='master':
                if e['mastered']:return False
                changes=dict(mastered=1,due='',snooze='')
            elif op=='later':
                need(not e['mastered'],'已掌握的词请先恢复学习。')
                need(until and date.fromisoformat(until).isoformat()==until and until>self.day,'请选择今天之后的日期。')
                changes=dict(snooze=until)
            else:changes=dict(hidden=1)
            status='withdrawn' if op=='hide' else op
            assigned=self.one("SELECT * FROM assignments WHERE book=? AND day=? AND eid=? AND status='open'",book,self.day,eid)
            if assigned:
                before['assignment']=assigned
                self.db.execute('UPDATE assignments SET status=? WHERE book=? AND day=? AND eid=?',(status,book,self.day,eid))
            before['affected']=[]
            for g in self.related(book,eid,active):
                t=g['tasks'][str(eid)]
                if t['status']!='open':continue
                parts=[]
                for i,x in enumerate(g['slots']):
                    if x['e']==eid and x['state'] in (*UNFINISHED,'hold'):
                        parts.append([i,x['state']])
                        invalidate(x,'void')
                here=g['current']>=0 and g['slots'][g['current']]['e']==eid
                before['affected'].append(dict(gid=g['id'],slots=parts,at=g['current'] if here else -1))
                if g['kind'] in FORMAL and status in ('master','later'):
                    self.setmeta('carry:'+str(eid),dict(gid=g['id'],kind=g['kind'],slots=[i for i,_ in parts],at=g['current'] if here else -1))
                t['status']=status
                if here:self.advance(g)
                self.cancel_audio_for_word(g,eid)
                if g is not active:self.persist(g)
        elif op=='restore':
            if not e['mastered']:return False
            changes=dict(mastered=0,read=0,recall=0,guard=0,due=self.day if e['learned'] else '')
        elif op=='wake':
            if not e['snooze']:return False
            changes=dict(snooze='')
        else:raise Notice('无效的单词操作。')
        before['fields']={k:e[k] if k!='tags' else pack(e[k]) for k in changes}
        self.update('entries',eid,**changes)
        self.log(e,op,kind=active['kind'] if active else 'manage',gid=active['id'] if active else '',
                 before=before,bundle=bundle,origin=origin)
        return True

    def cancel_audio_for_word(self,g,eid):
        for i,s in enumerate(g['slots']):
            if s['e']==eid:
                self.db.execute("UPDATE attempts SET state='cancelled' WHERE gid=? AND slot=? AND state='pending'",(g['id'],i))

    def bulk(self,book,ids,op,**kw):
        need(not self.book(book)['archived'],'词书已归档。')
        ids=list(dict.fromkeys(ids))
        need(0<len(ids)<=10000,'请先选择要处理的单词。')
        bundle=uid()
        n=sum(self.mark(book,e,op,bundle=bundle,tags=kw.get('tags'),until=kw.get('until')) for e in ids)
        return dict(count=n,bundle=bundle)

    def reverse(self,ev,active=None):
        old=unpack(ev['undo'])
        op=ev['op']
        eid=ev['eid']
        def get(gid):
            return active if active and active['id']==gid else self.group(gid)
        need(not self.val('SELECT 1 FROM events WHERE active=1 AND eid=? AND id>? LIMIT 1',eid,ev['id']),
             '这个词已有后续操作，请先撤销更晚的改动。','CONFLICT')
        if op in READS:
            g=get(ev['gid'])
            i=ev['slot']
            s=g['slots'][i]
            need(s['state']=='done','此记录已经变更。')
            self.update('entries',eid,**{k:old[k] for k in PROGRESS})
            invalidate(s,'open')
            for k in ('day','origin','op'):s.pop(k,None)
            g['tasks'][str(eid)]['status']='open'
            self.assign(g,eid,'open')
            reopen(g,i)
            if g is not active:self.persist(g)
        elif op=='convert':
            g=get(ev['gid'])
            self.undo_conversion(g,eid,old)
            if g is not active:self.persist(g)
        else:
            self.update('entries',eid,**old['fields'])
            if 'assignment' in old:
                a=old['assignment']
                self.db.execute("UPDATE assignments SET status='open' WHERE book=? AND day=? AND eid=?",
                                (ev['book'],a['day'],eid))
            if old.get('affected'):self.db.execute('DELETE FROM meta WHERE key=?',('carry:'+str(eid),))
            for part in old.get('affected',[]):
                g=get(part['gid'])
                g['tasks'][str(eid)]['status']='open'
                for i,state in part['slots']:
                    invalidate(g['slots'][i],'open' if state=='pending' else state)
                if part['at']>=0:reopen(g,part['at'])
                if g is not active:self.persist(g)
        self.update('events',ev['id'],active=0)

    def undo(self,book,active=None,bundle=None):
        q="SELECT * FROM events WHERE book=? AND active=1 AND undo<>''"
        if bundle:
            rows=self.all(q+' AND bundle=? ORDER BY id DESC',book,bundle)
        else:
            need(active,'请选择操作。')
            rows=self.all(q+' AND gid=? ORDER BY id DESC LIMIT 1',book,active['id'])
        need(rows,'暂时没有可撤销的操作。')
        for ev in rows:
            need(ev['day']==self.day,'跨天记录请在单词管理中处理。')
            self.reverse(ev,active)
        return dict(count=len(rows))

    def convert(self,g,method):
        idx=g['current']
        need(g['kind'] in FORMAL and idx>=0,'只有进行中的正式任务可以转换。')
        eid=g['slots'][idx]['e']
        t=g['tasks'][str(eid)]
        need(t['status']=='open' and t['method']!=method and method in ('recall','read'),'请先选择另一种练习方式。')
        need(not t.get('changed'),'本词已经转换，需先撤销才能再次转换。')
        need(not any(s['e']==eid and s['state']=='pending' for s in g['slots']),'本词仍有语音待确认，请先完成结算。')
        before=dict(task=copy.deepcopy(t),slots=[],current=idx,replacement=len(g['slots']))
        for i,s in enumerate(g['slots']):
            if s['e']==eid:
                before['slots'].append([i,copy.deepcopy(s)])
                if s['state']=='done':s['prior']=True
                else:invalidate(s,'void')
        t.update(method=method,goal=1,status='open',changed=True)
        g['slots'].append(dict(e=eid,n=1,state='open',gen=1))
        g['order'][g['order'].index(idx)]=len(g['slots'])-1
        reopen(g,len(g['slots'])-1)
        self.cancel_audio_for_word(g,eid)
        self.log(self.entry(eid,g['book']),'convert',gid=g['id'],kind=g['kind'],before=before)

    def undo_conversion(self,g,eid,before):
        g['tasks'][str(eid)]=before['task']
        for i,s in before['slots']:
            s['gen']=g['slots'][i]['gen']+1
            g['slots'][i]=s
        replacement=before['replacement']
        invalidate(g['slots'][replacement],'void')
        if replacement in g['order']:g['order'][g['order'].index(replacement)]=before['current']
        reopen(g,before['current'])
