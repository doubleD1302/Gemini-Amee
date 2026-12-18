import { disc, dust, glow, layer, noise, tau, themes, vertical, type Ctx, type Scene } from './art';
import { clouds, haze } from './atmosphere';
import { birds, stars } from './skyMotion';

function sky({c,w,h}: Scene, ...colors: string[]) {
  c.fillStyle = vertical(c,0,h,...colors);
  c.fillRect(0,0,w,h);
}

function shape(c: Ctx, color: string, ...xy: number[]) {
  c.fillStyle = color;
  c.beginPath();
  for (let i=0;i<xy.length;i+=2) c.lineTo(xy[i],xy[i+1]);
  c.fill();
}

function oval(c: Ctx, x: number, y: number, rx: number, ry: number, angle = 0) {
  c.beginPath();
  c.ellipse(x,y,rx,ry,angle,0,tau);
  c.fill();
}

function hills({c,w,h}: Scene, base: number, rise: number, ...colors: string[]) {
  colors.forEach((color,j) => {
    c.fillStyle=color;
    c.beginPath();
    for (let i=0;i<=240;i++) {
      const t=i/240;
      const slope=haze(t*5,31+j)+.33*haze(t*16,5+j)+.1*haze(t*68,8+j);
      c.lineTo(t*w,h*(base+j*.089+rise*(slope-.45*Math.abs(t*2-1))));
    }
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
  });
}

function temple(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#120e33','#722052','#f26846','#ffb35c','#471133');
  glow(c,'#ffbf55',w*.57,h*.66,w*.47,h*.35,.85);
  hills(sc,.67,.18,'#9e3a50','#602046','#341333','#160d23');
  for (const [dx,dy,r,floors] of [[.77,.78,.19,4],[.18,.85,.11,3],[.65,.87,.08,2]]) {
    c.save(); c.translate(w*dx,h*dy); c.scale(u*r,u*r);
    for (let j=0;j<floors;j++) {
      c.fillStyle='#210e25'; c.fillRect(-.34,-.39,.68,.76);
      c.fillStyle='#ffac56';
      for (let k=-2;k<=2;k++) c.fillRect(k*.115,-.245,.076,.17);
      c.fillStyle='#260e27';
      c.beginPath(); c.moveTo(-.82,-.5); c.quadraticCurveTo(-.61,-.29,0,-.83);
      c.quadraticCurveTo(.61,-.29,.82,-.5); c.lineTo(.63,-.31); c.lineTo(-.63,-.31); c.fill();
      c.translate(0,-.5); c.scale(.84,.84);
    }
    shape(c,'#250d24',-.06,-.25,0,-1.03,.06,-.25);
    c.restore();
  }
  for (let i=0;i<230;i++) {
    const p=dust[i];
    c.fillStyle=i%2 ? '#faaa59' : '#ff674c';
    disc(c,w*p.x,h*(.82+.14*p.z-.09*Math.abs(p.x*2-1)),u*.0021*p.y);
  }
}

export function lantern(sc: Scene) {
  const {c,w,h,unit:u,s,pan,low,max}=sc;
  layer(sc,'temple',temple);
  for (let i=0;i<(low ? 26 : max ? 94 : 62);i++) {
    const p=dust[i], t=(p.y+s.phase*(.016+.031*p.speed))%1;
    const x=p.x*w+u*(.038*Math.sin(i+s.phase*.54)+pan*.035*p.z);
    const y=h*(.91-t);
    const r=.53+u*(.002+.022*p.z**4);
    c.save(); c.translate(x,y); c.rotate(.14*Math.sin(s.phase+i));
    c.globalAlpha=Math.min(1,t*7,(1-t)*9);
    glow(c,'#ff6a1f',0,0,r*5,r*6,.59+.32*s.mid+.35*s.pulse);
    c.fillStyle=vertical(c,-1.4*r,1.1*r,'#ff5340','#ff922e','#fff5a4');
    c.beginPath(); c.roundRect(-r,-1.42*r,r*2,2.51*r,[r*.48,r*.48,r*.77,r*.77]); c.fill();
    c.fillStyle='#ff9c32'; oval(c,0,r,r*.63,r*.19);
    c.fillStyle='#fffdda'; oval(c,0,r*.72,r*.22,r*(.42+.21*s.bands[i%48]));
    c.restore();
  }
}

