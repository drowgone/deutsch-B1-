// German-language broadcaster streams from IPTV-PRO's iptv-org catalogue.
const liveTV = (() => {
  const channels = [
    ['Das Erste','https://daserste-live.ard-mcdn.de/daserste/live/hls/int/master.m3u8'],
    ['tagesschau24','https://tagesschau.akamaized.net/hls/live/2020115/tagesschau/tagesschau_1/master.m3u8'],
    ['BR Fernsehen Süd','https://mcdn.br.de/br/fs/bfs_sued/hls/de/master.m3u8'],
    ['NDR Hamburg','https://mcdn.ndr.de/ndr/hls/ndr_fs/ndr_hh/master.m3u8'],
    ['WDR Köln','https://wdr-live.ard-mcdn.de/wdr/live/hls/de/master.m3u8'],
    ['KiKA','https://kikahls.akamaized.net/hls/live/2022690/livetvkika_ww/master.m3u8']
  ];
  const rakutenChannels = [
    ['Deutsches Kino','https://german-cinema-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6200-playout/master.m3u8'],
    ['Top Filme','https://top-movies-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-5985-playout/master.m3u8'],
    ['Actionfilme','https://action-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6066-playout/master.m3u8'],
    ['Drama Filme','https://drama-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6096-playout/master.m3u8'],
    ['Komödien','https://comedy-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6182-playout/master.m3u8'],
    ['Crime Serien','https://crime-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6217-playout/master.m3u8'],
    ['100% Weihnachten','https://family-rakuten-tv-de.fast.rakuten.tv/v1/master/0547f18649bd788bec7b67b746e47670f558b6b2/production-hls-aes128-rtv-6209-playout/master.m3u8']
  ];
  let library;
  function loadHls() {
    library ??= new Promise((resolve,reject) => {
      const script = document.createElement('script');
      script.src = 'assets/vendor/hls-1.6.13.min.js';
      script.onload = () => resolve(window.Hls);
      script.onerror = () => { library = null; script.remove(); reject(Error('HLS')); };
      document.head.append(script);
    });
    return library;
  }

  // WebVTT timestamp nodes give exact anchors. Between anchors, distribute
  // words over the cue's airtime when the broadcaster only times phrases.
  function captionLine(cue) {
    const groups = [];
    let start = cue.startTime, text = '';
    const tree = cue.getCueAsHTML();
    const walk = document.createTreeWalker(tree,NodeFilter.SHOW_ALL);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) text += node.data;
      else if (node.nodeName === 'BR') text += ' ';
      else if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE && node.target === 'timestamp') {
        const at = node.data.split(':').reduce((n,part) => n*60+Number(part),0);
        if (at >= start && at < cue.endTime) {
          groups.push({text,start,end:at}); start = at; text = '';
        }
      }
    }
    groups.push({text,start,end:cue.endTime});
    const segments = [];
    for (const group of groups) {
      const words = group.text.trim().split(/\s+/u).filter(Boolean);
      const total = words.reduce((n,w) => n+w.length,0);
      let at = group.start;
      for (const word of words) {
        const end = at + (group.end-group.start)*word.length/total;
        segments.push({text:word,start:at,end}); at = end;
      }
    }
    return {text:segments.map(word => word.text).join(' '),segments};
  }

  function settings(saved) {
    const channel = [...channels,...rakutenChannels].find(([name]) => name === saved?.channel);
    return {
      channel:(channel || channels[0])[0],
      volume:Number.isFinite(saved?.volume) ? Math.max(0,Math.min(1,saved.volume)) : 1,
      muted:saved?.muted === true,
      captions:saved?.captions !== false
    };
  }

  let floating;
  const app=!!window.androidBase;
  function move(panel,target) {
    if(target.moveBefore)target.moveBefore(panel,null);
    else target.append(panel);
  }
  function mount(root,prefs,save) {
    if(floating){
      const {panel,leave}=floating;
      floating=null;
      move(panel,root);
      panel.classList.remove('tv-mini');
      return leave;
    }
    root.innerHTML = `<section class="tv-console movie-player" aria-label="Nemischa TV">
      <div class="tv-channel"><i data-lucide="tv" aria-hidden="true"></i><span class="tv-channel-label">Telekanal</span><select hidden aria-label="Telekanal"></select><button type="button" data-tv-channels aria-haspopup="dialog" aria-controls="tv-channels-panel" aria-expanded="false"></button></div>
      <div class="movie-stage" tabindex="0" aria-label="TV pleyeri"><video playsinline crossorigin="anonymous" aria-label="Jonli efir"></video>
      <span class="tv-pause-indicator" aria-hidden="true"></span>
      <span class="tv-record-badge" hidden>● REC</span><span class="movie-loading" role="status"></span><div class="movie-caption" hidden><span lang="de"></span></div></div>
      ${mediaTransport('tv',name=>'<i data-lucide="'+name+'"></i>',[0.5,0.75,0.9,1,1.25,1.5,2])}</section>`;
    const panel=root.firstElementChild, get=s=>panel.querySelector(s);
    const video = get('video'), select = get('select');
    const play = get('#tv-play'), mute = get('#tv-mute'), volume = get('#tv-volume');
    const status = get('[role=status]'), full = get('#tv-full');
    let engine, sourceRecorder, revision = 0, failed = false, closed = false;
    const overlay = get('.movie-caption'), cc = get('#tv-cc');
    const render = captionDisplay.renderer(overlay.firstElementChild);
    const lines = new WeakMap(), listeners = new AbortController();
    let stopRecording=null, captureCaptions=false;
    let track, enabled = prefs.captions, frame = 0;
    cc.setAttribute('aria-pressed',String(enabled));
    video.volume = prefs.volume;
    video.muted = prefs.muted;
    volume.value = String(prefs.volume);
    function remember() {
      save({channel:select.selectedOptions[0].text, volume:video.volume, muted:video.muted, captions:enabled});
    }
    let autoLine=null, lastNative=-Infinity;
    const auto=tvAutoCaptions(video,listeners.signal,text=>{
      autoLine=text?{text,segments:[]}:null;paintCaptions();
    },()=>{cc.title='Avtomatik subtitr uchun efir ovozini aniqlab bo‘lmadi.';});
    function syncAuto(){
      if((enabled || captureCaptions) && !closed && !video.paused && video.readyState>=2 && video.currentTime-lastNative>8)auto.start();
    }
    function paintCaptions() {
      cancelAnimationFrame(frame);
      const cues = enabled && track ? Array.from(track.activeCues || []) : [];
      const visible = [];
      for (const cue of cues) {
        if (!cue.getCueAsHTML) continue;
        if (!lines.has(cue)) lines.set(cue,captionLine(cue));
        visible.push(lines.get(cue));
      }
      if(visible.length){lastNative=video.currentTime;}
      else if(enabled && autoLine && video.currentTime-lastNative>8)visible.push(autoLine);
      overlay.hidden = !render(visible,line => line.segments.findIndex(
        word => word.start <= video.currentTime && video.currentTime < word.end));
      if (cues.length && !video.paused && !closed) frame = requestAnimationFrame(paintCaptions);
    }
    function useTrack(next) {
      if (track !== next) {
        track?.removeEventListener('cuechange',paintCaptions);
        track = next;
        track?.addEventListener('cuechange',paintCaptions);
      }
      paintCaptions();
    }
    const isGerman = lang => /^(de|deu|ger|deutsch|german)(-|$)/i.test(lang || '');
    function syncTracks() {
      if (closed) return;
      const list = Array.from(video.textTracks).filter(t => ['captions','subtitles'].includes(t.kind));
      const selected = engine?.subtitleTracks?.[engine.subtitleTrack];
      const chosen = list.find(t => selected && t.label === selected.name) ||
        list.find(t => isGerman(t.language) || isGerman(t.label)) ||
        list.find(t => !t.language && t.kind === 'captions');
      for (const item of list) {
        const mode = (enabled || captureCaptions) && item === chosen ? 'hidden' : 'disabled';
        if (item.mode !== mode) item.mode = mode;
      }
      useTrack(enabled || captureCaptions ? chosen : null);
      cc.title=enabled?'Subtitrni o‘chirish':'Subtitrni yoqish';
      cc.setAttribute('aria-label',cc.title);
    }
    video.textTracks.addEventListener('addtrack',syncTracks,{signal:listeners.signal});
    video.textTracks.addEventListener('removetrack',syncTracks,{signal:listeners.signal});
    video.addEventListener('timeupdate',()=>{paintCaptions();if(video.currentTime-lastNative<=8){if(auto.running)auto.stop();}else syncAuto();},{signal:listeners.signal});
    video.addEventListener('seeking',()=>{lastNative=-Infinity;auto.stop();},{signal:listeners.signal});
    captionDisplay.bind(get('[data-tv-captions]'),paintCaptions,listeners.signal);
    function selectHlsTrack() {
      if (engine) {
        const tracks = engine.subtitleTracks.filter(t => isGerman(t.lang) || isGerman(t.name));
        const german = tracks.find(t => !t.forced && !/forced/i.test(t.name)) || tracks[0];
        engine.subtitleDisplay = false;
        engine.subtitleTrack = (enabled || captureCaptions) && german ? german.id : -1;
      }
      syncTracks();
    }
    cc.onclick = () => {
      enabled = !enabled;
      cc.setAttribute('aria-pressed',String(enabled));
      selectHlsTrack();
      if(enabled || captureCaptions)syncAuto();else auto.stop();
      remember();
    };
    const record=get('[data-tv-record]'),badge=get('.tv-record-badge');
    function recordingDone(err){
      stopRecording=null;record.disabled=false;record.textContent='Yozib olish';record.setAttribute('aria-pressed','false');badge.hidden=true;
      captureCaptions=false;
      if(app){
        window.androidRecording(false);
        updateTimeline();rate.disabled=false;
        if(floating?.panel===panel){floating=null;destroy();panel.remove();}
      }
      if(!closed){selectHlsTrack();if(!enabled)auto.stop();}
      if(!closed && err)message(err);
    }
    record.onclick=()=>{
      if(stopRecording){stopRecording('button');record.disabled=true;record.textContent="Saqlanmoqda…";badge.hidden=true;return;}
      try{
        message('');captureCaptions=true;selectHlsTrack();syncAuto();
        const read=()=>Array.from(track?.activeCues||[],cue=>{
          if(!cue.getCueAsHTML)return cue.text || "";
          if(!lines.has(cue))lines.set(cue,captionLine(cue));return lines.get(cue).text;
        }).join('\n') || autoLine?.text || '';
        const channel=select.selectedOptions[0].text;
        if(app){
          if(!sourceRecorder)throw Error('Asl efir qismlarini olish uchun Android WebView’ni yangilang.');
          stopRecording=sourceRecorder(read,channel,recordingDone);
          updateTimeline();rate.disabled=true;rate.value='1';video.playbackRate=1;
          window.androidRecording(true);
        }else stopRecording=recordTVClip(video,read,channel,recordingDone);
        record.textContent='Yozishni tugatish';record.setAttribute('aria-pressed','true');badge.hidden=false;
        if(!track)window.showToast?.('Yozilmoqda. Ko‘rsatilgan subtitrlar ham saqlanadi.','info');
      }catch(err){recordingDone(err.name==='SecurityError'?'Bu kanal yozib olishga ruxsat bermaydi.':err.message);}
    };
    function message(text) { status.textContent = text; status.hidden = !text; }
    function label(button,text,icon,visible=false) {
      button.title = text; button.setAttribute('aria-label',text);
      button.innerHTML = '<i data-lucide="'+icon+'"></i>' + (visible ? '<span>'+text+'</span>' : '');
      window.lucide?.createIcons({root:button});
    }
    function syncPauseIndicator() {
      panel.classList.toggle('tv-paused',!app && video.paused && video.readyState >= 2 && !video.ended && !failed);
    }
    function refresh() {
      syncPauseIndicator();
      if(app && !failed && !video.paused)label(play,'Jonli efirga qaytish','radio',true);
      else label(play,failed?'Qayta ulanish':video.paused?'Ijro etish':'Pauza',failed?'rotate-cw':video.paused?'play':'pause',true);
      panel.classList.toggle('tv-silent',video.muted);
      label(mute,video.muted?'Ovozni yoqish':'Ovozni o‘chirish',video.muted?'volume-x':'volume-2');
    }
    function error() {
      if (closed) return;
      stopRecording?.(); failed = true; reveal(); message('Efirga ulanilmadi. Qayta ulaning yoki boshqa kanalni tanlang.'); refresh();
    }
    async function start() {
      stopRecording?.();
      const id = ++revision;lastNative=-Infinity;auto.stop();
      useTrack(null);
      engine?.destroy(); engine = null;sourceRecorder=null;
      video.pause(); video.removeAttribute('src'); video.load();
      failed = false; message('Efirga ulanmoqda…'); refresh();
      const url = select.value;
      const begin = () => video.play().catch(e => {
        if (revision !== id || e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') message('Efirni boshlash uchun «Ijro etish»ni bosing.');
        else error();
      });
      try {
        if (video.canPlayType('application/vnd.apple.mpegurl') && !window.MediaSource) {
          video.src=url; begin(); return;
        }
        const Hls = await loadHls();
        if (revision !== id) return;
        if (!Hls.isSupported()) {
          if (!video.canPlayType('application/vnd.apple.mpegurl')) { error(); return; }
          video.src=url; begin(); return;
        }
        engine = new Hls({maxBufferLength:20,capLevelToPlayerSize:false});
        if(app)sourceRecorder=tvSourceRecorder(engine,video);
        engine.on(Hls.Events.ERROR,(_,data) => { if (id === revision && data.fatal) error(); });
        engine.on(Hls.Events.SUBTITLE_TRACKS_UPDATED,selectHlsTrack);
        engine.on(Hls.Events.MANIFEST_PARSED,() => { if (id === revision) { selectHlsTrack(); begin(); } });
        engine.loadSource(url); engine.attachMedia(video);
      } catch { if (revision === id) error(); }
    }
    for (const [label,entries] of [['Nemis telekanallari',channels],['Rakuten TV',rakutenChannels]]) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const [name,url] of entries) group.append(new Option(name,url));
      select.append(group);
    }
    select.value = Array.from(select.options).find(option => option.text === prefs.channel).value;
    select.onchange = () => { remember(); start(); };
    play.onclick = () => failed ? start() : video.paused ? video.play().catch(error) : app ? jump(engine?.liveSyncPosition ?? Number(seek.max)) : video.pause();
    const seek=get('#tv-seek'), back=get('#tv-back'), forward=get('#tv-forward'), rate=get('#tv-rate');
    rate.value='1';
    rate.onchange=()=>{video.playbackRate=Number(rate.value);};
    const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
    function updateTimeline(){
      const ranges=video.seekable, last=ranges.length-1;
      const end=last<0?0:ranges.end(last), start=last<0?0:ranges.start(last);
      const behind=Math.max(0,end-video.currentTime);
      seek.disabled=end-start<1 || (app && !!stopRecording);
      play.disabled=app && !!stopRecording && !failed && !video.paused;
      seek.min=start;seek.max=end;seek.value=video.currentTime;
      back.disabled=seek.disabled || video.currentTime-start<1;
      forward.disabled=seek.disabled || behind<1;
      get('#tv-now').textContent=behind>3?'−'+clock(behind):'0:00';
      get('#tv-end').textContent='Jonli';
      seek.style.setProperty('--filled',(end>start?Math.max(0,Math.min(100,100*(video.currentTime-start)/(end-start))):0)+'%');
    }
    function jump(t){if(!seek.disabled)video.currentTime=Math.max(Number(seek.min),Math.min(Number(seek.max),t));}
    seek.oninput=()=>jump(Number(seek.value));
    back.onclick=()=>jump(video.currentTime-10);forward.onclick=()=>jump(video.currentTime+10);
    for(const event of ['timeupdate','progress','loadedmetadata','emptied','durationchange'])
      video.addEventListener(event,updateTimeline,{signal:listeners.signal});
    updateTimeline();
    video.onclick = () => (app ? mute : play).click();
    video.onplaying = () => { message(''); refresh(); };
    video.onpause = ()=>{
      auto.stop();
      if(app && stopRecording && !failed && !closed && !video.ended && video.readyState>=2){
        video.play().catch(()=>message('Efir uzildi. Jonli efirga qayting.'));
      }else if(!app)stopRecording?.();
      updateTimeline();refresh();
    };
    video.onended=()=>stopRecording?.();
    video.onwaiting = () => { if (!failed) message('Efir yuklanmoqda…'); };
    video.onerror = error;
    mute.onclick = () => { video.muted = !video.muted; remember(); };
    volume.oninput = () => { video.volume = Number(volume.value); video.muted = video.volume === 0; remember(); };
    video.onvolumechange = refresh;
    const mobileView = mobileFullscreen(panel,listeners.signal,false);
    const desk=get('.movie-desk'), opts={signal:listeners.signal};
    const bar=get('.movie-transport'), more=document.createElement('button'), extras=document.createElement('div');
    more.type='button';more.className='tv-more';more.innerHTML='<i data-lucide="sliders-horizontal"></i>';
    more.setAttribute('aria-label','Qo‘shimcha boshqaruvlar');more.title='Qo‘shimcha boshqaruvlar';
    more.setAttribute('aria-controls','tv-extra-controls');more.setAttribute('aria-expanded','false');
    extras.id='tv-extra-controls';extras.hidden=true;
    bar.insertBefore(more,full);bar.after(extras);
    const captionStyle=get('[data-tv-captions]'), styleControl=document.createElement('label');
    styleControl.className='tv-caption-style';styleControl.title='Subtitr ko‘rinishi';
    styleControl.innerHTML='<i data-lucide="type" aria-hidden="true"></i>';
    captionStyle.before(styleControl);styleControl.append(captionStyle);
    const primary=[back,play,forward,record,volume,mute,more,full];
    const secondary=[rate.parentElement,cc,styleControl];
    const originalPositions=[...primary,...secondary].map(control=>{
      const marker=document.createComment('');control.before(marker);return {control,marker};
    });
    const narrow=matchMedia('(max-width:600px), (pointer:coarse) and (max-height:550px)');
    function closeExtras(){extras.hidden=true;more.setAttribute('aria-expanded','false');}
    function layoutControls(){
      closeExtras();more.hidden=!narrow.matches;
      if(narrow.matches){bar.append(...primary);extras.append(...secondary);}
      else for(const {control,marker} of originalPositions)marker.after(control);
      panel.classList.toggle('tv-compact',narrow.matches);
    }
    more.onclick=()=>{extras.hidden=!extras.hidden;more.setAttribute('aria-expanded',String(!extras.hidden));reveal();};
    document.addEventListener('pointerdown',e=>{
      if(!extras.hidden && !extras.contains(e.target) && !more.contains(e.target))closeExtras();
    },opts);
    desk.addEventListener('keydown',e=>{
      if(e.key==='Escape' && !extras.hidden){e.preventDefault();e.stopPropagation();closeExtras();more.focus();}
    },opts);
    if (window.phonePlayer) {
      window.phonePlayer(panel,'tv',listeners.signal,reveal);
    } else {
      narrow.addEventListener('change',layoutControls,opts);layoutControls();
    }
    let idleTimer,playing=false,held=false,wakeTap=false,keyboard=false;
    let longPress;
    function cancelLongPress() {
      clearTimeout(longPress?.timer);
      longPress = null;
    }
    for (const event of ['loadeddata','emptied','ended'])
      video.addEventListener(event,syncPauseIndicator,opts);
    function reveal(){
      clearTimeout(idleTimer);
      panel.classList.remove('movie-idle');
      if (!panel.matches(":fullscreen,.movie-expanded") || !playing || failed) return;
      idleTimer=setTimeout(()=>{
        if (!panel.matches(":fullscreen,.movie-expanded") || !extras.hidden || panel.querySelector('dialog[open]') || held || channelsPanel.matches(':popover-open') || !menu.hidden || (CSS.supports('selector(select:open)') && desk.querySelector('select:open')) || (keyboard && desk.contains(document.activeElement))) return;
        panel.classList.add('movie-idle');
      },2400);
    }
    const deskSize=new ResizeObserver(()=>panel.style.setProperty('--tv-desk-height',desk.offsetHeight+'px'));
    deskSize.observe(desk);
    listeners.signal.addEventListener('abort',()=>{clearTimeout(idleTimer);cancelLongPress();deskSize.disconnect();},{once:true});
    video.addEventListener('playing',()=>{playing=true;reveal();},opts);
    for(const type of ['pause','ended','emptied','waiting','error'])
      video.addEventListener(type,()=>{playing=false;reveal();},opts);
    panel.addEventListener('pointermove',e=>{
      if (longPress?.id === e.pointerId && Math.hypot(e.clientX-longPress.x,e.clientY-longPress.y)>10)
        cancelLongPress();
      reveal();
    },opts);
    panel.addEventListener('pointerdown',e=>{
      keyboard=false;held=desk.contains(e.target);
      // Snapshot before reveal() clears movie-idle. A mini player has no desk to wake.
      wakeTap=!!e.target.closest('.movie-stage') &&
        (channelsPanel.matches(':popover-open') || panel.matches('.movie-idle:not(.tv-mini)'));
      cancelLongPress();
      if (expanded() && menu.hidden && e.isPrimary && e.button===0 &&
          (e.pointerType==='touch' || e.pointerType==='pen') && e.target.closest('.movie-stage')) {
        // Suppress compatibility mousedown, which can move focus after the menu opens.
        e.preventDefault();
        const {clientX:x,clientY:y,pointerId:id}=e;
        longPress={id,x,y,timer:setTimeout(()=>{
          cancelLongPress();
          wakeTap=true;
          openContext(x,y);
        },500)};
      }
      reveal();
    },{...opts,capture:true});
    for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
      if (longPress?.id===e.pointerId) cancelLongPress();
      if(held){held=false;reveal();}
    },opts);
    panel.addEventListener('click',e=>{if(wakeTap && e.detail>0){wakeTap=false;e.preventDefault();e.stopImmediatePropagation();}},{...opts,capture:true});
    panel.addEventListener('keydown',()=>{keyboard=true;reveal();},opts);
    panel.addEventListener('focusin',e=>{keyboard=e.target.matches(':focus-visible');reveal();},opts);
    for(const type of ['focusout','change','input'])desk.addEventListener(type,reveal,opts);
    // Keep the menu inside the fullscreen surface (also the rotated touch view).
    const menu=document.createElement('div'),view=get('.media-full-view');
    menu.className='tv-context';menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label','Efir boshqaruvi');
    menu.innerHTML=`<strong>Jonli efir</strong>
      <button type="button" data-command="play"></button>
      <button type="button" data-command="record"></button>
      <button type="button" data-command="cc"></button>
      <button type="button" data-channel-menu aria-haspopup="dialog" aria-controls="tv-channels-panel">Telekanallar</button>`;
    const backdrop=document.createElement('div');
    backdrop.className='tv-context-backdrop';
    backdrop.hidden=true;
    backdrop.setAttribute('aria-hidden','true');
    backdrop.addEventListener('pointerdown',e=>e.preventDefault(),opts);
    backdrop.addEventListener('click',()=>closeContext(true),opts);
    view.append(backdrop,menu);
    const controls={play:app?mute:play,record,cc}, channelButton=get('[data-tv-channels]'), picker=menu.querySelector('[data-channel-menu]');
    const channelsPanel=document.createElement('section');
    channelsPanel.id='tv-channels-panel'; channelsPanel.popover='manual';
    channelsPanel.setAttribute('role','dialog'); channelsPanel.setAttribute('aria-label','Telekanallar');
    channelsPanel.innerHTML=`<div class="tv-channel-list"></div><div class="tv-preview" popover="manual">
      <div class="tv-preview-screen"><video muted playsinline aria-label="Kanal prevyusi"></video>
      <span role="status"></span></div><strong></strong></div>`;
    view.append(channelsPanel);
    const channelList=channelsPanel.querySelector('.tv-channel-list'), preview=channelsPanel.querySelector('video');
    const previewName=channelsPanel.querySelector('strong'), previewStatus=channelsPanel.querySelector('[role=status]');
    const bubble=channelsPanel.querySelector('.tv-preview');
    let previewAnchor, openingChannels=false;
    function placePreview(){
      if(!previewAnchor || !bubble.matches(':popover-open'))return;
      const row=previewAnchor.getBoundingClientRect(), menuRect=channelsPanel.getBoundingClientRect();
      if(row.bottom<=menuRect.top || row.top>=menuRect.bottom || row.right<=menuRect.left || row.left>=menuRect.right){
        clearPreview();return;
      }
      const {width,height}=bubble.getBoundingClientRect(), gap=8;
      const rotated=panel.classList.contains('mobile-full') && matchMedia('(orientation:portrait)').matches;
      let x=row.left+(row.width-width)/2, y=row.top+(row.height-height)/2;
      if(!rotated && menuRect.right+gap+width<=innerWidth-gap)x=menuRect.right+gap;
      else if(!rotated && menuRect.left>=width+gap*2)x=menuRect.left-width-gap;
      else if(innerHeight-menuRect.bottom>=height+gap*2 || innerHeight-menuRect.bottom>menuRect.top)y=menuRect.bottom+gap;
      else y=menuRect.top-height-gap;
      bubble.style.left=(Math.max(gap,Math.min(x,innerWidth-width-gap))+width/2)+'px';
      bubble.style.top=(Math.max(gap,Math.min(y,innerHeight-height-gap))+height/2)+'px';
    }
    let previewHls, previewTimer, previewVersion=0, previewUrl='';
    function clearPreview(){
      previewAnchor?.removeAttribute('data-previewing');
      previewAnchor=null;
      if(bubble.matches(':popover-open'))bubble.hidePopover();
      clearTimeout(previewTimer);previewVersion++;previewUrl='';
      preview.onplaying=preview.onerror=null;
      previewHls?.destroy();previewHls=null;
      preview.pause();preview.removeAttribute('src');preview.load();
    }
    function previewChannel(button,delay=300){
      if(!channelsPanel.matches(':popover-open') || openingChannels)return;
      if(previewUrl===button.value){placePreview();return;}
      clearPreview();
      const version=previewVersion, url=button.value;
      previewUrl=url;previewName.textContent=button.textContent;
      previewStatus.textContent='Efir yuklanmoqda…';
      previewAnchor=button;button.dataset.previewing='';bubble.showPopover();placePreview();
      const unavailable=()=>{if(version===previewVersion)previewStatus.textContent='Prevyu hozir mavjud emas';};
      preview.onplaying=()=>{if(version===previewVersion)previewStatus.textContent='';};
      preview.onerror=unavailable;
      previewTimer=setTimeout(async()=>{
        try{
          if(!window.MediaSource && preview.canPlayType('application/vnd.apple.mpegurl')){
            preview.src=url;await preview.play();return;
          }
          const Hls=await loadHls();
          if(version!==previewVersion)return;
          if(!Hls.isSupported()){
            if(preview.canPlayType('application/vnd.apple.mpegurl')){preview.src=url;await preview.play();}
            else unavailable();
            return;
          }
          previewHls=new Hls({startLevel:0,capLevelToPlayerSize:true,maxBufferLength:5});
          previewHls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal)unavailable();});
          previewHls.on(Hls.Events.MANIFEST_PARSED,()=>{if(version===previewVersion)preview.play().catch(unavailable);});
          previewHls.loadSource(url);previewHls.attachMedia(preview);
        }catch{unavailable();}
      },delay);
    }
    function syncChannels(){
      channelButton.textContent=select.selectedOptions[0].text+' ▾';
      channelButton.setAttribute('aria-label','Telekanal tanlash · '+select.selectedOptions[0].text);
      for(const button of channelList.querySelectorAll('button'))
        button.setAttribute('aria-pressed',String(button.value===select.value));
    }
    let touchPress, consumedTouch;
    function cancelTouchPress(){
      touchPress?.button.removeAttribute('data-holding');
      clearTimeout(touchPress?.timer);
      touchPress=null;
    }
    channelList.addEventListener('pointerdown',event=>{
      cancelTouchPress();consumedTouch=null;
      const button=event.target.closest('button');
      if(!button || event.pointerType==='mouse' || !event.isPrimary || event.button!==0)return;
      event.preventDefault();
      button.dataset.holding='';
      touchPress={button,id:event.pointerId,x:event.clientX,y:event.clientY,timer:setTimeout(()=>{
        consumedTouch=button;
        button.removeAttribute('data-holding');
        previewChannel(button,0);
      },400)};
    },opts);
    channelList.addEventListener('pointermove',event=>{
      if(touchPress?.id===event.pointerId && Math.hypot(event.clientX-touchPress.x,event.clientY-touchPress.y)>9){
        consumedTouch=touchPress.button;cancelTouchPress();
      }
    },opts);
    for(const type of ['pointerup','pointercancel'])window.addEventListener(type,cancelTouchPress,opts);
    channelList.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();},opts);
    channelList.addEventListener('click',event=>{
      if(consumedTouch && (event.detail || event.pointerType==='touch' || event.pointerType==='pen')){
        event.preventDefault();event.stopImmediatePropagation();consumedTouch=null;
      }
    },{...opts,capture:true});
    for(const group of select.children){
      const heading=document.createElement('h3');heading.textContent=group.label;channelList.append(heading);
      for(const option of group.children){
        const button=document.createElement('button');button.type='button';button.value=option.value;button.textContent=option.text;
        button.onpointerenter=e=>{if(e.pointerType!=='touch')previewChannel(button);};
        button.onpointerleave=e=>{if(e.pointerType==='mouse' && previewAnchor===button)clearPreview();};
        button.onfocus=()=>previewChannel(button);
        button.onclick=()=>{
          channelsPanel.hidePopover();
          if(option.value!==select.value){select.value=option.value;select.dispatchEvent(new Event('change'));}
          channelButton.focus({preventScroll:true});
        };
        channelList.append(button);
      }
    }
    select.addEventListener('change',syncChannels,opts);
    syncChannels();
    function openChannels(){
      if(channelsPanel.matches(':popover-open')){channelsPanel.hidePopover();return;}
      closeContext();reveal();
      const rect=channelButton.getBoundingClientRect();
      channelsPanel.showPopover();
      const width=channelsPanel.offsetWidth,height=channelsPanel.offsetHeight;
      channelsPanel.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left))+'px';
      channelsPanel.style.top=Math.max(8,Math.min(innerHeight-height-8,rect.top>=height+8?rect.top-height-6:rect.bottom+6))+'px';
      const active=channelList.querySelector('[aria-pressed=true]');
      openingChannels=true;
      active.focus({preventScroll:true});active.scrollIntoView({block:'nearest'});
      openingChannels=false;
    }
    channelList.addEventListener('scroll',()=>{
      if(touchPress){consumedTouch=touchPress.button;cancelTouchPress();}
      placePreview();
    },opts);
    channelButton.onclick=picker.onclick=openChannels;
    document.addEventListener('pointerdown',e=>{
      if(channelsPanel.matches(':popover-open') && !channelsPanel.contains(e.target) && !channelButton.contains(e.target))
        channelsPanel.hidePopover();
    },opts);
    channelsPanel.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();channelsPanel.hidePopover();channelButton.focus({preventScroll:true});}
    },opts);
    channelsPanel.addEventListener('focusout',e=>{
      if(e.relatedTarget && e.relatedTarget!==channelButton && !channelsPanel.contains(e.relatedTarget))channelsPanel.hidePopover();
    },opts);
    channelsPanel.addEventListener('toggle',()=>{
      const open=channelsPanel.matches(':popover-open');
      channelButton.setAttribute('aria-expanded',String(open));
      if(!open){cancelTouchPress();consumedTouch=null;clearPreview();reveal();}
    },opts);
    channelList.onkeydown=e=>{
      if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      e.preventDefault();
      const buttons=[...channelList.querySelectorAll('button')], i=buttons.indexOf(document.activeElement);
      buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus();
    };
    window.addEventListener('resize',()=>{if(channelsPanel.matches(':popover-open'))channelsPanel.hidePopover();},opts);
    listeners.signal.addEventListener('abort',()=>{cancelTouchPress();channelsPanel.hidePopover();clearPreview();},{once:true});
    const expanded=()=>document.fullscreenElement===panel || panel.classList.contains('movie-expanded');
    function syncMenu(){
      if(menu.hidden)return;
      for(const b of menu.querySelectorAll('[data-command]')){
        const k=b.dataset.command,source=controls[k],on=source.getAttribute('aria-pressed')==='true';
        b.textContent=k==='play'?(app?mute.title:failed?'↻  Qayta ulanish':video.paused?'▶  Davom ettirish':'Ⅱ  Efirni to‘xtatish'):
          k==='record'?'●  '+record.textContent:on?'CC  Subtitrni o‘chirish':'CC  Subtitrni yoqish';
        b.disabled=source.disabled;
        if(k!=='play')b.setAttribute('aria-pressed',String(on));
      }
      picker.textContent='Telekanal · '+select.selectedOptions[0].text;
    }
    const observer=new MutationObserver(syncMenu);
    for(const control of Object.values(controls))observer.observe(control,{attributes:true,childList:true});
    listeners.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    function closeContext(focus=false){
      if(menu.hidden)return;
      backdrop.hidden=menu.hidden=true;reveal();
      if(focus){panel.tabIndex=-1;panel.focus({preventScroll:true});}
    }
    function openContext(clientX,clientY){
      if(channelsPanel.matches(':popover-open'))channelsPanel.hidePopover();
      if(!expanded())return;
      backdrop.hidden=menu.hidden=false;reveal();syncMenu();
      const r=panel.getBoundingClientRect(),rotated=panel.classList.contains('mobile-full') && matchMedia('(orientation:portrait)').matches;
      const w=rotated?r.height:r.width,h=rotated?r.width:r.height;
      const x=rotated?clientY-r.top:clientX-r.left,y=rotated?r.right-clientX:clientY-r.top;
      menu.style.left=Math.max(6,Math.min(x,w-menu.offsetWidth-6))+'px';
      menu.style.top=Math.max(6,Math.min(y,h-menu.offsetHeight-6))+'px';
      menu.querySelector('button:enabled').focus({preventScroll:true});
      window.requestInterfaceCue?.('open');
    }
    panel.addEventListener('contextmenu',e=>{
      if(!expanded())return;
      e.preventDefault();e.stopPropagation();
      if (longPress || e.pointerType==='touch' || e.pointerType==='pen') {
        wakeTap=true;
        cancelLongPress();
        if(!menu.hidden)return;
      }
      openContext(e.clientX,e.clientY);
    },opts);
    menu.addEventListener('click',e=>{
      const key=e.target.closest('[data-command]')?.dataset.command;
      if(!key)return;
      closeContext(true);controls[key].click();
    },opts);
    menu.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();closeContext(true);}
      else if(['ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();const items=[...menu.querySelectorAll('button:enabled,select')],i=items.indexOf(document.activeElement);
        items[(i+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
      }
    },opts);
    menu.addEventListener('focusout',e=>{if(e.relatedTarget && !menu.contains(e.relatedTarget))closeContext();},opts);
    window.addEventListener('resize',()=>{cancelLongPress();closeContext();},opts);
    function fullscreenLabel() {
      mobileView.sync();reveal();
      const expanded = document.fullscreenElement === panel || panel.classList.contains('movie-expanded');
      if(!expanded){cancelLongPress();closeContext();}
      label(full,expanded?'To‘liq ekrandan chiqish':'To‘liq ekran',expanded?'minimize':'maximize');
    }
    full.onclick = async () => {
      if (panel.classList.contains('movie-expanded')) panel.classList.remove('movie-expanded');
      else if (window.androidImmersive) panel.classList.add('movie-expanded');
      else if (document.fullscreenElement === panel) await document.exitFullscreen();
      else {
        try { await panel.requestFullscreen(); }
        catch { if (!closed) panel.classList.add('movie-expanded'); }
      }
      if (!closed) fullscreenLabel();
    };
    panel.onfullscreenchange = fullscreenLabel;
    for(const name of ['play','mute','cc','full'])get('#tv-'+name).setAttribute('data-tv-'+name,'');
    panel.addEventListener('keydown',e=>{
      if(e.altKey || e.ctrlKey || e.metaKey || e.target.closest('button,select,input') || !menu.hidden || channelsPanel.matches(':popover-open'))return;
      const action={' ':app?mute:play,k:app?mute:play,m:mute,c:cc,f:full,ArrowLeft:back,ArrowRight:forward}[e.key.length===1?e.key.toLowerCase():e.key];
      if(action){e.preventDefault();e.stopPropagation();action.click();}
    },opts);
    if(app){
      const strip=document.createElement('div');
      strip.className='tv-mini-tools';
      strip.innerHTML='<button aria-label="Oynani surish"><i data-lucide="grip-horizontal"></i></button><button aria-label="Yozishni tugatish"><i data-lucide="square"></i></button><button aria-label="TVga qaytish"><i data-lucide="maximize-2"></i></button>';
      const [grip,stop,restore]=strip.children;
      stop.onclick=()=>record.click();
      restore.onclick=()=>{
        if(!document.querySelector('#movie-view'))window.androidNavigate('movie');
        else document.querySelector('[data-media="tv"][aria-pressed="false"]')?.click();
      };
      grip.onpointerdown=e=>{
        const box=panel.getBoundingClientRect(),dx=e.clientX-box.x,dy=e.clientY-box.y;
        grip.setPointerCapture(e.pointerId);
        grip.onpointermove=p=>{
          panel.style.setProperty('--mini-x',(p.clientX-dx)+'px');
          panel.style.setProperty('--mini-y',(p.clientY-dy)+'px');
        };
        grip.onlostpointercapture=()=>grip.onpointermove=null;
      };
      panel.append(strip);
    }
    window.lucide?.createIcons({root:panel});
    start();
    function leave(){
      if(!app || !stopRecording){destroy();return;}
      if(expanded())full.click();
      if(channelsPanel.matches(':popover-open'))channelsPanel.hidePopover();
      closeContext();
      floating={panel,leave};
      panel.classList.add('tv-mini');
      move(panel,document.body);
    }
    return leave;
    function destroy(){
      closed = true; stopRecording?.(); revision++; listeners.abort(); useTrack(null);
      video.onplaying = video.onpause = video.onerror = video.onwaiting = null;
      engine?.destroy(); video.pause(); video.removeAttribute('src'); video.load();
    };
  }
  return {mount,settings,isFloating:()=>!!floating};
})();
