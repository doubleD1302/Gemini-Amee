import type { Spectrum } from './audio';
import { dust, glow, layer, tau, themes, vertical, type Ctx, type MusicLevel, type Scene, type Theme } from './art';
import { foreground, mountains, petal, sky } from './landscape';
import { aurora, birds, blackHole, stars } from './skyMotion';
import { boat, water, waves } from './water';
import { accents } from './beat';

function petals({ c, w, h, unit, s, low, max }: Scene) {
  const wind = s.phase*.044;
  for (let i=0; i<(low ? 12 : max ? 82 : 41); i++) {
    const p = dust[i];
    const age = (p.y + wind*(.73+p.speed))%1;
    const a = tau*p.x + s.phase*(.65+p.z*.45);
    const scale = .12 + unit*.004*(.19+p.z**3);
    const x = p.x*w+unit*(.24*age + .106*Math.sin(a));
    const y = h*age + unit*.045*Math.cos(a);
    c.save();
    c.translate(x,y);
    c.rotate(a);
    c.scale(scale*Math.cos(a*.76),scale);
    c.globalAlpha = Math.sin(age*Math.PI);
    c.fillStyle = themes.blossom.colors[i%3];
    c.fill(petal);
    c.restore();
  }
}

function city({ c, w, h, horizon, unit, s, low, max }: Scene) {
  // Beacons in the skyline, with the bass at the vanishing point.
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i=0; i<32; i++) {
    const band = s.bands[Math.abs(i-16)*2];
    const x = (i+.5)*w/32;
    const color = themes.neon.colors[Math.floor(i/8)];
    const size = unit*(.042+.09*band);
    glow(c,color,x,horizon-.084*unit,size*.24,size*1.7,band);
  }
  c.restore();
  const track = horizon-h*.043;
  c.fillStyle = '#070c23';
  c.fillRect(0,track,w,h*.02);
  for (let i=0; i<15; i++) c.fillRect(i*w/15,track,unit*.017,horizon-track);
  const length = unit*.78;
  const x = ((s.phase*.108+.44)%1)*(w+2*length)-length;
  const trail = c.createLinearGradient(x-length,0,x,0);
  trail.addColorStop(0,'#fd247900');
  trail.addColorStop(1,'#ff386e');
  c.fillStyle = trail;
  c.fillRect(x-length,track-unit*.027,length,unit*.016);
  glow(c,'#ff257a',x-length*.43,track-unit*.025,length*.66,unit*.083,.91);
  c.fillStyle = '#fff0fc';
  for (let j=0; j<34; j++) c.fillRect(x-j*length*.018,track-unit*.027,length*.012,unit*.009);
  glow(c,'#40eeff',x,track-unit*.017,unit*.23,unit*.075,1);
  c.fillRect(x,track-unit*.021,length*.062,unit*.009);
  if (!low) {
    c.strokeStyle = '#accaee75';
    c.lineWidth = .68;
    c.beginPath();
    for (let i=0; i<(max ? 150 : 84); i++) {
      const p = dust[i];
      const y = (p.y+s.phase*(.52+.69*p.speed))%1;
      const x = w*p.x-unit*.12*y;
      const size = unit*(.017+p.z*.063);
      c.moveTo(x,y*h);
      c.lineTo(x-size*.12,y*h+size);
    }
    c.stroke();
  }
}

function panorama(sc: Scene) {
  const { theme, c, s, w, h, field, unit, horizon } = sc;
  layer(sc,'sky',sky);
  if (theme === 'aurora') aurora(sc);
  if (theme === 'aurora' || theme === 'galaxy' || theme === 'tide') stars(sc);
  if (theme === 'galaxy' && !field) blackHole(sc);
  if (theme === 'sunset') birds(sc);
  layer(sc,'land',mountains,.42);
  if (theme === 'neon') city(sc);
  accents(sc);
  // The intense part of each attack travels along the waterline.
  const flash = themes[theme].colors[2];
  glow(c,flash,w*.5,horizon,w*(.2+.38*s.pulse),unit*.042,.12+.52*s.pulse);
  water(sc);
  if (theme === 'tide') {
    if (!field) boat(sc);
    waves(sc);
  }
  if (theme === 'aurora' || theme === 'sunset' || theme === 'blossom') layer(sc,'front',foreground,1);
  if (theme === 'blossom') petals(sc);
  c.fillStyle = vertical(c,0,h,'#02041742','#00000000','#00000000','#00000000','#08051635');
  c.fillRect(0,0,w,h);
}

