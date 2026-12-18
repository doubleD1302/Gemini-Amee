export function quietSpectrum() {
  return { bass: 0, mid: 0, high: 0, phase: 0, pulse: 0, visibility: 0, reduced: false, bands: new Float32Array(48) };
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
      bands[i] = value < .015 ? 0 : value;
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
    if (reduce || !audible) beat = 0;
    else if (cooldown <= 0 && level > floor * 1.22 + .09) {
      beat = Math.min(1, (level - floor) * 2);
      cooldown = 260;
    } else beat *= Math.exp(-dt / 185);
    frame.pulse = reduce ? 0 : beat + (frame.pulse - beat) * Math.exp(-dt / 42);
    floor += (level - floor) * (1 - Math.exp(-dt / 410));
    if (!reduce) frame.phase += dt * (.003 * frame.bass + .0016 * frame.mid + .001 * frame.high);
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
  let raf = 0, timer = 0;
  const pause = () => {
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
  };
  let context: AudioContext | undefined;
  const ended = () => status('off');
  signal.addEventListener('abort', () => {
    pause();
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
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let previous = 0, playing = false, paintCost = 0, minimized = false;
  status('waiting');
  const tick = (now: number) => {
    if (signal.aborted || document.hidden || minimized) return;
    const dt = now - previous;
    // Back off if drawing has been consuming a large part of the frame budget.
    if (dt < (paintCost > 8 ? 49 : 32)) {
      raf = requestAnimationFrame(tick);
      return;
    }
    previous = now;
    analyser.getFloatFrequencyData(db);
    const frame = sample(db, Math.min(dt, playing ? 150 : 32), intensity() * (reduced.matches ? .45 : 1), reduced.matches);
    const active = frame.visibility > 0;
    if (active || playing) {
      const start = performance.now();
      paint(frame);
      paintCost = paintCost * .85 + (performance.now() - start) * .15;
    }
    if (playing !== active) {
      playing = active;
      status(active ? 'playing' : 'waiting');
    }
    // Silence needs only occasional checks to notice playback starting again.
    if (active && !reduced.matches) raf = requestAnimationFrame(tick);
    else timer = window.setTimeout(resume, 120);
  };
  const resume = () => {
    pause();
    if (!document.hidden && !minimized && !signal.aborted) raf = requestAnimationFrame(tick);
  };
  document.addEventListener('visibilitychange', resume, { signal });
  const unsub = window.studio.onWindowHidden?.(value => { minimized = value; resume(); });
  if (unsub) signal.addEventListener('abort', () => unsub(), { once: true });
  else resume();
}
