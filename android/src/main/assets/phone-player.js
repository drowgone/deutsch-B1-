// Move the existing controls so recording, playback and saved preferences
// continue to use one set of handlers in normal and fullscreen modes.
window.phonePlayer = (panel,kind,signal,reveal,jump) => {
  const tv=kind==='tv';
  const get=s=>panel.querySelector(s);
  const control=name=>get('#'+kind+'-'+name);
  const bar=get('.movie-transport');
  function button(name,icon){
    const el=document.createElement('button');
    el.type='button';
    el.title=name;
    el.setAttribute('aria-label',name);
    el.innerHTML='<i data-lucide="'+icon+'" aria-hidden="true"></i>';
    return el;
  }
  panel.classList.add('phone-player');
  const settings=button('Subtitr sozlamalari','sliders-horizontal');
  settings.className='phone-player-settings';
  const sheet=document.createElement('dialog');
  sheet.className='player-sheet';
  sheet.id=kind+'-preferences';
  sheet.setAttribute('aria-label',settings.title);
  sheet.innerHTML='<header><strong>Subtitr sozlamalari</strong></header>';
  const close=button('Yopish','x');
  close.autofocus=true;
  sheet.firstElementChild.append(close);
  close.onclick=()=>sheet.close();
  settings.setAttribute('aria-controls',sheet.id);
  settings.setAttribute('aria-haspopup','dialog');
  settings.onclick=()=>sheet.showModal();
  function modal(dialog){
    dialog.addEventListener('keydown',e=>e.stopPropagation());
    dialog.onclick=e=>{
      const b=dialog.getBoundingClientRect();
      if(e.target===dialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))dialog.close();
    };
    dialog.onclose=()=>{if(!signal.aborted)reveal();};
    signal.addEventListener('abort',()=>{if(dialog.open)dialog.close();},{once:true});
  }
  modal(sheet);

  // Keep the original mute button for the TV stage and keyboard shortcuts.
  const speaker=button('Ovoz balandligi · bosib ushlab ovozni o‘chiring yoki yoqing','volume-2');
  speaker.className='player-speaker';
  speaker.setAttribute('aria-haspopup','dialog');
  const audio=document.createElement('dialog');
  audio.className='player-volume';
  audio.id=kind+'-audio';
  speaker.setAttribute('aria-controls',audio.id);
  audio.setAttribute('aria-label','Ovoz balandligi');
  modal(audio);
  const mute=control('mute'), volume=control('volume'), video=get('video');
  const percent=document.createElement('output');
  volume.step='0.01';
  audio.append(mute,volume,percent);
  let lastVolume=video.volume || 0.5, silent;
  function syncVolume(){
    if(video.volume>0)lastVolume=video.volume;
    const muted=video.muted||!video.volume;
    volume.value=muted?0:video.volume;
    percent.value=Math.round(Number(volume.value)*100)+'%';
    volume.setAttribute('aria-valuetext',percent.value);
    if(silent===muted)return;
    silent=muted;
    speaker.innerHTML='<i data-lucide="'+(muted?'volume-x':'volume-2')+'" aria-hidden="true"></i>';
    window.lucide?.createIcons({root:speaker});
  }
  mute.addEventListener('click',()=>{
    if(!video.volume){video.muted=true;video.volume=lastVolume;}
  },{signal,capture:true});
  video.addEventListener('volumechange',syncVolume,{signal});
  syncVolume();
  let timer, held=false;
  const cancel=()=>clearTimeout(timer);
  speaker.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    held=false;
    cancel();
    timer=setTimeout(()=>{held=true;mute.click();},450);
  };
  speaker.onpointerup=speaker.onpointercancel=speaker.onpointerleave=cancel;
  speaker.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();};
  signal.addEventListener('abort',cancel,{once:true});
  speaker.onclick=e=>{
    if(held&&e.detail){held=false;return;}
    syncVolume();
    audio.showModal();
    const b=speaker.getBoundingClientRect();
    audio.style.left=Math.max(8,Math.min(b.left,innerWidth-audio.offsetWidth-8))+'px';
    const h=audio.offsetHeight;
    audio.style.top=Math.max(8,Math.min(b.top>h+12?b.top-h-6:b.bottom+6,innerHeight-h-8))+'px';
  };
  window.addEventListener('resize',()=>{if(audio.open)audio.close();},{signal});
  let updateCues;
  const feature=tv?get('[data-tv-record]'):control('repeat');
  if(tv){
    const style=document.createElement('label');
    style.append('Subtitr ko‘rinishi',get('[data-tv-captions]'));
    sheet.append(style);
    const help=document.createElement('p');
    help.textContent='Markaziy tugma jonli efirga qaytaradi. Ovozni o‘chirsangiz ham efir ovozi yozib olinadi.';
    sheet.append(help);
  }else{
    feature.setAttribute('aria-label','Jumlani takrorlash');
    const subtitles=get('.movie-tools:has(#movie-track)');
    sheet.append(subtitles, get('.movie-caption-mode'), control('mode-hint'));
    const studyClose=button('Dialoglarni yopish','x');
    studyClose.className='phone-study-close';
    studyClose.onclick=()=>control('tools-toggle').click();
    get('.movie-study-head').append(studyClose);
    const open=button('Subtitr trekini tanlash','captions');
    open.onclick=()=>sheet.showModal();
    control('import').before(open);
    const prev=button('Oldingi jumla','skip-back');
    const next=button('Keyingi jumla','skip-forward');
    const ab=control('ab');
    ab.before(prev);
    ab.after(next);
    prev.disabled=next.disabled=true;
    let before=-1, after=-1;
    prev.onclick=()=>jump(before);
    next.onclick=()=>jump(after);
    updateCues=(left,right)=>{
      if(left!==before){before=left;prev.disabled=left<0;}
      if(right!==after){after=right;next.disabled=right<0;}
    };
  }
  const actions=[speaker,control('back'),control('play'),control('forward'),control('full')];
  const options=[control('rate').parentElement,control('cc'),feature,settings];
  if(!tv)options.push(control('tools-toggle'));
  bar.replaceChildren();
  for (const [name,buttons] of [['actions',actions],['options',options]]) {
    const group=document.createElement('div');
    group.className='player-'+name;
    group.append(...buttons);
    bar.append(group);
  }
  panel.append(sheet,audio);
  window.lucide?.createIcons({root:panel});
  return updateCues;
};
