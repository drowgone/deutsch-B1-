// Keep the video clean and timestamp the broadcast cues on the recording timeline.
function recordTVClip(video, captions, channel, finished) {
  if(!video.videoWidth || video.paused) throw Error('Avval jonli efirni ijro eting.');
  const capture=video.captureStream || video.mozCaptureStream;
  if(!window.MediaRecorder || (!capture && !(video.srcObject instanceof MediaStream)))
    throw Error('Brauzer TV yozuvini qo‘llamaydi. Kompyuterda Chrome orqali sinab ko‘ring.');
  let output,input,ownsInput=false,rec,frame,problem='', chunks=[];
  let started=0,lastText='',since=0;
  const cues=[];
  const lifetime=new AbortController();
  const session=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const endpoint=(window.androidBase||'')+'/api/tv-recordings/'+session+'/';
  let uploads=Promise.resolve(), uploadError=false, sentCues=0, checkpointTime=0;
  function sample(text,at){
    if(text===lastText)return;
    if(lastText && at>since)cues.push([since,at,lastText]);
    since=at;lastText=text;
  }
  function sampleCaptions(){
    sample(captions().trim(),started?Math.round(performance.now()-started):0);
  }
  function cleanup(){
    lifetime.abort();clearInterval(frame);
    output?.getTracks().forEach(t=>t.stop());
    if(ownsInput)input?.getTracks().forEach(t=>t.stop());
  }
  function stop(){if(rec?.state==='recording'){clearInterval(frame);sample('',Math.round(performance.now()-started));rec.stop();}}
  try{
    sampleCaptions();
    ownsInput=!(video.srcObject instanceof MediaStream);
    input=video.srcObject instanceof MediaStream?video.srcObject:capture.call(video);
    const audio=input.getAudioTracks().find(t=>t.readyState==='live');
    if(!audio)throw Error('Efir ovozi hali tayyor emas yoki uni yozib bo‘lmaydi.');
    const picture=input.getVideoTracks().find(t=>t.readyState==='live');
    if(!picture)throw Error('Efir tasviri hali tayyor emas.');
    // Let source frames drive recording; CSS player size must not resize the file.
    output=new MediaStream([picture.clone(),audio.clone()]);
    const {width,height,frameRate}=picture.getSettings();
    const pixels=(width||video.videoWidth)*(height||video.videoHeight);
    const videoBitsPerSecond=Math.round(Math.max(2000000,Math.min(60000000,pixels*(frameRate||50)*.16)));

    const mimeType=['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
    rec=new MediaRecorder(output,{...(mimeType?{mimeType}:{}),videoBitsPerSecond,audioBitsPerSecond:192000});
    rec.ondataavailable=e=>{
      if(!e.data.size)return;
      const index=chunks.length;
      chunks.push(e.data);
      const interval=cues.slice(sentCues).map(([start,end,text])=>[Math.max(start,checkpointTime),end,text])
        .filter(([start,end])=>end>start);
      sentCues=cues.length;
      const end=Math.round(performance.now()-started);
      const cueStart=Math.max(since,checkpointTime);
      if(lastText && end>cueStart)interval.push([cueStart,end,lastText]);
      checkpointTime=end;
      const meta=new Blob([JSON.stringify({channel,ext:(rec.mimeType||e.data.type).includes('mp4')?'mp4':'webm',cues:interval})]);
      const body=new Blob([meta,e.data],{type:'application/octet-stream'});
      uploads=uploads.then(async()=>{
        if(uploadError)return;
        for(let attempt=0;attempt<3;attempt++){
          try{
            const response=await fetch(endpoint+index,{method:'POST',headers:{'X-TV-Metadata':String(meta.size)},body});
            if(response.ok)return;
          }catch{}
          await new Promise(resolve=>setTimeout(resolve,300));
        }
        uploadError=true;problem='Serverga yozish uzildi.';stop();
      });
    };
    rec.onerror=()=>{problem='Yozuv uzildi.';stop();};
    rec.onstop=async()=>{
      cleanup();
      if(!chunks.length){finished('Yozuv fayli hosil bo‘lmadi.');return;}
      sample('',Math.round(performance.now()-started));
      const type=rec.mimeType||chunks[0].type, blob=new Blob(chunks,{type}), ext=type.includes('mp4')?'mp4':'webm';
      chunks=[];
      try{
        await uploads;
        if(uploadError)throw Error();
        const res=await fetch(endpoint+'finish',{method:'POST'});
        if(!res.ok)throw Error();
        window.showToast?.(window.androidBase?'Yozuv telefonda saqlandi. Wi-Fi orqali Movie’ga yuboriladi.':'TV yozuvi Movie kutubxonasiga saqlandi.','success');
      }catch{
        const url=URL.createObjectURL(blob),a=document.createElement('a');
        a.href=url;a.download=channel+' '+new Date().toISOString().replace(/[:.]/g,'-')+'.'+ext;
        a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
        if(cues.length){
          const stamp=n=>new Date(n).toISOString().slice(11,23);
          const vtt='WEBVTT\n\n'+cues.map(([s,e,t])=>stamp(s)+' --> '+stamp(e)+'\n'+t.replaceAll('&','&amp;').replaceAll('<','&lt;')+'\n').join('\n');
          const sub=URL.createObjectURL(new Blob([vtt],{type:'text/vtt'}));
          const link=document.createElement('a');link.href=sub;link.download=a.download.slice(0,-ext.length)+'de.vtt';link.click();setTimeout(()=>URL.revokeObjectURL(sub),60000);
        }
        problem='Loyihaga saqlanmadi. Yuklamalarni tekshiring va ./start.sh orqali oching.';
        window.showToast?.(problem,'warn');
      }
      finished(problem);
    };
    started=performance.now();
    rec.start(1000);
    const opts={signal:lifetime.signal};
    window.addEventListener('pagehide',stop,opts);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();},opts);
    document.addEventListener('freeze',stop,opts);
    for(const track of input.getTracks())track.addEventListener('ended',stop,opts);
    frame=setInterval(()=>{try{if(video.readyState>=2)sampleCaptions();}catch{problem='Efir tasvirini yozib bo‘lmadi.';stop();}},40);
    return stop;
  }catch(err){cleanup();throw err;}
}
