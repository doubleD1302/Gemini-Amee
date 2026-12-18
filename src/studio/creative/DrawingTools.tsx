import { useRef, type ReactNode } from 'react';
import { Check, FlipHorizontal2, ImagePlus, PencilLine, Settings2, X } from 'lucide-react';
import { t } from '../../i18n';
import { tr } from '../lab/UI';
import { shades, type Guide, type Hint, type Point } from './drawing';
import './creative.css';

export function Mode({ creative, change }: { creative: boolean; change: () => void }) {
  return (
    <button type="button" className="st-tool co-mode" onClick={change}>
      {creative ? <Settings2 size={15} /> : <PencilLine size={15} />}
      {creative ? t('Chuyên sâu') : t('Vẽ cùng Amee')}
    </button>
  );
}

export function DrawingRail<T extends string>({
  tools,
  tool,
  choose,
  mirror,
  reflect,
  add,
  blocked,
}: {
  tools: { id: T; icon: ReactNode; key: string; label: string }[];
  tool: T;
  choose: (v: T) => void;
  mirror: boolean;
  reflect: () => void;
  add?: (f: File) => void;
  blocked: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const mirrorLabel = tr('Đối xứng', 'Mirror');
  const addLabel = tr('Thêm ảnh', 'Add image');
  const order = ['brush', 'erase', 'lasso', 'fill', 'pick', 'line', 'oval', 'box', 'move', 'pose'];
  const labels: Record<string, string> = {
    lasso: tr('Khoanh', 'Select'),
    pose: tr('Tư thế', 'Pose'),
    line: tr('Kẻ nét', 'Line'),
    oval: tr('Bầu dục', 'Oval'),
    box: tr('Chữ nhật', 'Box'),
  };
  return (
    <nav className="co-rail" aria-label={tr('Dụng cụ vẽ', 'Drawing tools')}>
      {tools
        .filter((x) => order.includes(x.id))
        .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
        .map((x) => (
          <button
            type="button"
            key={x.id}
            aria-label={t(x.label)}
            aria-pressed={x.id === tool}
            title={t(x.label) + ' (' + x.key + ')'}
            onClick={() => choose(x.id)}
          >
            {x.icon}
            <span>{labels[x.id] || t(x.label)}</span>
          </button>
        ))}
      <hr />
      <button
        type="button"
        aria-pressed={mirror}
        aria-label={mirrorLabel}
        title={t('Vẽ đối xứng trái phải')}
        onClick={reflect}
      >
        <FlipHorizontal2 />
        {mirrorLabel}
      </button>
      {add && (
        <>
          <button
            type="button"
            title={addLabel}
            aria-label={addLabel}
            onClick={() => file.current?.click()}
            disabled={blocked}
          >
            <ImagePlus />
            {addLabel}
          </button>
          <input
            hidden
            type="file"
            ref={file}
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) add(f);
            }}
          />
        </>
      )}
    </nav>
  );
}
const inks = [
  '#242539',
  '#ffffff',
  '#e45762',
  '#f28b41',
  '#ffd166',
  '#5bc893',
  '#3aa9bc',
  '#486ddd',
  '#8958cd',
  '#db71a9',
  '#9f6851',
  '#8891a6',
];
export function InkBar(p: {
  color: string;
  setColor: (s: string) => void;
  palette: string[];
  size: number;
  top: number;
  setSize: (v: number) => void;
  smooth: number;
  setSmooth: (v: number) => void;
  pixel: boolean;
  guide: Guide;
  setGuide: (v: Guide) => void;
  hint: Hint;
  setHint: (v: Hint) => void;
  accept?: () => void;
  dismiss: () => void;
  paper: boolean;
  setPaper: (v: boolean) => void;
}) {
  return (
    <div className="co-ink">
      {p.accept && (
        <div className="co-accept" role="status">
          <span>{t('Gợi ý nét vẽ')}</span>
          <button className="st-btn cta" type="button" onClick={p.accept}>
            <Check size={14} />
            {tr('Nhận nét', 'Accept')} · Tab
          </button>
          <button className="st-tool" type="button" aria-label={t('Bỏ')} onClick={p.dismiss}>
            <X size={15} />
          </button>
        </div>
      )}
      <div className="co-row">
        <input type="color" value={p.color} aria-label={t('Màu')} onChange={(e) => p.setColor(e.target.value)} />
        <div className="co-swatches">
          {[...new Set([...p.palette.map((x) => x.slice(0, 7)), ...inks])].slice(0, 16).map((c) => (
            <button
              type="button"
              key={c}
              title={c}
              aria-label={c}
              aria-pressed={p.color === c}
              style={{ backgroundColor: c }}
              onClick={() => p.setColor(c)}
            />
          ))}
        </div>
        <label className="co-width">
          {t('Cỡ cọ')}{' '}
          <input type="range" min={1} max={p.top} value={p.size} onChange={(e) => p.setSize(+e.target.value)} />
          <output>{p.size}</output>
        </label>
      </div>
      <div className="co-row">
        {!p.pixel && (
          <label className="co-smooth">
            {tr('Mượt nét', 'Smoothing')}
            <input type="range" min={0} max={100} value={p.smooth} onChange={(e) => p.setSmooth(+e.target.value)} />
          </label>
        )}
        <select
          value={p.guide}
          aria-label={tr('Đường hướng dẫn', 'Guides')}
          onChange={(e) => p.setGuide(e.target.value as Guide)}
        >
          <option value="none">{tr('Không kẻ mẫu', 'No guide')}</option>
          <option value="face">{tr('Mẫu khuôn mặt', 'Face guide')}</option>
          <option value="body">{tr('Mẫu dáng người', 'Body guide')}</option>
          <option value="thirds">{tr('Chia ba', 'Thirds')}</option>
        </select>
        <select aria-label={t('Gợi ý nét vẽ')} value={p.hint} onChange={(e) => p.setHint(e.target.value as Hint)}>
          <option value="off">{tr('Tắt gợi ý', 'Hints off')}</option>
          <option value="reflect">{tr('Gợi ý đối xứng', 'Suggest mirror')}</option>
          <option value="finish">{tr('Gợi ý nối nét', 'Suggest stroke')}</option>
        </select>
        <label>
          <input type="checkbox" checked={p.paper} onChange={(e) => p.setPaper(e.target.checked)} />
          {tr('Giấy trắng', 'White paper')}
        </label>
      </div>
    </div>
  );
}

