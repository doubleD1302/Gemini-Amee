'use strict';
// So phép chiếu trực giao và phối cảnh có hiệu chỉnh tỉ lệ giới hạn. Dùng cùng bộ quét tam giác cho
// hình bóng, bộ đệm độ sâu và ảnh phủ. Các tâm điểm ảnh nằm ở (x+.5,y+.5).
const I = require('./images.cjs');
const pause = () => new Promise(resolve => setImmediate(resolve));
function raster(x0,y0,x1,y1,x2,y2,n,put) {
  const a=x1-x0, b=x2-x0, c=y1-y0, d=y2-y0, det=a*d-b*c;
  if (Math.abs(det)<1e-9) return;
  const left=Math.max(0,Math.ceil(Math.min(x0,x1,x2)-.5)), right=Math.min(n-1,Math.floor(Math.max(x0,x1,x2)-.5));
  const top=Math.max(0,Math.ceil(Math.min(y0,y1,y2)-.5)), bottom=Math.min(n-1,Math.floor(Math.max(y0,y1,y2)-.5));
  for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) {
    const i=x+.5-x0,j=y+.5-y0,u=(i*d-b*j)/det,v=(a*j-c*i)/det;
    if(u>=-1e-7 && v>=-1e-7 && u+v<=1.0000001) put(y*n+x,1-u-v,u,v);
  }
}
function triangles(mesh, visit) {
  mesh.f.forEach((f,k)=>{
    for(let j=1;j<f.length-1;j++) visit(f[0],f[j],f[j+1],k,j);
  });
}

function project(mesh,n,az,el,box,perspective=0) {
  const angle=az*Math.PI/180, tilt=el*Math.PI/180;
  const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(tilt),se=Math.sin(tilt);
  const count=mesh.v.length/3,x=new Float32Array(count),y=new Float32Array(count),z=new Float32Array(count);
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  let height=0;
  if(perspective) for(let i=2;i<mesh.v.length;i+=3) height=Math.max(height,mesh.v[i]);
  const k=perspective/Math.max(height,.5);
  for(let i=0;i<count;i++) {
    const a=mesh.v[i*3],b=mesh.v[i*3+1],c=mesh.v[i*3+2]-height/2,toward=sa*a-ca*b;
    x[i]=ca*a+sa*b; y[i]=se*toward-ce*c; z[i]=ce*toward+se*c;
    if(k) { const factor=1/Math.max(.4,1-k*z[i]); x[i]*=factor; y[i]*=factor; }
    x0=Math.min(x0,x[i]); x1=Math.max(x1,x[i]); y0=Math.min(y0,y[i]); y1=Math.max(y1,y[i]);
  }
  const scale=n/Math.max(1e-9,x1-x0,y1-y0);
  // Khối dựng lại thường bị dẹt. Cho phép bù tối đa 20% theo trục
  // ngắn khi so đường bao, đồng thời phạt biến dạng khi chọn góc.
  const ratio=box?n/Math.max(box.w,box.h):1;
  const align=(wanted,actual)=>Math.max(.8,Math.min(1.2,wanted*ratio/(actual*scale||1)));
  const sx=box?align(box.w,x1-x0):1,sy=box?align(box.h,y1-y0):1;
  for(let i=0;i<count;i++) {
    x[i]=(x[i]-(x0+x1)/2)*scale*sx+n/2;
    y[i]=(y[i]-(y0+y1)/2)*scale*sy+n/2;
    z[i]*=scale;
  }
  const depth=new Float32Array(n*n).fill(-Infinity);
  triangles(mesh,(a,b,c)=>raster(x[a],y[a],x[b],y[b],x[c],y[c],n,(p,u,v,w)=>{
    const h=z[a]*u+z[b]*v+z[c]*w;
    if(h>depth[p]) depth[p]=h;
  }));
  const mirror=(a,b,c,m)=>{
    const dx=2*m*scale, u=n/2-(x0+x1)/2*scale*sx, v=n/2-(y0+y1)/2*scale*sy;
    const h=c-sa*ce*dx, f=1-k*c/scale, g=1/Math.max(.4,1-k*h/scale);
    return [u+((a-u)*f-ca*dx*sx)*g,v+((b-v)*f-sa*se*dx*sy)*g,h];
  };
  return {x,y,z,depth,mirror,sa,sx,sy};
}

function sourcePixel(img,box,n) {
  const ratio=Math.max(box.w,box.h)/n;
  return (x,y)=>{
    const i=Math.floor(box.x+box.w/2+(x-n/2)*ratio),j=Math.floor(box.y+box.h/2+(y-n/2)*ratio);
    if(i<0||i>=img.w||j<0||j>=img.h) return -1;
    const p=4*(j*img.w+i);
    return img.data[p+3]>=128?p:-1;
  };
}

