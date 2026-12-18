export function quietSpectrum() {
  return {
    bass: 0, mid: 0, high: 0, phase: 0, pulse: 0, kick: 0, snare: 0, shimmer: 0,
    ripple: 1, impact: 0, previousRipple: 1, previousImpact: 0,
    visibility: 0, ambient: false, reduced: false, waveform: null as Float32Array | null,
    bands: new Float32Array(48), peaks: new Float32Array(48),
  };
}
export type Spectrum = ReturnType<typeof quietSpectrum>;

// Each register has its own attack detector. A cymbal can light up the
// highlights between two kicks without restarting the movement of the sea.
function register() {
  let bed = 0, average = 0, lock = 0, envelope = 0, strength = 0;
  return (power: number, flux: number, dt: number, hold: number, decay: number, reduced: boolean) => {
    // Check the rise in linear power as well as the change in FFT bins.
    // A note drifting between bins at constant volume isn't a new stroke.
    const gain = (power-bed) / (power+1e-7);
    const threshold = .08 + 1.45*average;
    bed += (power-bed)*(1-Math.exp(-dt/(power < bed ? 32 : 68)));
    average += (flux-average)*(1-Math.exp(-dt/360));
    lock -= dt;
    const edge = !reduced && gain > .032 && flux > threshold
      ? Math.min(1, (flux-threshold)*1.64 + .32*Math.sqrt(gain)) : 0;
    const hit = lock <= 0 && edge > .12 ? edge : 0;
    if (hit) {
      lock = hold;
      strength = hit;
    }
    // A window may catch only the very beginning of a kick. Track the
    // crest over the next 40 ms without triggering another wave.
    const climbing = lock >= hold-40 && edge > strength;
    if (climbing) strength = edge;
    envelope = reduced ? 0 : Math.max(climbing ? edge : hit, envelope*Math.exp(-dt/decay));
    return { hit, envelope };
  };
}

