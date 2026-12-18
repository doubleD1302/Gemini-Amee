import { disc, dust, glow, layer, noise, tau, vertical, type Ctx, type Scene } from './art';
import { haze } from './atmosphere';
import { birds, stars } from './skyMotion';

function fill(c: Ctx, w: number, h: number, ...colors: string[]) {
  c.fillStyle = vertical(c,0,h,...colors);
  c.fillRect(0,0,w,h);
}

function shafts({c,w,h}: Scene, color: string, source: number) {
  c.save();
  c.fillStyle = vertical(c,0,h,color+'50',color+'15',color+'00');
  for (let i=0;i<36;i++) {
    const x = noise(i)*w;
    const foot = x+(x-source*w)*.8;
    const span = w*(.002+.05*noise(i+81)**3);
    c.globalAlpha = .08+.46*noise(i+90);
    c.beginPath(); c.moveTo(x,0); c.lineTo(x+span,0);
    c.lineTo(foot+2*span,h); c.lineTo(foot,h); c.fill();
  }
  c.restore();
}

function grove(sc: Scene) {
  const {c,w,h,unit:u,tile} = sc;
  fill(c,w,h,'#011922','#086858','#91c36c','#12614b','#041528');
  glow(c,'#fff4ad',w*.53,h*.43,u*.62,u*.47,.96);
  for (let j=0;j<4;j++) {
    c.fillStyle = ['#29746480','#104e48a6','#082f34de','#041e2a'][j];
    for (let i=0;i<22;i++) {
      const p = dust[i+j*22], t = (i+p.x)/22;
      if (Math.abs(t-.53)<.05+.079*j) continue;
      const x = w*t, y = h*(.63+j*.112+.035*p.y);
      const r = u*(.002+.002*j+.021*p.speed*j);
      c.beginPath(); c.moveTo(x-2.7*r,y);
      c.quadraticCurveTo(x-r*.7,y*.97,x-r,0); c.lineTo(x+r,0);
      c.quadraticCurveTo(x+r*.82,y*.96,x+r*3,y); c.fill();
      for (let k=0;k<5;k++) {
        const side = k%2 ? -1 : 1;
        const by = y*(.10+.083*k+.15*noise(10*i+k));
        c.beginPath(); c.moveTo(x,by+r*2);
        c.quadraticCurveTo(x+side*u*.06,by,x+side*u*(.06+.13*p.speed),by-u*(.13+.13*p.x));
        c.quadraticCurveTo(x+side*u*.044,by+u*.07,x,by+4*r); c.fill();
      }
    }
    c.beginPath();
    for (let k=0;k<=180;k++) {
      const t = k/180;
      c.lineTo(t*w,h*(.59+.112*j+.082*haze(9*t,j)+.03*haze(40*t,j)-.12*Math.abs(2*t-1)));
    }
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
    for (let k=0;k<(tile ? 100 : 480);k++) {
      const x = noise(k+j*53), edge = Math.abs(2*x-1);
      disc(c,w*x,h*(noise(k+411)*(.04+edge*.4)-.065*j),u*(.012+.078*noise(k+432)));
    }
  }
  shafts(sc,'#b9ffb4',.62);
  for (let k=0;k<(tile ? 140 : 1300);k++) {
    const t = noise(k), depth = noise(k+810);
    const x = w*t, y = h*(.78+.24*depth-.12*Math.abs(t*2-1));
    c.fillStyle = ['#082027','#0e493e','#14604a','#072934'][k%4];
    c.beginPath();
    c.ellipse(x,y,u*.003,u*(.004+.04*noise(k+222)),(t-.5)*1.8+depth-.5,0,tau); c.fill();
  }
  for (let i=0;i<24;i++) {
    const p = dust[i+120], x = p.x*w, y = h*(.84+.14*p.z);
    const r = u*(.005+.021*p.speed**2);
    glow(c,'#65fcac',x,y,r*4,r*3,.64);
    c.fillStyle = '#75ddb7'; c.fillRect(x-r*.09,y,r*.18,r*1.1);
    c.fillStyle = '#aeffb6'; c.beginPath(); c.ellipse(x,y,r,r*.7,0,Math.PI,tau); c.fill();
  }
}

