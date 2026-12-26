// Synthesized in the browser on the first gesture. No remote audio or samples.
export class FlightAudio {
  private ctx?: AudioContext;
  private bus?: GainNode;
  private drone?: GainNode;
  private hum?: OscillatorNode;
  private noise?: AudioBuffer;
  private active = false;
  open() {
    if (!window.AudioContext) return;
    if (this.ctx) {
      void this.ctx.resume().catch(() => {});
      return;
    }
    try {
      const c = (this.ctx = new AudioContext());
      const out = (this.bus = c.createGain());
      out.gain.value = 0.5;
      const limiter = c.createDynamicsCompressor();
      out.connect(limiter).connect(c.destination);
      this.drone = c.createGain();
      this.drone.gain.value = 0;
      this.drone.connect(out);
      const hum = (this.hum = c.createOscillator());
      hum.type = "triangle";
      hum.frequency.value = 42;
      hum.connect(this.drone);
      hum.start();
      const noise = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate));
      const pcm = noise.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) pcm[i] = Math.random() * 2 - 1;
      const motor = c.createBufferSource();
      motor.buffer = noise;
      motor.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 260;
      motor.connect(filter).connect(this.drone);
      motor.start();
    } catch {}
  }
  engine(speed: number, on: boolean) {
    const c = this.ctx;
    if (!c || !this.hum || !this.drone || !this.bus) return;
    this.active = on;
    this.bus.gain.setTargetAtTime(on ? 0.52 : 0, c.currentTime, 0.035);
    this.hum.frequency.setTargetAtTime(31 + speed * 0.89, c.currentTime, 0.12);
    this.drone.gain.setTargetAtTime(on ? 0.026 + speed * 0.0018 : 0, c.currentTime, 0.22);
  }
  play(type: string) {
    const c = this.ctx;
    if (!this.active || !c || !this.bus || !this.noise) return;
    const t = c.currentTime;
    const bass = type === "burst" || type === "warn" || type === "wave";
    const gun = type === "beam";
    const duration = bass ? 0.97 : gun ? 0.17 : 0.33;
    const gain = c.createGain();
    gain.connect(this.bus);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(bass ? 0.43 : gun ? 0.12 : 0.074, t + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    const tone = c.createOscillator();
    tone.type = bass ? "triangle" : "sine";
    tone.frequency.setValueAtTime(bass ? 144 : gun ? 890 : 557, t);
    tone.frequency.exponentialRampToValueAtTime(bass ? 22 : gun ? 62 : 1140, t + duration * 0.75);
    tone.connect(gain);
    tone.start(t);
    tone.stop(t + duration);
    if (bass || gun) {
      const filter = c.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(bass ? 2600 : 4600, t);
      filter.frequency.exponentialRampToValueAtTime(85, t + duration);
      const b = c.createBufferSource();
      b.buffer = this.noise;
      b.connect(filter).connect(gain);
      b.start(t);
      b.stop(t + duration);
    }
  }
  dispose() {
    void this.ctx?.close().catch(() => {});
  }
}
