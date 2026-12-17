// Dragon Ball Z: Infinite World's files, read from the player's own ISO (snake-way/tools/dbz_iw.py): the AFS archive, the
// bundles, the stage models and the textures. No page code.
import { u32, f32, text, bisectRight, cmpTuple } from "./py.js";
import * as pm from "./plain-math.js";

// USR/DATA_CMN.AFS's entries: get(i) reads entry i alone
export async function openAfs(iso, path = "USR/DATA_CMN.AFS") {
  const head = await iso.part(path, 0, 8);
  if (text(head, 0, 3) !== "AFS") throw new Error(`${path} is not an AFS archive`);
  const n = u32(head, 4), t = await iso.part(path, 8, 8 * n);
  return { get: (i) => iso.part(path, u32(t, 8 * i), u32(t, 8 * i + 4)) };
}

// a #AMB's parts: [[type, group, bytes]]
export function bundle(d) {
  if (text(d, 0, 4) !== "#AMB") throw new Error("not a bundle (#AMB)");
  const out = [];
  for (let k = 0; k < u32(d, 0x10); k++) {
    const o = u32(d, 0x20 + 16 * k), s = u32(d, 0x24 + 16 * k), t = u32(d, 0x28 + 16 * k), g = u32(d, 0x2C + 16 * k);
    if (0 < o && o < d.length && o + s <= d.length) out.push([t, g, d.subarray(o, o + s)]);
  }
  return out;
}

export function qmat([x, y, z, w]) {
  return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
}
export const add = (a, b) => a.map((x, i) => x + b[i]);
const f4 = (m, a) => [f32(m, a), f32(m, a + 4), f32(m, a + 8), f32(m, a + 12)];
const MATERIAL = [1, 0, 0x46, 0];

// a stage model (#AMO): its nodes and their triangles in world space
export class Model {
  constructor(m) {
    if (text(m, 0, 4) !== "#AMO") throw new Error("not a model (#AMO)");
    this.m = m;
    const n = u32(m, 0x10), amg = u32(m, 0x30), names = amg + u32(m, amg + 0x1C);
    this.nodes = [];
    for (let k = 0; k < n; k++) {
      const entry = u32(m, 0x40 + 0x20 * k + 4), par = u32(m, 0x40 + 0x20 * k + 16), rec = u32(m, entry + 8);
      const mesh = u32(m, rec + 52);
      this.nodes.push({ name: text(m, names + 32 * k, 32), parent: par ? (par - 0x40) / 0x20 : -1,
        q: f4(m, rec), t: [f32(m, rec + 16), f32(m, rec + 20), f32(m, rec + 24)], mesh: mesh ? amg + mesh : 0 });
    }
    for (const nd of this.nodes) {
      let R = qmat(nd.q), P = nd.t;
      if (nd.parent >= 0) {
        const p = this.nodes[nd.parent];
        [R, P] = [pm.matmul(p.R, R), add(p.P, pm.matvec(p.R, P))];
      }
      nd.R = R; nd.P = P;
    }
  }

  // [[texture, node, type, [[position, colour, uv]]]] in file order, positions in the node's space
  chunks() {
    const m = this.m;
    const ptrs = this.nodes.map((nd, k) => [nd.mesh, k]).filter(([p]) => p).sort(cmpTuple), keys = ptrs.map(([p]) => p);
    const out = [];
    let q = 0x40, tex = -1;
    const fin = (v) => Number.isFinite(v) && Math.abs(v) < 1e6;
    while (q + 64 <= m.length) {
      const w = [u32(m, q), u32(m, q + 4), u32(m, q + 8), u32(m, q + 12)];
      if (w[0] === w[1] && w[3] === 0xFFFFFFFF && w[2] < 256 && MATERIAL.every((x, i) => u32(m, q + 0x40 + 4 * i) === x)) {
        tex = w[2]; q += 16; continue;
      }
      const [t, n] = w;
      if ((t === 0 || t === 1) && 0 < n && n <= 255 && w[2] === 0 && w[3] === 0 && q + 16 + 48 * n <= m.length && tex >= 0) {
        const vs = [];
        for (let k = 0; k < n; k++) {
          const a = q + 16 + 48 * k, p = f4(m, a), c = f4(m, a + 16), u = f4(m, a + 32);
          if (!(p[3] === 1.0 && 0.0 <= c[3] && c[3] <= 2.0 && u[2] === 1.0 && u[3] === 0.0
            && [...p.slice(0, 3), ...c.slice(0, 3), ...u.slice(0, 2)].every(fin))) break;
          vs.push([p.slice(0, 3), c.slice(0, 3), u.slice(0, 2)]);
        }
        if (vs.length === n) {
          const j = bisectRight(keys, q) - 1;
          out.push([tex, j >= 0 ? ptrs[j][1] : 0, t, vs]);
          q += 16 + 48 * n;
          continue;
        }
      }
      q += 16;
    }
    return out;
  }

