import { useEffect, useState, useMemo, useRef } from 'react';
import { Plus, RotateCcw, X } from 'lucide-react';
import { api, errText, type GameScan, type AssetRow } from '../../types';
import { ctx2, make } from '../../canvas';
import { tr } from '../UI';
import { slots, ground, objectPacks, unit, type Slot } from '../mapLayout';
import { bitmap, type Sample, type Skins } from './art';
import { packKeywords, packNames, searchKey, tileKeywords, tileNames } from './compose';

export function Samples({
  samples,
  remove,
  use,
}: {
  samples: Sample[];
  remove: (i: number) => void;
  use?: (s: Sample) => void;
}) {
  return (
    <div className="ms-samples">
      {samples.map((s, i) => (
        <div key={i}>
          <button title={s.name} onClick={() => use?.(s)} disabled={!use}>
            <img alt={s.name} src={s.image.toDataURL()} />
          </button>
          <button aria-label={tr('Bỏ mẫu ', 'Remove sample ') + (i + 1)} onClick={() => remove(i)}>
            <X size={11} />
          </button>
        </div>
      ))}
    </div>
  );
}
type TileProps = {
  images: string[];
  selectTile: (i: number) => void;
  slot?: Slot;
  skins: Skins;
};
const groups = [ground, ...objectPacks].map((group) => group.map((key) => slots.indexOf(key)));

function TileBrowser({ images, selectTile, slot, skins }: TileProps) {
  const [query, filter] = useState('');
  const labels = tileNames(),
    headings = [tr('Địa hình', 'Terrain'), ...packNames()];
  const q = searchKey(query);
  const matches = groups.map((ids, group) =>
    ids.filter(
      (i) =>
        packKeywords[group].includes(q) ||
        tileKeywords[i].includes(q) ||
        searchKey(skins[slots[i]]?.name ?? '').includes(q),
    ),
  );
  return (
    <>
      <input
        type="search"
        aria-label={tr('Tìm ô và vật thể', 'Find tiles and objects')}
        placeholder={tr('Tìm ô, vật thể hoặc bộ mẫu…', 'Find a tile, object or pack…')}
        value={query}
        onChange={(e) => filter(e.target.value)}
      />
      <small>{tr('Chọn mẫu rồi vẽ lên bản đồ.', 'Select a tile, then paint on the map.')}</small>
      <div className="ms-catalog" key={q}>
        {matches.every((ids) => !ids.length) && <p>{tr('Không tìm thấy mẫu.', 'No matching tiles.')}</p>}
        {matches.map(
          (ids, group) =>
            ids.length > 0 && (
              <div key={group}>
                <b>
                  {headings[group]} · {ids.length}
                </b>
                {ids.map((i) => (
                  <button
                    key={i}
                    title={skins[slots[i]]?.name ?? labels[i]}
                    aria-label={tr('Chọn ô', 'Select tile') + ' · ' + labels[i]}
                    aria-pressed={slot === slots[i]}
                    onClick={() => selectTile(i)}
                  >
                    <img alt="" src={images[i]} />
                    <span>{labels[i]}</span>
                  </button>
                ))}
              </div>
            ),
        )}
      </div>
    </>
  );
}

