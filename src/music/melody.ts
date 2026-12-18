import { disc, dust, glow, gradient, tau, themes, vertical, type MusicLevel, type Theme } from './art';
import type { Spectrum } from './audio';
import { petal } from './landscape';

type Ctx = CanvasRenderingContext2D;
type Strip = {
  c: Ctx; w: number; h: number; s: Spectrum; ink: CanvasGradient;
  signal: Float32Array; energy: Float32Array; phase: number; detail: number;
};

// Average adjacent samples before drawing. Trigger on a rising crossing of
// the low-passed signal so small treble fluctuations don't move the whole line.
const points = 144;
function sample(signal: Float32Array, energy: Float32Array, raw: Float32Array, s: Spectrum, gain: number, blend: number) {
  const pcm = s.waveform;
  const span = pcm ? Math.floor(pcm.length * .75 / points) : 0;
  let offset = 0;
  if (pcm && span) {
    let total = 0;
    const limit = pcm.length - span * points;
    for (let i = 0; i < limit; i++) {
      const prev = total;
      total += pcm[i] - (i >= 32 ? pcm[i-32] : 0);
      if (i >= 32 && prev <= 0 && total > 0) { offset = i-16; break; }
    }
  }
  let power = 0;
  for (let i = 0; i < points; i++) {
    let sum = 0;
    if (pcm) for (let k=0; k<span; k++) sum += pcm[offset++];
    raw[i] = span ? sum/span : 0;
    power += raw[i]*raw[i];
  }
  // Bounded compression preserves the shape of loud chords and leaves
  // actual silence flat. Interpolate the 48 bands between their centres.
  const scale = gain*8/(1+6*Math.sqrt(power/points));
  for (let i=0;i<points;i++) {
    const filtered = .54*raw[i]+.23*(raw[Math.max(0,i-1)]+raw[Math.min(points-1,i+1)]);
    signal[i] += (Math.tanh(scale*filtered)-signal[i])*blend;
    const f = Math.max(0,(i-1)/3), b = Math.floor(f), next = Math.min(47,b+1);
    const t = f-b;
    const band = s.bands[b]*(1-t)+s.bands[next]*t;
    const peak = s.peaks[b]*(1-t)+s.peaks[next]*t;
    energy[i] = .63*band+.17*peak+.1*(s.bands[Math.max(0,b-1)]+s.bands[Math.min(47,b+2)]);
  }
}

function curve(c: Ctx, w: number, y: Float32Array) {
  const dx = w / (points-1);
  c.beginPath();
  c.moveTo(0,y[0]);
  for (let i=1; i<points-1; i++) c.quadraticCurveTo(i*dx,y[i],(i+.5)*dx,(y[i]+y[i+1])*.5);
  c.lineTo(w,y[points-1]);
}

// Layered strokes keep the halo local to the curve without a full canvas blur.
function light(c: Ctx, ink: CanvasGradient | string, width: number, alpha = 1) {
  c.strokeStyle = ink;
  c.lineWidth = width*6.5;
  c.globalAlpha = alpha*.076;
  c.stroke();
  c.lineWidth = width*2.8;
  c.globalAlpha = alpha*.24;
  c.stroke();
  c.lineWidth = width;
  c.globalAlpha = alpha;
  c.stroke();
  if (width>=1.25) {
    c.lineWidth=width*.44;
    c.strokeStyle='#ffffff';
    c.globalAlpha=.74*alpha;
    c.stroke();
    c.lineWidth=width;
    c.strokeStyle=ink;
  }
  c.globalAlpha = 1;
}

