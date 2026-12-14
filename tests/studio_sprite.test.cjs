'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const M = require('../desktop/studio/imagedoc.cjs');
const A = require('../desktop/studio/anim.cjs');
const source = fs.readFileSync(path.join(__dirname,'../src/studio/sprite.ts'),'utf8');
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const sprite = {};
new Function('exports','require',js)(sprite,()=>A);
const edit = (doc,...ops) => M.applyImageOps(doc,ops,{}).doc;

test('FPS with fractional frame duration, clip boundaries and ping pong',()=>{
  for (const fps of [12,24,30,60,100]) {
    const durations = Array.from({length:fps},(_,i)=>sprite.frameMs(i,fps));
    assert.equal(durations.reduce((a,b)=>a+b),1000);
    assert.ok(durations.every(ms=>ms>=10));
  }
  const frames = [100,200,300,400,500].map(ms=>({ms}));
  const clip = {from:1,to:3,loop:false};
  const once = sprite.playback(frames,clip,'auto');
  assert.deepEqual([0,199,200,499,500,899,900].map(once.at),[1,1,2,2,3,3,null]);
  assert.equal(once.start(3),500);
  assert.equal(sprite.playback(frames,clip,'loop').at(900),1);
  const ping = sprite.playback(frames,clip,'pingpong');
  assert.equal(ping.total,1200);
  assert.deepEqual([0,200,500,900,1200,2900].map(ping.at),[1,2,3,2,1,3]);
});

test('2D easing uses elapsed time, round trips, and the new clip copies the sampled pose',()=>{
  const joint={x:4,y:3,parent:null,keys:[{frame:'f1',angle:0,ease:'in'},{frame:'end',angle:128}]};
  const d=edit(M.createImage(),{op:'add_frame',id:'mid',ms:300},{op:'add_frame',id:'end'},
    {op:'set_joint',layer:'lop-1',joint});
  const angle = (doc,id)=>A.cutKey(doc,doc.layers[0].joint,id).angle;
  assert.equal(angle(M.sanitizeImage(d),'mid'),2);
  const copied=edit(d,...sprite.copyFrames(d,1,3,8,12));
  assert.equal(angle(copied,'end'),128);
  assert.ok(copied.frames.slice(3).every(f=>angle(copied,f.id)===2));
  joint.keys[0].ease='step';
  assert.equal(angle(edit(d,{op:'set_joint',layer:'lop-1',joint}),'mid'),0);
  joint.keys[0].ease='invalid';
  assert.throws(()=>edit(d,{op:'set_joint',layer:'lop-1',joint}),/ease/);
});

test('frame metadata follows the frame through editing, merging, sanitization and sheet export',()=>{
  const base=M.createImage({w:20,h:20}),hitbox={x:4,y:6,w:10,h:12};
  const d=edit(base,{op:'set_frame',frame:'f1',event:'land',hitbox},{op:'add_frame',id:'other',copy:'f1'},
    {op:'move_frame',frame:'f1',at:1});
  const restored=M.sanitizeImage(d);
  assert.deepEqual(restored.frames[0].hitbox,hitbox);
  assert.equal(restored.frames[0].event,undefined);
  assert.equal(restored.frames[1].event,'land');
  const scaled=edit(restored,{op:'resize',mode:'scale',w:40,h:10});
  const sheet=M.sheet(scaled,{});
  assert.deepEqual(sheet.frames[1].hitbox,{x:8,y:3,w:20,h:6});
  assert.equal(sheet.frames[1].event,'land');
  assert.ok(sheet.img.data.every(x=>!x));
  const cropped=edit(restored,{op:'resize',w:4,h:5,mode:'canvas'});
  assert.equal(cropped.frames[1].hitbox,undefined);
  const clean=edit(restored,{op:'set_frame',frame:'f1',event:null,hitbox:null});
  const draft=edit(restored,{op:'set_frame',frame:'f1',ms:200});
  const merged=M.mergeImageDraft(restored,clean,draft).doc;
  assert.deepEqual(merged.frames[1],{id:'f1',ms:200,cels:{}});
  assert.throws(()=>edit(base,{op:'set_frame',frame:'f1',hitbox:{...hitbox,x:20}}),/region.x/);
});
