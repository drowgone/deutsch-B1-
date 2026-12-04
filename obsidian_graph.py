"""Build an interlinked Obsidian study notebook without replacing existing notes."""
import hashlib
import re
from pathlib import Path


def name(s):
    cleaned = re.sub(r'[\\/:*?"<>|#^[\]]+', ' ', s).strip(' .')[:95]
    return cleaned or 'Qayd'


def link(path, title=None):
    return '[[' + path + ('|' + title.replace('|', '·').replace(']', '') if title else '') + ']]'


def render(value):
    if isinstance(value, list):
        return '\n'.join('- '+render(x) for x in value if x)
    if isinstance(value, dict):
        labels = {'de':'Nemischa','uz':'Tarjima','prompt':'Topshiriq','answers':'Javoblar',
                  'heading':'Qoida','text':'Izoh','speaker':'Suhbatdosh','hint':'Ishora',
                  'wrong':'Xato','right':'To‘g‘ri','note':'Izoh','options':'Variantlar'}
        return '\n\n'.join('**'+labels.get(k,k)+':** '+render(v) for k,v in value.items()
                            if v and k not in ('id','type'))
    return str(value or '')


def export(vault, lesson):
    day = int(lesson['id'])
    home = 'Darslar xaritasi'
    root = 'Platforma darslari/Dars '+str(day)
    ref = link(root, f'{day}-dars')
    title = str(lesson.get('title') or f'{day}-dars')

    def note(path, body):
        dest=vault/(path+'.md')
        dest.parent.mkdir(parents=True,exist_ok=True)
        try:
            with dest.open('x',encoding='utf8') as f: f.write(body.strip()+'\n')
        except FileExistsError:
            pass
        return dest

    def append(path, line):
        if line not in path.read_text().splitlines():
            with path.open('a',encoding='utf8') as f: f.write('\n'+line+'\n')

    hub=note(home,'# Darslar xaritasi\n\nDarsni oching, so‘ng matn, dialog yoki lug‘at bo‘limini tanlang.\n\n## Darslar')
    material_paths=[]
    parts=[]
    terms={}
    def term(w):
        de=str(w.get('de') or '').strip()
        if not de:return
        art=w.get('art')
        if art in ('der','die','das') and not de.startswith(art+' '):de=art+' '+de
        bare=re.sub(r'^(der|die|das) ', '', de)
        cat='Iboralar' if ' ' in bare and ' / ' not in bare else 'So‘zlar'
        path=cat+'/'+name(de)
        if name(de)!=de: path+=' · '+hashlib.sha256(de.encode()).hexdigest()[:6]
        fields=[str(w.get(k) or '') for k in ('uz','meaningDe','plural','pron')]
        dest=note(path,'# '+de+'\n\n'+'\n\n'.join(a+b for a,b in zip(['','**Nemischa izoh:** ','**Boshqa shakli:** ','**Talaffuz:** '],fields) if b)+'\n\n## Darslarda')
        append(dest,'- '+ref)
        terms[path]=link(path,de)
        return terms[path]

    def part(cat, heading, body):
        if not body:return
        path=f'{cat}/{day}-dars · {heading}'
        material_paths.append(note(path,'# '+heading+' · '+title+'\n\n'+ref+'\n\n'+body))
        parts.append(link(path,heading))

    for w in lesson.get('words') or []:term(w)
    reading=lesson.get('readingText') or {}
    gloss=[]
    for v in reading.get('vocab') or []:
        pair=re.split(r'\s+[—–-]\s+',str(v),maxsplit=1)
        if len(pair)==2:gloss.append(term(dict(zip(('de','uz'),pair))))
    if reading:
        part('Matnlar','O‘qish matni','\n\n'.join(str(x) for x in [reading.get('title'),reading.get('de'),reading.get('uz'), ' · '.join(filter(None,gloss)),render(reading.get('questions'))] if x))
    table=lesson.get('table') or {}
    rows=[table.get('headers',[])]+(table.get('rows') or [])
    grid='\n'.join('| '+' | '.join(str(c).replace('|','／') for c in row)+' |' for row in ([rows[0],['---']*len(rows[0]),*rows[1:]] if rows[0] else []))
    part('Grammatika','Qoidalar','\n\n'.join(filter(None,[render(lesson.get('grammarPoints')),grid,render(lesson.get('commonMistakes')),lesson.get('memoryTip')])))
    for cat,key,label in [('Dialoglar','dialogue','Dialog'),('Misollar','examples','Misollar'),('Mashqlar','exercises','Mashqlar'),('Imtihon','goetheTasks','Goethe topshiriqlari'),('Video','video','Video')]:
        part(cat,label,render(lesson.get(key)))
    body='# '+title+'\n\n'+link(home)+' · '+str(lesson.get('level',''))+'\n\n'+str(lesson.get('summary',''))
    dest=note(root,body)
    for heading,items in [('Dars materiallari',parts),('So‘zlar va iboralar',terms.values())]:
        if items:
            append(dest,'## '+heading)
            for item in items:append(dest,'- '+item)
    append(hub,'- '+link(root,f'{day}-dars · {title}'))
    decorate(vault,lesson,[dest,*material_paths])


