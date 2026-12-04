(() => {
  const $=s=>document.querySelector(s), dlg=$('#platform-guide'), panel=dlg.querySelector('.guide-panel'),ring=dlg.querySelector('.guide-ring'), replay=$('#guide-replay');
  const steps=[
    [null,'#brand-home-btn','Deutsch B1 ga xush kelibsiz','Birga platformani aylanib chiqamiz. Har qadamda yoritilgan joyga qarang. Istalgan payt chiqishingiz mumkin.'],
    ['dashboard','.focus-dashboard','Darsga vaqt ajrating','Oddiy taymer vaqtini raqam ustida o‘zgartiring. Pomodoro rejimida esa sikllar sonini tanlang. Taymer boshqa bo‘limga o‘tsangiz ham davom etadi.'],
    ['dashboard','#study-report','Natijangizni kuzating','Kalendarda kunni tanlasangiz, qaysi mashqlarga qancha vaqt sarflaganingizni ko‘rasiz.'],
    ['lessons','#lesson-list-scroll','Darsni tanlang','Ro‘yxatdan darsni oching. Qoidani o‘qing, dialogni tinglang va mashqlar bilan mustahkamlang.'],
    ['vocab','#vocab-search-input','So‘zni toping','Nemischa so‘zni yoki uning tarjimasini qidiring. Kerakli so‘zlarni sevimlilarga saqlab, keyin kartalarda takrorlang.'],
    ['practice','#practice-filter-toggle, #practice-filter-sidebar','Eslab qolishni mashq qiling','Kartalarni daraja va qiyinlik bo‘yicha tanlang. Savol tomoni sifatida tarjima yoki nemischa izohni qo‘yishingiz mumkin.'],
    ['grammar','#grammar-case-table-scroll, #grammar-verb-search, [data-action="set-grammar-tab"]','Grammatikani solishtiring','Kelishiklar jadvali va fe’l shakllarini misollar bilan tekshiring.'],
    ['goethe','[data-action="set-goethe-subtab"]','O‘qing, tinglang va takrorlang','Goethe topshiriqlarida darajangizni tanlang. Matnda tanish bo‘lmagan so‘z ustiga kursorni olib boring; tarjimasi yo‘q bo‘lsa, belgilang va o‘ng tugmadan qo‘shing.'],
    ['movie','#movie-view [data-media="movie"]','Media bilan talaffuzni mashq qiling','Movie bo‘limida subtitrli jumlani tinglab, aktyor ortidan takrorlang. TV jonli efirlarni ochadi.'],
    ['roadmap','#app-root .focus-timer, #app-root h2','Kunlik rejaga qayting','Bugungi bloklarni ketma-ket bajaring. Ishni tugatganingizda blokni belgilab qo‘ying.'],
    [null,'#open-sync-btn','Dars qo‘shing va zaxiralang','Bu tugma orqali JSON dars yoki so‘zlar ro‘yxatini import qiling. Zaxira bo‘limida profilingizni saqlashingiz mumkin; yangi darslar ulangan Obsidian daftariga ham yoziladi.'],
    [null,'#sound-settings summary','Ovozni o‘zingizga moslang','O‘qish tezligini tanlang, platforma va avatar effektlarini alohida sozlang. Qo‘llanmani sahifa pastidagi «Platforma qo‘llanmasi» tugmasidan yana ochishingiz mumkin.']
  ];
  let i=0,origin,trigger,y,target,frame;
  function nav(tab){if(tab && state.activeTab!==tab) $('.platform-header-nav [data-nav="'+tab+'"]').click();}
  const actor=document.createElement('img');
  actor.className='guide-avatar';actor.alt='';actor.draggable=false;dlg.append(actor);
  const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));
  let flight=0,settle=0,generation=0,landing=null,point=null;
  function draw(x,y,pose,n=0){
    point={x,y};actor.style.transform='translate3d('+x+'px,'+y+'px,0)';
    const frames=avatarFrames[pose],src=frames[n%frames.length];
    if(actor.getAttribute('src')!==src)actor.src=src;
  }
  function travel(x,y){
    if(landing && Math.hypot(landing.x-x,landing.y-y)<2)return;
    landing={x,y};cancelAnimationFrame(flight);
    const from=point || {x:0,y:Math.max(0,y-36)}, dx=x-from.x,dy=y-from.y,d=Math.hypot(dx,dy);
    const duration=clamp(d*1.3,280,900), hops=d>260?2:1, start=performance.now(),facing=dx<0?'left':'right';
    function tick(now){
      const t=motionPreference.matches?1:clamp((now-start)/duration,0,1);
      if(t===1){draw(x,y,'point:'+facing,2);dlg.classList.remove('guide-travelling');return;}
      const phase=(t*hops)%1;
      const climb=dy < -75 && Math.abs(dy)>Math.abs(dx)*1.3;
      const run=!climb && Math.abs(dx)>60 && t<.2;
      const pose=climb?'climb:'+facing:(run?'run:':'jump:')+facing;
      draw(from.x+dx*t,Math.max(0,from.y+dy*t-(run||climb?0:4*phase*(1-phase)*Math.min(56,12+d*.1))),
        pose,Math.floor((run||climb?t*3:phase)*avatarFrames[pose].length));
      flight=requestAnimationFrame(tick);
    }
    dlg.classList.add('guide-travelling');tick(start);
  }
  function rect(el){
    if(!el?.isConnected || !el.getClientRects().length)return null;
    const r=el.getBoundingClientRect(),header=$('#platform-header');
    let l=Math.max(3,r.left),t=Math.max(3,r.top,el.closest('header')?0:header.getBoundingClientRect().bottom),b=Math.min(dlg.clientHeight-3,r.bottom),v=Math.min(dlg.clientWidth-3,r.right);
    for(let a=el.parentElement;a && a!==document.body;a=a.parentElement){
      const css=getComputedStyle(a),box=a.getBoundingClientRect();
      if(css.visibility==='hidden')return null;
      if(/auto|scroll|hidden|clip/.test(css.overflowX)){l=Math.max(l,box.left);v=Math.min(v,box.right);}
      if(/auto|scroll|hidden|clip/.test(css.overflowY)){t=Math.max(t,box.top);b=Math.min(b,box.bottom);}
    }
    return v-l>=Math.min(r.width*.7,80) && b-t>=Math.min(r.height*.7,60) && v-l>=12 && b-t>=12?{l,t,b,v}:null;
  }
  function candidates(){
    const tab=steps[i][0], all=[...document.querySelectorAll(steps[i][1])];
    if(tab)all.push(...document.querySelectorAll('#platform-header [data-nav="'+tab+'"]'));
    else if(i>0)all.push($('#mobile-menu-btn'));
    return all.filter(e=>e?.isConnected && e.offsetWidth>=12 && e.offsetHeight>=12);
  }
  function position(reveal=false){
    if(!dlg.open)return;
    const list=candidates();
    if(reveal && list.length && !rect(list[0]))list[0].scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    target=list.find(e=>rect(e));const r=rect(target),w=dlg.clientWidth,h=dlg.clientHeight;
    ring.hidden=!r;dlg.classList.toggle('guide-unanchored',!r);
    if(r)Object.assign(ring.style,{left:r.l-3+'px',top:r.t-3+'px',width:r.v-r.l+6+'px',height:r.b-r.t+6+'px'});
    const pw=panel.offsetWidth,ph=panel.offsetHeight;
    const left=clamp(r?r.l:(w-pw)/2,12,w-pw-12);
    const below=!r || h-r.b>=r.t || r.b+ph+64<h;
    const top=clamp(r?(below?r.b+54:r.t-ph-54):(h-ph)/2,12,h-ph-12);
    panel.style.left=left+'px';panel.style.top=top+'px';
    const above=top>=51 && (below || top+ph+48>h);
    const actorSize=actor.offsetWidth;
    const ax=clamp((r?(r.l+r.v)/2:left+32)-actorSize/2,left,left+pw-actorSize);
    panel.style.setProperty('--speaker-x',(ax-left+actorSize/2)+'px');
    panel.dataset.speaker=above?'above':'below';
    travel(ax,clamp(above?top-actorSize*.87:top+ph-5,0,h-actorSize));
  }
  function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>position());}
  function step(){
    const [tab,selector,title,copy]=steps[i];nav(tab);
    $('#guide-title').textContent=title;$('#guide-description').textContent=copy;
    $('#guide-count').textContent=(i+1)+' / '+steps.length;
    $('#guide-progress').max=steps.length;$('#guide-progress').value=i+1;
    $('#guide-back').hidden=!i;$('#guide-next').textContent=i===steps.length-1?'Yakunlash':i?'Keyingi':'Boshlash';
    const c=$('.guide-copy');c.classList.remove('guide-enter');void c.offsetWidth;c.classList.add('guide-enter');
    const id=++generation;clearTimeout(settle);landing=null;
    position(true);schedule();
    settle=setTimeout(()=>{if(dlg.open && id===generation)position(true);},380);
  }
  function start(){if(dlg.open || document.querySelector('dialog[open], [role="dialog"]:not(.hidden):not([hidden]):not(dialog)')?.getClientRects().length)return;
    origin=state.activeTab;y=scrollY;trigger=document.activeElement;i=0;point=null;landing=null;
    const initial=avatarSprite.getBoundingClientRect();
    if(initial.width && initial.right>0 && initial.top<innerHeight) point={x:clamp(initial.left,0,innerWidth-actor.offsetWidth),y:clamp(initial.top,0,innerHeight-actor.offsetHeight)};
    dlg.showModal();stopAvatarRoute();step();}
  function end(){clearTimeout(settle);cancelAnimationFrame(flight);cancelAnimationFrame(frame);dlg.close();nav(origin);syncAvatarView();state.guideSeen=true;saveState();trigger?.focus?.({preventScroll:true});requestAnimationFrame(()=>window.scrollTo({top:y,behavior:'instant'}));}
  replay.onclick=start;$('#guide-next').onclick=()=>{if(i===steps.length-1)end();else{i++;step();}};$('#guide-back').onclick=()=>{if(i){i--;step();}};$('#guide-skip').onclick=end;
  dlg.oncancel=e=>{e.preventDefault();end();};
  dlg.addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='ArrowRight')$('#guide-next').click();if(e.key==='ArrowLeft' && i)$('#guide-back').click();});
  addEventListener('resize',schedule);addEventListener('scroll',()=>{if(dlg.open)schedule();},true);
  const root=$('#app-root'),obs=new MutationObserver(ready);
  function ready(){if(root.getAttribute('aria-busy')!=='false')return;obs.disconnect();if(!state.guideSeen)setTimeout(start,430);}
  obs.observe(root,{attributes:true,attributeFilter:['aria-busy']});ready();
})();
