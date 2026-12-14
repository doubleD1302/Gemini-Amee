'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { chromium } = require('@playwright/test'), ts = require('typescript');
const { StudioService } = require('../desktop/studio/service.cjs');
const I = require('../desktop/studio/images.cjs');
const M = require('../desktop/studio/imagedoc.cjs');

test('chọn theo màu, chuyển màu, chữ và dấu chép giữ từng byte ngoài vùng, hoàn tác một bước', {
  skip: !fs.existsSync(chromium.executablePath())
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-pixels-'));
  const svc = new StudioService({ dir, thumbMs: 1e8 });
  t.after(() => { svc.closeAll(); fs.rmSync(dir, { recursive:true, force:true }); });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  for (const file of ['canvas', 'imageTools']) {
    const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/studio', file+'.ts'), 'utf8'),
      { compilerOptions:{ module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 } }).outputText;
    await page.addScriptTag({ content:'window.'+file+' = {};(function(exports,require){'+js+'})('+file+',()=>canvas);' });
  }
  const result = await page.evaluate(async () => {
    const c = canvas.make(64,64), g = canvas.ctx2(c);
    g.fillStyle = '#203751'; g.fillRect(0,0,64,64);
    g.fillStyle = '#bb3344'; g.fillRect(4,6,25,52);
    g.fillStyle = '#bd3544'; g.fillRect(36,6,25,52);
    const sel = imageTools.colorSelection(c, 6, 8, 2);
    const stamp = new imageTools.Stamp(c, [3,2], [3,36], 4);
    const png = async img => Array.from(await canvas.png(img));
    return { narrow: imageTools.colorSelection(c,6,8,1).rect, rect:sel.rect,
      mask:await png(sel.mask), base:await png(c), stamp:await png(stamp.to([62,36])),
      text:await png(imageTools.lettering(64,64,1,20,'Amee','Arial',22,'#fec123')),
      gradients:[true,false].map(radial => imageTools.gradient(64,64,[20,12],[60,55],'#123456','#eebbaa',radial)) };
  });
  assert.equal(result.narrow.w,25);
  assert.equal(result.rect.w,57);
  const { id } = svc.create({kind:'image',w:64,h:64});
  const blob = key => svc.putImage(I.decodePng(Buffer.from(result[key])));
  svc.apply(id,[{op:'paste',blob:blob('base')}]);
  const doc = () => svc.session(id).doc, flat = () => M.flatten(doc(),null,svc.io).data, before = flat();
  const mask = blob('mask');
  const ops = [...result.gradients,...['stamp','text'].map(k => ({op:'paste',blob:blob(k)}))].map(op => ({...op,mask,region:result.rect}));
  for (const op of ops) {
    const n = svc.snapshot(id).undo;
    svc.apply(id,[op]);
    assert.equal(svc.snapshot(id).undo,n+1);
    const after = flat();
    assert.notDeepEqual(after,before);
    for (let i=0;i<before.length;i++) {
      const x=(i>>2)%64,y=i>>8;
      if (x<4 || x>=61 || (x>=29 && x<36) || y<6 || y>=58) assert.equal(after[i],before[i]);
    }
    svc.undo(id);
    assert.deepEqual(flat(),before);
  }
  const all = svc.putImage(I.create(64,64,[255,255,255,255]));
  const d = M.applyImageOps(doc(), [{op:'clear',mask:all}], {actor:'agent',scope:{mask},io:svc.io}).doc;
  assert.equal(M.flatten(d,null,svc.io).data[3],255);
  svc.apply(id,[{op:'lock_layer',layer:'lop-1',locked:true}]);
  for (const op of ops) assert.throws(() => svc.apply(id,[op]), /đang khoá/);

});