export function createSpectrum(sampleRate: number, fftSize: number) {
  const frame = quietSpectrum();
  const { bands, peaks } = frame;
  const low = register(), middle = register(), top = register();
  let silence = 0, reference = .5, sinceBeat = Infinity;
  const history = new Float32Array(fftSize / 2);
  const lastBin = Math.min(history.length, Math.ceil(14000 * fftSize / sampleRate));
  // Resolve each bass bin once. Pure log spacing at 2048 samples used to
  // draw several copies of the same bass note on adjacent bars.
  const edges = [1];
  const binHz = sampleRate/fftSize;
  for (let i=1; i<=bands.length; i++) {
    const hz = 280*(51**(i/bands.length)-1);
    edges.push(Math.max(edges[i-1]+1, Math.round(hz/binHz)));
  }

  return (db: Float32Array, dt: number, intensity: number, reduce: boolean) => {
    let kick = 0, body = 0, treble = 0, peak = 0;
    let bassPower = 0, midPower = 0, highPower = 0;
    const follow = 1 - Math.exp(-dt / 48);
    for (let k = 1; k < lastBin; k++) {
      const value = Math.max(0, (db[k] + 78) / 60);
      const power = value ? 10 ** (db[k] / 10) : 0;
      const rise = Math.max(0, value - history[k]);
      history[k] += follow * (value - history[k]);
      const hz = k * sampleRate / fftSize;
      peak = Math.max(peak, value);
      // Weight quiet bins less, but follow quieter sections over time.
      const flux = rise * Math.min(1, value / reference) ** 1.4;
      if (hz < 180) { kick = Math.max(kick,flux); bassPower += power; }
      else if (hz < 2400) { body = Math.max(body,flux); midPower += power; }
      else { treble = Math.max(treble,flux); highPower += power; }
    }
    reference = Math.max(.34, peak, reference * Math.exp(-dt / 1150));
    const bass = low(bassPower,kick,dt,125,142,reduce);
    const mids = middle(midPower,body,dt,105,98,reduce);
    const highs = top(highPower,treble,dt,57,63,reduce);
    const scaled = (v: number) => Math.min(1,v*intensity);
    frame.kick = scaled(bass.envelope);
    frame.snare = scaled(mids.envelope);
    frame.shimmer = scaled(highs.envelope);

    frame.bass = frame.mid = frame.high = 0;
    for (let i = 0; i < bands.length; i++) {
      let loudest = -Infinity;
      const end = Math.min(db.length, Math.max(edges[i] + 1, edges[i + 1]));
      for (let k = edges[i]; k < end; k++) loudest = Math.max(loudest, db[k]);
      const level = scaled((Math.max(0, loudest + 84) / (66 - i * .23)) ** 1.6);
      const value = level + (bands[i] - level) * Math.exp(-dt / (level > bands[i] ? 19 : 135));
      bands[i] = value < .015 && level < .015 ? 0 : value;
      peaks[i] = reduce ? bands[i] : Math.max(bands[i], peaks[i] - dt*.0016);
      if (edges[i]*binHz < 180) frame.bass = Math.max(frame.bass, bands[i]);
      else if (edges[i]*binHz < 2400) frame.mid = Math.max(frame.mid, bands[i]);
      else frame.high = Math.max(frame.high, bands[i]);
    }
    frame.reduced = reduce;
    const audible = !!(frame.bass || frame.mid || frame.high);
    silence = audible ? 0 : silence + dt;
    if (audible) frame.visibility = Math.min(1, frame.visibility + dt / 320);
    else if (silence > 550) frame.visibility = Math.max(0, frame.visibility - dt / 550);
    sinceBeat += dt;
    frame.ripple = reduce ? 1 : Math.min(1, frame.ripple + dt / 820);
    frame.previousRipple = reduce ? 1 : Math.min(1, frame.previousRipple + dt / 820);
    // A snare can carry the beat too. Don't let a weaker midrange onset
    // block a kick that follows it, or trigger a wave from treble alone.
    const hit = Math.max(bass.hit, mids.hit * (.58 + .32*highs.envelope));
    if (audible && hit && sinceBeat >= (bass.hit ? 75 : 155)) {
      frame.previousRipple = frame.ripple;
      frame.previousImpact = frame.impact;
      frame.impact = scaled(hit);
      frame.ripple = 0;
      sinceBeat = 0;
    } else if (sinceBeat <= 45 && !reduce) {
      frame.impact = Math.max(frame.impact,frame.kick,.71*frame.snare);
    }
    if (frame.ripple >= 1) frame.impact = 0;
    const target = Math.max(frame.kick, .71*frame.snare, .23*frame.shimmer);
    frame.pulse = reduce ? 0 : target + (frame.pulse-target)*Math.exp(-dt/(target > frame.pulse ? 32 : 56));
    if (!reduce && audible) frame.phase += Math.min(dt, 50) *
      (.0014 + .00048 * frame.bass + .00027 * frame.mid + .00018 * frame.high);
    return frame;
  };
}

export type MusicStatus = 'off' | 'starting' | 'waiting' | 'playing' | 'no-audio' | 'error';

