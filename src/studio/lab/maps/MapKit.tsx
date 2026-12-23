import { useMemo, useState } from 'react';
import { Download, Palette } from 'lucide-react';
import { tr } from '../UI';
import { ground, props, slots, type Layout, type MapDesign, type Slot, type Prop } from '../mapLayout';
import { extract, mapSprite, sampleIndex, type Skins } from './art';
import { tileNames } from './compose';

type Key = 'hero' | Slot;
type Props = {
  map: Layout;
  atlas: HTMLCanvasElement;
  skins: Skins;
  update: (d: MapDesign | undefined) => void;
  store: (name: string, image: HTMLCanvasElement) => void;
};
export function MapKit({ map, atlas, skins, update, store }: Props) {
  const [selected, select] = useState<Key>('hero');
  const design = map.design;
  const labels = tileNames();
  const pieces = useMemo(() => {
    const used = new Set<Key>(['hero']);
    design?.assets.forEach((a) => {
      if (a.role !== 'empty') used.add(a.role);
    });
    for (const i of map.objects) if (i) used.add(props[i] as Slot);
    for (const i of map.terrain) used.add(ground[i]);
    return Array.from(used, (role) => {
      const art = design?.assets.find((a) => a.role === role);
      const skin = role !== 'hero' ? skins[role] : undefined;
      const name =
        skin?.name ?? art?.name ?? (role === 'hero' ? tr('Nhân vật', 'Player') : labels[slots.indexOf(role)]);
      const original =
        role === 'hero' || ((map.style === 'storybook' || art) && props.includes(role as Prop))
          ? mapSprite(map, role as Prop | 'hero')
          : undefined;
      const image = skin?.image ?? original ?? extract(atlas, sampleIndex(role as Slot));
      return { role, art: skin ? undefined : art, image, name, url: image.toDataURL() };
    });
  }, [map, atlas, skins, design]);
  const current = pieces.find((p) => p.role === selected) ?? pieces[0];
  const art = current.art;
  const paletteLabels = [
    tr('Nền', 'Ground'),
    tr('Đất', 'Soil'),
    tr('Cỏ', 'Grass'),
    tr('Nước', 'Water'),
    tr('Đường', 'Path'),
    tr('Điểm nhấn', 'Accent'),
  ];
  return (
    <details className="ms-kit" open={!!design}>
      <summary>
        <Palette size={14} /> {tr('Asset của map', 'Map assets')} · {pieces.length}
      </summary>
      {design && (
        <>
          <b>{design.name}</b>
          <div className="ms-swatches">
            {design.palette.map((color, i) => (
              <input
                type="color"
                key={i}
                value={color}
                title={paletteLabels[i]}
                aria-label={paletteLabels[i]}
                onChange={(e) =>
                  update({ ...design, palette: design.palette.map((v, j) => (i === j ? e.target.value : v)) })
                }
              />
            ))}
          </div>
        </>
      )}
      <div className="ms-pieces">
        {pieces.map(({ role, url, name }) => (
          <button
            key={role}
            title={name}
            aria-label={tr('Sửa asset ', 'Edit asset ') + name}
            aria-pressed={current.role === role}
            onClick={() => select(role)}
          >
            <img src={url} alt="" />
          </button>
        ))}
      </div>
      <div className="ms-kit-selected">
        <img src={current.url} alt="" />
        <span>
          {current.name}
          <small>
            {current.image.width} × {current.image.height} px
          </small>
        </span>
      </div>
      {design && art && (
        <>
          <div className="ms-swatches">
            {art.layers.map(([fill], i) => (
              <input
                key={i}
                type="color"
                aria-label={tr('Màu lớp ', 'Layer color ') + (i + 1)}
                value={fill}
                onChange={(e) =>
                  update({
                    ...design,
                    assets: design.assets.map((a) =>
                      a !== art
                        ? a
                        : { ...a, layers: a.layers.map((layer, j) => (j !== i ? layer : [e.target.value, layer[1]])) },
                    ),
                  })
                }
              />
            ))}
          </div>
          <label>
            {tr('Cỡ hình', 'Sprite size')} · {art.size} px
            <input
              aria-label={tr('Cỡ hình', 'Sprite size')}
              type="range"
              min={12}
              max={96}
              value={art.size}
              onChange={(e) =>
                update({
                  ...design,
                  assets: design.assets.map((a) => (a !== art ? a : { ...a, size: Number(e.target.value) })),
                })
              }
            />
          </label>
        </>
      )}
      <button className="st-btn" onClick={() => store(current.name, current.image)}>
        <Download size={14} />
        {tr('Lưu asset vào thư viện', 'Save asset to library')}
      </button>
      {design && (
        <button className="st-tool" onClick={() => update(undefined)}>
          {tr('Dùng lại mỹ thuật có sẵn', 'Use built-in artwork')}
        </button>
      )}
    </details>
  );
}
