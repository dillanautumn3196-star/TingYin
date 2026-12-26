from .store import need,uid,unpack
from .rules import shift
import math,statistics

class Statistics:
    def track_time(self,book,kind,seconds):
        need(kind in ('new','review','listen','free','practice') and 0<seconds<=3600,'无效的计时值。')
        self.put('timers',id=uid(),book=book,day=self.day,kind=kind,seconds=seconds)
        return dict(saved=True)
    def stats(self,book,period=14):
        self.book(book)
        need(period in (7,14,30,90,365),'统计区间不支持。')
        dates=[shift(self.day,n) for n in range(1-period,1)]
        data=self.all("""SELECT day, SUM(op='read') reads,SUM(op='read' AND origin='mic') voice,
             
             SUM(op='master') master,SUM(op='listen') heard,SUM(kind IN ('free','practice') AND finish!='') extra,
             SUM(op='forgot' AND finish IN ('new','review')) forgot,
             SUM(op='fuzzy' AND finish IN ('new','review')) fuzzy,
             SUM(op='remember' AND finish IN ('new','review')) remember
             FROM events WHERE book=? AND day BETWEEN ? AND ? AND active=1 GROUP BY day""",book,dates[0],self.day)
        times=self.all("""SELECT day,ROUND(SUM(CASE WHEN kind!='listen' THEN seconds ELSE 0 END)) seconds,
               ROUND(SUM(CASE WHEN kind='listen' THEN seconds ELSE 0 END)) audio FROM timers
               WHERE book=? AND day BETWEEN ? AND ? GROUP BY day""",book,dates[0],self.day)
        days={d:dict(day=d,learn=0,review=0,reads=0,voice=0,master=0,heard=0,extra=0,forgot=0,fuzzy=0,remember=0,seconds=0,audio=0) for d in dates}
        finishes=self.all("""SELECT finish_day day,SUM(finish='new') learn,SUM(finish='review') review FROM events
                           WHERE book=? AND finish_day BETWEEN ? AND ? AND active=1 AND finish IN ('new','review') GROUP BY finish_day""",
                           book,dates[0],self.day)
        for r in data+times+finishes:days[r['day']].update(r)
        return dict(days=list(days.values()),recent=self.all("""SELECT a.id,a.eid,a.op,a.kind,a.finish,a.origin,a.stamp,a.day,e.word,e.meaning
          FROM events a JOIN entries e ON a.eid=e.id WHERE a.book=? AND day>=? AND a.active=1 AND e.hidden=0 ORDER BY a.id DESC LIMIT 100""",book,dates[0]))
    def detail(self,book,eid,offset=0):
        e=self.entry(eid,book)
        history=self.all("""SELECT id,day,op,kind,finish,origin,stamp,active FROM events WHERE book=? AND eid=? ORDER BY id DESC LIMIT 100 OFFSET ?""",book,eid,max(0,int(offset)))
        counts=self.one("""SELECT COUNT(*) n,COALESCE(SUM(op='read'),0) reads,COALESCE(SUM(op='forgot'),0) forgot,
                 COALESCE(SUM(op='remember'),0) remember,COALESCE(SUM(op='fuzzy'),0) fuzzy
                 FROM events WHERE book=? AND eid=? AND active=1""",book,eid)
        return dict(entry=e,history=history,counts=counts)
    def estimate(self,data):
        b=data['book']
        n={'new':data['new']['open']*b['plan']['goal'],'review':data['review']['open']}
        groups=self.all("""SELECT g.body,group_concat(a.eid) ids FROM assignments a JOIN groups g ON g.id=a.gid
                  WHERE a.day=? AND a.book=? AND a.status='open' GROUP BY g.id""",self.day,b['id'])
        for row in groups:
            g=unpack(row['body'])
            ids=set(row['ids'].split(','))
            remaining=sum(str(x['e']) in ids and x['state'] in ('open','skip','pending','hold') for x in g['slots'])
            n[g['kind']]+=remaining-len(ids)*(b['plan']['goal'] if g['kind']=='new' else 1)
        total=0
        for k in n:
            if n[k]<1:continue
            times=[r['duration'] for r in self.all("""SELECT duration FROM events WHERE book=? AND kind=? AND active=1 AND duration>=.3 AND duration<=60
                        AND day>=? ORDER BY id DESC LIMIT 100""",b['id'],k,shift(self.day,-6))]
            if len(times)<20:return None
            total+=statistics.median(times)*n[k]
        return math.ceil(total/60) if total else None
