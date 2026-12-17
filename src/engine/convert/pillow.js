// The Pillow steps the mods' tools take on pictures, done as Pillow 12.2 does them: LANCZOS resize (fixed-point coefficients,
// horizontal pass then vertical; RGBA premultiplied for it), composite with an L mask. A picture is {w, h, ch, px}. No page code.
const PRECISION_BITS = 32 - 8 - 2;
const sinc = (x) => (x === 0.0 ? 1.0 : Math.sin(x * Math.PI) / (x * Math.PI));
const lanczos = (x) => (-3.0 <= x && x < 3.0 ? sinc(x) * sinc(x / 3) : 0.0);
function coeffs(inSize, outSize) {
  const scale = inSize / outSize, filterscale = scale < 1.0 ? 1.0 : scale, support = 3.0 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1, bounds = [], kk = [];
  for (let xx = 0; xx < outSize; xx++) {
    const center = 0 + (xx + 0.5) * scale, ss = 1.0 / filterscale;
    let ww = 0.0;
    const xmin = Math.max(0, Math.trunc(center - support + 0.5));
    const xmax = Math.min(inSize, Math.trunc(center + support + 0.5)) - xmin;
    const k = new Array(ksize).fill(0);
    for (let x = 0; x < xmax; x++) { const w = lanczos((x + xmin - center + 0.5) * ss); k[x] = w; ww += w; }
    for (let x = 0; x < xmax; x++) if (ww !== 0.0) k[x] /= ww;
    kk.push(k.map((v) => (v < 0 ? Math.trunc(-0.5 + v * (1 << PRECISION_BITS)) : Math.trunc(0.5 + v * (1 << PRECISION_BITS)))));
    bounds.push([xmin, xmax]);
  }
  return [bounds, kk];
}
const clip8 = (ss) => Math.min(255, Math.max(0, ss >> PRECISION_BITS));

function resample({ w, h, ch, px }, W, H) {
  let cur = px, cw = w;
  const [bv, kv] = coeffs(h, H);
  const first = bv[0][0], last = bv[H - 1][0] + bv[H - 1][1];
  let offset = 0;
  if (w !== W) {
    const [bh, kh] = coeffs(w, W), rows = h !== H ? last - first : h, y0 = h !== H ? first : 0;
    const out = new Uint8Array(W * rows * ch);
    for (let yy = 0; yy < rows; yy++) for (let xx = 0; xx < W; xx++) {
      const [xmin, xmax] = bh[xx], k = kh[xx];
      for (let c = 0; c < ch; c++) {
        let ss = 1 << (PRECISION_BITS - 1);
        for (let x = 0; x < xmax; x++) ss += px[((yy + y0) * w + x + xmin) * ch + c] * k[x];
        out[(yy * W + xx) * ch + c] = clip8(ss);
      }
    }
    cur = out; cw = W; offset = y0;
  }
  if (h === H) return { w: W, h: H, ch, px: cur };
  const out = new Uint8Array(W * H * ch);
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
    const ymin = bv[yy][0] - offset, ymax = bv[yy][1], k = kv[yy];
    for (let c = 0; c < ch; c++) {
      let ss = 1 << (PRECISION_BITS - 1);
      for (let y = 0; y < ymax; y++) ss += cur[((y + ymin) * cw + xx) * ch + c] * k[y];
      out[(yy * W + xx) * ch + c] = clip8(ss);
    }
  }
  return { w: W, h: H, ch, px: out };
}

const div255 = (a) => { const t = a + 128; return ((t >> 8) + t) >> 8; };

// img.resize((W, H), LANCZOS): a copy at its own size; RGBA through RGBa (premultiplied) and back
export function resize(img, W, H = W) {
  if (img.w === W && img.h === H) return { ...img, px: img.px.slice() };
  if (img.ch !== 4) return resample(img, W, H);
  const pre = img.px.slice();
  for (let i = 0; i < pre.length; i += 4) for (let c = 0; c < 3; c++) pre[i + c] = div255(pre[i + c] * pre[i + 3]);
  const r = resample({ ...img, px: pre }, W, H), px = r.px;
  for (let i = 0; i < px.length; i += 4) {
    const a = px[i + 3];
    if (a !== 255 && a !== 0) for (let c = 0; c < 3; c++) px[i + c] = Math.min(255, Math.floor((255 * px[i + c]) / a));
  }
  return r;
}

// a channel of a picture as an L picture; an RGBA picture as RGB (its alpha dropped)
export function channel(img, c) {
  const px = new Uint8Array(img.w * img.h);
  for (let i = 0; i < px.length; i++) px[i] = img.px[i * img.ch + c];
  return { w: img.w, h: img.h, ch: 1, px };
}
export function rgb(img) {
  if (img.ch === 3) return img;
  const px = new Uint8Array(img.w * img.h * 3);
  for (let i = 0; i < img.w * img.h; i++) for (let c = 0; c < 3; c++) px[3 * i + c] = img.px[img.ch * i + c];
  return { w: img.w, h: img.h, ch: 3, px };
}

// PIL.Image.composite(a, b, mask): a where the mask is 255, b where it is 0, blended between
export function composite(a, b, mask) {
  const px = new Uint8Array(a.px.length);
  for (let i = 0; i < mask.px.length; i++) {
    const m = mask.px[i];
    for (let c = 0; c < a.ch; c++) px[i * a.ch + c] = div255(b.px[i * a.ch + c] * (255 - m) + a.px[i * a.ch + c] * m);
  }
  return { ...a, px };
}