type Props = TileProps & {
  scan: GameScan;
  rows: AssetRow[];
  bind: (skins: Skins) => void;
  samples: Sample[];
  setSamples: (v: Sample[]) => void;
};
export function Assets(props: Props) {
  const [tab, setTab] = useState(0);
  return (
    <>
      <div className="ms-pair">
        {[tr('Bộ ô', 'Tiles') + ' · ' + slots.length, tr('Thư viện', 'Library'), 'PNG · Game'].map((label, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 0 ? <TileBrowser {...props} /> : <ImageBrowser key={tab} {...props} files={tab === 2} />}
    </>
  );
}
function ImageBrowser({ scan, rows, slot, skins, bind, samples, setSamples, files }: Props & { files: boolean }) {
  const [query, filter] = useState(''),
    [selected, choose] = useState('');
  const [source, set] = useState<Sample>(),
    [error, fail] = useState(''),
    [crop, size] = useState(0),
    [at, pick] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [detail, setDetail] = useState(false);
  const options = useMemo(
    () =>
      files
        ? scan.inventory
            .filter((x) => x.w && x.h && !x.invalid && x.w <= 4096 && x.h <= 4096)
            .map((x) => ({ id: x.file, name: x.file }))
        : rows.filter((x) => x.kind === 'image' && !x.mapStudio).map((x) => ({ id: x.id, name: x.name })),
    [files, scan.inventory, rows],
  );
  const visible = options.filter((o) => searchKey(o.name).includes(searchKey(query)));
  useEffect(() => {
    let live = true;
    set(undefined);
    fail('');
    size(0);
    setDetail(false);
    pick(0);
    const hit = options.find((o) => o.id === selected);
    if (hit)
      void api()
        .mapImage(scan.ticket, files ? { file: hit.id } : { id: hit.id })
        .then(bitmap)
        .then((image) => {
          if (live) set({ image, name: files ? hit.name.split('/').pop()! : hit.name });
        })
        .catch((e) => {
          if (live) fail(errText(e));
        });
    return () => {
      live = false;
    };
  }, [selected, options, scan.ticket, files]);
  const cols = crop && source ? Math.floor(source.image.width / crop) : 1;
  const sx = crop * (at % cols),
    sy = crop * Math.floor(at / cols);
  useEffect(() => {
    if (!source || !canvas.current) return;
    const g = ctx2(canvas.current);
    g.clearRect(0, 0, source.image.width, source.image.height);
    g.drawImage(source.image, 0, 0);
    if (crop) {
      g.strokeStyle = '#e3ff73';
      g.lineWidth = Math.max(1, crop / 11);
      g.strokeRect(sx, sy, crop, crop);
    }
  }, [source, crop, sx, sy]);
  const selectedSample = useMemo(() => {
    if (!source) return;
    const image = make(unit, unit),
      g = ctx2(image);
    const w = crop || source.image.width,
      h = crop || source.image.height;
    const prop = slot && !ground.some((s) => s === slot);
    const dw = prop ? Math.max(1, Math.round((w * unit) / Math.max(w, h))) : unit,
      dh = prop ? Math.max(1, Math.round((h * unit) / Math.max(w, h))) : unit;
    g.imageSmoothingEnabled = Math.max(w, h) > 64;
    g.drawImage(source.image, sx, sy, w, h, Math.round((unit - dw) / 2), unit - dh, dw, dh);
    return { name: source.name + (crop ? ' #' + (at + 1) : ''), image };
  }, [source, slot, crop, at, sx, sy]);
  const use = (s: Sample) => {
    if (slot) bind({ ...skins, [slot]: s });
  };
  const name = slot ? tileNames()[slots.indexOf(slot)] : tr('Chọn loại ô', 'Select tile');
  return (
    <>
      <input
        type="search"
        aria-label={tr('Tìm asset', 'Find asset')}
        placeholder={tr('Tìm asset…', 'Search assets…')}
        value={query}
        onChange={(e) => {
          const q = e.target.value;
          filter(q);
          if (selected && !searchKey(options.find((o) => o.id === selected)?.name ?? '').includes(searchKey(q)))
            choose('');
        }}
      />
      <select aria-label={tr('Ảnh nguồn', 'Source image')} value={selected} onChange={(e) => choose(e.target.value)}>
        <option value="">
          {tr('Chọn ảnh', 'Choose image')} · {visible.length}
        </option>
        {visible.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      {!options.length && (
        <p>
          {files
            ? tr('Game chưa có ảnh PNG phù hợp.', 'No suitable PNGs in this game.')
            : tr('Hãy nhập ảnh hoặc tạo sprite trong Studio.', 'Import an image or create a sprite in Studio.')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {source && selectedSample && (
        <>
          <label>
            {tr('Cắt ô', 'Slice tile')}
            <select
              aria-label={tr('Cắt ô', 'Slice tile')}
              value={crop}
              onChange={(e) => {
                size(+e.target.value);
                setDetail(false);
                pick(0);
              }}
            >
              <option value={0}>{tr('Cả ảnh', 'Whole image')}</option>
              {[8, 16, 24, 32, 48, 64, 96, 128, 256]
                .filter((n) => n <= Math.min(source.image.width, source.image.height))
                .map((n) => (
                  <option value={n} key={n}>
                    {n} × {n}
                  </option>
                ))}
            </select>
          </label>
          {!!crop && (
            <label>
              <input type="checkbox" checked={detail} onChange={(e) => setDetail(e.target.checked)} />
              {tr('Xem từng ô', 'Tile detail')} · #{at + 1}
            </label>
          )}
          <div className={detail ? 'ms-source is-detail' : 'ms-source'}>
            <canvas
              ref={canvas}
              width={source.image.width}
              height={source.image.height}
              style={{
                width: detail
                  ? (source.image.width * 32) / crop
                  : Math.max(1, Math.round((150 * source.image.width) / source.image.height)),
              }}
              onClick={(e) => {
                if (!crop) return;
                const box = e.currentTarget.getBoundingClientRect();
                const x = Math.floor(((e.clientX - box.left) * source.image.width) / box.width / crop);
                const y = Math.floor(((e.clientY - box.top) * source.image.height) / box.height / crop);
                if (x >= 0 && y >= 0 && x < cols && y < Math.floor(source.image.height / crop)) pick(y * cols + x);
              }}
            />
          </div>
          <button className="st-btn cta" disabled={!slot} onClick={() => use(selectedSample)}>
            <img width={23} height={23} alt="" src={selectedSample.image.toDataURL()} />
            {tr('Gắn vào', 'Bind to')} · {name}
          </button>
          <button
            className="st-btn"
            disabled={samples.length >= 8}
            onClick={() => setSamples([...samples, selectedSample])}
          >
            <Plus size={14} />
            {tr('Thêm mẫu cho AI', 'Add sample for AI')} · {samples.length}/8
          </button>
        </>
      )}
      {slot && skins[slot] && (
        <button
          className="st-btn"
          onClick={() => {
            const next = { ...skins };
            delete next[slot];
            bind(next);
          }}
        >
          <RotateCcw size={14} />
          {tr('Trả về mẫu gốc', 'Reset tile')} · {name}
        </button>
      )}
      <p>
        {tr(
          'Chọn loại ô dưới bản đồ. Gắn ảnh để thay mọi ô cùng loại hoặc thêm mẫu rồi để AI chọn vai trò khi tạo map.',
          'Choose a tile below the map. Bind an image to replace every matching tile, or add samples for AI to assign.',
        )}
      </p>
      {samples.length > 0 && (
        <Samples
          samples={samples}
          remove={(i) => setSamples(samples.filter((_, n) => i !== n))}
          use={slot ? use : undefined}
        />
      )}
    </>
  );
}
