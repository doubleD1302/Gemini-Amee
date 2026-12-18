import { useRef, useState, useContext } from 'react';
import { HandHeart, LogOut } from 'lucide-react';
import { BrainContext } from '../context';
import { brainLabel } from '../Brain';
import { tr } from '../lab/UI';
import { api, errText, type StudioUsage } from '../types';

export function Handoff({
  id,
  guest,
  change,
  blocked,
}: {
  id: string;
  guest: boolean;
  change: (guest: boolean) => void;
  blocked: boolean;
}) {
  const brain = useContext(BrainContext)!;
  const modal = useRef<HTMLDialogElement>(null);
  const [usage, setUsage] = useState<StudioUsage>(),
    [error, showError] = useState(''),
    [saving, setSaving] = useState(false);
  const open = async () => {
    showError('');
    setUsage(undefined);
    modal.current?.showModal();
    if (!guest)
      try {
        setUsage(await api().cliControl(id));
      } catch (e) {
        showError(errText(e));
      }
  };
  const title = guest ? tr('Kết thúc giao máy', 'End drawing session') : tr('Giao máy', 'Hand over');
  return (
    <>
      <button className="st-btn co-hand" type="button" disabled={!guest && blocked} onClick={() => void open()}>
        {guest ? <LogOut size={14} /> : <HandHeart size={14} />}
        {title}
      </button>
      <dialog ref={modal} className="co-handoff" aria-label={title}>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (saving) return;
            setSaving(true);
            try {
              if (!guest && usage) {
                const limit = Number(new FormData(e.currentTarget).get('limit'));
                if (limit !== usage.limit) await api().cliControl(id, { action: 'limit', limit });
              }
              modal.current?.close();
              change(!guest);
            } catch (e) {
              showError(errText(e));
            } finally {
              setSaving(false);
            }
          }}
        >
          <strong>
            {guest
              ? tr('Trả máy cho chủ dự án?', 'Return to the owner?')
              : tr('Chuẩn bị cho người vẽ', 'Set up for the artist')}
          </strong>
          <p>
            {guest
              ? tr(
                  'Nét vẽ vẫn được giữ lại. Bảng quản lý và tài khoản sẽ hiện lại.',
                  'Artwork stays in place. Project and account controls will be visible again.',
                )
              : tr(
                  'Bạn của bạn sẽ vẽ trực tiếp lên tranh này, dùng AI bạn đã chọn và có thể hoàn tác. Tạo bản sao trước nếu muốn giữ nguyên bản gốc.',
                  'Your friend can draw on this artwork, ask your selected AI and undo changes. Make a copy first to keep the original intact.',
                )}
          </p>
          {!guest && usage && (
            <>
              <b>
                {brain.choice
                  ? brainLabel(brain) + ' · ' + (brain.choice.model || tr('Mặc định CLI', 'CLI default'))
                  : tr('Chỉ vẽ tay · chưa chọn AI', 'Drawing only · no AI selected')}
              </b>
              <label className="co-between">
                {tr('Giới hạn lượt AI cả buổi', 'AI limit for this session')}
                <input type="number" min={0} max={9999} name="limit" required defaultValue={usage.limit} />
              </label>
              <p>
                {tr('Đã dùng', 'Used')} {usage.used} ·{' '}
                {tr(
                  '0 là không giới hạn. Mỗi lần gọi CLI tính một lượt.',
                  '0 is unlimited. Each CLI call counts once.',
                )}
              </p>
              <p>
                {tr(
                  'Ẩn cài đặt và tệp trong Studio. Chế độ này không khóa máy tính.',
                  'Hides Studio settings and files. This does not lock the computer.',
                )}
              </p>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="co-options">
            <button type="button" className="st-tool" onClick={() => modal.current?.close()}>
              {tr('Hủy', 'Cancel')}
            </button>
            <button className="st-btn cta" disabled={saving || (!guest && (!usage || blocked))}>
              {guest ? tr('Trả máy', 'Return to owner') : tr('Bắt đầu vẽ', 'Start drawing')}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
