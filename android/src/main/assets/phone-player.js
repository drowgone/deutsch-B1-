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

  const audio=document.createElement('div');
  audio.className='player-volume';
  const mute=control('mute'), volume=control('volume'), video=get('video');
  volume.step='0.01';
  audio.append(mute,volume);
  let lastVolume=video.volume||0.5;
  function syncVolume(){
    if(video.volume>0)lastVolume=video.volume;
    volume.value=video.muted?0:video.volume;
    const level=Math.round(Number(volume.value)*100)+'%';
    volume.setAttribute('aria-valuetext',level);
    volume.style.setProperty('--level',level);
  }
  mute.addEventListener('click',()=>{
    if(!video.volume){video.muted=true;video.volume=lastVolume;}
  },{signal,capture:true});
  video.addEventListener('volumechange',syncVolume,{signal});
  syncVolume();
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
  const actions=[audio,control('back'),control('play'),control('forward'),control('full')];
  const options=[control('rate').parentElement,control('cc'),feature,settings];
  if(!tv)options.push(control('tools-toggle'));
  bar.replaceChildren();
  for (const [name,buttons] of [['actions',actions],['options',options]]) {
    const group=document.createElement('div');
    group.className='player-'+name;
    group.append(...buttons);
    bar.append(group);
  }
  panel.append(sheet);
  window.lucide?.createIcons({root:panel});
  return updateCues;
};
