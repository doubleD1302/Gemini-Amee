export type DrawTool = 'brush' | 'line' | 'box' | 'fill';
export type Brush = {
  tool: DrawTool;
  tile: number;
  radius: number;
  markers: readonly number[];
};

// Both editors store a flat row-major grid. Keep a stroke immutable so a preview
// can be replaced or discarded without touching the saved map or its history.
export function paintTiles(cells: number[], cols: number, from: number, to: number, brush: Brush) {
  if (from < 0 || from >= cells.length || to < 0 || to >= cells.length) return cells;
  const { tool, tile, radius, markers } = brush;
  let next = cells;
  function put(i: number) {
    if (next[i] === tile || markers.includes(next[i])) return;
    if (next === cells) next = cells.slice();
    next[i] = tile;
  }

  // Move a unique marker only to the final cell. Never erase another marker
  // or the tiles crossed while dragging it.
  if (markers.includes(tile)) {
    if (markers.includes(cells[to])) return cells;
    next = cells.map((v) => (v === tile ? 0 : v));
    next[to] = tile;
    return next;
  }
  if (tool === 'fill') {
    const source = cells[from];
    if (source === tile || markers.includes(source)) return cells;
    const queue = [from];
    put(from);
    function visit(i: number) {
      if (next[i] !== source) return;
      put(i);
      queue.push(i);
    }
    for (const i of queue) {
      if (i % cols) visit(i - 1);
      if (i % cols < cols - 1) visit(i + 1);
      if (i >= cols) visit(i - cols);
      if (i + cols < cells.length) visit(i + cols);
    }
    return next;
  }

  const x0 = from % cols,
    y0 = Math.floor(from / cols);
  const x1 = to % cols,
    y1 = Math.floor(to / cols);
  if (tool === 'box') {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) put(y * cols + x);
    return next;
  }

  // Connect successive pointer samples even on fast drags.
  const steps = Math.max(1, Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let n = 0; n <= steps; n++) {
    const x = Math.round(x0 + ((x1 - x0) * n) / steps);
    const y = Math.round(y0 + ((y1 - y0) * n) / steps);
    for (let j = Math.max(0, y - radius); j <= Math.min(cells.length / cols - 1, y + radius); j++)
      for (let i = Math.max(0, x - radius); i <= Math.min(cols - 1, x + radius); i++) put(j * cols + i);
  }
  return next;
}