// Follow the two most recent attacks independently. The two fronts travel
// along the actual contour, including when a second kick overlaps the first.
function accents({c,w,h,s,detail,energy,phase}: Strip, y: Float32Array, theme: Theme) {
  const colors=themes[theme].colors;
  const dx=w/(points-1);
  c.globalAlpha=1;
  c.globalCompositeOperation='lighter';
  const stride=detail===2 ? 1 : 2;
  for (let i=1;i<48;i+=stride) {
    const k=i*3+1, value=energy[k], p=dust[i];
    if (value<.065) continue;
    const x=k*dx, r=h*(.16+.37*value);
    glow(c,colors[i%4],x,y[k],r*1.54,r,.18+.26*value);
    if (detail && (s.peaks[i]>.4 || s.shimmer>.14)) {
      const age=(p.z+phase*(.32+p.speed*.26))%1;
      const py=y[k]+(i%2 ? 1 : -1)*h*age*(.14+.22*s.peaks[i]);
      c.globalAlpha=Math.sin(age*Math.PI)*Math.min(1,.24+s.peaks[i]+s.shimmer);
      c.fillStyle=colors[2];
      disc(c,x+age*(p.x-.5)*h*.24,py,.45+h*.022*(value+s.shimmer));
      c.globalAlpha=1;
    }
  }
  if (!detail) return;
  for (let j=0;j<2;j++) {
    const t=j ? s.previousRipple : s.ripple;
    const strength=(j ? s.previousImpact : s.impact)*(1-t);
    if (strength<.015) continue;
    for (const side of [-1,1]) {
      const f=(.5+side*.48*(1-(1-t)**1.7))*(points-1);
      const k=Math.floor(f), x=f*dx, top=y[k]+(y[k+1]-y[k])*(f-k);
      const r=h*(.36+.47*strength);
      glow(c,colors[side>0 ? 3 : 0],x,top,r*2.7,r,strength);
      glow(c,colors[2],x,top,r*1.89,r*.16,strength);
      c.fillStyle='#ffffff';
      c.globalAlpha=Math.min(1,strength*1.6);
      disc(c,x,top,h*(.026+.043*strength));
      c.globalAlpha=1;
    }
  }
}

function aurora({c,w,h,s,ink,signal,energy,phase}: Strip, y: Float32Array) {
  for (let layer=2; layer>=0; layer--) {
    const axis = phase*(layer === 1 ? -1.15 : .9) + layer*1.9;
    for (let i=0;i<points;i++) {
      const t = i/(points-1);
      const fold = Math.sin(t*15+axis) + .44*Math.sin(t*27-axis*.7);
      y[i] = h*(.62 + fold*(.10+.057*s.bass) - energy[i]*.16 - signal[i]*(layer ? .066 : .21));
    }
    curve(c,w,y);
    light(c, layer === 2 ? '#aa8bff' : layer ? '#62dfff' : ink, layer ? 1 : 1.55, layer ? .68 : 1);
    c.lineTo(w,0); c.lineTo(0,0); c.closePath();
    c.fillStyle = vertical(c,0,h*.78,'#68adff00','#63ffd527','#61eaff08');
    c.fill();
    if (!layer) {
      c.fillStyle = ink;
      for (let i=0;i<points;i++) {
        const rise = h*(.12+.38*energy[i]+.16*s.pulse)*(.45+.55*dust[i].z);
        c.globalAlpha = .13+.42*energy[i];
        c.fillRect(i*w/(points-1),y[i]-rise,Math.max(.7,w/points*.24),rise);
      }
      c.globalAlpha = 1;
    }
  }
}

function galaxy({c,w,h,s,ink,signal,energy,phase}: Strip, y: Float32Array) {
  for (let i=0;i<points;i++) {
    const t = i/(points-1);
    y[i] = h*(.54+.12*Math.sin(11*t+phase)-.21*signal[i]-.085*energy[i]);
  }
  curve(c,w,y);
  light(c,ink,1.42,.98);
  for (let i=0;i<48;i++) {
    const p = dust[i], k = 3*i+1, x = k*w/(points-1);
    const r = (.56 + 1.65*s.peaks[i]) * Math.min(1,h/22);
    const dy = y[k] + h*(p.y-.5)*.65;
    c.fillStyle = '#fff4e7';
    c.globalAlpha = .3+.6*p.z;
    disc(c,x,dy,.38+r*.42);
    if (p.z>.72 || s.peaks[i]>.36) {
      glow(c,'#ffbb96',x,y[k],r*6,r*5,.8);
      disc(c,x,y[k],r*.84);
      c.fillRect(x-2*r,y[k]-.38,4*r,.76);
      c.fillRect(x-.39,y[k]-2.5*r,.78,5*r);
    }
  }
  c.globalAlpha = 1;
  c.save();
  c.translate(w*.5,h*.5);
  c.rotate(-.15);
  const r = h*(.24+.047*s.pulse);
  glow(c,'#ff915a',0,0,r*5.2,r*2.1,1);
  c.fillStyle = '#100a21';
  disc(c,0,0,r);
  light(c,'#ffddae',1);
  for (let j=0;j<2;j++) {
    const angle = phase*(j ? -.92 : 1.4) + j*3;
    const rx = r*(2.85+j*1.1), ry = r*(.42+j*.18);
    c.beginPath();
    c.ellipse(0,0,rx,ry,0,angle-4.7,angle);
    light(c,j ? '#d6b4ff' : '#ffc483',1,.85);
    c.fillStyle = '#fff';
    disc(c,rx*Math.cos(angle),ry*Math.sin(angle),h*.046);
  }
  c.restore();
}

