import { disc, dust, glow, vertical, type Scene } from './art';

// Long translucent shafts originate at the sun and catch the edges of the
// cloud layer. Vary their intensity by register, keeping the sun stationary.
export function goldenHour({ c,w,horizon,unit,s }: Scene) {
  c.save();
  c.translate(w*.5,horizon-unit*.176);
  c.globalCompositeOperation = 'lighter';
  const r = unit*(.42+.37*s.pulse);
  glow(c,'#ff933c',0,0,r,r,.13+.41*s.pulse);
  glow(c,'#ffc469',0,unit*.12,w*.61,unit*.065,.13+.45*s.snare);
  c.fillStyle = vertical(c,0,-unit*.68,'#ffce8f','#ff805b00');
  for (let i=0;i<24;i++) {
    const p = dust[i];
    const x = (p.x-.5)*w*1.9;
    const width = (.008+.051*p.speed)*unit;
    c.globalAlpha = .018+.055*s.bands[i*2]+.15*s.kick*p.z+.1*s.shimmer*p.speed;
    c.beginPath();
    c.moveTo(0,0);
    c.lineTo(x-width,-unit*.68);
    c.lineTo(x+width,-unit*.68);
    c.fill();
  }
  c.restore();
}

// Paper lanterns strung between two banks. A drum strike travels down the
// cord, and the same highlights are then picked up by the water renderer.
export function lanterns({ c,w,horizon,unit,s,low }: Scene) {
  c.save();
  for (const side of [-1,1]) {
    c.save();
    c.translate(side===1 ? 0 : w,horizon);
    c.scale(side,1);
    const span = w*(side===1 ? .345 : .299);
    const cord = (t: number) => -unit*(.44*(1-t)+.18*t-.32*t*(1-t));
    c.strokeStyle='#2b112e';
    c.lineWidth=Math.max(.55,unit*.0025);
    c.beginPath();
    for (let i=0;i<=30;i++) c.lineTo(span*i/30,cord(i/30));
    c.stroke();
    c.fillStyle='#35152f';
    c.fillRect(span-unit*.004,-unit*.194,unit*.008,unit*.2);
    for (let i=0;i<7;i++) {
      const t = (i+.55)/7;
      const r = unit*(.029-.016*t);
      const arrival = (age: number, power: number) => power*Math.max(0,1-Math.abs(age-(1-t)*.78)*5);
      const wave = arrival(s.ripple,s.impact)+arrival(s.previousRipple,s.previousImpact);
      c.save();
      c.translate(span*t,cord(t));
      c.rotate(Math.sin(s.phase*.9+i)*.12+.21*wave);
      c.fillStyle = '#35102b';
      c.fillRect(-.06*r,0,.12*r,r*3.7);
      c.fillRect(-.4*r,.56*r,.8*r,2.64*r);
      c.fillStyle = vertical(c,r*.6,r*3.1,'#d63a39','#ffbd70','#bb263a');
      c.beginPath();
      c.ellipse(0,1.86*r,r,r*1.19,0,0,Math.PI*2);
      c.fill();
      glow(c,'#ffae46',0,1.9*r,r*4,r*4,.35+.46*wave+.18*s.mid);
      c.globalCompositeOperation = 'lighter';
      glow(c,'#ff9549',0,1.89*r,r*1.58,r*1.98,.37+.42*s.pulse+.16*wave);
      c.restore();
    }
    c.restore();
  }
  c.fillStyle='#ffe6a3';
  for (let i=0;i<(low ? 8 : 48);i++) {
    const p = dust[i];
    const a = s.phase*(.68+p.z)+i;
    const x = w*p.x+unit*.037*Math.sin(a);
    const y = horizon-unit*(.065+.24*p.y+.038*Math.cos(a));
    c.globalAlpha = Math.min(1,(.5+.47*Math.cos(a))*(.6+s.shimmer));
    disc(c,x,y,unit*(.001+.002*p.speed));
    glow(c,'#ffbc5d',x,y,unit*.027,unit*.027,.74);
  }
  c.restore();
}
