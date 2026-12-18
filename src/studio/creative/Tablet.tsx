import { useEffect, useRef, useState, type RefObject } from 'react';
import { Cable, RefreshCw, Smartphone } from 'lucide-react';
import { getUiLanguage } from '../../i18n';
import { api, errText, type TabletInput, type TabletStatus, type TabletDevice } from '../types';
import { tr } from '../lab/UI';

export function useTablet({
  id,
  enabled,
  canvas,
  target,
  ready,
  paint,
  input,
}: {
  id: string;
  enabled: boolean;
  canvas: RefObject<HTMLCanvasElement | null>;
  target: string;
  ready: boolean;
  paint: () => void;
  input: (data: TabletInput) => Promise<boolean>;
}) {
  const [devices, setDevices] = useState<TabletDevice[]>(),
    [status, setStatus] = useState<TabletStatus | null>(null);
  const [busy, working] = useState(false),
    [error, warn] = useState('');
  const lifetime = useRef(0),
    current = useRef<TabletStatus | null>(null);
  const ref = useRef({ id, target, number: 1, ready, input });
  ref.current = {
    id,
    target,
    number: ref.current.number + Number(target !== ref.current.target || ready !== ref.current.ready),
    ready,
    input,
  };
  useEffect(() => {
    if (!enabled) return;
    setStatus(null);
    working(false);
    warn('');
    setDevices(undefined);
    const off = api().onEvent((e) => {
      if (e.type !== 'tablet') return;
      const p = e.payload as { id: string; session: string; seq: number; input: TabletInput };
      if (!current.current || current.current.session !== p.session || p.id !== ref.current.id) return;
      const live = ref.current;
      const reply = (ok: boolean) =>
        void api()
          .tabletAck(p.session, p.seq, ok)
          .catch(() => {});
      if (!live.ready || live.number !== p.input.target) return reply(false);
      void live.input(p.input).then(reply, () => reply(false));
    });
    const stop = () => {
      lifetime.current++;
      const s = current.current;
      current.current = null;
      if (s)
        void api()
          .tabletStop(s.session)
          .catch(() => {});
    };
    window.addEventListener('pagehide', stop);
    return () => {
      window.removeEventListener('pagehide', stop);
      off();
      stop();
    };
  }, [id, enabled]);
  const task = async (fn: (stamp: number) => Promise<void>) => {
    if (busy) return;
    working(true);
    warn('');
    const stamp = lifetime.current;
    try {
      await fn(stamp);
    } catch (e) {
      if (stamp === lifetime.current)
        warn(
          errText(e).includes('ADB_MISSING')
            ? tr(
                'Chưa có ADB. Cài Android SDK Platform-Tools và mở lại Amee.',
                'Install Android SDK Platform-Tools and reopen Amee.',
              )
            : tr(
                'Chưa kết nối được. Kiểm tra cáp, quyền USB và thử lại.',
                'Check the cable and USB permission and try again.',
              ),
        );
    } finally {
      if (stamp === lifetime.current) working(false);
    }
  };
  const scan = () =>
    task(async (stamp) => {
      const list = await api().tabletList();
      if (stamp === lifetime.current) setDevices(list);
    });
  const connect = (serial: string) =>
    task(async (stamp) => {
      const s = await api().tabletConnect(id, serial, getUiLanguage() === 'en');
      if (stamp !== lifetime.current) {
        await api().tabletStop(s.session);
        return;
      }
      current.current = s;
      setStatus(s);
    });
  const disconnect = () =>
    task(async () => {
      const s = current.current;
      current.current = null;
      setStatus(null);
      if (s) await api().tabletStop(s.session);
    });
  const session = status?.session;
  useEffect(() => {
    if (!enabled || !session) return;
    const timer = setInterval(async () => {
      const s = await api()
        .tabletStatus()
        .catch(() => null);
      if (current.current?.session !== session) return;
      if (s?.session !== session) {
        current.current = null;
        setStatus(null);
        warn(tr('Đã ngắt USB. Cắm lại cáp và tìm thiết bị.', 'USB disconnected. Reconnect the cable and scan.'));
      } else if (current.current.online !== s.online) {
        current.current = s;
        setStatus(s);
      }
    }, 1300);
    return () => clearInterval(timer);
  }, [session, enabled]);
  // Coalesce rapid canvas repaints and send only the visible artwork.
  const dirty = useRef(false);
  useEffect(() => {
    dirty.current = true;
  }, [session, paint, target, ready]);
  useEffect(() => {
    if (!enabled || !session) return;
    let encoding = false;
    const publish = async () => {
      const c = canvas.current;
      if (!dirty.current || encoding || !c || !c.width || !c.height) return;
      encoding = true;
      dirty.current = false;
      const live = ref.current;
      const { width, height } = c;
      try {
        const scale = Math.min(1, 1280 / Math.max(width, height));
        let image = c;
        if (scale < 1) {
          image = document.createElement('canvas');
          image.width = Math.max(1, Math.round(width * scale));
          image.height = Math.max(1, Math.round(height * scale));
          image.getContext('2d')!.drawImage(c, 0, 0, image.width, image.height);
        }
        const blob = await new Promise<Blob | null>((done) => image.toBlob(done, 'image/png'));
        if (!blob || current.current?.session !== session || live.number !== ref.current.number) return;
        await api().tabletFrame(session, {
          target: live.number,
          ready: live.ready,
          width,
          height,
          png: new Uint8Array(await blob.arrayBuffer()),
        });
      } catch {
        dirty.current = true;
      } finally {
        encoding = false;
      }
    };
    const timer = setInterval(() => void publish(), 90);
    void publish();
    return () => clearInterval(timer);
  }, [enabled, session, canvas]);
  return { status, error, busy, devices, scan, connect, disconnect, ready };
}
export type Tablet = ReturnType<typeof useTablet>;

