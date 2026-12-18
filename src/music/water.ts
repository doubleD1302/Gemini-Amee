import { context2d, disc, dust, glow, makeCanvas, tau, themes, vertical, type Ctx, type Scene } from './art';

const reflections = new WeakMap<Ctx, ReturnType<typeof makeCanvas>>();

// Mirror the actual sky and lights, sampled once into a smaller buffer.
// The distance between ripples and their displacement grow toward the viewer.
export function water({ c, w, h, horizon, unit, theme, s, low, tile, max }: Scene) {
  const depth = h - horizon;
  const width = Math.ceil(Math.min(960, w));
  const height = Math.ceil(depth);
  let image = reflections.get(c);
  if (!image || image.width !== width || image.height !== height) {
    image = makeCanvas(width,height);
    reflections.set(c,image);
  }
  const scale = c.getTransform().d;
  const line = Math.round(c.canvas.height-depth*scale);
  const span = Math.round(Math.min(horizon,depth*1.54)*scale);
  context2d(image)!.drawImage(c.canvas,0,line-span,c.canvas.width,span,0,0,width,height);
  const count = Math.min(low ? 20 : max ? 140 : 92,height);
  const overscan = Math.ceil(unit*.072);
  const land = theme === 'blossom' || theme === 'sunset';
  const front = s.ripple*(2-s.ripple);
  const impact = low || tile ? 0 : s.impact*Math.sin(Math.PI*s.ripple)*(max ? 1 : .64);
  c.save();
  c.translate(0,horizon);
  c.scale(1,-1);
  for (let i=0; i<count; i++) {
    const t = i/count;
    const u = (i+1)/count;
    const d = (u*u - t*t);
    const crest = Math.max(0, 1-Math.abs(t*t-front)*7);
    const shift = t * (.012+.023*s.bass+.013*s.pulse+.025*crest*impact) * unit *
      (Math.sin(i*2.6+s.phase*1.9) + .55*Math.cos(i*.73-s.phase*2.7));
    c.drawImage(image,0,(1-u*u)*height,width,d*height,shift-overscan,-u*u*depth,w+2*overscan,d*depth+.65);
  }
  c.restore();
  c.fillStyle = vertical(c,horizon,h,land ? '#7413342b' : '#01093b38',land ? '#200d2ed6' : '#020826e6');
  c.fillRect(0,horizon,w,depth);
  const path = theme === 'blossom' ? .57 : theme === 'tide' ? .61 : .5;
  if (!low && !tile && s.previousRipple < 1) {
    const age = s.previousRipple;
    highlights(age*(2-age), s.previousImpact*Math.sin(Math.PI*age)*(max ? 1 : .64));
  }
  if (impact > 0) highlights(front, impact);
  function highlights(front: number, impact: number) {
    // Broken specular highlights on the advancing wavefront, projected
    // onto the lake. The trailing arcs lag and fade as the radius grows.
    c.strokeStyle = themes[theme].colors[2];
    for (let j=0; j<3; j++) {
      const r = front*(1-j*.14);
      c.lineWidth = Math.max(.8,unit*.003)*(1-j*.2);
      c.beginPath();
      for (let i=0; i<52; i++) {
        const p = dust[i+j*52];
        const a = p.x*Math.PI;
        const rx = w*r*.59, ry = depth*r*(.94+.08*p.y);
        c.moveTo(path*w+rx*Math.cos(a), horizon+ry*Math.sin(a));
        c.ellipse(path*w,horizon,rx,ry,0,a,a+.006+.043*p.z);
      }
      c.globalAlpha = impact*(.68-.18*j);
      c.stroke();
    }
  }
  c.fillStyle = land ? '#ffefa6' : '#c3f6ff';
  for (let i=0; i<(tile ? 18 : low ? 48 : max ? 220 : 135); i++) {
    const p = dust[i];
    const z = (p.y + s.phase*(.02+.04*p.speed))%1;
    const a = s.phase*(1.3+p.speed)+i;
    const light = .5+.5*Math.sin(a*1.61);
    const width = unit*(.008+p.speed*.042)*z;
    const lit = land || theme === 'tide';
    const x = lit && i%2 ? path*w+(p.x-.5)*unit*(.19+.22*z) : p.x*w;
    c.globalAlpha = Math.sin(z*Math.PI) * light * (lit && i%2 ? .93 : .26);
    c.fillRect(x + Math.sin(a)*unit*.021-width*.5, horizon+z*z*depth, width, .58+unit*.003*z);
  }
  c.globalAlpha = 1;
}

