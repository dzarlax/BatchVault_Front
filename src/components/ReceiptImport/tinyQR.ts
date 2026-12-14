// Recover small, axis-aligned QR grids on downscaled screenshots only.
// Each input pixel averages some fraction of one or two adjacent modules.
// Invert that one-dimensional box filter in each direction independently.
function restore(samples: Float64Array[], count: number, extra: number) {
  const side = samples.length;
  const depth = samples[0].length;
  const stride = (side + extra) / count;
  const rows = Array.from({ length: count }, () => new Float64Array(depth));
  const diagonal = new Float64Array(count).fill(0.01);
  const off = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const start = i * stride - extra / 2;
    const end = start + stride;
    for (let j = Math.max(0, Math.floor(start)); j < Math.min(side, end); j++) {
      const weight = Math.min(end, j + 1) - Math.max(start, j);
      diagonal[i] += weight * weight;
      if (j < start) off[i] = (start - j) * weight;
      for (let k = 0; k < depth; k++) rows[i][k] += weight * samples[j][k];
    }
  }
  // The normal equations are tridiagonal because the stride is at least 1.
  for (let i = 1; i < count; i++) {
    const scale = off[i] / diagonal[i - 1];
    diagonal[i] -= scale * off[i];
    for (let k = 0; k < depth; k++) rows[i][k] -= scale * rows[i - 1][k];
  }
  const result = Array.from({ length: depth }, () => new Float64Array(count));
  for (let i = count - 1; i >= 0; i--) {
    for (let k = 0; k < depth; k++) {
      const next = i + 1 === count ? 0 : result[k][i + 1] * off[i + 1];
      result[k][i] = (rows[i][k] - next) / diagonal[i];
    }
  }
  return result;
}

function timingScore(grid: Float64Array[]) {
  let score = 0;
  for (let i = 8; i < grid.length - 8; i++) {
    score += Number((grid[6][i] < 0) === (i % 2 === 0));
    score += Number((grid[i][6] < 0) === (i % 2 === 0));
  }
  return score / (2 * (grid.length - 16));
}

function raster(grid: Float64Array[]) {
  const size = (grid.length + 8) * 3;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  grid.forEach((row, y) => row.forEach((v, x) => {
    if (v >= 0) return;
    for (let j = 0; j < 3; j++) {
      for (let i = 0; i < 3; i++) {
        const index = 4 * (((y + 4) * 3 + j) * size + (x + 4) * 3 + i);
        pixels.fill(0, index, index + 3);
      }
    }
  }));
  return new ImageData(pixels, size, size);
}

export function tinyQR({ data, width, height }: ImageData): ImageData[] {
  if (width > 900 || height < 64) return [];
  const dark = (x: number, y: number) => 255 - data[(y * width + x) * 4];
  const results: ImageData[] = [];
  let start = 0;
  let attempts = 0;
  for (let y = 0; y <= height && attempts < 3; y++) {
    let sum = 0;
    if (y < height) for (let x = 0; x < width; x++) sum += dark(x, y);
    if (sum > width * 42) continue;
    const top = start;
    start = y + 1;
    const side = y - top;
    if (side < 64 || side > 240) continue;
    let left = width, right = -1;
    for (let x = 0; x < width; x++) {
      let col = 0;
      for (let j = top; j < y; j++) col += dark(x, j);
      if (col > side * 51) {
        left = Math.min(left, x);
        right = x;
      }
    }
    if (Math.abs(right - left + 1 - side) > 2) continue;
    attempts++;
    const source = Array.from({ length: side }, (_, j) =>
      Float64Array.from({ length: right - left + 1 }, (_, i) => 128 - dark(left + i, top + j)));
    // QR versions grow in increments of four modules. Rank candidate grids
    // by the two alternating timing tracks before asking the decoder.
    const candidates: { grid: Float64Array[]; score: number }[] = [];
    for (let n = 41; n <= Math.min(side, source[0].length, 177); n += 4) {
      if (side > n * 2.5) continue;
      for (const extra of [0.5, 0]) {
        const grid = restore(restore(source, n, extra), n, extra);
        const score = timingScore(grid);
        if (score >= 0.85) candidates.push({ grid, score });
      }
    }
    results.push(...candidates.sort((a, b) => b.score - a.score).slice(0, 2).map(c => raster(c.grid)));
  }
  return results;
}
