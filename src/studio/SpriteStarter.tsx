import { useState } from 'react';
import { Clapperboard, Plus } from 'lucide-react';
import { t } from '../i18n';
import { api, type Op } from './types';
import { frameMs } from './sprite';

const key:Record<string,string> = {
  k:'#16182f', n:'#303356', b:'#546195', p:'#a2adcf', w:'#fff6dc', y:'#ffcb58',
  o:'#fc773c', r:'#c13754', d:'#732855', a:'#1d8996', c:'#54f7df'
};
const helmet = [
  '...kk...........kk..',
  '..kyyk.........kyyk.',
  '..kyoykkkkkkkkkyoyk.',
  '..kowwwwwwwwwwwwyok.',
  '..koyyyyyyyyyyyyyok.',
  '.koyyyyooooooooooyok',
  '.kyyyokkkkkkkkkkkkkk',
  'kyyyoknnnnnnnnnnnnnk',
  'kyooknkkkkkkkkkkkkkk',
  'kookbnkkkcckkkkkcckk',
  'kookbnkkkcckkkkkcckk',
  'krokbnkkkaakkkkkaakk',
  '.krokbnkkkkkkkkkkknk',
  '..krokkkkkkkkkkkkkk.',
  '...krooyyyyyyyyyyk..',
  '....kkkkkkkkkkkkk...'
];
const parts:[string,string,number,number,string[]][] = [
  ['lop-1','Scarf',7,26,['.kkkkkk....kkkkkkk','krrroorrrrryyoorrk','.krrrroooorrrrrdk','..krrddddddddkkk.','.kddkkk....kk....','kk...............']],
  ['far-arm','Arm R',28,28,['.kkk.','kbbnk','kbbnk','knnnk','krrdk','krrok','kdddk','.kkk.']],
  ['far-leg','Boot R',25,33,['.kkk...','kbbnk..','kbbnk..','knnnk..','knnnkk.','krrrokk','kdddddk','kkkkkkk']],
  ['near-leg','Boot L',19,33,['.kkk...','kppbk..','kbbnk..','knnnk..','krrrkk.','kyyyook','koorrrk','kkkkkkk']],
  ['body','Jacket',17,25,['..kkkkkkkkkk..','.koyyyyyyyyokk','krrrrroooorrrk','kkkddddddddkk.','.knbbbbbwwyk..','.knpbbbnwwyk..','.knpbbbbyyok..','.knnbbbbnnnk..','.krrrrrryyok..','..knnnnnnnk...','...kkkkkkk....']],
  ['near-arm','Arm L',16,28,['.kkkk.','kpppbk','kpbbnk','kbbbnk','knnnnk','kyyyok','kyyork','koorrk','.kkkk.']],
  ['head','Helmet',15,11,helmet]
];

// A fully editable example. Each part is painted once and shared by the copied cels.
export function courier(): Op[] {
  const ops: Op[] = [{op:'set_meta',palette:Object.values(key)}];
  for (const [id,name,x,y,rows] of parts) {
    ops.push(id==='lop-1'?{op:'set_layer',layer:id,name}:{op:'add_layer',id,name},
      {op:'pixels',layer:id,x,y,rows,key});
  }
  const frame = (i:number) => 'f'+(i+1);
  for (let i=0;i<24;i++) {
    const ms = frameMs(i%8,i<8?8:i<16?14:12);
    ops.push(i ? {op:'add_frame',id:frame(i),copy:'f1',at:i,ms} : {op:'set_frame',frame:'f1',ms});
  }
  ops.push({op:'set_tags',tags:['Idle','Run','Jump'].map((name,i)=>({name,from:8*i,to:8*i+7,loop:i!==2}))});
  const heights = [0,0,0,0,0,0,0,0, 0,-1,-2,-1,0,-1,-2,-1, 1,2,-3,-7,-9,-6,1,0];
  const swing = [0,0,0,0,0,0,0,0, 34,0,-34,-48,-34,0,34,48, 0,-20,-45,-55,-40,-22,-12,0];
  const rig = (layer:string,x:number,y:number,angles:number[],dy:number[]=[]) => {
    const keys = angles.flatMap((angle,i) => i<8 && i%2===1 && i!==7 ? [] :
      [{frame:frame(i),angle,dx:0,dy:dy[i]||0,ease:'smooth'}]);
    ops.push({op:'set_joint',layer,joint:{x,y,parent:layer==='body'?null:'body',keys}});
  };
  rig('body',24,33,heights.map((_,i)=>i<8?0:i<16?9:[0,9,4,-4,-7,0,7,0][i-16]),heights);
  rig('head',25,26,heights.map((_,i)=>i<8?0:i<16?-6:0),[0,0,-1,-1,-2,-1,-1,0]);
  rig('near-arm',19,30,swing.map((v,i)=>i<8?8:v*1.4));
  rig('far-arm',30,30,swing.map(v=>-v*1.4));
  rig('near-leg',22,34,swing.map(v=>-v));
  rig('far-leg',28,34,swing);
  rig('lop-1',23,27,heights.map((v,i)=>i<8?-8+Math.round(Math.sin(i*Math.PI/4)*7):i<16?-5-v*5:[-5,-13,-26,-33,-9,21,32,-5][i-16]));
  const events: Record<number,string> = {8:'step',12:'step',18:'jump',22:'land'};
  heights.forEach((v,i)=>ops.push({op:'set_frame',frame:frame(i),event:events[i],hitbox:{x:17,y:14+v,w:15,h:27}}));
  return ops;
}

interface StarterProps { busy:boolean; run:(job:()=>Promise<void>)=>Promise<void>; onOpen:(id:string)=>void }
export function SpriteStarter({busy,run,onOpen}:StarterProps) {
  const [size,setSize]=useState(64);
  const start=(sample:boolean)=>void run(async()=>{
    const side=sample?48:size;
    const asset=await api().create({kind:'image',type:'sprite',style:'pixel',pixel:true,w:side,h:side,name:sample?'Mochi Express':'Sprite'});
    if(sample)await api().apply(asset.id,courier(),{label:t('Nhân vật mẫu')});
    onOpen(asset.id);
  });
  return <div className="st-starter">
    <div><Clapperboard size={17}/><b>{t('Hoạt ảnh game 2D')}</b></div>
    <div>
      <select aria-label={t('Kích thước sprite')} value={size} onChange={e=>setSize(Number(e.target.value))}>
        {[16,32,48,64,96,128,256,512].map(v=><option key={v} value={v}>{v} × {v}</option>)}
      </select>
      <button type="button" className="st-btn" disabled={busy} onClick={()=>start(false)}><Plus size={13}/> Pixel sprite</button>
    </div>
    <button type="button" className="st-sample" disabled={busy} onClick={()=>start(true)}>
      <svg viewBox="0 0 20 16" width={40} height={32} shapeRendering="crispEdges" aria-hidden>
        {helmet.map((row,y)=>[...row].map((c,x)=>key[c]&&<rect key={x} x={x} y={y} width={1} height={1} fill={key[c]} />))}
      </svg>
      <span>{t('Nhân vật mẫu')}<em>Idle · Run · Jump</em></span>
    </button>
  </div>;
}