function moon(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#052335','#1c7d7b','#b9edd4','#28656b','#051c2a');
  const x=.57*w,y=.33*h,r=.157*u;
  glow(c,'#bcffd8',x,y,r*3,r*3,1);
  c.fillStyle='#ebffde'; disc(c,x,y,r);
  c.fillStyle='#bce5bf48';
  for (let i=0;i<65;i++) {
    const p=dust[i];
    disc(c,x+r*p.x*.86*Math.cos(i),y+r*p.x*.86*Math.sin(i),r*.13*p.z);
  }
  hills(sc,.6,.3,'#458782a1','#246468ce','#104250');
  c.fillStyle=vertical(c,h*.74,h,'#539d92','#0b4955','#052931'); c.fillRect(0,h*.74,w,h*.26);
  glow(c,'#b0ffd5',x,h*.77,u*.16,h*.29,.58);
}

function reeds({c,w,h,unit:u}: Scene) {
  for (let i=0;i<24;i++) {
    const p=dust[i], side=i%2 ? 1 : -1;
    const color=i<12 ? '#09433c9a' : '#021f25';
    c.save(); c.translate(w*(side===1 ? p.z*.23 : 1-p.z*.23),h);
    c.rotate(side*(p.speed-.24)*.35);
    const r=u*(.005+.012*p.x);
    for (let j=0;j<10;j++) {
      const y=h*(.04-j*.13+p.y*.1);
      c.fillStyle=color; c.fillRect(-r,y-.13*h,2*r,.13*h);
      c.fillStyle='#67d7a440'; c.fillRect(r*.53,y-.13*h,r*.31,.13*h);
      c.fillStyle=color; oval(c,0,y,1.24*r,.29*r);
      if ((j+i)%3) continue;
      c.strokeStyle=color; c.lineWidth=u*.003;
      c.beginPath(); c.moveTo(0,y); c.quadraticCurveTo(.08*u*side,y-.16*u,.22*u*side,y-.11*u); c.stroke();
      for (let n=0;n<9;n++) {
        const f=.21+.095*n, a=(n%2 ? .48 : -.94)+.6*noise(n+11*i);
        const x=side*u*(.16*f+.06*f*f), top=y-u*(.32*f-.21*f*f);
        const len=u*(.033+.046*noise(j*9+n));
        c.save(); c.translate(x,top); c.rotate(side*a);
        c.beginPath(); c.moveTo(0,0);
        c.quadraticCurveTo(side*len*.42,-len*.18,side*len,len*.24);
        c.quadraticCurveTo(side*len*.27,len*.14,0,0); c.fill();
        c.restore();
      }
    }
    c.restore();
  }
}

export function bamboo(sc: Scene) {
  const {c,w,h,s,unit:u,low}=sc;
  layer(sc,'moon',moon);
  for (let i=0;i<60;i++) {
    const p=dust[i];
    c.fillStyle='#d7ffda77';
    c.fillRect(.57*w+u*((p.z-.5)*(.16+.32*p.y)+.023*Math.sin(s.phase+i)),h*(.746+.26*p.y),u*p.x*.047,1+s.pulse);
  }
  layer(sc,'reeds',reeds,1);
  for (let i=0;i<(low ? 10 : 31);i++) {
    const p=dust[i], t=(p.y+s.phase*(.025+.04*p.speed))%1;
    const a=i+s.phase*.84;
    c.fillStyle=i%3 ? '#0d5948' : '#9bf6ab';
    oval(c,w*p.x+u*(.13*Math.sin(a)+.065*s.pulse),t*h,u*(.006+.017*p.z),u*(.001+.004*Math.abs(Math.sin(a))),a);
  }
}

function observatory(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#060a29','#163374','#6357a1','#ffa7ba','#242443');
  for (let i=0;i<310;i++) {
    const p=dust[i];
    const x=w*p.x,y=h*(.65-.68*p.x+.23*(p.y-.5));
    glow(c,i%2 ? '#78acff' : '#e396ff',x,y,u*.16*p.z,u*.085,.094);
    c.fillStyle='#fff9ffb0'; disc(c,x,y,.35+u*.0012*p.speed);
  }
  hills(sc,.76,.27,'#443d78','#272755','#10132f');
  const r=u*.084;
  c.save(); c.translate(.26*w,.666*h); c.scale(r,r);
  c.fillStyle='#090f28'; c.fillRect(-1,0,2,2.7); disc(c,0,0,1);
  c.fillRect(-1.24,0,2.48,.19);
  c.fillStyle='#ffb893';
  for (let i=0;i<4;i++) c.fillRect(-.76+.42*i,.51,.18,.23);
  c.rotate(-.61);
  c.fillStyle='#111737'; c.fillRect(0,-.19,1.87,.38); c.fillRect(1.78,-.27,.16,.54);
  c.restore();
  hills(sc,.91,.15,'#080c21');
}

