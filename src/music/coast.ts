import { disc, dust, glow, layer, noise, tau, vertical, type Ctx, type Scene } from './art';
import { haze } from './atmosphere';

// The point of the headland and its lantern share a local coordinate system.
function headland({ c, w, horizon, unit }: Scene) {
  c.save();
  c.translate(w*.783,horizon);
  c.scale(unit/1000,unit/1000);
  const rock = new Path2D('M-275 4 L-266 -9 -236 -12 -232 -32 -212 -35 -200 -28 -166 -37 -154 -68 -140 -73 -126 -113 -92 -101 -79 -135 -60 -142 -52 -159 54 -167 96 -152 187 -130 207 -94 258 -72 288 -21 355 -15 377 4Z');
  c.fillStyle = vertical(c,-155,0,'#1d3851','#081c38','#06132a');
  c.fill(rock);
  c.save();
  c.clip(rock);
  for (let i=0;i<180;i++) {
    const x = noise(i)*630-270, y = -180*noise(i+300);
    const r = 2+noise(77+i)**2*27;
    c.beginPath();
    c.moveTo(x,y);
    c.lineTo(x+r*.52,y+r*.35);
    c.lineTo(x-r*.67,y+r*2);
    c.lineTo(x-r,y+r*1.6);
    c.fillStyle = ['#42749555','#061933a4','#08193380','#82c2d128'][i%4];
    c.fill();
  }
  c.restore();
  // Keeper's cottage, stairway and the railing along the exposed ridge.
  c.fillStyle = '#14213a';
  c.fillRect(19,-196,81,57);
  c.fill(new Path2D('M12 -190 L33 -218 82 -218 109 -190Z'));
  c.fillStyle = '#ffbc78';
  for (const x of [37,52,87]) {
    c.fillRect(x,-185,7,14);
    glow(c,'#ff873a',x+4,-178,29,24,.68);
  }
  c.fillStyle = '#0a192f';
  c.fillRect(-91,-153,52,2);
  for (let i=0;i<6;i++) c.fillRect(-88+i*9,-154,1.6,25);
  const stone = c.createLinearGradient(-30,0,28,0);
  stone.addColorStop(0,'#ffe4bd');
  stone.addColorStop(.22,'#a5c3d4');
  stone.addColorStop(.62,'#485e7f');
  stone.addColorStop(1,'#152e52');
  c.fillStyle = stone;
  c.fill(new Path2D('M-30 -156 L-16 -296 16 -296 30 -156Z'));
  c.fillStyle = '#18213a';
  c.fillRect(-30,-163,60,10);
  c.fillRect(-27,-301,54,8);
  c.fillRect(-17,-327,34,27);
  c.fill(new Path2D('M-23 -326 Q0 -354 23 -326Z'));
  c.fillRect(-1.4,-357,2.8,30);
  for (let i=0;i<3;i++) c.fillRect(-7,-276+i*39,6,13);
  for (let i=0;i<9;i++) c.fillRect(-28+7*i,-312,1.4,13);
  c.fillRect(-29,-313,58,1.6);
  c.fillStyle = '#ffe6ac';
  c.fillRect(-13,-324,26,19);
  c.restore();
}

export function beacon(sc: Scene) {
  const { c,w,horizon,unit,s } = sc;
  layer(sc,'cape',headland);
  c.save();
  c.translate(w*.783,horizon-unit*.315);
  const turn = s.phase*.41;
  const direction = -Math.cos(turn);
  const face = Math.max(0,Math.sin(turn))**8;
  c.globalCompositeOperation = 'lighter';
  const beam = c.createLinearGradient(0,0,direction*w*.58,-unit*.06);
  beam.addColorStop(0,'#ffdb94be');
  beam.addColorStop(1,'#a1e8ff00');
  c.fillStyle = beam;
  c.globalAlpha = .34+.38*s.mid+.24*s.snare;
  c.beginPath();
  c.moveTo(0,0);
  c.lineTo(direction*w*.58,-unit*.125);
  c.lineTo(direction*w*.58,unit*.021);
  c.fill();
  c.globalAlpha = 1;
  const size = unit*(.086+.12*face+.084*s.snare);
  glow(c,'#ff9f4a',0,0,size,size,.88);
  glow(c,'#ffd88d',0,0,size*1.8,size*.081,1);
  c.fillStyle = '#fffbe4';
  disc(c,0,0,unit*.008);
  c.restore();
}

