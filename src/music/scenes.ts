import type { Spectrum } from './audio';
import { dust, glow, layer, tau, themes, vertical, type Ctx, type MusicLevel, type Scene, type Theme } from './art';
import { foreground, mountains, petal, sky } from './landscape';
import { aurora, birds, blackHole, stars } from './skyMotion';
import { water } from './water';
import { beacon, rocks, surf } from './coast';
import { street } from './street';
import { nebula } from './atmosphere';
import { goldenHour, lanterns } from './beat';
import { circuit, dawn, desert, forest, reef, snow } from './landscapes';
import { lantern, bamboo, meteor, crystal, mill, racer, mushroom, fireworks } from './panoramas';

function petals({ c, w, h, unit, s, low, max }: Scene) {
  const wind = s.phase*.044;
  const gust = s.impact*Math.sin(Math.PI*s.ripple) + s.previousImpact*Math.sin(Math.PI*s.previousRipple);
  for (let i=0; i<(low ? 12 : max ? 82 : 41); i++) {
    const p = dust[i];
    const age = (p.y + wind*(.73+p.speed))%1;
    const a = tau*p.x + s.phase*(.65+p.z*.45);
    const scale = .095 + unit*.0032*(.19+p.z**3);
    const x = p.x*w+unit*(.17*age + .085*Math.sin(a) + .084*gust*p.z);
    const y = h*age + unit*.045*Math.cos(a);
    c.save();
    c.translate(x,y);
    c.rotate(a+gust*p.z*1.42);
    c.scale(scale*Math.cos(a*.76),scale);
    c.globalAlpha = Math.sin(age*Math.PI);
    c.fillStyle = themes.blossom.colors[i%3];
    c.fill(petal);
    c.restore();
  }
}

function panorama(sc: Scene) {
  const { theme, c, s, w, h, unit, horizon } = sc;
  switch (theme) {
    case 'forest': return forest(sc);
    case 'snow': return snow(sc);
    case 'reef': return reef(sc);
    case 'desert': return desert(sc);
    case 'dawn': return dawn(sc);
    case 'circuit': return circuit(sc);
    case 'lantern': return lantern(sc);
    case 'bamboo': return bamboo(sc);
    case 'meteor': return meteor(sc);
    case 'crystal': return crystal(sc);
    case 'mill': return mill(sc);
    case 'racer': return racer(sc);
    case 'mushroom': return mushroom(sc);
    case 'fireworks': return fireworks(sc);
  }
  if (theme === 'neon') return street(sc);
  if (theme === 'galaxy') {
    layer(sc,'night',nebula);
    stars(sc);
    blackHole(sc);
    return;
  }
  layer(sc,'sky',sky);
  if (theme === 'aurora') aurora(sc);
  if (theme === 'aurora' || theme === 'tide') stars(sc);
  if (theme === 'sunset') { goldenHour(sc); birds(sc); }
  layer(sc,'land',mountains,.42);
  if (theme === 'tide') beacon(sc);
  if (theme === 'blossom') lanterns(sc);
  // The intense part of each attack travels along the waterline.
  const flash = themes[theme].colors[2];
  glow(c,flash,w*.5,horizon,w*(.2+.38*s.pulse),unit*.042,.12+.52*s.pulse);
  water(sc);
  if (theme === 'tide') {
    surf(sc);
    layer(sc,'rocks',rocks, .7);
  }
  if (theme === 'aurora' || theme === 'sunset' || theme === 'blossom') layer(sc,'front',foreground,1);
  if (theme === 'blossom') petals(sc);
  c.fillStyle = vertical(c,0,h,'#02041742','#00000000','#00000000','#00000000','#08051635');
  c.fillRect(0,0,w,h);
}

export function drawScene(c: Ctx, w: number, height: number, s: Spectrum, theme: Theme, level: MusicLevel,
  view: 'hero' | 'tile', pan = 0) {
  const tile = view === 'tile';
  const low = !tile && (level === 'low' || s.reduced);
  const max = !tile && !low && level === 'max';
  const horizon = height * (theme === 'tide' ? .55 : theme === 'sunset' ? .642 : .694);
  c.save();
  panorama({ c,w,h:height,unit: Math.min(height,w*.69),theme,horizon,s,tile,low,max,pan });
  c.restore();
}
