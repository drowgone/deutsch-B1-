(() => {
  const send=(action,data={})=>prompt('deutsch-android',JSON.stringify({action,...data}));
  let serial=0, current, remote=false, begun=false;
  function speak(utter,localOnly=false){
    current=utter;begun=false;
    remote=send('speak',{id:++serial,text:utter.text,rate:utter.rate,localOnly})==='true' && !localOnly;
  }
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {
    constructor(text){this.text=text;}
  }});
  Object.defineProperty(window,'speechSynthesis',{value:{
    getVoices:()=>[],
    speak,
    cancel(){current=null;send('stop');}
  }});
  window.androidSpeech=(id,event,charIndex)=>{
    if(id!==serial || !current)return;
    if(event==='start')begun=true;
    if(event==='error' && remote && !begun){speak(current,true);return;}
    current['on'+event]?.({name:'word',charIndex});
  };
  let alarmKey,waiting=false,reminder,hideReminder,nextReminder;
  function remind(){
    clearTimeout(hideReminder);clearTimeout(nextReminder);
    reminder?.remove();
    if(!waiting || document.hidden)return;
    reminder=document.createElement('div');
    reminder.id='phone-break-ready';
    reminder.setAttribute('role','status');
    reminder.textContent='Tanaffus tugadi. Keyingi siklni boshlash uchun ekranga teging.';
    (document.querySelector('dialog[open]')||document.body).append(reminder);
    hideReminder=setTimeout(()=>reminder.remove(),8000);
    nextReminder=setTimeout(remind,30000);
  }
  window.androidBreakState=({end,enabled,last,waiting:ready})=>{
    const key=JSON.stringify([end,enabled,last]);
    if(key!==alarmKey){send('break-alarm',{end,enabled,last});alarmKey=key;}
    if(waiting!==ready){waiting=ready;remind();}
  };
  document.addEventListener('visibilitychange',remind);
  window.addEventListener('focus',remind);
  window.addEventListener('blur',remind);
  window.androidNotice={
    allowed:send('notice-status')==='true',
    show:(title,body)=>send('notice',{title,body}),
    toggle(){
      if(!timerNoticesEnabled())send('notice-request');
      else {send('clear-notice');workspace.timerNotifications=false;writeWorkspace();syncFocusTimer();}
    },
    result(allowed){
      this.allowed=allowed;workspace.timerNotifications=allowed;
      writeWorkspace();syncFocusTimer();
      showToast(allowed?'Taymer bildirishnomalari yoqildi.':'Android sozlamalaridan bildirishnomalarga ruxsat bering.');
    }
  };
  window.androidRecording=active=>send('recording',{active});
  window.androidPip=active=>{
    document.documentElement.classList.toggle('tv-pip',active);
    if(active){
      document.querySelectorAll(':popover-open').forEach(p=>p.hidePopover());
      document.querySelectorAll('dialog[open]:not(#focus-rest)').forEach(d=>d.close());
    }
  };
  window.androidStopTV=()=>document.querySelector('[data-tv-record][aria-pressed=true]')?.click();
  window.androidImmersive=active=>send('immersive',{active});
  window.androidNavigate=tab=>document.querySelector('#platform-header [data-nav="'+tab+'"]')?.click();
  const visited=[];
  window.androidLessonPlayer=frame=>{
    const box=document.createElement('div'), toggle=document.createElement('button');
    box.className='phone-lesson-player';
    const url=new URL(frame.src);
    url.searchParams.set('fs','0');
    url.searchParams.set('playsinline','1');
    frame.src=url.href;
    toggle.type='button';
    toggle.textContent='⛶ To‘liq ekran';
    toggle.setAttribute('aria-expanded','false');
    const watch=new MutationObserver(()=>{if(!box.isConnected)expand(false);});
    function expand(on){
      box.classList.toggle('movie-expanded',on);
      toggle.textContent=on?'✕':'⛶ To‘liq ekran';
      toggle.setAttribute('aria-expanded',String(on));
      toggle.setAttribute('aria-label',on?'To‘liq ekrandan chiqish':'To‘liq ekran');
      if(on)watch.observe(document.body,{childList:true,subtree:true});
      else watch.disconnect();
      androidImmersive(on);
    }
    toggle.onclick=()=>expand(!box.classList.contains('movie-expanded'));
    box.append(frame,toggle);
    return box;
  };
  window.androidBack=()=>{
    if(document.querySelector('#focus-rest[open]'))return true;
    const floating=CSS.supports('selector(:popover-open)') && document.querySelector(':popover-open');
    if(floating){document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}
    const menu=document.querySelector('.tv-context:not([hidden]),.movie-context:not([hidden])');
    if(menu){menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}
    const dialog=document.querySelector('dialog[open]');
    if(dialog){dialog.requestClose?.();return true;}
    if(getOpenModal()){closeAllModals();return true;}
    const full=document.fullscreenElement || document.querySelector('.movie-expanded');
    if(full?.classList.contains('movie-tools-open')){full.querySelector('#movie-tools-toggle').click();return true;}
    if(full){full.querySelector('#movie-full,#tv-full,.phone-lesson-player > button')?.click();return true;}
    const mode=document.querySelector('[data-media][aria-pressed=true]');
    if(mode){mode.click();return true;}
    if(visited.length>1){
      visited.pop();
      androidNavigate(visited.at(-1));
      return true;
    }
    return false;
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const root=document.querySelector('#app-root');
    function sync(){
      const tab=root.dataset.motionView;
      if(!tab)return;
      if(visited.at(-1)!==tab){
        visited.push(tab);
        if(visited.length>20)visited.shift();
      }
      if(localStorage.getItem('android-tab')!==tab)localStorage.setItem('android-tab',tab);
      send('view',{tab,mode:state.themeMode,title:themeToggle.title,dark:document.documentElement.classList.contains('dark')});
    }
    new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-motion-view']});
    new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    new MutationObserver(sync).observe(themeToggle,{attributes:true,attributeFilter:["title"]});
    sync();
  });
})();

