"""Word tables, plain text and the standard word list share preview and commit."""
import base64, hashlib, io, json, re, unicodedata, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from . import ASSETS
from .audio import WORDS,LESSONS,EXTRA
from .store import FIELDS,Notice,need,pack,unpack,uid
from .rules import shift

ALIASES={
 'word':'英文,英语,词汇,英文单词,单词,单词或短语,英文单词或短语,词,english,term',
 'ipa':'音标,发音,phonetic', 'pos':'词性,part of speech',
 'meaning':'中文,中文释义,意思,释义,中文意思,单词释义,解释,词义,中文含义,chinese,definition,cn',
 'example':'例句,英文例句,sentence','translation':'例句翻译,例句中文,中文翻译,译文,翻译',
 'category':'标签,分类,章节,领域,类别,tag,chapter'
}
MAPPING={v:k for k,a in ALIASES.items() for v in a.split(',')+[k]}
LIMITS=(180,240,64,900,1400,1400,120)
LABELS=('英文','音标','词性','释义','例句','例句翻译','分类')
MAX_ROWS=10000
def clean(s):
    return ' '.join(unicodedata.normalize('NFC',str(s or '')).split())
def name_ok(s):
    s=clean(s)
    need(1<=len(s)<=64,'词书名称需为 1—64 个字。')
    return s
def only_fields(row):
    return {k:clean(row.get(k)) for k in FIELDS}
def local_word(word):
    if word in EXTRA:return dict(EXTRA[word],category='')
    if word not in WORDS:return {}
    ipa,meaning,_,example,translation,pos=WORDS[word]
    return dict(word=word,ipa=ipa,pos=pos,meaning=meaning,example=example,translation=translation,category='')
def source(name,rows):
    rows=[r for r in rows if any(clean(v) for v in r)]
    need(len(rows)<=MAX_ROWS+1,'一次最多导入 10,000 行，请将资料分批导入。')
    if not rows:return None
    n=max(map(len,rows))
    need(n<=60,'表格超过 60 列，请保留需要的列。')
    guess=[MAPPING.get(clean(v).lower().rstrip('*'),'') for v in rows[0]]
    header='word' in guess and ('meaning' in guess or n==1 or len([v for v in guess if v])>1)
    if header:
        titles=rows.pop(0)
        mapping=guess
    else:
        titles=[]
        mapping=list(FIELDS) if n==7 else ['word','meaning']
    need(len(rows)<=MAX_ROWS,'最多支持 10,000 行。')
    return dict(name=name,rows=rows,header=header,heads=(titles+['']*n)[:n],mapping=(mapping+['']*n)[:n])

def paragraphs(rows):
    out=[]
    for r in rows:
        if not r.strip():continue
        if '\t' in r:out.append(r.split('\t'))
        else:
            m=re.match(r'^(.+?)[ \u3000]+(?:[-—:：]+ *)?([\u3400-\u9fff].*)$',r.strip())
            out.append(list(m.groups()) if m else [r.strip()])
    return out

def docx_sources(raw):
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            need(not any(n.endswith('vbaProject.bin') for n in z.namelist()),'请使用不含宏的普通 .docx 文档。')
            part=z.getinfo('word/document.xml')
            need(0<part.file_size<=32*1024*1024 and not part.flag_bits&1,'表格过大或已加密，请拆分后重试。')
            xml=z.read(part)
            need(b'<!DOCTYPE' not in xml.upper() and b'<!ENTITY' not in xml.upper(),'请使用普通 Word 表格。')
            doc=ET.fromstring(xml)
    except (zipfile.BadZipFile,KeyError,ET.ParseError,RuntimeError,ValueError) as ex:
        if isinstance(ex,Notice):raise
        raise Notice('无法读取 Word 文档。请将未加密的普通表格另存为 .docx。')
    def para(el):
        return ''.join(x.text or '' if x.tag.endswith('}t') else '\t' if x.tag.endswith('}tab') else ' ' if x.tag.endswith('}br') else '' for x in el.iter())
    out=[]
    for i,t in enumerate(doc.findall('./{*}body/{*}tbl'),1):
        need(not t.findall('.//{*}gridSpan') and not t.findall('.//{*}vMerge') and not t.findall('.//{*}tbl'),
             '检测到合并单元格或嵌套表格。请取消合并，或使用复制粘贴。')
        rows=[[' '.join(para(p) for p in cell.findall('./{*}p')) for cell in tr.findall('./{*}tc')] for tr in t.findall('./{*}tr')]
        out.append(source('表格 '+str(i),rows))
    out.append(source('正文段落',paragraphs([para(p) for p in doc.findall('./{*}body/{*}p')])))
    return out

