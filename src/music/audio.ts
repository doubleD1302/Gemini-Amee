export function quietSpectrum() {
  return { bass: 0, mid: 0, high: 0, phase: 0, pulse: 0, ripple: 1, impact: 0,
    visibility: 0, reduced: false, bands: new Float32Array(48) };
}
export type Spectrum = ReturnType<typeof quietSpectrum>;

// Peak levels in logarithmic bands, with a fast attack and gentler release.
export function createSpectrum(sampleRate: number, fftSize: number) {
  const frame = quietSpectrum();
  let floor = 0, cooldown = 0, silence = 0, beat = 0;
  const { bands } = frame;
  const edges = Array.from({ length: bands.length + 1 }, (_, i) =>
    Math.max(1, Math.round(40 * 350 ** (i / bands.length) * fftSize / sampleRate)));
  return (db: Float32Array, dt: number, intensity: number, reduce: boolean) => {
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
    const level = .7 * frame.bass + .3 * frame.mid;
    cooldown -= dt;
    // Detect attacks against the recent energy of this track. Sustained notes
    // must not trigger a continuous succession of beats.
    // Travel time is independent of pitch and volume. The first wave can
    // finish crossing the water even after the kick itself falls silent.
    frame.ripple = reduce ? 1 : Math.min(1, frame.ripple + dt / 820);
    if (reduce || !audible) beat = 0;
    else if (cooldown <= 0 && level > floor * 1.22 + .09) {
      beat = Math.min(1, (level - floor) * 2);
      frame.impact = beat;
      frame.ripple = 0;
      cooldown = 260;
    } else beat *= Math.exp(-dt / 185);
    frame.pulse = reduce ? 0 : beat + (frame.pulse - beat) * Math.exp(-dt / 42);
    floor += (level - floor) * (1 - Math.exp(-dt / 410));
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
      timer = window.setTimeout(resume, 120);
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
    const amplitude = Math.min(1.3, strength()) * (reduced ? .38 : 1);
    if (!reduced) s.phase += Math.min(dt, 50) * (.0014 + .00125 * amplitude);
    s.bass = (.49 + .18*Math.sin(s.phase*1.4)) * amplitude;
    s.mid = (.52 + .23*Math.sin(s.phase*.9 + 1)) * amplitude;
    s.high = (.42 + .18*Math.cos(s.phase*1.8)) * amplitude;
    s.pulse = reduced ? 0 : .22 * (1 + Math.sin(s.phase*2.4)) * amplitude;
    s.ripple = reduced ? 1 : (s.phase * .191) % 1;
    s.impact = .61*amplitude;
    for (let i=0; i<s.bands.length; i++) {
      s.bands[i] = amplitude * (.38 + .16*Math.sin(s.phase*1.7+i*.41) + .17*Math.sin(i*2.73 - s.phase));
    }
    paint(s);
    return true;
  });
}