export function meteor(sc: Scene) {
  const {c,w,h,s,unit:u,low,max}=sc;
  layer(sc,'observatory',observatory);
  stars(sc);
  for (let i=0;i<(low ? 4 : max ? 14 : 9);i++) {
    const p=dust[i], t=(p.y+.18*s.phase*(.6+p.speed))%1;
    const x=w*(p.x+.17)-u*t*.93,y=h*(.23*p.z+.52*t);
    const length=u*(.14+.28*p.speed+.13*s.high);
    const trail=c.createLinearGradient(x,y,x+length,y-.55*length);
    trail.addColorStop(0,'#ffffff'); trail.addColorStop(.13,i%2 ? '#7ce4ff' : '#ffc4fc'); trail.addColorStop(1,'#518bff00');
    c.globalAlpha=Math.sin(t*Math.PI)**2;
    c.fillStyle=trail; c.beginPath(); c.moveTo(x,y); c.lineTo(x+length,y-.55*length);
    c.lineTo(x+u*.002,y+u*(.004+.003*s.shimmer)); c.fill();
    glow(c,'#99e9ff',x,y,u*.056,u*.056,.84+.16*s.high);
    c.fillStyle='#ffffff'; disc(c,x,y,.5+u*.0027);
  }
  c.globalAlpha=1;
}

function cavern(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#130933','#3a308f','#9ba3ff','#562c91','#100c31');
  glow(c,'#92eaff',w*.5,h*.45,w*.43,h*.62,.75);
  // Facets share their edges so adjacent shards stay sharp at tile scale.
  for (let j=0;j<3;j++) {
    for (let i=0;i<42;i++) {
      const p=dust[i+42*j], t=(i+p.x)/42;
      const size=u*(.09+p.z*(.19+.53*Math.abs(2*t-1)));
      c.save(); c.translate(w*t,h*(.83+j*.15)); c.rotate((p.y-.5)*.86);
      c.scale(size*(.15+.13*p.speed),size);
      const left=j===2 ? '#231553' : i%2 ? '#6643b4' : '#227ac3';
      const right=j===2 ? '#453188' : i%2 ? '#c083ff' : '#60d6fc';
      shape(c,left,-.58,.28,-.58,-.74,0,-1,.62,-.73,.62,.28);
      shape(c,right,.62,.22,-.12,-.17,0,-1,.62,-.73);
      shape(c,'#fddeff85',-.58,-.74,0,-1,-.09,-.61);
      shape(c,'#ffffff99',-.09,-.61,0,-1,.62,-.73);
      shape(c,'#201c725c',-.58,.16,-.09,-.61,.62,.18);
      shape(c,'#cdfbffcc',-.14,-.63,-.08,-.63,-.18,.07);
      c.restore();
    }
  }
}

export function crystal(sc: Scene) {
  const {c,w,h,unit:u,s,pan,low}=sc;
  layer(sc,'cavern',cavern);
  const x=w*.5+pan*u*.035, y=h*.376+u*.032*Math.sin(s.phase);
  const r=u*(.203+.017*s.bass);
  glow(c,'#fad1ff',x,y,r*1.9,r*1.9,.94);
  c.save(); c.translate(x,y); c.scale(r,r);
  for (let i=0;i<8;i++) {
    const a=i*tau/8+s.phase*.29;
    const l=.62*Math.cos(a), k=.62*Math.cos(a+tau/8);
    if (l<k) continue;
    const top=.21*Math.sin(a), right=.21*Math.sin(a+tau/8);
    shape(c,['#efa6fa','#b376f2','#8769ff','#76e2ff'][i%4],l,top,0,-1,k,right);
    shape(c,['#9c54e3','#5147c9','#3b2b92','#7177f3'][i%4],l,top,0,1,k,right);
    c.lineWidth=.009; c.strokeStyle='#f1fffeaa'; c.stroke();
    c.beginPath(); c.moveTo(l,top); c.lineTo(0,-1); c.stroke();
  }
  c.restore();
  for (let i=0;i<(low ? 28 : 84);i++) {
    const p=dust[i], px=p.x*w, py=h*(1-(p.y+s.phase*.033)%1);
    const size=u*(.001+.007*p.z+.005*s.shimmer);
    c.globalAlpha=.5+.5*Math.cos(s.phase*2+i);
    glow(c,'#69f6ff',px,py,size*6,size*6,.84);
    c.fillStyle='#ebfeff'; c.fillRect(px-size,py-.55,size*2,1.1); c.fillRect(px-.55,py-size,1.1,size*2);
  }
  c.globalAlpha=1;
}