export function forest(sc: Scene) {
  const {c,w,h,unit:u,s,low,max} = sc;
  layer(sc,'grove',grove);
  for (let i=0;i<(low ? 46 : max ? 176 : 98);i++) {
    const p = dust[i], a = s.phase*(.49+p.speed)+i;
    const x = p.x*w+u*.069*Math.sin(a), y = (.24+.76*p.y)*h+u*.065*Math.cos(a*.76);
    const light = .52+.24*Math.sin(a*1.51)+.2*s.shimmer+.25*s.bands[i%48];
    const r = (.57+u*(.001+.003*p.z**3))*(1+.6*s.pulse);
    glow(c,'#ccff45',x,y,9*r,9*r,light*.91);
    c.fillStyle = '#fdffbb'; c.globalAlpha = Math.min(1,light); disc(c,x,y,r);
    c.globalAlpha = 1;
  }
}

function village({c,w,h,unit:u,tile}: Scene) {
  fill(c,w,h,'#0b143d','#5d79aa','#ffa99e','#b2cef5','#36517f');
  const mx = w*.67, my = h*.25;
  glow(c,'#ffefe7',mx,my,u*.36,u*.36,.94);
  c.fillStyle = '#fff6e8'; disc(c,mx,my,u*.075);
  for (let j=0;j<3;j++) {
    c.fillStyle = ['#757da7','#435384','#24375e'][j];
    c.beginPath();
    for (let k=0;k<=260;k++) {
      const t=k/260;
      const edge = .075*haze(t*4,j)+.048*haze(t*13,j)+.018*haze(t*60,j);
      c.lineTo(w*t,h*(.46+j*.09-.16*Math.abs(Math.sin(t*7+j*4))+edge));
    }
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
  }
  for (let i=0;i<(tile ? 50 : 190);i++) {
    const p = dust[i], size = (.035+.19*p.y)*u;
    pine(c,w*p.x,h*(.62+.04*p.z),size);
  }
  for (let j=0;j<3;j++) {
    c.fillStyle = vertical(c,h*(.57+.16*j),h,'#d6eaff','#7593c9','#2d3c6b');
    c.beginPath();
    for (let k=0;k<=80;k++) c.lineTo(k*w/80,h*(.62+j*.168+.047*Math.sin(k*.087+j*2)));
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
    if (j===2) break;
    for (let i=0;i<(j ? 4 : 10);i++) {
      const x = (i+.3+dust[i].x*.41)*w/(j ? 4 : 10);
      const y = h*(.645+j*.17+.047*Math.sin(x/w*6.96+j*2));
      const r = Math.min(w*.093,u*(.045+j*.06+.035*dust[i].speed));
      c.save(); c.translate(x,y); c.scale(r,r);
      c.fillStyle = '#342b4d'; c.fillRect(-.58,-.65,1.16,.65); c.fillRect(.3,-1.08,.16,.45);
      c.fillStyle = '#181e37'; c.beginPath(); c.moveTo(-.75,-.57); c.lineTo(-.12,-1.24);
      c.lineTo(.72,-.57); c.fill();
      c.lineWidth = .105; c.lineJoin = 'round'; c.strokeStyle = '#eaf1ff'; c.stroke();
      c.fillStyle = '#ffcd75';
      for (const dx of [-.34,.19]) {
        glow(c,'#ff9643',dx,-.3,.59,.59,.95);
        c.fillRect(dx-.10,-.45,.2,.29);
        c.fillStyle = '#f99738'; c.fillRect(dx-.012,-.45,.024,.29); c.fillStyle = '#ffcd75';
      }
      c.restore();
    }
  }
  for (const side of [0,1]) for (let i=0;i<5;i++) {
    pine(c,side*w+(side ? -1 : 1)*u*(i*.06-.03),h*1.04,u*(.91-.14*i));
  }
}

function pine(c: Ctx, x: number, y: number, size: number) {
  c.fillStyle = '#142346'; c.fillRect(x-size*.016,y-size*.6,size*.032,size*.62);
  for (let j=0;j<9;j++) {
    const r = size*(.042+.017*j), top = y-size*(1-.09*j);
    for (const snow of [false,true]) {
      const dy = size*(snow ? .15 : .217);
      c.fillStyle = snow ? '#a6c4f2' : '#1b3059';
      c.beginPath(); c.moveTo(x,top); c.lineTo(x-r,top+dy);
      c.lineTo(x,top+dy*.74); c.lineTo(x+r,top+dy); c.fill();
    }
  }
}

export function snow(sc: Scene) {
  const {c,w,h,s,unit:u,low,max} = sc;
  layer(sc,'village',village);
  const gust = s.impact*Math.sin(s.ripple*Math.PI);
  for (let i=0;i<(low ? 65 : max ? 290 : 165);i++) {
    const p = dust[i], age = (p.y+s.phase*(.032+.109*p.z))%1;
    const x = w*p.x + u*(.07*Math.sin(age*6+i)+.045*gust*p.z);
    const r = .5+u*.004*p.z**3*(1+.5*s.shimmer);
    c.globalAlpha = Math.sin(Math.PI*age)*(.52+.47*p.speed);
    c.fillStyle = '#fff';
    if (p.z>.8) glow(c,'#d6eeff',x,age*h,r*4,r*4,.66);
    disc(c,x,age*h,r);
  }
}

