// Keep the same compressed MP4 samples that Hls.js supplies to MediaSource.
// The short cache includes the GOP currently on screen and the buffered lookahead.
function tvSourceRecorder(engine,video) {
  const init=new Map(), cache=new Map();
  let pump;
  engine.on(Hls.Events.BUFFER_APPENDING,(_, {type,data,frag})=>{
    if(!frag || !['audio','video','audiovideo'].includes(type))return;
    const tag=String.fromCharCode(...data.subarray(4,8));
    if(tag==='ftyp' || tag==='moov'){init.set(type,new Blob([data]));return;}
    if(!init.has(type) || !['moof','styp','sidx','emsg','prft','free'].includes(tag))return;
    const range=frag.elementaryStreams?.[type];
    const start=range?.startPTS ?? frag.start, end=range?.endPTS ?? start+frag.duration;
    const key=[type,frag.cc,frag.sn].join('/');
    cache.set(key,{key,type,start,end,blob:new Blob([init.get(type),data])});
    pump?.();
    for(const [id,item] of cache){
      if(item.end<video.currentTime-8 || cache.size>96)cache.delete(id);
    }
  });
  return (captions,channel,finished)=>{
    if(video.paused || video.readyState<2)throw Error('Avval jonli efirni kuting.');
    const now=video.currentTime;
    const picture=[...cache.values()].find(f=>f.type!=='audio' && f.start<=now+.08 && f.end>now);
    const audio=[...cache.values()].some(f=>f.type!=='video' && f.start<=now+.12 && f.end>now-.12);
    if(!picture || !audio)throw Error('Efir qismlari hali tayyor emas. Jonli efirga qaytib, yana urinib ko‘ring.');
    const recordedAt=tvRecordingStamp();
    const start=picture.start, session=crypto.randomUUID().replaceAll('-','');
    const endpoint=window.androidBase+'/api/tv-recordings/'+session+'/';
    const saved=new Set();
    let chain=Promise.resolve(),index=0,done=false,failure=false,clock=Math.max(now,start);
    let previous='',since=clock,cues=[],last=clock;
    function sample(text){
      if(previous===text)return;
      const ms=t=>Math.max(0,Math.round((t-start)*1000));
      if(previous && ms(clock)>ms(since))cues.push([ms(since),ms(clock),previous]);
      previous=text;since=clock;
    }
    async function post(name,options={}){
      for(let attempt=0;attempt<3;attempt++){
        try{if((await fetch(endpoint+name,{method:'POST',...options})).ok)return;}catch{}
        await new Promise(r=>setTimeout(r,300));
      }
      throw Error();
    }
    function checkpoint(final=false){
      clock=Math.max(clock,video.currentTime);
      sample(final?'':captions().trim());
      const parts=[...cache.values()].filter(f=>!saved.has(f.key) && f.end>start && f.start<=clock+.12);
      if(!final && !parts.length && clock-last<6)return;
      last=clock;
      parts.forEach(f=>saved.add(f.key));
      const segments=parts.map(({type,start,end,blob})=>({type,start,end,size:blob.size}));
      const meta=new Blob([JSON.stringify({channel,recordedAt,ext:'hls',start,clock,final,cues,segments})]);
      cues=[];
      const body=new Blob([meta,...parts.map(f=>f.blob),new Uint8Array(1)]);
      const part=index++;
      chain=chain.then(async()=>{
        if(failure)return;
        try{await post(part,{headers:{'X-TV-Metadata':String(meta.size)},body});}
        catch{failure=true;if(!done)stop();}
      });
    }
    const tick=()=>checkpoint();
    pump=tick;
    const timer=setInterval(tick,150);
    video.addEventListener('timeupdate',tick);
    window.addEventListener('pagehide',stop);
    async function stop(){
      if(done)return;
      done=true;pump=null;clearInterval(timer);
      video.removeEventListener('timeupdate',tick);
      window.removeEventListener('pagehide',stop);
      checkpoint(true);
      await chain;
      try{await post('finish');}catch{failure=true;}
      const message=failure?'Yozuv to‘liq saqlanmadi. Telefonda bo‘sh joyni tekshiring.':'Yozuv telefonda saqlandi. Wi-Fi orqali Movie’ga yuboriladi.';
      showToast(message,failure?'error':'success');
      finished(failure?message:'');
    }
    tick();
    return stop;
  };
}