function meadow(sc: Scene) {
  const {c,w,h,unit:u,tile}=sc;
  sky(sc,'#2462b4','#61cced','#fff4c6','#97bb54','#35503e');
  glow(c,'#fffcbd',w*.32,h*.32,u*.32,u*.32,.96);
  c.fillStyle='#fff7cd'; disc(c,w*.32,h*.32,u*.07);
  clouds(sc);
  hills(sc,.56,.11,'#68a296','#7da966','#acc650');
  for (let i=0;i<(tile ? 330 : 2400);i++) {
    const p=dust[i%320], depth=noise(i+150);
    const x=w*noise(i), y=h*(.72+.31*depth+.018*Math.sin(x/w*9));
    const r=(.0018+.011*depth**2)*u;
    c.fillStyle='#245839'; c.fillRect(x,y,r*.22,r*3);
    c.fillStyle=['#ff6963','#ffcb52','#fff3c8','#e53559','#ffc264'][Math.floor((x/w+.46*depth)*13)%5];
    oval(c,x,y,r,r*1.23,p.z-.5);
  }
}

export function mill(sc: Scene) {
  const {c,w,h,unit:u,s,pan}=sc;
  layer(sc,'meadow',meadow);
  birds(sc);
  for (const [x,y,scale] of [[.18,.55,.1],[.48,.57,.068],[.745,.442,.222]]) {
    const r=u*scale;
    c.save(); c.translate(w*x+pan*r*.12,h*y); c.scale(r,r);
    shape(c,'#ffe4b5',-.19,0,.19,0,.35,1.4,-.35,1.4);
    shape(c,'#d59a73',.06,0,.19,0,.35,1.4,.12,1.4);
    shape(c,'#883641',-.345,.06,0,-.37,.345,.06);
    c.fillStyle='#344052'; c.fillRect(-.078,1,.156,.4); c.fillRect(-.056,.46,.112,.2);
    c.fillRect(-.36,.86,.72,.046);
    c.rotate(s.phase*(.34+.16*x)+x*8);
    for (let j=0;j<4;j++) {
      c.rotate(tau/4);
      c.fillStyle='#662f37'; c.fillRect(-.019,-1,.038,1);
      c.fillStyle='#fff8e2'; c.fillRect(.014,-.985,.162,.69);
      c.fillStyle='#994d41'; c.fillRect(.158,-.99,.018,.71);
      for (let k=0;k<7;k++) c.fillRect(0,-1+k*.113,.178,.014);
    }
    c.fillStyle='#442637'; disc(c,0,0,.093);
    c.fillStyle='#ffe173'; disc(c,0,0,.045+.024*s.pulse);
    c.restore();
  }
}

function highway(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#120935','#602193','#f74199','#300d47','#120b2e');
  const r=u*.222, y=h*.332;
  glow(c,'#ff7246',w*.5,y,r*2,r*2,.67);
  c.save(); c.beginPath(); c.arc(w*.5,y,r,0,tau); c.clip();
  c.fillStyle=vertical(c,y-r,y+r,'#fffa90','#ff924c','#f91a82');
  c.fillRect(0,y-r,w,r*.83);
  for (let i=0;i<10;i++) c.fillRect(0,y+r*(-.15+i*.12),w,r*(.108-i*.008));
  c.restore();
  hills(sc,.565,.18,'#822881','#39155c','#1b1441');
  c.fillStyle='#100d31'; c.fillRect(0,h*.56,w,h*.44);
  c.strokeStyle='#cf55ff92'; c.lineWidth=Math.max(.65,u*.0015);
  c.beginPath();
  for (let i=-20;i<=20;i++) {
    c.moveTo(w*(.5+i*.003),h*.56); c.lineTo(w*(.5+i*.16),h);
  }
  c.stroke();
  shape(c,'#251334',w*.47,h*.56,w*.53,h*.56,w*.95,h,w*.05,h);
}

