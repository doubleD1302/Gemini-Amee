import { disc, dust, glow, makeCanvas, context2d, noise, tau, vertical, type Scene } from './art';

export function stars({ c,w,h,s,unit,low,max,theme }: Scene) {
  c.fillStyle = '#ffffff';
  for (let i=0; i<(low ? 14 : max ? 80 : 39); i++) {
    const p = dust[i];
    const light = .5+.49*Math.sin(i + s.phase*(.52+p.speed));
    const r = Math.max(.42,unit*.003) * (.5+p.z) * (.3+light+.42*s.high+1.27*s.shimmer*p.z);
    const x = p.x*w, y = h*p.y*(theme === 'galaxy' ? 1 : .61);
    c.globalAlpha = light;
    disc(c,x,y,r*.62);
    if (p.z > .66) {
      glow(c,'#93d5ff',x,y,r*7,r*7,.75);
      c.fillRect(x-r*2,y-.28,r*4,.56);
      c.fillRect(x-.28,y-r*3,.56,r*6);
    }
  }
  if (theme === 'galaxy' && !low) {
    // Very slow foreground drift gives the distant nebula a sense of depth.
    for (let i=0;i<(max ? 210 : 126);i++) {
      const p = dust[i+80];
      const x = w*((p.x+s.phase*(.002+p.speed*.004))%1);
      const y = h*p.y;
      c.globalAlpha = (.27+.23*Math.sin(s.phase*1.66+i))+.35*s.shimmer;
      disc(c,x,y,.52+p.z*unit*.0013);
    }
  }
  if (!low) {
    for (let i=0; i<3; i++) {
      const t = (s.phase*(.041+i*.008) + i*.324+.083) % 1;
      if (t > .23) continue;
      const x = w*(.25+.27*i) - unit*t*2.2;
      const y = h*(.03+.09*i) + unit*t*1.31;
      const length = unit*(.12+.14*s.high);
      const trail = c.createLinearGradient(x,y,x+length,y-.596*length);
      trail.addColorStop(0,'#e4faff');
      trail.addColorStop(1,'#b2e4ff00');
      c.globalAlpha = Math.sin(t*Math.PI/.23);
      c.lineWidth = Math.max(.65,unit*.002);
      c.strokeStyle = trail;
      c.beginPath();
      c.moveTo(x,y);
      c.lineTo(x+length,y-.596*length);
      c.stroke();
      glow(c,'#b3e8ff',x,y,unit*.027,unit*.027,.9);
    }
  }
  c.globalAlpha = 1;
}

// A curtain is a folded sheet seen edge-on. At folds the beams overlap,
// producing the bright compressed pleats without blurring the entire scene.
function beam(colors: string[]) {
  const canvas = makeCanvas(24,192);
  const c = context2d(canvas)!;
  c.fillStyle = vertical(c,0,192,...colors);
  c.fillRect(0,0,24,192);
  c.globalCompositeOperation = 'destination-in';
  const mask = c.createLinearGradient(0,0,24,0);
  mask.addColorStop(0,'#0000');
  mask.addColorStop(.5,'#000');
  mask.addColorStop(1,'#0000');
  c.fillStyle = mask;
  c.fillRect(0,0,24,192);
  return canvas;
}
const curtains = [
  beam(['#9230ff00','#9835ff40','#4953fd96','#468dffbb','#5244fc00']),
  beam(['#4a57ff00','#357bfc18','#28bdca40','#1de59864','#22ffa48c','#5fffabd0','#22ffa4fe','#23eb9500']),
];

export function aurora({ c,w,h,s,low,max,tile }: Scene) {
  const steps = tile ? 82 : Math.min(low ? 105 : max ? 480 : 310, Math.ceil(w*.55));
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let j = 0; j < 2; j++) {
    const a = s.phase * (j ? .37 : -.23);
    const offset = j*.12;
    c.save();
    const skew = j ? -.17 : .24;
    c.transform(1,0,skew,1,-skew*h*.4,0);
    for (let i=0; i<=steps; i++) {
      const t = i/steps;
      const u = t*1.42-.21;
      const fold = 13*u + a + j*2;
      const curl = .038*Math.sin(fold) + .012*Math.sin(fold*2.12 - .43*a);
      const x = w*(u+curl);
      const y = h*(.321 + offset + .104*Math.sin(7.1*u+a*.76+j) + .065*Math.cos(fold*1.6) + .46*curl);
      const band = s.bands[Math.floor(t*47)];
      const front = Math.abs(u-.5)*1.6;
      const wave = Math.max(0,1-6*Math.abs(front-s.ripple))*s.impact*(1-s.ripple**4);
      const lift = .055*h*(s.kick+wave);
      const top = h*(.29 + .25*s.bass + .18*band + .15*Math.cos(fold*.74) + .18*s.pulse+.3*wave);
      const size = w/steps*(6.1+1.15*Math.cos(1.81*fold));
      c.globalAlpha = (j ? .37 : .16) * (.73 + .35*s.mid + .76*s.kick + wave + .47*band) *
        (.46+.54*noise(i*3+8)) * (.82+.18*Math.cos(fold*6+a));
      c.drawImage(curtains[j],x-size*.5,y-top-lift,size,top+lift*.61);
    }
    c.restore();
  }
  c.restore();
}

