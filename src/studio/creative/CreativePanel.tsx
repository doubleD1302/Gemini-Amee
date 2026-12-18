import { useContext, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Box,
  Clapperboard,
  Copy,
  Smartphone,
  Layers,
  Lightbulb,
  Loader2,
  LockKeyhole,
  Paintbrush,
  Palette,
  PencilLine,
  Plus,
  ScanLine,
  Sparkles,
  Unlock,
  WandSparkles,
  X,
} from 'lucide-react';
import { getUiLanguage, t } from '../../i18n';
import { TypingEdge } from '../../effects/WorkEffects';
import { BrainContext } from '../context';
import { useConcepts } from '../Concepts';
import { CliPanel, useUsage } from './CliPanel';
import { BlobImg } from '../EditorFrame';
import { tr } from '../lab/UI';
import { api, errText, type ImageDoc, type Layer } from '../types';
import type { EditorProps } from '../ModelEditor';
import type { Transport } from '../useSpritePlayback';
import type { Selection } from '../canvas';
import { Tones } from './DrawingTools';
import { drawingRequest, type Intent } from './requests';
import { readAdvice, rememberMode, type Point } from './drawing';
import { TabletPanel, type Tablet } from './Tablet';
import { MotionTab, ModelTab, ShareTab } from './Outputs';