export function racer(sc: Scene) {
  const {c,w,h,unit:u,s,pan}=sc;
  layer(sc,'highway',highway);
  glow(c,'#ff348e',w*.5,h*.56,w*.55,u*.044,.72+.28*s.bass);
  for (let i=0;i<16;i++) {
    const d=((i+s.phase*2.74)%16/16)**3;
    const y=h*(.56+d*.44), dx=w*(.03+.42*d);
    for (const side of [-1,1]) {
      c.fillStyle='#ed57ff9c'; c.fillRect(w*.5+side*dx,y,w*side*.5,1+d*2);
      c.fillStyle='#fff7cd'; c.fillRect(w*.5+side*.39*dx,y,side*.023*dx,u*d*.054);
    }
  }
  for (const side of [-1,1]) {
    c.lineWidth=u*(.004+.003*s.pulse); c.strokeStyle=side===1 ? '#3ae9ff' : '#ff329b';
    c.beginPath(); c.moveTo(w*(.5+side*.03),h*.56); c.lineTo(w*(.5+side*.45),h); c.stroke();
  }
  const x=w*.5+u*(.052*Math.sin(s.phase*.57)+.05*pan), y=h*.81;
  const r=u*.145;
  c.save(); c.translate(x,y); c.scale(r,r);
  glow(c,'#ed1899',0,.27,2,.62,.88);
  shape(c,'#0a0b23',-1,0,-.69,-.22,-.48,-.52,.48,-.52,.69,-.22,1,0,.89,.36,-.89,.36);
  shape(c,'#6441ac',-.62,-.21,-.46,-.48,.46,-.48,.62,-.21);
  c.fillStyle='#17102b';
  for (let i=0;i<4;i++) c.fillRect(-.48-i*.035,-.46+.066*i,.96+i*.07,.033);
  c.fillStyle='#ff76ce'; c.fillRect(-.98,-.026,1.96,.03);
  for (const side of [-1,1]) {
    c.fillStyle='#05051a'; c.fillRect(side*.67,.24,side*.23,.21);
    glow(c,'#ff1536',side*.61,.1,.79,.33,.7+.3*s.bass);
    c.fillStyle='#ff434b'; c.fillRect(side*.32,.04,side*.56,.13);
    c.fillStyle='#ffe1ca'; c.fillRect(side*.32,.067,side*.56,.036+.045*s.pulse);
  }
  c.fillStyle='#d2c3ff'; c.fillRect(-.14,.14,.28,.095); c.restore();
}

function glade(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#100b30','#351c62','#168081','#10415c','#070c24');
  for (let i=0;i<24;i++) {
    const p=dust[i], x=p.x*w;
    if (Math.abs(p.x-.51)<.12) continue;
    const r=u*(.006+.046*p.z);
    c.fillStyle=i<12 ? '#100d354f' : '#100e33a8';
    c.beginPath(); c.moveTo(x-r,0); c.bezierCurveTo(x+r,0,x-r,h*.71,x-2*r,h);
    c.lineTo(x+2*r,h); c.lineTo(x+r,0); c.fill();
  }
  hills(sc,.79,.25,'#17526e','#112346','#090c2a');
  for (let i=0;i<28;i++) {
    const p=dust[i+11];
    const big=i<3;
    const x=w*(big ? [.22,.73,.83][i] : p.x), y=h*(big ? [.8,.91,.74][i] : .76+.21*p.y);
    const r=u*(big ? [.141,.113,.069][i] : .012+.03*p.z);
    c.save(); c.translate(x,y); c.rotate((p.speed-.5)*.65); c.scale(r,r);
    const pink=i%2===0;
    glow(c,pink ? '#ff389c' : '#4bffe9',0,-1.39,2,2,.66);
    c.fillStyle=vertical(c,-1.65,0,'#fffded','#c0b4ee','#33285e');
    c.beginPath(); c.moveTo(-.36,0); c.quadraticCurveTo(.12,-.7,-.2,-1.69); c.lineTo(.22,-1.69);
    c.quadraticCurveTo(.08,-.39,.36,0); c.fill();
    c.translate(0,-1.6);
    c.fillStyle=vertical(c,-1,0,pink ? '#862478' : '#155b96',pink ? '#ff3686' : '#10f7cc','#fff4b5');
    c.beginPath(); c.ellipse(0,0,1,.88,0,Math.PI,tau); c.fill();
    c.fillStyle=pink ? '#ffbeb3' : '#daffe0'; oval(c,0,0,1,.125);
    for (let j=0;j<12;j++) {
      const t=dust[i*7+j];
      oval(c,(t.x-.5)*1.49,-.21-t.y*.46,.04+.05*t.z,.035+.031*t.z);
    }
    c.restore();
  }
}