export function TabletPanel({ pad }: { pad: Tablet }) {
  const { status, devices, busy, error } = pad;
  return (
    <section className="co-design co-usb">
      {status ? (
        <>
          <strong>
            <Smartphone size={16} /> {status.name}
          </strong>
          <p className="co-note" role="status">
            {!status.online
              ? tr(
                  'Đang chờ trình duyệt trên điện thoại. Mở khóa điện thoại và chọn Chrome nếu được hỏi.',
                  'Waiting for the phone browser. Unlock the phone and choose Chrome if asked.',
                )
              : pad.ready
                ? tr(
                    'Đã kết nối. Mỗi nét được ghi khi bạn nhấc bút.',
                    'Connected. Each stroke is saved when you lift the pen.',
                  )
                : tr(
                    'Tạm dừng. Hãy dừng phát, mở khóa lớp hoặc xử lý bản nháp.',
                    'Paused. Stop playback, unlock the layer or resolve the draft.',
                  )}
          </p>
          <button type="button" className="st-btn" disabled={busy} onClick={() => void pad.disconnect()}>
            {tr('Ngắt kết nối', 'Disconnect')}
          </button>
        </>
      ) : (
        <>
          <strong>
            <Cable size={16} /> {tr('Kết nối bằng USB', 'Connect via USB')}
          </strong>
          <ol className="co-note">
            <li>
              {tr('Cắm cáp truyền dữ liệu và mở khóa điện thoại.', 'Connect a data cable and unlock your phone.')}
            </li>
            <li>
              {tr(
                'Trong Tùy chọn nhà phát triển, bật Gỡ lỗi USB. Chỉ cấp quyền cho máy bạn tin cậy.',
                'In Developer options, enable USB debugging. Only authorize a computer you trust.',
              )}
            </li>
            <li>
              {tr(
                'Tìm thiết bị rồi chọn điện thoại. Bàn vẽ tự mở trong trình duyệt.',
                'Scan and choose the phone. The drawing pad opens in its browser.',
              )}
            </li>
          </ol>
          <button className="st-btn" type="button" disabled={busy} onClick={() => void pad.scan()}>
            <RefreshCw size={14} className={busy ? 'spin' : ''} />
            {tr('Tìm thiết bị USB', 'Find USB devices')}
          </button>
          {devices?.length === 0 && (
            <p className="co-note warn">
              {tr(
                'Chưa thấy điện thoại. Thử đổi cáp hoặc cổng USB và tìm lại.',
                'No phone detected. Check your data cable or USB port and scan again.',
              )}
            </p>
          )}
          {devices?.map((d, i) => (
            <div key={d.serial}>
              <button
                type="button"
                className="st-btn"
                disabled={busy || d.state !== 'device'}
                onClick={() => void pad.connect(d.serial)}
              >
                <Smartphone size={14} />
                {d.name}
                {devices.length > 1 ? ' · ' + (i + 1) : ''}
              </button>
              {d.state !== 'device' && (
                <p className="co-note warn">
                  {d.state === 'unauthorized'
                    ? tr(
                        'Xác nhận Cho phép gỡ lỗi USB trên điện thoại rồi tìm lại.',
                        'Allow USB debugging on the phone, then scan again.',
                      )
                    : tr('Thiết bị ngoại tuyến. Kết nối lại cáp.', 'Device offline. Reconnect the cable.')}
                </p>
              )}
            </div>
          ))}
        </>
      )}
      {error && (
        <p role="alert" className="co-note warn">
          {error}
        </p>
      )}
      <p className="co-note">
        {tr(
          'Chỉ gửi khung tranh đang mở. Dùng máy tính để đổi lớp, chọn vùng hoặc nhờ AI. Nên tắt Gỡ lỗi USB sau khi vẽ.',
          'Shares the current artwork only. Switch layers, select areas or ask AI on the computer. Turn off USB debugging when done.',
        )}
      </p>
    </section>
  );
}