async function match(mesh,img,box,keep) {
  const n=80, pixel=sourcePixel(img,box,n), target=Uint8Array.from({length:n*n},(_,p)=>pixel(p%n+.5,Math.floor(p/n)+.5)>=0);
  let best={iou:0,az:0,el:0}, rank=-Infinity, time=Date.now();
  async function test(az,el,perspective=0) {
    if(Date.now()-time>25) { await pause(); time=Date.now(); if(!keep()) throw new Error('Đã dừng.'); }
    const {depth,sx,sy}=project(mesh,n,az,el,box,perspective);
    let same=0, total=0;
    for(let i=0;i<depth.length;i++) {
      const hit=depth[i]!==-Infinity;
      if(hit||target[i]) total++;
      if(hit&&target[i]) same++;
    }
    const iou=same/(total||1);
    // Khi hình bóng gần như đồng hạng (rương, tượng), ưu tiên mặt
    // trước, hơi nhìn xuống. Không cộng ưu tiên vào độ khớp báo ra.
    const score=iou-.05*perspective-.14*Math.abs(Math.log(sx/sy))+.009*Math.cos(az*Math.PI/180)+.005*Math.sin(el*Math.PI/180);
    if(score>rank) { rank=score; best={az,el,iou,perspective}; }
  }
  for(const el of [0,20,-20,40,-40,60,-60,80,-80])
    for(let az=0;az<360;az+=20) await test(az,el);
  if(best.iou<.92) {
    for(const el of [0,20,40,-20]) for(let az=0;az<360;az+=20) await test(az,el,.24);
  }
  for(const step of [5,1]) {
    const {az,el,perspective}=best;
    for(let i=-2;i<=2;i++) for(let j=-2;j<=2;j++) await test(az+i*step,el+j*step,perspective);
  }
  return best;
}

// Lan màu theo các cạnh lưới, không nhảy qua khoảng trống.
function propagate(adj,colors,filled) {
  let edge=[];
  for(let i=0;i<filled.length;i++) if(filled[i]) edge.push(i);
  while(edge.length) {
    const next=[];
    for(const i of edge) for(const j of adj[i]) if(!filled[j]) { filled[j]=2; next.push(j); }
    for(const j of next) {
      let weight=0;
      for(const i of adj[j]) if(filled[i]===1) {
        weight++;
        for(let k=0;k<3;k++) colors[3*j+k]+=colors[3*i+k];
      }
      for(let k=0;k<3;k++) colors[3*j+k]/=weight;
    }
    for(const j of next) filled[j]=1;
    edge=next;
  }
}

// So hai sườn để nhận biết vật đối xứng qua mặt phẳng giữa. Chỉ mượn
// màu từ nửa đối diện nếu hình học ở cả hai phía trùng nhau.
function symmetric(mesh) {
  const n=64, left=project(mesh,n,-90,0), right=project(mesh,n,90,0);
  let good=0,total=0;
  for(let p=0;p<n*n;p++) {
    const l=left.depth[p], r=right.depth[p+n-1-2*(p%n)];
    if(!isFinite(l)&&!isFinite(r)) continue;
    total++;
    if(Math.abs(l-r)<.04*n) good++;
  }
  return total>0 && good>=.85*total;
}

