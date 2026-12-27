"""Compatibility bridge for exported TingYin 7 / 8 records. Never reads browser storage."""
from datetime import date
import hashlib
from .store import need,pack,unpack,uid,PLAN
from . import ASSETS
from .books import clean,name_ok,problem
from .rules import shift

def day_string(v):
    if not v:return ''
    need(isinstance(v,str) and date.fromisoformat(v).isoformat()==v,'旧版日期格式有误。')
    return v

def manifest(data):
    need(isinstance(data,dict) and data.get('version') in (7,8) and isinstance(data.get('items'),dict) and isinstance(data.get('settings'),dict),'请选择 Windows 旧版完整进度 JSON 备份。普通词书请在「我的词书」中导入。')
    # Old progress files reference some words by ID without spelling out the
    # definition. Recover only words tied to a record, log or open session.
    legacy=unpack((ASSETS/'legacy-v8.json').read_text('utf8'))
    lex={**data.get('lex',{}),**legacy}
    stock=list(legacy)
    links=set(data['items'])
    for row in data.get('log',{}).values():links.update(row)
    for bid,q in data.get('sessions',{}).items():links.update(bid+':'+w for w in q.get('queue',[]))
    groups=[]
    for bid,title,words in [('4','基础英语',stock[:3]),('A','日常英语',stock[3:6]),('S','供应链英语',stock[6:])]:
        linked=[w for w in words if bid+':'+w in links]
        if linked:groups.append(dict(id=bid,name=title,words=linked))
    custom=data.get('custom',[])
    need(len(custom)<=30 and all(b.get('id') not in ('4','A','S') for b in custom),'旧版自建词书数量或书号异常。')
    groups.extend(custom)
    need(groups,'旧版备份中没有自建词书或可恢复的学习记录。')
    need(len(groups)<=33,'旧版自建词书数量异常。')
    ids=set()
    keys=set()
    for b in groups:
        bid=b['id']
        need(isinstance(bid,str) and bid not in ids and ':' not in bid,'旧版书号有重复。')
        ids.add(bid)
        need(0<len(b['words'])<=500 and len(set(b['words']))==len(b['words']),'旧版单词列表有误。')
        b=dict(b)
        name_ok(b['name'])
        for word in b['words']:
            need(word in lex and len(lex[word])==6 and clean(lex[word][1]),'旧词书有词条缺少释义。')
            keys.add(bid+':'+word)
    items=data['items']
    need(set(items)<=keys,'部分记录无法归入原词书，已停止迁移。')
    for it in items.values():
        need(isinstance(it,dict) and type(it.get('stage',0)) is int and it.get('stage',0) in range(5),'旧复习阶段有误。')
        for k in ('learn','review','due','started'):day_string(it.get(k))
    for d,row in data.get('log',{}).items():
        day_string(d)
        need(set(row)<=keys and all(k in ('learn','review','extra') for k in row.values()),'旧版历史记录有误。')
    for bid,g in data.get('sessions',{}).items():
        need(bid in ids and g['mode'] in ('learn','review','practice') and 0<=g['i']<len(g['queue']) and
             all(bid+':'+w in keys for w in g['queue']),'旧学习组无法定位到原词书。')
    ticket=hashlib.sha256(pack(data).encode()).hexdigest()
    stats=dict(books=len(groups),entries=len(keys),mastered=sum(bool(v.get('master')) for v in items.values()),
               starred=sum(bool(v.get('star')) for v in items.values()),learned=sum(bool(v.get('learn')) for v in items.values()),
               sessions=len(data.get('sessions',{})),ticket=ticket,daily=data['settings'].get('goal',5),cap=data['settings'].get('review',10))
    return groups,lex,stats

