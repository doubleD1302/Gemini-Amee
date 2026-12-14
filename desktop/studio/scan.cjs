'use strict';
const I = require('./images.cjs');

// Chỉ lần theo chuyển sắc từ nền vào chân ảnh. Bờ sắc, màu khác nền
// hoặc khối quá dày thường thuộc về chính vật (giày, chân đế, đuôi).
function removeShadow(img, source, background) {
  const box = I.opaqueBox(img, 80);
  if (!box || box.h < 24) return;
  const {w,h,data:d} = img, src = source.data;
  const y0 = Math.floor(box.y + box.h * .74), y1 = Math.min(h,box.y+box.h+1);
  const bg = background && I.hex(background);
  const seen = new Uint8Array((y1-y0)*w), queue = new Int32Array(seen.length);
  const offset = y0*w;
  const neutral = p => {
    const i=p*4;
    if (!bg) return src[i+3] < 118 && Math.max(src[i],src[i+1],src[i+2])-Math.min(src[i],src[i+1],src[i+2])<28;
    const drop = (bg[0]+bg[1]+bg[2]-src[i]-src[i+1]-src[i+2])/3;
    const tint = Math.max(Math.abs(bg[0]-src[i]-drop), Math.abs(bg[1]-src[i+1]-drop), Math.abs(bg[2]-src[i+2]-drop));
    const white = Math.min(...bg)>215;
    return drop > 12 && drop < (white ? 244 : 132) && tint < (white ? 15 + .205*drop : 17);
  };
  const diff = (a,b) => Math.max(Math.abs(src[a]-src[b]),Math.abs(src[a+1]-src[b+1]),Math.abs(src[a+2]-src[b+2]));
  let removed = 0;
  for (let p=offset;p<y1*w;p++) {
    if (seen[p-offset] || !d[p*4+3] || !neutral(p)) continue;
    let head=0, end=1, min=p, max=p, soft=0, edge=0;
    queue[0]=p; seen[p-offset]=1;
    while (head<end) {
      const a=queue[head++], x=a%w;
      min=Math.min(min,a); max=Math.max(max,a);
      for (const b of [a-w,a+w,x?a-1:-1,x<w-1?a+1:-1]) {
        if (b<offset || b>=y1*w || seen[b-offset]) continue;
        if (!d[4*b+3]) {
          edge++;
          if (bg ? diff(a*4,b*4)<22 : src[a*4+3]<48) soft++;
        } else if (neutral(b) && diff(a*4,b*4)<30) {
          seen[b-offset]=1; queue[end++]=b;
        }
      }
    }
    const thin = min >= offset+w && (max-min)/w <= box.h*.16;
    // Trên ảnh chụp nền trắng, bóng mờ có thể ăn ra tới cạnh ảnh.
    if (!thin && !(bg && Math.min(...bg)>215 && soft>edge*.95 && max/w>box.y+box.h*.95)) continue;
    if (soft<3 || soft<edge*.45 || end>box.w*box.h*.14) continue;
    for (let i=0;i<end;i++) {
      const p=queue[i];
      if (thin || p/w>box.y+box.h*.82) { d[p*4+3]=0; seen[p-offset]=2; removed++; }
    }
  }
  if (!removed) return;
  // Chỉ bỏ sợi mảnh rời ngay mép bóng vừa cắt, không đụng phần nối vào thân.
  for (let p=offset;p<y1*w;p++) {
    if (!d[p*4+3] || seen[p-offset]===3) continue;
    let n=1, min=p, max=p, touch=false;
    queue[0]=p; seen[p-offset]=3;
    for (let i=0;i<n;i++) {
      const a=queue[i], x=a%w;
      min=Math.min(min,a); max=Math.max(max,a);
      for (const b of [a-w,a+w,x?a-1:-1,x<w-1?a+1:-1]) {
        if (b<offset || b>=y1*w) continue;
        if (seen[b-offset]===2) touch=true;
        if (d[b*4+3] && seen[b-offset]!==3) { seen[b-offset]=3; queue[n++]=b; }
      }
    }
    if (touch && min>=offset+w && (max-min)/w<box.h*.05 && n<box.h*box.w*.002) {
      for (let i=0;i<n;i++) d[queue[i]*4+3]=0;
    }
  }
}
module.exports={removeShadow};