function dunes({c,w,h,unit:u,tile}: Scene) {
  fill(c,w,h,'#1e1448','#c55d62','#ffbf6c','#e56836','#30102e');
  const x = w*.66, y = h*.33;
  glow(c,'#ffba63',x,y,u*.41,u*.41,1);
  c.fillStyle = '#fff3c9'; disc(c,x,y,u*.105);
  for (const [tx,size] of [[.30,.28],[.56,.21],[.42,.39]]) {
    const px = w*tx, py = h*.62, r = u*size;
    c.fillStyle = vertical(c,py-r,py,'#ffad5e','#aa4c43');
    c.beginPath(); c.moveTo(px,py-r); c.lineTo(px+r,py); c.lineTo(px-r,py); c.fill();
    c.fillStyle = '#612843';
    c.beginPath(); c.moveTo(px,py-r); c.lineTo(px+r*.3,py); c.lineTo(px-r,py); c.fill();
    for (let k=0;k<62;k++) {
      c.fillStyle = '#3f17201a'; c.fillRect(px-r*k/62,py-r+r*k/62,2*r*k/62,r*.004);
    }
  }
  for (let j=0;j<7;j++) {
    const top = (.54+.08*j)*h;
    c.fillStyle = vertical(c,top-u*.095,top+u*.14,'#ffcb73','#d56240','#592039','#30102e');
    c.beginPath();
    for (let i=0;i<=140;i++) {
      const t=i/140;
      c.lineTo(w*t,top+u*(.058*Math.sin(t*6+j*2)+.036*Math.cos(t*11-j*.73)));
    }
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
    c.save(); c.clip(); c.fillStyle = '#26072b38';
    for (let i=0;i<(tile ? 60 : 540);i++) {
      const x = w*noise(i+34);
      c.fillRect(x,top+u*(noise(i)*.19-.09),1+u*.007*noise(i+25),.68);
    }
    c.restore();
  }
}

export function desert(sc: Scene) {
  const {c,w,h,s,unit:u,low} = sc;
  layer(sc,'dunes',dunes);
  stars({ ...sc, low: true, h: h*.35 });
  c.strokeStyle = '#ffdfa1';
  for (let i=0;i<(low ? 35 : 106);i++) {
    const p = dust[i], t = (p.x+s.phase*(.042+.15*p.speed))%1;
    const x = w*t, y = h*(.49+.5*p.z)+u*.03*Math.sin(t*10+i);
    c.globalAlpha = Math.sin(t*Math.PI)*(.26+.52*p.y);
    c.lineWidth = .55+p.speed;
    c.beginPath(); c.moveTo(x,y); c.lineTo(x+u*(.007+.057*s.pulse)*p.y,y-u*.003); c.stroke();
  }
}

function valley({c,w,h,unit:u,tile}: Scene) {
  fill(c,w,h,'#4874bc','#ffacc6','#ffdf99','#617c88','#202842');
  glow(c,'#fff5ab',w*.43,h*.52,u*.46,u*.46,.97);
  c.fillStyle='#fff6cc'; disc(c,w*.43,h*.52,u*.086);
  for (let i=0;i<(tile ? 38 : 220);i++) {
    const p = dust[i], y = h*(.12+(i%5)*.077+.034*p.y);
    c.fillStyle='#fff4e636';
    c.beginPath(); c.ellipse(w*p.x,y,u*.135*p.z,u*.024*p.speed,0,0,tau); c.fill();
  }
  for (let j=0;j<6;j++) {
    c.fillStyle = ['#e99497','#bc7891','#885c89','#4d5681','#274062','#182746'][j];
    c.beginPath();
    for (let i=0;i<=180;i++) {
      const t = i/180;
      c.lineTo(t*w,h*(.58+j*.086)+u*(.18*haze(5*t,j)+.05*haze(38*t,j)-.26*Math.abs(t-.5)));
    }
    c.lineTo(w,h); c.lineTo(0,h); c.fill();
  }
}