function tide({c,w,h,s,signal,energy,phase}: Strip, y: Float32Array) {
  for (let j=2;j>=0;j--) {
    const a = phase*(1.3+j*.36)+j*2.2;
    for (let i=0;i<points;i++) {
      const t = i/(points-1);
      const swell = Math.sin(21*t-a)+.38*Math.sin(42*t-2*a+.5);
      y[i] = h*(.69-.087*j - (.11+.084*s.pulse)*swell - .17*energy[i] - signal[i]*(j ? .06 : .21));
    }
    curve(c,w,y);
    light(c,['#b6ffff','#40daff','#5595ff'][j],j ? 1 : 1.6);
    c.lineTo(w,h); c.lineTo(0,h);
    c.fillStyle = vertical(c,0,h,'#5dffe7be','#147dc298','#093b7411');
    c.fill();
  }
  c.strokeStyle = '#affeef';
  c.lineWidth = .92;
  for (let i=0;i<32;i++) {
    const p = dust[i], k = Math.floor(p.x*points);
    const age = (p.y+phase*(.25+p.speed*.36))%1;
    const x = p.x*w+age*h*.21;
    const top = y[k]-h*age*(.26+.34*energy[k]+.15*s.shimmer);
    c.globalAlpha = Math.sin(age*Math.PI)*.88;
    c.beginPath();
    c.arc(x,top,h*(.018+.043*p.z+.019*s.shimmer),0,tau);
    c.stroke();
  }
}

function sunset({c,w,h,s,ink,signal,energy,phase}: Strip, y: Float32Array) {
  const horizon = h*.71, x = w*.5, r = h*(.37+.07*s.pulse);
  glow(c,'#ff8043',x,horizon-r*.25,r*5.7,r*2.6,.95);
  c.fillStyle = vertical(c,horizon-r*1.4,horizon,'#fffbc8','#ffbd61','#ff6478');
  c.save();
  c.beginPath();
  c.arc(x,horizon-r*.34,r,0,tau);
  c.clip();
  c.fillRect(x-r,0,2*r,horizon-r*.48);
  for (let j=0;j<3;j++) c.fillRect(x-r,horizon-r*(.42-.16*j),2*r,r*.1);
  c.restore();
  for (let j=1;j>=0;j--) {
    for (let i=0;i<points;i++) {
      const t = i/(points-1), edge = Math.min(1,Math.abs(t-.5)*7);
      const ridge = .08+.09*j+.058*Math.cos(26*t+phase*.44+j*2)+.09*dust[i].y;
      y[i] = horizon - h*edge*(ridge+.31*energy[i]+.10*signal[i]);
    }
    curve(c,w,y);
    light(c,j ? '#ff7889' : ink,1.12,.92);
    c.lineTo(w,horizon); c.lineTo(0,horizon);
    c.fillStyle = j ? '#a3376291' : '#451946c9';
    c.fill();
  }
  for (let i=0;i<points;i++) y[i] = horizon - h*(.23*signal[i]+.018*Math.sin(i*.25+phase));
  curve(c,w,y);
  light(c,ink,1.4);
  c.fillStyle = '#ffe2a5';
  for (let i=0;i<26;i++) {
    const p = dust[i];
    const offset = Math.sin(phase*1.8+i);
    c.globalAlpha = .46+.32*offset;
    c.fillRect(x+r*((p.x-.5)*3+offset*.27),horizon+h*.27*p.y,r*p.z,.84);
  }
}

