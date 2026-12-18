import { disc, dust, glow, layer, noise, tau, vertical, type Ctx, type Scene } from './art';

// Looking down a narrow street from pavement height. Use the same vanishing
// point for shopfronts, road markings, overhead wires and their reflections.
const eye = 568;
const pink = '#ff285d', blue = '#19eaff', mango = '#ff9848';
function line(c: Ctx, x: number, y: number, u: number, v: number, color: string, size: number) {
  c.beginPath();
  c.moveTo(x,y);
  c.lineTo(u,v);
  c.strokeStyle = color;
  c.lineWidth = size;
  c.stroke();
}

function skyline(c: Ctx) {
  c.fillStyle = vertical(c,0,eye,'#090f2e','#292363','#774881','#ff9087');
  c.fillRect(-800,0,1600,900);
  glow(c,'#fd5784',44,324,330,355,.47);
  for (let j=0;j<3;j++) {
    for (let i=-13;i<=13;i++) {
      const k = j*206+i*9;
      const x = i*34+j*14;
      const y = 145+noise(k+1)*264+81*j;
      const w = 27+noise(k+2)*42;
      c.fillStyle = ['#683c72','#392c61','#191d45'][j];
      c.fillRect(x,y,w,eye-y);
      c.fillRect(x+w*.18,y-10,w*.41,12);
      c.fillRect(x+w*.3,y-36,2,36);
      c.fillStyle = '#ff8875';
      c.fillRect(x+w*.3,y-36,3,3);
      for (let row=0;row<(eye-y-7)/10;row++) {
        c.fillStyle = row%3 ? '#ffbb88' : '#82cfff';
        for (let col=1;col<w/8-1;col++) {
          c.globalAlpha = .81*noise(k+row*112+col*3)**3;
          c.fillRect(x+8*col,y+10*row+7,5,3);
        }
      }
      c.globalAlpha = 1;
    }
  }
  // Stepped spire in the haze behind the alley.
  c.save();
  c.translate(-53,0);
  c.fillStyle = '#302153';
  for (let i=0;i<5;i++) {
    const y = 127+i*26, x = i*8+9;
    c.fillRect(-x,y,x*2,440-y);
    line(c,-x,y,x,y,'#fd548b',3);
    line(c,x,y,x,410,'#ff55a9',2);
  }
  for (let i=0;i<9;i++) line(c,i*9-38,244,i*9-38,418,'#8871b3',2);
  line(c,0,52,0,129,'#291e51',3);
  glow(c,pink,0,52,22,22,1);
  c.fillStyle = '#fff6ea';
  disc(c,0,52,2);
  c.restore();
  c.fillStyle = vertical(c,220,eye,'#f3769000','#ec718b4f','#ff877ec9');
  c.fillRect(-450,220,900,eye-220);
}