function paint(mesh,img,box,pose,n) {
  const {x,y,z,depth,mirror,sa}=project(mesh,n,pose.az,pose.el,box,pose.perspective), pixel=sourcePixel(img,box,n);
  const sample=(a,b,c)=>{
    const i=Math.floor(a),j=Math.floor(b);
    if(i<0||i>=n||j<0||j>=n || depth[j*n+i]===-Infinity || c<depth[j*n+i]-1.5) return -1;
    return pixel(a,b);
  };
  const reflected = Math.abs(sa)>.35 && symmetric(mesh);
  // Với tấm mỏng nhìn chính diện, lấy màu từ mặt gần nhất ngay phía trước.
  let lo=Infinity,hi=-Infinity;
  for(let i=1;i<mesh.v.length;i+=3) { lo=Math.min(lo,mesh.v[i]); hi=Math.max(hi,mesh.v[i]); }
  const sheet=hi-lo<.22 && Math.abs(sa)<.3 && Math.abs(pose.el)<15;
  const other=(a,b,c,m)=>{
    if(sheet && a>=0 && b>=0 && a<n && b<n && Math.abs(c-depth[Math.floor(b)*n+Math.floor(a)])<.28*n) return pixel(a,b);
    if(!reflected) return -1;
    [a,b,c]=mirror(a,b,c,m);
    if(a<0||b<0||a>=n||b>=n||Math.abs(c-depth[Math.floor(b)*n+Math.floor(a)])>.04*n) return -1;
    return pixel(a,b);
  };
  const colors=new Float32Array(x.length*3), filled=new Uint32Array(x.length);
  const adj=Array.from({length:x.length},()=>new Set());
  const out=I.create(n,n), data=out.data;
  let hits=0,valid=0;
  // Hạt màu lấy ở trong mặt tam giác nhìn thấy, tránh lấy viền nền.
  triangles(mesh,(a,b,c)=>{
    adj[a].add(b).add(c); adj[b].add(a).add(c); adj[c].add(a).add(b);
    const front=(x[b]-x[a])*(y[c]-y[a])-(x[c]-x[a])*(y[b]-y[a])<0;
    const i=(x[a]+x[b]+x[c])/3,j=(y[a]+y[b]+y[c])/3,h=(z[a]+z[b]+z[c])/3;
    let p=front?sample(i,j,h):-1;
    // Viền ảnh chụp thường lẫn màu nền, không dùng để lan ra mặt sau.
    const inset=n*.032;
    if(p>=0 && (pixel(i-inset,j)<0||pixel(i+inset,j)<0||pixel(i,j-inset)<0||pixel(i,j+inset)<0)) p=-1;
    if(p<0) p=other(i,j,h,(mesh.v[3*a]+mesh.v[3*b]+mesh.v[3*c])/3);
    if(p<0) return;
    for(const i of [a,b,c]) {
      for(let k=0;k<3;k++) colors[3*i+k]+=img.data[p+k];
      filled[i]++;
    }
  });
  const mean=[0,0,0]; let count=0;
  for(let i=0;i<filled.length;i++) if(filled[i]) {
    for(let k=0;k<3;k++) mean[k]+=(colors[i*3+k]/=filled[i]);
    filled[i]=1; count++;
  }
  if(!count) return null;
  propagate(adj,colors,filled);
  for(let i=0;i<filled.length;i++) if(!filled[i]) for(let k=0;k<3;k++) colors[i*3+k]=mean[k]/count;
  triangles(mesh,(a,b,c,f,j)=>{
    const uv=mesh.uv[f], s=uv[0],t=uv[j],r=uv[j+1];
    const front=(x[b]-x[a])*(y[c]-y[a])-(x[c]-x[a])*(y[b]-y[a])<0;
    raster(s[0]*n,(1-s[1])*n,t[0]*n,(1-t[1])*n,r[0]*n,(1-r[1])*n,n,(p,u,v,w)=>{
      const px=u*x[a]+v*x[b]+w*x[c],py=u*y[a]+v*y[b]+w*y[c],pz=u*z[a]+v*z[b]+w*z[c];
      let src=front?sample(px,py,pz):-1;
      if(src<0) src=other(px,py,pz,u*mesh.v[3*a]+v*mesh.v[3*b]+w*mesh.v[3*c]);
      for(let k=0;k<3;k++) data[p*4+k]=src<0?u*colors[3*a+k]+v*colors[3*b+k]+w*colors[3*c+k]:img.data[src+k];
      data[4*p+3]=255; valid++; if(src>=0) hits++;
    });
  });
  if(hits<valid*.04 || valid<n*n*.02) return null;
  // Đệm các đảo UV để lọc thu nhỏ không tạo chỉ đen ở đường nối.
  const queue=new Int32Array(n*n);
  let end=0;
  for(let p=0;p<n*n;p++) if(data[4*p+3]) queue[end++]=p;
  for(let i=0;i<end;i++) {
    const a=queue[i];
    for(const b of [a-n,a+n,a%n?a-1:-1,a%n<n-1?a+1:-1]) if(b>=0 && b<n*n && !data[b*4+3]) {
      data.copyWithin(4*b,4*a,4*a+4);
      queue[end++]=b;
    }
  }
  return out;
}

async function colorScan(mesh,img,keep=()=>true,n=1024) {
  const box=I.opaqueBox(img,127);
  if(!box || !mesh.uv || !mesh.f.length) return {iou:0,texture:null};
  // Chuẩn hóa riêng bản chiếu để kích thước người dùng chọn không
  // ảnh hưởng tới góc nhìn, phối cảnh hoặc nhận dạng vật mỏng.
  const max=[-Infinity,-Infinity,-Infinity],min=[Infinity,Infinity,Infinity];
  mesh.v.forEach((v,i)=>{max[i%3]=Math.max(max[i%3],v); min[i%3]=Math.min(min[i%3],v);});
  const extent=Math.max(...max.map((v,i)=>v-min[i]),1e-9);
  mesh={...mesh,v:mesh.v.map((v,i)=>(v-(i%3===2?min[2]:(max[i%3]+min[i%3])/2))/extent)};
  const pose=await match(mesh,img,box,keep);
  return {...pose,texture:pose.iou>=.80 ? paint(mesh,img,box,pose,n):null};
}
module.exports={colorScan};
