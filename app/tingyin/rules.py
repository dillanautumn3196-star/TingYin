"""Side-effect-free rules. All days and entry identities come from the caller."""
from datetime import date, timedelta
import math

def arrange(words, goal):
    def block(part, ordinal):
        return [(w,ordinal) for w in part]
    if goal==3 and len(words)>=4:
        mid=(len(words)+1)//2
        a,b=words[:mid],words[mid:]
        return block(a,1)+block(a,2)+block(b,1)+block(b,2)+block(words,3)
    return [(w,i) for i in range(1,goal+1) for w in words]

INTERVALS=(1,2,4,7,16,30,60)
def shift(day, days):
    return (date.fromisoformat(day)+timedelta(days=days)).isoformat()

def first(day, mark='read'):
    return dict(learned=day, due=shift(day,1), read=0, recall=0,
                guard=2 if mark=='forgot' else 0, last='' if mark=='read' else mark)

def interval(old,mark):
    p={k:old[k] for k in ('read','recall','guard','last')}
    guard_limit={2:3,1:7,0:60}[p['guard']]
    if mark=='read':
        p['read']=min(6,p['read']+1)
        days=min(guard_limit,INTERVALS[p['read']])
        p['guard']=max(0,p['guard']-1)
    else:
        p['last']=mark
        if mark=='remember':
            p['recall']=min(6,p['recall']+1)
            days=INTERVALS[p['recall']]
            p['guard']=0
        elif mark=='forgot':
            p['recall']=0
            p['guard']=2
            days=1
        elif mark=='fuzzy':
            days=min(guard_limit,math.ceil(INTERVALS[p['recall']]/2))
        else: raise ValueError('无效的复习结果')
    return p,days

def review(old,mark,day):
    p,days=interval(old,mark)
    return dict(p,due=shift(day,days),reviewed=day)

def forecast(fresh, existing, daily, cap, mode, days=30):
    """existing = (days until due relative to first day, book order, progress)."""
    import heapq
    heap=list(existing)
    heapq.heapify(heap)
    nxt=max([k for _,k,_ in heap],default=0)+1
    out=[]
    for d in range(days):
        count=0
        while count<cap and heap and heap[0][0]<=d:
            _,k,old=heapq.heappop(heap)
            p,gap=interval(old,'read' if mode=='read' else 'remember')
            heapq.heappush(heap,(d+gap,k,p))
            count+=1
        left=sum(1 for t,_,_ in heap if t<=d)
        n=min(daily,fresh)
        for i in range(n):
            heapq.heappush(heap,(d+1,nxt,dict(read=0,recall=0,guard=0,last='')))
            nxt+=1
        fresh-=n
        out.append(dict(day=d+1,due=count+left,review=count,left=left,new=n))
    return out
