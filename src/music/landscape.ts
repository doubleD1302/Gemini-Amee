import { clouds } from './atmosphere';
import { disc, glow, noise, vertical, type Ctx, type Scene } from './art';

const skies = {
  aurora: ['#03061b', '#09223e', '#17577c', '#84cbee'],
  galaxy: ['#040315', '#110e2c', '#32255b', '#9e78af'],
  tide: ['#050d2b', '#12396a', '#438caa', '#f7c9a0'],
  sunset: ['#311643', '#a33861', '#ff7850', '#ffce72'],
  blossom: ['#352346', '#98537a', '#fa91a2', '#ffe2b5'],
  neon: ['#060920', '#191148', '#682974', '#fd5791'],
};

export function sky(scene: Scene) {
  const { c, w, h, unit, theme, horizon, tile } = scene;
  if (!(theme in skies)) return;
  c.fillStyle = vertical(c, 0, horizon, ...skies[theme as keyof typeof skies]);
  c.fillRect(0, 0, w, h);
  const warm = theme === 'sunset' || theme === 'blossom';
  if (!warm) {
    // Two scales of stars, with a luminous band of interstellar dust.
    const n = Math.min(4200, Math.ceil(w*h / 226));
    c.fillStyle = '#ebf6ff';
    for (let i = 0; i < n; i++) {
      const x = noise(i * 7) * w, y = noise(i * 7 + 1) * horizon;
      const r = .32 + noise(i * 7 + 2) ** 7 * Math.min(1.9, unit*.006);
      c.globalAlpha = (.22 + .78*noise(i * 7 + 3)) * (1 - y/horizon);
      c.fillRect(x, y, r, r);
    }
    c.globalAlpha = 1;
  }
  if (theme === 'tide' || warm) {
    const x = w * (theme === 'blossom' ? .57 : theme === 'tide' ? .34 : .5);
    const y = horizon - unit * (theme === 'tide' ? .318 : .176);
    const r = unit * (theme === 'tide' ? .079 : theme === 'sunset' ? .16 : .112);
    glow(c, warm ? '#ffab50' : '#88dcff', x,y,r*4,r*4,.95);
    glow(c, '#fff8dc', x,y,r*1.65,r*1.65,.76);
    c.fillStyle = warm ? vertical(c, y-r,y+r,'#ffffea','#fff7bf','#ffb752') : '#efffff';
    disc(c,x,y,r);
    if (!warm && !tile) {
      c.save();
      c.clip();
      c.fillStyle = '#518cab';
      for (let i=0;i<850;i++) {
        const u = noise(i*5)*2-1, v = noise(i*5+1)*2-1;
        c.globalAlpha = .026 + .065*noise(i*5+3);
        disc(c,x+r*u,y+r*v,r*(.015+.14*noise(i*5+2)**3));
      }
      c.restore();
    }
    clouds(scene);
  }
  if (theme === 'aurora') glow(c,'#27e7d8',w*.53,horizon,w*.57,unit*.4,.62);
}

// Fractal ridge line at several spatial frequencies, independent of the viewport.
function ridge(x: number, seed: number) {
  let y = 0;
  for (let f = 1; f <= 128; f *= 2) {
    const u = x*f, k = Math.floor(u);
    const v = noise(seed+k+f*21);
    y += (v + (noise(seed+k+f*21+1)-v)*(u-k) - .5) / f**.76;
  }
  return y;
}

function pine(c: Ctx, x: number, y: number, h: number, seed: number) {
  c.beginPath();
  c.moveTo(x, y-h);
  for (const side of [1,-1]) {
    for (let k = 1; k <= 14; k++) {
      const t = (side === 1 ? k : 15-k) / 15;
      const dx = side * h * (.027 + .16*t) * (.55 + .45*noise(seed+k*side));
      c.lineTo(x+dx,y-h*(1-t));
      c.lineTo(x+dx*.33,y-h*(1-t+.056*side));
    }
    c.lineTo(x,y-(side === 1 ? 0 : h));
  }
  c.fill();
}

