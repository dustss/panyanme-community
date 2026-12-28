"use strict";
var ClimbHolds = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var rocksamHighlightComposite_exports = {};
  __export(rocksamHighlightComposite_exports, {
    compositeDecodedMaskToBlob: () => compositeDecodedMaskToBlob,
    compositeDecodedMaskToObjectUrl: () => compositeDecodedMaskToObjectUrl,
    compositeRleHighlightToObjectUrl: () => compositeRleHighlightToObjectUrl,
    computeSelectionCropRect: () => computeSelectionCropRect,
    cropImageByMaskRectToBlob: () => cropImageByMaskRectToBlob,
    decodeRocksamRle: () => decodeRocksamRle,
    loadAnonymousImageCached: () => loadAnonymousImageCached,
    maskArea: () => maskArea,
    maskContainsPoint: () => maskContainsPoint,
    newPixelsAgainst: () => newPixelsAgainst,
    unionMasks: () => unionMasks,
    wallImageToGrayPreviewObjectUrl: () => wallImageToGrayPreviewObjectUrl
  });
  function computeSelectionCropRect(decoded, paddingPx = 96) {
    const [bx, by, bw, bh] = decoded.bbox;
    const pad = Math.max(0, Math.round(paddingPx));
    const x1 = Math.max(0, Math.floor(bx - pad));
    const y1 = Math.max(0, Math.floor(by - pad));
    const x2 = Math.min(decoded.width, Math.ceil(bx + bw + pad));
    const y2 = Math.min(decoded.height, Math.ceil(by + bh + pad));
    return {
      x: x1,
      y: y1,
      width: Math.max(1, x2 - x1),
      height: Math.max(1, y2 - y1)
    };
  }
  function decodeRocksamRle(rle) {
    if (!rle || !rle.bbox || !Array.isArray(rle.counts)) return null;
    const width = Number(rle.width) || 0;
    const height = Number(rle.height) || 0;
    const [x0, y0, bw, bh] = rle.bbox.map((v) => Number(v) || 0);
    if (width <= 0 || height <= 0 || bw <= 0 || bh <= 0) return null;
    const mask = new Uint8Array(width * height);
    let bit = 0;
    let cropIndex = 0;
    for (const rawRun of rle.counts) {
      const run = Number(rawRun) || 0;
      if (bit) {
        for (let j = 0; j < run; j++) {
          const p = cropIndex + j;
          const x = x0 + p % bw;
          const y = y0 + Math.floor(p / bw);
          if (x >= 0 && y >= 0 && x < width && y < height) {
            mask[y * width + x] = 1;
          }
        }
      }
      cropIndex += run;
      bit = bit ? 0 : 1;
    }
    return { mask, width, height, bbox: [x0, y0, bw, bh] };
  }
  function decodeCroppedRle(rle) {
    return decodeRocksamRle(rle);
  }
  function unionMasks(masks) {
    if (masks.length === 0) return null;
    const w = masks.reduce((a, m) => Math.max(a, m.width), 0);
    const h = masks.reduce((a, m) => Math.max(a, m.height), 0);
    if (w <= 0 || h <= 0) return null;
    const out = new Uint8Array(w * h);
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;
    let hasAny = false;
    for (const m of masks) {
      if (m.width !== w || m.height !== h) {
        for (let y = 0; y < m.height; y++) {
          for (let x = 0; x < m.width; x++) {
            if (m.mask[y * m.width + x]) {
              out[y * w + x] = 1;
              if (x < minX) minX = x;
              if (y < minY) minY = y;
              if (x > maxX) maxX = x;
              if (y > maxY) maxY = y;
              hasAny = true;
            }
          }
        }
      } else {
        for (let i = 0; i < out.length; i++) {
          if (m.mask[i]) {
            out[i] = 1;
            const x = i % w;
            const y = (i - x) / w;
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
            hasAny = true;
          }
        }
      }
    }
    if (!hasAny) return null;
    return { mask: out, width: w, height: h, bbox: [minX, minY, maxX - minX + 1, maxY - minY + 1] };
  }
  function maskArea(m) {
    let n = 0;
    for (let i = 0; i < m.mask.length; i++) if (m.mask[i]) n++;
    return n;
  }
  function newPixelsAgainst(newM, existing) {
    if (!existing) return maskArea(newM);
    const w = Math.min(newM.width, existing.width);
    const h = Math.min(newM.height, existing.height);
    let added = 0;
    for (let y = 0; y < h; y++) {
      const rowN = y * newM.width;
      const rowE = y * existing.width;
      for (let x = 0; x < w; x++) {
        if (newM.mask[rowN + x] && !existing.mask[rowE + x]) added++;
      }
    }
    return added;
  }
  function maskContainsPoint(m, x, y) {
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return false;
    return !!m.mask[y * m.width + x];
  }
  function boxBlurAlpha(src, w, h, radius) {
    const total = w * h;
    let buf = new Float32Array(total);
    for (let i = 0; i < total; i++) buf[i] = src[i];
    let tmp = new Float32Array(total);
    const r = Math.max(1, radius | 0);
    const win = 2 * r + 1;
    const inv = 1 / win;
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) {
        const row = y * w;
        let sum = 0;
        for (let x = -r; x <= r; x++) {
          const cx = x < 0 ? 0 : x >= w ? w - 1 : x;
          sum += buf[row + cx];
        }
        for (let x = 0; x < w; x++) {
          tmp[row + x] = sum * inv;
          const xs = x - r >= 0 ? x - r : 0;
          const xe = x + r + 1 < w ? x + r + 1 : w - 1;
          sum -= buf[row + xs];
          sum += buf[row + xe];
        }
      }
      for (let x = 0; x < w; x++) {
        let sum = 0;
        for (let y = -r; y <= r; y++) {
          const cy = y < 0 ? 0 : y >= h ? h - 1 : y;
          sum += tmp[cy * w + x];
        }
        for (let y = 0; y < h; y++) {
          buf[y * w + x] = sum * inv;
          const ys = y - r >= 0 ? y - r : 0;
          const ye = y + r + 1 < h ? y + r + 1 : h - 1;
          sum -= tmp[ys * w + x];
          sum += tmp[ye * w + x];
        }
      }
    }
    return buf;
  }
  function dilateBinaryChebyshev1(inside, w, h) {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (!inside[i]) continue;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          const r0 = ny * w;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            out[r0 + nx] = 1;
          }
        }
      }
    }
    return out;
  }
  function dilateBinaryChebyshevR(inside, w, h, iterations) {
    const n = Math.max(0, iterations | 0);
    let cur = inside;
    for (let k = 0; k < n; k++) {
      cur = dilateBinaryChebyshev1(cur, w, h);
    }
    return cur;
  }
  function paintBlackHoldWhiteStroke(pixels, w, h, alphaComp, iterations) {
    const total = w * h;
    const inside = new Uint8Array(total);
    for (let i = 0; i < total; i++) {
      inside[i] = alphaComp[i] > 0.5 ? 1 : 0;
    }
    const dilated = dilateBinaryChebyshevR(inside, w, h, iterations);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      if (dilated[i] && !inside[i]) {
        pixels[p] = 255;
        pixels[p + 1] = 255;
        pixels[p + 2] = 255;
        pixels[p + 3] = 255;
      }
    }
  }
  function scaleCropRectToOutput(cropRect, sourceW, sourceH, outW, outH) {
    const x1 = Math.max(0, Math.min(outW - 1, Math.floor(cropRect.x / sourceW * outW)));
    const y1 = Math.max(0, Math.min(outH - 1, Math.floor(cropRect.y / sourceH * outH)));
    const x2 = Math.max(
      x1 + 1,
      Math.min(outW, Math.ceil((cropRect.x + cropRect.width) / sourceW * outW))
    );
    const y2 = Math.max(
      y1 + 1,
      Math.min(outH, Math.ceil((cropRect.y + cropRect.height) / sourceH * outH))
    );
    return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }
  function cropCanvas(source, decoded, cropRect) {
    const scaled = scaleCropRectToOutput(
      cropRect,
      decoded.width,
      decoded.height,
      source.width,
      source.height
    );
    const cropped = document.createElement("canvas");
    cropped.width = scaled.width;
    cropped.height = scaled.height;
    const ctx = cropped.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(
      source,
      scaled.x,
      scaled.y,
      scaled.width,
      scaled.height,
      0,
      0,
      scaled.width,
      scaled.height
    );
    return cropped;
  }
  function buildFeatheredAlpha(maskFlat, maskW, maskH, outW, outH, featherPx) {
    const r = Math.max(1, Math.round(featherPx));
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = maskW;
    maskCanvas.height = maskH;
    const mctx = maskCanvas.getContext("2d");
    if (!mctx) {
      return new Uint8ClampedArray(outW * outH * 4);
    }
    const maskImage = mctx.createImageData(maskW, maskH);
    const md = maskImage.data;
    for (let i = 0, p = 0; i < maskFlat.length; i++, p += 4) {
      if (maskFlat[i]) {
        md[p] = 255;
        md[p + 1] = 255;
        md[p + 2] = 255;
        md[p + 3] = 255;
      } else {
        md[p + 3] = 0;
      }
    }
    mctx.putImageData(maskImage, 0, 0);
    const featherCanvas = document.createElement("canvas");
    featherCanvas.width = outW;
    featherCanvas.height = outH;
    const fctx = featherCanvas.getContext("2d");
    if (!fctx) {
      return new Uint8ClampedArray(outW * outH * 4);
    }
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = "high";
    if (typeof fctx.filter === "string") {
      fctx.filter = `blur(${r}px)`;
      fctx.drawImage(maskCanvas, 0, 0, outW, outH);
      fctx.filter = "none";
      return fctx.getImageData(0, 0, outW, outH).data;
    }
    const blurred = boxBlurAlpha(maskFlat, maskW, maskH, r);
    const lowAlpha = mctx.createImageData(maskW, maskH);
    const ld = lowAlpha.data;
    for (let i = 0, p = 0; i < blurred.length; i++, p += 4) {
      ld[p + 3] = Math.max(0, Math.min(255, Math.round(blurred[i] * 255)));
    }
    mctx.putImageData(lowAlpha, 0, 0);
    fctx.drawImage(maskCanvas, 0, 0, outW, outH);
    return fctx.getImageData(0, 0, outW, outH).data;
  }
  function loadImageAnonymous(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.addEventListener("load", () => resolve(image));
      image.addEventListener("error", () => reject(new Error("\u56FE\u7247\u52A0\u8F7D\u5931\u8D25")));
      image.src = src;
    });
  }
  const __sourceCache = /* @__PURE__ */ new Map();
  function loadAnonymousImageCached(src) {
    let p = __sourceCache.get(src);
    if (!p) {
      p = loadImageAnonymous(src).catch((e) => {
        __sourceCache.delete(src);
        throw e;
      });
      __sourceCache.set(src, p);
    }
    return p;
  }
  async function cropImageByMaskRectToBlob(wallImageSrc, decoded, cropRect, signal) {
    signal?.throwIfAborted();
    const source = await loadAnonymousImageCached(wallImageSrc);
    if (!source.naturalWidth || !source.naturalHeight) return null;
    signal?.throwIfAborted();
    const scaled = scaleCropRectToOutput(
      cropRect,
      decoded.width,
      decoded.height,
      source.naturalWidth,
      source.naturalHeight
    );
    const canvas = document.createElement("canvas");
    canvas.width = scaled.width;
    canvas.height = scaled.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      source,
      scaled.x,
      scaled.y,
      scaled.width,
      scaled.height,
      0,
      0,
      scaled.width,
      scaled.height
    );
    signal?.throwIfAborted();
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/webp", 0.92);
    });
  }
  function compositeDecodedToCanvas(source, decoded, opts) {
    const outW = source.naturalWidth;
    const outH = source.naturalHeight;
    if (outW < 1 || outH < 1) return null;
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, outW, outH);
    const frame = ctx.getImageData(0, 0, outW, outH);
    const pixels = frame.data;
    const original = new Uint8ClampedArray(pixels);
    const darken = 0.55;
    const featherPx = Math.max(1, Math.round(Math.max(outW, outH) / 720));
    const featheredAlpha = buildFeatheredAlpha(
      decoded.mask,
      decoded.width,
      decoded.height,
      outW,
      outH,
      featherPx
    );
    const SMOOTH_LO = 0.3;
    const SMOOTH_HI = 0.7;
    const SMOOTH_INV = 1 / (SMOOTH_HI - SMOOTH_LO);
    const needBlackStroke = opts?.holdsColor === "black";
    const alphaComp = needBlackStroke ? new Float32Array(outW * outH) : null;
    for (let i = 0, p = 0; i < outW * outH; i++, p += 4) {
      const aRaw = featheredAlpha[p + 3] / 255;
      let a;
      if (aRaw <= SMOOTH_LO) {
        a = 0;
      } else if (aRaw >= SMOOTH_HI) {
        a = 1;
      } else {
        const t = (aRaw - SMOOTH_LO) * SMOOTH_INV;
        a = t * t * (3 - 2 * t);
      }
      if (alphaComp) alphaComp[i] = a;
      if (a >= 0.998) {
        pixels[p] = original[p];
        pixels[p + 1] = original[p + 1];
        pixels[p + 2] = original[p + 2];
        pixels[p + 3] = 255;
        continue;
      }
      if (a <= 2e-3) {
        const luma2 = 0.2989 * original[p] + 0.587 * original[p + 1] + 0.114 * original[p + 2];
        const bgVal2 = luma2 * (1 - darken);
        pixels[p] = bgVal2;
        pixels[p + 1] = bgVal2;
        pixels[p + 2] = bgVal2;
        pixels[p + 3] = 255;
        continue;
      }
      const luma = 0.2989 * original[p] + 0.587 * original[p + 1] + 0.114 * original[p + 2];
      const bgVal = luma * (1 - darken);
      pixels[p] = a * original[p] + (1 - a) * bgVal;
      pixels[p + 1] = a * original[p + 1] + (1 - a) * bgVal;
      pixels[p + 2] = a * original[p + 2] + (1 - a) * bgVal;
      pixels[p + 3] = 255;
    }
    if (needBlackStroke && alphaComp) {
      const long = Math.max(outW, outH);
      const strokeIt = Math.max(2, Math.min(4, Math.round(long / 480)));
      paintBlackHoldWhiteStroke(pixels, outW, outH, alphaComp, strokeIt);
    }
    ctx.putImageData(frame, 0, 0);
    return opts?.cropRect ? cropCanvas(canvas, decoded, opts.cropRect) : canvas;
  }
  async function wallImageToGrayPreviewObjectUrl(wallImageSrc, signal) {
    signal?.throwIfAborted();
    let source;
    try {
      source = await loadAnonymousImageCached(wallImageSrc);
    } catch {
      return null;
    }
    if (!source.naturalWidth) return null;
    signal?.throwIfAborted();
    const w = source.naturalWidth;
    const h = source.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, w, h);
    const frame = ctx.getImageData(0, 0, w, h);
    const pixels = frame.data;
    const darken = 0.55;
    for (let i = 0, p = 0; i < w * h; i++, p += 4) {
      const luma = 0.2989 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
      const bgVal = luma * (1 - darken);
      pixels[p] = bgVal;
      pixels[p + 1] = bgVal;
      pixels[p + 2] = bgVal;
      pixels[p + 3] = 255;
    }
    ctx.putImageData(frame, 0, 0);
    signal?.throwIfAborted();
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve(URL.createObjectURL(blob));
      }, "image/png");
    });
  }
  async function compositeDecodedMaskToObjectUrl(wallImageSrc, decoded, signal, opts) {
    if (!decoded) return null;
    signal?.throwIfAborted();
    let source;
    try {
      source = await loadAnonymousImageCached(wallImageSrc);
    } catch {
      return null;
    }
    if (!source.naturalWidth) return null;
    signal?.throwIfAborted();
    const canvas = compositeDecodedToCanvas(source, decoded, opts);
    if (!canvas) return null;
    signal?.throwIfAborted();
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve(URL.createObjectURL(blob));
      }, "image/png");
    });
  }
  async function compositeDecodedMaskToBlob(wallImageSrc, decoded, signal, opts) {
    if (!decoded) return null;
    signal?.throwIfAborted();
    const source = await loadAnonymousImageCached(wallImageSrc);
    if (!source.naturalWidth) return null;
    signal?.throwIfAborted();
    const canvas = compositeDecodedToCanvas(source, decoded, opts);
    if (!canvas) return null;
    signal?.throwIfAborted();
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), "image/webp", 0.92);
    });
  }
  async function compositeRleHighlightToObjectUrl(wallImageSrc, rle, signal, opts) {
    const decoded = decodeCroppedRle(rle ?? null);
    return compositeDecodedMaskToObjectUrl(wallImageSrc, decoded, signal, opts);
  }
  return __toCommonJS(rocksamHighlightComposite_exports);
})();
