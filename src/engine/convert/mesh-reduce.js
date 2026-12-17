// Edge collapse by quadric error (snake-way/tools/mesh_reduce.py), the same steps in the same order. No page code.
import { psum, roundTo, npRound, cmpTuple } from "./py.js";

function plane(a, b, c) {
  const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => c[k] - a[k]);
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const area = Math.sqrt(psum(n.map((x) => x * x)));
  if (area < 1e-12) return [null, 0.0];
  n = n.map((x) => x / area);
  return [[n[0], n[1], n[2], -(n[0] * a[0] + n[1] * a[1] + n[2] * a[2])], area / 2.0];
}
const quadric = ([a, b, c, d], w) => [w * a * a, w * a * b, w * a * c, w * a * d, w * b * b, w * b * c, w * b * d, w * c * c, w * c * d, w * d * d];
const qadd = (q, r) => q.map((x, i) => x + r[i]);
const err = (q, [x, y, z]) => q[0] * x * x + 2 * q[1] * x * y + 2 * q[2] * x * z + 2 * q[3] * x + q[4] * y * y + 2 * q[5] * y * z + 2 * q[6] * y
  + q[7] * z * z + 2 * q[8] * z + q[9];
function normal(p, a, b, c) {
  const u = [0, 1, 2].map((k) => p[b][k] - p[a][k]), v = [0, 1, 2].map((k) => p[c][k] - p[a][k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const l = Math.sqrt(psum(n.map((x) => x * x)));
  return l > 1e-12 ? n.map((x) => x / l) : null;
}

// a min-heap of number tuples
class Heap {
  constructor() { this.a = []; }
  push(x) {
    const a = this.a;
    a.push(x);
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (cmpTuple(a[i], a[p]) >= 0) break;
      [a[i], a[p]] = [a[p], a[i]]; i = p;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && cmpTuple(a[l], a[m]) < 0) m = l;
        if (r < a.length && cmpTuple(a[r], a[m]) < 0) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
  get length() { return this.a.length; }
}

// [positions, uvs, triangles, tags] with at most target triangles
export function reduce(verts, uvs, tris, target, tags = null) {
  tags = tags ?? verts.map(() => 0);
  const key = new Map(), remap = [], pos = [], uv = [], tg = [];
  verts.forEach((p, i) => {
    const t = uvs[i], g = tags[i];
    const k = [npRound(p[0], 4), npRound(p[1], 4), npRound(p[2], 4), roundTo(t[0], 4), roundTo(t[1], 4), g].join(",");     // positions numpy floats
    if (!key.has(k)) { key.set(k, pos.length); pos.push([...p]); uv.push([...t]); tg.push(g); }
    remap.push(key.get(k));
  });
  const faces = new Map(), seen = new Set();
  for (const t of tris) {
    const [a, b, c] = t.map((i) => remap[i]);
    if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((x, y) => x - y).join(",");
    if (seen.has(k)) continue;
    seen.add(k);
    faces.set(faces.size, [a, b, c]);
  }
  if (faces.size <= target) return [pos, uv, [...faces.values()], tg];
  const adj = pos.map(() => new Set()), edgecount = new Map();
  for (const [f, [a, b, c]] of faces) {
    for (const v of [a, b, c]) adj[v].add(f);
    for (const [x, y] of [[a, b], [b, c], [c, a]]) {
      const k = Math.min(x, y) + "," + Math.max(x, y);
      edgecount.set(k, (edgecount.get(k) ?? 0) + 1);
    }
  }
  const border = new Set([...edgecount].filter(([, n]) => n === 1).map(([k]) => k));
  const bverts = new Set([...border].flatMap((k) => k.split(",").map(Number)));
  let Q = pos.map(() => new Array(10).fill(0.0));
  for (const [a, b, c] of faces.values()) {
    const [pl, area] = plane(pos[a], pos[b], pos[c]);
    if (pl) { const q = quadric(pl, area); for (const v of [a, b, c]) Q[v] = qadd(Q[v], q); }
  }
  for (const [a, b] of [...border].map((k) => k.split(",").map(Number)).sort(cmpTuple)) {
    for (const f of adj[a]) {
      if (!adj[b].has(f)) continue;
      const [fa, fb, fc] = faces.get(f), n = normal(pos, fa, fb, fc);
      if (!n) continue;
      const e = [0, 1, 2].map((k) => pos[b][k] - pos[a][k]);
      let m = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]];
      const l = Math.sqrt(psum(m.map((x) => x * x)));
      if (l < 1e-12) continue;
      m = m.map((x) => x / l);
      const q = quadric([m[0], m[1], m[2], -(m[0] * pos[a][0] + m[1] * pos[a][1] + m[2] * pos[a][2])], 4.0 * l);
      Q[a] = qadd(Q[a], q);
      Q[b] = qadd(Q[b], q);
    }
  }
  const alive = pos.map(() => true), stamp = pos.map(() => 0), heap = new Heap();
  const push = (a, b) => {
    const q = qadd(Q[a], Q[b]);
    heap.push([err(q, pos[b]), a, b, stamp[a], stamp[b]]);
    heap.push([err(q, pos[a]), b, a, stamp[a], stamp[b]]);
  };
  for (const k of edgecount.keys()) push(...k.split(",").map(Number));
  let count = faces.size;
  while (count > target && heap.length) {
    const [, r, s, sr, ss] = heap.pop();
    if (!(alive[r] && alive[s]) || stamp[r] !== sr || stamp[s] !== ss) continue;
    if (bverts.has(r) && !border.has(Math.min(r, s) + "," + Math.max(r, s))) continue;
    let ok = true;
    for (const f of adj[r]) {
      const t = faces.get(f);
      if (t.includes(s)) continue;
      const old = normal(pos, ...t), nw = normal(pos, ...t.map((v) => (v === r ? s : v)));
      if (old === null || nw === null || psum([0, 1, 2].map((k) => old[k] * nw[k])) < 0.2) { ok = false; break; }
    }
    if (!ok) continue;
    for (const f of [...adj[r]]) {
      const t = faces.get(f);
      if (t.includes(s)) {
        for (const v of t) adj[v].delete(f);
        faces.delete(f);
        count--;
      } else {
        faces.set(f, t.map((v) => (v === r ? s : v)));
        adj[s].add(f);
      }
    }
    adj[r] = new Set();
    alive[r] = false;
    Q[s] = qadd(Q[s], Q[r]);
    stamp[s]++;
    if (bverts.has(r)) bverts.add(s);
    const nb = new Set();
    for (const f of adj[s]) for (const v of faces.get(f)) nb.add(v);
    nb.delete(s);
    for (const n of nb) push(s, n);
  }
  const used = [...new Set([...faces.values()].flat())].sort((x, y) => x - y), idx = new Map(used.map((v, i) => [v, i]));
  return [used.map((v) => pos[v]), used.map((v) => uv[v]), [...faces.values()].map((f) => f.map((v) => idx.get(v))), used.map((v) => tg[v])];
}