const hills = {
  aurora: ['#42749c','#1c456d','#0c2844','#04121f'],
  galaxy: ['#735182','#442d60','#241d3e','#090b21'],
  sunset: ['#ed7651','#b24252','#70274a','#260f2d'],
  blossom: ['#db7984','#ad516e','#733659','#331932'],
  tide: ['#629fc9','#316599','#153661','#081f42'],
};

export function mountains(scene: Scene) {
  const { c, w, unit, horizon, theme, tile } = scene;
  if (!(theme in hills)) return;
  const terrain = theme as keyof typeof hills;
  const snowy = theme === 'aurora';
  const count = Math.ceil(Math.min(1150,w*1.3));
  for (let i = 0; i < 4; i++) {
    const col = hills[terrain][i];
    const seed = { aurora: 374, galaxy: 818, sunset: 39, blossom: 647, tide: 852 }[terrain] + i*120;
    const points: number[] = [];
    c.beginPath();
    c.moveTo(-w*.05,horizon);
    for (let k = 0; k <= count; k++) {
      const t = k/count*1.1-.05;
      const edge = Math.abs(2*t - 1);
      const slope = theme === 'sunset' ? .17*edge**2 + .045 - .052*i : (.19 + .1*i)*edge**1.55 + .11 - .081*i;
      const z = ridge(t*(5+i),seed) * (snowy ? .235 : theme === 'sunset' ? .082 : .125) * Math.min(1,.32+edge*1.5);
      const y = Math.min(horizon+.3, horizon - unit * (slope + z) * (theme === 'tide' ? .62 : 1));
      points.push(y);
      c.lineTo(t*w,y);
    }
    c.lineTo(w*1.05,horizon);
    c.fillStyle = vertical(c, horizon-unit*.4,horizon,col,col,hills[terrain][Math.max(0,i-1)]);
    c.fill();
    // Lit rock faces along the ridgeline and an uneven tree line in front.
    if (theme === 'aurora' && i < 2) {
      c.fillStyle = i ? '#72afd750' : '#c0f4ff82';
      for (let k = 1; k < count; k++) {
        const x = w * (k/count*1.1-.05), y = points[k];
        if (y > horizon-unit*.08 || points[k] < points[k-1]) continue;
        const drop = (horizon-y)*(.08+.52*noise(Math.floor(k/9)+i)) * noise(k+77);
        c.beginPath();
        c.moveTo(x,y);
        c.lineTo(x - drop*.51,y+drop);
        c.lineTo(x + w/count*1.8,points[k+1]);
        c.fill();
      }
    }
    if (i >= 2 && (theme === 'aurora' || theme === 'blossom')) {
      c.fillStyle = col;
      for (let k = 0; k < count; k += tile ? 3 : 1) {
        const y = points[k];
        if (y < horizon-1) pine(c,w*(k/count*1.1-.05),y+1,unit*(.015+.058*noise(k+38)**3),k);
      }
    }
  }
  if (theme === 'blossom') gate(c,w*.45,horizon,unit*.217);
}

function palm(c: Ctx, x: number, y: number, size: number, dir: number) {
  c.save();
  c.translate(x,y);
  c.scale(size*dir,size);
  c.fillStyle = '#150e26';
  c.beginPath();
  c.moveTo(-.046,0);
  c.quadraticCurveTo(.056,-.72,.27,-1);
  c.lineTo(.3,-.985);
  c.quadraticCurveTo(.095,-.66,.035,0);
  c.fill();
  c.translate(.27,-.977);
  disc(c,0,0,.033);
  c.strokeStyle = '#150e26';
  for (let i=0;i<15;i++) {
    const side = i%2 ? 1 : -1;
    const f = i/14;
    const dx = side*(.21+.22*Math.sin(f*3.1)+.097*noise(i));
    const dy = .77*f-.29;
    const bend = .55+noise(i+34)*.41;
    c.beginPath();
    c.moveTo(0,0);
    c.quadraticCurveTo(.5*dx,(dy-bend)*.5,dx,dy);
    c.lineWidth = .009;
    c.stroke();
    for (let j=0;j<46;j++) {
      const v = j/46;
      const x = dx*v, y = dy*v-bend*v*(1-v);
      const len = (.093+.123*noise(j+i*77))*(.16+Math.sin(v*2.93));
      const u = side*len*(.67-.55*v);
      c.beginPath();
      c.moveTo(x,y);
      c.quadraticCurveTo(x+u*.85,y+len*.3,x+u,y+len);
      c.quadraticCurveTo(x+u*.7,y+len*.41,x-dx*.023,y-.005);
      c.fill();
    }
  }
  c.restore();
}

