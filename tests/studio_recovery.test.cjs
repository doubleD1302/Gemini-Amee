'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { BlenderWorker } = require('../desktop/studio/blender.cjs');

function fake(t, handle, startup = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'amee-retry-')), calls = [], children = [];
  const w = new BlenderWorker({dir:path.join(dir,'blobs','worker'), blobs:path.join(dir,'blobs'), getExe:()=> 'fake', spawnImpl() {
    const child = Object.assign(new EventEmitter(), {stdin:new EventEmitter(),stdout:new EventEmitter(),stderr:new EventEmitter(),exitCode:0});
    children.push(child);
    const send = msg => child.stdout.emit('data',Buffer.from('@@'+JSON.stringify(msg)+'\n'));
    const crash = () => {
      child.stderr.emit('data',Buffer.from('nvoglv64.dll 0xDEADBEEF'));
      child.emit('exit',3221225477);
    };
    child.stdin.write = line => {
      const req = JSON.parse(line);
      calls.push(req);
      handle(req, crash, result=>send({id:req.id,ok:true,...result}),calls.length,w);
    };
    queueMicrotask(()=>startup && children.length===1 ? crash() : send({ready:true,version:'5'}));
    return child;
  }});
  t.after(()=>{w.kill();fs.rmSync(dir,{recursive:true,force:true});});
  return {w,dir,calls,children};
}

test('Blender sập một lần: đồng bộ lại toàn bộ, giữ thứ tự hàng đợi và không sửa have', async t=>{
  const {w,calls,children}=fake(t,(req,crash,ok,n)=>n===1?crash():ok({parts:[]}));
  const data={doc:{parts:[]},have:['old']};
  await Promise.all([w.request('sync',data),w.request('check',data)]);
  assert.deepEqual(calls.map(c=>c.op),['sync','sync','check']);
  assert.deepEqual(calls[1].have,[]);
  assert.deepEqual(data.have,['old']);
  assert.equal(children.length,2);
});
test('Blender sập khi khởi động và sập lần hai: báo gọn, không lộ địa chỉ',async t=>{
  const {w,children}=fake(t,(_,crash)=>crash(),true);
  await assert.rejects(w.request('check'),e=>/hai lần/.test(e.message)&&!/0x|dll|322122/.test(e.message));
  assert.equal(children.length,2);
});
test('Blender sập hai lần khi xử lý cùng một lệnh: chỉ chạy hai lượt',async t=>{
  const {w,calls}=fake(t,(_,crash)=>crash());
  await assert.rejects(w.request('check'),/hai lần/);
  assert.equal(calls.length,2);
});
test('Không chạy lại khi dừng, hết giờ hay nhận thông báo lỗi bình thường', async t=>{
  for (const reason of ['dừng','quá','hỏng']) {
    const {w,calls,children}=fake(t,(_,crash,ok,n,w)=>{
      if (reason==='hỏng') ok({ok:false,error:'hỏng'});
      if (reason==='dừng') { w.kill(); crash(); }
    });
    await assert.rejects(w.request('check',{},{timeoutMs:30}),new RegExp(reason));
    assert.equal(calls.length,1);
    assert.equal(children.length,1);
  }
});
test('Blender sập lúc ghi: không trộn ảnh, lưới, tệp phụ hoặc ghi đè đầu vào',async t=>{
  for(const op of ['export','import','freeze','render','bake']) {
    const {dir,w}=fake(t,(r,crash,ok,n)=>{
      const files = r.dir ? [path.join(r.dir,'0.json'),path.join(r.dir,'0.png')] :
        r.views ? r.views.map(v=>v.file) : r.color ? [r.color,r.ao] : [r.file];
      for (const file of files) {
        assert.equal(fs.existsSync(file),false);
        fs.writeFileSync(file,n===1?'dở':'đủ');
      }
      if (n===1) {fs.writeFileSync(path.join(path.dirname(files[0]),'rac.mtl'),'dở'); crash();}
      else ok(r.dir ? {parts:[{file:files[0],material:{texture:files[1]}}]} : {});
    });
    const p=f=>path.join(dir,f);
    fs.writeFileSync(p('in.glb'),'gốc');
    const data = op==='render'?{views:[{file:p('0.png')},{file:p('1.png')}]}:
      op==='bake'?{color:p('color.png'),ao:p('ao.png')}: op==='import'?{dir,file:p('in.glb')}:{file:p('out.glb')};
    const result=await w.request(op,data);
    if(op==='import') assert.equal(result.parts[0].material.texture,p('0.png'));
    assert.equal(fs.readFileSync(p('in.glb'),'utf8'),'gốc');
    const names=fs.readdirSync(dir).filter(f=>!['in.glb','blobs'].includes(f));
    assert.equal(names.length,['export','freeze'].includes(op)?1:2);
    for(const f of names) assert.equal(fs.readFileSync(p(f),'utf8'),'đủ');
  }
});

test('bản sao Blender dùng được khi thư mục dữ liệu nằm sau một junction, vẫn chặn khi chính nó là liên kết', t => {
  const { stage } = require('../desktop/studio/blender-output.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amee-junction-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'that', 'tam'), { recursive: true });
  fs.symlinkSync(path.join(dir, 'that'), path.join(dir, 'lien-ket'), 'junction');
  const file = path.join(dir, 'lien-ket', 'tam', 'mesh.json'), s = stage('freeze', { file });
  fs.writeFileSync(s.data.file, '{}');
  s.publish({}); s.cleanup();
  assert.deepEqual(fs.readdirSync(path.join(dir, 'that', 'tam')), ['mesh.json']);
  assert.throws(() => stage('freeze', { file: path.join(dir, 'lien-ket', 'mesh.json') }), /không hợp lệ/);
});