document.addEventListener('DOMContentLoaded',()=>{
  const panel=document.createElement('dialog');
  panel.id='android-library';
  panel.setAttribute('aria-labelledby','library-title');
  panel.innerHTML=`
    <div class="library-title"><h2 id="library-title">Dars qo‘shish</h2>
      <button type="button" aria-label="Yopish" data-close>×</button></div>
    <div class="library-status" role="status"></div>
    <button type="button" data-wifi aria-label="Wi-Fi orqali ulash"><i data-lucide="wifi"></i></button>
    <p>So‘zlar Kartalarga qo‘shiladi. To‘liq dars va TV yozuvlari kompyuter bilan bir Wi-Fi tarmog‘ida avtomatik yuboriladi.</p>
    <input type="file" accept=".json,application/json" hidden>
    <button type="button" data-file>JSON fayl tanlash</button>
    <label class="lesson-json">Yoki JSON matnini qo‘ying
      <textarea data-json rows="4" spellcheck="false" autocapitalize="off" placeholder="Nusxalangan JSON matnini shu yerga joylang"></textarea>
    </label>
    <div data-preview aria-live="polite"></div>
    <button type="button" data-save hidden>Qo‘shish</button>`;
  document.body.append(panel);
  const q=s=>panel.querySelector(s), file=q('input'), save=q('[data-save]');
  let online=false, lessons, existing;
  window.androidLinkStatus=(connected=online)=>{
    online=connected;
    const link=JSON.parse(prompt('deutsch-android',JSON.stringify({action:'library',online}))||'{}');
    const row=q('.library-status');
    row.dataset.online=online;
    row.textContent=(!link.paired?'Kompyuter bilan juftlanmagan':online?'Kompyuter ulangan':'Kompyuter kutilmoqda')
      +(link.profiles?' · O‘zgarishlar navbatda':'')+(link.clips?' · '+link.clips+' ta yozuv navbatda':'')
      +(link.error && /\d/.test(link.error)?' · '+link.error:'');
  };
  window.androidLibrary=()=>{
    if(!document.querySelector('#app-root').dataset.motionView)return;
    androidLinkStatus();profileSync.libraryPoll();
    panel.showModal();
  };
  q('[data-wifi]').onclick=()=>{panel.close();openWifi();};
  q('[data-close]').onclick=()=>panel.close();
  q('[data-file]').onclick=()=>file.click();
  function preview(){
    const known=new Map(getAllLessons().map(l=>[l.id,l]));
    existing=lessons.filter(l=>known.has(l.id)).map(l=>known.get(l.id));
    const count=lessons.reduce((n,l)=>n+l.words.length,0);
    q('[data-preview]').textContent=lessons[0].title+' · '+lessons.length+' ta dars · '+count+' ta so‘z'
      +(existing.length?'\nYangilanadigan darslar · '+existing.map(l=>l.id).join(', '):'');
    save.textContent=existing.length?'Yangilash':'Qo‘shish';
    save.hidden=false;
  }
  const editor=q('[data-json]');
  let revision=0, validation;
  function invalidate(){
    clearTimeout(validation);
    save.hidden=true;
    q('[data-preview]').textContent='';
    return ++revision;
  }
  editor.oninput=()=>{
    invalidate();
    validation=setTimeout(()=>validate(editor.value.trim()),240);
  };
  file.onchange=async()=>{
    const src=file.files[0];
    if(!src)return;
    file.value='';
    const ticket=invalidate();
    editor.value='';
    try{
      if(src.size>8*1024*1024)throw Error('Faylni 8 MB dan kichik qismlarga ajrating.');
      const raw=await src.text();
      if(ticket===revision)validate(raw.trim());
    }catch(e){if(ticket===revision)q('[data-preview]').textContent=e.message;}
  };
  function validate(raw){
    if(!raw)return;
    try{
      if(new Blob([raw]).size>8*1024*1024)throw Error('JSON matnini 8 MB dan kichik qismlarga ajrating.');
      JSON.parse(raw);
      lessons=parseScheduleLessonText(raw);
      for(const lesson of lessons){
        const original=JSON.parse(lesson.sourceJson);
        if(!original.title || !Array.isArray(original.words) || original.words.length!==lesson.words.length)
          throw Error('Dars nomini va words ro‘yxatidagi so‘zlarni tekshiring.');
      }
      preview();
    }catch(e){q('[data-preview]').textContent=e instanceof SyntaxError?'JSON formatini tekshiring.':e.message;}
  }
  save.onclick=async()=>{
    const old=JSON.stringify(existing);
    try{lessons=uniqueLessonImports(lessons);}
    catch(e){save.hidden=true;q('[data-preview]').textContent=e.message;return;}
    preview();
    if(JSON.stringify(existing)!==old)return;
    const previous=state.customLessons;
    const merged=new Map(previous.map(l=>[Number(l.id),l]));
    for(const lesson of lessons){
      const prior=merged.get(lesson.id);
      if(prior?.sourceJson===lesson.sourceJson)continue;
      const ids=new Map((prior?.words||[]).map(w=>[w.art+' '+w.de,w.id]));
      for(const w of lesson.words) w.id=ids.get(w.art+' '+w.de)||w.id;
      merged.set(lesson.id,lesson);
    }
    const before=new Set(getAllWords().map(w=>w.id));
    editor.disabled=q('[data-file]').disabled=save.disabled=true;
    state.customLessons=[...merged.values()];
    const saved=await persistImportRecovery(state);
    editor.disabled=q('[data-file]').disabled=save.disabled=false;
    if(!saved){
      state.customLessons=previous;
      q('[data-preview]').textContent='Saqlanmadi. Telefonda bo‘sh joyni tekshiring.';
      return;
    }
    reconcileLibrary(before);
    writeState();
    profileSync.flush().then(()=>androidLinkStatus());
    if(state.activeTab!=='movie')render({keepScroll:true});
    editor.value='';invalidate();
    panel.close();
    showToast('Dars telefonda saqlandi.','success');
  };
});

