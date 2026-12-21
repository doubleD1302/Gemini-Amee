import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Eraser, Grid3X3, PaintBucket, Pencil, Pipette, Redo2, Slash, Square, Undo2 } from 'lucide-react';
import { paintTiles, type Brush, type DrawTool } from './mapBrush';
import { tr } from './UI';
import './map-tools.css';

const tools = [
  ['brush', Pencil, 'B', 'Cọ', 'Brush'],
  ['line', Slash, 'L', 'Đường thẳng', 'Line'],
  ['box', Square, 'R', 'Hình chữ nhật', 'Rectangle'],
  ['fill', PaintBucket, 'F', 'Tô vùng', 'Fill'],
  ['pick', Pipette, 'I', 'Lấy mẫu', 'Pick tile'],
] as const;
type Tool = DrawTool | 'pick';
type Snapshot = { cells: number[]; seed: number };
type Stroke = { id: number; start: number; last: number; brush: Brush; preview: number[] };
type Options = {
  cells: number[];
  seed: number;
  cols: number;
  tileCount: number;
  markers?: readonly number[];
  apply: (map: Snapshot) => void;
  history?: { undo?: () => void; redo?: () => void };
  initialGrid?: boolean;
  pickCell?: (u: number, v: number) => number;
};
type CanvasEvent = PointerEvent<HTMLCanvasElement>;

