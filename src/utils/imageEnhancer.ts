export interface NormalizedCropRect {
  x: number; // 0..1 from left
  y: number; // 0..1 from top
  w: number; // 0.1..1
  h: number; // 0.1..1
}

export const DEFAULT_RX_FOCUS_CROP: NormalizedCropRect = {
  x: 0.08,
  y: 0.24,
  w: 0.84,
  h: 0.44,
};

export const FULL_RX_CROP: NormalizedCropRect = {
  x: 0,
  y: 0,
  w: 1,
  h: 1,
};

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذر تحميل الصورة للمعالجة.'));
    img.src = src;
  });
}

/**
 * Applies gentle adaptive contrast stretching and a lightweight 3x3 unsharp sharpen pass
 * to make handwritten doctor ink stand out against paper backgrounds.
 */
function enhanceHandwritingContrast(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const src = imageData.data;
  const len = src.length;

  // Compute approximate 2nd and 98th luminance percentiles via histogram (fast & memory-safe)
  const hist = new Uint32Array(256);
  let totalPixels = 0;
  for (let i = 0; i < len; i += 4) {
    const lum = Math.round(0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]);
    hist[lum]++;
    totalPixels++;
  }

  let lowCutoff = 0;
  let highCutoff = 255;
  let acc = 0;
  const lowTarget = Math.floor(totalPixels * 0.02);
  const highTarget = Math.floor(totalPixels * 0.96);

  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= lowTarget) {
      lowCutoff = v;
      break;
    }
  }
  acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= highTarget) {
      highCutoff = v;
      break;
    }
  }

  const span = Math.max(40, highCutoff - lowCutoff);
  const contrastFactor = 1.24;
  const contrasted = new Uint8ClampedArray(len);

  for (let i = 0; i < len; i += 4) {
    for (let c = 0; c < 3; c++) {
      // Auto-level stretch + gentle S-like midpoint contrast
      const leveled = ((src[i + c] - lowCutoff) / span) * 255;
      const boosted = (leveled - 128) * contrastFactor + 132;
      contrasted[i + c] = Math.max(0, Math.min(255, Math.round(boosted)));
    }
    contrasted[i + 3] = src[i + 3];
  }

  // 3x3 Unsharp/Sharpen pass (only on RGB channels, skipping border 1px)
  const out = imageData.data;
  out.set(contrasted);
  const rowStride = width * 4;
  const centerWeight = 1.85;
  const neighborWeight = -0.2125;

  for (let y = 1; y < height - 1; y++) {
    const rowOffset = y * rowStride;
    for (let x = 1; x < width - 1; x++) {
      const idx = rowOffset + x * 4;
      for (let c = 0; c < 3; c++) {
        const val =
          contrasted[idx + c] * centerWeight +
          (contrasted[idx - 4 + c] +
            contrasted[idx + 4 + c] +
            contrasted[idx - rowStride + c] +
            contrasted[idx + rowStride + c]) *
            neighborWeight;
        out[idx + c] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

/**
 * Crops the selected focus zone of a prescription photo and optionally applies
 * automatic contrast & sharpness enhancement for handwritten ink clarity.
 */
export async function cropAndEnhancePrescriptionImage(
  sourceDataUrl: string,
  cropRect: NormalizedCropRect,
  enhanceContrast: boolean
): Promise<{ dataUrl: string; mimeType: string }> {
  const img = await loadHtmlImage(sourceDataUrl);
  const natW = img.naturalWidth || img.width || 1200;
  const natH = img.naturalHeight || img.height || 1600;

  const safeX = Math.max(0, Math.min(0.9, cropRect.x));
  const safeY = Math.max(0, Math.min(0.9, cropRect.y));
  const safeW = Math.max(0.1, Math.min(1 - safeX, cropRect.w));
  const safeH = Math.max(0.1, Math.min(1 - safeY, cropRect.h));

  const sx = Math.round(safeX * natW);
  const sy = Math.round(safeY * natH);
  const sw = Math.max(40, Math.round(safeW * natW));
  const sh = Math.max(40, Math.round(safeH * natH));

  // Upscale smaller cropped regions slightly so Vision OCR sees crisp stroke edges, capped at 1500px
  const maxSrcDim = Math.max(sw, sh);
  const targetScale = maxSrcDim < 960 ? Math.min(2.2, 1100 / maxSrcDim) : Math.min(1, 1500 / maxSrcDim);
  const outW = Math.max(60, Math.round(sw * targetScale));
  const outH = Math.max(60, Math.round(sh * targetScale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: sourceDataUrl, mimeType: 'image/jpeg' };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  if (enhanceContrast) {
    try {
      enhanceHandwritingContrast(ctx, outW, outH);
    } catch {
      // Fallback cleanly to un-enhanced crop if image memory constrained
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.92),
    mimeType: 'image/jpeg',
  };
}

/**
 * Captures a frame from a live video stream, applying digital center-crop if cssZoom > 1.
 */
export function captureZoomedVideoFrame(video: HTMLVideoElement, cssZoom = 1): string | null {
  const vw = video.videoWidth || 1080;
  const vh = video.videoHeight || 1440;
  if (!vw || !vh) return null;

  const zoom = Math.max(1, Math.min(3, cssZoom));
  const sw = Math.round(vw / zoom);
  const sh = Math.round(vh / zoom);
  const sx = Math.round((vw - sw) / 2);
  const sy = Math.round((vh - sh) / 2);

  const scale = Math.min(1.5, 1440 / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL('image/jpeg', 0.92);
}
