// What the Crazy Taxi mods' course tools share (tools/course_kit.py): a model's vertices, strips and VQ textures, and the
// collision's surfaces and walls. No page code.
import { Out, bits, psum, hypot, max, round, pairwise, cmpTuple } from "./py.js";
import { resize, rgb, channel, composite } from "./pillow.js";

export const LOAD = 0x0CB40000, PCW = 0x800000AC, TSP = 0x2008245B, TREE_PCW = 0x820000AC, TREE_TSP = 0x9401A440, FIRST_TEX = 1975;

export const vertex = (out, x, y, z, nx, ny, nz, u, v) => out.u32(bits(x) | 1).f32(y, z, nx, ny, nz, u).u32(bits(v) | 1);

// greedy strips over vertices given as flat tuples (compared as Python compares them)
export function stripify(tris) {
  const id = (v) => v.join(","), edge = new Map();
  const ek = (a, b) => (cmpTuple(a, b) <= 0 ? id(a) + "|" + id(b) : id(b) + "|" + id(a));
  tris.forEach((t, n) => {
    for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
      const k = ek(a, b);
      if (!edge.has(k)) edge.set(k, []);
      edge.get(k).push(n);
    }
  });
  const done = new Array(tris.length).fill(false), out = [];
  for (let n = 0; n < tris.length; n++) {
    if (done[n]) continue;
    let best = null;
    for (let r = 0; r < 3; r++) {
      const t = tris[n], st = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], seen = new Set([n]);
      for (;;) {
        const a = st[st.length - 2], b = st[st.length - 1];
        const nxt = (edge.get(ek(a, b)) ?? []).find((m) => !seen.has(m) && !done[m]);
        if (nxt === undefined) break;
        seen.add(nxt);
        st.push(tris[nxt].filter((v) => id(v) !== id(a) && id(v) !== id(b))[0]);
      }
      if (best === null || st.length > best[0].length) best = [st, seen];
    }
    for (const m of best[1]) done[m] = true;
    out.push(best[0]);
  }
  return out;
}

export function twiddle(x, y, nbits) {
  let i = 0;
  for (let k = 0; k < nbits; k++) i |= (((x >> k) & 1) << (2 * k + 1)) | (((y >> k) & 1) << (2 * k));
  return i;
}

// each point's nearest entry: |c|^2 (numpy's pairwise sum) - 2 p.c (summed first to last), the first of equals
function nearest(points, cents) {
  const c2 = cents.map((c) => pairwise(c.map((x) => x * x)));
  return points.map((p) => {
    let bk = 0, bd = Infinity;
    cents.forEach((c, k) => {
      let d = p[0] * c[0];
      for (let t = 1; t < c.length; t++) d = d + p[t] * c[t];
      const s = c2[k] - 2.0 * d;
      if (s < bd) { bd = s; bk = k; }
    });
    return bk;
  });
}

// the picture's colour and alpha at size, four bits each: its see-through texels given the opaque ones' mean colour first
function withAlpha(img, size) {
  const al = channel(img, 3), col = rgb(img), n = img.w * img.h, wt = new Float64Array(n), s = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    wt[i] = al.px[i] / 255.0;
    for (let c = 0; c < 3; c++) s[c] += col.px[3 * i + c] * wt[i];
  }
  const div = Math.max(pairwise(wt), 1.0), fill = s.map((x) => round(x / div));
  const fpx = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) fpx.set(fill, 3 * i);
  const mixed = composite(col, { ...col, px: fpx }, al);
  return [resize(mixed, size).px.map((x) => x >> 4), resize(al, size).px.map((x) => x >> 4)];
}

// texels (a, r, g, b), four bits each, row by row
function texels(img, size, alpha) {
  let a, al;
  if (alpha) [a, al] = withAlpha(img, size);
  else { a = resize(rgb(img), size).px.map((x) => x >> 4); al = new Uint8Array(size * size).fill(15); }
  return Array.from({ length: size * size }, (_, i) => [al[i], a[3 * i], a[3 * i + 1], a[3 * i + 2]]);
}
const QUAD = [[0, 0], [1, 0], [0, 1], [1, 1]];          // tl, bl, tr, br as (dy, dx)

