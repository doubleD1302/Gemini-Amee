import { useEffect, useState } from 'react';
import { Bot, ChevronDown } from 'lucide-react';
import { t } from '../i18n';
import type { BridgeConnection, CliModels, CliProfile, CliQuotaEntry, StudioApi as AppApi } from '../types';
import { QuotaBars, QuotaChip } from '../components/CliQuota';
import { quotaLevel, quotaParts, useCliQuotas, useNow } from '../utils/cliQuota';
import { Menu } from './EditorFrame';

export interface BrainChoice { kind: 'cli'; profileId: string; model: string; effort: string }
const KEY = 'gps.studioBrain';
const app = () => (window as unknown as { studio: AppApi }).studio;
const read = (key = KEY): BrainChoice | null => { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && v.kind === 'cli' && typeof v.profileId === 'string' && v.profileId ? { kind: v.kind, profileId: String(v.profileId || ''), model: String(v.model || ''), effort: String(v.effort || '') } : null; } catch { return null; } };
const models = new Map<string, CliModels>();

export interface Brain { choice: BrainChoice | null; set: (b: BrainChoice) => void; profiles: CliProfile[]; problem: string }
/** Danh sách AI dùng được và lựa chọn hiện tại (nhớ giữa các lần mở). Chưa chọn thì lấy tài khoản CLI đã đăng nhập đầu tiên. */
export function useBrain(_connection: BridgeConnection): Brain {
  const [profiles, setProfiles] = useState<CliProfile[]>([]), [choice, setChoice] = useState<BrainChoice | null>(read), [loaded, setLoaded] = useState(false);
  useEffect(() => { let on = true; app().cli.profiles().then(p => { if (on) { setProfiles(p); setLoaded(true); } }, () => { if (on) setLoaded(true); }); const off = app().cli.onProfiles?.(setProfiles); return () => { on = false; off?.(); }; }, []);
  function set(b:BrainChoice) {
    setChoice(b);
    try {localStorage.setItem(KEY,JSON.stringify(b));localStorage.setItem(KEY+'.'+b.profileId,JSON.stringify(b));}catch { /* memory only */ }
  }
  useEffect(()=>{
    const first = profiles.find(p=>p.loggedIn);
    if(loaded && !choice && first) set({kind:'cli',profileId:first.id,model:'',effort:''});
  },[choice,loaded,profiles]);
  const p = profiles.find(x=>x.id===choice?.profileId);
  return {choice:p?.loggedIn ? choice : null,profiles,set,
    problem:!loaded||p?.loggedIn ? '' : p ? t('{name} chưa đăng nhập. Đăng nhập ở khung CLI.', { name: p.kindLabel+' · '+p.name }) : t('Đăng nhập ở khung CLI rồi chọn tài khoản cho Studio.')};
}
export const brainLabel = (b: Brain) => { if (!b.choice) return t('Chọn AI'); const p = b.profiles.find(x => x.id === b.choice!.profileId); return p ? `${p.kindLabel.replace(/ CLI$/, '')} · ${p.name}` : t('Chọn AI'); };

export function BrainPicker({ brain, align = 'left' }: { brain: Brain; align?: 'left' | 'right' }) {
  const { choice } = brain, selected = choice?.kind === 'cli' ? choice.profileId : '';
  return <Menu align={align} className="wide st-brain" title={t('AI nhận việc')} button={<><Bot size={14} /><span>{brainLabel(brain)}</span>{selected && <QuotaChip profileId={selected} />}<ChevronDown size={11} /></>}>{() => <Accounts brain={brain} />}</Menu>;
}
function Accounts({ brain }: { brain: Brain }) {
  const { choice } = brain, quotas = useCliQuotas(), now = useNow();
  const profiles = [...brain.profiles].sort((a, b) => Number(b.loggedIn) - Number(a.loggedIn)), chosen = choice?.kind === 'cli' ? profiles.find(p => p.id === choice.profileId) : null;
  return <div className="st-brains">
    {choice && chosen && <div className="st-brain-detail">
      {chosen.loggedIn && <><h4>{t('Hạn mức của {name}', { name: chosen.name })}</h4><QuotaBars entry={quotas[chosen.id]} /></>}
      <Models key={choice.profileId} choice={choice} set={brain.set} />
    </div>}
    {profiles.map(p => <button key={p.id} type="button" disabled={!p.loggedIn} className={choice?.profileId === p.id ? 'on' : ''} onClick={() => brain.set({...read(KEY+'.'+p.id) || {model:'',effort:''},kind:'cli',profileId:p.id})}><i className={p.loggedIn ? 'ok' : ''} /><b>{p.kindLabel.replace(/ CLI$/, '')}</b><span className="st-brain-name">{p.name}</span><em>{p.loggedIn ? <QuotaLine entry={quotas[p.id]} now={now} /> : t('chưa đăng nhập')}</em></button>)}
  </div>;
}
/** Hạn mức còn lại của một tài khoản, gọn trên một dòng. */
function QuotaLine({ entry, now }: { entry: CliQuotaEntry | undefined; now: number }) {
  const parts = quotaParts(entry?.quota, now);
  if (!parts.length) return <>{!entry ? t('Đang đọc hạn mức…') : entry.quota ? t('Không có hạn mức') : t('Chưa đọc được hạn mức')}</>;
  return <>{parts.map((p, i) => <span key={i} className={`st-brain-quota ${quotaLevel(p.left)}`}>{t(p.label)} <b>{p.left}%</b></span>)}</>;
}
function Models({ choice, set }: { choice: BrainChoice; set: (b: BrainChoice) => void }) {
  const [revision,refresh]=useState(0);
  const [list, setList] = useState<CliModels | null>(models.get(choice.profileId) || null);
  useEffect(() => { if (list) return; let on = true; app().cli.models(choice.profileId,revision>0).then(m => { models.set(choice.profileId, m); if (on) setList(m); }, () => { if (on) setList({ models: [], efforts: [] }); }); return () => { on = false; }; }, [choice.profileId, list,revision]);
  const model = list?.models.find(m => m.id === choice.model), efforts = model?.efforts || [];
  return <div className="st-brain-models">
    <label>{t('Model')}<select value={choice.model} onChange={e => set({ ...choice, model: e.target.value, effort: '' })}>{choice.model && !model && <option value={choice.model}>{choice.model}</option>}<option value="">{list ? t('Mặc định của CLI') : t('Đang đọc…')}</option>{(list?.models || []).map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
    <button type="button" className="st-tool" disabled={!list} onClick={()=>{setList(null);refresh(x=>x+1);void app().cli.quotas?.(true).catch(()=>{});}}>{t('Cập nhật model và hạn mức')}</button>
    {efforts.length > 0 && <label>{t('Mức suy nghĩ')}<select value={choice.effort} onChange={e => set({ ...choice, effort: e.target.value })}><option value="">{t('Mặc định của CLI')}</option>{efforts.map(x => <option key={x} value={x}>{x}</option>)}</select></label>}
  </div>;
}