export function mushroom(sc: Scene) {
  const {c,w,h,unit:u,s,low,max}=sc;
  layer(sc,'glade',glade);
  for (let i=0;i<(low ? 25 : max ? 122 : 73);i++) {
    const p=dust[i];
    const t=(p.y+s.phase*(.025+.022*p.z))%1;
    const x=p.x*w+u*.047*Math.cos(i+s.phase), y=h*(1-t);
    const r=.5+u*(.003+.006*p.speed**3+.003*s.pulse);
    c.globalAlpha=Math.sin(Math.PI*t)*(.51+.49*s.bands[i%48]);
    glow(c,i%2 ? '#51ffe4' : '#ff7adc',x,y,r*5,r*5,.94);
    c.strokeStyle='#faffce'; c.lineWidth=.65+r*.14;
    c.beginPath(); c.arc(x,y,r,0,tau); c.stroke();
  }
  c.globalAlpha=1;
}

function harbor(sc: Scene) {
  const {c,w,h,unit:u}=sc;
  sky(sc,'#080c29','#2a1850','#a34269','#150f32','#080920');
  for (let i=0;i<90;i++) {
    const p=dust[i], x=w*p.x, r=u*(.012+.045*p.z), height=u*(.024+.18*p.y**3);
    c.fillStyle=i<48 ? '#381837' : '#0c102f'; c.fillRect(x,h*.74-height,r,height);
    c.fillStyle='#ffba78';
    for (let k=0;k<10;k++) {
      const t=dust[i+k];
      c.fillRect(x+r*.84*t.x,h*.74-height*t.y,r*.08,r*.07);
    }
  }
  c.fillStyle=vertical(c,.74*h,h,'#532054','#0c1234','#070a22'); c.fillRect(0,h*.74,w,h*.26);
  for (const x of [.28,.72]) {
    c.fillStyle='#0a0a25'; c.fillRect(x*w-u*.01,h*.49,u*.02,h*.25);
    c.fillStyle='#ffe49d'; disc(c,x*w,h*.49,.004*u);
  }
  c.fillStyle='#0b0e24'; c.fillRect(0,.68*h,w,u*.023);
  c.strokeStyle='#ffcb85'; c.lineWidth=Math.max(.52,u*.002);
  c.beginPath();
  for (let i=0;i<=120;i++) {
    const t=i/120;
    const span=Math.abs(t-.5);
    const top=h*(.67-.18*(span<=.22 ? span/.22 : (.5-span)/.28)**2);
    c.lineTo(w*t,top);
    if (i%3===0) {
      c.lineTo(w*t,h*.68); c.moveTo(w*t,top);
    }
  }
  c.stroke();
}

export function fireworks(sc: Scene) {
  const {c,w,h,unit:u,s,low,max}=sc;
  layer(sc,'harbor',harbor);
  const count=low ? 24 : max ? 78 : 48;
  c.lineCap='round';
  for (let i=0;i<6;i++) {
    const age=s.phase*.172+i/6, t=age%1;
    const p=dust[(i*17+Math.floor(age))%dust.length];
    const x=w*(.12+.76*p.x), y=h*(.16+.26*p.z);
    const color=themes.fireworks.colors[i%4];
    const radius=u*(.102+.125*p.speed+.036*s.pulse);
    const bloom=1-(1-t)**3;
    const fade=Math.sin(Math.PI*Math.sqrt(t));
    glow(c,color,x,y,radius*1.52,radius*1.52,.31*fade);
    c.strokeStyle=color; c.beginPath();
    c.lineWidth=Math.max(.75,u*(.002+.0014*s.high));
    for (let j=0;j<count;j++) {
      const a=tau*j/count+i, speed=radius*(.48+.52*dust[j].z);
      const dx=speed*Math.cos(a), dy=speed*Math.sin(a);
      const drop=t*t*u*.16;
      c.moveTo(x+dx*bloom,y+dy*bloom+drop);
      c.lineTo(x+dx*bloom*.82,y+dy*bloom*.82+drop*.84);
    }
    c.globalAlpha=fade; c.stroke();
    c.fillStyle=color;
    for (let j=0;j<19;j++) {
      const f=j/19;
      c.fillRect(x+radius*(.12+.31*f)*Math.cos(j*4+s.phase*2),h*(.749+f*.26),radius*dust[j].z*.21,u*.002);
    }
    c.globalAlpha=1;
  }
}
