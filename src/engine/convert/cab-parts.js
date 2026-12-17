// A cab driver as Crazy Taxi's rigid parts (snake-way/tools/cab_parts.py and dc_tex.py): each part's model, the joint band,
// the RCKT driver file and its textures. No page code.
import { Out, bits, psum, round, max } from "./py.js";

export const FIRST_TEX = 1975, MAX_BIG = 64, MAX_TEX = 128;
export const TARGET = { 8: 220, 1: 280, 4: 80, 3: 80, 2: 100, 7: 80, 6: 80, 5: 100, 15: 30, 11: 110, 10: 110, 9: 50, 14: 110, 13: 110, 12: 50 };

// strips from the free triangle with the fewest free neighbours, grown both ways, each step to the neighbour with the fewest
export function stripify(tris) {
  const edge = new Map(), ek = (a, b) => Math.min(a, b) + "," + Math.max(a, b);
  tris.forEach((t, n) => { for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) { const k = ek(a, b); if (!edge.has(k)) edge.set(k, []); edge.get(k).push(n); } });
  const nbr = tris.map(() => new Set());
  for (const ms of edge.values()) for (const a of ms) for (const m of ms) if (m !== a) nbr[a].add(m);
  const done = tris.map(() => false);
  const free = (m) => { let n = 0; for (const k of nbr[m]) if (!done[k]) n++; return n; };
  const least = (xs) => { let b = xs[0], bf = free(b); for (const x of xs.slice(1)) { const f = free(x); if (f < bf) { b = x; bf = f; } } return b; };
  const grow = (st, seen) => {
    for (;;) {
      const a = st[st.length - 2], b = st[st.length - 1];
      const c = (edge.get(ek(a, b)) ?? []).filter((m) => !seen.has(m) && !done[m]);
      if (!c.length) return;
      const m = least(c);
      seen.add(m);
      st.push(tris[m].filter((v) => v !== a && v !== b)[0]);
    }
  };
  const out = [];
  let left = tris.length;
  while (left) {
    const n = least(tris.map((_, k) => k).filter((k) => !done[k]));
    let best = null;
    for (let r = 0; r < 3; r++) {
      const t = tris[n], st = [t[r], t[(r + 1) % 3], t[(r + 2) % 3]], seen = new Set([n]);
      grow(st, seen);
      st.reverse();
      grow(st, seen);
      if (best === null || st.length > best[0].length) best = [st, seen];
    }
    for (const m of best[1]) done[m] = true;
    left -= best[1].size;
    out.push(best[0]);
  }
  return out;
}

function faceNormals(verts, tris) {
  const nrm = verts.map(() => [0.0, 0.0, 0.0]);
  for (const [a, b, c] of tris) {
    const u = [0, 1, 2].map((k) => verts[b][k] - verts[a][k]), w = [0, 1, 2].map((k) => verts[c][k] - verts[a][k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) nrm[i][k] += n[k];
  }
  return nrm.map((n) => { const l = Math.sqrt(psum(n.map((x) => x * x))) || 1.0; return n.map((x) => x / l); });
}
function sphere(pts) {
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])));
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  return [c, max(pts.map((p) => Math.sqrt(psum([0, 1, 2].map((k) => (p[k] - c[k]) * (p[k] - c[k])))))) * 1.02];
}
const groups = (tris, tags) => [...new Set(tris.map((t) => tags[t[0]]))].sort((a, b) => a - b);
const record = (out, c, r, tex, body) => out.u32(0x800000AC, 0x83000000, 0x2008245B, 0x4C000000).f32(...c, r).i32(FIRST_TEX + tex, 0)
  .f32(0.75, 1.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0).u32(body.length).bytes(body);
const vert = (body, v, n, uv) => body.u32(bits(v[0]) | 1).f32(v[1], v[2], n[0], n[1], n[2], uv[0], 1.0 + uv[1]);