function shops(c: Ctx, side: number) {
  c.save();
  c.translate(0,eye);
  c.scale(side,1);
  function face(a: number, b: number, top: number, bottom: number, color: string) {
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(a,a*top);
    c.lineTo(b,b*top);
    c.lineTo(b,b*bottom);
    c.lineTo(a,a*bottom);
    c.fill();
  }
  for (let j=9;j>=0;j--) {
    const b = (side>0 ? 886 : 1010)*.688**j;
    const a = b*.685;
    const seed = side*74+22*j;
    const top = -1.1-noise(seed)*1.52;
    const light = (j+(side>0 ? 1 : 0))%3===0 ? blue : j%3===1 ? mango : pink;
    const wall = side===1 ? '#11132c' : '#0b152b';
    c.fillStyle = '#090e21';
    c.fillRect(a*.92,top*a,a*.11,(.214-top)*a);
    face(a,b,top,.215,wall);
    // Balconies, lit panes and window mullions.
    for (let floor=0; floor<5;floor++) {
      const y = -.32-.37*floor;
      if (y-.31<top) break;
      face(a,b,y-.31,y,'#060c1b');
      for (let i=0;i<10;i++) {
        const x = a+(b-a)*(.05+i*.093);
        const col = noise(seed+73*floor+i);
        const lamp = floor%3 ? '#ffae71' : light;
        face(x,x+a*.036,y-.263,y-.01,col>.66 ? lamp+'9f' : '#283551');
        if (col>.78) glow(c,lamp,x,x*(y-.14),x*.14,x*.27,.31);
        face(x,x+a*.004,y-.107,y+.03,'#00091d');
      }
      face(a*.98,b,y-.107,y-.097,'#020a14');
      face(a*.98,b,y-.042,y+.03,'#0a0b20');
      face(a,b,y+.025,y+.032,light+'69');
    }
    // Shop glass sits behind a luminous fascia and a striped awning.
    face(a,b,-.155,.215,'#050818');
    for (let i=0;i<9;i++) {
      const x = a+(b-a)*(.06+i*.098);
      face(x,x+a*.039,-.132,.185,i%4 ? light+'66' : '#ffd299b5');
      face(x,x+a*.039,.1,.176,'#081120cc');
      for (let k=0;k<(j%2 ? 4 : 12);k++) {
        const y = -.09+k*.014;
        face(x,x+a*.039,y,y+.004,'#170a22a9');
      }
    }
    face(.92*a,b,-.277,-.15,light+'88');
    face(.89*a,b,-.191,-.115,'#0b0b21');
    face(.89*a,b,-.116,-.102,light);
    face(.89*a,b,-.111,-.106,'#fffacb');
    for (let i=0;i<13;i++) {
      const x = .92*a+i*a*.041;
      face(x,x+.018*a,-.189,-.134,light+'40');
    }
    glow(c,light,a*1.17,-a*.124,a*.54,a*.16,.74);
    face(a*.86,b,.193,.219,'#1b1730');
    face(a*.86,b,.218,.224,light+'8a');
    line(c,a*.97,top*a,a*.97,.214*a,'#080e24',.021*a);
    for (let k=0;k<4;k++) {
      const x = a*(.91+.08*noise(seed+k));
      c.fillStyle = '#080f1e';
      c.fillRect(x,a*(.165-.079*noise(seed+22*k)),.013*a,.068*a);
    }
  }
  c.restore();
}

function cables(c: Ctx) {
  for (let i=0;i<14;i++) {
    const y = noise(i+87)*284-130;
    c.strokeStyle = '#080b1d';
    c.lineWidth = .9+noise(i+305)*2;
    c.beginPath();
    c.moveTo(-578,y);
    c.quadraticCurveTo(15,y+203+noise(i)*213,500,y+170*noise(i*26+8));
    c.stroke();
  }
  for (const side of [-1,1]) {
    const x = side*(side>0 ? 259 : 329);
    line(c,x,147,x,eye+88,'#070b1e',12);
    for (let i=0;i<3;i++) {
      line(c,x-40,178+36*i,x+40,178+36*i,'#070b1e',6);
      for (let j=0;j<4;j++) c.fillRect(x-37+22*j,166+36*i,7,12);
    }
  }
}

// Mounts, glass tubes and enamel panels are drawn once. The pools of
// coloured light they throw onto the road respond to separate audio bands.
const signs = [
  [-539,126,103,259,blue,'JAZZ'], [-309,289,118,81,mango,'PHỞ'],
  [-189,353,42,116,pink,'BAR'], [-109,447,59,37,blue,'24h'],
  [541,264,222,105,pink,'CÀ PHÊ'], [371,65,90,237,pink,'ĐÊM'],
  [223,238,65,187,blue,'HOTEL'], [120,405,54,72,mango,'86'],
] as const;

function signage(c: Ctx) {
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  for (const [x,y,w,h,color,label] of signs) {
    c.save();
    c.translate(x,y);
    const direction = Math.sign(x);
    for (let i=0;i<2;i++) line(c,0,h*(.12+.76*i),direction*w*1.27,h*(.12+.76*i),'#08091a',h*.036);
    c.fillStyle='#05081a';
    c.fillRect(-w*.5,-6,w,h+12);
    c.fillStyle=color+'29';
    c.fillRect(-w*.47,0,w*.94,h);
    c.beginPath();
    c.roundRect(-w*.44,3,w*.88,h-6,Math.min(w,h)*.088);
    c.shadowColor = color;
    c.shadowBlur = 13;
    c.strokeStyle=color;
    c.lineWidth=Math.min(w,h)*.052;
    c.stroke();
    c.strokeStyle='#fff7ec';
    c.lineWidth*=.29;
    c.stroke();
    const lines = h>w*1.5 ? [...label] : [label];
    const pitch = h*.81/lines.length;
    c.font = '700 '+Math.min(pitch*(lines.length===1 ? .66 : .89),w*.71)+'px "Segoe UI", sans-serif';
    c.fillStyle = label === 'JAZZ' || label === 'ĐÊM' ? '#261129' : '#fff7e9';
    lines.forEach((word,i) => {
      const y = h*(lines.length===1 ? .128 : .097)+pitch*(i+.5);
      c.strokeStyle = lines.length === 1 ? color : '#fff7e9';
      c.lineWidth = pitch*.036;
      c.strokeText(word,0,y,w*.74);
      c.fillText(word,0,y,w*.74);
    });
    c.restore();
  }
}