// a picture as the Dreamcast's VQ ARGB4444 at size x size: a 256-entry codebook of 2 x 2 blocks, then a byte a block, twiddled
export function vqImage(img, size, alpha = false) {
  const tx = texels(img, size, alpha), half = size / 2, blocks = [];
  for (let by = 0; by < half; by++) for (let bx = 0; bx < half; bx++) blocks.push(QUAD.flatMap(([dy, dx]) => tx[(2 * by + dy) * size + 2 * bx + dx]));
  const at = new Map();
  for (const b of blocks) if (!at.has(b.join())) at.set(b.join(), b);
  const uniq = [...at.values()].sort(cmpTuple), index = new Map(uniq.map((b, i) => [b.join(), i]));
  const inverse = blocks.map((b) => index.get(b.join())), counts = new Array(uniq.length).fill(0);
  for (const i of inverse) counts[i]++;
  let book;
  if (uniq.length <= 256) book = uniq.map((b) => b.slice());
  else {
    const order = counts.map((c, i) => [c, i]).sort((p, q) => q[0] - p[0] || p[1] - q[1]).map(([, i]) => i);
    const cents = Array.from({ length: 256 }, (_, k) => uniq[order[Math.floor((k * order.length) / 256)]].slice());
    for (let it = 0; it < 8; it++) {
      const best = nearest(uniq, cents);
      for (let k = 0; k < 256; k++) {
        let w = 0;
        const acc = new Array(16).fill(0);
        uniq.forEach((u, i) => { if (best[i] === k) { w += counts[i]; for (let t = 0; t < 16; t++) acc[t] += u[t] * counts[i]; } });
        if (w) cents[k] = acc.map((x) => x / w);
      }
    }
    book = cents;
  }
  book = book.map((c) => c.map((x) => Math.min(15, Math.max(0, round(x)))));
  const out = new Uint8Array(2048 + half * half), view = new DataView(out.buffer);
  book.forEach((b, k) => { for (let t = 0; t < 4; t++) view.setUint16(k * 8 + 2 * t, (b[4 * t] << 12) | (b[4 * t + 1] << 8) | (b[4 * t + 2] << 4) | b[4 * t + 3], true); });
  const near = nearest(uniq, book), nb = Math.log2(half);
  for (let n = 0; n < half * half; n++) out[2048 + twiddle(n % half, Math.floor(n / half), nb)] = near[inverse[n]];
  return out;
}

// vqImage with its mipmaps (table type 4): the codebook, the 1 x 1 level's byte, the levels from 2 x 2 up, then the picture's own
export function vqImageMip(img, size, alpha = false) {
  const data = vqImage(img, size, alpha), view = new DataView(data.buffer);
  const book = Array.from({ length: 256 }, (_, k) => [0, 1, 2, 3].flatMap((t) => [12, 8, 4, 0].map((sh) => (view.getUint16(k * 8 + 2 * t, true) >> sh) & 15)));
  const tx = texels(img, size, alpha), parts = [data.subarray(0, 2048)];
  for (let s = 1; s < size; s *= 2) {
    const f = size / s, level = [];
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const sum = [0, 0, 0, 0];
      for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) tx[(y * f + j) * size + x * f + i].forEach((v, c) => { sum[c] += v; });
      level.push(sum.map((v) => v / (f * f)));
    }
    if (s === 1) parts.push(Uint8Array.of(nearest([[...level[0], ...level[0], ...level[0], ...level[0]]], book)[0]));
    else {
      const half = s / 2, blocks = [];
      for (let by = 0; by < half; by++) for (let bx = 0; bx < half; bx++) blocks.push(QUAD.flatMap(([dy, dx]) => level[(2 * by + dy) * s + 2 * bx + dx]));
      const near = nearest(blocks, book), idx = new Uint8Array(half * half), nb = Math.log2(half);
      for (let n = 0; n < half * half; n++) idx[twiddle(n % half, Math.floor(n / half), nb)] = near[n];
      parts.push(idx);
    }
  }
  parts.push(data.subarray(2048));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const f32 = (x) => Math.fround(x);
