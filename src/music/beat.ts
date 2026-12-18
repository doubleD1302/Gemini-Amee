import { disc, dust, glow, tau, themes, type Scene } from './art';
import { petal } from './landscape';

// The centre of the field is masked for text. Put the response at both
// shores there, and at the focal point of the full landscape in the preview.
export function accents(sc: Scene) {
  const { c, w, h, horizon, unit, field, theme, s, tile } = sc;
  if (tile || s.reduced || (s.ripple >= 1 && s.previousRipple >= 1)) return;
  const focus = theme === 'blossom' ? .57 : theme === 'tide' ? .61 : .5;
  const y = field ? horizon : theme === 'galaxy' ? h*.422 :
    theme === 'sunset' ? horizon - unit*.176 : theme === 'aurora' ? h*.44 : horizon;
  for (let i = 0; i < (field ? 2 : 1); i++) {
    c.save();
    c.translate(w*(field ? (i ? .913 : .087) : focus), y);
    const scale = field ? .57 : 1;
    c.scale(i ? -scale : scale, scale);
    burst(sc, s.previousRipple, s.previousImpact);
    burst(sc, s.ripple, s.impact);
    c.restore();
  }
}

function burst({ c, unit, theme, low, max }: Scene, age: number, strength: number) {
  if (age >= 1 || strength <= 0) return;
  const colors = themes[theme].colors;
  const t = 1 - (1-age)**2;
  const intensity = Math.min(1,age*18) * (1-age)**2 * strength;
  const n = low ? 9 : max ? 24 : 16;
  c.save();
  c.globalAlpha = intensity;
  c.lineWidth = Math.max(1,unit*.004);
  c.lineCap = 'round';
  c.strokeStyle = c.fillStyle = colors[2];
  switch (theme) {
    case 'aurora':
      // Paired luminous folds open along the curtains.
      for (const side of [-1, 1]) {
        for (let i = 0; i < n; i++) {
          const u = i/n;
          const x = unit*side*(.035 + .86*t + .22*u);
          const y = unit*(.04*Math.sin(7*u+side+6*t) - .13*t);
          const length = unit*(.09 + .25*Math.sin(Math.PI*u));
          glow(c,colors[1],x,y,unit*.045,length,.62);
          c.globalAlpha = intensity*(1-u);
          c.fillRect(x,y-length*.38,Math.max(.8,unit*.003),length*.66);
        }
        c.globalAlpha = intensity;
      }
      break;
    case 'galaxy':
      // An expanding inclined orbit with two counterposed comets.
      c.rotate(-.19);
      for (let i=0;i<2;i++) {
        const a = i*Math.PI + t*4;
        const r = unit*(.27+.67*t);
        c.strokeStyle = colors[i+1];
        c.beginPath();
        c.ellipse(0,0,r,r*.36,0,a-2.45,a);
        c.stroke();
        const x = r*Math.cos(a), y = r*.36*Math.sin(a);
        glow(c,colors[i+1],x,y,unit*.11,unit*.08,.94);
        disc(c,x,y,unit*.014);
      }
      break;
    case 'tide':
      // Droplets separate from the crest and fall back into the lake.
      for (let i=0;i<n;i++) {
        const p = dust[i];
        const x = (2*p.x-1)*unit*(.14+.71*t);
        const y = unit*(.72*t*t-(.55+.49*p.z)*t);
        const r = unit*(.006+.011*p.speed);
        c.beginPath();
        c.arc(x,y,r,0,tau);
        c.stroke();
        disc(c,x-r*.33,y-r*.32,r*.28);
      }
      break;
    case 'sunset':
      // Rays fan out from the solar disc.
      for (let i=0;i<n;i++) {
        const a = Math.PI*(i+.5)/n;
        const start = unit*(.205+.26*t);
        const end = start+unit*(.055+.16*dust[i].z);
        c.beginPath();
        c.moveTo(start*Math.cos(a),-start*Math.sin(a));
        c.lineTo(end*Math.cos(a),-end*Math.sin(a));
        c.stroke();
      }
      break;
    case 'blossom':
      for (let i=0;i<n;i++) {
        const p = dust[i];
        const angle = (p.x-.5)*2.86 + .36*t;
        const r = unit*(.06 + (.41 + .48*p.speed)*t);
        c.save();
        c.translate(Math.sin(angle)*r, -Math.cos(angle)*r+unit*.33*t*t);
        c.rotate(i+5*t);
        const size = unit*(.002+.003*p.z);
        c.scale(size*(.4+.6*Math.abs(Math.cos(i+4*t))),size);
        c.fillStyle = colors[i%3];
        c.fill(petal);
        c.restore();
      }
      break;
    case 'neon':
      // Equalizer columns light in sequence from the train line outwards.
      for (let i=-n;i<=n;i++) {
        const distance = Math.abs(i)/n;
        const bar = Math.max(0,1-3*Math.abs(distance-t));
        if (!bar) continue;
        const pitch = unit*.82/n;
        const height = unit*bar*(.11+.3*dust[i+n].z);
        c.fillStyle = colors[(i+n)%4];
        c.fillRect(i*pitch,-height,pitch*.62,height);
        c.fillRect(i*pitch,-height-unit*.024,pitch*.62,unit*.012);
      }
  }
  c.restore();
}