def inline_dictionary(vault):
    aliases = {}
    def add(s, target):
        s = s.strip().rstrip('!.?')
        if re.fullmatch(r"[\wÄÖÜäöüß'-]+(?: [\wÄÖÜäöüß'-]+)*", s):
            aliases.setdefault(s.lower(), {}).setdefault(s, target)
    for folder in ['Iboralar','So‘zlar']:
        for p in sorted((vault/folder).glob('*.md')):
            body = p.read_text()
            title = re.search(r'^# (.+)$', body, re.M)
            if not title: continue
            target = p.relative_to(vault).with_suffix('').as_posix()
            label = title[1]
            add(label,target)
            bare = re.sub(r'^(der|die|das) ', '', label)
            add(bare,target)
            for variant in re.split(r' / ',bare):
                add(variant,target)
            for alt in re.findall(r'\(([\w-]+)\)',label):
                add(alt,target)
                add(label.partition(' (')[0],target)
            forms = re.search(r'^\*\*Boshqa shakli:\*\* (.+)$',body,re.M)
            if forms:
                for f in forms[1].split(','):
                    m=re.fullmatch(r'(?:die|hat|ist|du|er|ich) ([\w-]+)',f.strip())
                    if m:
                        add(m[1],target)
                        if f.startswith('die ') and not m[1].endswith(('s','n')):add(m[1]+'n',target)
            if bare==label and label.islower() and label.endswith('en') and forms:
                stem=label[:-2]
                for suffix in ('e','st','t'):add(stem+suffix,target)
    keys=sorted(aliases,key=lambda k:(-len(k),k))
    rx=re.compile(r'(?<![\w-])(?:'+'|'.join(map(re.escape,keys))+r')(?![\w-])',re.I) if keys else None
    def convert(text):
        if not rx:return text
        def sub(m):
            hits=aliases.get(m[0].lower(),{})
            target=hits.get(m[0]) or next(iter(hits.values()),None)
            return link(target,m[0]) if target else m[0]
        return ''.join(s if s.startswith('[[') else rx.sub(sub,s)
                       for s in re.split(r'(\[\[.*?\]\])',text))
    return convert


def decorate(vault,lesson,material_paths):
    import colorsys,json
    day=int(lesson['id'])
    convert=inline_dictionary(vault)
    for p in material_paths:
        text=p.read_text()
        if p.parent.name=='Dialoglar':
            text=re.sub(r'(?m)^(\*\*Nemischa:\*\* )(.+)$',lambda m:m[1]+convert(m[2]),text)
        elif p.parent.name=='Matnlar':
            reading=lesson.get('readingText') or {}
            original=reading.get('de')
            if original:
                # Replace only the original reading paragraph, never the translation or user notes.
                text=text.replace('\n\n'+original+'\n\n','\n\n'+convert(original)+'\n\n',1)
        css='b1-kun-'+str(day)
        if not text.startswith('---\n'):
            text='---\ncssclasses: ['+css+']\ntags: [deutsch-b1/kun-'+str(day)+']\n---\n'+text
        if text!=p.read_text():p.write_text(text)
    conf=vault/'.obsidian'
    snippets=conf/'snippets'
    snippets.mkdir(parents=True,exist_ok=True)
    snippet=snippets/'deutsch-b1-kunlar.css'
    style=snippet.read_text() if snippet.exists() else ''
    hue=(day*137.508)%360
    selector='.b1-kun-'+str(day)
    if selector+' {' not in style:
        with snippet.open('a') as f:
            f.write(f'{selector} {{ --b1-ink: hsl({hue:.1f} 65% 34%); --h1-color: var(--b1-ink); --link-color: var(--b1-ink); }}\n.theme-dark {selector} {{ --b1-ink: hsl({hue:.1f} 75% 74%); }}\n')
    def update(filename,apply):
        path=conf/filename
        cfg=json.loads(path.read_text()) if path.exists() else {}
        if apply(cfg):path.write_text(json.dumps(cfg,ensure_ascii=False,indent=2))
    def enable(c):
        a=c.setdefault('enabledCssSnippets',[])
        if snippet.stem not in a:a.append(snippet.stem);return True
    def group(c):
        groups=c.setdefault('colorGroups',[])
        # Use the matching unique day tag in Obsidian's native graph filter.
        query='tag:#deutsch-b1/kun-'+str(day)
        if not any(g.get('query')==query for g in groups):
            rgb=bytes(round(v*255) for v in colorsys.hls_to_rgb(hue/360,.54,.68))
            groups.append({'query':query,'color':{'a':1,'rgb':int.from_bytes(rgb,'big')}});return True
    update('appearance.json',enable)
    update('graph.json',group)
