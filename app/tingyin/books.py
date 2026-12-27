"""One versioned wordbook. Files and pasted AI replies share a decoder."""
import base64, binascii, hashlib, json, re, unicodedata
from pathlib import Path
from .store import FIELDS,Notice,need,pack,unpack,uid
from .rules import shift

LIMITS=(180,240,64,900,1400,1400,120)
LABELS=('英文','音标','词性','释义','例句','例句翻译','分类')
MAX_ROWS=10000
MAX_BYTES=20*1024*1024
FIELD_SET=frozenset(FIELDS)
def clean(s):
    return ' '.join(unicodedata.normalize('NFC',str(s or '')).split())
def name_ok(s):
    need(isinstance(s,str),'请填写词书名称。')
    s=clean(s)
    need(1<=len(s)<=64 and '\x00' not in s,'词书名称需为 1—64 个字。')
    return s
def only_fields(row):
    return {k:clean(row.get(k)) for k in FIELDS}
def unique_keys(pairs):
    obj={}
    for k,v in pairs:
        need(k not in obj,'同一个位置出现了重复字段，请让 AI 每个字段只写一次，避免覆盖内容。')
        obj[k]=v
    return obj
def check_record(row,index,internal=False):
    prefix='第 '+str(index+1)+' 条'
    need(isinstance(row,dict),prefix+'不是有效词条，请按提示词重新整理。')
    allowed=FIELD_SET|({'inferred','accept'} if internal else {'inferred'})
    extra=set(row)-allowed
    if extra:raise Notice(prefix+'有未识别的字段「'+str(sorted(extra)[0])[:45]+'」。请使用听音提示词重新整理，以免丢失内容。')
    for k in FIELD_SET:
        if k in row:
            need(isinstance(row[k],str),prefix+'的 '+k+' 应为文字，缺失时请留空或省略。')
    for k in ('inferred','accept'):
        if k in row:need(type(row[k]) is bool,prefix+'的 '+k+' 只能是 true 或 false。')
    return row

def parse(name='',data='',text='',**extra):
    need(not extra,'仅支持听音标准词书，请复制提示词整理后再导入。')
    need(isinstance(name,str) and isinstance(data,str) and isinstance(text,str),'请粘贴完整的词书，或选择 .json 文件。')
    need(not name or Path(name).suffix.lower()=='.json','只接收听音词书（.json）。其他资料请用上方提示词整理后粘贴。')
    need(not (data and text),'每次只导入一本词书。')
    try:
        raw=base64.b64decode(data,validate=True) if data else text.encode('utf8')
        need(0<len(raw)<=MAX_BYTES,'请导入 20 MB 以内的非空词书。')
        txt=raw.decode('utf-8-sig').strip().lstrip('\ufeff').strip()
    except (binascii.Error,UnicodeError):raise Notice('请使用 UTF-8 编码的听音词书，或直接粘贴整理结果。')
    if txt.startswith('```'):
        fence=re.fullmatch(r'```(?:json)?[ \t]*\r?\n(.*?)\r?\n[ \t]*```',txt,re.I|re.S)
        need(fence,'代码块可能没有复制完整。请只复制一个完整的词书代码块。')
        txt=fence[1].strip()
    need(txt.startswith('{'),'这还不是听音词书。请复制提示词，和资料一起交给 AI，再粘贴返回的完整代码。')
    try:
        doc=json.loads(txt,object_pairs_hook=unique_keys)
        pack(doc).encode('utf8')
    except Notice:raise
    except json.JSONDecodeError as e:
        raise Notice(f'第 {e.lineno} 行第 {e.colno} 列附近格式有误。请检查是否只复制了一本完整的词书。较长资料可分批整理。')
    except (ValueError,RecursionError,UnicodeError):
        raise Notice('请检查词书是否包含无效字符或过多嵌套。')
    need(isinstance(doc,dict),'请一次粘贴一本听音词书。')
    need(doc.get('version') not in (7,8) and 'items' not in doc,'这是旧版进度备份，请在设置的「数据与备份」里迁入。')
    need(type(doc.get('version')) is int and doc.get('version')==1,'需要第 1 版听音词书（version 为数字 1）。请用提示词重新整理。')
    need(not set(doc)-{'version','name','words'},'词书最外层只应有 version、name 和 words，请用提示词重新整理。')
    rows=doc.get('words')
    need(isinstance(rows,list) and rows,'词书的 words 列表中至少要有一个词条。')
    need(len(rows)<=MAX_ROWS,'一次最多导入 10,000 条，请按章节分批追加。')
    title=doc.get('name','')
    need(isinstance(title,str),'词书名称应为文字。')
    title=name_ok(clean(title) or Path(name).stem[:64] or '我的词书')
    return dict(name=title,rows=[check_record(row,i) for i,row in enumerate(rows)])

