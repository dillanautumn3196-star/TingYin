"""A slot earns one credit. A turn owns at most one navigation."""
import time
from .store import need, Notice, uid, unpack, PROGRESS
from . import rules

FORMAL=('new','review')
READS=('read','remember','fuzzy','forgot','listen')
UNFINISHED=('open','skip','pending')

class Study:
    def start(self,book,kind='new',gid=None,ids=None,method='read',goal=1,direction=None,another=False):
        b=self.book(book)
        need(not b['archived'],'词书已归档。')
        p=b['plan']
        need(kind in ('new','review','free','listen','demo','practice'),'未知学习方式。')
        if kind in FORMAL:
            if self.prefs()['first']:self.preferences({'first':False})
            self.ensure_list(b,kind)
            rows=self.all("""SELECT a.eid,a.gid,g.state FROM assignments a LEFT JOIN groups g ON a.gid=g.id
                            WHERE a.book=? AND a.day=? AND a.kind=? AND a.status='open' ORDER BY a.seq""",book,self.day,kind)
            old=[x for x in rows if x['gid'] and x['state']!='done']
            if not gid and old:
                live=next((x for x in old if x['state']=='live'),None)
                if live:gid=live['gid']
                elif not another or not any(not x['gid'] for x in rows):gid=old[0]['gid']
            if gid:
                need(any(x['gid']==gid for x in old),'该组不在今天的计划里，请重新选择任务。','STALE')
                g=self.group(gid)
                self.align(g)
                g['turn']+=1
                self.persist(g)
                return self.display(g)
            ids=[x['eid'] for x in rows if not x['gid']][:p['size']]
            need(ids,'今天暂时没有可安排的'+('新词' if kind=='new' else '复习词')+'。')
            method='read' if kind=='new' else p['review']
            goal=p['goal'] if kind=='new' else 1
        elif gid:
            g=self.group(gid)
            need(g['book']==book and g['kind']==kind,'练习归属不一致。')
            g['turn']+=1
            self.persist(g)
            return self.display(g)
        else:
            need(isinstance(ids,list) and 0<len(ids)<=500,'请选择 1 到 500 个词。')
            ids=list(dict.fromkeys(ids))
            for e in ids:need(not self.entry(e,book)['hidden'],'词条已移除。')
            if kind=='listen':method='listen'
            if kind=='demo':goal=1
            if method!='read':goal=1
        need(method in ('read','recall','listen') and goal in (1,2,3),'练习参数无效。')
        direction=direction or p['direction']
        need(direction in ('en','zh','audio'),'请选择回忆方式。')
        slots=[dict(e=e,n=n,state='open',gen=1) for e,n in rules.arrange(ids,goal)]
        g=dict(id=uid(),kind=kind,book=book,day=self.day,turn=1,current=0,slots=slots,direction=direction,
               tasks={str(e):dict(method=method,goal=goal,status='open') for e in ids},
               recent=[],order=list(range(len(slots))))
        if kind in FORMAL:
            self.db.executemany('UPDATE assignments SET gid=? WHERE book=? AND day=? AND eid=?',
                                [(g['id'],book,self.day,e) for e in ids])
        self.persist(g)
        return self.display(g)

    def align(self,g):
        if g['kind'] not in FORMAL:return
        allowed={r['eid'] for r in self.all("SELECT eid FROM assignments WHERE book=? AND day=? AND gid=? AND status='open'",
                                         g['book'],self.day,g['id'])}
        for s in g['slots']:
            if s['e'] not in allowed and s['state'] in UNFINISHED:
                s.update(was=s['state'],state='hold',gen=s['gen']+1)
            elif s['e'] in allowed and s['state']=='hold':
                s['state']=s.pop('was','open')
        if g['current']>=0 and g['slots'][g['current']]['state']=='hold':
            self.advance(g)
        # Quota changes can reinstate an open slot outside the current repair
        # pass. Leave skipped slots for explicit repair and resume untouched ones.
        opened=[i for i,s in enumerate(g['slots']) if s['state']=='open']
        included=set(g['order'])
        g['order'].extend(i for i in opened if i not in included)
        if g['current']<0 and opened:
            g['current']=next(i for i in g['order'] if g['slots'][i]['state']=='open')
            g['turn']+=1
        if g['current']>=0:
            order=g['order']
            at=order.index(g['current'])
            passed=[i for i in order[:at] if g['slots'][i]['state']=='open']
            if passed:
                g['order']=[i for i in order[:at] if g['slots'][i]['state']!='open']+order[at:]+passed
        g['day']=self.day

    def display(self,g):
        ids=list(map(int,g['tasks']))
        words={}
        marks=','.join('?'*len(ids))
        for e in self.all(f'SELECT * FROM entries WHERE book=? AND id IN ({marks})',g['book'],*ids):
            e['tags']=unpack(e['tags'])
            words[str(e['id'])]=e
        slots=g['slots']
        summary={k:sum(t['status']==k for t in g['tasks'].values()) for k in ('complete','master','later')}
        summary['completed']=summary.pop('complete')
        summary.update(reads=sum(s.get('op')=='read' and s['state']=='done' for s in slots),
                       missing=sum(s['state'] in UNFINISHED for s in slots),
                       pending=sum(s['state']=='pending' for s in slots))
        summary['more']=bool(g['current']<0 and g['kind'] in FORMAL and self.val(
            "SELECT 1 FROM assignments WHERE book=? AND day=? AND kind=? AND status='open' AND gid='' LIMIT 1",
            g['book'],self.day,g['kind']))
        senses=[]
        if g['current']>=0 and g['kind'] not in ('listen','demo'):
            here=slots[g['current']]
            word=words[str(here['e'])]['word']
            senses=self.all('SELECT id,category,pos,meaning FROM entries WHERE book=? AND hidden=0 AND word=? ORDER BY id',g['book'],word)
            if len(senses)<2:senses=[]
            else:
                eligible=self.sense_slots(g)
                for e in senses:e['available']=e['id'] in eligible
        past,recent=self.navigation(g)
        return dict(g=g,words=words,summary=summary,senses=senses,canPrevious=bool(past),canRevisit=list(recent))

    @staticmethod
    def navigation(g):
        # One word can occur several times in the same round. The recent
        # overview is deduplicated, so navigate by position in the actual order.
        order=g['order']
        if g['current'] not in order:return [],{}
        slots=g['slots']
        def visited(i):
            x=slots[i]
            return not x.get('prior') and (x['state'] in ('done','skip','pending') or
                   (x['state']=='void' and x.get('visited') and g['tasks'][str(x['e'])]['status'] in ('master','later')))
        past=[i for i in order[:order.index(g['current'])] if visited(i)]
        recent={slots[i]['e']:i for i in reversed(g.get('forward',[])) if visited(i)}
        recent.update((slots[i]['e'],i) for i in past)
        return past,{e:recent[e] for e in g['recent'] if e in recent}

    def previous(self,g,eid=None):
        past,recent=self.navigation(g)
        if eid is None and not past:return
        if eid is not None:need(eid in recent,'该词已不在本轮回看范围内。','STALE')
        destination=past[-1] if eid is None else recent[eid]
        # Keep the original live slot intact. A left arrow neither skips the
        # word being left nor cancels any credit from the word being revisited.
        forward=g.setdefault('forward',[])
        if destination in forward:
            del forward[forward.index(destination):]
        else:
            forward.append(g['current'])
            forward.extend(reversed(past[past.index(destination)+1:]))
        g['current']=destination
        g['turn']+=1

    def sense_slots(self,g):
        at=g['current']
        if at<0 or g['slots'][at]['state']!='open':return {}
        order=g['order']
        here=g['slots'][at]['e']
        available={}
        for ix in order[order.index(at)+1:]:
            x=g['slots'][ix]
            if x['state']=='open' and x['e']!=here:
                available.setdefault(x['e'],ix)
        return available

    def choose_sense(self,g,eid):
        ix=self.sense_slots(g).get(eid)
        need(ix is not None,'这个义项已完成或不属于本组。')
        current=g['slots'][g['current']]
        original=self.entry(current['e'],g['book'])
        alternative=self.entry(eid,g['book'])
        need(not alternative['hidden'] and original['word']==alternative['word'],'仅可切换同一词书内的同形词。')
        # Reorder indices, never rewrite the entry IDs in study slots or their history.
        order=g['order']
        order.remove(ix)
        order.insert(order.index(g['current']),ix)
        g['current']=ix
        g['turn']+=1

    def advance(self,g):
        i=g['current']
        slots=g['slots']
        if i>=0:
            s=slots[i]
            if s['state']=='open':s['state']='skip'
            if s['state']=='void':s['visited']=True
            g['recent']=([s['e']]+[x for x in g['recent'] if x!=s['e']])[:10]
        # Retrace visited cards, including completed ones, before selecting
        # unvisited work. Never move to a withdrawn or suspended slot.
        while g.get('forward'):
            destination=g['forward'].pop()
            card=slots[destination]
            if destination in g['order'] and not card.get('prior') and (
                    card['state'] in (*UNFINISHED,'done') or card['state']=='void' and card.get('visited')):
                g['current']=destination
                g['turn']+=1
                return
        idx=g['order'].index(i)+1 if i in g['order'] else 0
        order=g['order']
        valid=[p for p in range(idx,len(order)) if slots[order[p]]['state']=='open']
        if valid and i>=0 and slots[order[valid[0]]]['e']==slots[i]['e']:
            later=next((k for k in valid if slots[order[k]]['e']!=slots[i]['e']),None)
            if later is not None:order.insert(valid[0],order.pop(later))
        g['turn']+=1
        g['current']=order[valid[0]] if valid else -1

    def assign(self,g,e,status):
        if g['kind'] not in FORMAL:return
        self.db.execute("UPDATE assignments SET status=? WHERE gid=? AND eid=? AND day=?",
                        (status,g['id'],e,self.day))

    def credit(self,g,index,mark,origin='manual',day=None,duration=0):
        day=day or self.day
        slot=g['slots'][index]
        if slot['state']=='done':return
        need(slot['state'] in UNFINISHED,'这个位置已停用。','STALE')
        eid=slot['e']
        t=g['tasks'][str(eid)]
        e=self.entry(eid,g['book'])
        need(t['status']=='open','该词已经处理。','STALE')
        need((mark=='read' and t['method']=='read') or (mark in ('forgot','fuzzy','remember') and t['method']=='recall') or
             (mark=='listen' and t['method']=='listen'),'当前学习方式不支持这个操作。')
        before={k:e[k] for k in PROGRESS}
        slot.update(state='done',op=mark,day=day,origin=origin,gen=slot['gen']+1)
        done=[s for s in g['slots'] if s['e']==eid and s['state']=='done' and not s.get('prior')]
        finish=''
        when=day
        if len(done)>=t['goal']:
            t['status']='complete'
            finish=g['kind']
            if finish in FORMAL:
                when=max(s['day'] for s in done)
                new=rules.first(when,mark) if finish=='new' else rules.review(e,mark,when)
                self.update('entries',eid,**new)
                self.db.execute("UPDATE assignments SET status='complete' WHERE gid=? AND eid=? AND day=?",(g['id'],eid,when))
                if when!=self.day:
                    # A sealed recording completed yesterday's task. A newer same-task
                    # reservation is released without automatically drawing another word.
                    self.db.execute("DELETE FROM assignments WHERE gid=? AND eid=? AND day=? AND status='open'",
                                    (g['id'],eid,self.day))
        if g['kind']!='demo':
            self.log(e,mark,kind=g['kind'],gid=g['id'],slot=index,finish=finish,origin=origin,before=before,day=day,duration=duration,finish_day=when)

    def action(self,gid,turn,slot,op,**p):
        g=self.group(gid)
        need(g['turn']==turn and slot==g['current'],'页面已经切换，请使用当前位置。','STALE')
        if g['kind'] in FORMAL and g['day']!=self.day:
            self.ensure_list(self.book(g['book']),g['kind'])
            self.align(g)
            if g['current']!=slot:
                self.persist(g)
                return self.display(g)
        if op=='sense':
            self.choose_sense(g,p.get('eid'))
        elif op=='convert':
            self.convert(g,p.get('method'))
        elif op=='undo':
            self.undo(g['book'],active=g)
        elif op in ('master','later','star','save','tags','unstar','toggle'):
            need(g['kind']!='demo','试学不会修改词书。')
            need(slot>=0 or 'eid' in p,'请选择要处理的词。')
            eid=p.get('eid') or g['slots'][slot]['e']
            need(str(eid) in g['tasks'],'请选择本组词条。')
            self.mark(g['book'],eid,op,active=g,until=p.get('until'),tags=p.get('tags'))
        elif op=='settle':
            i=next((j for j,x in enumerate(g['slots']) if x['e']==int(p['eid']) and x['state']=='pending'),None)
            need(i is not None,'这次跟读已经处理。','STALE')
            self.credit(g,i,'read')
        elif op=='repair':
            need(slot==-1,'请先结束当前一轮。')
            todo=[i for i,s in enumerate(g['slots']) if s['state'] in UNFINISHED]
            need(todo,'本组已经完成。')
            for i in todo:
                s=g['slots'][i]
                s.update(state='open',gen=s['gen']+1)
            g.update(current=todo[0],order=todo,turn=turn+1,forward=[])
        else:
            need(slot>=0,'已经到达本组末尾。','STALE')
            if op in ('previous','revisit'):
                self.previous(g,p['eid'] if op=='revisit' else None)
            elif op=='next':
                if p.get('uncertain') and g['slots'][slot]['state']=='open' and g['tasks'][str(g['slots'][slot]['e'])]['method']=='read':
                    g['slots'][slot]['state']='pending'
                self.advance(g)
            elif op in ('confirm','remember','fuzzy','forgot','listen'):
                if g['slots'][slot]['state']!='void':
                    self.credit(g,slot,'read' if op=='confirm' else op,duration=max(0,min(600,float(p.get('duration',0)))))
                if op in ('confirm','listen') or p.get('advance'):self.advance(g)
            else:raise Notice('当前操作不可用。')
        self.persist(g)
        return self.display(g)

    def seal(self,gid,turn,slot,read,commands):
        g=self.group(gid)
        need(g['current']==slot and slot>=0 and turn==g['turn'],'该词已经翻过。','STALE')
        s=g['slots'][slot]
        t=g['tasks'][str(s['e'])]
        can_read=bool(read and t['method']=='read' and s['state'] in UNFINISHED)
        attempt=uid()
        self.db.execute("UPDATE attempts SET state='cancelled' WHERE gid=? AND slot=? AND state='pending'",(gid,slot))
        self.put('attempts',id=attempt,gid=gid,turn=turn,slot=slot,gen=s['gen'],day=self.day,
                 state='pending',stamp=int(time.time()*1000),can_read=can_read,commands=bool(commands))
        if can_read:
            s['state']='pending'
            self.persist(g)
        return dict(attempt=attempt)

    def audio_target(self,attempt):
        with self.lock:
            a=self.one("SELECT * FROM attempts WHERE id=? AND state='pending'",attempt)
            need(a,'本次语音已取消。','STALE')
            g=self.group(a['gid'])
            s=g['slots'][a['slot']]
            need(a['gen']==s['gen'],'本次语音已取消。','STALE')
            return self.entry(s['e'],g['book'])['word'],bool(a['can_read']),bool(a['commands'])

    def settle(self,attempt,action,duration=0):
        """The decoder may settle its sealed slot. It never navigates."""
        with self.lock,self.db:
            self.day=self.today()
            a=self.one("SELECT * FROM attempts WHERE id=? AND state='pending'",attempt)
            if not a:return dict(action='stale')
            g=self.group(a['gid'])
            i=a['slot']
            s=g['slots'][i]
            active=g['turn']==a['turn'] and g['current']==i
            self.update('attempts',attempt,state='settled')
            if a['gen']!=s['gen'] or time.time()*1000-a['stamp']>10000:return dict(action='stale')
            if action=='match' and a['can_read'] and s['state']=='pending':
                self.credit(g,i,'read','mic',a['day'],min(600,max(0,duration)))
            else:
                if s['state']=='pending':
                    s['state']='open' if active else 'skip'
                if not active:action='stale'
            self.persist(g)
            return dict(action=action,active=active,v=self.display(g))

    def cancel_audio(self,gid):
        self.db.execute("UPDATE attempts SET state='cancelled' WHERE gid=? AND state='pending'",(gid,))
        return dict(ok=True)
