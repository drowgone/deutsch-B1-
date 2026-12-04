(() => {
  const send=(action,data={})=>prompt('deutsch-android',JSON.stringify({action,...data}));
  let serial=0, current;
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {
    constructor(text){this.text=text;}
  }});
  Object.defineProperty(window,'speechSynthesis',{value:{
    getVoices:()=>[],
    speak(utter){current=utter;send('speak',{id:++serial,text:utter.text,rate:utter.rate});},
    cancel(){current=null;send('stop');}
  }});
  window.androidSpeech=(id,event,charIndex)=>{
    if(id===serial)current?.['on'+event]?.({name:'word',charIndex});
  };
  window.androidNavigate=tab=>document.querySelector('#platform-header [data-nav="'+tab+'"]')?.click();
  window.androidBack=()=>{
    const floating=document.querySelector(':popover-open');
    if(floating){document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}
    const menu=document.querySelector('.tv-context:not([hidden]),.movie-context:not([hidden])');
    if(menu){menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}
    const dialog=document.querySelector('dialog[open]');
    if(dialog){dialog.requestClose?.();return true;}
    const full=document.fullscreenElement || document.querySelector('.movie-expanded');
    if(full){full.querySelector('#movie-full,#tv-full')?.click();return true;}
    const mode=document.querySelector('[data-media][aria-pressed=true]');
    if(mode){mode.click();return true;}
    if(document.querySelector('#app-root').dataset.motionView==='movie'){androidNavigate('practice');return true;}
    return false;
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const root=document.querySelector('#app-root');
    function sync(){
      const tab=root.dataset.motionView;
      if(!tab)return;
      localStorage.setItem('android-tab',tab);
      send('view',{tab,dark:document.documentElement.classList.contains('dark')});
    }
    new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-motion-view']});
    new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['class']});
    sync();
  });
})();