export function dawn(sc: Scene) {
  const {c,w,h,unit:u,s,low,pan} = sc;
  layer(sc,'valley',valley);
  birds(sc);
  for (let i=0;i<(low ? 6 : 11);i++) {
    const p = dust[i], r = u*(i===5 ? .116 : .018+.065*p.z**2);
    const x = w*(i===5 ? .68 : p.x) + u*.038*Math.sin(s.phase*.22+i)-r*pan*.48;
    const y = h*(i===5 ? .25 : .17+.43*p.y)+u*.029*Math.cos(s.phase*.45+i);
    c.save(); c.translate(x,y); c.scale(r,r); c.rotate(.07*Math.sin(s.phase*.59+i));
    c.fillStyle = '#4a3045'; c.fillRect(-.14,1.42,.28,.23);
    c.strokeStyle = '#573244'; c.lineWidth = .032;
    for (const side of [-1,1]) {
      c.beginPath(); c.moveTo(side*.17,1.09); c.lineTo(side*.11,1.44); c.stroke();
    }
    for (let k=0;k<8;k++) {
      c.beginPath(); c.moveTo(0,-1.12);
      const l = Math.cos(k*Math.PI/8), right = Math.cos((k+1)*Math.PI/8);
      c.bezierCurveTo(l*1.42,-1.09,l*1.22,.34,l*.22,1.14);
      c.lineTo(right*.22,1.14); c.bezierCurveTo(right*1.22,.34,right*1.42,-1.09,0,-1.12);
      c.fillStyle = k%2 ? '#ffdfa4' : ['#c43a68','#38589b','#fa6747'][i%3];
      c.fill();
    }
    glow(c,'#ff971b',0,.72,1,1.06,.49+.5*s.bands[i*4]);
    glow(c,'#fff1ae',0,1.18,.28,.48,.24+.76*s.pulse);
    c.restore();
  }
}


function seabed(sc: Scene) {
  const {c,w,h,unit:u} = sc;
  fill(c,w,h,'#048eb2','#074476','#0e2359','#140e34');
  glow(c,'#63fff9',w*.37,0,w*.42,h*.86,.89);
  shafts(sc,'#91fff5',.33);
  for (let i=0;i<185;i++) {
    const p=dust[i], x=w*p.x, y=h*(1.03-.11*p.z-.21*Math.abs(2*p.x-1)**4);
    const len=u*(.015+.18*p.y);
    c.strokeStyle=['#075077','#142455','#151038','#060e2a'][i%4];
    c.lineWidth = len*.07;
    c.beginPath(); c.moveTo(x,y+u*.4); c.lineTo(x,y);
    for (let j=0;j<4;j++) {
      c.moveTo(x,y);
      c.quadraticCurveTo(x+len*(j-1.5)*.36,y-len*.4,x+len*(j-1.5)*.19,y-len*(.45+j*.16));
    }
    c.stroke();
  }
}

export function reef(sc: Scene) {
  const {c,w,h,s,unit:u,low,pan} = sc;
  layer(sc,'seabed',seabed);
  for (let i=0;i<(low ? 42 : 102);i++) {
    const p=dust[i], age=(p.y+s.phase*(.022+.068*p.speed))%1;
    c.globalAlpha=Math.sin(age*Math.PI)*(.32+.55*s.shimmer);
    c.strokeStyle='#b1faff'; c.lineWidth=.85;
    c.beginPath(); c.arc(p.x*w+u*.035*Math.cos(i+age*5),h*(1-age),.8+u*.008*p.z**3,0,tau); c.stroke();
  }
  c.globalAlpha=1;
  for (let i=0;i<(low ? 3 : 6);i++) {
    const p=dust[35+i], a=i+s.phase*(.97+p.speed);
    const r=u*(i===2 ? .117 : .023+.049*p.z);
    const x=w*[.13,.45,.69,.86,.32,.53][i]+u*.052*Math.cos(.52*a)-pan*r*.48;
    const y=h*[.53,.22,.35,.66,.39,.59][i]+u*.043*Math.sin(a)-r*.25*s.pulse;
    const color = i%2 ? '#60f7ff' : '#f2a4ff';
    c.save(); c.translate(x,y); c.rotate(.19*Math.sin(a*.55));
    c.scale(r,r);
    glow(c,color,0,-.23,2.5,2.7,.56+.39*s.bands[i*8]);
    c.strokeStyle=color;
    for (let k=0;k<11;k++) {
      const dx=(k-5)*.15;
      c.lineWidth=.019+.02*dust[k].x;
      c.globalAlpha=.39+.53*dust[k].z;
      c.beginPath(); c.moveTo(dx,0);
      for (let j=1;j<=18;j++) {
        const t=j/18;
        c.lineTo(dx+(.12+t*.26)*Math.sin(t*10-a+k*.4),t*(1.4+2.08*dust[k].speed));
      }
      c.stroke();
    }
    c.globalAlpha=1;
    c.scale(1+.09*Math.cos(a)+s.pulse*.17,1+.12*Math.sin(a));
    c.fillStyle=vertical(c,-1,.23,color+'ef',color+'40','#fff2ffb8');
    c.lineWidth=.028; c.beginPath(); c.moveTo(-1,0);
    c.bezierCurveTo(-1,-1.36,1,-1.36,1,0);
    for (let k=0;k<8;k++) c.quadraticCurveTo(.875-.25*k,.26,.75-.25*k,0);
    c.fill(); c.stroke();
    c.strokeStyle='#ffffff72';
    for (let k=-2;k<=2;k++) {
      c.beginPath(); c.moveTo(0,-1); c.quadraticCurveTo(k*.45,-.78,k*.34,.04); c.stroke();
    }
    c.restore();
  }
}

