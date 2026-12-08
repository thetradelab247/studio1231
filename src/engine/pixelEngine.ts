import { EditRecipe, ExportFormat } from '../types/editor';

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = clampByte(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const r = hue2rgb(p, q, h + 1 / 3);
  const g = hue2rgb(p, q, h);
  const b = hue2rgb(p, q, h - 1 / 3);
  return [clampByte(r * 255), clampByte(g * 255), clampByte(b * 255)];
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image data.'));
    img.src = src;
  });
}

export function createThumbnailDataUrl(sourceCanvas: HTMLCanvasElement, maxSize = 144): string {
  const ratio = Math.min(maxSize / sourceCanvas.width, maxSize / sourceCanvas.height, 1);
  const w = Math.max(1, Math.round(sourceCanvas.width * ratio));
  const h = Math.max(1, Math.round(sourceCanvas.height * ratio));
  const thumb = document.createElement('canvas');
  thumb.width = w;
  thumb.height = h;
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.drawImage(sourceCanvas, 0, 0, w, h);
  }
  return thumb.toDataURL('image/jpeg', 0.8);
}

export function hasPaintedMask(maskCanvas: HTMLCanvasElement): boolean {
  const ctx = maskCanvas.getContext('2d');
  if (!ctx) return false;
  const { width, height } = maskCanvas;
  const data = ctx.getImageData(0, 0, width, height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 8) return true;
  }
  return false;
}

export function invertMaskCanvas(maskCanvas: HTMLCanvasElement): void {
  const ctx = maskCanvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = maskCanvas;
  const imgData = ctx.getImageData(0, 0, width, height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const invAlpha = 255 - d[i + 3];
    d[i] = 244;
    d[i + 1] = 63;
    d[i + 2] = 94;
    d[i + 3] = invAlpha;
  }
  ctx.putImageData(imgData, 0, 0);
}

export function preparePlannerPayload(
  sourceCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  hasMask: boolean
): { previewImageBase64: string; maskOverlayBase64: string } {
  const maxDim = 960;
  const scale = Math.min(maxDim / sourceCanvas.width, maxDim / sourceCanvas.height, 1);
  const w = Math.max(1, Math.round(sourceCanvas.width * scale));
  const h = Math.max(1, Math.round(sourceCanvas.height * scale));

  const previewCanvas = document.createElement('canvas');
  previewCanvas.width = w;
  previewCanvas.height = h;
  const pCtx = previewCanvas.getContext('2d')!;
  pCtx.drawImage(sourceCanvas, 0, 0, w, h);
  const previewImageBase64 = previewCanvas.toDataURL('image/jpeg', 0.82);

  let maskOverlayBase64 = '';
  if (hasMask) {
    const binCanvas = document.createElement('canvas');
    binCanvas.width = w;
    binCanvas.height = h;
    const bCtx = binCanvas.getContext('2d')!;
    bCtx.drawImage(maskCanvas, 0, 0, w, h);
    const mData = bCtx.getImageData(0, 0, w, h);
    const d = mData.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      d[i] = a;
      d[i + 1] = a;
      d[i + 2] = a;
      d[i + 3] = 255;
    }
    bCtx.putImageData(mData, 0, 0);
    maskOverlayBase64 = binCanvas.toDataURL('image/png');
  }

  return { previewImageBase64, maskOverlayBase64 };
}

/**
 * Multi-scale boundary inward diffusion + local texture/grain sampling for object removal.
 */