function blossom({c,w,h,s,ink,signal,energy,phase}: Strip, y: Float32Array) {
  for (let i=0;i<points;i++) {
    const a = i*.144+phase*.9;
    y[i] = h*(.63+.118*Math.sin(a)+.058*Math.cos(1.74*a)-.205*signal[i]-.18*energy[i]);
  }
  curve(c,w,y);
  light(c,ink,1.5);
  const clusters = Math.max(3,Math.min(11,Math.round(w/Math.max(54,h*1.48))));
  for (let i=0;i<clusters;i++) {
    const p = dust[i+3];
    const k = Math.floor((i+.3+.36*p.x)*points/clusters);
    const x = w*k/(points-1);
    const stem = h*(y[k]>.66*h || (i%2===0 && y[k]>.4*h) ? -.16 : .11);
    c.beginPath();
    c.moveTo(x-h*.32,y[k]);
    c.quadraticCurveTo(x,y[k]+stem*.2,x+h*.08,y[k]+stem);
    c.stroke();
    c.save();
    c.translate(x+h*.08,y[k]+stem);
    glow(c,'#fe70ac',0,0,h*.33,h*.33,.62+s.snare*.32);
    c.rotate(p.y*tau+phase*.3);
    const size = h*(.096+.062*p.z+.052*s.peaks[Math.floor(k/3)]+.042*s.pulse);
    c.scale(size/12,size/12);
    for (let j=0;j<5;j++) {
      c.rotate(tau/5);
      c.fillStyle = j%2 ? '#ff9ec3' : '#ffdae9';
      c.fill(petal);
    }
    c.fillStyle = '#ffc46b';
    disc(c,0,0,3.5);
    c.restore();
  }
  for (let i=0;i<21;i++) {
    const p = dust[i+29], age = (p.y+phase*(.084+.14*p.z))%1;
    c.save();
    c.translate(p.x*w+h*(age-.5)*1.3,age*h);
    c.rotate(i+age*5);
    c.globalAlpha = Math.sin(Math.PI*age);
    c.fillStyle = i%2 ? '#ff9cb8' : '#fff2dc';
    c.scale(h*.015,h*.014*(.42+.6*p.z));
    c.fill(petal);
    c.restore();
  }
}

function neon({c,w,h,s,ink,signal,energy}: Strip, y: Float32Array) {
  const base = h*.74, pitch = w/48, width = Math.min(pitch*.7,h*.22);
  c.fillStyle = ink;
  for (let i=0;i<48;i++) {
    const x = (i+.5)*pitch-width*.5;
    const level = .63*s.bands[i]+.37*energy[3*i+1];
    const height = h*(.055+.65*level);
    c.globalAlpha = .61;
    c.fillRect(x,base-height,width,height);
    c.globalAlpha = .98;
    const step=Math.max(2.4,h*.064);
    for (let j=step;j<height;j+=step) c.fillRect(x,base-j,width,step*.45);
    c.globalAlpha = .33;
    c.fillRect(x,base+h*.04,width,height*.27);
    c.globalAlpha = 1;
    c.fillRect(x,base-h*(.08+.64*s.peaks[i]),width,1.35);
  }
  for (let i=0;i<points;i++) y[i] = base-h*(.08+.34*signal[i]+.24*energy[i]+.08*s.pulse);
  curve(c,w,y);
  light(c,ink,2);
  c.lineWidth = .94; c.strokeStyle = '#edfcff'; c.stroke();
}

function forest({c,w,h,s,phase,signal,energy,ink}: Strip, y: Float32Array) {
  for (let i=0;i<points;i++) y[i] = h*(.69+.09*Math.sin(i*.12+phase)-.23*energy[i]-.19*signal[i]);
  curve(c,w,y);
  light(c,ink,1.38);
  c.lineTo(w,h); c.lineTo(0,h);
  c.fillStyle=vertical(c,0,h,'#84ff90a8','#2ac66708'); c.fill();
  c.fillStyle='#ffffc5';
  for (let i=0;i<48;i++) {
    const p=dust[i], k=i*3+1, a=phase*(.41+p.speed)+i;
    const x=w*k/points+h*.12*Math.sin(a);
    const top=y[k]-h*(.13+.17*p.y)*Math.cos(a*.8)-h*.05;
    const r=h*(.021+.024*p.z+.024*s.peaks[i]);
    glow(c,'#cdff36',x,top,r*6,r*6,.57+.29*Math.sin(a)+.26*s.shimmer);
    disc(c,x,top,r);
  }
}

function snow({c,w,h,s,phase,signal,energy,ink}: Strip, y: Float32Array) {
  for (let j=1;j>=0;j--) {
    for (let i=0;i<points;i++) {
      const slope=Math.abs(Math.sin(i*(j ? .096 : .17)+phase*.25+j));
      y[i] = h*(.84-j*.13-.24*energy[i]-(j ? .07 : .19)*signal[i]-.32*slope);
    }
    curve(c,w,y);
    light(c,j ? '#a4aaff' : ink,j ? 1 : 1.56,j ? .62 : 1);
    c.lineTo(w,h); c.lineTo(0,h);
    c.fillStyle=vertical(c,0,h,j ? '#a1bcff8f' : '#efffffd9','#a8c8ff0c'); c.fill();
  }
  c.strokeStyle='#ebfaff'; c.lineWidth=1;
  for (let i=0;i<37;i++) {
    const p=dust[i], t=(p.y+phase*(.09+.28*p.speed))%1;
    const x=p.x*w+h*.17*Math.sin(i+t*4), top=t*h;
    const r=h*(.023+.086*p.z**3+.025*s.shimmer);
    c.globalAlpha=Math.sin(t*Math.PI);
    c.beginPath();
    for (let j=0;j<3;j++) {
      const a=t*2+j*Math.PI/3, dx=r*Math.cos(a), dy=r*Math.sin(a);
      c.moveTo(x-dx,top-dy); c.lineTo(x+dx,top+dy);
    }
    c.stroke();
  }
}