def parse(name='',data='',text='',built=''):
    title=Path(name).stem[:64]
    if built:
        if built=='supply':
            src=unpack((ASSETS/'sample.json').read_text('utf8'))
            title='供应链英语'
            rows=src['words']
        else:
            need(built in ('daily','basic'),'词书不存在。')
            title='日常英语' if built=='daily' else '基础英语'
            rows=[local_word(k) for k in (['apple','coffee','next'] if built=='daily' else ['parcel','shelf','order'])]+LESSONS[built]
        table=[source(title,[list(FIELDS)]+[[r.get(k,'') for k in FIELDS] for r in rows])]
    else:
        suffix=Path(name).suffix.lower()
        need(not suffix or suffix in ('.txt','.tsv','.json','.docx'),'请选择 .docx、.txt、.tsv 或 .json 文件。')
        raw=base64.b64decode(data,validate=True) if data else text.encode('utf-8')
        need(0<len(raw)<=20*1024*1024,'请导入大小在 20 MB 以内的非空文件。')
        if suffix=='.docx':table=docx_sources(raw)
        else:
            try:
                txt=raw.decode('utf-16' if raw.startswith((b'\xff\xfe',b'\xfe\xff')) else 'utf-8-sig')
            except UnicodeError:raise Notice('文字编码无法识别。请另存为 UTF-8 或直接粘贴。')
            if suffix=='.json' or txt.lstrip().startswith('{'):
                try:j=unpack(txt)
                except ValueError:raise Notice('JSON 文件格式有误。')
                need(isinstance(j,dict),'词书 JSON 结构有误。')
                need(j.get('version') not in (7,8) and 'items' not in j,'这是一份旧版进度备份，请到设置中选择「迁入旧版记录」。')
                need(j.get('version')==1 and isinstance(j.get('words'),list) and all(isinstance(r,dict) for r in j['words']),'需要 version 为 1、包含 words 列表的词书。')
                title=clean(j.get('name'))[:64] or title
                table=[source('词书',[list(FIELDS)]+[[r.get(k,'') for k in FIELDS] for r in j['words']])]
            else:
                lines=[x for x in txt.splitlines() if not x.strip().startswith('```')]
                table=[source('文本',paragraphs(lines))]
    table=[x for x in table if x and x['rows']]
    need(table,'没有找到数据行。请检查表格是否为空，扫描件需要先转为文字。')
    return dict(name=title,sources=table)

def problem(r):
    if not r['word']:return '缺少英文'
    if not re.search('[a-z]',r['word'],re.I):return '请填写英文单词或短语'
    if not r['meaning']:return '缺少释义'
    for k,n,label in zip(FIELDS,LIMITS,LABELS):
        if len(r[k])>n:return label+'最多 '+str(n)+' 个字符'
        if '\0' in r[k]:return label+'含无效字符'
    if r['word'][0] in '=+@' or re.search('[\u3400-\u9fff]',r['word']):return '请检查英文列'
    return ''

class Books:
    def entries(self,book):
        b=self.book(book)
        rows=self.all("""SELECT e.*,coalesce(f.days,0) forgot_days,coalesce(f.days,0)>=2 AND e.mastered=0 AS repeated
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
            r['repeated']=bool(r['repeated'] or ('易忘' in r['tags'] and not r['mastered']))
            r['progress']=active.get(r['id'],'')
        return dict(book=b,rows=rows)

    def preview(self,book=None,name='',rows=None,autofill=False):
        need(isinstance(rows,list) and 0<len(rows)<=MAX_ROWS,'请选择 1—10,000 个词义。')
        have=set()
        spell=set()
        cap=set()
        rev=0
        if book:
            b=self.book(book)
            need(not b['archived'],'请先恢复目标词书。')
            rev=b['rev']
            for item in self.all('SELECT word,meaning FROM entries WHERE book=? AND hidden=0',book):
                w=item['word']
                have.add((w,item['meaning']))
                spell.add(w)
                cap.add(w.casefold())
        result=[]
        for idx,row in enumerate(rows):
            v=only_fields(row)
            w=v['word']
            filled=False
            if autofill and not v['meaning'] and (w in WORDS or w in EXTRA):
                v={**local_word(w),**{k:val for k,val in v.items() if val}}
                filled=True
            why=problem(v)
            status='issue' if why else 'ok'
            identity=w,v['meaning']
            if not why:
                if identity in have:status,why='duplicate','同词同义，保留原记录'
                elif not row.get('accept') and (w in spell or w.casefold() in cap):
                    status,why='conflict','同词不同义' if w in spell else '大小写不同'
                else:
                    why='已从本地词库补全' if filled else '新增义项' if w in spell else '可导入'
                    have.add(identity)
                    spell.add(w)
                    cap.add(w.casefold())
            result.append(dict(**v,status=status,reason=why,index=idx))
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
        self.put('imports',id=batch,book=book,day=self.day,details=pack(dict(count=len(rows))))
        self.preferences(dict(active=book))
        return dict(count=len(rows),book=book,batch=batch)

    def book_action(self,op,book=None,name='',**args):
        if op=='create':
            book=self.create_book(name_ok(name))
            self.preferences(dict(active=book))
            return dict(book=book)
        b=self.book(book)
        if op=='rename':self.update('books',book,name=name_ok(name))
        elif op in ('archive','restore'):
            self.update('books',book,archived=int(op=='archive'))
        elif op in ('delete','reset'):
            need(name==b['name'],'输入的词书名称与原名称不符。')
            self.db.execute("DELETE FROM meta WHERE key IN (SELECT 'carry:'||id FROM entries WHERE book=?)",(book,))
            if op=='delete':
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
        msg=problem(v)
        need(not msg,msg)
        need(not self.val("SELECT id FROM entries WHERE book=? AND word=? AND meaning=? AND hidden=0 AND id<>?",book,v['word'],v['meaning'],eid or 0),'已有相同拼写与释义的词条。')
        if eid:
            old=self.entry(eid,book)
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
