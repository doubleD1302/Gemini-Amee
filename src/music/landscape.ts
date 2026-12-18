import { disc, glow, noise, vertical, type Ctx, type Scene } from './art';

const skies = {
  aurora: ['#03061b', '#09223e', '#17577c', '#84cbee'],
  galaxy: ['#040315', '#110e2c', '#32255b', '#9e78af'],
  tide: ['#030d29', '#123776', '#488dc7', '#acdef4'],
  sunset: ['#311643', '#a33861', '#ff7850', '#ffce72'],
  blossom: ['#352346', '#98537a', '#fa91a2', '#ffe2b5'],
  neon: ['#060920', '#191148', '#682974', '#fd5791'],
};

export function sky({ c, w, h, unit, theme, horizon, tile }: Scene) {
  c.fillStyle = vertical(c, 0, horizon, ...skies[theme]);
  c.fillRect(0, 0, w, h);
  const warm = theme === 'sunset' || theme === 'blossom';
  const space = theme === 'galaxy';
  if (!warm) {
    // Two scales of stars, with a luminous band of interstellar dust.
    const n = Math.min(4200, Math.ceil(w*h / (space ? 85 : 235)));
    c.fillStyle = '#ebf6ff';
    for (let i = 0; i < n; i++) {
      const x = noise(i * 7) * w, y = noise(i * 7 + 1) * horizon;
      const r = .32 + noise(i * 7 + 2) ** 7 * Math.min(1.9, unit*.006);
      c.globalAlpha = (.22 + .78*noise(i * 7 + 3)) * (1 - y/horizon);
      c.fillRect(x, y, r, r);
    }
    if (space) {
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < (tile ? 95 : 620); i++) {
        const t = noise(224+i), x = t*w;
        const y = (.7-.58*t + .07*Math.cos(15*t) + .19*(noise(322+i)+noise(991+i)-1))*h;
        c.globalAlpha = .16;
        const r = (.012 + .12*noise(166+i)**3)*unit;
        glow(c, i%3 ? '#7254cb' : '#ff9787', x, y, r*1.6, r, .4);
      }
      c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = 1;
  }
  if (theme === 'tide' || warm) {
    const x = w * (theme === 'blossom' ? .57 : theme === 'tide' ? .61 : .5);
    const y = horizon - unit * (theme === 'tide' ? .36 : .176);
    const r = unit * (theme === 'tide' ? .094 : theme === 'sunset' ? .208 : .139);
    glow(c, warm ? '#ffab50' : '#88dcff', x,y,r*4,r*4,.95);
    glow(c, '#fff8dc', x,y,r*1.65,r*1.65,.76);
    c.fillStyle = warm ? vertical(c, y-r,y+r,'#ffffea','#fff7bf','#ffb752') : '#efffff';
    disc(c,x,y,r);
    // Scattered, backlit banks of clouds. A thin underside catches the sun.
    for (let i = 0; i < (tile ? 9 : 34); i++) {
      const u = noise(i*4+4);
      const z = noise(i*4+2);
      const length = (.07+.31*z)*unit;
      const base = horizon * (.16+.82*noise(i*4+103));
      c.globalAlpha = (.16 + .42*z) * (Math.abs(u-.5) < .12 ? .28 : 1);
      c.fillStyle = vertical(c, base-length*.18,base+1, warm ? '#7d284d' : '#1b427e',
        warm ? '#e56460' : '#547db1', warm ? '#ffbd72' : '#a1d7ed');
      c.beginPath();
      for (let k = 0; k <= 26; k++) {
        const a = k/26;
        const profile = Math.sin(Math.PI*a) * (.34 + .42*Math.cos(k*.51+i) + .48*noise(i*82+k));
        c.lineTo(u*w+(2*a-1)*length, base - Math.abs(profile)*length*.125);
      }
      c.lineTo(u*w,base+length*.012);
      c.fill();
    }
    c.globalAlpha = 1;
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
  if (theme === 'neon') return skyline(scene);
  const snowy = theme === 'aurora' || theme === 'galaxy';
  const count = Math.ceil(Math.min(1150,w*1.3));
  for (let i = 0; i < 4; i++) {
    const col = hills[theme][i];
    const seed = { aurora: 374, galaxy: 818, sunset: 39, blossom: 647, tide: 852 }[theme] + i*120;
    const points: number[] = [];
    c.beginPath();
    c.moveTo(-w*.05,horizon);
    for (let k = 0; k <= count; k++) {
      const t = k/count*1.1-.05;
      const edge = Math.abs(2*t - 1);
      const slope = (.19 + .1*i) * edge**1.55 + .11 - .081*i;
      const z = ridge(t*(5+i),seed) * (snowy ? .235 : .125) * Math.min(1,.32+edge*1.5);
      const y = Math.min(horizon+.3, horizon - unit * (slope + z) * (theme === 'tide' ? .62 : 1));
      points.push(y);
      c.lineTo(t*w,y);
    }
    c.lineTo(w*1.05,horizon);
    c.fillStyle = vertical(c, horizon-unit*.4,horizon,col,col,hills[theme][Math.max(0,i-1)]);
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
  if (theme === 'blossom' && !scene.field) gate(c,w*.45,horizon,unit*.217);
}

function skyline({ c, w, horizon, unit, tile }: Scene) {
  glow(c, '#16aaff',w*.23,horizon,w*.52,unit*.55,.81);
  glow(c, '#ff2bac',w*.73,horizon,w*.39,unit*.47,.76);
  for (let j = 0; j < 3; j++) {
    const pitch = Math.max(3,unit*(.024+.025*j));
    for (let k = -2; k <= w/pitch+2; k++) {
      const seed = k*13+j*264+27;
      const x = k*pitch;
      const a = noise(seed);
      const height = unit*(.105 + .11*(2-j) + .365*a**3) * (.48+.6*Math.abs(x/w-.5)*2);
      const y = horizon-height;
      const width = pitch*(.73+.46*noise(seed+1));
      const color = ['#f741b3','#53d8ff','#6d7aff','#fc865d'][Math.floor(noise(seed+2)*4)];
      c.fillStyle = ['#3b2361','#171645','#090b24'][j];
      c.fillRect(x,y,width,height);
      c.fillRect(x+width*.25,y-height*.08,width*.5,height*.1);
      if (a > .64) {
        c.fillRect(x+width*.48,y-height*.31,1,height*.31);
        c.fillStyle = '#ff667d';
        c.fillRect(x+width*.48,y-height*.31,1.6,1.6);
      }
      c.fillStyle = color;
      c.globalAlpha = .65;
      c.fillRect(x,y,width,1);
      if (j && a > .36) {
        c.fillRect(x,y,Math.max(1,width*.055),height*.82);
        glow(c, color,x,y+height*.38,width*.47,height*.72,.83);
      }
      const rows = Math.min(39, Math.floor(height/Math.max(2.5,width*.14)));
      for (let row = 1; row < rows; row++) {
        c.globalAlpha = noise(seed+row*27)*.8;
        for (let col = 0; col < (tile ? 1 : 4); col++) {
          if (noise(row*7+col+seed) > .5) c.fillRect(x+width*(.15+col*.208),y+height*row/rows,
            tile ? width*.5 : width*.104,Math.max(.55,height/rows*.35));
        }
      }
      c.globalAlpha = 1;
    }
  }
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
  for (let i = 0; i < 12; i++) {
    const dx = (i%2 ? 1 : -1) * (.22+.36*noise(i+77));
    const dy = .64*noise(i+81)-.25;
    const curve = .48 + noise(i)*.49;
    c.beginPath();
    for (let k = 0; k <= 26; k++) {
      const t = k/26;
      c.lineTo(dx*t,dy*t-curve*t*(1-t));
    }
    for (let k = 26; k >= 0; k--) {
      const t = k/26;
      const tooth = (.025 + (k%2 ? .021 : .11)*noise(i*31+k))*Math.sin(t*Math.PI);
      c.lineTo(dx*t+Math.sign(dx)*tooth*.26,dy*t-curve*t*(1-t)+tooth);
    }
    c.fill();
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
    c.lineTo(x+dx*.6,y+dy*.46);
    c.lineTo(x+dx,y+dy);
    c.stroke();
    if (n > 0) {
      branch(x+dx,y+dy,a+noise(seed)*.67-.27,length*.76,n-1,seed*3+1);
      branch(x+dx*.62,y+dy*.47,a-.43-noise(seed+22)*.72,length*.68,n-1,seed*3+2);
      branch(x+dx*.91,y+dy*.91,a+.55+noise(seed+55)*.42,length*.57,n-1,seed*3+3);
    } else {
      for (let i=0; i<10; i++) {
        const t = seed*52+i;
        const r = .006+noise(t)*.017;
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

export function foreground({ c, w, h, unit, theme, field }: Scene) {
  if (theme === 'sunset') {
    palm(c,w*.09,h,unit*.79,1);
    palm(c,w*.874,h,unit*.49,-1);
    palm(c,w*.91,h,unit*.65,-1);
  } else if (theme === 'blossom') {
    cherry(c,-.035*w,h*(field ? .56 : .29),Math.min(unit*1.28,w*.43),1);
    cherry(c,w*1.035,h*(field ? .45 : .28),Math.min(unit*1.14,w*.36),-1);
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