// one part as Crazy Taxi's flat model: a record per texture, the strips' vertices with their normals
export function texModel(verts, uvs, tris, tags, normals = null) {
  const nrm = normals ? normals.map((n) => [...n]) : faceNormals(verts, tris), recs = new Out();
  for (const g of groups(tris, tags)) {
    const body = new Out(), pts = [];
    for (const st of stripify(tris.filter((t) => tags[t[0]] === g))) {
      body.u32(0x50, st.length);
      for (const i of st) { pts.push(verts[i]); vert(body, verts[i], nrm[i], uvs[i]); }
    }
    const [c, r] = sphere(pts);
    record(recs, c, r, g, body.done());
  }
  const [c, r] = sphere(verts);
  return new Out().u32(1, 1).f32(...c, r).bytes(recs.done()).u32(0).done();
}

// the joint band (part 24): texModel's format, then 'BAND', the count and every vertex in its bone's axes
export function bandModel(verts, uvs, tris, tags, bones, frames, normals = null) {
  const nrm = normals ? normals.map((n) => [...n]) : faceNormals(verts, tris);
  const local = (i) => {
    const [o, R] = frames.get(bones[i]), d = [0, 1, 2].map((k) => verts[i][k] - o[k]);
    return [[0, 1, 2].map((k) => psum([0, 1, 2].map((r) => R[r][k] * d[r]))), [0, 1, 2].map((k) => psum([0, 1, 2].map((r) => R[r][k] * nrm[i][r])))];
  };
  const recs = new Out(), table = new Out(), pts = [];
  let count = 0;
  for (const g of groups(tris, tags)) {
    const body = new Out();
    for (const st of stripify(tris.filter((t) => tags[t[0]] === g))) {
      body.u32(0x50, st.length);
      for (const i of st) {
        pts.push(verts[i]);
        vert(body, verts[i], nrm[i], uvs[i]);
        const [p, q] = local(i);
        table.f32(...p);
        for (const x of q) table.u8(Math.max(-127, Math.min(127, Math.trunc(round(x * 127)))) & 255);
        table.u8(bones[i]);
        count++;
      }
    }
    const c = [0, 1, 2].map((k) => psum(pts.map((p) => p[k])) / pts.length);
    record(recs, c, 30.0, g, body.done());
  }
  const c = [0, 1, 2].map((k) => psum(pts.map((p) => p[k])) / pts.length);
  return new Out().u32(1, 1).f32(...c, 30.0).bytes(recs.done()).u32(0).u32(0x444E4142, count).bytes(table.done()).done();
}