class Migration:
    def migration(self,data):
        r=manifest(data)[2]
        r['existing']=bool(self.meta('old:'+r['ticket']))
        return r
    def migrate(self,data,ticket):
        groups,lex,meta=manifest(data)
        need(ticket==meta['ticket'],'旧备份内容已更改，请重新预览。')
        known=self.meta('old:'+ticket)
        if known:
            need(self.val('SELECT 1 FROM books WHERE id=?',known['book']),'已迁入过这份备份，请在本地备份中恢复。')
            return known
        plan=self.validate_plan(dict(PLAN,daily=meta['daily'],cap=meta['cap']))
        source=uid()
        ids={}
        ref={}
        for b in groups:
            bid=b['id']
            book=self.create_book('旧版 · '+name_ok(b['name']),plan=plan)
            ids[bid]=book
            for w in b['words']:
                key=bid+':'+w
                it=data['items'].get(key,{})
                learn=it.get('learn','')
                ipa,cn,_,ex,tr,pos=lex[w]
                target=dict(word=clean(w),ipa=clean(ipa),meaning=clean(cn),example=clean(ex),translation=clean(tr),pos=clean(pos),category='')
                need(not problem(target),'旧词书内有不支持的单词格式。')
                due=it.get('due') or (shift(learn,1) if learn else '')
                eid=self.put('entries',book=book,**target,read=(0,1,3,4,5)[it.get('stage',0)],
                     learned=learn,due=due if not it.get('master') and learn else '',reviewed=it.get('review',''),
                     starred=int(bool(it.get('star'))),mastered=int(bool(it.get('master'))),
                     snooze=due if it.get('skip') and not it.get('master') else '')
                ref[key]=(book,eid)
        for d,row in data.get('log',{}).items():
            for key,outcome in row.items():
                book,eid=ref[key]
                finish={'learn':'new','review':'review'}.get(outcome,'free')
                self.log(dict(id=eid,book=book),'legacy',kind='legacy',finish=finish,origin='legacy',day=d)
                if d==self.day and finish in ('new','review'):
                    self.put('assignments',book=book,day=d,kind=finish,eid=eid,seq=0,status='complete')
        for b in groups:
            bid=b['id']
            book=ids[bid]
            for k in ('new','review'):
                already=self.val('SELECT count(*) FROM assignments WHERE day=? AND book=? AND kind=?',self.day,book,k)
                current=data.get('sessions',{}).get(bid)
                match=current and {'learn':'new','review':'review'}.get(current['mode'])==k
                if not already and not match:continue
                quota=plan['daily' if k=='new' else 'cap']
                self.put('lists',book=book,kind=k,day=self.day,quota=quota)
                left=max(0,quota-already)
                if match:
                    seq=current['queue'][current['i']:]+current['queue'][:current['i']]
                    for w in seq:
                        if not left:break
                        eid=ref[bid+':'+w][1]
                        e=self.entry(eid)
                        if e['mastered'] or e['snooze']>self.day or w in current.get('passes',[]):continue
                        if (k=='new')==bool(e['learned']):continue
                        if k=='review' and e['due']>self.day:continue
                        if self.val('SELECT 1 FROM assignments WHERE book=? AND day=? AND eid=?',book,self.day,eid):continue
                        self.put('assignments',book=book,day=self.day,kind=k,eid=eid,seq=quota-left+1)
                        left-=1
                self.reserve(book,k,left)
            practice=data.get('sessions',{}).get(bid)
            if practice and practice['mode']=='practice':
                seq=[ref[bid+':'+w][1] for w in practice['queue'][practice['i']:] if w not in practice.get('passes',[])]
                if seq:self.start(book,'free',ids=seq)
        old_order=['4','A','S']+[b['id'] for b in data.get('custom',[])]
        index=data.get('b',2)
        chosen=old_order[index] if type(index) is int and 0<=index<len(old_order) else None
        active=ids.get(chosen,ids[groups[0]['id']])
        self.preferences(dict(active=active))
        out=dict(book=active,books=ids,source=source)
        self.setmeta('old:'+ticket,out)
        # Preserve unmappable counters, plans and account-wide durations without attributing them to a book.
        self.setmeta('legacy:'+source,data)
        return out