// Broken vertical reflections on asphalt, rippled by air and tyres.
function road(c: Ctx, tile: boolean) {
  c.fillStyle = vertical(c,eye,900,'#bc5974','#302143','#071128');
  c.beginPath();
  c.moveTo(-8,eye);
  c.lineTo(8,eye);
  c.lineTo(1544,900);
  c.lineTo(-1544,900);
  c.fill();
  c.save();
  c.clip();
  glow(c,'#ffa987',0,eye,124,230,.81);
  for (const [x,,,h,color] of signs) {
    const y = eye+.24*Math.abs(x);
    glow(c,color,x,y+h*.28,h*1.08,h*1.75,.56);
    glow(c,color,x,y+h*.28,h*.3,h*1.88,.84);
  }
  for (let i=0;i<(tile ? 200 : 6600);i++) {
    const p = noise(i*7)**1.6;
    const y = eye+336*p;
    const x = (noise(i*7+1)-.5)*Math.min(1750,p*3530);
    const len = (2+78*p)*noise(i*7+2);
    c.fillStyle = noise(i*7+3)<.79 ? '#060b21' : '#ffc5ae';
    c.globalAlpha = noise(i*7+5)**2*.77;
    c.fillRect(x-len/2,y,len,.36+noise(i*7+4)*p*5);
  }
  c.globalAlpha = 1;
  for (const side of [-1,1]) {
    for (let j=0;j<6;j++) {
      const y = 280*.56**j;
      line(c,side*2.9*y,eye+y,side*1.94*y,eye+y*.67,'#fff4b975',y*.026);
    }
  }
  c.restore();
}

function buildings({c,w,h,tile}: Scene) {
  c.save();
  c.translate(w*.5,0);
  c.scale(w/1600,h/900);
  c.fillStyle = "#070b1e";
  skyline(c);
  shops(c,-1);
  shops(c,1);
  // Recessed doors, hanging lanterns and two different shop displays.
  for (const side of [-1,1]) {
    c.save();
    c.translate(side*691,521);
    c.transform(side,-.095,0,1,0,0);
    c.fillStyle = '#080d21';
    c.fillRect(-57,0,130,195);
    c.fillStyle = side === 1 ? '#e34c46' : '#118198';
    c.fillRect(-49,19,114,135);
    for (let i=0;i<6;i++) {
      c.fillStyle = '#0e1024';
      c.fillRect(-46+20*i,19,5,135);
      c.fillRect(-46,21+26*i,112,3);
    }
    for (let i=0;i<(side===1 ? 5 : 3);i++) {
      const x = -36-i*49;
      const y = 26+i*4;
      line(c,x,-18,x,y,'#080b1b',3);
      c.fillStyle = side === 1 ? '#ff6935' : '#b4faff';
      c.beginPath();
      c.ellipse(x,y,14,21,0,0,tau);
      c.fill();
      for (let j=-2;j<=2;j++) line(c,x-12,y+j*7,x+12,y+j*7,'#06132855',1.7);
      glow(c,side===1 ? '#ff5833' : blue,x,y,64,78,.82);
    }
    c.restore();
  }
  cables(c);
  signage(c);
  road(c,tile);
  c.restore();
}

