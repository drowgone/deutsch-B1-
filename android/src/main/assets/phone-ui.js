(() => {
  // Animate actual pane toggles only, not typing or routine re-rendering.
  const reducePhoneMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const activePaneMotion=new WeakMap();
  function phoneBarScroll(tucked,anchor,offset,ignore=false){
    if(offset<58)return {tucked:false,anchor:offset};
    if(ignore)return {tucked,anchor:offset};
    if(tucked){
      const peak=Math.max(anchor,offset);
      return peak-offset>=18?{tucked:false,anchor:offset}:{tucked,anchor:peak};
    }
    const low=Math.min(anchor,offset);
    return offset-low>=24?{tucked:true,anchor:offset}:{tucked,anchor:low};
  }
  function phoneScrollFade(root,top,bottom){
    const fade=document.createElement('div');
    fade.id='phone-scroll-fade';
    fade.setAttribute('aria-hidden','true');
    document.body.append(fade);
    let frame=0, edgeDirty=true, max=0, anchor=scrollY, lastOffset=scrollY, tucked=false;
    let topShown,bottomShown, idleTimer=0, lastMotion=-Infinity;
    let toolbarMove;
    const viewport=document.scrollingElement;
    function hideAfterMotion(){
      idleTimer=0;
      const left=165-(performance.now()-lastMotion);
      if(left>0)idleTimer=setTimeout(hideAfterMotion,Math.ceil(left));
      else document.body.classList.remove('phone-scroll-active');
    }
    function setBars(hidden,y=scrollY){
      anchor=y;
      if(tucked===hidden)return;
      // The sticky toolbar reflows at most once per change. Animate its visual
      // translation rather than animating the sticky top value on every frame.
      const toolbar=!reducePhoneMotion.matches && innerHeight>=630 &&
        !document.body.classList.contains('phone-typing') &&
        root.dataset.motionView==='vocab'
        ? root.querySelector('.phone-vocab-toolbar:not(.phone-vocab-filters-open)') : null;
      const oldTop=toolbar?.getBoundingClientRect().top;
      toolbarMove?.cancel();
      tucked=hidden;
      top.classList.toggle('phone-tucked',hidden);
      bottom.classList.toggle('phone-tucked',hidden);
      if(toolbar?.animate && Number.isFinite(oldTop)){
        const distance=oldTop-toolbar.getBoundingClientRect().top;
        if(Math.abs(distance)>2 && Math.abs(distance)<110){
          toolbarMove=toolbar.animate([{transform:'translateY('+distance+'px)'},{transform:'translateY(0)'}],
            {duration:240,easing:'cubic-bezier(.22,.68,.25,1)'});
        }
      }
    }
    function update(){
      frame=0;
      if(!viewport)return;
      const offset=Math.max(0,viewport.scrollTop);
      if(edgeDirty){
        max=Math.max(0,viewport.scrollHeight-viewport.clientHeight);
        edgeDirty=false;
      }
      const showTop=offset>4, showBottom=max-offset>5;
      const muted=restoringPlace||document.body.classList.contains('phone-typing');
      const next=phoneBarScroll(tucked,anchor,offset,muted);
      if(offset!==lastOffset && !muted){
        lastMotion=performance.now();
        if(!idleTimer){
          document.body.classList.add('phone-scroll-active');
          idleTimer=setTimeout(hideAfterMotion,165);
        }
      }
      lastOffset=offset;
      if(showTop!==topShown){topShown=showTop;fade.classList.toggle('can-fade-top',showTop);}
      if(showBottom!==bottomShown){bottomShown=showBottom;fade.classList.toggle('can-fade-bottom',showBottom);}
      if(next.tucked!==tucked)setBars(next.tucked,offset);else anchor=next.anchor;
    }
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(update);};
    const invalidate=()=>{edgeDirty=true;schedule();};
    window.addEventListener('scroll',schedule,{passive:true});
    window.addEventListener('resize',invalidate,{passive:true});
    if(typeof ResizeObserver==='function'){
      const geometry=new ResizeObserver(invalidate);
      geometry.observe(root);
      geometry.observe(document.body);
    }
    for(const panel of [top,bottom])panel.addEventListener('focusin',()=>setBars(false));
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){
        clearTimeout(idleTimer);idleTimer=0;
        document.body.classList.remove('phone-scroll-active');
      }else invalidate();
    });
    schedule();
    return {invalidate,reset:()=>setBars(false)};
  }
  function animatePhonePane(node){
    if(!node?.animate || reducePhoneMotion.matches || document.hidden || document.body.classList.contains('phone-typing'))return;
    activePaneMotion.get(node)?.cancel();
    activePaneMotion.set(node,node.animate(
      [{opacity:.67,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],
      {duration:205,easing:'cubic-bezier(.2,.75,.32,1)'}
    ));
  }

  window.androidConfirm=message=>new Promise(resolve=>{
    const sheet=element('dialog','phone-sheet voice-sheet',`
      <header><strong>Zaxirani tiklash</strong></header><p style="overflow-wrap:anywhere"></p>
      <div><button autofocus>Bekor qilish</button><button data-save>Tiklash</button></div>`);
    sheet.setAttribute('aria-label','Zaxirani tiklash');
    sheet.querySelector('p').textContent=message;
    sheet.querySelector('button').onclick=()=>sheet.close();
    sheet.querySelector('[data-save]').onclick=()=>sheet.close('yes');
    sheet.onclose=()=>{resolve(sheet.returnValue==='yes');sheet.remove();};
    document.body.append(sheet);sheet.showModal();
  });
  let previewSerial=0;
  function openVoices(){
    stopGermanSpeech();
    const send=(action,data={})=>prompt('deutsch-android',JSON.stringify({action,...data}));
    const {items,saved}=JSON.parse(send('voices'));
    let choice=items.find(v=>v.id===saved)||items.find(v=>!v.net);
    let online=choice?.net??!items.some(v=>!v.net), active, timeout;
    const sheet=element('dialog','phone-sheet voice-sheet',`
      <header><strong id="voice-heading">Nemischa ovoz</strong><button data-close aria-label="Yopish">✕</button></header>
      <div class="voice-modes"><button>Oflayn</button><button>Onlayn</button></div>
      <p></p><section aria-label="Ovoz namunalari"></section>
      <small role="status"></small>
      <div class="voice-actions"><button data-install>Ovoz o‘rnatish</button><button data-save>Saqlash</button></div>`);
    sheet.setAttribute('aria-labelledby','voice-heading');
    const q=s=>sheet.querySelector(s),status=q('small'),list=q('section');
    function stop(){
      clearTimeout(timeout);
      if(active){
        send('cancel-preview');
        active.lastChild.textContent='▶';
        active=null;
      }
      status.textContent='Namunani tinglash uchun ovozni bosing.';
    }
    window.voiceEvent=(id,event)=>{
      if(!active||id!=='sample-'+previewSerial)return;
      if(event==='playing'){
        clearTimeout(timeout);
        active.lastChild.textContent='■';
        status.textContent='Namuna ijro etilmoqda';
      }else{
        stop();
        if(event==='error')status.textContent='Ovoz ochilmadi. Ulanishni tekshiring yoki boshqa ovozni tanlang.';
      }
    };
    function render(){
      stop();
      q('p').textContent=online?'Matn nutq xizmatiga yuboriladi. Internet uzilsa, oflayn jufti ishlaydi. Aloqa qaytsa, onlayn o‘qish davom etadi.':'Matn telefonda o‘qiladi. Internet bo‘lsa ham tanlangan ovoz o‘zgarmaydi.';
      [...q('.voice-modes').children].forEach((b,i)=>{
        b.setAttribute('aria-pressed',String(online===!!i));
        b.onclick=()=>{online=!!i;render();};
      });
      list.replaceChildren();
      q('[data-save]').disabled=!choice||choice.net!==online;
      items.filter(v=>v.net===online).forEach((v,i)=>{
        const b=element('button','voice-row','<span></span><b></b><span aria-hidden="true">▶</span>');
        b.firstChild.textContent=v.id.endsWith('-language')?'Standart':'Ovoz '+(i+1);
        b.children[1].textContent=v.id.match(/-x-([a-z]+)-/i)?.[1].toUpperCase()||'';
        b.setAttribute('aria-pressed',String(v===choice));
        b.onclick=()=>{
          const cancel=active===b;
          stop();
          if(cancel)return;
          choice=v;active=b;
          for(const row of list.children)row.setAttribute('aria-pressed',String(row===b));
          q('[data-save]').disabled=false;
          b.lastChild.textContent='…';
          status.textContent='Namuna tayyorlanmoqda…';
          const id=++previewSerial;
          timeout=setTimeout(()=>window.voiceEvent?.('sample-'+id,'error'),10000);
          send('preview-voice',{id,name:v.id});
        };
        list.append(b);
      });
      if(!list.children.length)status.textContent='Bu rejimda ovoz topilmadi.';
    }
    q('[data-save]').onclick=()=>{stop();send('save-voice',{name:choice.id});sheet.close();};
    q('[data-install]').onclick=()=>{stop();sheet.close();send('install-voices');};
    q('[data-close]').onclick=()=>sheet.close();
    sheet.onclose=()=>{stop();delete window.voiceEvent;sheet.remove();};
    sheet.onclick=e=>{if(e.target===sheet && e.clientY<sheet.getBoundingClientRect().top)sheet.close();};
    document.body.append(sheet);render();sheet.showModal();
  }
  const tabs = [
    ['dashboard','Asosiy','house'], ['lessons','Darslar','book-open'],
    ['vocab','Lug‘at','languages'], ['practice','Kartalar','layers'],
    ['movie','Media','clapperboard'], ['wifi','Aloqa','monitor']
  ];
  const study = {lessons:'Darslar', grammar:'Grammatika', goethe:'Goethe'};
  const icon = name => '<i data-lucide="'+name+'" aria-hidden="true"></i>';
  function element(tag, css, markup='') {
    const el=document.createElement(tag);
    el.className=css;
    el.innerHTML=markup;
    return el;
  }
  const pullThreshold=76, refreshGap=100, maxPullGap=128, refreshCloseMs=320;
  function phonePullDistance(dx,dy){
    if(dy<=8 || dy<=Math.abs(dx)*1.3)return 0;
    const travel=(dy-8)*.72;
    if(travel<=pullThreshold)return travel;
    const slack=maxPullGap-pullThreshold;
    return maxPullGap-slack*Math.exp(-(travel-pullThreshold)/slack);
  }
  function mountPhoneRefresh(root,header,studyNav,bottomNav){
    const captions=document.getElementById('speech-captions');
    const pageParts=[root,studyNav,bottomNav,captions].filter(Boolean);
    const status=element('div','phone-pull-refresh',
      '<div class="phone-refresh-reveal">'+
      '<span class="phone-refresh-pulse" aria-hidden="true"><i></i><i></i><i></i></span>'+
      '<span class="phone-refresh-offline" aria-hidden="true">'+icon('wifi-off')+'</span><strong></strong></div>');
    status.setAttribute('role','status');
    status.setAttribute('aria-atomic','true');
    status.hidden=true;
    document.body.append(status);
    const label=status.querySelector('strong');
    const viewport=document.scrollingElement;
    const options={passive:true};
    let gesture,working=false,frame=0,hide=0,settleFrame=0,dragging=false;
    function movePage(px,drag=false){
      const shift=reducePhoneMotion.matches ? 0 : px;
      if(dragging!==drag) {
        dragging=drag;
        document.body.classList.toggle('phone-refresh-dragging',drag);
      }
      for(const part of pageParts){
        if(shift>0) {
          const base=part===captions && bottomNav?.classList.contains('phone-tucked') ? 'var(--tabs-height) + ' : '';
          part.style.setProperty('translate',base ? '0 calc('+base+shift+'px)' : '0 '+shift+'px');
        } else part.style.removeProperty('translate');
      }
    }
    function settlePage(px,reveal){
      cancelAnimationFrame(settleFrame);
      if(dragging) {
        // Commit the last painted finger position before arming the CSS transition.
        dragging=false;
        document.body.classList.toggle('phone-refresh-dragging',false);
        settleFrame=requestAnimationFrame(()=>{
          settleFrame=requestAnimationFrame(()=>{
            settleFrame=0;
            movePage(px);
            status.style.setProperty('--phone-refresh-reveal',reveal+'px');
          });
        });
      } else {
        movePage(px);
        status.style.setProperty('--phone-refresh-reveal',reveal+'px');
      }
    }
    function anchorIndicator(){
      status.style.setProperty('--phone-refresh-top',Math.round(header.getBoundingClientRect().bottom)+'px');
    }
    function paint(){
      frame=0;
      if(!gesture?.active || working)return;
      const distance=gesture.distance;
      status.hidden=false;
      movePage(distance,true);
      status.dataset.phase='pull';
      status.style.setProperty('--phone-refresh-reveal',Math.min(30,-38+distance*.65)+'px');
      const armed=distance>=pullThreshold, next=String(armed);
      if(status.dataset.armed!==next) {
        status.dataset.armed=next;
        label.textContent=armed?'Yangilash uchun qo‘yib yuboring':'Yangilash uchun torting';
      }
    }
    function finish(){
      const ready=gesture?.distance>=pullThreshold;
      gesture=undefined;
      cancelAnimationFrame(frame);frame=0;
      return ready;
    }
    function close(kinds=[],syncFinished=false){
      status.dataset.phase='closing';
      settlePage(0,-34);
      const closeMs=reducePhoneMotion.matches ? 0 : refreshCloseMs;
      // A short touch can still be in the two-frame release handoff above.
      const afterSettle=()=>{
        if(settleFrame) { requestAnimationFrame(afterSettle); return; }
        hide=setTimeout(()=>{
          status.hidden=true;working=false;
          if(syncFinished) requestAnimationFrame(()=>{
            if(!working && status.hidden) window.studyTransferFeedback?.afterPull(kinds);
          });
        },closeMs);
      };
      afterSettle();
    }
    function clear(){
      finish();
      if(!working && !status.hidden){working=true;close();}
    }
    async function refresh(swiped=false){
      if(working)return;
      working=true;
      clearTimeout(hide);
      anchorIndicator();
      status.hidden=false;
      status.dataset.phase='loading';
      settlePage(refreshGap,29);
      label.textContent='Sinxronlanmoqda…';
      window.studyTransferFeedback?.holdPull?.();
      let outcome, kinds=[];
      try {
        const [result]=await Promise.all([profileSync.refreshPhone(),new Promise(resolve=>setTimeout(resolve,600))]);
        outcome=result.status;
        if(swiped && Array.isArray(result.waveKinds))kinds=result.waveKinds;
      } catch {}
      const offline=outcome==='offline'||outcome==='unpaired';
      const success=['updated','unchanged','synced'].includes(outcome);
      status.dataset.phase=offline?'offline':'result';
      label.textContent=({
        updated:'Ma’lumotlar sinxronlandi',
        synced:'Ma’lumotlar ikki tomonga sinxronlandi',
        pending:'Qolgan fayllar fon rejimida sinxronlanadi',
        unchanged:'Yuboriladigan yoki yuklanadigan yangi ma’lumot yo‘q',
        unpaired:'Eco tizimi ulanmagan · QR kod bilan ulaning',
        offline:'Eco tizimi ulanmagan',
        busy:'Ilova tayyor bo‘lgach, yana urinib ko‘ring',
        storage:'Yangilandi, lekin telefonga saqlanmadi'
      })[outcome]||'Sinxronlanmadi. Ulanishni tekshirib, qayta urinib ko‘ring';
      hide=setTimeout(()=>close(kinds,true),success?420:1250);
    }
    const atTop=()=>viewport && viewport.scrollTop<=1;
    document.addEventListener('touchstart',e=>{
      if(working || e.touches.length!==1 || !atTop() || !root.dataset.motionView ||
          (!root.contains(e.target) && !studyNav?.contains(e.target)) ||
          document.body.classList.contains('phone-typing') || document.querySelector('dialog[open]') ||
          e.target.closest('input,textarea,select,[contenteditable],video,iframe,.phone-lesson-player,.movie-expanded'))return;
      for(let node=e.target;node && node!==root;node=node.parentElement){
        const style=getComputedStyle(node);
        if((node.scrollHeight>node.clientHeight+1 && /auto|scroll/.test(style.overflowY)) ||
           (node.scrollWidth>node.clientWidth+1 && /auto|scroll/.test(style.overflowX)))return;
      }
      const touch=e.touches[0];
      anchorIndicator();
      gesture={id:touch.identifier,x:touch.clientX,y:touch.clientY,distance:0,active:false,tab:root.dataset.motionView};
    },options);
    window.addEventListener('touchmove',e=>{
      if(!gesture)return;
      const touch=e.touches[0];
      if(e.touches.length!==1 || touch.identifier!==gesture.id || !atTop() || root.dataset.motionView!==gesture.tab)return clear();
      const dx=touch.clientX-gesture.x,dy=touch.clientY-gesture.y;
      if(dy<-12 || (!gesture.active && Math.abs(dx)>18 && Math.abs(dx)>dy))return clear();
      const distance=phonePullDistance(gesture.active?0:dx,dy);
      if(!gesture.active && !distance)return;
      gesture.active=true;
      gesture.distance=distance;
      // Suppress native overscroll only after locking to a real downward pull.
      if(e.cancelable)e.preventDefault();
      if(!frame)frame=requestAnimationFrame(paint);
    },{passive:false});
    window.addEventListener('touchcancel',()=>{if(gesture)clear();},options);
    window.addEventListener('touchend',e=>{
      if(!gesture)return;
      if([...e.changedTouches].some(t=>t.identifier===gesture.id) && atTop() && root.dataset.motionView===gesture.tab && finish())refresh(true);
      else clear();
    },options);
    document.addEventListener('visibilitychange',()=>{if(document.hidden && gesture)clear();});
    const shortcut=element('button','phone-refresh-shortcut','Sinxronlash');
    shortcut.type='button';
    shortcut.onclick=()=>refresh();
    header.append(shortcut);
  }

  function mountSpeechBar(){
    const panel=document.getElementById('speech-captions');
    const line=panel.querySelector('#caption-line'), pause=panel.querySelector('#caption-pause');
    pause.before(panel.querySelector('#caption-rate'));
    // Keep the existing speech handlers and their accessible button text.
    new MutationObserver(()=>{
      pause.classList.toggle('phone-resume',!!activeSpeechSession?.paused);
    }).observe(pause,{childList:true});

    // Only scroll the caption, never the page, when a phrase exceeds three lines.
    let phrase;
    function follow(){
      if(panel.hidden)return;
      if(phrase!==line.firstElementChild){
        phrase=line.firstElementChild;
        line.scrollTop=0;
      }
      if(line.scrollHeight<=line.clientHeight)return;
      const word=line.querySelector('[aria-current=true]');
      if(!word)return;
      const top=word.offsetTop-3, bottom=word.offsetTop+word.offsetHeight+3;
      if(top<line.scrollTop)line.scrollTop=top;
      else if(bottom>line.scrollTop+line.clientHeight)line.scrollTop=bottom-line.clientHeight;
    }
    new MutationObserver(follow).observe(line,{subtree:true,childList:true,attributeFilter:['aria-current']});
    new ResizeObserver(()=>{
      document.body.style.setProperty('--speech-height',panel.offsetHeight+'px');
      follow();
    }).observe(panel);
  }

  let summary=localStorage.getItem('android-summary')==='true';
  let filtersOpen=false;
  document.addEventListener('DOMContentLoaded',()=>{
    mountSpeechBar();
    const top=element('header','',`
      <button data-nav="dashboard" class="phone-logo" aria-label="Bosh sahifa">DE</button>
      <strong></strong>
      <button data-search aria-label="Qidiruv">${icon('search')}</button>
      <button data-voices aria-label="Nemischa ovozni tanlash">${icon('audio-lines')}</button>
      <button data-theme aria-label="Rang rejimi">${icon('sun-moon')}</button>
      <button data-add aria-label="Dars qo‘shish">${icon('plus')}</button>`);
    top.id='phone-header';
    const bottom=element('nav','',tabs.map(([id,name,i])=>`
      <button ${id==='wifi'?'data-link-indicator aria-label="Kompyuterga ulanish"':'data-nav="'+id+'"'}><span>${icon(i)}</span><small>${name}</small></button>`).join(''));
    bottom.id='phone-tabs';
    bottom.setAttribute('aria-label','Asosiy bo‘limlar');
    const sub=element('nav','phone-segment',Object.entries(study).map(([tab,name])=>
      '<button data-nav="'+tab+'">'+name+'</button>').join(''));
    sub.id='phone-study';
    sub.setAttribute('aria-label','O‘quv bo‘limlari');
    document.body.prepend(top,sub);
    document.body.append(bottom);
    top.querySelector('strong').after(document.getElementById('focus-timer-dock'));
    top.querySelector('[data-search]').onclick=()=>document.getElementById('global-search-btn').click();
    top.querySelector('[data-voices]').onclick=openVoices;
    top.querySelector('[data-theme]').onclick=()=>themeToggle.click();
    top.querySelector('[data-add]').onclick=()=>state.activeTab==='vocab'
      ? document.querySelector('#app-root [data-action=open-add-word]').click():androidLibrary();
    bottom.lastElementChild.onclick=openPhoneLink;
    bottom.onclick=e=>{
      if(e.target.closest('[data-nav]')?.dataset.nav===state.activeTab){
        e.stopPropagation();
        scrollToPageTop();
      }
    };
    top.addEventListener('click',e=>{
      if(e.target.closest('.focus-dock-time')){
        summary=false;
        localStorage.setItem('android-summary','false');
        requestAnimationFrame(()=>document.querySelector('#app-root .focus-dashboard')?.scrollIntoView({block:'center'}));
      }
    });
    const root=document.getElementById('app-root');
    const scrollChrome=phoneScrollFade(root,top,bottom);
    mountPhoneRefresh(root,top,sub,bottom);
    let lastTab;
    function sync(){
      const tab=root.dataset.motionView;
      if(lastTab!==tab){lastTab=tab;scrollChrome.reset();}
      scrollChrome.invalidate();
      sub.hidden=!study[tab];
      top.querySelector('strong').textContent=tab==='dashboard'?'Deutsch B1':study[tab]||tabs.find(t=>t[0]===tab)?.[1]||'Deutsch B1';
      top.querySelector('[data-add]').setAttribute('aria-label',tab==='vocab'?'So‘z qo‘shish':'Dars qo‘shish');
      for(const nav of [sub,bottom])for(const b of nav.querySelectorAll('[data-nav]')){
        const active=nav===bottom&&study[tab]?'lessons':tab;
        b.setAttribute('aria-current',active===b.dataset.nav?'page':'false');
      }
    }
    new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-motion-view']});
    sync();
    window.lucide?.createIcons();
  });

  window.androidDashboard=root=>{
    const get=s=>root.querySelector(s);
    const lessons=getAllLessons();
    const lesson=lessons.find(l=>+l.id===+state.selectedLessonId)||lessons.at(-1);
    const switcher=element('div','phone-segment',`<button>${icon('sun')}Bugun</button><button>${icon('chart-column')}Faollik</button>`);
    const today=element('div','phone-stack',`
      <button class="phone-continue" data-action="open-lesson" data-lesson="${Number(lesson.id)}">
        <span><b>${esc(lesson.level)}</b> ${Number(lesson.id)}-dars</span>
        <strong>${esc(lesson.title)}</strong>
        <span>Davom etish ${icon('arrow-right')}</span>
      </button>
      <div class="phone-shortcuts">
        <button data-nav="grammar">${icon('book-marked')}Grammatika</button>
        <button data-nav="goethe">${icon('award')}Goethe</button>
        <button data-action="open-practice-mode" data-mode="srs">${icon('repeat-2')}Takrorlash</button>
      </div>`);
    const stats=element('div','phone-stack');
    const metrics=get('.db-kpis');
    if(metrics){metrics.lastElementChild.remove();stats.append(metrics);}
    for(const selector of ['.focus-dashboard','[data-layout-card=word]','[data-layout-card=rules]']){
      const card=get(selector);
      if(card)today.append(card);
    }
    for(const selector of ['#study-report','#study-chart-card','[data-layout-card=chart]']){
      const card=get(selector);
      if(card)stats.append(card);
    }
    root.replaceChildren(switcher,today,stats);
    function usePane(){
      today.hidden=summary;stats.hidden=!summary;
      switcher.firstElementChild.setAttribute('aria-pressed',!summary);
      switcher.lastElementChild.setAttribute('aria-pressed',summary);
    }
    switcher.onclick=e=>{
      if(!e.target.closest('button'))return;
      summary=e.target.closest('button')===switcher.lastElementChild;
      localStorage.setItem('android-summary',summary);
      usePane();
      animatePhonePane(summary?stats:today);
      if(summary)renderDashboardChart();
    };
    usePane();
  };

  function lessonSheet(){
    const lessons=getAllLessons();
    const sheet=element('dialog','phone-sheet',`
      <header><b>Dars tanlang</b><button aria-label="Yopish" autofocus>${icon('x')}</button></header>
      <div><input type="search" aria-label="Dars qidirish" placeholder="Mavzu yoki raqam">
        <select aria-label="Daraja"><option value="">Barchasi</option></select></div>
      <section></section>`);
    sheet.setAttribute('aria-label','Dars tanlash');
    const input=sheet.querySelector('input'), level=sheet.querySelector('select'), list=sheet.querySelector('section');
    for(const v of new Set(lessons.map(l=>l.level)))level.add(new Option(v,v));
    function filter(){
      const term=input.value.trim().toLowerCase();
      list.innerHTML=lessons.filter(l=>(!level.value||level.value===l.level)&&
        (l.id+' '+l.title).toLowerCase().includes(term)).map(l=>`
        <button data-action="select-lesson" data-lesson="${Number(l.id)}" aria-current="${+l.id===+state.selectedLessonId}">
          <b>${Number(l.id)}</b><span><small>${esc(l.level)}</small>${esc(l.title)}</span>
        </button>`).join('')||'<p>Dars topilmadi.</p>';
      list.scrollTop=0;
    }
    input.oninput=level.onchange=filter;
    sheet.onclick=e=>{
      if(e.target.closest('button')||e.clientY<sheet.getBoundingClientRect().top)sheet.close();
    };
    sheet.onclose=()=>sheet.remove();
    filter();
    document.body.append(sheet);
    lucide.createIcons({root:sheet});
    sheet.showModal();
    list.querySelector('[aria-current=true]')?.scrollIntoView({block:'center'});
  }

  function compactLabels(root,action,labels){
    const strip=root.querySelector('[data-action='+action+']')?.parentElement;
    if(!strip)return;
    strip.classList.add('phone-strip');
    strip.querySelectorAll('[data-action='+action+']').forEach((b,i)=>{
      b.setAttribute('aria-label',b.textContent.trim());
      b.querySelector('span').textContent=labels[i];
    });
  }
  const widgetMessage=(action,snapshot)=>prompt('deutsch-android',JSON.stringify({action,snapshot}));
  let lastWidgetData, widgetTimer, widgetsReady=false;
  function syncWidgets(){
    clearTimeout(widgetTimer);
    if(!widgetsReady)return;
    if(document.body.classList.contains('phone-scroll-active') && !document.hidden){
      widgetTimer=setTimeout(syncWidgets,200);
      return;
    }
    const words=getAllWords().filter(w=>w.de&&w.uz).map(w=>[
      String(w.id),w.de,w.uz,hasPracticeArticle(w)?w.art:'',w.level||'Shaxsiy',
      wordDifficulty(w),state.srsMap?.[w.id]?.nextDate||''
    ]);
    const sentences=SENTENCE_BUILDER_DATA.map(s=>[s.id,s.tokens.join(' '),s.uz,'',s.level,
      s.tokens.length<=6?'oson':s.tokens.length<=9?"o'rta":"qiyin",'']);
    const data=JSON.stringify({theme:state.themeMode,words,sentences});
    if(data!==lastWidgetData){
      widgetMessage('widget-library',data);
      lastWidgetData=data;
    }
  }
  window.androidOpenWidget=()=>{
    if(!widgetsReady)return;
    const target=widgetMessage('widget-target');
    if(!target)return;
    if(target==='busy'||document.querySelector('dialog[open]')){
      showToast('Avval joriy amalni yakunlang.','info');
      return;
    }
    const {mode,key}=JSON.parse(target);
    if(mode==='daily'){
      summary=false;
      localStorage.setItem('android-summary','false');
      ui.wotdIndex=Math.max(0,getAllWords().findIndex(w=>String(w.id)===key));
      state.activeTab='dashboard';
    }else{
      ui.practiceMode=mode;
      state.activeTab='practice';
    }
    saveState();
    render();
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(mode!=='daily'){scrollToPageTop();return;}
      const card=document.querySelector('[data-layout-card=word]');
      const next=card?.querySelector('[data-action=next-wotd]');
      if(next&&String(getAllWords()[ui.wotdIndex]?.id)===key){
        const title=next.previousElementSibling;
        title.textContent='Kun so‘zi';
        next.addEventListener('click',()=>{title.textContent='Tasodifiy so‘z';},{once:true});
      }
      card?.scrollIntoView({block:'center'});
    }));
  };
  document.addEventListener('visibilitychange',syncWidgets);
  window.androidLayout=(root,tab)=>{
    if(!widgetsReady){
      widgetsReady=true;
      setTimeout(androidOpenWidget,0);
    }
    clearTimeout(widgetTimer);
    widgetTimer=setTimeout(syncWidgets,650);
    if(tab==='lessons'){
      const quiz=root.querySelector('[data-action=open-mastery-quiz]');
      const title=root.querySelector('h1');
      if(quiz&&title){
        const picker=element('button','phone-choose','Dars tanlash '+icon('chevron-down'));
        picker.onclick=lessonSheet;
        title.previousElementSibling.append(picker);
        root.querySelector('aside')?.remove();
        quiz.querySelector('span').textContent='Test';
        const note=title.nextElementSibling;
        const details=element('details','phone-note','<summary>Dars haqida</summary>');
        note.before(details);
        details.append(note);
      }
      compactLabels(root,'set-lesson-subtab',['Qoida','Mashq','Matn','Goethe','So‘zlar']);
    }
    if(tab==='goethe')compactLabels(root,'set-goethe-subtab',['Matnlar','Imtihon']);
    if(tab==='grammar')compactLabels(root,'set-grammar-tab',['Kelishik','Fe’llar','Artikl','Gap','Inkor']);
    if(tab==='practice'){
      const bar=root.querySelector('[data-action=set-practice-mode]')?.parentElement;
      if(!bar)return;
      const fields=root.querySelector('#practice-filter-fields'),trigger=root.querySelector('#practice-filter-toggle');
      if(fields && trigger && !fields.querySelector('.phone-done')){
        const widgets=element('button','phone-widgets',icon('layout-grid')+' Vidjetlar');
        widgets.type='button';
        widgets.onclick=()=>{syncWidgets();widgetMessage('widget-gallery');};
        trigger.before(widgets);
        const summary=element('small','phone-filter-summary');
        summary.textContent=[...fields.querySelectorAll('select')].filter(s=>s.value!=='all')
          .map(s=>s.selectedOptions[0]?.textContent).filter(Boolean).join(' · ');
        if(summary.textContent)trigger.append(summary);
        const done=element('button','phone-done','O‘yinga qaytish');
        done.type='button';
        done.onclick=()=>{trigger.click();trigger.focus({preventScroll:true});trigger.scrollIntoView({block:'nearest'});};
        fields.append(done);
      }
      if(!bar.classList.contains('phone-games')){
        const games={
          flashcards:['layers','Karta'],articles:['tags','Artikl'],match:['puzzle','Juft'],
          spell:['pen-line','Yozish'],quiz:['timer','Test'],srs:['repeat-2','SRS'],builder:['blocks','Gap']
        };
        bar.classList.add('phone-games');
        for(const b of bar.children){
          const game=games[b.dataset.mode];
          if(!game)continue;
          b.setAttribute('aria-label',b.textContent.trim());
          b.innerHTML=icon(game[0])+game[1];
        }
      }
    }
    if(tab==='lessons'||tab==='grammar'){
      for(const table of root.querySelectorAll('table')){
        const heads=[...table.querySelectorAll('th')];
        if(heads.length<3)continue;
        table.classList.add('phone-table');
        for(const cell of table.querySelectorAll('td')){
          cell.dataset.heading=heads[cell.cellIndex]?.textContent||'';
        }
      }
    }
    if(tab==='vocab'){
      const search=root.querySelector('#vocab-search-input').parentElement;
      const grid=search.parentElement, card=grid.parentElement;
      const tools=card.querySelector('[data-action=open-add-word]').parentElement;
      const counts=[...card.querySelectorAll('p strong')].map(n=>parseInt(n.textContent));
      card.classList.add('phone-vocab-toolbar');
      const head=element('div','phone-find',`<button type="button" aria-label="Filtrlar va eksport" aria-controls="phone-filters">${icon('sliders-horizontal')}</button>`);
      head.prepend(search);
      const input=search.querySelector('input');
      input.placeholder='So‘z yoki tarjima';
      input.setAttribute('aria-label','Nemischa so‘z yoki o‘zbekcha tarjimani qidirish');
      input.setAttribute('enterkeyhint','search');
      input.autocapitalize='off';
      const clear=element('button','phone-find-clear',icon('x'));
      clear.type='button';
      clear.setAttribute('aria-label','Qidiruvni tozalash');
      clear.hidden=!input.value;
      input.addEventListener('input',()=>{clear.hidden=!input.value;});
      clear.onclick=()=>{
        input.value='';
        input.focus({preventScroll:true});
        input.dispatchEvent(new Event('input',{bubbles:true}));
      };
      search.append(clear);
      const toggle=head.lastElementChild;
      const info=element('p','phone-totals',`<b>${counts[1]} / ${counts[0]} so‘z</b><span>${counts[2]} ta yodlangan</span>`);
      for(const word of root.querySelectorAll('.motion-card')){
        word.classList.add('phone-vocab-word');
        const fav=word.querySelector('[data-action=toggle-fav]');
        const mastered=word.querySelector('[data-action=toggle-mastered]');
        if(fav)fav.setAttribute('aria-pressed',String(!!fav.querySelector('.fill-amber-400')));
        if(mastered)mastered.setAttribute('aria-pressed',String(mastered.classList.contains('bg-emerald-600')));
        for(const button of word.querySelectorAll('button[title]')){
          if(!button.hasAttribute('aria-label'))button.setAttribute('aria-label',button.title);
        }
      }
      const body=element('div','');
      body.id='phone-filters';
      body.append(grid,tools);
      const quick=element('div','phone-word-status');
      const status=grid.querySelector('#vocab-status-select');
      for(const [id,label] of [['all','Barchasi'],['learning','Yangi'],['mastered','Yodlangan'],['favorite','Sevimli']]){
        const b=element('button','',label);
        b.type='button';b.setAttribute('aria-pressed',String(status.value===id));
        b.onclick=()=>{status.value=id;status.dispatchEvent(new Event('change',{bubbles:true}));};
        quick.append(b);
      }
      status.hidden=true;
      for(const [id,name] of [['lesson','Dars'],['type','So‘z turi'],['sort','Tartib']]){
        const select=grid.querySelector('#vocab-'+id+'-select');
        const label=element('label','phone-word-filter',name);
        select.before(label);label.append(select);
      }
      card.replaceChildren(head,quick,info,body);
      function expand(){
        toggle.setAttribute('aria-expanded',filtersOpen);
        card.classList.toggle('phone-vocab-filters-open',filtersOpen);
        body.hidden=!filtersOpen;
      }
      toggle.onclick=()=>{filtersOpen=!filtersOpen;expand();if(filtersOpen)animatePhonePane(body);};
      expand();
    }
  };
})();
