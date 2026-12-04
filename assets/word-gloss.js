// Index actual vocabulary, its supplied forms, and common German inflections.
// Keep exact spellings ahead of inferred forms (e.g. Essen vs. essen).
const wordGloss = (() => {
  const token = /^[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*$/u;
  const clean = s => String(s || '').normalize('NFC').trim().replace(/^[„“"«]+|[!?.,;:“"»]+$/gu,'');
  const strong = {
    gehen:'ging gegangen', kommen:'kam gekommen', lesen:'las gelesen', essen:'aß gegessen',
    geben:'gab gegeben', nehmen:'nahm genommen', sprechen:'sprach gesprochen', helfen:'half geholfen',
    fahren:'fuhr gefahren', sehen:'sah gesehen', trinken:'trank getrunken', heißen:'hieß geheißen',
    treffen:'traf getroffen', vergessen:'vergaß vergessen', verstehen:'verstand verstanden',
    schlafen:'schlief geschlafen', schreiben:'schrieb geschrieben', bleiben:'blieb geblieben',
    fliegen:'flog geflogen', sitzen:'saß gesessen', gefallen:'gefiel gefallen',
    sein:'war gewesen bin bist ist sind seid', haben:'hatte gehabt habe hast hat haben habt',
    werden:'wurde geworden werde wirst wird werden werdet', können:'konnte gekonnt kann kannst',
    müssen:'musste gemusst muss musst'
  };
  const adjectives = new Set('gut müde neu alt groß klein teuer billig richtig falsch schnell langsam wichtig schwer leicht schön gemütlich hell'.split(' '));
  const wordsRE = /[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu;
  const expression=s=>s.trim().split(/\s+/u).every(w=>token.test(w));
  let index, lastText, lastWords;
  function build() {
    const exact=new Map(), forms=new Map(), phrases=new Map(), particles=new Map();
    function phrase(de,v){
      const key=clean(de).toLowerCase().replace(/\s+/gu,' ');
      if(expression(key) && key.includes(' ') && !phrases.has(key)) phrases.set(key,v);
    }
    function put(map,k,v) {
      k=clean(k); if (!token.test(k)) return;
      const group=map.get(k.toLowerCase()) || [];
      if (!group.some(e=>e.key===k && e.lemma===v.lemma)) group.push({...v,key:k});
      map.set(k.toLowerCase(),group);
    }
    const words=getAllWords();
    for(const w of words) for(const f of Array.isArray(w.textForms) ? w.textForms : []) {
      if (!f?.de) continue;
      const hit={lemma:fullGermanWord(w),baseUz:w.uz,uz:f.uz || w.uz};
      put(exact,f.de,hit);
      phrase(f.de,hit);
    }
    for (const w of [...words, {de:'abbiegen',art:'verb',uz:'burilmoq (yo‘nalishni o‘zgartirmoq)'}, {de:'haben',uz:'ega bo‘lmoq',art:'verb'}, {de:'werden',uz:'bo‘lmoq, aylanmoq',art:'verb'}]) {
      if (!w.uz) continue;
      const raw=clean(w.de);
      const written=/^(der|die|das)\s+(?=\p{Lu})/u.exec(raw);
      const article=/^(der|die|das)$/.test(w.art) ? w.art : written?.[1];
      const de=written ? raw.slice(written[0].length) : raw;
      const v={lemma:article ? article+' '+de : de,uz:w.uz};
      if(article)phrase(v.lemma,v);
      phrase(de,v); put(exact,de,v);
      const form=s=>put(forms,s,v);
      if (article) {
        const pl=/^die ([\p{L}-]+)$/u.exec(w.plural || '')?.[1];
        if(pl){form(pl);if(!/[ns]$/i.test(pl)) form(pl+'n');}
        if(article!=='die' && token.test(de)){if(de==='Name')form('Namens');else if(!/ent$/.test(de)){form(de+'s');form(de+'es');}}
      } else if(w.art==='verb') {
        for(const part of String(w.plural || '').split(/[,/]/)){
          const m=/^(?:er|sie|es|du|ich|hat|ist) ([\p{L}]+)$/u.exec(part.trim()); if(m)form(m[1]);
        }
        for(const verb of de.split(/\s*\/\s*/)){
          if(!token.test(verb)) continue;
          const irr=strong[verb], separated=/^(zurück|weiter|zusammen|vorbei|heraus|hinein|auf|aus|ein|ab|an|zu|fern|mit|vor|nach|weg|los)(.+en)$/.exec(verb);
          if(separated){
            const [,prefix,base]=separated, stem=base.slice(0,-2);
            const [past,part]=(strong[base] || ({biegen:'bog gebogen',stehen:'stand gestanden',rufen:'rief gerufen',fangen:'fing gefangen'})[base] || (stem+(/[dt]$/.test(stem)?'ete':'te')+' ge'+stem+(/[dt]$/.test(stem)?'et':'t'))).split(' ');
            form(prefix+part);form(prefix+'zu'+base);
            const finite=new Set([base,stem,stem+'e',stem+(/[dt]$/.test(stem)?'est':'st'),stem+(/[dt]$/.test(stem)?'et':'t'),past,...(past.endsWith('e')?['st','n','t']:['st','en','t']).map(e=>past+e)]);
            for(const f of String(w.plural||'').split(/[,/]/)){
              const parts=f.trim().split(/\s+/);if(parts.length===3 && parts[2]===prefix)finite.add(parts[1]);
            }
            for(const f of ({fangen:['fängst','fängt'],sehen:['siehst','sieht','sieh'],fahren:['fährst','fährt'],nehmen:['nimmst','nimmt','nimm']})[base]||[])finite.add(f);
            if(!particles.has(prefix))particles.set(prefix,new Map());
            for(const f of finite){form(prefix+f);if(!particles.get(prefix).has(f))particles.get(prefix).set(f,v);}
            continue;
          }
          if(!verb.endsWith('en') && !irr)continue;
          const stem=verb.slice(0,-2), ending=/[dt]$/.test(stem)?'et':'t';
          if(!['sein','haben','werden','können','müssen'].includes(verb)){
            form(stem+'e');form(stem+ending); form(stem+(/[dt]$/.test(stem)?'est':/[szßx]$/.test(stem)?'t':'st'));
          }
          const [past,part,...others]=irr?.split(' ') || [stem+ending+'e',(/^(be|ver|er|ent|zer)|ieren$/.test(verb)?'':'ge')+stem+ending];
          form(part);others.forEach(form);form(past);
          for(const end of past.endsWith('e')?['st','n','t']:['st','en','t'])form(past+end);
        }
      }
      for(const adj of de.split(/\s*\/\s*/)) if(adjectives.has(adj)){
        const base=adj==='teuer'?'teur':adj==='müde'?'müd':adj;
        for(const e of ['e','em','en','er','es'])form(base+e);
      }
    }
    for(const r of getAllReadingTexts()) for(const line of r.vocab||[]){
      const [de,uz]=String(line).split(/\s+[—–-]\s+/);
      if(uz)phrase(de,{lemma:de,uz});
      if(uz)put(exact,de.replace(/^(der|die|das) /i,''),{lemma:de,uz});
    }
    // Short function words occur in readings even when they are not flashcards.
    const basics={ich:'men',du:'sen',er:'u (erkak)',sie:'u (ayol); ular',Sie:'Siz (hurmat shakli)',
      es:'u (narsa yoki hodisa)',wir:'biz',ihr:'sizlar; uning',mich:'meni',mir:'menga',
      dich:'seni',dir:'senga',uns:'bizni; bizga',euch:'sizlarni; sizlarga',
      und:'va',oder:'yoki',aber:'lekin',nicht:'emas (inkor)',auch:'ham',
      der:'aniq artikl',die:'aniq artikl',das:'aniq artikl; bu',dem:'aniq artikl (Dativ)',
      den:'aniq artikl (Akkusativ yoki ko‘plik Dativ)',des:'aniq artikl (Genitiv)',
      ein:'bir; noaniq artikl',eine:'bir; noaniq artikl',mit:'bilan',aus:'…dan, ichidan'};
    for(const [de,uz] of Object.entries(basics)) put(exact,de,{lemma:de,uz});
    return {exact,forms,phrases,particles,maxPhrase:[...phrases.keys()].reduce((max,k)=>Math.max(max,k.split(" ").length),0)};
  }
  return {token,expression,context(text,at){
    index ||= build();
    const ws=text===lastText?lastWords:Array.from(text.matchAll(wordsRE),m=>({key:m[0].toLowerCase(),start:m.index,end:m.index+m[0].length}));
    lastText=text; lastWords=ws;
    const i=ws.findIndex(w=>at>=w.start && at<w.end);
    if(i<0)return;
    const gap=j=>text.slice(ws[j].end,ws[j+1]?.start);
    let best;
    for(let a=i;a>=0 && i-a<index.maxPhrase;a--){
      if(a<i && gap(a).trim())break;
      let key='';
      for(let b=a;b<ws.length && b-a<index.maxPhrase;b++){
        if(b>a && gap(b-1).trim())break;
        key+=(b>a?' ':'')+ws[b].key;
        if(b>=i && index.phrases.has(key) && (!best || b-a+1>best.parts.length))
          best={hit:index.phrases.get(key),parts:ws.slice(a,b+1)};
      }
    }
    if(best)return best;
    for(let b=i;b<ws.length;b++){
      if(b>i && /[.!?;,:|\n]/.test(gap(b-1)))break;
      const verbs=index.particles.get(ws[b].key);
      if(!verbs)continue;
      // An internal "auf dem Tisch" is a preposition, not a detached prefix.
      if(b+1<ws.length && !gap(b).trim() && !/^(und|aber|oder|denn|sondern)$/.test(ws[b+1].key))continue;
      for(let a=b-1;a>=0;a--){
        if(/[.!?;,:|\n]/.test(gap(a)) || /^(und|aber|oder|denn|sondern)$/.test(ws[a].key))break;
        const hit=verbs.get(ws[a].key);
        if(hit){if(i===a || i===b)return {hit,parts:[ws[a],ws[b]]};break;}
      }
    }
  },reset(){index=null;window.dispatchEvent(new Event("gloss-reset"));},find(s){
    const key=clean(s); index ||= build();
    if(!token.test(key))return index.phrases.get(key.toLowerCase().replace(/\s+/gu," "));
    const hits=index.exact.get(key.toLowerCase()) || index.forms.get(key.toLowerCase());
    return hits?.find(e=>e.key===key) || hits?.[0];
  }};
})();

(() => {
  const tip=document.createElement('div'); tip.id='word-gloss-tip'; tip.hidden=true; tip.setAttribute('role','tooltip');
  const lemma=document.createElement('strong'), meaning=document.createElement('span');
  lemma.lang='de'; tip.append(lemma,meaning); document.body.append(tip);
  let timer, activeRect, activeNode;
  function hide(){clearTimeout(timer);activeRect=activeNode=null;tip.hidden=true;window.CSS?.highlights?.delete('gloss-word');}
  function nearby(node,offset){
    const inline=el=>el.nodeType===3 || (el.nodeType===1 && !el.matches('br,button,input,svg,[hidden]') && (el.matches('.caption-token') || ['inline','contents'].includes(getComputedStyle(el).display)));
    let root=node;
    while(root.parentNode && inline(root) && !root.parentElement?.matches('.caption-line-row'))root=root.parentNode;
    if(root.parentElement?.matches('.caption-line-row'))root=root.parentElement;
    const chunks=[node];
    function neighbor(n,dir){
      while(n!==root && !n[dir])n=n.parentNode;
      if(n===root)return;
      n=n[dir];
      while(n && inline(n) && n.nodeType!==3){
        const child=dir==='previousSibling'?n.lastChild:n.firstChild;
        if(!child)return neighbor(n,dir);
        n=child;
      }
      if(n?.nodeType===3)return n;
    }
    for(const back of [true,false]){
      let n=node;
      for(let count=0;count<80;count++){
        n=neighbor(n,back?'previousSibling':'nextSibling');if(!n)break;
        if(back)chunks.unshift(n);else chunks.push(n);
      }
    }
    let text='',at=0;
    const spans=chunks.map(n=>{
      const start=text.length;text+=n.data;if(n===node)at=start+offset;
      return {n,start,end:text.length};
    });
    const match=wordGloss.context(text,at);if(!match)return;
    const ranges=match.parts.map(({start,end})=>{
      const a=spans.find(s=>s.end>start),b=spans.find(s=>s.end>=end),r=document.createRange();
      r.setStart(a.n,start-a.start);r.setEnd(b.n,end-b.start);return r;
    });
    return {hit:match.hit,ranges};
  }
  function show(x,y,target,touch=false){
    if(!target.isConnected || !document.getElementById('text-menu').hidden || !getSelection()?.isCollapsed)return;
    const p=document.caretPositionFromPoint?.(x,y), r=!p && document.caretRangeFromPoint?.(x,y);
    const node=p?.offsetNode || r?.startContainer, offset=p?.offset ?? r?.startOffset;
    if(node?.nodeType!==3 || !target.contains(node))return;
    const range=document.createRange();
    for(const m of node.data.matchAll(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu)){
      if(offset<m.index || offset>m.index+m[0].length)continue;
      range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
      const rect=[...range.getClientRects()].find(b=>x>=b.left && x<=b.right && y>=b.top && y<=b.bottom);
      if(!rect)continue;
      const context=nearby(node,m.index),hit=context?.hit || wordGloss.find(m[0]);if(!hit)return;
      (target.closest('dialog[open]') || document.fullscreenElement || document.body).append(tip);
      activeRect=rect;activeNode=node;
      lemma.textContent=hit.baseUz && hit.baseUz!==hit.uz ? hit.lemma+' — '+hit.baseUz : hit.lemma;
      meaning.textContent=hit.baseUz && hit.baseUz!==hit.uz ? 'Matnda: '+hit.uz : hit.uz;tip.hidden=false;
      tip.style.width='max-content';
      const left=touch?(rect.left+rect.right-tip.offsetWidth)/2:rect.left;
      const above=rect.top-tip.offsetHeight-10, below=rect.bottom+10;
      tip.style.left=Math.max(6,Math.min(left,innerWidth-tip.offsetWidth-6))+'px';
      tip.style.top=Math.max(6,(touch && above>=6 || below+tip.offsetHeight>innerHeight-6)?above:below)+'px';
      if(window.Highlight && CSS.highlights)CSS.highlights.set('gloss-word',new Highlight(...(context?.ranges || [range])));
      break;
    }
  }
  const controls='button,a,input,textarea,select,label,summary,[contenteditable],[role=button],#text-menu,#add-word-modal,[data-action]:not([data-action="fc-flip"]):not([data-action="srs-flip"])';
  // Native highlights leave selection, speech offsets and layout untouched.
  if(window.androidBase && window.Highlight && CSS.highlights){
    const root=document.getElementById('app-root');
    const skip=controls+',script,style,svg,[hidden],[inert],#word-gloss-tip,[lang="uz"],.study-report,.study-chart';
    let scheduled, running=false, again=false;
    function queue(){
      if(running){again=true;return;}
      if(!scheduled)scheduled=setTimeout(refresh,140);
    }
    async function refresh(){
      scheduled=null;
      if(document.hidden || !state)return;
      running=true;
      const marks=new Highlight();
      marks.priority=-1;
      let start=performance.now();
      try{
        const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
          acceptNode:n=>n.nodeType===3?NodeFilter.FILTER_ACCEPT:
            n.matches(skip)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_SKIP
        });
        for(let node; (node=walker.nextNode());){
          if(performance.now()-start>6){
            await new Promise(requestAnimationFrame);
            start=performance.now();
          }
          if(!node.isConnected || !/\p{L}/u.test(node.data))continue;
          const box=node.parentElement.getBoundingClientRect();
          if(box.bottom < -100 || box.top > innerHeight+100)continue;
          for(const m of node.data.matchAll(/[\p{L}\p{M}]+(?:[-’'][\p{L}\p{M}]+)*/gu)){
            if(!wordGloss.find(m[0]) && !nearby(node,m.index))continue;
            const range=new Range();
            range.setStart(node,m.index);
            range.setEnd(node,m.index+m[0].length);
            marks.add(range);
          }
        }
        CSS.highlights.set('gloss-available',marks);
      }finally{
        running=false;
        if(again){again=false;queue();}
      }
    }
    new MutationObserver(queue).observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','open']});
    for(const event of ['scroll','resize','visibilitychange','gloss-reset'])window.addEventListener(event,queue,true);
    queue();
  }
  // Wait for a real click so scrolling and long-press selection stay native.
  let tap;
  window.addEventListener('pointerdown',e=>{
    tap=e.pointerType==='touch' && e.isPrimary ? {
      id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp,node:activeNode,rect:activeRect
    } : null;
  },true);
  window.addEventListener('pointerup',e=>{
    if(tap?.id===e.pointerId && e.timeStamp-tap.start<480)tap.end=e.timeStamp;
    else tap=null;
  },true);
  for(const event of ['pointercancel','scroll','contextmenu','blur','visibilitychange'])
    window.addEventListener(event,()=>{tap=null;hide();},true);
  window.addEventListener('click',e=>{
    const gesture=tap;
    tap=null;
    if(!gesture?.end || e.timeStamp-gesture.end>450 || !e.detail)return;
    const {x,y,node,rect}=gesture, target=e.target;
    if(target.closest(controls))return;
    if(!(node && target.contains(node) && x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom)){
      show(x,y,target,true);
      if(tip.hidden)return;
      tip.setAttribute('aria-live','polite');
      timer=setTimeout(hide,9000);
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  },true);
  document.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch'){
      if(tap && Math.hypot(e.clientX-tap.x,e.clientY-tap.y)>10)tap=null;
      return;
    }
    if(!e.buttons && activeNode?.isConnected && e.target.contains(activeNode) && e.clientX>=activeRect.left && e.clientX<=activeRect.right && e.clientY>=activeRect.top && e.clientY<=activeRect.bottom)return;
    hide();if(e.buttons || e.pointerType==='touch' || e.target.closest('input,textarea,select,[contenteditable=true],#text-menu,#add-word-modal'))return;
    const {clientX:x,clientY:y,target}=e; timer=setTimeout(()=>show(x,y,target),200);
  },{passive:true});
  for(const type of ['scroll','pointerdown','contextmenu','keydown','fullscreenchange'])document.addEventListener(type,hide,true);
  document.addEventListener('pointerout',e=>{if(e.pointerType!=='touch' && !e.relatedTarget)hide();});
  document.addEventListener('selectionchange',()=>{if(!getSelection()?.isCollapsed)hide();});
  window.addEventListener('resize',hide);
})();
