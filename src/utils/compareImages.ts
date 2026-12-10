// Compare pixels at their original coordinates. Pixels unique to either extent count once.
export function compareImages(ref: ImageData, actual: ImageData) {
  const width = Math.max(ref.width, actual.width), height = Math.max(ref.height, actual.height);
  if (width * height > 12_000_000) throw new Error('Vùng so sánh vượt quá 12 triệu điểm ảnh.');
  const mask = new ImageData(width, height);
  let changed = 0, total = 0, left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const inRef = x < ref.width && y < ref.height, inPage = x < actual.width && y < actual.height;
      if (!inRef && !inPage) continue;
      total++;
      const r = (y * ref.width + x) * 4, a = (y * actual.width + x) * 4, pos = (y * width + x) * 4;
      let different = inRef !== inPage;
      for (let c = 0; !different && c < 4; c++) different = ref.data[r + c] !== actual.data[a + c];
      mask.data[pos + 3] = 255;
      if (different) {
        changed++;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        mask.data[pos] = 239; mask.data[pos + 1] = 56; mask.data[pos + 2] = 113;
      } else {
        const gray = 190 + Math.round((actual.data[a] + actual.data[a + 1] + actual.data[a + 2]) / 12);
        mask.data[pos] = mask.data[pos + 1] = mask.data[pos + 2] = gray;
      }
    }
  }
  return { mask, changed, total, bounds: changed ? { left, right, top, bottom } : null };
}
