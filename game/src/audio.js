// audio.js — a little radial engine, made of arithmetic.
//
// No sound files: the engine is a pair of detuned oscillators through a
// low-pass filter, the wind is filtered noise that rises with airspeed, and
// the reward chimes are plain sine bells. The context is only created after
// the pilot's first keypress or click, as browsers insist, and everything
// is wrapped so a silent machine never breaks the flight.

export function createAudio() {
  const audio = { ctx: null, engineOsc: null, engineGain: null, windGain: null, windFilter: null, muted: false };

  function ensure() {
    if (audio.ctx) {
      if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      const ctx = new AC();
      audio.ctx = ctx;
      // Engine: two saws a few cents apart, growling through a low-pass.
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 2.2;
      const gain = ctx.createGain();
      gain.gain.value = 0.0;
      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 62;
      const oscB = ctx.createOscillator();
      oscB.type = 'square';
      oscB.frequency.value = 31;
      const gainB = ctx.createGain();
      gainB.gain.value = 0.55;
      oscA.connect(filter);
      oscB.connect(gainB).connect(filter);
      filter.connect(gain).connect(ctx.destination);
      oscA.start(); oscB.start();
      audio.engineOsc = oscA;
      audio.engineOscB = oscB;
      audio.engineFilter = filter;
      audio.engineGain = gain;
      // Wind: looping white noise, band-passed, gain follows airspeed.
      const length = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.72 + white * 0.28; // brown-ish, softer on the ears
        data[i] = last * 1.6;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 700;
      windFilter.Q.value = 0.55;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      noise.connect(windFilter).connect(windGain).connect(ctx.destination);
      noise.start();
      audio.windGain = windGain;
      audio.windFilter = windFilter;
      return true;
    } catch {
      return false;
    }
  }

  /** Per-frame: engine note from throttle/rpm, wind from airspeed. */
  function update(throttle, speed, engineOn) {
    if (!audio.ctx || audio.muted) return;
    const t = audio.ctx.currentTime;
    const rpm = engineOn ? 0.32 + throttle * 0.85 : 0.08;
    audio.engineOsc.frequency.setTargetAtTime(48 + rpm * 86, t, 0.08);
    audio.engineOscB.frequency.setTargetAtTime(24 + rpm * 43, t, 0.08);
    audio.engineFilter.frequency.setTargetAtTime(300 + rpm * 950, t, 0.1);
    audio.engineGain.gain.setTargetAtTime(engineOn ? 0.028 + throttle * 0.05 : 0.006, t, 0.12);
    const wind = Math.min(0.16, Math.max(0, (speed - 24) * 0.0026));
    audio.windGain.gain.setTargetAtTime(wind, t, 0.15);
    audio.windFilter.frequency.setTargetAtTime(480 + speed * 16, t, 0.2);
  }

  function bell(freq, when, duration, volume = 0.11) {
    if (!audio.ctx || audio.muted) return;
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const start = ctx.currentTime + when;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  return {
    unlock: ensure,
    update,
    ringChime() { bell(880, 0, 0.5); bell(1318.5, 0.09, 0.65); bell(1760, 0.18, 0.8, 0.07); },
    dropWhistle() { if (audio.ctx) bell(1180, 0, 0.35, 0.05); },
    delivered() { bell(659.3, 0, 0.45); bell(987.8, 0.11, 0.7); },
    stallWarning() { bell(1568, 0, 0.16, 0.045); },
    thud() {
      if (!audio.ctx || audio.muted) return;
      const ctx = audio.ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(96, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.28);
      gain.gain.setValueAtTime(0.22, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.36);
    },
    fanfare() { [523.3, 659.3, 784, 1046.5].forEach((f, i) => bell(f, i * 0.14, 0.9, 0.1)); },
    silence() {
      if (!audio.ctx) return;
      const t = audio.ctx.currentTime;
      audio.engineGain.gain.setTargetAtTime(0, t, 0.1);
      audio.windGain.gain.setTargetAtTime(0, t, 0.1);
    },
  };
}
