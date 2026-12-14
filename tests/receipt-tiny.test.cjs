const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

class Frame {
  constructor(data, width, height) { Object.assign(this, { data, width, height }); }
}
const mod = {};
const source = fs.readFileSync(require.resolve('../src/components/ReceiptImport/tinyQR.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
});
new Function('exports', 'ImageData', outputText)(mod, Frame);

test('recover subpixel modules on a narrow receipt without retaining real QR content', () => {
  // A synthetic grid with QR timing tracks, rendered at 1.18 pixels per module.
  const count = 109, side = 128, width = 192, height = 260;
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  const black = (x, y) => x === 6 || y === 6 ? (x + y) % 2 === 0 : Math.sin(x * 73 + y * 59 + x * y) > 0;
  const stride = (side + 0.5) / count;
  const overlap = (p, start) => Math.min(p + 1, start + stride) - Math.max(p, start);
  const ink = new Float64Array(width * height);
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
    if (!black(x, y)) continue;
    const left = 31.75 + x * stride, top = 89.75 + y * stride;
    for (let j = Math.floor(top); j < top + stride; j++) {
      for (let i = Math.floor(left); i < left + stride; i++) {
        ink[j * width + i] += overlap(i, left) * overlap(j, top);
      }
    }
  }
  ink.forEach((v, i) => { pixels[i * 4] = 255 * (1 - v); });
  const images = mod.tinyQR(new Frame(pixels, width, height));
  const decoded = images.find(img => img.width === (count + 8) * 3);
  assert.ok(decoded);
  let mismatches = 0;
  for (let y = 0; y < count; y++) for (let x = 0; x < count; x++) {
    const pixel = ((y + 4) * 3 * decoded.width + (x + 4) * 3) * 4;
    if ((decoded.data[pixel] === 0) !== black(x, y)) mismatches++;
  }
  assert.ok(mismatches < count * count * 0.01, String(mismatches));
  pixels.fill(255);
  assert.deepEqual(mod.tinyQR(new Frame(pixels, width, height)), []);
});