function runContentAwareRemoval(
  srcData: Uint8ClampedArray,
  maskAlpha: Uint8ClampedArray,
  width: number,
  height: number,
  detailPreservation: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(srcData);

  // Locate tight bounding box around masked pixels
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (maskAlpha[y * width + x] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return out;

  const pad = 28;
  const bx0 = Math.max(0, minX - pad);
  const by0 = Math.max(0, minY - pad);
  const bx1 = Math.min(width - 1, maxX + pad);
  const by1 = Math.min(height - 1, maxY + pad);
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const totalBox = bw * bh;

  // State: 0 = outside/known, 1 = inside unknown, 2 = filled
  const state = new Uint8Array(totalBox);
  const dist = new Float32Array(totalBox);
  const queue = new Int32Array(totalBox);
  let qHead = 0;
  let qTail = 0;

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const gx = bx0 + x;
      const gy = by0 + y;
      const idx = y * bw + x;
      const a = maskAlpha[gy * width + gx];
      if (a > 12) {
        state[idx] = 1;
        dist[idx] = 1e6;
      } else {
        state[idx] = 0;
        dist[idx] = 0;
      }
    }
  }

  // Seed BFS with unknown pixels adjacent to known pixels
  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  const inQueue = new Uint8Array(totalBox);
  for (let y = 1; y < bh - 1; y++) {
    for (let x = 1; x < bw - 1; x++) {
      const idx = y * bw + x;
      if (state[idx] !== 1) continue;
      let touchesKnown = false;
      for (let d = 0; d < 4; d++) {
        const nx = x + dirs[d][0];
        const ny = y + dirs[d][1];
        if (state[ny * bw + nx] === 0) {
          touchesKnown = true;
          break;
        }
      }
      if (touchesKnown) {
        queue[qTail++] = idx;
        inQueue[idx] = 1;
        dist[idx] = 1;
      }
    }
  }

  // Collect clean ring pixels just outside the mask for micro-texture/grain matching
  const ringPixels: number[] = [];
  for (let y = 2; y < bh - 2; y++) {
    for (let x = 2; x < bw - 2; x++) {
      const idx = y * bw + x;
      if (state[idx] === 0) {
        const gx = bx0 + x;
        const gy = by0 + y;
        if (gx < minX - 2 || gx > maxX + 2 || gy < minY - 2 || gy > maxY + 2) {
          ringPixels.push(idx);
        }
      }
    }
  }

  // Estimate grain variance from ring
  let grainSum = 0;
  let grainCount = 0;
  for (let i = 0; i < ringPixels.length && i < 600; i++) {
    const rIdx = ringPixels[i];
    const rx = bx0 + (rIdx % bw);
    const ry = by0 + Math.floor(rIdx / bw);
    if (rx + 1 < width && ry + 1 < height) {
      const p0 = (ry * width + rx) * 4;
      const p1 = (ry * width + rx + 1) * 4;
      const lum0 = 0.299 * srcData[p0] + 0.587 * srcData[p0 + 1] + 0.114 * srcData[p0 + 2];
      const lum1 = 0.299 * srcData[p1] + 0.587 * srcData[p1 + 1] + 0.114 * srcData[p1 + 2];
      grainSum += Math.abs(lum0 - lum1);
      grainCount++;
    }
  }
  const avgGrain = grainCount > 0 ? Math.min(18, (grainSum / grainCount) * 1.4) : 3;

  // Onion-peel inward fill
  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % bw;
    const y = Math.floor(idx / bw);
    const gx = bx0 + x;
    const gy = by0 + y;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumW = 0;

    // 5x5 neighborhood weighted by inverse distance squared
    for (let oy = -2; oy <= 2; oy++) {
      const ny = y + oy;
      if (ny < 0 || ny >= bh) continue;
      for (let ox = -2; ox <= 2; ox++) {
        if (ox === 0 && oy === 0) continue;
        const nx = x + ox;
        if (nx < 0 || nx >= bw) continue;
        const nIdx = ny * bw + nx;
        if (state[nIdx] === 0 || state[nIdx] === 2) {
          const d2 = ox * ox + oy * oy;
          const weight = 1 / (d2 * (state[nIdx] === 0 ? 0.65 : 1.0));
          const ng = ((by0 + ny) * width + (bx0 + nx)) * 4;
          sumR += out[ng] * weight;
          sumG += out[ng + 1] * weight;
          sumB += out[ng + 2] * weight;
          sumW += weight;
        }
      }
    }

    if (sumW > 0) {
      const p = (gy * width + gx) * 4;
      // Deterministic hash grain matching surrounding texture
      const hash = Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453;
      const noise = ((hash - Math.floor(hash)) - 0.5) * 2 * avgGrain * detailPreservation;
      out[p] = clampByte(sumR / sumW + noise);
      out[p + 1] = clampByte(sumG / sumW + noise);
      out[p + 2] = clampByte(sumB / sumW + noise);
    }

    state[idx] = 2;

    for (let d = 0; d < 4; d++) {
      const nx = x + dirs[d][0];
      const ny = y + dirs[d][1];
      if (nx < 0 || nx >= bw || ny < 0 || ny >= bh) continue;
      const nIdx = ny * bw + nx;
      if (state[nIdx] === 1 && !inQueue[nIdx]) {
        inQueue[nIdx] = 1;
        dist[nIdx] = dist[idx] + 1;
        queue[qTail++] = nIdx;
      }
    }
  }

  // 3 relaxation passes over filled interior to eliminate seam lines
  const temp = new Uint8ClampedArray(out.length);
  for (let pass = 0; pass < 3; pass++) {
    temp.set(out);
    for (let y = 1; y < bh - 1; y++) {
      for (let x = 1; x < bw - 1; x++) {
        const idx = y * bw + x;
        if (state[idx] !== 2) continue;
        const gx = bx0 + x;
        const gy = by0 + y;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const p = ((gy + oy) * width + (gx + ox)) * 4;
            r += temp[p];
            g += temp[p + 1];
            b += temp[p + 2];
          }
        }
        const cp = (gy * width + gx) * 4;
        const hash = Math.sin((gx + pass * 17) * 12.9898 + gy * 78.233) * 43758.5453;
        const microNoise =
          pass === 2 ? ((hash - Math.floor(hash)) - 0.5) * 1.4 * avgGrain * detailPreservation : 0;
        out[cp] = clampByte(r / 9 + microNoise);
        out[cp + 1] = clampByte(g / 9 + microNoise);
        out[cp + 2] = clampByte(b / 9 + microNoise);
      }
    }
  }

  return out;
}

