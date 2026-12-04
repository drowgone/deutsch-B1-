// Only the player's audio enters this graph. The worklet's output is silent.
function tvAutoCaptions(video,signal,onText,onError){
  let context, source, stream, node, mediaSource, active=false, generation=0, retryAfter=0, request;
  function stop(){
    active=false;generation++;request?.abort();request=null;
    node?.disconnect();node?.port.close();node=null;
    if(source && source!==mediaSource)source.disconnect();
    if(mediaSource && source===mediaSource){mediaSource.disconnect();mediaSource.connect(context.destination);}
    source=null;
    stream?.getTracks().forEach(t=>t.stop());stream=null;
    onText('');
  }
  async function start(){
    if(active || performance.now()<retryAfter)return;
    active=true;
    const version=++generation;
    try{
      context??=new AudioContext();
      await context.resume();
      await context.audioWorklet.addModule('assets/tv-pcm.js');
      if(version!==generation)return;
      const capture=video.captureStream || video.mozCaptureStream;
      if(capture && !mediaSource){
        stream=capture.call(video);
        if(!stream.getAudioTracks().length)throw Error();
        source=context.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      }else{
        if(!mediaSource){
          mediaSource=context.createMediaElementSource(video);
          mediaSource.connect(context.destination);
        }
        source=mediaSource;
      }
      node=new AudioWorkletNode(context,'tv-audio-frames');
      source.connect(node);node.connect(context.destination);
      node.port.onmessage=async({data})=>{
        if(version!==generation || request)return;
        const current=request=new AbortController();
        try{
          const res=await fetch((window.androidBase||'')+'/api/tv-transcript',{method:'POST',body:data,signal:current.signal});
          if(!res.ok)throw Error();
          const result=await res.json();
          if(version===generation)onText(result.text);
        }catch{if(version===generation){onText('');onError();}}
        finally{if(request===current)request=null;}
      };
    }catch{if(version===generation){stop();retryAfter=performance.now()+5000;onError();}}
  }
  signal.addEventListener('abort',()=>{stop();context?.close().catch(()=>{});},{once:true});
  return {start,stop,get running(){return active;}};
}
