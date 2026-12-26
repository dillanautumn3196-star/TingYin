// Mono 16 kHz. Estimate background from recent quiet windows, then amplify
// only a completed utterance. Playback closes the gate and drops all frames.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.generation = null;
    this.tick=0;this.windows = [];
    this.noise = 0;
    this.windowCount = 0;
    this.windowMin = Infinity;
    this.resetUtterance();
    this.port.onmessage = ({data}) => {
      if(data?.type==='checkpoint'){this.port.postMessage({type:'checkpoint',generation:this.generation,active:this.active||this.attack>0,seq:data.seq});return}
      this.generation = data?.type==='arm' ? data.generation : data;
      this.phrase = !!data?.phrase;
      this.resetUtterance();
      this.idleFrames = 0;
    };
  }
  resetUtterance() {
    this.history = []; this.frames = [];
    this.voiced = 0; this.quiet = 0; this.attack = 0;
    this.active = false; this.announced = false; this.peak = 0;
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
    const gate = this.active ? Math.max(.00010, this.noise*1.8) : Math.max(.00045, this.noise*2.8);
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
    } else this.frames.push(frame);
    this.peak = Math.max(this.peak, peak);
    if (above) { this.voiced += frame.length; this.quiet = 0; }
    else this.quiet += frame.length;
    if (!this.announced && this.voiced >= .04*sampleRate) {
      this.announced = true;
      this.port.postMessage({generation:this.generation,type:'onset'});
    }
    // Preserve pauses inside phrases and give faint or tentative starts time
    // to finish. Short, clear words and commands can close much sooner.
    const quietSeconds = this.phrase ? .36 :
      this.peak < .022 || this.voiced < .16*sampleRate ? .304 :
      this.voiced < .28*sampleRate ? .216 : .136;
    const ended = this.quiet >= quietSeconds*sampleRate;
    if (!ended && this.frames.length*frame.length < 5*sampleRate) return true;
    if (this.announced) {
      const pcm = new Int16Array(this.frames.reduce((n,f)=>n+f.length,0));
      const gain = Math.min(64, Math.max(1, .28/Math.max(.0001,this.peak)));
      let i = 0;
      for (const f of this.frames) for (const v of f) pcm[i++] = Math.max(-1,Math.min(1,v*gain))*32767;
      this.port.postMessage({generation:this.generation,cut:!ended,pcm:pcm.buffer},[pcm.buffer]);
      this.generation = null;
    }
    this.resetUtterance(); return true;
  }
}
registerProcessor('capture',Capture);