function reef({c,w,h,s,phase,signal,energy,ink}: Strip, y: Float32Array) {
  for (let i=0;i<points;i++) y[i] = h*(.42+.1*Math.cos(phase+i*.22)-.13*energy[i]-.19*signal[i]);
  curve(c,w,y);
  light(c,ink,1.65);
  c.lineTo(w,h); c.lineTo(0,h);
  c.fillStyle=vertical(c,0,h,'#6bdef89a','#8144fa00'); c.fill();
  c.strokeStyle=ink;
  for (let i=0;i<48;i++) {
    const x=w*(i+.5)/48, top=y[i*3+1];
    const len=h*(.12+.15*dust[i].z+.29*s.peaks[i]+.07*s.pulse);
    const swing=h*.17*Math.sin(phase*2+i*.46);
    c.globalAlpha=.43+.52*s.bands[i];
    c.beginPath(); c.moveTo(x,top);
    c.bezierCurveTo(x+swing,top+len*.36,x-swing,top+len*.68,x,top+len);
    c.stroke();
    if (i%3===0) glow(c,'#82fff3',x,top+len,h*.24,h*.24,.9);
    c.fillStyle='#afffff'; disc(c,x,top+len,h*.026);
  }
}

function desert({c,w,h,s,phase,signal,energy}: Strip, y: Float32Array) {
  for (let j=0;j<3;j++) {
    for (let i=0;i<points;i++) {
      const a = i*.116-phase*.64+j*2;
      y[i]=h*(.44+.134*j+(.137+.04*s.pulse)*Math.sin(a)+.045*Math.sin(a*2)-.16*signal[i]-.19*energy[i]);
    }
    curve(c,w,y);
    light(c,['#ff8a69','#ffc176','#ffedb6'][j],1.26);
    c.lineTo(w,h); c.lineTo(0,h);
    c.fillStyle=vertical(c,0,h,'#ffcb77d6','#d85a3296','#6d193315'); c.fill();
  }
  c.fillStyle='#ffecb7';
  for (let i=0;i<36;i++) {
    const t=(dust[i].x+phase*(.12+.1*dust[i].speed))%1;
    c.fillRect(t*w,y[Math.floor(t*points)]-dust[i].z*h*.33,h*.08,1);
  }
}

function dawn({c,w,h,s,phase,signal,energy,ink}: Strip, y: Float32Array) {
  for (let i=0;i<points;i++) y[i]=h*(.748+.075*Math.cos(i*.12+phase)-.16*signal[i]-.15*energy[i]);
  curve(c,w,y);
  light(c,ink,1.4);
  for (let i=0;i<8;i++) {
    const k = i*18+9, x=w*k/points, r=h*(.08+.052*dust[i].z+.04*s.peaks[i*6]);
    const top = Math.max(r*1.08,y[k]-r*(2.35+.51*Math.sin(phase+i)));
    glow(c,'#ffad74',x,top,r*2.65,r*2.65,.58+.29*s.pulse);
    c.strokeStyle='#ffc597'; c.lineWidth=.8;
    c.beginPath(); c.moveTo(x,top+r); c.lineTo(x,y[k]); c.stroke();
    c.fillStyle=i%2 ? '#ff91a7' : '#ffcd80';
    disc(c,x,top,r);
    c.fillStyle='#fffae6'; c.beginPath(); c.ellipse(x,top,r*.32,r,0,0,tau); c.fill();
    c.fillRect(x-r*.27,top+r*1.28,r*.54,r*.32);
  }
}

function circuit({c,w,h,s,phase,signal,energy,ink,detail}: Strip, y: Float32Array) {
  const pitch=w/48;
  for (let i=0;i<points;i++) y[i]=h*(.61-.35*energy[i]-.21*signal[i]-.085*s.pulse);
  for (let row=detail ? 1 : 0;row>=0;row--) {
    c.beginPath();
    for (let i=0;i<48;i++) {
      const k=i*3+1, x=i*pitch;
      const top=row ? h*.94-y[k]*.54 : y[k];
      c.lineTo(x,top); c.lineTo(x+pitch*.68,top);
    }
    light(c,row ? '#12d2ff' : ink,row ? .8 : 1.55,row ? .53 : 1);
  }
  for (let i=0;i<48;i++) {
    const x=(i+.34)*pitch, k=3*i+1, t=(i/48+phase*.19)%1;
    c.fillStyle=ink;
    for (let j=0;j<1+Math.round(s.peaks[i]*3);j++) c.fillRect(x-pitch*.19,h*(.89-j*.066),pitch*.38,1.18);
    if (i%4===0) {
      disc(c,x,y[k],h*.061);
      c.fillStyle='#071d30'; disc(c,x,y[k],h*.035);
    }
    if (t<.19) {
      const power=Math.sin(t*Math.PI/.19);
      glow(c,'#63ffcf',x,y[k],h*.62,h*.42,power*.8);
      c.fillStyle='#f0ffb8'; disc(c,x,y[k],power*h*.052);
    }
  }
}