// Do not activate the profile writer or render bundled lessons before enrollment.
window.firstPhoneProfile = async hasCache => {
  const paired=()=>JSON.parse(prompt('deutsch-android','{"action":"library"}')).paired;
  const cacheKey='phone-base-lessons-v1';
  const cached=JSON.parse(localStorage.getItem(cacheKey)||'null');
  if(hasCache && paired() && Array.isArray(cached) && !await idbGet('phone-first-import-v1')){
    BUILTIN_LESSONS.push(...cached);
    return;
  }
  const key='phone-first-import-v1';
  let saved=await idbGet(key) || {};
  const welcome=document.createElement('dialog');
  welcome.id='phone-welcome';
  welcome.setAttribute('aria-labelledby','phone-welcome-title');
  welcome.innerHTML=`<strong>Deutsch B1</strong><h1 id="phone-welcome-title">Birinchi ulanish</h1>
    <details open><summary>Qanday ulanaman?</summary><ol>
    <li>Telefon va kompyuterni bitta Wi-Fi tarmog‘iga ulang.</li>
    <li>Kompyuterda platformani ochib, Wi-Fi → Telefon ulash tugmasini bosing.</li>
    <li>Quyidagi tugmani bosing. Kompyuter topilgach, QR kodni skanerlang yoki ikki ekrandagi kodlarni solishtiring.</li>
    <li>Kompyuterda ulanishni tasdiqlang. Kodni qo‘lda solishtirgan bo‘lsangiz, telefonda ham tasdiqlang.</li></ol></details>
    <button type="button" data-link>Platformaga ulash</button>
    <div data-progress hidden><progress aria-label="Yuklangan darslar"></progress>
    <p data-count></p><p data-movies></p></div><p role="status"></p>
    <button type="button" data-open hidden>Kutubxonani ochish</button>`;
  document.body.append(welcome);
  const q=s=>welcome.querySelector(s), status=q('[role=status]');
  welcome.oncancel=e=>e.preventDefault();
  q('[data-link]').onclick=openWifi;
  welcome.showModal();
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function fetchPart(query){
    const response=await fetch(androidBase+'/api/study-profile?'+query,{
      headers:{'X-Deutsch-Profile':'1'},cache:'no-store',signal:AbortSignal.timeout(15000)
    });
    if(response.status===409)delete saved.manifest;
    if(!response.ok)throw Error('network');
    return response.json();
  }
  async function checkpoint(){
    if(!await idbSet(key,saved))throw Error('storage');
  }
  function paint(){
    const {entries,profile}=saved.manifest;
    const unique=new Map(entries.map(e=>[Number(e.id),e]));
    let lessons=0,words=profile.state?.customWords?.length||0,totalWords=words;
    for(const e of unique.values()){
      totalWords+=e.words;
      if(saved.items[e.key]){lessons++;words+=e.words}
    }
    q('progress').max=Math.max(1,unique.size);
    q('progress').value=unique.size?lessons:1;
    q('[data-count]').textContent=`Darslar · ${lessons} / ${unique.size}　So‘zlar · ${words} / ${totalWords}`;
    q('[data-movies]').textContent=saved.movies>=0?`Movie ro‘yxati tayyor · ${saved.movies} ta video`:'Movie ro‘yxati kutilmoqda…';
  }
  while(true){
    if(document.hidden || !paired()){await delay(900);continue}
    q('[data-link]').hidden=true;
    q('details').open=false;
    try{
      status.textContent='Platforma bilan sinxronlanmoqda…';
      if(!saved.manifest){
        const manifest=await fetchPart('phone-import');
        if(!Array.isArray(manifest.entries))throw Error('server');
        saved={manifest,items:saved.items||{},movies:saved.movies??-1};
        await checkpoint();
      }
      q('[data-progress]').hidden=false;
      for(const e of saved.manifest.entries){
        paint();
        if(saved.items[e.key])continue;
        saved.items[e.key]=await fetchPart('phone-lesson='+e.key);
        await checkpoint();
      }
      paint();
      if(saved.movies<0){
        const link=JSON.parse(prompt('deutsch-android','{"action":"library"}'));
        if(link.catalogCount<0 || !Number.isInteger(link.catalogCount)){
          status.textContent='Darslar saqlandi. Movie ro‘yxati uchun platforma bilan aloqa kutilmoqda.';
          await delay(1200);continue;
        }
        saved.movies=link.catalogCount;
      }
      await checkpoint();
      paint();
      const {entries,profile}=saved.manifest;
      const group=kind=>entries.filter(e=>e.kind===kind).map(e=>saved.items[e.key]);
      const base=group('base');
      (profile.state??={}).customLessons=group('custom');
      localStorage.setItem(cacheKey,JSON.stringify(base));
      BUILTIN_LESSONS.push(...base);
      status.textContent='Sinxronlash yakunlandi.';
      q('[data-open]').hidden=false;
      await new Promise(resolve=>q('[data-open]').onclick=resolve);
      welcome.close();welcome.remove();
      return profile;
    }catch(error){
      status.textContent=error.message==='storage'?'Telefonda saqlash uchun bo‘sh joyni tekshiring.':
        error.message==='server'?'Kompyuterdagi platformani yangilang.':
        'Platforma javobi kutilmoqda. Aloqa tiklanganda yuklash davom etadi.';
      await delay(2000);
    }
  }
};