// dc_tex: a 16-colour picture box-filtered to size x size ARGB4444 (each colour weighted by its alpha)
function argb4444(pal, pix, w, h, size) {
  const out = [];
  for (let Y = 0; Y < size; Y++) {
    const y0 = Math.floor((Y * h) / size), y1 = Math.max(y0 + 1, Math.floor(((Y + 1) * h) / size)), row = [];
    for (let X = 0; X < size; X++) {
      const x0 = Math.floor((X * w) / size), x1 = Math.max(x0 + 1, Math.floor(((X + 1) * w) / size));
      let sr = 0, sg = 0, sb = 0, sa = 0, n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const [r, g, b, a0] = pal[pix[y * w + x]], a = Math.min(255, a0 * 2);
        sr += r * a; sg += g * a; sb += b * a; sa += a; n++;
      }
      const a = Math.floor(sa / n), [r, g, b] = sa ? [Math.floor(sr / sa), Math.floor(sg / sa), Math.floor(sb / sa)] : [0, 0, 0];
      row.push(((a >> 4) << 12) | ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
    out.push(row);
  }
  return out;
}
const tw = (x, y, nb) => { let i = 0; for (let k = 0; k < nb; k++) i |= (((x >> k) & 1) << (2 * k + 1)) | (((y >> k) & 1) << (2 * k)); return i; };

export function toDc(pal, pix, w, h, size) {
  const img = argb4444(pal, pix, w, h, size), out = new Uint8Array(size * size * 2), v = new DataView(out.buffer), nb = Math.log2(size);
  for (let Y = 0; Y < size; Y++) for (let X = 0; X < size; X++) v.setUint16(2 * tw(X, Y, nb), img[Y][X], true);
  return out;
}

const chans = (b) => b.flatMap((t) => [(t >> 12) & 15, (t >> 8) & 15, (t >> 4) & 15, t & 15]);
export function toDcVq(pal, pix, w, h, size) {
  const img = argb4444(pal, pix, w, h, size), half = size / 2, blocks = [];
  for (let by = 0; by < half; by++) for (let bx = 0; bx < half; bx++)
    blocks.push([bx, by, [img[2 * by][2 * bx], img[2 * by + 1][2 * bx], img[2 * by][2 * bx + 1], img[2 * by + 1][2 * bx + 1]]]);
  const count = new Map();
  for (const [, , b] of blocks) { const k = b.join(); count.set(k, [b, (count.get(k)?.[1] ?? 0) + 1]); }
  const vecs = [...count.values()];
  let book;
  if (vecs.length <= 256) book = vecs.map(([b]) => b);
  else {
    const pts = vecs.map(([b, c]) => [chans(b), c]);
    const order = pts.map((_, i) => i).sort((i, j) => pts[j][1] - pts[i][1] || i - j);
    let cents = Array.from({ length: 256 }, (_, i) => pts[order[Math.floor((i * order.length) / 256)]][0].slice());
    for (let it = 0; it < 8; it++) {
      const sums = cents.map(() => new Array(16).fill(0.0)), wts = new Array(256).fill(0);
      for (const [v, c] of pts) {
        let best = 0, bd = 1e18;
        cents.forEach((ce, k) => { const d = psum(v.map((a, j) => (a - ce[j]) * (a - ce[j]))); if (d < bd) { best = k; bd = d; } });
        wts[best] += c;
        for (let j = 0; j < 16; j++) sums[best][j] += v[j] * c;
      }
      cents = cents.map((ce, k) => (wts[k] ? sums[k].map((x) => x / wts[k]) : ce));
    }
    book = cents.map((ce) => {
      const q = ce.map((x) => Math.min(15, Math.max(0, round(x))));
      return [0, 1, 2, 3].map((t) => (q[4 * t] << 12) | (q[4 * t + 1] << 8) | (q[4 * t + 2] << 4) | q[4 * t + 3]);
    });
  }
  const bookC = book.map(chans);
  const nearest = (b) => {
    const v = chans(b);
    let best = 0, bd = 1e18;
    for (let k = 0; k < bookC.length; k++) {
      let d = 0;
      for (let j = 0; j < 16; j++) d += (v[j] - bookC[k][j]) ** 2;
      if (d < bd) { best = k; bd = d; if (d === 0) break; }
    }
    return best;
  };
  const out = new Uint8Array(2048 + half * half), view = new DataView(out.buffer), cache = new Map(), nb = Math.log2(half);
  book.forEach((e, k) => e.forEach((x, t) => view.setUint16(k * 8 + 2 * t, x, true)));
  for (const [bx, by, b] of blocks) {
    const k = b.join();
    if (!cache.has(k)) cache.set(k, nearest(b));
    out[2048 + tw(bx, by, nb)] = cache.get(k);
  }
  return out;
}

// the RCKT driver file: header, the parts' models (by bone), the texture table and the textures (VQ from 64 up)
export function writeParts(models, textures, face) {
  const al = (n) => (n + 31) & ~31, out = new Out();
  const bones = [...models.keys()].sort((a, b) => a - b), offs = new Map();
  out.zeros(al(24 + 8 * bones.length));
  for (const b of bones) { offs.set(b, out.length); out.bytes(models.get(b)); out.align(32); }
  const table = out.length;
  out.zeros(16 * textures.length).align(32);
  const entries = [];
  for (const [, num, w, h, pal, pix] of textures) {
    const size = Math.min(face.includes(num) ? MAX_TEX : MAX_BIG, Math.max(w, h)), vq = size >= 64;
    entries.push([num, (size << 16) | size, ((vq ? 3 : 1) << 8) | 2, out.length]);
    out.bytes(vq ? toDcVq(pal, pix, w, h, size) : toDc(pal, pix, w, h, size)).align(32);
  }
  const b = out.done(), v = new DataView(b.buffer);
  for (const [num, a, k, o] of entries) { v.setUint32(table + 16 * num, a, true); v.setUint32(table + 16 * num + 4, k, true); v.setUint32(table + 16 * num + 8, o, true); }
  [0x544B4352, textures.length, Math.min(...offs.values()), table, FIRST_TEX, bones.length].forEach((x, i) => v.setUint32(4 * i, x, true));
  bones.forEach((bone, i) => { v.setUint32(24 + 8 * i, bone, true); v.setUint32(28 + 8 * i, offs.get(bone), true); });
  return b;
}