// Keep the contour continuous even on the narrow Inspector strip. The
// ornaments follow individual frequency bands at a lower spatial density.
function contour({c,w,h,s,phase,ink,energy,signal}: Strip, y: Float32Array, axis: number, ripple: number, cycles=3) {
  for (let i=0;i<points;i++) {
    const angle=cycles*tau*i/points;
    const drift=Math.sin(angle+phase)+.32*Math.sin(angle*1.7-phase*.48);
    const value=axis+ripple*drift-(.2+.08*s.pulse)*signal[i]-.22*energy[i];
    // Soft knees keep sharp transients inside the strip without flat peaks.
    y[i]=h*(value>.82 ? .82+.12*Math.tanh((value-.82)/.12)
      : value<.18 ? .18+.12*Math.tanh((value-.18)/.12) : value);
  }
  curve(c,w,y);
  light(c,ink,1.55);
  c.fillStyle=ink;
}

function lantern(strip: Strip, y: Float32Array) {
  const {c,w,h,phase,s}=strip;
  contour(strip,y,.446,.116,2);
  const spacing=w/h<10 ? 12 : 9;
  for (let i=spacing>>1;i<points;i+=spacing) {
    const x=w*i/(points-1), r=h*(.064+.032*s.peaks[i/3|0]);
    const top=Math.min(h-3.62*r,y[i]+h*(.087+.042*Math.cos(phase+i)));
    c.beginPath(); c.moveTo(x,y[i]); c.lineTo(x,top+3.5*r); c.stroke();
    glow(c,'#ff7b21',x,top+r,r*4,r*4,.82);
    c.fillStyle='#ff7740'; c.beginPath(); c.roundRect(x-r,top,2*r,2.5*r,r*.76); c.fill();
    c.fillStyle='#ffe495'; c.beginPath(); c.ellipse(x,top+r*1.25,.51*r,r*1.25,0,0,tau); c.fill();
    c.fillStyle='#ffb453'; c.fillRect(x-.56,top+2.44*r,1.12,r*1.18);
  }
}

function bamboo(strip: Strip, y: Float32Array) {
  const {c,w,h,energy,phase}=strip;
  contour(strip,y,.62,.13,2.4);
  for (let i=4;i<points;i+=8) {
    const x=w*i/points, r=h*(.18+.12*dust[i].z+.11*energy[i]);
    c.save(); c.translate(x,y[i]); c.rotate(.32*Math.sin(i+phase));
    for (let j=0;j<2;j++) {
      c.rotate(j ? .92 : -.86);
      c.beginPath(); c.moveTo(0,0);
      c.quadraticCurveTo(r*.5,-r*.36,r,r*.05);
      c.quadraticCurveTo(r*.45,r*.19,0,0); c.fill();
    }
    c.restore();
    if (i%24===4) {
      glow(c,'#a0ffdb',x,y[i],r*1.86,r*1.45,.63);
      c.beginPath(); c.ellipse(x,y[i],r*1.4,r*.36,0,0,tau);
      light(c,'#c1ffee',.81,.52);
    }
  }
}

function meteor(strip: Strip, y: Float32Array) {
  const {c,w,h,phase,s}=strip;
  contour(strip,y,.74,.054,1.7);
  for (let i=0;i<(strip.detail ? 19 : 9);i++) {
    const p=dust[i], t=(p.x+phase*(.054+.062*p.speed))%1, x=w*(1-t);
    const k=Math.floor((1-t)*(points-1)), a=(p.y+phase*.36)%1;
    const len=h*(.15+.21*p.z+.26*s.peaks[k/3|0]);
    const top=y[k]-(1-a)*h*.39;
    const tail=c.createLinearGradient(x,top,x+len*1.76,top-len);
    tail.addColorStop(0,'#f7fcff'); tail.addColorStop(.22,i%2 ? '#77dfff' : '#eeacff');
    tail.addColorStop(1,'#7195ff00');
    c.globalAlpha=Math.sin(a*Math.PI);
    c.fillStyle=tail;
    c.beginPath(); c.moveTo(x,top); c.lineTo(x+len*1.76,top-len); c.lineTo(x+h*.044,top+h*.017); c.fill();
    glow(c,'#8be9ff',x,top,h*.31,h*.26,.94);
    c.fillStyle='#efffff'; disc(c,x,top,h*.034);
  }
}