function margins({ c, theme, w, s, max, low }: Scene, height: number) {
  if (low) return;
  const colors = themes[theme].colors;
  const reach = Math.min(w*.075, max ? 108 : 64);
  const rain = theme === 'neon';
  const bloom = theme === 'blossom';
  const meteor = theme === 'galaxy';
  for (let i=0; i<(max ? 55 : 28); i++) {
    const p = dust[i];
    const life = (p.y+s.phase*(.035+.05*p.speed)*(rain ? 5 : meteor ? 2.6 : 1))%1;
    const wind = p.z*tau + s.phase*.65;
    const inset = meteor ? reach*(.28*p.x+.72*(1-life)) : reach*(.56+.39*Math.sin(wind))*p.x;
    const x = i%2 ? w-inset : inset;
    const y = 44+(height-44)*(rain || bloom ? life : 1-life);
    const color = colors[i%4];
    c.fillStyle = color;
    c.globalAlpha = Math.sin(life*Math.PI)*(.15+.57*p.z);
    if (bloom) {
      c.save();
      c.translate(x,y);
      c.rotate(wind);
      c.scale((.4+.5*p.z)*Math.cos(wind*.72),.4+.5*p.z);
      c.fill(petal);
      c.restore();
    } else if (rain) {
      c.fillRect(x,y,1,4+19*p.z);
    } else if (meteor) {
      const stretch = (max ? 1 : .61)*(.12+s.pulse+.5*s.high);
      const tail = stretch * (18+p.speed*57);
      const dx = (i%2 ? -1 : 1)*tail*.72*reach/Math.max(height-44,1);
      const trail = c.createLinearGradient(x,y,x+dx,y+tail);
      trail.addColorStop(0,'#fff4e3');
      trail.addColorStop(.16,color);
      trail.addColorStop(1,color+'00');
      c.strokeStyle = trail;
      c.lineWidth = 1.4;
      c.beginPath();
      c.moveTo(x,y);
      c.lineTo(x+dx,y+tail);
      c.stroke();
      glow(c,color,x,y,6,6,.86);
    } else {
      const size = .55+1.6*p.z;
      glow(c,color,x,y,size*5,size*5,.6);
      c.fillRect(x-size*.5,y-size*.5,size,size);
      if (theme === 'aurora' && p.z > .79) {
        c.fillRect(x-3,y,6,.65);
        c.fillRect(x,y-4,.65,8);
      }
    }
  }
  c.globalAlpha = 1;
}

export function drawScene(c: Ctx, w: number, height: number, s: Spectrum, theme: Theme, level: MusicLevel,
  view: 'hero' | 'tile' | 'field', pan = 0) {
  const field = view === 'field', tile = view === 'tile';
  const low = !tile && (level === 'low' || s.reduced);
  const max = !tile && !low && level === 'max';
  const h = field ? Math.min(height*.36,w*.29,340)*(low ? .46 : max ? 1 : .82) : height;
  const horizon = h * (theme === 'tide' ? .55 : theme === 'galaxy' ? .805 : .694);
  const sc = { c,w,h,unit: Math.min(h,w*.69),theme,horizon,s,field,tile,low,max,pan };
  c.save();
  if (field) c.translate(0,height-h);
  panorama(sc);
  if (field) {
    // Fade the landscape into the lower corners, keeping the reading column clear.
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = vertical(c,0,h,'#0000','#0002','#0008','#000e','#000');
    c.fillRect(0,0,w,h);
    const sides = c.createLinearGradient(0,0,w,0);
    for (const edge of [0,1]) {
      sides.addColorStop(edge,'#000');
      sides.addColorStop(Math.abs(edge-.16),'#000b');
      sides.addColorStop(Math.abs(edge-.36),'#0000');
    }
    c.fillStyle = sides;
    c.fillRect(0,0,w,h);
    c.globalCompositeOperation = 'source-over';
    c.translate(0,h-height);
    margins(sc,height);
  }
  c.restore();
}
