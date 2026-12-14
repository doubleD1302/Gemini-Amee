import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { Slider } from './Fields';
import type { ModelScene } from './scene';
import type { Rig } from './types';
import type { Act } from './useAsset';

type Row = [string, number][];

function rebalance(row: Row, bone: string, target: number, fallback: string): Row {
  const rest = row.filter(([b]) => b !== bone).sort((a,b) => b[1]-a[1]).slice(0,3);
  if (!rest.length && fallback) rest.push([fallback,1]);
  const sum = rest.reduce((n, [,w]) => n+w,0);
  if (!sum || target >= 1) return [[bone,1]];
  const out: Row = rest.map(([b,w]) => [b, (1-target)*w/sum]);
  if (target > 0) out.push([bone,target]);
  return out;
}

export function Weights({ scene, rig, part, act, refresh, close }: {
  scene: ModelScene; rig: Rig; part: string; act: Act; refresh: unknown; close: () => void;
}) {
  const [selected, select] = useState(''), [size, resize] = useState(15), [weight, setWeight] = useState(1);
  const bone = rig.bones.find(b => b.id === selected)?.id || rig.bones[0].id;
  useEffect(() => {
    const m = scene.data(part);
    if (!m?.sw || !m.si) return;
    const rows = new Map<number, Row>(), pending: Record<number, Row> = {};
    for (let i=0; i<m.tri.length; i++) {
      const v = m.tri[i];
      if (rows.has(v)) continue;
      const row: Row = [];
      for (let j=i*4; j<i*4+4; j++) if (m.sw[j]) row.push([rig.bones[m.si[j]].id, m.sw[j]]);
      rows.set(v,row);
    }
    const colors = new Float32Array(m.tri.length*3), view = scene.weightView(part, colors);
    if (!view) return;
    const draw = () => {
      for (let i=0; i<m.tri.length; i++) {
        const v = m.tri[i], w = (pending[v] || rows.get(v)!).find(([b])=>b===bone)?.[1] || 0;
        colors[i*3] = w; colors[i*3+1] = 2*w*(1-w); colors[i*3+2] = (1-w)*.75;
      }
      view.update();
    };
    draw();
    const canvas = scene.canvas, fallback = rig.bones.find(b=>b.id!==bone)?.id || '';
    let pointer: number | null = null;
    const sample = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      e.stopImmediatePropagation();
      const hit = scene.surfaceAt(e.clientX,e.clientY);
      if (hit?.part !== part) return;
      for (const [v,row] of rows) {
        if (view.distance(v,hit.p) <= size / 100) pending[v] = rebalance(row,bone,weight,fallback);
      }
      draw();
    };
    const down = (e: PointerEvent) => {
      if (e.button || pointer !== null) return;
      pointer = e.pointerId;
      canvas.setPointerCapture(pointer);
      sample(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      e.stopImmediatePropagation();
      pointer = null;
      const changed = { ...pending };
      for (const v of Object.keys(pending)) delete pending[+v];
      if (e.type === 'pointercancel') draw();
      else if (Object.keys(changed).length) void act([{ op:'set_weights',part,count:m.nv,rows:changed }],{label:t('Cọ trọng số')}).then(s=>{ if (!s) draw(); });
    };
    canvas.addEventListener('pointerdown',down,true);
    canvas.addEventListener('pointermove',sample,true);
    canvas.addEventListener('pointerup',up,true);
    canvas.addEventListener('pointercancel',up,true);
    return () => {
      view.dispose();
      canvas.removeEventListener('pointerdown',down,true);
      canvas.removeEventListener('pointermove',sample,true);
      canvas.removeEventListener('pointerup',up,true);
      canvas.removeEventListener('pointercancel',up,true);
    };
  }, [scene, part, rig, refresh, act, bone, size, weight]);
  return <div className="st-weights">
    <select aria-label={t('Xương để vẽ')} value={bone} onChange={e=>select(e.target.value)}>{rig.bones.map(b=><option key={b.id}>{b.id}</option>)}</select>
    <Slider label={t('Bán kính (cm)')} min={1} max={100} step={1} value={size} onChange={resize}/>
    <Slider label={t('Trọng số')} min={0} max={1} step={.01} value={weight} onChange={setWeight}/>
    <div className="st-row"><button className="st-btn" onClick={()=>void act([{op:'set_weights',part,rows:null}],{label:t('Đặt lại trọng số')})}>{t('Đặt lại trọng số')}</button>
      <button className="st-btn" onClick={close}>{t('Xong')}</button></div>
  </div>;
}
