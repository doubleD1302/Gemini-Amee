import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle, Brain, Check, ChevronDown, Cpu, ExternalLink,
  Globe2, HelpCircle, LoaderCircle, RefreshCw, Sparkles, Zap
} from 'lucide-react';
import type { GeminiModelState } from '../types';

export interface PresetModelDef {
  id: 'auto' | 'gemini-pro' | 'gemini-thinking' | 'gemini-flash';
  label: string;
  shortLabel: string;
  desc: string;
  badge?: string;
}

export const MODEL_PRESETS: PresetModelDef[] = [
  {
    id: 'auto',
    label: 'Theo Gemini Web (Tự động)',
    shortLabel: 'Theo Web',
    desc: 'Giữ nguyên và đồng bộ theo model đang bật trên tab gemini.google.com'
  },
  {
    id: 'gemini-pro',
    label: 'Gemini Pro · Chuyên sâu',
    shortLabel: 'Gemini Pro',
    desc: 'Tự khớp bản Pro / Cao trên Gemini Web · Tốt nhất cho codebase lớn',
    badge: 'Khuyên dùng'
  },
  {
    id: 'gemini-thinking',
    label: 'Gemini Thinking · Suy luận',
    shortLabel: 'Thinking',
    desc: 'Tự khớp bản Thinking / Tư duy từng bước · Tìm bug logic phức tạp'
  },
  {
    id: 'gemini-flash',
    label: 'Gemini Flash · Siêu tốc',
    shortLabel: 'Gemini Flash',
    desc: 'Tự khớp bản Flash / Nhanh · Phản hồi tức thì cho tác vụ gọn'
  }
];

export function friendlyModelLabel(modelId: string): string {
  if (!modelId || modelId === 'auto') return 'Theo Gemini Web';
  const preset = MODEL_PRESETS.find(p => p.id === modelId);
  return preset ? preset.shortLabel : modelId;
}

function presetIcon(id: string) {
  if (id === 'gemini-pro' || /pro|cao|ultra|advanced/i.test(id)) return <Sparkles size={14} className="ms-ico pro" />;
  if (id === 'gemini-thinking' || /think|suy luận|tư duy/i.test(id)) return <Brain size={14} className="ms-ico think" />;
  if (id === 'gemini-flash' || /flash|nhanh|fast|lite/i.test(id)) return <Zap size={14} className="ms-ico flash" />;
  return <Globe2 size={14} className="ms-ico auto" />;
}

function matchesPreset(currentWebLabel: string, presetId: string): boolean {
  if (!currentWebLabel) return false;
  const c = currentWebLabel.toLowerCase();
  if (presetId === 'gemini-pro') return /\bpro\b|advanced|ultra|\bcao\b|\bhigh\b/.test(c);
  if (presetId === 'gemini-thinking') return /think|suy luận|suy luan|tư duy|reasoning/.test(c);
  if (presetId === 'gemini-flash') return /flash|nhanh|fast|lite|thấp|low/.test(c);
  return false;
}

interface ModelSwitcherProps {
  connected: boolean;
  selectedModel: string;
  modelState: GeminiModelState;
  onSelectModel: (target: string) => void;
  onScanModels: () => void;
  onOpenGemini: () => void;
  onOpenGuide: () => void;
}