export function boat({c,w,unit,horizon,s}: Scene) {
  const size = unit*.138;
  c.save();
  c.translate(w*.38,horizon+size*(.26+.038*Math.sin(s.phase*2)));
  c.scale(size,size);
  c.fillStyle = '#0b2a5488';
  c.beginPath();
  c.ellipse(0,.052,.59,.071,0,0,tau);
  c.fill();
  c.fillStyle = '#b9f7ff';
  for (let i = 0; i < 9; i++) {
    const t = (i/9 + s.phase*.32)%1;
    c.globalAlpha = .74*Math.sin(t*Math.PI);
    c.fillRect(.22+t*.8, .02+.07*Math.cos(i), .18, .012);
  }
  c.globalAlpha = 1;
  c.rotate(-.055+.061*Math.sin(s.phase*1.6));
  c.fillStyle = '#061938';
  c.beginPath();
  c.moveTo(-.55,-.11);
  c.lineTo(.55,-.12);
  c.lineTo(.36,.036);
  c.lineTo(-.41,.036);
  c.fill();
  c.fillRect(-.016,-1.12,.028,1.05);
  c.fillStyle = '#ccf8ff';
  c.beginPath();
  c.moveTo(-.043,-1.12);
  c.quadraticCurveTo(-.16,-.62,-.485,-.22);
  c.lineTo(-.043,-.18);
  c.fill();
  c.fillStyle = '#4789c2';
  c.beginPath();
  c.moveTo(.03,-1);
  c.quadraticCurveTo(.36,-.51,.42,-.18);
  c.lineTo(.03,-.19);
  c.fill();
  glow(c,'#ffaf5e',.19,-.12,.29,.26,1);
  c.fillStyle = '#fff3b9';
  c.fillRect(.16,-.154,.065,.054);
  c.restore();
}

export function waves({c,w,h,unit,s,low,max,field}: Scene) {
  const count = Math.min(260,Math.ceil(w/5));
  for (let j=0; j<(low ? 3 : 5); j++) {
    const a = s.phase*(.58+j*.084)+j*2.12;
    const foam = j%2 ? '#65fff0' : '#6fd3ff';
    const amplitude = (.044+.054*s.bass+.084*s.pulse)*unit;
    const y = (t: number) => {
      const u = t*tau;
      const crest = Math.sin(1.62*u-a)+.32*Math.sin(3.24*u-2*a+.36)+.23*Math.cos(4.75*u-a*1.38);
      return h*(.666+.068*j) - amplitude*crest*((field ? .5 : .24)+(2*t-1)**2);
    };
    c.beginPath();
    for (let k=0; k<=count; k++) {
      const t = k/count;
      c.lineTo(t*w,y(t));
    }
    c.strokeStyle = foam;
    c.globalAlpha = .3;
    c.lineWidth = 4;
    c.stroke();
    c.lineWidth = 1;
    c.globalAlpha = .9;
    c.stroke();
    c.lineTo(w,h); c.lineTo(0,h);
    c.fillStyle = vertical(c,h*(.56+.064*j),h*(.82+.064*j),'#61fce9b8','#067198e1','#03163cf5');
    c.fill();
    c.fillStyle = '#a7fff6';
    for (let k=0; k<(max ? 92 : 42); k++) {
      const p = dust[j*39+k];
      const t = p.x;
      const age = (s.phase*(.57+.36*p.z)+p.y)%1;
      const jump = Math.sin(age*Math.PI);
      const size = .5+unit*.005*p.speed;
      c.globalAlpha = jump;
      disc(c,t*w+age*unit*.035,y(t)-jump*(.014+.06*s.high)*p.speed*unit,size*.55);
    }
    c.globalAlpha = 1;
  }
}