export async function listen(
  signal: AbortSignal, intensity: () => number, paint: (frame?: Spectrum) => void,
  status: (state: MusicStatus) => void,
) {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', frameRate: 1 },
    audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false },
  });
  // Discard video immediately. No screen frames are read, stored or rendered.
  stream.getVideoTracks().forEach(track => track.stop());
  const stopTracks = () => stream.getTracks().forEach(track => track.stop());
  if (signal.aborted) return stopTracks();
  const track = stream.getAudioTracks()[0];
  if (!track || track.readyState === 'ended') {
    stopTracks();
    return status('no-audio');
  }
  let context: AudioContext | undefined;
  const ended = () => status('off');
  signal.addEventListener('abort', () => {
    track.removeEventListener('ended', ended);
    stopTracks();
    void context?.close().catch(() => {});
    paint();
  }, { once: true });
  track.addEventListener('ended', ended);
  context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0;
  // Deliberately no path to context.destination: the original player owns playback.
  context.createMediaStreamSource(stream).connect(analyser);
  await context.resume();
  if (signal.aborted) return;
  const sample = createSpectrum(context.sampleRate, analyser.fftSize);
  const db = new Float32Array(analyser.frequencyBinCount);
  const waveform = new Float32Array(analyser.fftSize);
  let playing = false;
  status('waiting');
  runFrames(signal, (dt, reduced) => {
    analyser.getFloatFrequencyData(db);
    const frame = sample(db, Math.min(dt, playing ? 100 : 32), intensity() * (reduced ? .45 : 1), reduced);
    const active = frame.visibility > 0;
    frame.waveform = null;
    if (active && !reduced) {
      analyser.getFloatTimeDomainData(waveform);
      frame.waveform = waveform;
    }
    if (active || playing) paint(frame);
    if (playing !== active) {
      playing = active;
      status(active ? 'playing' : 'waiting');
    }
    return active;
  });
}

// Keep a display-clock deadline so that a 144/165 Hz panel doesn't quantize
// every frame to the next multiple of 16 ms. Skip work on slow devices.
function runFrames(signal: AbortSignal, render: (dt: number, reduced: boolean) => boolean) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0, due = 0, cost = 0, raf = 0, timer = 0, minimized = false;
  function pause() {
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  }
  function tick(now: number) {
    if (signal.aborted || document.hidden || minimized) return;
    if (now + 1 < due) { raf = requestAnimationFrame(tick); return; }
    const start = performance.now();
    const active = render(last ? now - last : 16, motion.matches);
    last = now;
    if (signal.aborted) return;
    cost += (performance.now() - start - cost) * .1;
    if (active && !motion.matches) {
      const interval = 1000 / (cost > 8 ? 30 : 60);
      due = due + interval > now ? due + interval : now + interval;
      raf = requestAnimationFrame(tick);
    } else {
      due = 0;
      // A 120 ms poll can miss a whole drum hit after silence.
      timer = window.setTimeout(resume, motion.matches ? 120 : 32);
    }
  }
  function resume() {
    pause();
    due = 0;
    if (!document.hidden && !minimized && !signal.aborted) raf = requestAnimationFrame(tick);
  }
  document.addEventListener('visibilitychange', resume, { signal });
  motion.addEventListener('change', resume, { signal });
  const unsub = window.studio.onWindowHidden?.(value => { minimized = value; resume(); });
  if (!unsub) resume();
  signal.addEventListener('abort', () => { pause(); unsub?.(); }, { once: true });
}

// The same continuous motion drives the local preview and the no-audio mode.
export function ambient(signal: AbortSignal, strength: () => number, paint: (s: Spectrum) => void) {
  const s = quietSpectrum();
  s.visibility = 1;
  s.ambient = true;
  runFrames(signal, (dt, reduced) => {
    s.reduced = reduced;
    const amplitude = strength() * (reduced ? .38 : 1);
    if (!reduced) s.phase += Math.min(dt, 50) * (.0014 + .00125 * amplitude);
    s.bass = (.49 + .18*Math.sin(s.phase*1.4)) * amplitude;
    s.mid = (.52 + .23*Math.sin(s.phase*.9 + 1)) * amplitude;
    s.high = (.42 + .18*Math.cos(s.phase*1.8)) * amplitude;
    // Ambient light drifts without manufacturing drum hits.
    for (let i=0; i<s.bands.length; i++) {
      s.bands[i] = Math.min(1, amplitude * (.38 + .16*Math.sin(s.phase*1.7+i*.41) + .17*Math.sin(i*2.73 - s.phase)));
    }
    paint(s);
    return true;
  });
}
