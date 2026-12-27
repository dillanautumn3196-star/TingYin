// Mono 16 kHz. Estimate background from recent quiet windows, then amplify
// only a completed utterance. Playback closes the gate and drops all frames.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.generation = null;
    this.serial = 0;
    this.tick=0;this.windows = [];
    this.noise = 0;
    this.windowCount = 0;
    this.windowMin = Infinity;
    this.resetUtterance();
    this.port.onmessage = ({data}) => {
      if(data?.type==='checkpoint'){this.port.postMessage({type:'checkpoint',generation:this.generation,active:this.active||this.attack>0,seq:data.seq});return}
      if(data?.type==='phraseEnd'){
        // An early result is only a hint about the current stretch of quiet.
        // A word resuming, a new card or muting invalidates that hint.
        if(data.generation===this.generation && this.candidate?.id===data.id)
          this.candidate.complete=true;
        if(data.generation===this.generation && this.runningCheck?.id===data.id)
          this.runningCheck.verifyAt=this.total+.18*sampleRate;
        return;
      }
      this.generation = data?.type==='arm' ? data.generation : data;
      this.phrase = !!data?.phrase;
      this.words = data?.wordCount || 0;
      this.multi = this.words >= 2;
      this.afterFloor = data?.afterFloor || 0;
      this.afterPhrase = !!data?.afterPhrase;
      this.maxSamples = sampleRate*(this.multi ? Math.min(30,Math.max(10,3+this.words*1.7)) : 5);
      this.resetUtterance();
      this.idleFrames = 0;
    };
  }
  resetUtterance() {
    this.history = []; this.frames = [];
    this.voiced = 0; this.quiet = 0; this.attack = 0;
    this.active = false; this.announced = false; this.peak = 0;
    this.total = 0; this.top = 0; this.previous = 0; this.rise = 0;
    this.candidate = null;
    this.runningCheck = null;
    this.nextCheck = sampleRate*(1.05+.28*(this.words||0));
  }
  pcm() {
    const pcm = new Int16Array(this.total);
    const gain = Math.min(64, Math.max(1, .28/Math.max(.0001,this.peak)));
    let i = 0;
    for (const f of this.frames) for (const v of f) pcm[i++] = Math.max(-1,Math.min(1,v*gain))*32767;
    return pcm.buffer;
  }
  phraseActivity(rms,n) {
    // Compare the tail with sustained speech, not an isolated loud sample.
    // A fluctuating fan may never reach the absolute digital silence floor.
    // A falling threshold in the silence itself can mistake the same
    // steady noise for a new syllable. Decay only during actual activity.
    this.top=Math.max(this.quiet?this.top:this.top*Math.exp(-n/(sampleRate*4)),Math.min(this.previous,rms));
    this.previous=rms;
    const floor=Math.max(.00010,Math.min(this.noise*1.8,this.top*.22),this.top*.16);
    const above=rms>floor;
    this.rise=above?this.rise+n:0;
    if(above && (this.quiet<.045*sampleRate || this.rise>=.024*sampleRate)){
      this.voiced+=n;
      this.quiet=0;
      this.candidate=null;
    }else if(!above){
      this.quiet+=n;
    }
  }
  phraseEnded() {
    if(!this.announced)return false;
    // If the room never goes quiet, periodically look for the entire target.
    // This cannot execute commands. A complete result must also survive a
    // second decode including the next 180 ms of input before it earns credit.
    if(this.total>=this.nextCheck && this.quiet<.10*sampleRate && !this.candidate && !this.runningCheck?.verifyAt){
      const id=++this.serial;
      this.runningCheck={id,verifyAt:0};
      this.nextCheck=this.total+Math.max(.90*sampleRate,this.total*.16);
      this.port.postMessage({type:'phraseCheck',generation:this.generation,id,continuous:true,audio:this.pcm()});
    }
    if(this.rise)return false;
    // Keep collecting during a short pause. A complete phrase can end early.
    // The regular deadline still works if the optional local check is slow.
    if(!this.candidate && this.quiet>=.256*sampleRate){
      const id=++this.serial, pcm=this.pcm();
      this.runningCheck=null;
      this.nextCheck=this.total+.95*sampleRate;
      this.candidate={id,pcm,complete:false};
      this.port.postMessage({type:'phraseCheck',generation:this.generation,id,audio:pcm});
    }
    return this.candidate?.complete || this.quiet>=.96*sampleRate;
  }
  tailFloor(continuous) {
    // During command-only listening immediately after a phrase, the noise
    // between words is a better reference than the quietest pre-speech frame.
    // Require two consecutive frames to disregard an isolated click.
    if(!this.multi || (!continuous&&this.quiet<.16*sampleRate))return 0;
    let taken=0, level=0, prev=0;
    const samples=continuous ? .22*sampleRate : Math.min(this.quiet,.30*sampleRate);
    for(let i=this.frames.length-1;i>=0 && taken<samples;i--){
      const f=this.frames[i];
      let energy=0;
      for(const v of f)energy+=v*v;
      const rms=Math.sqrt(energy/f.length);
      level=Math.max(level,Math.min(prev,rms));
      prev=rms;
      taken+=f.length;
    }
    return Math.min(.018,this.top*(continuous ? .65 : .32),level*1.8);
  }
  estimateFloor(rms) {
    if (!this.windows.length && !this.windowCount) this.noise = rms;
    this.windowMin = Math.min(this.windowMin, rms);
    if (++this.windowCount < 8) return;
    this.windows.push(this.windowMin);
    if (this.windows.length > 18) this.windows.shift();
    const ordered = [...this.windows].sort((a,b)=>a-b);
    this.noise = ordered[Math.floor(ordered.length*.2)];
    this.windowMin = Infinity; this.windowCount = 0;
  }
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || this.generation === null) return true;
    const frame = new Float32Array(channel);
    let square = 0, peak = 0;
    for (const sample of frame) {
      square += sample*sample; peak = Math.max(peak, Math.abs(sample));
    }
    const rms = Math.sqrt(square/frame.length);
    if(!(this.tick++%4))this.port.postMessage({generation:this.generation,type:'meter',peak});
    // A quiet consonant is easily lost if the preceding vowel is treated as
    // room noise. Only track new background levels during sustained input.
    if (!this.active || this.voiced > .96*sampleRate) this.estimateFloor(rms);
    const gate = this.active ? Math.max(.00010, this.noise*1.8,this.afterFloor*.8) : Math.max(.00045, this.noise*2.8,this.afterFloor);
    if(this.afterFloor && !this.active)this.afterFloor*=Math.exp(-frame.length/(4*sampleRate));
    const above = rms > gate;
    if (!this.active) {
      this.history.push(frame);
      if (this.history.length > 32) this.history.shift();
      this.attack = above ? this.attack + frame.length : 0;
      if (this.attack < .016*sampleRate) {
        this.idleFrames += frame.length;
        if (this.idleFrames >= 6*sampleRate) {
          this.port.postMessage({generation:this.generation,type:'idle'});
          this.idleFrames = 0;
        }
        return true;
      }
      this.active = true; this.frames = this.history; this.history = [];
      this.total = this.frames.reduce((n,f)=>n+f.length,0);
    } else {
      this.frames.push(frame);
      this.total+=frame.length;
    }
    this.peak = Math.max(this.peak, peak);
    if (this.multi) this.phraseActivity(rms,frame.length);
    else if (above) { this.voiced += frame.length; this.quiet = 0; }
    else this.quiet += frame.length;
    // A single short click must not block the post-read navigation timer
    // throughout a whole command window. Keep the pre-roll for a real word.
    if(this.afterPhrase && !this.announced && this.quiet>=.064*sampleRate){
      const recent=this.frames.slice(-32);
      this.resetUtterance();
      this.history=recent;
      return true;
    }
    if (!this.announced && this.voiced >= .04*sampleRate) {
      this.announced = true;
      this.port.postMessage({generation:this.generation,type:'onset'});
    }
    // Preserve pauses inside phrases and give faint or tentative starts time
    // to finish. Short, clear words and commands can close much sooner.
    const quietSeconds = this.phrase ? .36 :
      this.peak < .022 || this.voiced < .16*sampleRate ? .304 :
      this.voiced < .28*sampleRate ? .216 : .136;
    const ended = this.multi ? this.phraseEnded() || (!this.announced && this.quiet>=.36*sampleRate) : this.quiet>=quietSeconds*sampleRate;
    const verify=this.runningCheck?.verifyAt && this.total>=this.runningCheck.verifyAt;
    if (!ended && !verify && this.total < this.maxSamples) return true;
    if (this.announced) {
      const pcm = ended && this.candidate?.complete ? this.candidate.pcm : this.pcm();
      this.port.postMessage({generation:this.generation,cut:!ended,multi:this.multi,afterFloor:this.tailFloor(!ended),pcm},[pcm]);
      this.generation = null;
    }
    this.resetUtterance(); return true;
  }
}
registerProcessor('capture',Capture);
