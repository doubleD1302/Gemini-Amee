import { context2d, dust, glow, makeCanvas, themes, vertical, type Ctx, type Scene } from './art';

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
  if (theme === 'sunset') glow(c,'#fe9944',w*.5,horizon,unit*.44,depth*1.4,.32+.49*s.kick);
  const path = theme === 'blossom' ? .57 : theme === 'tide' ? .34 : .5;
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
      c.globalAlpha = impact*(.46-.12*j);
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
    c.globalAlpha = Math.sin(z*Math.PI) * light * (lit && i%2 ? .87 : .22+.48*s.shimmer);
    c.fillRect(x + Math.sin(a)*unit*.021-width*.5, horizon+z*z*depth, width, .58+unit*.003*z);
  }
  c.globalAlpha = 1;
}
