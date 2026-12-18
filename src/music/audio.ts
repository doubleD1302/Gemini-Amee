export function quietSpectrum() {
  return { bass: 0, mid: 0, high: 0, phase: 0, pulse: 0, ripple: 1, impact: 0, previousRipple: 1, previousImpact: 0,
    visibility: 0, reduced: false, bands: new Float32Array(48) };
}
export type Spectrum = ReturnType<typeof quietSpectrum>;

// Peak levels in logarithmic bands, with a fast attack and gentler release.
export function createSpectrum(sampleRate: number, fftSize: number) {
  const frame = quietSpectrum();
  let cooldown = 0, silence = 0, beat = 0, noise = 0, reference = .5;
  let energy = 0;
  // Compare raw FFT bins before display smoothing, clipping or user gain.
  // One sustained bass note should not mask a kick in a neighbouring bin.
  const history = new Float32Array(fftSize / 2);
  const lastBin = Math.min(history.length, Math.ceil(12000 * fftSize / sampleRate));
  const { bands } = frame;
  const edges = Array.from({ length: bands.length + 1 }, (_, i) =>
    Math.max(1, Math.round(40 * 350 ** (i / bands.length) * fftSize / sampleRate)));
  return (db: Float32Array, dt: number, intensity: number, reduce: boolean) => {
    let kick = 0, body = 0, treble = 0, peakPower = 0, total = 0;
    const follow = 1 - Math.exp(-dt / 55);
    for (let k = 1; k < lastBin; k++) {
      const power = Math.max(0, (db[k] + 78) / 60);
      if (power) total += 10 ** (db[k] / 10);
      const rise = Math.max(0, power - history[k]);
      history[k] += follow * (power - history[k]);
      const hz = k * sampleRate / fftSize;
      // Weight new energy by audibility so background hiss can't drive the beat.
      peakPower = Math.max(peakPower, power);
      const weight = Math.min(1, power / reference);
      const flux = rise * weight * weight;
      if (hz < 190) kick = Math.max(kick, flux);
      else if (hz < 2400) body = Math.max(body, flux);
      else treble = Math.max(treble, flux);
    }
    // Subtle spectral leakage around a loud note isn't a new attack.
    // Release the reference slowly to follow quieter sections of a track.
    reference = Math.max(.35, peakPower, reference * Math.exp(-dt / 1200));
    const attack = kick + .62 * body + .32 * treble;
    const threshold = .12 + 1.55 * noise;
    noise += (attack - noise) * (1 - Math.exp(-dt / 370));
    // Leakage redistributes energy across bins without raising total power.
    // Use linear energy here so a large number of faint bins cannot fake a hit.
    const rising = total > energy * 1.035;
    energy += (total - energy) * (1 - Math.exp(-dt / 75));
    frame.bass = frame.mid = frame.high = 0;
    for (let i = 0; i < bands.length; i++) {
      let peak = -Infinity;
      const end = Math.min(db.length, Math.max(edges[i] + 1, edges[i + 1]));
      for (let k = edges[i]; k < end; k++) peak = Math.max(peak, db[k]);
      // Compensate for quieter upper harmonics. Suppress the noise floor.
      const level = Math.min(1, (Math.max(0, peak + 84) / (66 - i * .23)) ** 1.6 * intensity);
      const value = level + (bands[i] - level) * Math.exp(-dt / (level > bands[i] ? 38 : 150));
      // Keep quiet sustained notes even if one short frame only rose a little.
      bands[i] = value < .015 && level < .015 ? 0 : value;
      if (i < 12) frame.bass = Math.max(frame.bass, bands[i]);
      else if (i < 32) frame.mid = Math.max(frame.mid, bands[i]);
      else frame.high = Math.max(frame.high, bands[i]);
    }
    frame.reduced = reduce;
    // Bridge rests between notes. Fade the whole scene only on sustained silence.
    const audible = !!(frame.bass || frame.mid || frame.high);
    silence = audible ? 0 : silence + dt;
    if (audible) frame.visibility = Math.min(1, frame.visibility + dt / 320);
    else if (silence > 550) frame.visibility = Math.max(0, frame.visibility - dt / 550);
    cooldown -= dt;
    // Keep the outgoing crest alive when a second beat arrives mid-wave.
    frame.ripple = reduce ? 1 : Math.min(1, frame.ripple + dt / 820);
    frame.previousRipple = reduce ? 1 : Math.min(1, frame.previousRipple + dt / 820);
    if (reduce || !audible) beat = 0;
    else if (cooldown <= 0 && rising && attack > threshold) {
      beat = Math.min(1, (.64 + .68 * (attack - threshold)) * intensity);
      frame.previousRipple = frame.ripple;
      frame.previousImpact = frame.impact;
      frame.impact = beat;
      frame.ripple = 0;
      cooldown = 165;
    } else beat *= Math.exp(-dt / 90);
    frame.pulse = reduce ? 0 : beat + (frame.pulse - beat) * Math.exp(-dt / 32);
    if (!reduce && audible) frame.phase += Math.min(dt, 50) *
      (.0014 + .0013 * frame.bass + .0009 * frame.mid + .0006 * frame.high + .0007 * frame.pulse);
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
  let playing = false;
  status('waiting');
  runFrames(signal, (dt, reduced) => {
    analyser.getFloatFrequencyData(db);
    const frame = sample(db, Math.min(dt, playing ? 100 : 32), intensity() * (reduced ? .45 : 1), reduced);
    const active = frame.visibility > 0;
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
  runFrames(signal, (dt, reduced) => {
    s.reduced = reduced;
    const amplitude = strength() * (reduced ? .38 : 1);
    if (!reduced) s.phase += Math.min(dt, 50) * (.0014 + .00125 * amplitude);
    s.bass = (.49 + .18*Math.sin(s.phase*1.4)) * amplitude;
    s.mid = (.52 + .23*Math.sin(s.phase*.9 + 1)) * amplitude;
    s.high = (.42 + .18*Math.cos(s.phase*1.8)) * amplitude;
    s.pulse = reduced ? 0 : .22 * (1 + Math.sin(s.phase*2.4)) * amplitude;
    s.ripple = reduced ? 1 : (s.phase * .191) % 1;
    s.impact = .61*amplitude;
    for (let i=0; i<s.bands.length; i++) {
      s.bands[i] = Math.min(1, amplitude * (.38 + .16*Math.sin(s.phase*1.7+i*.41) + .17*Math.sin(i*2.73 - s.phase)));
    }
    paint(s);
    return true;
  });
}