function crystal({c,w,h,signal,energy,ink,s,phase}: Strip, y: Float32Array) {
  const width=w/48;
  for (let i=0;i<points;i++) {
    y[i]=h*(.62-.36*energy[i]-.16*signal[i]-.073*s.pulse+.06*Math.cos(i*.21+phase));
  }
  const jewel=vertical(c,0,h,'#fdf8ff','#bf92ff','#553dca44');
  for (let i=0;i<48;i++) {
    const k=i*3+1, x=width*i, top=y[k]-h*(.045+.086*dust[i].z);
    const mid=x+width*(.39+.24*dust[i].x), base=h*.9;
    c.fillStyle=ink; c.globalAlpha=.85;
    c.beginPath(); c.moveTo(x,base); c.lineTo(mid,top); c.lineTo(x+width,base); c.fill();
    c.fillStyle=jewel;
    c.beginPath(); c.moveTo(mid,top); c.lineTo(x+width,base); c.lineTo(x+.36*width,base); c.fill();
    c.fillStyle='#e5fdff';
    c.beginPath(); c.moveTo(mid,top); c.lineTo(mid+width*.22,(base+top)*.5);
    c.lineTo(mid-width*.07,(base+top)*.52); c.fill();
    if (s.peaks[i]>.31) glow(c,'#b9f4ff',mid,top,h*.24,h*.23,.8);
  }
  curve(c,w,y);
  light(c,ink,1.4);
}

function mill(strip: Strip, y: Float32Array) {
  const {c,w,h,phase,s}=strip;
  contour(strip,y,.754,.068,1.5);
  c.lineTo(w,h); c.lineTo(0,h);
  c.fillStyle=vertical(c,0,h,'#ffda7eaa','#f8da6533','#55b97425'); c.fill();
  for (let i=8;i<points;i+=16) {
    const x=w*i/points,r=h*(.129+.07*s.peaks[i/3|0]), top=y[i]-r*1.54;
    glow(c,'#ffbe52',x,top,r*2.1,r*2.1,.53);
    c.fillStyle='#ffcb71';
    c.beginPath(); c.moveTo(x-r*.34,y[i]); c.lineTo(x,top-r*.3); c.lineTo(x+r*.34,y[i]); c.fill();
    c.save(); c.translate(x,top); c.rotate(phase*.91+i);
    c.fillStyle='#fffce3';
    for (let j=0;j<4;j++) {
      c.rotate(tau/4); c.fillRect(-.38,-r,.76,r); c.fillRect(0,-r,r*.32,r*.69);
    }
    c.fillStyle='#ff9063'; disc(c,0,0,r*.21);
    c.restore();
  }
}

function racer({c,w,h,phase,energy,signal,s,detail}: Strip, y: Float32Array) {
  const span=h*(.139+.032*s.bass);
  for (let i=0;i<points;i++) {
    y[i]=h*(.56+.104*Math.sin(i*.126-phase*1.72)-.15*energy[i]-.17*signal[i]);
  }
  curve(c,w,y);
  c.strokeStyle='#170b38cc'; c.lineWidth=span*2; c.stroke();
  c.save(); c.translate(0,-span);
  for (const color of ['#ff3997','#4ff8ff']) {
    curve(c,w,y); light(c,color,1.7);
    c.translate(0,span*2);
  }
  c.restore();
  c.setLineDash([w*.024,w*.021]); c.lineDashOffset=-phase*w*.18;
  curve(c,w,y); light(c,'#fff5e7',.94,.77);
  c.setLineDash([]);
  for (let j=0;j<(detail ? 4 : 2);j++) {
    const side=j%2 ? -1 : 1;
    const t=(j*.253+phase*(.146+.012*j))%1;
    const top=y[Math.floor(t*points)]+side*span;
    const color=side===1 ? '#39eaff' : '#ff3385';
    glow(c,color,w*t,top,h*.92,h*.36,1);
    c.beginPath();
    for (let i=0;i<=12;i++) {
      const u=Math.max(0,t-.096*(1-i/12));
      c.lineTo(w*u,y[Math.floor(u*points)]+side*span);
    }
    light(c,color,2.3,.84);
    c.fillStyle='#fffbd4'; disc(c,w*t,top,h*.045);
  }
}