def problem(r,importing=False):
    if not r['word']:return '缺少英文'
    if not re.search('[a-z]',r['word'],re.I):return '请填写英文单词或短语'
    if importing:
        if re.match(r'^(?:[•*#·\-]\s+|[(（]?\d+\s*[)）.、:：]\s*|\d+\s+)',r['word']):return '请从英文中去掉序号'
        if re.search(r'(?:\s|\()(?:n|v|vi|vt|adj|adv|prep|pron|conj|num|art|aux|int|phr)\.\)?$',r['word'],re.I):return '请把词性移到词性栏'
        if re.search(r'[\u3400-\u9fff<>{}\[\]|/\\]',r['word']):return '请只保留英文单词或短语'
    if not r['meaning']:return '缺少中文释义'
    if importing and not re.search(r'[\u3400-\u9fff\uf900-\ufaff\U00020000-\U0002ffff]',r['meaning']):return '请填写中文释义'
    for k,n,label in zip(FIELDS,LIMITS,LABELS):
        if len(r[k])>n:return label+'最多 '+str(n)+' 个字符'
        if '\0' in r[k]:return label+'含无效字符'
    if r['word'][0] in '=+@' or re.search('[\u3400-\u9fff]',r['word']):return '请检查英文列'
    return ''

class Books:
    def entries(self,book):
        b=self.book(book)
        rows=self.all("""SELECT e.*,coalesce(f.days,0) forgot_days,coalesce(f.days,0)>=2 AND e.mastered=0 AS repeated,
                      EXISTS(SELECT 1 FROM meta WHERE key='inferred:'||e.id) AS inferred
                      FROM entries e LEFT JOIN (SELECT eid,count(distinct day) AS days FROM events
                      WHERE book=? AND op='forgot' AND day BETWEEN ? AND ? AND active=1 GROUP BY eid) f ON f.eid=e.id
                      WHERE e.book=? AND e.hidden=0 ORDER BY e.id""",book,shift(self.day,-6),self.day,book)
        active={}
        for x in self.all("SELECT body FROM groups WHERE book=? AND kind='new' AND state!='done'",book):
            g=unpack(x['body'])
            for k,t in g['tasks'].items():
                if t['status']=='open':
                    n=sum(s['state']=='done' and not s.get('prior') and s['e']==int(k) for s in g['slots'])
                    if n:active[int(k)]=f"{n}/{t['goal']}"
        for r in rows:
            r['tags']=unpack(r['tags'])
            r['inferred']=bool(r['inferred'])
            r['repeated']=bool(r['repeated'] or ('易忘' in r['tags'] and not r['mastered']))
            r['progress']=active.get(r['id'],'')
        return dict(book=b,rows=rows)

    def preview(self,book=None,name='',rows=None):
        need(isinstance(rows,list) and 0<len(rows)<=MAX_ROWS,'请选择 1—10,000 个词义。')
        need(book is None or (type(book) is int and book>0),'请选择有效的目标词书。')
        have=set()
        spell={}
        cap={}
        rev=0
        if book:
            b=self.book(book)
            need(not b['archived'],'请先恢复目标词书。')
            rev=b['rev']
            for item in self.all('SELECT word,meaning FROM entries WHERE book=? AND hidden=0 ORDER BY id',book):
                w=item['word']
                have.add((w,item['meaning']))
                spell.setdefault(w,item['meaning'])
                cap.setdefault(w.casefold(),w)
        result=[]
        for idx,row in enumerate(rows):
            v=only_fields(check_record(row,idx,internal=True))
            w=v['word']
            inferred=row.get('inferred',False)
            why=problem(v,importing=True)
            status='issue' if why else 'ok'
            identity=w,v['meaning']
            previous=''
            if not why:
                if identity in have:status,why='duplicate','同词同义，保留原记录'
                elif row.get('accept') is not True and (w in spell or w.casefold() in cap):
                    status,why='conflict','释义不同' if w in spell else '大小写不同'
                    other=w if w in spell else cap[w.casefold()]
                    previous=(('' if other==w else other+' · ')+spell[other])
                else:
                    why='新增义项' if w in spell else '可导入'
                    have.add(identity)
                    spell.setdefault(w,v['meaning'])
                    cap.setdefault(w.casefold(),w)
            result.append(dict(**v,status=status,reason=why,index=idx,inferred=inferred,previous=previous))
        ticket=hashlib.sha256(pack([self.epoch,book,name,rev,result]).encode()).hexdigest()
        return dict(rows=result,ticket=ticket)

    def commit(self,ticket,**args):
        preview=self.preview(**args)
        need(ticket==preview['ticket'],'词书或内容已变更，请重新预览。','CONFLICT')
        rows=[r for r in preview['rows'] if r['status']=='ok']
        need(rows,'没有可以导入的词条。请检查标记的问题。')
        batch=uid()
        book=args.get('book')
        if book:
            self.insert_entries(book,rows,batch)
            self.db.execute("UPDATE books SET rev=rev+1 WHERE id=?",(book,))
        else:
            book=self.create_book(name_ok(args.get('name')),rows,batch)
        # Store optional provenance independently of study state, in the existing
        # metadata table. Export can then preserve it without a database upgrade.
        if any(r['inferred'] for r in rows):
            ids=self.all('SELECT id FROM entries WHERE book=? AND batch=? ORDER BY id',book,batch)
            for item,row in zip(ids,rows):
                if row['inferred']:self.setmeta('inferred:'+str(item['id']),True)
        self.put('imports',id=batch,book=book,day=self.day,details=pack(dict(count=len(rows))))
        self.preferences(dict(active=book))
        return dict(count=len(rows),book=book,batch=batch)

    def book_action(self,op,book=None,name='',**args):
        need(op!='create','请导入标准词书后再添加单词。')
        b=self.book(book)
        if op=='rename':self.update('books',book,name=name_ok(name))
        elif op in ('archive','restore'):
            self.update('books',book,archived=int(op=='archive'))
        elif op in ('delete','reset'):
            need(name==b['name'],'输入的词书名称与原名称不符。')
            self.db.execute("DELETE FROM meta WHERE key IN (SELECT 'carry:'||id FROM entries WHERE book=?)",(book,))
            if op=='delete':
                self.db.execute("DELETE FROM meta WHERE key IN (SELECT 'inferred:'||id FROM entries WHERE book=?)",(book,))
                self.db.execute("DELETE FROM books WHERE id=?",(book,))
            else:
                self.db.execute("UPDATE entries SET learned='',due='',reviewed='',mastered=0,snooze='',read=0,recall=0,guard=0,last='' WHERE book=?",(book,))
                for table in ('groups','assignments','lists','events','timers','screening'):
                    self.db.execute('DELETE FROM '+table+' WHERE book=?',(book,))
        elif op=='undoImport':
            batch=args.get('batch')
            need(self.val('SELECT 1 FROM imports WHERE id=? AND book=?',batch,book),'找不到这个导入批次。')
            ids=[r['id'] for r in self.all("SELECT id FROM entries WHERE book=? AND batch=? AND hidden=0",book,batch)]
            need(ids,'这批词已经移出。')
            self.bulk(book,ids,'hide')
        else:raise Notice('无效的词书操作。')
        self.db.execute("UPDATE books SET rev=rev+1 WHERE id=?",(book,))
        return dict(book=book)

    def edit_entry(self,book,row,eid=None):
        need(not self.book(book)['archived'],'请先恢复词书。')
        v=only_fields(row)
        msg=problem(v,importing=True)
        need(not msg,msg)
        need(not self.val("SELECT id FROM entries WHERE book=? AND word=? AND meaning=? AND hidden=0 AND id<>?",book,v['word'],v['meaning'],eid or 0),'已有相同拼写与释义的词条。')
        if eid:
            old=self.entry(eid,book)
            if old['meaning']!=v['meaning']:
                self.db.execute('DELETE FROM meta WHERE key=?',('inferred:'+str(eid),))
            for g in self.related(book,eid):
                self.cancel_audio_for_word(g,eid)
                for x in g['slots']:
                    if x['e']==eid:x['gen']+=1
                self.persist(g)
            self.update('entries',eid,**v)
            self.log(old,'edit',kind='manage')
        else:eid=self.put('entries',book=book,**v)
        self.db.execute("UPDATE books SET rev=rev+1 WHERE id=?",(book,))
        return dict(eid=eid)

    def screen(self,book,body=None,finish=False):
        self.book(book)
        if body is None:
            return self.screen_state(book)
        need(len(pack(body))<=500000,'预筛清单过大。')
        if not finish:
            self.db.execute('INSERT OR REPLACE INTO screening VALUES(?,?)',(book,pack(body)))
            return dict(saved=True)
        bundle=uid()
        n=0
        for key,value in body['marks'].items():
            if value=='master':n+=self.mark(book,int(key),'master',bundle=bundle)
            elif value=='unsure':self.mark(book,int(key),'tag_add',tags=['不确定'],bundle=bundle)
        self.db.execute("DELETE FROM screening WHERE book=?",(book,))
        return dict(count=n,bundle=bundle)
    def screen_state(self,book):
        return unpack(self.val("SELECT body FROM screening WHERE book=?",book) or '{"i":0,"marks":{}}')