export function ModelSwitcher({
  connected,
  selectedModel,
  modelState,
  onSelectModel,
  onScanModels,
  onOpenGemini,
  onOpenGuide
}: ModelSwitcherProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  const isSyncing = modelState.syncStatus === 'syncing';
  const hasWebCurrent = connected && Boolean(modelState.current);
  const activeDisplay = isSyncing && modelState.desired
    ? `Đang đổi → ${friendlyModelLabel(modelState.desired)}`
    : hasWebCurrent
    ? modelState.current
    : friendlyModelLabel(selectedModel);

  const badgeState = isSyncing
    ? 'syncing'
    : modelState.syncStatus === 'error'
    ? 'error'
    : hasWebCurrent
    ? 'synced'
    : connected
    ? 'online'
    : 'offline';

  const handleChoose = (target: string) => {
    onSelectModel(target);
    setOpen(false);
  };

  return (
    <div className="ms-root" ref={wrapRef}>
      <button
        type="button"
        className={`ms-trigger ${open ? 'open' : ''} ${badgeState}`}
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={
          hasWebCurrent
            ? `Đang đồng bộ trực tiếp với Gemini Web: ${modelState.current} (bấm để đổi model)`
            : connected
            ? 'Đã kết nối Extension · Bấm để chọn hoặc quét model từ Gemini Web'
            : 'Chưa kết nối Extension · Chọn cấu hình suy luận hoặc mở Gemini Web để đồng bộ'
        }
      >
        <span className="ms-trigger-icon">
          {isSyncing ? <LoaderCircle size={14} className="spin" /> : <Cpu size={14} />}
        </span>
        <span className="ms-trigger-meta">
          <span className="ms-trigger-kicker">Model</span>
          <strong className="ms-trigger-name">{activeDisplay}</strong>
        </span>
        <span className={`ms-sync-tag ${badgeState}`}>
          {isSyncing
            ? 'Đồng bộ…'
            : badgeState === 'error'
            ? 'Cần kiểm tra'
            : hasWebCurrent
            ? 'Web ✓'
            : connected
            ? 'Đã nối'
            : 'Thủ công'}
        </span>
        <ChevronDown size={13} className={`ms-chevron ${open ? 'rot' : ''}`} />
      </button>

      {open && (
        <div className="ms-popover" role="menu" aria-label="Chọn mô hình Gemini">
          <div className="ms-pop-head">
            <div>
              <strong>Đồng bộ Mô hình Gemini Web</strong>
              <span>Áp dụng chung cho cả Chat &amp; Agent</span>
            </div>
            <button
              type="button"
              className="ms-scan-btn"
              disabled={!connected || isSyncing}
              onClick={onScanModels}
              title={connected ? 'Mở menu trên tab Gemini Web để đọc danh sách model thực tế của tài khoản bạn' : 'Cần kết nối Extension và mở tab gemini.google.com trước'}
            >
              <RefreshCw size={12} className={isSyncing ? 'spin' : ''} />
              <span>{modelState.available.length > 0 ? 'Quét lại' : 'Quét từ Web'}</span>
            </button>
          </div>

          {/* Trạng thái đồng bộ trực tiếp */}
          <div className={`ms-status-banner ${badgeState}`}>
            {isSyncing ? (
              <>
                <LoaderCircle size={14} className="spin" />
                <span>Đang đồng bộ với tab <b>gemini.google.com</b>…</span>
              </>
            ) : modelState.syncStatus === 'error' && modelState.syncError ? (
              <>
                <AlertTriangle size={14} />
                <span>{modelState.syncError}</span>
              </>
            ) : hasWebCurrent ? (
              <>
                <span className="ms-live-dot" />
                <span>Đang bật trên Gemini Web: <strong>{modelState.current}</strong></span>
              </>
            ) : connected ? (
              <>
                <span className="ms-live-dot online" />
                <span>Đã kết nối · Bấm <b>Quét từ Web</b> để lấy danh sách model thực tế trên tab Gemini.</span>
              </>
            ) : (
              <>
                <Globe2 size={14} />
                <span>Extension đang offline · Model chọn bên dưới sẽ tự đồng bộ ngay khi bạn mở Gemini Web.</span>
              </>
            )}
          </div>

          {/* Danh sách model thực tế đọc từ DOM Gemini Web */}
          {modelState.available.length > 0 && (
            <div className="ms-section">
              <div className="ms-section-title">
                <span>Mô hình thực tế trên tài khoản Gemini Web</span>
                <span className="ms-count-pill">{modelState.available.length}</span>
              </div>
              <div className="ms-list">
                {modelState.available.map(item => {
                  const isActive = hasWebCurrent
                    ? modelState.current.toLowerCase() === item.label.toLowerCase()
                    : selectedModel.toLowerCase() === item.label.toLowerCase();
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isActive}
                      className={`ms-item ${isActive ? 'active' : ''}`}
                      onClick={() => handleChoose(item.label)}
                    >
                      {presetIcon(item.label)}
                      <div className="ms-item-body">
                        <div className="ms-item-row">
                          <strong>{item.label}</strong>
                          {item.selected && <span className="ms-web-live-pill">Đang bật trên Web</span>}
                        </div>
                        {item.description && <small>{item.description}</small>}
                      </div>
                      {isActive && <Check size={14} className="ms-check" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Chế độ chọn nhanh / Khớp thông minh */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>{modelState.available.length > 0 ? 'Chế độ khớp nhanh' : 'Chọn mô hình (Tự động đổi trên Gemini Web)'}</span>
            </div>
            <div className="ms-list">
              {MODEL_PRESETS.map(p => {
                const isSelected = p.id === 'auto'
                  ? (!selectedModel || selectedModel === 'auto') && !modelState.desired
                  : selectedModel === p.id || (hasWebCurrent && !modelState.desired && matchesPreset(modelState.current, p.id));
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isSelected}
                    className={`ms-item ${isSelected ? 'active' : ''}`}
                    onClick={() => handleChoose(p.id)}
                  >
                    {presetIcon(p.id)}
                    <div className="ms-item-body">
                      <div className="ms-item-row">
                        <strong>{p.label}</strong>
                        {p.badge && <span className="ms-rec-pill">{p.badge}</span>}
                      </div>
                      <small>{p.desc}</small>
                    </div>
                    {isSelected && <Check size={14} className="ms-check" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ms-pop-foot">
            <button type="button" className="ms-foot-link" onClick={() => { setOpen(false); onOpenGemini(); }}>
              <ExternalLink size={12} /> Mở tab Gemini Web
            </button>
            <button type="button" className="ms-foot-link" onClick={() => { setOpen(false); onOpenGuide(); }}>
              <HelpCircle size={12} /> Tìm hiểu cơ chế đồng bộ
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Thẻ hiển thị trạng thái đồng bộ Model ngay trong tab Kết nối (Inspector) */
export function ModelSyncCard({
  connected,
  modelState,
  selectedModel,
  onSelectModel,
  onScanModels
}: {
  connected: boolean;
  modelState: GeminiModelState;
  selectedModel: string;
  onSelectModel: (target: string) => void;
  onScanModels: () => void;
}) {
  const isSyncing = modelState.syncStatus === 'syncing';
  return (
    <div className="ms-bridge-card">
      <div className="ms-bridge-head">
        <div className="ms-bridge-title">
          <Cpu size={14} />
          <strong>Đồng bộ Model Gemini Web</strong>
        </div>
        <button
          type="button"
          className="ms-scan-btn"
          disabled={!connected || isSyncing}
          onClick={onScanModels}
        >
          <RefreshCw size={12} className={isSyncing ? 'spin' : ''} />
          <span>Quét model</span>
        </button>
      </div>
      <div className="ms-bridge-meta">
        <span>Trên Gemini Web:</span>
        <b>{connected ? (modelState.current || 'Chưa đọc (mở tab /app)') : 'Chưa kết nối'}</b>
      </div>
      <div className="ms-bridge-meta">
        <span>Cấu hình Studio:</span>
        <b>{modelState.desired ? friendlyModelLabel(modelState.desired) : friendlyModelLabel(selectedModel)}</b>
      </div>
      {modelState.available.length > 0 && (
        <div className="ms-bridge-chips">
          {modelState.available.map(item => {
            const on = modelState.current.toLowerCase() === item.label.toLowerCase();
            return (
              <button
                key={item.id}
                type="button"
                className={`ms-mini-chip ${on ? 'on' : ''}`}
                disabled={isSyncing}
                onClick={() => onSelectModel(item.label)}
                title={item.description || `Chuyển sang ${item.label}`}
              >
                {on && <Check size={11} />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
      {modelState.syncStatus === 'error' && modelState.syncError && (
        <small className="ms-bridge-err">{modelState.syncError}</small>
      )}
    </div>
  );
}