export function useMapTools({
  cells,
  seed,
  cols,
  tileCount,
  markers = [],
  apply,
  history,
  initialGrid = true,
  pickCell,
}: Options) {
  const [tool, setTool] = useState<Tool>('brush');
  const [tile, setTile] = useState(1);
  const [radius, setRadius] = useState(0);
  const [grid, setGrid] = useState(initialGrid);
  const [hover, setHover] = useState(-1);
  const [draft, setDraft] = useState<number[]>();
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<Stroke | null>(null);
  const rows = cells.length / cols;
  const single = markers.includes(tile);
  const sized = !single && (tool === 'brush' || tool === 'line');
  const reach = sized ? radius : 0;

  function cancel() {
    stroke.current = null;
    setDraft(undefined);
    setHover(-1);
  }
  function reset() {
    cancel();
    setPast([]);
    setFuture([]);
  }
  function commit(next: number[], nextSeed = seed) {
    if (seed === nextSeed && (next === cells || next.every((v, i) => v === cells[i]))) return;
    if (!history) {
      setPast([...past.slice(-39), { cells, seed }]);
      setFuture([]);
    }
    apply({ cells: next, seed: nextSeed });
  }
  function travel(forward: boolean) {
    if (history) {
      (forward ? history.redo : history.undo)?.();
      canvasRef.current?.focus({ preventScroll: true });
      return;
    }
    const stack = forward ? future : past;
    const target = stack.at(-1);
    if (!target) return;
    (forward ? setFuture : setPast)(stack.slice(0, -1));
    (forward ? setPast : setFuture)([...(forward ? past : future), { cells, seed }]);
    apply(target);
    canvasRef.current?.focus({ preventScroll: true });
  }
  function select(value: number) {
    setTile(value);
    if (tool === 'pick' || markers.includes(value)) setTool('brush');
  }
  function sample(i: number) {
    setTile(cells[i]);
    setTool('brush');
  }
  function position(e: CanvasEvent) {
    const b = e.currentTarget.getBoundingClientRect();
    if (pickCell) return pickCell((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
    const x = Math.floor(((e.clientX - b.left) * cols) / b.width);
    const y = Math.floor(((e.clientY - b.top) * rows) / b.height);
    return x >= 0 && y >= 0 && x < cols && y < rows ? y * cols + x : -1;
  }
  function extend(s: Stroke, i: number) {
    if (s.last === i || s.brush.tool === 'fill') return;
    // A line, a rectangle or a marker always starts from the original grid.
    const freehand = s.brush.tool === 'brush' && !markers.includes(s.brush.tile);
    if (i >= 0) {
      const base = freehand ? s.preview : cells;
      const from = freehand ? (s.last < 0 ? i : s.last) : s.start;
      s.preview = paintTiles(base, cols, from, i, s.brush);
      setDraft(s.preview);
    }
    s.last = i;
  }
  function cancelPointer(e: CanvasEvent) {
    if (stroke.current?.id === e.pointerId) cancel();
  }
  const canvas = {
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onPointerDown(e: CanvasEvent) {
      if (stroke.current || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return;
      const i = position(e);
      if (i < 0) return;
      e.preventDefault();
      // Leaving the seed input can regenerate the entire map on blur.
      const input = document.activeElement;
      const changingSeed =
        input instanceof HTMLInputElement && input.closest('.map-seed') && input.valueAsNumber !== seed;
      e.currentTarget.focus({ preventScroll: true });
      if (changingSeed) return;
      if (e.button === 0 && (e.altKey || tool === 'pick')) return sample(i);
      const brush: Brush = {
        tool: e.button === 2 || tool === 'pick' ? 'brush' : tool,
        tile: e.button === 2 ? 0 : tile,
        radius: reach,
        markers,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      const preview = paintTiles(cells, cols, i, i, brush);
      stroke.current = { id: e.pointerId, start: i, last: i, brush, preview };
      setHover(i);
      setDraft(preview);
    },
    onPointerMove(e: CanvasEvent) {
      if (!e.isPrimary) return;
      const i = position(e);
      setHover(i);
      const s = stroke.current;
      if (s?.id === e.pointerId) extend(s, i);
    },
    onPointerUp(e: CanvasEvent) {
      const s = stroke.current;
      if (s?.id !== e.pointerId) return;
      const i = position(e);
      extend(s, i);
      stroke.current = null;
      setDraft(undefined);
      setHover(e.pointerType === 'touch' ? -1 : i);
      commit(s.preview);
    },
    onPointerLeave: () => setHover(-1),
    onPointerCancel: cancelPointer,
    onLostPointerCapture: cancelPointer,
  };
  function keyDown(e: KeyboardEvent) {
    if (e.altKey || (e.target as HTMLElement).matches('input,textarea,select,[contenteditable]')) return;
    const key = e.key.toUpperCase();
    if (stroke.current) {
      if (key === 'ESCAPE') cancel();
      else return;
    } else if (e.ctrlKey || e.metaKey) {
      if (key !== 'Z' && key !== 'Y') return;
      travel(key === 'Y' || e.shiftKey);
    } else if (key === 'G') setGrid(!grid);
    else if (/^[0-9]$/.test(key) && +key < tileCount) select(+key);
    else {
      const target = tools.find((x) => x[2] === key);
      if (!target || (single && target[0] !== 'pick' && target[0] !== 'brush')) return;
      setTool(target[0]);
    }
    e.preventDefault();
  }
  const overlay = useMemo(() => ({ grid, hover, reach, cols, rows }), [grid, hover, reach, cols, rows]);
  return {
    canvasRef,
    canvas,
    overlay,
    keyDown,
    commit,
    reset,
    draft,
    tile,
    select,
    tool,
    setTool,
    single,
    radius,
    setRadius,
    sized,
    setGrid,
    undo: (history ? history.undo : past.length) ? () => travel(false) : undefined,
    redo: (history ? history.redo : future.length) ? () => travel(true) : undefined,
  };
}
type Editor = ReturnType<typeof useMapTools>;

export function drawGrid(
  g: CanvasRenderingContext2D,
  { grid, hover, reach, cols, rows }: Editor['overlay'],
  color: string,
  size = g.canvas.width / cols,
) {
  if (grid) {
    g.fillStyle = color;
    for (let x = 1; x < cols; x++) g.fillRect(size * x, 0, 1, rows * size);
    for (let y = 1; y < rows; y++) g.fillRect(0, size * y, cols * size, 1);
  }
  if (hover < 0) return;
  const x = hover % cols,
    y = Math.floor(hover / cols);
  const left = Math.max(0, x - reach) * size,
    top = Math.max(0, y - reach) * size;
  const w = Math.min(cols, x + reach + 1) * size - left,
    h = Math.min(rows, y + reach + 1) * size - top;
  g.strokeStyle = '#101622';
  g.strokeRect(left + 1.5, top + 1.5, w - 3, h - 3);
  g.strokeStyle = '#fff';
  g.strokeRect(left + 0.5, top + 0.5, w - 1, h - 1);
}

export function MapToolbar({ editor }: { editor: Editor }) {
  const { grid, hover, cols, rows } = editor.overlay;
  const gridLabel = tr('Lưới', 'Grid');
  return (
    <div className="map-tools" role="group" aria-label={tr('Công cụ vẽ bản đồ', 'Map drawing tools')}>
      {tools.map(([id, Icon, key, vi, en]) => (
        <button
          key={id}
          aria-label={tr(vi, en)}
          aria-pressed={editor.tool === id}
          title={tr(vi, en) + ' (' + key + ')'}
          onClick={() => editor.setTool(id)}
          disabled={editor.single && id !== 'brush' && id !== 'pick'}
        >
          <Icon size={16} />
          <span>{tr(vi, en)}</span>
        </button>
      ))}
      <select
        aria-label={tr('Cỡ cọ', 'Brush size')}
        value={editor.sized ? editor.radius : 0}
        disabled={!editor.sized}
        onChange={(e) => editor.setRadius(+e.target.value)}
      >
        {[1, 3, 5].map((n, i) => (
          <option key={n} value={i}>
            {n} × {n}
          </option>
        ))}
      </select>
      <output>{hover < 0 ? cols + ' × ' + rows : 'X ' + (hover % cols) + '  Y ' + Math.floor(hover / cols)}</output>
      <button
        aria-label={gridLabel}
        aria-pressed={grid}
        title={gridLabel + ' (G)'}
        onClick={() => editor.setGrid(!grid)}
      >
        <Grid3X3 size={16} />
      </button>
      <button
        aria-label={tr('Lùi nét', 'Undo stroke')}
        title={tr('Lùi nét', 'Undo stroke') + ' (Ctrl+Z)'}
        disabled={!editor.undo}
        onClick={editor.undo}
      >
        <Undo2 size={16} />
      </button>
      <button
        aria-label={tr('Làm lại nét', 'Redo stroke')}
        title={tr('Làm lại nét', 'Redo stroke') + ' (Ctrl+Y)'}
        disabled={!editor.redo}
        onClick={editor.redo}
      >
        <Redo2 size={16} />
      </button>
    </div>
  );
}

export function TilePalette({
  editor,
  labels,
  images,
  ids,
}: {
  editor: Editor;
  labels: string[];
  images: string[];
  ids?: number[];
}) {
  return (
    <div className="map-tiles" role="group" aria-label={tr('Loại ô', 'Tiles')}>
      {(ids ?? labels.map((_, i) => i)).map((i) => (
        <button
          key={i}
          aria-label={labels[i]}
          aria-pressed={editor.tile === i}
          title={labels[i] + (i < 10 ? ' (' + i + ')' : '')}
          onClick={() => editor.select(i)}
        >
          {images[i] ? <img src={images[i]} alt="" /> : <Eraser size={18} />}
          <span>{labels[i]}</span>
          {i < 10 && <kbd>{i}</kbd>}
        </button>
      ))}
    </div>
  );
}

export function MapSeed({ seed, generate }: { seed: number; generate: (seed: number) => void }) {
  return (
    <label className="map-seed">
      {tr('Hạt giống', 'Seed')}
      <input
        key={seed}
        type="number"
        min={1}
        max={999}
        defaultValue={seed}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.value = String(seed);
          else if (e.key !== 'Enter') return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = e.currentTarget.valueAsNumber;
          if (Number.isInteger(n) && n >= 1 && n <= 999 && n !== seed) generate(n);
          else e.currentTarget.value = String(seed);
        }}
      />
    </label>
  );
}