export interface CreativeProps extends EditorProps {
  pad: Tablet;
  guest: boolean;
  previous?: string;
  doc: ImageDoc;
  layer: Layer;
  transport: Transport;
  sel: Selection | null;
  clear: () => void;
  mask: () => Promise<string | null>;
  setLayer: (id: string) => void;
  snapshot: (index: number) => Promise<string>;
  color: string;
  setColor: (s: string) => void;
  launch: (name: string) => void;
  pose: () => void;
  route: Point[] | null;
  setRoute: (v: Point[] | null) => void;
  tracing: boolean;
  trace: (v: boolean) => void;
  offer: (points: Point[]) => void;
}
export type Ask = (action: Intent, extra?: string, second?: number) => Promise<void>;
export function CreativePanel(p: CreativeProps) {
  const concepts = useConcepts();
  const { snap, doc, transport, sel, layer, act, onError } = p;
  const brain = useContext(BrainContext)!;
  const [tab, show] = useState('art'),
    [intent, pick] = useState<Intent>('continue');
  const [detail, setDetail] = useState(''),
    [freedom, setFreedom] = useState(40),
    [preserve, setPreserve] = useState(true);
  const [variants, setVariants] = useState(1),
    [style, setStyle] = useState(''),
    [busy, setBusy] = useState(false);
  const [advice, setAdvice] = useState(''),
    [traits, setTraits] = useState(doc.design?.traits || '');
  const input = useRef<HTMLTextAreaElement>(null);
  const frame = doc.frames[transport.frame],
    empty = !Object.keys(frame.cels).length;
  const blocked = !!snap.draft || busy || transport.play;
  const usage = useUsage(snap.id, busy);
  const canAsk = !usage.full && !blocked && !!brain.choice && !brain.problem;
  const needsPreview = (action: Intent) => empty || (!sel && !['ink', 'color', 'detail', 'parts'].includes(action));
  const latest = snap.chat.at(-1);
  const current = useRef({ frame, layer, sel, doc });
  current.current = { frame, layer, sel, doc };
  useEffect(() => {
    setTraits(doc.design?.traits || '');
  }, [doc.design?.traits]);
  useEffect(() => {
    if (sel) {
      pick('edit');
      show((current) => (current === 'model' ? current : 'art'));
    }
  }, [sel]);
  const run = async (f: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await f();
    } catch (e) {
      onError(errText(e));
    } finally {
      setBusy(false);
    }
  };
  const ask: Ask = async (action, extra = '', second) => {
    if (!canAsk || !brain.choice) return;
    const brainChoice = brain.choice;
    await run(async () => {
      const q = drawingRequest({
        doc,
        frame: frame.id,
        layer: layer.id,
        intent: action,
        detail: [extra, tab === 'art' ? detail : ''].filter(Boolean).join('\n'),
        freedom,
        preserve,
        en: getUiLanguage() === 'en',
        region: sel?.rect,
        mask: sel ? await p.mask() : null,
        style,
      });
      const images = empty ? [] : [await p.snapshot(transport.frame)];
      if (second !== undefined) images.push(await p.snapshot(second));
      const options = { ...q, images, brain: brainChoice, variants: tab === 'art' ? variants : 1, mode: 'edit' as const, auto: false };
      const preview = needsPreview(action);
      if (preview) await concepts({ target: 'chat', id: snap.id, options });
      else if (!await p.call(id => api().chat(id, options))) return;
      if (tab === 'art') setDetail('');
    });
  };
  const coach = () =>
    run(async () => {
      const reply = await api().drawingAdvice(snap.id, frame.id, detail, brain.choice, getUiLanguage() === 'en');
      const result = readAdvice(reply, doc.w, doc.h);
      setAdvice(result.advice || tr('Chưa có góp ý. Hãy thử lại.', 'No suggestions yet. Try again.'));
      const now = current.current;
      if (
        result.stroke.length &&
        now.doc === doc &&
        now.frame === frame &&
        now.layer === layer &&
        !now.sel &&
        !layer.hidden &&
        !layer.groupHidden &&
        !layer.locked &&
        !layer.joint
      ) {
        p.offer(result.stroke);
      }
    });
  const addLayer = async () => {
    const id = 'ink-' + Date.now().toString(36);
    if (
      await act([{ op: 'add_layer', id, name: tr('Nét vẽ ', 'Ink ') + (doc.layers.length + 1) }], {
        label: t('Thêm lớp'),
      })
    )
      p.setLayer(id);
  };
  const fork = () =>
    run(async () => {
      const s = await api().duplicate(snap.id, doc.name.slice(0, 60) + ' · ' + tr('Bản sao', 'Copy'));
      rememberMode(s.id, true);
      p.onOpen(s.id);
    });
  const actions = [
    ['continue', PencilLine, tr('Vẽ tiếp', 'Continue')],
    ['ink', WandSparkles, tr('Làm đẹp nét', 'Clean lines')],
    ['color', Palette, tr('Tô màu', 'Color in')],
    ['detail', Sparkles, tr('Thêm chi tiết', 'Add detail')],
    ['edit', ScanLine, sel ? tr('Sửa vùng khoanh', 'Edit selection') : tr('Sửa theo ý', 'Custom edit')],
    ['expression', Paintbrush, tr('Biểu cảm', 'Expression')],
  ] as const;
  return (
    <>
      <nav className="co-tabs" aria-label={tr('Không gian sáng tạo', 'Creative workspace')}>
        {(
          [
            ['art', Paintbrush, tr('Vẽ 2D', 'Draw')],
            ['motion', Clapperboard, tr('Chuyển động', 'Animate')],
            ['model', Box, '3D'],
            ['share', Smartphone, tr('Bàn vẽ', 'Tablet')],
          ] as const
        )
          .filter(([id]) => !p.guest || id !== 'share')
          .map(([id, Icon, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={tab === id}
              onClick={() => {
                p.trace(false);
                p.setRoute(null);
                show(id);
              }}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
      </nav>
      <div className="co-scroll" key={tab}>
        <div className="co-title">
          <strong>
            {tab === 'art'
              ? t('Vẽ cùng Amee')
              : tab === 'motion'
                ? tr('Chuyển động', 'Animation')
                : tab === 'model'
                  ? tr('Dựng mô hình', 'Modeling')
                  : tr('Bàn vẽ Android', 'Android drawing pad')}
          </strong>
          {busy && <Loader2 size={15} className="spin" />}
        </div>
        <CliPanel guest={p.guest} brain={brain} usage={usage} />
        {tab === 'motion' && <MotionTab {...{ p, blocked, canAsk, ask, empty, run }} />}
        {tab === 'model' && <ModelTab {...{ p, blocked, canAsk, ask, empty, run }} />}
        {tab === 'share' && !p.guest && <TabletPanel pad={p.pad} />}
        {tab === 'share' && !p.guest && (
          <details className="co-files">
            <summary>{tr('Tệp và ghi chú', 'Files and notes')}</summary>
            <ShareTab {...{ p, blocked, run, fork }} />
          </details>
        )}
        {tab === 'art' && (
          <>
            <p className="co-note">
              {empty && p.guest
                ? tr(
                    'Cầm bút vẽ vài nét, rồi chọn cách Amee giúp bạn.',
                    'Sketch a few lines, then choose how Amee can help.',
                  )
                : empty
                  ? tr(
                      'Vẽ vài nét hoặc thêm ảnh phác thảo. Chọn cách Amee giúp bạn bên dưới.',
                      'Sketch a few lines or add a picture. Then choose how Amee can help.',
                    )
                  : tr(
                      'Khoanh một vùng để chỉ sửa chỗ đó. Xem trước rồi bấm Giữ nếu bạn thích.',
                      'Select an area for a local edit. Preview the result before you keep it.',
                    )}
            </p>
            <div className="co-actions">
              {actions.map(([id, Icon, name]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={intent === id}
                  onClick={() => {
                    pick(id);
                    if (id === 'edit') input.current?.focus();
                  }}
                >
                  <Icon size={15} />
                  {name}
                </button>
              ))}
            </div>
            <div className="co-composer">
              <TypingEdge />
              {sel && (
                <button type="button" className="co-selection" onClick={p.clear} title={t('Bỏ vùng chọn')}>
                  <ScanLine size={13} />
                  {tr('Chỉ vùng chọn', 'Selection only')} · {sel.rect.w} × {sel.rect.h}
                  <X size={14} />
                </button>
              )}
              <textarea
                ref={input}
                maxLength={2500}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if ((!empty && intent !== 'edit') || detail.trim()) void ask(intent);
                  }
                }}
                aria-label={tr('Nhờ Amee', 'Ask Amee')}
                placeholder={
                  sel
                    ? tr('Ví dụ, thêm chiếc nơ đỏ ở đây…', 'Add a little red bow here…')
                    : tr('Ví dụ, vẽ tiếp chú mèo đội mũ tím…', 'Finish my cat with a purple hat…')
                }
              />
              <div className="co-between">
                <button
                  type="button"
                  className="st-tool"
                  disabled={!canAsk || empty}
                  onClick={() => void coach()}
                  title={tr('Chỉ nhận góp ý, giữ nguyên bản vẽ', 'Advice only, leave the drawing unchanged')}
                >
                  <Lightbulb size={15} />
                  {tr('Góp ý', 'Advice')}
                </button>
                <button
                  type="button"
                  className="st-btn cta"
                  disabled={!canAsk || ((empty || intent === 'edit') && !detail.trim())}
                  onClick={() => void ask(intent)}
                >
                  {needsPreview(intent) ? t('Xem 3 mẫu') : tr('Nhờ AI vẽ', 'Draw with AI')}
                  <ArrowUp size={15} />
                </button>
              </div>
            </div>
            {advice && (
              <div className="co-answer" role="status">
                <button className="st-icon" aria-label={t('Đóng')} type="button" onClick={() => setAdvice('')}>
                  <X size={13} />
                </button>
                {advice}
              </div>
            )}
          </>
        )}
        {tab !== 'share' && latest?.id !== p.previous && latest?.role === 'agent' && (latest.error || latest.text) && (
          <div className={'co-answer' + (latest.error ? ' warn' : '')} role="status">
            {latest.error ? errText(latest.error) : latest.text}
          </div>
        )}
        {tab === 'art' && (
          <>
            <label className="co-between">
              {tr('Mức sáng tạo', 'Creative freedom')} <output>{freedom}%</output>
              <input type="range" value={freedom} min={0} max={100} onChange={(e) => setFreedom(+e.target.value)} />
            </label>
            <label className="co-check">
              <input type="checkbox" checked={preserve} onChange={(e) => setPreserve(e.target.checked)} />
              {tr('Giữ nét gốc', 'Preserve my lines')}
            </label>
            <div className="co-options">
              <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label={t('Phong cách')}>
                <option value="">{tr('Theo bản vẽ', 'Match sketch')}</option>
                {p.catalog.styles
                  .filter((s) => s.kind === 'image')
                  .map((s) => (
                    <option key={s.id} value={t(s.name)}>
                      {t(s.name)}
                    </option>
                  ))}
              </select>
              {!needsPreview(intent) && <select
                value={variants}
                onChange={(e) => setVariants(+e.target.value)}
                aria-label={tr('Số phương án', 'Variants')}
              >
                {[1, 2, 3].map((n) => (
                  <option key={n} value={n}>
                    {n} {tr('phương án', n === 1 ? 'option' : 'options')}
                  </option>
                ))}
              </select>}
            </div>
            <Tones color={p.color} choose={p.setColor} />
            <div className="co-options">
              <Layers size={15} />
              <select
                aria-label={tr('Lớp đang vẽ', 'Active layer')}
                value={layer.id}
                onChange={(e) => p.setLayer(e.target.value)}
              >
                {doc.layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {l.locked ? ' 🔒' : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="st-tool" disabled={blocked} onClick={() => void addLayer()}>
                <Plus size={15} />
                {t('Thêm lớp')}
              </button>
            </div>
            {!p.guest && (
              <section className="co-design">
                <div className="co-title">
                  <strong>
                    <LockKeyhole size={14} />
                    {tr('Khóa thiết kế', 'Pin design')}
                  </strong>
                </div>
                {doc.design ? (
                  <>
                    <div className="co-preview">
                      <BlobImg id={doc.design.blob} alt={tr('Thiết kế gốc', 'Original design')} />
                      <div>
                        {doc.design.traits || tr('Dùng làm mẫu cho AI', 'AI reference')}
                        <div className="co-swatches">
                          {doc.design.palette.map((c) => (
                            <button
                              type="button"
                              key={c}
                              title={c}
                              aria-label={c}
                              style={{ backgroundColor: c }}
                              onClick={() => p.setColor(c)}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="co-options">
                      <button
                        type="button"
                        className="st-btn"
                        disabled={blocked}
                        onClick={() => void act([{ op: 'release_design' }], { label: tr('Mở khóa', 'Unpin') })}
                      >
                        <Unlock size={14} />
                        {tr('Mở khóa', 'Unpin')}
                      </button>
                      <button type="button" className="st-btn" disabled={!canAsk} onClick={() => void ask('outfit')}>
                        {tr('Đổi trang phục', 'New outfit')}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="co-note">
                      {tr(
                        'Lưu ảnh và bảng màu làm mẫu cho những lần nhờ AI tiếp theo. Bạn vẫn có thể vẽ tiếp.',
                        'Save the image and colors for future AI requests. You can keep drawing.',
                      )}
                    </p>
                    <textarea
                      value={traits}
                      onChange={(e) => setTraits(e.target.value)}
                      rows={2}
                      maxLength={600}
                      aria-label={tr('Đặc điểm nhận dạng', 'Features')}
                      placeholder={tr('Mắt xanh, tai trái cụp…', 'Green eyes, folded left ear…')}
                    />
                    <button
                      type="button"
                      className="st-btn"
                      disabled={empty || blocked}
                      onClick={() =>
                        void act([{ op: 'capture_design', frame: frame.id, traits }], {
                          label: tr('Khóa thiết kế', 'Pin design'),
                        })
                      }
                    >
                      {tr('Dùng khung này làm mẫu', 'Pin this frame')}
                    </button>
                  </>
                )}
                <button type="button" className="st-tool" disabled={blocked} onClick={() => void fork()}>
                  <Copy size={14} />
                  {tr('Tạo bản sao để vẽ tiếp', 'Continue on a copy')}
                </button>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
