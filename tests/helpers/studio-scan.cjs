'use strict';
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const I = require('../../desktop/studio/images.cjs');
const { checkInGodot } = require('../../desktop/studio/godot.cjs');
const { blenderEnv } = require('../../desktop/studio/blender.cjs');

// Đọc ảnh mà Godot thực sự gán cho lưới vừa nhập, kể cả khi engine đã nén lại.
const script = `extends SceneTree
func _initialize():
    var scene = load("res://" + OS.get_cmdline_user_args()[0]).instantiate()
    var ob = scene.find_children("*","MeshInstance3D",true,false)[0]
    var m = ob.get_active_material(0)
    if m and m.albedo_texture and ob.mesh.surface_get_arrays(0)[Mesh.ARRAY_TEX_UV]:
        var image = m.albedo_texture.get_image()
        if image.is_compressed():
            image.decompress()
        image.convert(Image.FORMAT_RGBA8)
        image.save_png("res://doc-lai.png")
    scene.free()
    quit()
`;
exports.readBack = async function(exe, file, dir, original) {
  const [result]=await checkInGodot(exe,[file],dir);
  assert.ok(result.ok && result.meshes && !result.errors.length,JSON.stringify(result.errors));
  if(!original) return {tris:result.tris,texture:false};
  const mat=Object.values(result.tints)[0];
  assert.ok(mat[3] && mat.slice(0,3).every(x=>Math.abs(x-1)<.005));
  fs.writeFileSync(path.join(dir,'mau.gd'),script);
  const name='0_'+file.name.replace(/[^\w.-]/g,'_');
  const env={...blenderEnv(),APPDATA:process.env.APPDATA,LOCALAPPDATA:process.env.LOCALAPPDATA,HOME:process.env.HOME,USERPROFILE:process.env.USERPROFILE};
  await new Promise((resolve,reject)=>execFile(exe,['--headless','--path',dir,'--script','res://mau.gd','--',name],{env,timeout:30000,windowsHide:true},(err,_,msg)=>err?reject(Error(msg||err.message)):resolve()));
  const back=I.decodePng(fs.readFileSync(path.join(dir,'doc-lai.png')));
  assert.deepEqual([back.w,back.h],[original.w,original.h]);
  let diff=0, off=0;
  for(let i=0;i<back.data.length;i++) if(i%4!==3) {
    const gap=Math.abs(original.data[i]-back.data[i]);
    diff+=gap;
    if(gap>32) off++;
  }
  const mean=diff/(3*back.w*back.h), rate=off/(3*back.w*back.h);
  assert.ok(mean<6 && rate<.02,JSON.stringify({mean,rate}));
  return {tris:result.tris,texture:true,mean,rate};
};