// The far side of the accretion disk bends up around the shadow.
// The near side crosses in front, with hotter, faster material near the core.
export function blackHole({ c,w,h,s,unit,low,max }: Scene) {
  const r = unit * .168 * (1 + .036*s.bass + .084*s.pulse);
  c.save();
  c.translate(w*.5,h*.478);
  glow(c,'#7a58fd',0,0,w*.94,h*.87,.08+.08*s.mid+.19*s.snare);
  c.rotate(-.185 + .024*Math.sin(s.phase*.24));
  glow(c,'#e04f77',0,0,r*(4.1+s.pulse),r*3.5,.44+.47*s.pulse);
  glow(c,'#ff9658',0,0,r*2.1,r*1.89,.95);
  glow(c,'#ffde90',0,0,r*1.46,r*1.42,.94);
  c.fillStyle = '#03020c';
  disc(c,0,0,r);
  c.strokeStyle = '#fff7cc';
  c.lineWidth = r*.035;
  c.stroke();
  c.globalCompositeOperation = 'lighter';
  for (let i=0; i<(low ? 31 : 109); i++) {
    const p = dust[i];
    const z = p.z**1.6;
    const a = Math.PI*(1+p.x*.74);
    c.globalAlpha = (.12+.65*s.bands[i%48]+s.snare*.49)*(1-z)**2;
    c.strokeStyle = i%3 ? '#ff7849' : '#ffe0a4';
    c.lineWidth = r*(.005+p.speed*.036);
    c.beginPath();
    c.ellipse(0,0,r*(1.03+z*1.28),r*(1.02+z*.55),0,a,Math.min(tau,a+.27+p.y*1.77));
    c.stroke();
  }
  c.globalAlpha = 1;
  glow(c,'#ff6140',0,0,r*(5.7+s.kick*2),r*(.64+.49*s.kick),.81);
  glow(c,'#ffd188',0,0,r*4.8,r*.27,.9);
  glow(c,'#fff7cc',0,0,r*3.3,r*.085,1);
  c.scale(1,.097);
  for (let i=0; i<(low ? 40 : max ? 188 : 106); i++) {
    const p = dust[i];
    const orbit = 1.16+p.x*p.x*4.7;
    const wave = s.impact*Math.max(0,1-Math.abs(s.ripple-p.x)*6)*(1-s.ripple**4);
    const angle = p.y*tau + s.phase*2.35/Math.pow(orbit,1.5);
    const visible = .5+.5*Math.sin(angle);
    c.globalAlpha = Math.min(1,(.15+.73*visible+wave) * (1-p.x*.76));
    c.strokeStyle = i%3 === 0 ? '#ffae65' : i%3 === 1 ? '#c162ff' : '#ff6350';
    c.lineWidth = r*(.019+.084*p.z*(1+s.high+s.shimmer)+.24*wave);
    c.beginPath();
    c.arc(0,0,r*orbit,angle,angle+.09+.8*p.speed);
    c.stroke();
  }
  c.restore();
}

export function birds({ c,w,h,unit,s }: Scene) {
  c.strokeStyle = '#421631';
  for (let i=0; i<7; i++) {
    const p = dust[i];
    const t = (.25+p.x*.28+s.phase*.018)%1;
    const x = w*t, y = h*(.23+.15*p.z+.035*Math.sin(t*21));
    const size = unit*(.007+.01*p.y);
    const flap = .36+.55*Math.sin(s.phase*4.1+i);
    c.lineWidth = Math.max(.6,size*.19);
    c.beginPath();
    c.moveTo(x-size,y-flap*size);
    c.quadraticCurveTo(x-size*.4,y-size*.48,x,y);
    c.quadraticCurveTo(x+size*.4,y-size*.48,x+size,y-flap*size);
    c.stroke();
  }
}
