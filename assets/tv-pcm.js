class TVAudioFrames extends AudioWorkletProcessor {
  constructor(){
    super();
    this.samples=new Int16Array(48000);
    this.count=0;
    this.phase=0;
  }
  process(inputs){
    const channels=inputs[0];
    if(!channels?.length)return true;
    for(let i=0;i<channels[0].length;i++){
      this.phase+=16000;
      if(this.phase<sampleRate)continue;
      this.phase-=sampleRate;
      let sum=0;
      for(const channel of channels)sum+=channel[i];
      this.samples[this.count++]=Math.round(32767*Math.max(-1,Math.min(1,sum/channels.length)));
      if(this.count===this.samples.length){
        this.port.postMessage(this.samples.buffer,[this.samples.buffer]);
        this.samples=new Int16Array(48000);this.count=0;
      }
    }
    return true;
  }
}
registerProcessor('tv-audio-frames',TVAudioFrames);