export function Tones({ color, choose }: { color: string; choose: (v: string) => void }) {
  return (
    <div className="co-tones">
      <span>{tr('Bóng', 'Shade')}</span>
      {shades(color).map((c, i) => (
        <button
          type="button"
          key={i}
          title={c}
          aria-label={c}
          style={{ backgroundColor: c }}
          onClick={() => choose(c)}
        />
      ))}
      <span>{tr('Sáng', 'Light')}</span>
    </div>
  );
}

export function Guides({
  w,
  h,
  z,
  guide,
  ghost,
  size,
}: {
  w: number;
  h: number;
  z: number;
  guide: Guide;
  ghost: Point[];
  size: number;
}) {
  const s = Math.min(w, h) / 100;
  return (
    <>
      <g fill="none" stroke="#5596da" strokeWidth={1.35 / z} opacity={0.62} strokeDasharray={4 / z + ' ' + 3 / z}>
        {guide === 'thirds' &&
          [1, 2].map((i) => <path key={i} d={'M' + (w * i) / 3 + ' 0V' + h + ' M0 ' + (h * i) / 3 + 'H' + w} />)}
        <g
          transform={'translate(' + (w - 100 * s) / 2 + ',' + (h - 100 * s) / 2 + ') scale(' + s + ')'}
          strokeWidth={1.35 / (z * s)}
          strokeDasharray={4 / (z * s) + ' ' + 3 / (z * s)}
        >
          {guide === 'face' && (
            <>
              <path d="M50 10 C7 10 14 72 40 87 Q50 94 60 87 C86 72 93 10 50 10 Z M50 5V95 M14 49 H86 M39 66H61 M34 75H66" />
              <ellipse cx="36" cy="49" rx="7" ry="4" />
              <ellipse cx="64" cy="49" rx="7" ry="4" />
            </>
          )}
          {guide === 'body' && (
            <>
              <ellipse cx="50" cy="15" rx="8" ry="10" />
              <path d="M50 25V55 M23 60L30 44L36 30H64L70 44L77 60 M36 30L41 54H59L64 30 M41 54L38 74L35 94H29 M59 54L62 74L65 94H71" />
              {[
                [30, 44],
                [70, 44],
                [38, 74],
                [62, 74],
                [50, 30],
                [50, 54],
              ].map(([x, y]) => (
                <circle key={x + '-' + y} cx={x} cy={y} r="2" />
              ))}
            </>
          )}
        </g>
      </g>
      {!!ghost.length && (
        <polyline
          points={ghost.map((p) => p.join(',')).join(' ')}
          fill="none"
          stroke="#3683ed"
          opacity={0.62}
          strokeWidth={Math.max(size, 2 / z)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </>
  );
}