test('mặt nạ và nhóm lớp qua gói cũ, lưu, nhập, đổi cỡ, khoá và hoàn tác', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-masks-'));
  const svc = new StudioService({dir,thumbMs:1e8});
  t.after(() => { svc.closeAll(); fs.rmSync(dir,{recursive:true,force:true}); });
  const {id} = svc.create({kind:'image',w:12,h:8});
  const act = (...ops) => svc.apply(id,ops), doc = () => svc.session(id).doc;
  const flat = (d=doc()) => M.flatten(d,null,svc.io);
  act({op:'draw',shapes:[{shape:'rect',x:0,y:0,w:12,h:8,fill:'#a73514'}]});
  const old = doc(), bytes = flat().data;
  const legacy = require('node:zlib').gzipSync(JSON.stringify({amee:1,doc:old,blobs:{
    [old.frames[0].cels['lop-1']]:I.encodePng(flat()).toString('base64')
  }}));
  assert.deepEqual(flat(svc.store.unpack(legacy)).data,bytes);
  const hide = {op:'layer_mask',layer:'lop-1',mode:'hide',region:{x:2,y:0,w:3,h:8}};
  act(hide);
  assert.deepEqual(doc().frames,old.frames);
  const after = flat().data;
  for (let i=0;i<bytes.length;i++) {
    const x=(i>>2)%12;
    assert.equal(after[i], x>=2 && x<5 ? 0 : bytes[i]);
  }
  svc.undo(id);
  assert.deepEqual(flat().data,bytes);
  act(hide,{op:'add_layer',id:'copy',copy:'lop-1'},{op:'group_layers',layers:['lop-1','copy'],group:'Nhân vật'});
  const other = new StudioService({dir:path.join(dir,'other')});
  const imported = other.store.unpack(svc.store.pack(doc()));
  assert.equal(imported.layers[1].group,'Nhân vật');
  assert.deepEqual(M.flatten(imported,null,other.io).data,after);
  other.closeAll();
  const toggle={op:'set_group',group:'Nhân vật',hidden:true};
  act(toggle);
  assert.ok(flat().data.every(x=>!x));
  svc.undo(id);
  assert.deepEqual(flat().data,after);
  act({op:'resize',w:24,h:16,mode:'scale'});
  assert.equal(flat().data[4*5+3],0);
  act({op:'lock_layer',layer:'lop-1',locked:true});
  assert.throws(()=>act(toggle),/đang khoá/);
  assert.throws(()=>act({...hide,mode:'remove'}),/đang khoá/);
});

test('xương cắt lớp: nội suy theo ms, con theo cha, ảnh xuất và gói giữ đúng dáng', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-cut-'));
  const svc = new StudioService({dir,thumbMs:1e8});
  t.after(() => { svc.closeAll(); fs.rmSync(dir,{recursive:true,force:true}); });
  const {id}=svc.create({kind:'image',pixel:true,w:20,h:20});
  const act = (...ops)=>svc.apply(id,ops), doc=()=>svc.session(id).doc;
  const joint = {x:10,y:10,parent:null,keys:[{frame:'end',angle:90,dx:1}]};
  act({op:'add_layer',id:'tay'},{op:'pixels',layer:'tay',x:14,y:10,key:{r:'#ee2211'},rows:['r']},
    {op:'add_frame',id:'mid',ms:300,copy:'f1'},{op:'add_frame',id:'end',copy:'mid'},
    {op:'set_joint',layer:'lop-1',joint},{op:'set_joint',layer:'tay',joint:{x:14,y:10,parent:'lop-1',keys:[]}});
  const pose = require('../desktop/studio/anim.cjs').cutPose(doc(),'mid');
  assert.equal(pose.get('tay').angle,22.5);
  const shift=[{op:'set_joint',layer:'lop-1',joint:{...joint,x:5}}];
  const locked=M.applyImageOps(doc(),[{op:'lock_layer',layer:'tay',locked:true}],{io:svc.io}).doc;
  assert.throws(()=>M.applyImageOps(locked,shift,{io:svc.io}),/đang khoá/);
  assert.throws(()=>M.applyImageOps(doc(),shift,{io:svc.io,actor:'agent',scope:{layers:['lop-1']}}),/phạm vi/);
  assert.throws(()=>act({op:'set_joint',layer:'lop-1',joint:{...joint,parent:'tay'}}),/vòng/);
  assert.throws(()=>act({op:'remove_layer',layer:'lop-1'}),/xương con/);
  const back = svc.store.unpack(svc.store.pack(doc()));
  assert.deepEqual(back.layers,doc().layers);
  const frames=await svc.build(id,'frames');
  assert.equal(I.decodePng(frames[2].data).data[(14*20+10)*4],238);
  assert.deepEqual(I.decodePng(frames[2].data).data,M.flatten(back,'end',svc.io).data);
  act({op:'remove_frame',frame:'end'});
  assert.equal(doc().layers[0].joint.keys.length,0);
  svc.undo(id);
  assert.equal(doc().layers[0].joint.keys.length,1);
});