// Traces are routed once. Each packet follows the same three line segments.
function track(c: Ctx, w: number, h: number, k: number, t: number) {
  const lane = (k-10)/10;
  const start = .5-h/w*.115;
  const bend = start*(.49+.33*dust[k].z);
  const x = start*(1-t);
  const dy = Math.min(1,Math.max(0,(bend-x)/.14));
  const y = h*(.5+lane*(.106+.37*dy));
  c.lineTo(w*x,y);
  return [x*w,y];
}

function board({c,w,h,unit:u}: Scene) {
  fill(c,w,h,'#041327','#052937','#020f1a');
  c.fillStyle='#41ffcc1f';
  for (let x=0;x<w;x+=15) for (let y=0;y<h;y+=15) c.fillRect(x,y,1,1);
  for (const side of [1,-1]) {
    c.save(); c.translate(side<0 ? w : 0,0); c.scale(side,1);
    for (let k=0;k<=20;k++) {
      c.beginPath();
      for (let j=0;j<=90;j++) track(c,w,h,k,j/90);
      c.strokeStyle=k%3 ? '#32efcc5c' : '#36bfff78'; c.lineWidth=Math.max(.7,u*.0017); c.stroke();
      c.beginPath();
      const [x,y]=track(c,w,h,k,.88*dust[k].speed);
      c.fillStyle='#80fbde'; disc(c,x,y,u*.0039);
    }
    c.restore();
  }
  c.save(); c.translate(w/2,h/2);
  for (let j=0;j<4;j++) {
    c.fillStyle='#61d9bc';
    for (let i=-10;i<=10;i++) c.fillRect(i*u*.0106,u*.12,u*.005,u*.026);
    c.rotate(tau/4);
  }
  const r = u*.134;
  c.fillStyle='#011223'; c.fillRect(-r,-r,r*2,r*2);
  c.strokeStyle='#30fca9'; c.lineWidth=u*.002; c.strokeRect(-r,-r,r*2,r*2);
  c.restore();
}

export function circuit(sc: Scene) {
  const {c,w,h,unit:u,s,low}=sc;
  layer(sc,'board',board);
  for (const side of [1,-1]) {
    c.save(); c.translate(side<0 ? w : 0,0); c.scale(side,1);
    for (let k=0;k<=20;k+=low ? 2 : 1) {
      const p = dust[k], band=s.bands[k*2];
      const t=(p.y+s.phase*(.08+.19*p.speed))%1;
      const color=k%3 ? '#7affd1' : '#41caff';
      c.globalAlpha=Math.sin(Math.PI*t)*(.53+.47*band);
      c.beginPath();
      let xy=[0,0];
      for (let j=0;j<=6;j++) xy=track(c,w,h,k,1-t+j*.012);
      c.strokeStyle=color; c.lineWidth=Math.max(.8,u*.003); c.stroke();
      glow(c,color,xy[0],xy[1],u*.035,u*.032,.9);
      c.fillStyle='#defff9'; disc(c,xy[0],xy[1],u*(.003+.004*band));
    }
    c.restore();
  }
  c.save(); c.translate(w/2,h/2);
  glow(c,'#23ffc6',0,0,u*.32,u*.32,.49+.46*s.pulse);
  for (let j=0;j<6;j++) {
    c.rotate(s.phase*.083+j*.12);
    const r=u*(.019+j*.011+.016*s.pulse);
    c.strokeStyle=j%2 ? '#59ffcf' : '#baffef';
    c.lineWidth=Math.max(.7,u*.002);
    c.strokeRect(-r,-r,r*2,r*2);
  }
  c.restore();
}
