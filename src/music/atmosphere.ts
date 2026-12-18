import { context2d, makeCanvas, noise, disc, glow, type Scene } from './art';

// Repeatable value noise. Reuse the lattice across skies, moon and water.
const lattice = Float32Array.from({length: 65536}, (_, i) => noise(i) - .5);
export function haze(x: number, y: number) {
  const a = Math.floor(x), b = Math.floor(y);
  const i = (a + b*239) & 65535;
  const u = x-a, v = y-b;
  const tx = u*u*(3-2*u), ty = v*v*(3-2*v);
  const lo = lattice[i]*(1-tx) + lattice[(i+1)&65535]*tx;
  const hi = lattice[(i+239)&65535]*(1-tx) + lattice[(i+240)&65535]*tx;
  return lo*(1-ty) + hi*ty;
}

// Backlit banks of vapour. Sample the edge facing the light separately
// to pick out the fine rim of silver or gold along the underside.
export function clouds({ c,w,horizon,theme,tile }: Scene) {
  if (tile) return;
  const sea = theme === 'tide', pink = theme === 'blossom', daylight = theme === 'mill';
  const width = Math.ceil(Math.min(w,790)), height = Math.ceil(Math.min(horizon,320));
  const surface = makeCanvas(width,height);
  const g = context2d(surface)!;
  const pixels = g.createImageData(width,height);
  const {data} = pixels;
  const base = daylight ? [154,203,234] : sea ? [17,39,82] : pink ? [121,60,103] : [99,34,78];
  const rim = daylight ? [255,255,241] : sea ? [163,217,242] : [255,185,125];
  const previous = new Float32Array(width);
  for (let row=height-1;row>=0;row--) {
    const y = row/height;
    for (let col=0;col<width;col++) {
      const x = col/width;
      const u = 7*x + (sea ? 21 : pink ? 55 : 0), v = y*(4+7*y);
      let density = 0;
      for (let f=1;f<=32;f*=2) density += haze(u*f,v*f)*f**(-.79);
      const d = density + .11 - .3*Math.abs(2*x-1) + .15*(1-y);
      const light = Math.min(1,.54+d*1.1+Math.max(0,previous[col]-d)*2.4);
      previous[col] = d;
      if (d > .04) continue;
      const at = (row*width+col)*4;
      for (let j=0;j<3;j++) data[at+j] = base[j]+(rim[j]-base[j])*light;
      data[at+3] = 189*Math.min(1,(.04-d)*11)*(.49+.51*y);
    }
  }
  g.putImageData(pixels,0,0);
  c.drawImage(surface,0,0,w,horizon);
}

export function nebula({ c,w,h,unit,tile }: Scene) {
  c.fillStyle = '#030414';
  c.fillRect(0,0,w,h);
  const width = Math.min(860,Math.ceil(w)), height = Math.min(520,Math.ceil(h));
  const surface = makeCanvas(width,height);
  const g = context2d(surface)!;
  const image = g.createImageData(width,height);
  for (let i=0;i<width*height;i++) {
    const x = i%width/width, y = Math.floor(i/width)/height;
    const u = x*4+28, v = 2.4*y;
    let cloud = 0, filaments = 0;
    for (let k=1;k<=32;k*=2) {
      const gas = haze(u*k+.8*cloud,v*k+.76*cloud);
      cloud += gas/k**.82;
      filaments += (.27-Math.abs(gas))/k**.51;
    }
    const d = y-.81+.68*x+.39*cloud;
    const light = Math.exp(-d*d*21) * Math.max(0,.52+filaments*1.29+cloud);
    const dust = Math.min(1,.25+Math.abs(d)*5);
    const heat = Math.max(0,.24+.72*cloud+.65*x);
    const p = i*4;
    image.data[p] = 3 + light*dust*(28+112*heat);
    image.data[p+1] = 5 + light*dust*(31+25*heat);
    image.data[p+2] = 19 + light*dust*(163-58*heat);
    image.data[p+3] = 255;
  }
  g.putImageData(image,0,0);
  c.drawImage(surface,0,0,w,h);
  c.globalCompositeOperation = 'lighter';
  for (let i=0;i<(tile ? 90 : 5100);i++) {
    const x = noise(i*5), y = noise(i*5+1), r = noise(i*5+2)**10;
    c.globalAlpha = .21+noise(i*5+3)*.69;
    c.fillStyle = i%3 ? '#9ab3fc' : '#ffd4bc';
    disc(c,w*x,h*y,.35+unit*.00194*r);
    if (r>.78) glow(c,i%3 ? '#7086ee' : '#ff8b67',w*x,h*y,unit*.013,unit*.013,.62);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
}
