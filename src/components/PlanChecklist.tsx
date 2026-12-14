import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Circle, CircleCheck, CircleDot, ListChecks, LoaderCircle } from 'lucide-react';
import type { AgentPlanItem, AgentPlanStatus } from '../types';
import { t } from '../i18n';
import './AgentPanel.css';

const PLAN_STATUS_LABEL: Record<AgentPlanStatus, string> = { pending: 'chưa làm', in_progress: 'đang làm', done: 'xong' };

/**
 * Checklist kế hoạch do model lập (tool `plan` của Agent, hoặc kế hoạch của CLI) — chỉ để xem, không có nút nào thực thi gì.
 * Văn bản mục do model viết (không tin cậy) nên chỉ render bằng text thuần của React (không markdown/HTML).
 * `active` = false ⇒ không có lượt nào đang chạy: bước "đang làm" hiện chấm tĩnh thay vì vòng quay.
 * `foldWhenDone`: xong hết và lượt đã kết thúc ⇒ tự thu còn một dòng (bấm để xem lại).
 */
export function PlanChecklist({ plan, active = true, foldWhenDone = false }: { plan: { items: AgentPlanItem[] }; active?: boolean; foldWhenDone?: boolean }) {
  const total = plan.items.length;
  const done = plan.items.filter(i => i.status === 'done').length;
  const finished = foldWhenDone && !active && done === total;
  const [open, setOpen] = useState(!finished);
  useEffect(() => setOpen(!finished), [finished]);
  return (
    <div className="agent-plan" role="region" aria-label={t('Kế hoạch của agent')}>
      <button className="agent-plan-head" onClick={() => setOpen(o => !o)} aria-expanded={open} title={t('Kế hoạch do agent lập; chỉ để hiển thị, không tự thực thi gì')}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <ListChecks size={14} />
        <strong>{t('Kế hoạch')}</strong>
        <span className="agent-plan-count">{t('{done}/{total} xong', { done, total })}</span>
        <span className="agent-plan-bar" aria-hidden="true"><span className="agent-plan-fill" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></span>
      </button>
      {open && (
        <ul className="agent-plan-list">
          {plan.items.map((item, i) => (
            <li key={i} className={`agent-plan-item ${item.status}`}>
              <span className="agent-plan-icon" role="img" aria-label={t(PLAN_STATUS_LABEL[item.status])} title={t(PLAN_STATUS_LABEL[item.status])}>
                {item.status === 'done' ? <CircleCheck size={14} /> : item.status === 'in_progress' ? (active ? <LoaderCircle size={14} className="agent-spin" /> : <CircleDot size={14} />) : <Circle size={14} />}
              </span>
              <span className="agent-plan-text">{item.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