function groundTest(s, x, z) {      // GetCollision2DHeight's tests on the record's own (single precision) corners
  const dx = [s[5] - x, s[8] - x, s[11] - x, s[14] - x], dz = [s[7] - z, s[10] - z, s[13] - z, s[16] - z];
  return dx[0] * dz[1] - dz[0] * dx[1] >= 0 && dx[1] * dz[2] - dz[1] * dx[2] >= 0
    && dz[3] * dx[2] - dx[3] * dz[2] >= 0 && dz[0] * dx[3] - dx[0] * dz[3] >= 0;
}

// a triangle's 76-byte surface record, wound so the game's ground test passes inside it
export function surface(tri, kind = 0) {
  const [a, b, c] = tri, u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]);
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[1] < 0) n = n.map((t) => -t);
  const sq = n.map((t) => t * t);                       // sum() of numpy floats (a grid's points: np) adds plainly
  const length = Math.sqrt(tri.some((p) => p.np) ? sq[0] + sq[1] + sq[2] : psum(sq));
  n = n.map((t) => t / length);
  const d = -(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]);
  for (const corners of [[a, b, c, c], [a, c, b, b]]) {
    const radius = max(corners.map((p) => hypot(p[0] - a[0], p[2] - a[2]))) + 1.0;
    const floats = [n[0], n[1], n[2], d, radius, ...corners.flat()].map(f32);
    if (groundTest(floats, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)) return new Out().f32(...floats).i32(kind, 4).done();
  }
  throw new Error("a triangle fails the game's own ground test");
}

// the walls and poles from at0, their cells, the wall grid pointed at them; the bytes used
export function putWalls(b, view, w, walls, wa, at0, poles = []) {
  const [wx, wz, , , wcols, wrows, , size] = w;
  let at = at0;
  const ptr = [], pptr = [];
  for (const [floats] of walls) {
    floats.forEach((x, i) => view.setFloat32(at + 4 * i, x, true));
    ptr.push(LOAD + at);
    at += 32;
  }
  for (const [x, z, r, top, bottom] of poles) {
    view.setUint32(at, 0, true); view.setUint32(at + 4, 0, true);
    [x, z, r, top, bottom].forEach((v, i) => view.setFloat32(at + 8 + 4 * i, v, true));
    view.setUint32(at + 28, 0, true);
    pptr.push(LOAD + at);
    at += 32;
  }
  const cells = new Map();
  const cell = (cx, cz) => {
    const k = cx + "," + cz;
    if (!cells.has(k)) cells.set(k, [cx, cz, [], []]);
    return cells.get(k);
  };
  const inGrid = (cx, cz) => wx <= cx && cx < wx + wcols && wz <= cz && cz < wz + wrows;
  walls.forEach(([, [ax, az, bx, bz]], k) => {
    for (let cz = Math.floor(Math.min(az, bz) / size) - 1; cz < Math.floor(Math.max(az, bz) / size) + 2; cz++)
      for (let cx = Math.floor(Math.min(ax, bx) / size) - 1; cx < Math.floor(Math.max(ax, bx) / size) + 2; cx++)
        if (inGrid(cx, cz)) cell(cx, cz)[2].push(k);
  });
  poles.forEach(([x, z, r], k) => {
    for (let cz = Math.floor((z - r) / size); cz < Math.floor((z + r) / size) + 1; cz++)
      for (let cx = Math.floor((x - r) / size); cx < Math.floor((x + r) / size) + 1; cx++)
        if (inGrid(cx, cz)) cell(cx, cz)[3].push(k);
  });
  for (const [cx, cz, ks, ps] of [...cells.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    view.setUint16(at, ks.length, true);
    view.setUint16(at + 2, ps.length, true);
    ks.forEach((k, n) => view.setUint32(at + 4 + 4 * n, ptr[k], true));
    ps.forEach((k, n) => view.setUint32(at + 4 + 4 * (ks.length + n), pptr[k], true));
    view.setUint32(wa + 4 * ((cz - wz) * wcols + (cx - wx)), LOAD + at, true);
    at += 4 + 4 * (ks.length + ps.length);
  }
  return at - at0;
}