  // [[texture, node name, [[world position, uv]], colours?]]: every chunk as strips (a list's triangles strips of three)
  strips(colours = false) {
    const out = [];
    for (const [tex, node, t, vs] of this.chunks()) {
      const nd = this.nodes[node];
      const pts = vs.map(([p, , uv]) => [add(nd.P, pm.matvec(nd.R, p)), uv]), cols = vs.map(([, c]) => c);
      const spans = [];
      if (t === 1) spans.push([0, pts.length]);
      else for (let i = 0; i < pts.length - 2; i += 3) spans.push([i, i + 3]);
      for (const [a, b] of spans) out.push(colours ? [tex, nd.name, pts.slice(a, b), cols.slice(a, b)] : [tex, nd.name, pts.slice(a, b)]);
    }
    return out;
  }
}

const SWAP = Array.from({ length: 256 }, (_, i) => (i & ~0x18) | ((i & 8) << 1) | ((i & 16) >> 1));

// a #AMT's pictures as {w, h, px: RGBA bytes}; own: iw_driver's reading (pixels 0x20 past the offset, no roll)
export function textures(t, own = false) {
  if (!own && text(t, 0, 4) !== "#AMT") throw new Error("not a texture set (#AMT)");
  const out = [];
  for (let i = 0; i < u32(t, 0x10); i++) {
    const x = u32(t, 0x20 + 4 * i), psm = u32(t, x + 8), wh = u32(t, x + 16), doff = u32(t, x + 20) + (own ? 0x20 : 0);
    const poff = u32(t, x + 36), psz = u32(t, x + 40), w = wh & 0xFFFF, h = wh >>> 16;
    const np = psz >> 2;
    let pal = Array.from({ length: np }, (_, k) => {
      const o = poff + 0x20 + 4 * k;
      return [t[o], t[o + 1], t[o + 2], Math.min(255, t[o + 3] * 2)];
    });
    const raw = (n) => { const b = new Uint8Array(n); const s = t.subarray(doff, Math.min(doff + n, t.length)); b.set(s); return b; };
    let px;
    if (psm === 0x13) {
      if (pal.length === 256) pal = SWAP.map((k) => pal[k]);
      px = raw(w * h);
    } else if (psm === 0x14) {
      const b = raw((w * h) >> 1);
      px = new Uint8Array(w * h);
      for (let k = 0; k < b.length; k++) { px[2 * k] = b[k] & 15; px[2 * k + 1] = b[k] >> 4; }
      if (!own && w === 2 * h) {                // a 4-bit picture twice as wide as high: its halves swapped
        const r = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x2 = 0; x2 < w; x2++) r[y * w + ((x2 + w / 2) % w)] = px[y * w + x2];
        px = r;
      }
    } else throw new Error(`texture format 0x${psm.toString(16)} is not read`);
    const rgba = new Uint8Array(w * h * 4);
    for (let k = 0; k < w * h; k++) rgba.set(pal[px[k]], 4 * k);
    out.push({ w, h, ch: 4, px: rgba });
  }
  return out;
}