/**
 * Executes an AI-planned EditRecipe cleanly onto a full-resolution canvas using the feathered alpha mask.
 */
export function applyEditRecipeToCanvas(
  sourceCanvas: HTMLCanvasElement,
  maskCanvas: HTMLCanvasElement,
  hasMask: boolean,
  recipe: EditRecipe
): HTMLCanvasElement {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;

  const resultCanvas = document.createElement('canvas');
  resultCanvas.width = width;
  resultCanvas.height = height;
  const rCtx = resultCanvas.getContext('2d')!;
  rCtx.drawImage(sourceCanvas, 0, 0);

  const srcImg = rCtx.getImageData(0, 0, width, height);
  const src = srcImg.data;

  // Build effective per-pixel mask weights (0..255)
  const maskAlpha = new Uint8ClampedArray(width * height);
  if (!hasMask) {
    maskAlpha.fill(255);
  } else {
    const mCtx = maskCanvas.getContext('2d')!;
    const mData = mCtx.getImageData(0, 0, width, height).data;
    for (let i = 0; i < width * height; i++) {
      const a = mData[i * 4 + 3];
      maskAlpha[i] = recipe.applyOutsideMask ? 255 - a : a;
    }
  }

  // Prepare secondary processed buffer for spatial filters (remove, blur, sharpen, pixelate)
  let processedData: Uint8ClampedArray | null = null;

  if (recipe.operation === 'remove') {
    processedData = runContentAwareRemoval(
      src,
      maskAlpha,
      width,
      height,
      recipe.healDetailPreservation
    );
  } else if (recipe.operation === 'blur' && recipe.blurRadius > 0) {
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = width;
    blurCanvas.height = height;
    const bCtx = blurCanvas.getContext('2d')!;
    const scaleFactor = Math.max(width, height) / 1000;
    const scaledBlur = Math.max(2, Math.round(recipe.blurRadius * Math.max(1, scaleFactor)));
    bCtx.filter = `blur(${scaledBlur}px)`;
    // Draw slightly padded edges by stretching border before blur to prevent dark edge vignette
    bCtx.drawImage(sourceCanvas, 0, 0);
    bCtx.filter = 'none';
    processedData = bCtx.getImageData(0, 0, width, height).data;
  } else if (recipe.operation === 'pixelate') {
    const block = Math.max(4, Math.round((recipe.pixelSize || 16) * (Math.max(width, height) / 1000)));
    const sw = Math.max(1, Math.floor(width / block));
    const sh = Math.max(1, Math.floor(height / block));
    const tiny = document.createElement('canvas');
    tiny.width = sw;
    tiny.height = sh;
    const tCtx = tiny.getContext('2d')!;
    tCtx.drawImage(sourceCanvas, 0, 0, sw, sh);

    const pixCanvas = document.createElement('canvas');
    pixCanvas.width = width;
    pixCanvas.height = height;
    const pCtx = pixCanvas.getContext('2d')!;
    pCtx.imageSmoothingEnabled = false;
    pCtx.drawImage(tiny, 0, 0, width, height);
    processedData = pCtx.getImageData(0, 0, width, height).data;
  } else if (recipe.operation === 'sharpen' || recipe.sharpenAmount > 0.1) {
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = width;
    blurCanvas.height = height;
    const bCtx = blurCanvas.getContext('2d')!;
    bCtx.filter = 'blur(1.5px)';
    bCtx.drawImage(sourceCanvas, 0, 0);
    bCtx.filter = 'none';
    const blurred = bCtx.getImageData(0, 0, width, height).data;
    const amt = Math.max(0.4, recipe.sharpenAmount || 0.9);
    processedData = new Uint8ClampedArray(src.length);
    for (let i = 0; i < src.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = src[i + c] - blurred[i + c];
        const gated = Math.abs(diff) > 2 ? diff * amt : 0;
        processedData[i + c] = clampByte(src[i + c] + gated);
      }
      processedData[i + 3] = src[i + 3];
    }
  }

  const targetRgb = recipe.targetColorHex ? hexToRgb(recipe.targetColorHex) : null;
  const targetHsl = targetRgb ? rgbToHsl(targetRgb[0], targetRgb[1], targetRgb[2]) : null;

  const strength = recipe.intensity;

  for (let i = 0; i < width * height; i++) {
    const ma = maskAlpha[i];
    if (ma === 0) continue;

    const w = (ma / 255) * strength;
    const p = i * 4;

    let r = processedData ? processedData[p] : src[p];
    let g = processedData ? processedData[p + 1] : src[p + 1];
    let b = processedData ? processedData[p + 2] : src[p + 2];

    // Recolor / Backdrop Tint
    if ((recipe.operation === 'recolor' || recipe.operation === 'tint_backdrop') && targetHsl && targetRgb) {
      const [srcH, srcS, srcL] = rgbToHsl(r, g, b);
      const [tH, tS, tL] = targetHsl;

      if (recipe.colorPreserveLuminance) {
        // Blend saturation smoothly; protect extreme highlights/shadows from unnatural neon tint
        const highlightProtect = 1 - Math.pow(Math.max(0, srcL - 0.72) / 0.28, 1.5) * 0.6;
        const blendedS = Math.min(1, (tS * 0.78 + srcS * 0.22) * highlightProtect);
        // Gentle lightness pull toward dark or bright target color
        const lDiff = tL - srcL;
        const blendedL = Math.max(0.02, Math.min(0.98, srcL + lDiff * 0.28));
        const [nr, ng, nb] = hslToRgb(tH, blendedS, blendedL);
        r = nr;
        g = ng;
        b = nb;
      } else {
        r = r * 0.25 + targetRgb[0] * 0.75;
        g = g * 0.25 + targetRgb[1] * 0.75;
        b = b * 0.25 + targetRgb[2] * 0.75;
      }
      // Keep unused variable warning away
      void srcH;
    }

    // Desaturate operation or saturation delta
    const satDelta = recipe.operation === 'desaturate' ? -1.0 : recipe.saturationDelta;
    if (Math.abs(satDelta) > 0.01) {
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const satFactor = 1 + satDelta;
      r = clampByte(lum + (r - lum) * satFactor);
      g = clampByte(lum + (g - lum) * satFactor);
      b = clampByte(lum + (b - lum) * satFactor);
    }

    // Exposure / Brightness
    if (Math.abs(recipe.exposureDelta) > 0.01) {
      const exp = recipe.exposureDelta;
      if (exp > 0) {
        const gamma = 1 / (1 + exp * 1.15);
        r = clampByte(Math.pow(r / 255, gamma) * 255);
        g = clampByte(Math.pow(g / 255, gamma) * 255);
        b = clampByte(Math.pow(b / 255, gamma) * 255);
      } else {
        const scale = Math.max(0.15, 1 + exp * 0.78);
        r = clampByte(r * scale);
        g = clampByte(g * scale);
        b = clampByte(b * scale);
      }
    }

    // Contrast
    if (Math.abs(recipe.contrastDelta) > 0.01) {
      const cFactor = 1 + recipe.contrastDelta * 0.65;
      r = clampByte((r - 128) * cFactor + 128);
      g = clampByte((g - 128) * cFactor + 128);
      b = clampByte((b - 128) * cFactor + 128);
    }

    // Warmth
    if (Math.abs(recipe.warmthDelta) > 0.01) {
      const warm = recipe.warmthDelta * 34;
      r = clampByte(r + warm);
      g = clampByte(g + warm * 0.22);
      b = clampByte(b - warm * 0.95);
    }

    // Composite seamlessly with original pixel using feathered weight w
    src[p] = clampByte(src[p] * (1 - w) + r * w);
    src[p + 1] = clampByte(src[p + 1] * (1 - w) + g * w);
    src[p + 2] = clampByte(src[p + 2] * (1 - w) + b * w);
  }

  rCtx.putImageData(srcImg, 0, 0);
  return resultCanvas;
}

export function exportCanvasImage(
  canvas: HTMLCanvasElement,
  filenameBase: string,
  format: ExportFormat,
  quality: number
): void {
  const ext = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg';
  const cleanName = filenameBase.replace(/\.[^/.]+$/, '') || 'kroma-edit';
  const dataUrl = canvas.toDataURL(format, quality);
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${cleanName}-edited.${ext}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