function umbrella(c: Ctx, breeze: number) {
  c.save();
  c.translate(154,703);
  c.fillStyle = '#090c20';
  c.fill(new Path2D('M-14 -5 L-8 -67 -19 -70 -13 -123 -6 -130 -8 -141 Q0 -156 8 -141 L6 -130 14 -123 23 -70 12 -68 10 -4 14 1 2 1 0 -54 -6 -6 -5 1 -19 1Z'));
  line(c,-12,-119,-9,-102,'#0c1328',9);
  line(c,-13,-121,-19,-72,'#f88d8e',2.4);
  line(c,16,-120,22,-72,blue,2.4);
  line(c,-13,0,-20,109,'#100f25bf',9);
  line(c,7,0,11,108,'#100f25bf',8);
  c.translate(-7,-99);
  c.rotate(-.09+.035*Math.sin(breeze));
  line(c,0,0,0,-92,'#120d23',3);
  c.fillStyle = vertical(c,-89,-48,'#ff9781','#ed2553','#8f1039');
  c.beginPath();
  c.moveTo(-81,-43);
  c.bezierCurveTo(-55,-101,55,-101,81,-43);
  for (let i=0;i<4;i++) c.quadraticCurveTo(61-i*40.5,-55,40.5-i*40.5,-43);
  c.fill();
  c.strokeStyle = '#590e2e8a';
  c.lineWidth = 1.4;
  for (let j=-1;j<=1;j++) {
    c.beginPath();
    c.moveTo(0,-86);
    c.quadraticCurveTo(34*j,-82,40.5*j,-43);
    c.stroke();
  }
  c.restore();
}

export function street(sc: Scene) {
  const { c,w,h,s,unit,tile,low,max } = sc;
  layer(sc,'street',buildings);
  c.save();
  c.translate(w*.5,0);
  c.scale(w/1600,h/900);
  c.globalCompositeOperation = 'lighter';
  // Slightly stagger the light travelling down the street after a kick.
  signs.forEach(([x,y,width,height,color],i) => {
    const band = s.bands[3+i*6];
    const arrival = Math.max(0,1-Math.abs(s.ripple-.59*Math.abs(x)/550)*5)*s.impact;
    const light = Math.min(1,.13+band*.37+arrival*.6+(i%2 ? s.snare : s.kick)*.56);
    glow(c,color,x,y+height*.5,width*1.72,height*1.46,light);
    glow(c,color,x,eye+.48*Math.abs(x),width*.82,height*1.8,light*.83);
    if (!tile) {
      for (let j=0;j<24;j++) {
        const p = dust[24*i+j];
        const t = .5+.5*Math.sin(p.y*16+s.phase*(.8+p.speed));
        c.globalAlpha = light*t;
        c.fillStyle = color;
        c.fillRect(x+(p.x-.56)*width*1.37,eye+Math.abs(x)*.25+p.y*height,6+p.z*width*.51,1+p.speed*2);
      }
      c.globalAlpha = 1;
    }
  });
  glow(c,'#ff606f',0,eye,352,146,.28+.56*s.pulse);
  for (let i=0;i<26;i++) {
    const p = dust[i];
    const x = Math.sign(p.x-.5)*(20+p.z*168);
    const y = eye-22+p.z*(p.y-.47)*88;
    const r = 1.6+p.speed*3;
    glow(c,i%2 ? pink : blue,x,y,r*6,r*6,.78);
    c.fillStyle = '#ffdca9';
    disc(c,x,y,r);
  }
  c.globalCompositeOperation='source-over';
  umbrella(c,s.phase);
  c.restore();
  if (tile) return;
  c.save();
  c.lineWidth = Math.max(.6,unit*.0012);
  c.strokeStyle = '#c3e9ff';
  for (let j=0;j<(low ? 1 : max ? 4 : 3);j++) {
    c.globalAlpha = (.12+.04*j)*(.85+s.high*.42+s.shimmer);
    c.beginPath();
    for (let i=0;i<79;i++) {
      const p = dust[j*79+i];
      const t = (p.y+s.phase*(.72+p.z*.74))%1;
      const x = p.x*(w+.11*unit)-unit*.102*t;
      const length = unit*(.016+.023*j)*p.speed;
      c.moveTo(x,t*h);
      c.lineTo(x-length*.102,t*h+length);
    }
    c.stroke();
  }
  if (!low) {
    for (let i=0;i<58;i++) {
      const p = dust[i];
      const t = (p.speed+s.phase*(.7+p.z))%1;
      c.globalAlpha = (1-t)*(.24+.51*s.shimmer);
      c.beginPath();
      c.ellipse(p.x*w,h*(.83+.17*p.y),unit*t*.027,unit*t*.004,0,0,tau);
      c.stroke();
    }
  }
  c.restore();
}