// Perspective compresses the spacing of the swells near the horizon.
// Displace the same wave profiles over time to avoid boiling white noise.
export function surf({ c,w,h,horizon,unit,s,low,max,tile }: Scene) {
  const depth = h-horizon;
  const rows = tile ? 13 : low ? 24 : max ? 64 : 48;
  const steps = Math.min(low ? 110 : 238, Math.ceil(w/4));
  const time = s.phase*.38;
  const foam = Math.min(1,.12+.35*s.high+.62*s.shimmer);
  c.save();
  c.translate(0,horizon);
  c.fillStyle = vertical(c,0,depth,'#2e86ab44','#054d70a1','#031c3d');
  c.fillRect(0,0,w,depth);
  for (let j=0;j<rows;j++) {
    const z = (j+.26+.49*noise(j+135))/rows;
    const y = z*z*depth;
    const size = unit*(.001+.022*z*z)*(.5+.91*noise(j+221));
    const roll = time*(.42+z*.28);
    const wake = (age: number, power: number) =>
      power * Math.max(0,1-Math.abs(z-age**.74)*6) * (1-age*age);
    const beat = wake(s.ripple,s.impact)+wake(s.previousRipple,s.previousImpact);
    const height = size*(.81+.47*s.bass+.94*beat);
    const path = new Path2D();
    const crest = new Path2D();
    const white = new Path2D();
    for (let i=0;i<=steps;i++) {
      const x = i*w/steps;
      const u = i/steps*8+j*1.4-roll*.34;
      const v = .84*j-roll;
      const slope = haze(u,v)+.41*haze(u*3,v*2)+.17*haze(u*12,v)+.09*haze(u*29,v);
      const top = y-height*slope*1.94;
      path.lineTo(x,top);
      const facing = slope+.49*haze(u*14,v+1);
      if (facing > .128) crest.lineTo(x,top);
      else crest.moveTo(x,top);
      if (facing > .368-.115*foam-.18*beat) white.lineTo(x,top);
      else white.moveTo(x,top);
    }
    path.lineTo(w,y+size*3);
    path.lineTo(0,y+size*3);
    c.fillStyle = vertical(c,y-size,y+size*2, '#12b3b9a8','#07567587','#03192b00');
    c.globalAlpha = Math.min(1,z+.34*beat);
    c.fill(path);
    c.strokeStyle = '#47e8e1';
    c.lineWidth = Math.max(.6,size*(.116+.22*beat));
    c.globalAlpha = Math.min(.89,.09+.31*z+.62*beat);
    c.stroke(crest);
    c.strokeStyle = '#b8fff5';
    c.globalAlpha = Math.min(1,.11+.48*foam+.65*beat);
    c.lineWidth = Math.max(.55,size*.074);
    c.stroke(white);
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'lighter';
  glow(c,'#8ae3ed',.34*w,0,unit*.22,depth*.62,.3+.43*s.pulse);
  for (let i=0;i<(tile ? 22 : low ? 80 : 310);i++) {
    const p = dust[i];
    const z = p.y;
    const a = time*(3+3*p.speed)+i;
    const x = .34*w + (p.x-.5)*unit*(.12+.4*z)*p.speed + unit*.013*Math.sin(a);
    const sparkle = (.5+.5*Math.cos(a))**2;
    c.globalAlpha = sparkle * (1-z**3)*Math.min(1,.62+.5*s.shimmer);
    c.fillStyle = i%4 ? '#b6f6ff' : '#ffdca4';
    c.fillRect(x,depth*z*z,unit*(.002+.035*z*p.z),Math.max(.6,unit*.0028*z));
    if (p.z>.81) glow(c,'#77eaff',x,depth*z*z,unit*.05*z,unit*.017*z,.74);
  }
  c.restore();
}

function reef(c: Ctx, x: number, y: number, size: number, i: number) {
  c.save();
  c.translate(x,y);
  c.scale(size*(i%3 ? 1 : -1),size*(.52+.9*noise(i+512)));
  c.fillStyle = '#040f23';
  c.fill(new Path2D('M-1 0 L-.56 -.17 -.31 -.57 .25 -.64 .61 -.4 .7 -.19 1 -.12 1.42 .1 -.95 .06Z'));
  c.fillStyle = i%2 ? '#194056' : '#112b4a';
  c.fill(new Path2D('M-.55 -.16 L-.31 -.57 .25 -.64 -.14 -.44 -.32 -.22Z'));
  c.fillStyle = '#6fd4e2a1';
  c.beginPath();
  c.ellipse(.19,.046,1.15,.035,0,0,tau);
  c.fill();
  c.restore();
}

export function rocks({c,w,h,unit}: Scene) {
  for (const [x,y,scale] of [[.95,.68,.09],[.052,.8,.128],[.14,.945,.11],[.99,.92,.19]]) {
    for (let i=0;i<23;i++) {
      const spread = unit*scale;
      const offset = (noise(i+Math.round(x*100))-.5)*2;
      const z = noise(i+9)*(1-.8*Math.abs(offset));
      reef(c,x*w+spread*offset*1.88,y*h+i*.017*spread,spread*(.04+.88*z*z),i);
    }
  }
}