export const petal = new Path2D('M0 0 C-7 -4 -6 -13 -1.8 -12 L0 -9.8 L2 -12 C7 -12 6 -3 0 0Z');
const flower = new Path2D();
for (let i=0; i<5; i++) flower.addPath(petal, new DOMMatrix().rotate(i*72).scale(1/12));

function cherry(c: Ctx, x: number, y: number, size: number, dir: number) {
  c.save();
  c.translate(x,y);
  c.scale(size*dir,size);
  const ink = '#270f29';
  function branch(x: number, y: number, a: number, length: number, n: number, seed: number) {
    const dx = Math.cos(a)*length, dy = Math.sin(a)*length;
    const thick = .075*length;
    c.strokeStyle = ink;
    c.lineCap = 'round';
    c.lineWidth = thick;
    c.beginPath();
    c.moveTo(x,y);
    c.quadraticCurveTo(x+dx*.52,y+dy*.32,x+dx,y+dy);
    c.stroke();
    if (n > 0) {
      branch(x+dx,y+dy,a+noise(seed)*.67-.27,length*.76,n-1,seed*3+1);
      branch(x+dx*.62,y+dy*.47,a-.43-noise(seed+22)*.72,length*.68,n-1,seed*3+2);
      branch(x+dx*.91,y+dy*.91,a+.55+noise(seed+55)*.42,length*.57,n-1,seed*3+3);
    } else {
      for (let i=0; i<10; i++) {
        const t = seed*52+i;
        const r = .003+noise(t)*.013;
        const u = x+dx*noise(t+11)+noise(t+42)*.08-.04;
        const v = y+dy*noise(t+22)+noise(t+71)*.096-.048;
        c.fillStyle = ['#702046','#a22a54','#d93d73','#ff82a3','#ffd6da'][Math.floor(noise(t+405)*5)];
        c.save();
        c.translate(u,v);
        c.rotate(t);
        c.scale(r,r*.88);
        c.fill(flower);
        c.fillStyle = '#ffecac';
        disc(c,0,0,.18);
        c.restore();
      }
    }
  }
  branch(0,0,-.24,.42,4,dir>0 ? 19 : 42);
  c.restore();
}

function gate(c: Ctx, x: number, y: number, height: number) {
  c.save();
  c.translate(x,y);
  c.scale(height,height);
  c.fillStyle = '#5d1939';
  for (const sign of [-1,1]) {
    c.save();
    c.rotate(sign*.06);
    c.fillRect(sign*.41-.045,-.94,.09,.94);
    c.fillStyle = '#2b102b';
    c.fillRect(sign*.41-.057,-.17,.114,.18);
    c.restore();
  }
  c.fillRect(-.586,-.742,1.172,.058);
  c.fillRect(-.055,-.93,.11,.2);
  c.fillStyle = '#260d28';
  c.beginPath();
  c.moveTo(-.72,-1.06);
  c.quadraticCurveTo(0,-.94,.72,-1.06);
  c.lineTo(.63,-.94);
  c.quadraticCurveTo(0,-.85,-.63,-.94);
  c.fill();
  c.restore();
}

export function foreground({ c, w, h, unit, theme }: Scene) {
  if (theme === 'sunset') {
    palm(c,w*.09,h,unit*.704,1);
    palm(c,w*.958,h,unit*.55,-1);
  } else if (theme === 'blossom') {
    cherry(c,-.035*w,h*.29,Math.min(unit*1.28,w*.43),1);
    cherry(c,w*1.035,h*.28,Math.min(unit*1.14,w*.36),-1);
  } else if (theme === 'aurora') {
    c.fillStyle = '#030c1b';
    for (let k = 0; k < 108; k++) {
      const t = noise(k+2)*.28;
      const x = w*(k%2 ? t-.04 : 1.04-t);
      const height = (.12+.72*noise(804+k)**2)*(1-t*3.35);
      pine(c,x,h+1,height*unit,k);
    }
  }
}
