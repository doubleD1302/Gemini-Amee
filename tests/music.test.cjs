'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/music/audio.ts'), 'utf8');
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const music = {};
new Function('exports', js)(music);

test('music separates bass, mids and treble at common sample rates', () => {
  for (const rate of [44100, 48000, 96000]) {
    for (const [hz, expected] of [[90, 'bass'], [600, 'mid'], [8000, 'high']]) {
      const bins = new Float32Array(1024).fill(-Infinity);
      bins[Math.round(hz * 2048 / rate)] = -24;
      const frame = music.createSpectrum(rate, 2048)(bins, 50, 1, false);
      for (const band of ['bass', 'mid', 'high']) {
        if (band === expected) assert.ok(frame[band] > .5);
        else assert.equal(frame[band], 0);
      }
      assert.ok(frame.phase > 0);
    }
  }
});

test('music settles in silence, respects reduced motion and resumes without a phase jump', () => {
  const sample = music.createSpectrum(48000, 2048);
  const bins = new Float32Array(1024).fill(-100);
  assert.equal(sample(bins, 33, 1, false).phase, 0);
  bins[4] = -18;
  assert.equal(sample(bins, 33, 1, true).phase, 0);
  assert.ok(sample(bins, 33, 1, false).bass > .8);
  bins.fill(-Infinity);
  let frame = sample(bins, 33, 1, false);
  assert.ok(frame.bass > 0);
  for (let i = 0; i < 20; i++) frame = sample(bins, 33, 1, false);
  assert.ok(frame.bands.every(n => n === 0));
  const phase = frame.phase;
  assert.equal(sample(bins, 33, 1, false).phase, phase);
  bins[4] = -18;
  assert.ok(sample(bins, 33, 1, false).phase > phase);
});

test('quiet sustained audio keeps motion at fast display refresh rates', () => {
  const bins = new Float32Array(1024).fill(-Infinity);
  bins[4] = -76;
  for (const dt of [12, 16, 33]) {
    const sample = music.createSpectrum(48000, 2048);
    for (let elapsed = 0; elapsed < 1000; elapsed += dt) sample(bins, dt, 1, false);
    const frame = sample(bins, dt, 1, false);
    assert.equal(frame.visibility, 1);
    assert.ok(frame.phase > 1.3);
  }
});

test('brief rests keep the scene lit and longer silence fades it gradually', () => {
  const sample = music.createSpectrum(48000, 2048);
  const bins = new Float32Array(1024).fill(-Infinity);
  const tick = () => sample(bins, 16, 1, false);
  bins[4] = -18;
  const first = tick();
  assert.ok(first.visibility > 0 && first.visibility < .1 && first.pulse < .4);
  for (let i = 0; i < 30; i++) tick();
  bins[4] = -Infinity;
  for (let i = 0; i < 55; i++) assert.equal(tick().visibility, 1);
  bins[4] = -18;
  assert.equal(tick().visibility, 1);
  bins[4] = -Infinity;
  let previous = 1;
  for (let i = 0; i < 130; i++) {
    const { visibility } = tick();
    assert.ok(visibility <= previous && previous - visibility < .04);
    previous = visibility;
  }
  assert.equal(previous, 0);
});

test('drum attacks trigger pulses while sustained notes and reduced motion do not repeat them', () => {
  const sample = music.createSpectrum(48000, 2048);
  const bins = new Float32Array(1024).fill(-Infinity);
  bins[4] = -18;
  assert.ok(sample(bins, 50, 1, false).pulse > .6);
  for (let i = 0; i < 45; i++) sample(bins, 50, 1, false);
  assert.ok(sample(bins, 50, 1, false).pulse < .005);
  bins[4] = -Infinity;
  for (let i = 0; i < 25; i++) sample(bins, 50, 1, false);
  bins[4] = -18;
  assert.ok(sample(bins, 50, 1, false).pulse > .6);
  assert.equal(sample(bins, 50, 1, true).pulse, 0);
});

test('a kick launches one ripple that finishes across a rest and stops with reduced motion', () => {
  const sample = music.createSpectrum(48000, 2048);
  const bins = new Float32Array(1024).fill(-Infinity);
  bins[4] = -18;
  const frame = sample(bins, 50, 1, false);
  assert.equal(frame.ripple, 0);
  assert.ok(frame.impact > .8);
  bins[4] = -Infinity;
  for (let i = 0; i < 8; i++) sample(bins, 50, 1, false);
  assert.ok(frame.ripple > .45 && frame.ripple < .5);
  for (let i = 0; i < 13; i++) sample(bins, 50, 1, false);
  assert.equal(frame.ripple, 1);
  bins[4] = -18;
  assert.equal(sample(bins, 50, 1, false).ripple, 0);
  assert.equal(sample(bins, 50, 1, true).ripple, 1);
});


test('drum transients remain distinct over sustained bass at 90, 120 and 180 BPM', () => {
  for (const bpm of [90,120,180]) {
    const bins = new Float32Array(1024).fill(-Infinity);
    const sample = music.createSpectrum(48000, 2048);
    bins[3] = -14;
    for (let i=0;i<80;i++) sample(bins,16,1,false);
    let hits = 0;
    for (let i=0;i<6;i++) {
      for (let j=0;j<Math.round(60000/bpm/16);j++) {
        bins[5] = j < 4 ? -27 : -72;
        const frame = sample(bins,16,1,false);
        if (frame.ripple === 0) hits++;
        if (j === 0) {
          assert.equal(frame.ripple,0);
          if (i > 0) assert.ok(frame.previousRipple > 0 && frame.previousRipple < 1);
        }
        if (j === 3) assert.ok(frame.pulse > .48);
      }
    }
    assert.equal(hits,6);
  }
});

test('changing brightness cannot trigger extra beats and a snare can cut through sustained bass', () => {
  const sample = music.createSpectrum(44100, 2048);
  const bins = new Float32Array(1024).fill(-Infinity);
  bins[4] = -19;
  for (let i=0;i<75;i++) sample(bins,16,.2,false);
  assert.equal(sample(bins,16,1.6,false).ripple,1);
  bins[50] = -36;
  bins[240] = -31;
  assert.equal(sample(bins,16,1,false).ripple,0);
  for (let i=0;i<100;i++) assert.ok(sample(bins,16,1,false).ripple>0);
  const frame = sample(bins,16,1,true);
  assert.equal(frame.pulse,0);
  assert.equal(frame.previousRipple,1);
});

test('a redistribution of constant power cannot steal the next kick', () => {
  const sample = music.createSpectrum(48000, 2048);
  const bins = new Float32Array(1024).fill(-Infinity);
  bins[4] = -23;
  for (let i=0;i<80;i++) sample(bins,16,1,false);
  bins[4] = bins[5] = -23 - 10*Math.log10(2);
  assert.equal(sample(bins,16,1,false).ripple,1);
  bins[3] = -20;
  assert.equal(sample(bins,16,1,false).ripple,0);
});
