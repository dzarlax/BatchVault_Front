import { tinyQR } from './tinyQR';
import jsQR from 'jsqr';
import { fiscalURL } from '../../utils/receiptImports';

// Decode locally. Mask each code before looking again, including store loyalty codes.
export function decode(source: HTMLVideoElement | HTMLImageElement): string[] {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!width || !height) return [];
  const scale = Math.min(1, (source instanceof HTMLVideoElement ? 1280 : 3000) / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas unavailable');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const results = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const qr = jsQR(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' });
    if (!qr) break;
    const url = fiscalURL(qr.data);
    if (url) results.add(url);
    const { topLeftCorner, topRightCorner, bottomLeftCorner, bottomRightCorner } = qr.location;
    context.fillStyle = '#fff';
    context.beginPath();
    for (const point of [topLeftCorner, topRightCorner, bottomRightCorner, bottomLeftCorner]) {
      context.lineTo(point.x, point.y);
    }
    context.fill();
  }
  // Separate similarly sized codes that the full-frame detector can confuse.
  // Only do the more expensive fallback once per uploaded still image.
  if (!(source instanceof HTMLVideoElement)) {
    const { width: w, height: h } = canvas;
    const tryImage = (frame: ImageData) => {
      const qr = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'dontInvert' });
      const url = qr && fiscalURL(qr.data);
      if (url) results.add(url);
    };
    const dx = w > h ? Math.floor(w * 0.45) : 0;
    const dy = h >= w ? Math.floor(h * 0.45) : 0;
    tryImage(context.getImageData(0, 0, w - dx, h - dy));
    tryImage(context.getImageData(dx, dy, w - dx, h - dy));
    if (w <= 900) {
      for (const image of tinyQR(context.getImageData(0, 0, w, h))) tryImage(image);
    }
  }
  return [...results];
}