function mushroom(strip: Strip, y: Float32Array) {
  const {c,w,h,s,phase}=strip;
  contour(strip,y,.786,.052,3.5);
  const count=w/h<11 ? 16 : 24;
  for (let i=0;i<count;i++) {
    const k=Math.floor((i+.5)*points/count), x=w*k/points, r=h*(.071+.044*dust[i].x+.042*s.peaks[k/3|0]);
    const top=y[k]-r*(1.7+.56*Math.cos(i+phase));
    c.fillStyle='#fff8db'; c.fillRect(x-.78,top,1.56,y[k]-top);
    const color=i%2 ? '#ff85c8' : '#69ffe7';
    glow(c,color,x,top,r*3.7,r*3.1,.68);
    c.fillStyle=color;
    c.beginPath(); c.arc(x,top,r,Math.PI,tau); c.fill();
    c.fillStyle='#ffffff'; disc(c,x+r*.27,top-r*.45,r*.21); disc(c,x-r*.39,top-r*.39,r*.14);
  }
}

function fireworks(strip: Strip, y: Float32Array) {
  const {c,w,h,s,phase,detail}=strip;
  contour(strip,y,.788,.043);
  const count=Math.min(14,Math.max(4,Math.round(w/(h*1.28))));
  for (let i=0;i<count;i++) {
    const k=Math.floor((i+.5)*points/count), x=w*k/points;
    const t=(dust[i].z+phase*.29)%1;
    const r=h*(.13+.083*dust[i].speed+.086*s.peaks[k/3|0])*(1-(1-t)**4);
    const top=Math.max(r*1.04,y[k]-h*(.26+.17*dust[i].x+.035*s.pulse));
    const color=themes.fireworks.colors[i%4], fade=Math.sin(Math.PI*Math.sqrt(t));
    const sparks=detail===2 ? 18 : 12;
    glow(c,color,x,top,r*1.8,r*1.8,.64*fade);
    c.beginPath();
    for (let j=0;j<sparks;j++) {
      const a=j*tau/sparks+i, dx=r*Math.cos(a), dy=r*Math.sin(a);
      const reach=j%2 ? .67 : 1;
      c.moveTo(x+dx*.19,top+dy*.19);
      c.quadraticCurveTo(x+dx*.66*reach,top+dy*.7*reach,x+dx*reach,top+dy*reach+r*t*t*.42);
    }
    c.strokeStyle=color; c.lineWidth=Math.max(.96,h*.024); c.globalAlpha=fade; c.stroke();
    c.fillStyle='#fff8ca'; disc(c,x,top,h*.034*fade);
    for (let j=0;j<3;j++) {
      c.globalAlpha=.48-.12*j;
      c.fillRect(x-h*.1*dust[i+j].x,y[k]+h*.048*j,h*.2*dust[i+j].x,1);
    }
    c.globalAlpha=1;
  }
}

const draw = {
  aurora, galaxy, tide, sunset, blossom, neon, forest, snow, reef, desert, dawn, circuit,
  lantern, bamboo, meteor, crystal, mill, racer, mushroom, fireworks,
};

export function createMelody(c: Ctx) {
  const signal = new Float32Array(points), energy = new Float32Array(points);
  const raw = new Float32Array(points), y = new Float32Array(points);
  let last = 0;
  return (w: number, h: number, s: Spectrum, theme: Theme, intensity: number, level: MusicLevel) => {
    if (!s.visibility || s.ambient) { last = 0; return; }
    const now = performance.now();
    sample(signal,energy,raw,s,intensity,last && !s.reduced ? 1-Math.exp(-(now-last)/38) : 1);
    last = now;
    const ink = gradient(c,w,themes[theme].colors);
    const detail = s.reduced || level==='low' ? 0 : level==='max' ? 2 : 1;
    const strip = {c,w,h,s,ink,signal,energy,detail,phase:s.reduced ? 0 : s.phase};
    c.save();
    c.lineCap = c.lineJoin = 'round';
    if (h<18) {
      // The Studio switch only has room for the signal itself.
      for (let i=0;i<points;i++) y[i]=h*(.63-.29*signal[i]-.32*energy[i]);
      curve(c,w,y);
      light(c,ink,1.27);
    } else {
      const padding=h*.052;
      c.translate(0,padding);
      strip.h=h-2*padding;
      draw[theme](strip,y);
      accents(strip,y,theme);
    }
    c.restore();
  };
}
