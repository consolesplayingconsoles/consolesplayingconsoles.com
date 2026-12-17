// Snake Way's three stages from the player's own Infinite World ISO, each a collision file in Original's layout with the stage's model
// in it: Snake Way (snake-way/tools/sw_coldc.py, COLDC1.BIN), Namek's island (nm_coldc.py, COLDC2.BIN) and the GT ruined city
// (tools/battle_coldc.py gt, SW_RUIN.BIN). The same steps in the same order as the tools. No page code.
//
// A point is [x, y, z]; one of a grid's (the water band, the holes' floor) is marked np: its x and z are numpy floats there, which
// round() and sum() treat as numpy does.
import { Out, u32, i32, f32, psum, hypot as pyHypot, floordiv, round, roundTo, npRound, max as pyMax, min as pyMin, cmpTuple } from "./py.js";
import * as pm from "./plain-math.js";
import { Model, bundle, textures } from "./dbz-iw.js";
import * as kit from "./course-kit.js";
import { resize } from "./pillow.js";

const LOAD = kit.LOAD, EXE = 0x0C010000, GROUND_ARRAY = 0x0CDC1EC8, WALL_ARRAY = 0x0CE36B90, GROUND_HDR = 0x0C08F9B0, WALL_HDR = 0x0C08F9D0;
const ALIGN = 0x1000, END = 0x0CE90000, UP = 0.75, TUBE = 30.0, SPIKES = 11, TILE = 1024.0, SW_TILE = 512.0;
const SW_RANGE = 6000.0 + (1024.0 - 512.0) * 0.5 * Math.sqrt(2.0);
const HEADER = 64, SKY_RADIUS = 3000.0, WALL_UP = 150.0, WALL_DOWN = 300.0, OUTSIDE = 6.0, SPOT_EDGE = 8.0, SPOT_STEP = 80.0;
const FARE_GAP = 300.0, START_CLEAR = 200.0, FLOOD = 8.0, CLEAR = 12.0;
const KIND_STAGE = 0, KIND_CLOUDS = 2, KIND_SKY = 4, MODE_OPAQUE = 0, MODE_CLEAR = 1;
const ISP = 0x83000000, ISP_NO_Z_WRITE = 0x04000000, TSP_CLEAR = 0x94002440;
const SKY_NODES = "FFHEMA01_SKY", SKY_PICTURE = [128, 64], SKY_MESH = [12, 24], SKY_BLUR = 0.3;
const PLANET_NODES = ["KAIOUSEI", "FFHEMA_HA", "FFHEMA_IE", "FFHEMA_KOMONO", "FFHEMA_KI"];
const GROUND_NODES = ["MITI", "FFHEMA02_"];

const sub = (a, b) => a.map((x, i) => x - b[i]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const isNp = (p, k) => !!p.np && k !== 1;
const rnd = (p, k, n) => (isNp(p, k) ? npRound(p[k], n) : roundTo(p[k], n));
const npt = (p) => { p.np = true; return p; };
const minOf = (xs) => pyMin(xs), maxOf = (xs) => pyMax(xs);
const ptp = (xs) => maxOf(xs) - minOf(xs);

// CPython's sum() of floats: compensated while the items are Python floats; from a numpy float on, added plainly
function pySum(xs, nps) {
  if (!xs.length) return 0;
  if (nps[0]) return xs.reduce((s, x) => s + x, 0);
  let f = xs[0], c = 0, k = 1;
  for (; k < xs.length && !nps[k]; k++) {
    const x = xs[k], t = f + x;
    c += Math.abs(f) >= Math.abs(x) ? (f - t) + x : (x - t) + f;
    f = t;
  }
  if (c && Number.isFinite(c)) f += c;
  for (; k < xs.length; k++) f = f + xs[k];
  return f;
}
const sumOf = (pts, k) => pySum(pts.map((p) => p[k]), pts.map((p) => isNp(p, k)));

// [[texture, node name, [[(x, y, z), (u, v)]]]] in Crazy Taxi's place: scaled, then moved by offset, rounded
function strips(model, scale, offset) {
  return model.strips().map(([tex, name, pts]) => [tex, name, pts.map(([p, uv]) => [p.map((c, k) => roundTo(c * scale + offset[k], 3)),
    [roundTo(uv[0], 5), roundTo(uv[1], 5)]])]);
}

// every strip's triangles, wound as the strip winds them, with their unit normals
function* triangles(st) {
  for (const [tex, name, pts] of st) {
    for (let i = 0; i < pts.length - 2; i++) {
      const t = i % 2 === 0 ? [pts[i][0], pts[i + 1][0], pts[i + 2][0]] : [pts[i + 1][0], pts[i][0], pts[i + 2][0]];
      const n = cross(sub(t[1], t[0]), sub(t[2], t[0])), ln = pm.norm(n);
      if (ln > 1e-3) yield [tex, name, t, n.map((x) => x / ln)];
    }
  }
}

// the ground triangles binned on x, z
const BIN = 200.0;
function atTri([a, b, c], x, z, nearY, tol) {
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-9) return null;
  const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
  const l3 = 1.0 - l1 - l2;
  if (Math.min(l1, l2, l3) < -1e-4) return null;
  const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
  return Math.abs(y - nearY) <= tol ? y : null;
}
class Ground {
  constructor(tris) {
    this.tris = tris;
    this.bins = new Map();
    tris.forEach((t, k) => {
      const xs = t.map((p) => p[0]), zs = t.map((p) => p[2]);
      for (let bz = Math.floor(minOf(zs) / BIN); bz < Math.floor(maxOf(zs) / BIN) + 1; bz++)
        for (let bx = Math.floor(minOf(xs) / BIN); bx < Math.floor(maxOf(xs) / BIN) + 1; bx++) {
          const key = bx + "," + bz;
          if (!this.bins.has(key)) this.bins.set(key, []);
          this.bins.get(key).push(k);
        }
    });
  }
  bin(x, z) { return this.bins.get(Math.floor(x / BIN) + "," + Math.floor(z / BIN)) ?? []; }
  height(x, z, nearY, tol = 40.0) {
    for (const k of this.bin(x, z)) { const y = atTri(this.tris[k], x, z, nearY, tol); if (y !== null) return y; }
    return null;
  }
}

// the ground's outer edges as walls facing in
function edgeWalls(ground, tol = 3.0, keep = null) {
  const out = [], seen = new Set();
  for (const t of ground.tris) {
    for (let i = 0; i < 3; i++) {
      let p = t[i], q = t[(i + 1) % 3];
      const r = t[(i + 2) % 3];
      const key = [[rnd(p, 0, 1), rnd(p, 2, 1)], [rnd(q, 0, 1), rnd(q, 2, 1)]].sort(cmpTuple).join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const dx = q[0] - p[0], dz = q[2] - p[2], ln = pyHypot(dx, dz);
      if (ln < 0.5) continue;
      let nx = dz / ln, nz = -dx / ln;
      const mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2;
      if ((r[0] - mx) * nx + (r[2] - mz) * nz < 0) { [p, q] = [q, p]; nx = -nx; nz = -nz; }
      const my = (p[1] + q[1]) / 2;
      if (ground.height(mx - nx * OUTSIDE, mz - nz * OUTSIDE, my, 25.0) !== null) continue;
      if (keep === null || keep(p, q)) out.push([p, q]);
    }
  }
  return simplify(out, tol);
}

// walls along the spikes on the snake's back, facing the side with more road
function spikeWalls(stage, road, scale) {
  const edges = [];
  for (const [tex, , t, n] of triangles(stage)) {
    if (tex !== SPIKES || Math.abs(n[1]) > 0.5) continue;
    let best = null, bl = -Infinity;
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) { const l = pyHypot(t[i][0] - t[j][0], t[i][2] - t[j][2]); if (l > bl) { bl = l; best = [t[i], t[j]]; } }
    const [a, b] = best, dx = b[0] - a[0], dz = b[2] - a[2], ln = pyHypot(dx, dz);
    if (ln < 0.5) continue;
    const nx = dz / ln, nz = -dx / ln, mx = (a[0] + b[0]) / 2, my = minOf(t.map((p) => p[1])), mz = (a[2] + b[2]) / 2;
    let side = 0;
    for (const d of [20.0, 40.0, 60.0]) {
      side += road.height(mx + nx * d * scale, mz + nz * d * scale, my, 30.0 * scale) !== null ? 1 : 0;
      side -= road.height(mx - nx * d * scale, mz - nz * d * scale, my, 30.0 * scale) !== null ? 1 : 0;
    }
    if (side === 0) continue;
    const lo = [a[0], my, a[2]], hi = [b[0], maxOf(t.map((p) => p[1])), b[2]];
    edges.push(side > 0 ? [lo, hi] : [hi, lo]);
  }
  return simplify(edges);
}

// the edges chained, each chain cut to the fewest segments within tol (Douglas-Peucker), as walls
function simplify(edges, tol = 3.0) {
  const key = (p) => rnd(p, 0, 1) + "," + rnd(p, 2, 1);
  const starts = new Map();
  edges.forEach(([p], k) => { const s = key(p); if (!starts.has(s)) starts.set(s, []); starts.get(s).push(k); });
  const used = edges.map(() => false), ends = new Set(edges.map(([, q]) => key(q))), chains = [];
  const firsts = edges.map((_, k) => k).sort((a, b) => Number(ends.has(key(edges[a][0]))) - Number(ends.has(key(edges[b][0]))) || a - b);
  for (const first of firsts) {
    if (used[first]) continue;
    const chain = [edges[first][0], edges[first][1]];
    used[first] = true;
    for (;;) {
      const nxt = (starts.get(key(chain[chain.length - 1])) ?? []).filter((k) => !used[k]);
      if (!nxt.length) break;
      used[nxt[0]] = true;
      chain.push(edges[nxt[0]][1]);
    }
    chains.push(chain);
  }
  const dp = (pts) => {
    if (pts.length < 3) return pts;
    const a = [pts[0][0], pts[0][2]], b = [pts[pts.length - 1][0], pts[pts.length - 1][2]], ab = sub(b, a), n = pm.hypot(...ab);
    let best = -1.0, at = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const c = [pts[i][0] - a[0], pts[i][2] - a[1]];
      const dist = n > 1e-9 ? Math.abs(ab[0] * c[1] - ab[1] * c[0]) / n : pm.hypot(...c);
      if (dist > best) { best = dist; at = i; }
    }
    if (best <= tol) return [pts[0], pts[pts.length - 1]];
    return [...dp(pts.slice(0, at + 1)).slice(0, -1), ...dp(pts.slice(at))];
  };
  const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
  const out = [];
  for (const chain of chains) {
    const pts = dp(chain), at = [0];
    for (const p of pts.slice(1)) { let i = at[at.length - 1]; while (!same(chain[i], p)) i++; at.push(i); }
    for (let s = 0; s + 1 < pts.length; s++) {
      const p = pts[s], q = pts[s + 1], i = at[s], j = at[s + 1], dx = q[0] - p[0], dz = q[2] - p[2], ln = pyHypot(dx, dz);
      if (ln < 0.5) continue;
      const nx = dz / ln, nz = -dx / ln, ys = chain.slice(i, j + 1).map((c) => c[1]), d = -(nx * p[0] + nz * p[2]);
      out.push([[nx, nz, p[0], p[2], d, maxOf(ys) + WALL_UP, minOf(ys) - WALL_DOWN, ln], [p[0], p[2], q[0], q[2]]]);
    }
  }
  return out;
}

// the least distance from (x, z) to the walls' segments
function nearWall(segs, x, z) {
  let m = Infinity;
  for (const [x0, z0, x1, z1] of segs) {
    const abx = x1 - x0, abz = z1 - z0;
    const t = Math.min(1, Math.max(0, ((x - x0) * abx + (z - z0) * abz) / Math.max(abx * abx + abz * abz, 1e-9)));
    const d = pm.hypot(x0 + abx * t - x, z0 + abz * t - z);
    if (d < m) m = d;
  }
  return m;
}

// places for the customers: on the ground, away from the walls, one a square of SPOT_STEP
function spots(ground, walls, scale) {
  const step = SPOT_STEP * scale, edge = SPOT_EDGE * scale, segs = walls.map(([, s]) => s), out = [], taken = new Set();
  for (const t of ground.tris) {
    const cx = sumOf(t, 0) / 3, cy = sumOf(t, 1) / 3, cz = sumOf(t, 2) / 3;
    const cell = floordiv(cx, step) + "," + floordiv(cz, step);
    if (taken.has(cell)) continue;
    if (segs.length && nearWall(segs, cx, cz) < edge) continue;
    taken.add(cell);
    out.push([cx, cy, cz]);
  }
  return out;
}

function apart(places, gap) {
  const out = [];
  for (const p of places) if (out.every((q) => pyHypot(p[0] - q[0], p[2] - q[2]) >= gap)) out.push(p);
  return out;
}

// the places a cab reaches from the road: the largest group of ground points joined on a FLOOD grid
function reachable(places, ground, walls, scale) {
  if (!places.length) return [];
  const step = FLOOD * scale, segs = walls.map(([, s]) => s), all = ground.tris.flat();
  const lo = [minOf(all.map((p) => p[0])), minOf(all.map((p) => p[2]))], hi = [maxOf(all.map((p) => p[0])), maxOf(all.map((p) => p[2]))];
  const nodes = new Map();
  for (let i = floordiv(lo[0], step); i < floordiv(hi[0], step) + 1; i++) {
    for (let j = floordiv(lo[1], step); j < floordiv(hi[1], step) + 1; j++) {
      const x = i * step, z = j * step, hs = [];
      for (const k of ground.bin(x, z)) {
        const y = atTri(ground.tris[k], x, z, 0.0, 1e9);
        if (y !== null && hs.every((h) => Math.abs(y - h) > 20.0 * scale)) hs.push(y);
      }
      if (!hs.length) continue;
      if (segs.length && nearWall(segs, x, z) < CLEAR) continue;
      nodes.set(i + "," + j, hs);
    }
  }
  const keys = [];
  for (const [ij, hs] of nodes) { const [i, j] = ij.split(",").map(Number); for (const y of hs) keys.push([i, j, y]); }
  const index = new Map(keys.map((k, n) => [k.join(","), n])), group = keys.map((_, n) => n);
  const root = (n) => { while (group[n] !== n) { group[n] = group[group[n]]; n = group[n]; } return n; };
  for (const [i, j, y] of keys) for (const di of [-1, 0, 1]) for (const dj of [-1, 0, 1])
    for (const y2 of nodes.get((i + di) + "," + (j + dj)) ?? []) if (Math.abs(y2 - y) < 0.7 * step) {
      const r = root(index.get([i + di, j + dj, y2].join(",")));
      group[root(index.get([i, j, y].join(",")))] = r;
    }
  const sizes = new Map();
  keys.forEach((_, n) => { const r = root(n); sizes.set(r, (sizes.get(r) ?? 0) + 1); });
  let big = null;
  for (const [r, c] of sizes) if (big === null || c > sizes.get(big)) big = r;
  const road = keys.filter((_, n) => root(n) === big).map(([i, j, y]) => [i * step, y, j * step]);
  return places.filter((p) => road.some((r) => pm.hypot(r[0] - p[0], r[2] - p[2]) < 1.5 * step && Math.abs(r[1] - p[1]) < 20.0 * scale));
}

// a picture's size on the Dreamcast: the largest power of two it holds, from 64 up to texMax
function texSize(img, texMax) {
  let n = 64;
  while (n * 2 <= Math.min(texMax, Math.max(img.w, img.h))) n *= 2;
  return n;
}
function modeOf(img) {
  let n = 0;
  for (let i = 3; i < img.px.length; i += 4) if (img.px[i] < 128) n++;
  return n / (img.w * img.h) > 0.02 ? MODE_CLEAR : MODE_OPAQUE;
}

// the bounding sphere of points, its centre the middle of their extent: [centre, radius]
function sphere(pts) {
  const lo = [], hi = [], cn = [];
  for (let k = 0; k < 3; k++) {
    let l = pts[0], h = pts[0];
    for (const p of pts) { if (p[k] < l[k]) l = p; if (p[k] > h[k]) h = p; }
    lo.push(l[k]); hi.push(h[k]); cn.push(isNp(l, k) || isNp(h, k));
  }
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  let r = -Infinity;
  for (const p of pts) {
    const terms = [0, 1, 2].map((k) => (p[k] - c[k]) * (p[k] - c[k])), d = Math.sqrt(pySum(terms, [0, 1, 2].map((k) => isNp(p, k) || cn[k])));
    if (d > r) r = d;
  }
  return [c, r * 1.02];
}

// the model blob: TUXR header, tile list, tiles (a record a texture), places, texture table and VQ textures
function modelBlob(groups, pictures, base, places, params, { mip = [], tile = TILE, drawRange = 0.0, texMax = 128 } = {}) {
  const tiles = new Map();
  for (const [group, st] of groups) {
    for (const item of st) {
      const tex = item[0], pts = item[2], kind = group | (pictures[tex][1] ? 1 : 0);
      let key;
      if (group === KIND_STAGE) {
        const ps = pts.map(([p]) => p);
        key = [kind, Math.floor(sumOf(ps, 0) / pts.length / tile), Math.floor(sumOf(ps, 2) / pts.length / tile)];
      } else key = [kind, 0, 0];
      const k = key.join(",");
      if (!tiles.has(k)) tiles.set(k, [key, new Map()]);
      const recs = tiles.get(k)[1];
      if (!recs.has(tex)) recs.set(tex, []);
      recs.get(tex).push(pts);
    }
  }
  const models = [];
  for (const [[kind], recs] of [...tiles.values()].sort((a, b) => cmpTuple(a[0], b[0]))) {
    const all = new Out(), ptsAll = [];
    for (const [tex, sts0] of [...recs].sort((a, b) => a[0] - b[0])) {
      const body = new Out(), pts = [], mode = pictures[tex][1], top = 2.5 / texSize(pictures[tex][0], texMax);
      const singles = sts0.filter((st) => st.length === 3).map((st) => st.map(([p, uv]) => [...p, ...uv]));
      const sts = [...sts0.filter((st) => st.length > 3), ...kit.stripify(singles).map((st) => st.map((v) => [v.slice(0, 3), v.slice(3)]))];
      for (const st of sts) {
        body.u32(0x50, st.length);
        const vmax = maxOf(st.map(([, uv]) => uv[1]));
        for (const [p, [u, v0]] of st) {
          let v = v0;
          if (mode && v < vmax && v - Math.floor(v) < top) v = Math.floor(v) + top;
          kit.vertex(body, p[0], p[1], p[2], 0.0, 1.0, 0.0, u, v);
          pts.push(p);
        }
      }
      const [c, r] = sphere(pts);
      const once = sts.every((st) => st.every(([, uv]) => uv.every((x) => -0.001 <= x && x <= 1.001)));
      const [pcw, tsp] = mode === MODE_CLEAR ? [kit.TREE_PCW, once ? kit.TREE_TSP : TSP_CLEAR] : [kit.PCW, kit.TSP];
      const isp = (kind & ~1) === KIND_SKY ? (ISP | ISP_NO_Z_WRITE) >>> 0 : ISP;
      const b = body.done();
      all.u32(pcw, isp, tsp, 0x4C000000).f32(...c, r).i32(kit.FIRST_TEX + tex, -1).f32(1.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0).u32(b.length).bytes(b);
      ptsAll.push(...pts);
    }
    const [c, r] = sphere(ptsAll);
    models.push([new Out().u32(1, 1).f32(...c, r).bytes(all.done()).u32(0).done(), c[0], c[2], kind]);
  }
  const al = (n) => (n + 31) & ~31, tilesAt = HEADER;
  let at = al(tilesAt + 16 * models.length);
  const offs = models.map(([m]) => { const o = at; at = al(at + m.length); return o; });
  const tableAt = at, placesAt = al(tableAt + 16 * pictures.length), texAt = al(placesAt + 12 * places.length);
  const table = [], data = [];
  let len = texAt;
  pictures.forEach(([img, mode], i) => {
    const size = texSize(img, texMax), isMip = mip.includes(i);
    const d = (isMip ? kit.vqImageMip : kit.vqImage)(img, size, mode === MODE_CLEAR);
    table.push([(size << 16) | size, ((isMip ? 4 : 3) << 8) | 2, base + len, 0]);
    data.push(d);
    len = al(len + d.length);
  });
  const b = new Uint8Array(len), v = new DataView(b.buffer);
  let o = texAt;
  for (const d of data) { b.set(d, o); o = al(o + d.length); }
  places.forEach((p, n) => [0, 1, 2].forEach((k) => v.setFloat32(placesAt + 12 * n + 4 * k, p[k], true)));
  models.forEach(([m, cx, cz, kind], i) => {
    b.set(m, offs[i]);
    v.setUint32(tilesAt + 16 * i, offs[i], true); v.setFloat32(tilesAt + 16 * i + 4, cx, true); v.setFloat32(tilesAt + 16 * i + 8, cz, true); v.setUint32(tilesAt + 16 * i + 12, kind, true);
  });
  table.forEach((e, i) => e.forEach((x, k) => v.setUint32(tableAt + 16 * i + 4 * k, x >>> 0, true)));
  [0x52585554, pictures.length, tilesAt, tableAt, kit.FIRST_TEX, models.length, placesAt, places.length].forEach((x, i) => v.setUint32(4 * i, x, true));
  v.setInt32(32, params[0], true);
  params.slice(1).forEach((x, i) => v.setFloat32(36 + 4 * i, x, true));
  v.setFloat32(56, drawRange, true);
  if (models.length > 512) throw new Error(`${models.length} tiles: the layer keeps 512`);
  return b;
}

// the start: the place farthest from toward (with near, about that far), facing along the ground towards it: [place, height, yaw, pitch, slope]
function startPose(places, ground, toward, scale, { candidates = 1, at = null, near = null } = {}) {
  const far = places.map((p) => pm.hypot(p[0] - toward[0], p[2] - toward[2]));
  if (candidates > 1) {
    const key = near !== null ? far.map((f) => Math.abs(f - near)) : far.map((f) => -f);
    let order = far.map((_, i) => i).sort((a, b) => key[a] - key[b] || a - b);
    if (near !== null) {
      const ring = order.filter((k) => Math.abs(far[k] - near) <= 0.4 * near);
      order = ring.length >= 3 ? ring : order.slice(0, 8);
    }
    let best = null;
    for (const k of order.slice(0, candidates)) {
      const pose = startPose(places, ground, toward, scale, { at: k });
      if (best === null || Math.abs(pose[4]) < Math.abs(best[4])) best = pose;
    }
    return best;
  }
  const si = at === null ? far.reduce((bi, x, i) => (x > far[bi] ? i : bi), 0) : at, s = places[si];
  let ahead = places.filter((p) => { const d = pm.hypot(p[0] - s[0], p[2] - s[2]); return d > 150 * scale && d < 300 * scale; });
  if (ahead.length) ahead = ahead.filter((p) => pm.hypot(p[0] - toward[0], p[2] - toward[2]) < far[si]);
  const tgt = ahead.length ? pm.mean(ahead) : toward;
  const yaw = round(pm.atan2(tgt[0] - s[0], tgt[2] - s[2]) / (2 * Math.PI) * 65536) & 0xFFFF;
  let sy = ground.height(s[0], s[2], s[1], 80.0);
  sy = sy === null ? s[1] : sy;
  const ty = ground.height(tgt[0], tgt[2], tgt[1], 80.0), run = pm.hypot(tgt[0] - s[0], tgt[2] - s[2]);
  const slope = run > 1 ? pm.atan2(-((ty === null ? tgt[1] : ty) - sy), run) : 0.0;
  return [s, sy, yaw, round(slope / (2 * Math.PI) * 65536) & 0xFFFF, slope];
}

// a dome's vertices and colours as a whole sphere round the camera and a picture mapping direction to colour: [strips, picture, centre]
function domeFrom(pts, cols, radius) {
  const centre = [(minOf(pts.map((p) => p[0])) + maxOf(pts.map((p) => p[0]))) / 2, 0.0, (minOf(pts.map((p) => p[2])) + maxOf(pts.map((p) => p[2]))) / 2];
  const d = pts.map((p) => { const v = sub(p, centre), n = pm.norm(v); return v.map((x) => x / n); });
  const [w, h] = SKY_PICTURE, px = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const az = (i + 0.5) / w * 2 * Math.PI, el = Math.PI / 2 - (j + 0.5) / h * Math.PI, ce = pm.cos(el);
    const t = [ce * pm.sin(az), pm.sin(el), ce * pm.cos(az)];
    const ang = d.map((v) => pm.acos(Math.min(1.0, Math.max(-1.0, t[0] * v[0] + t[1] * v[1] + t[2] * v[2]))));
    let least = ang[0];
    for (const a of ang) least = Math.min(least, a);
    let den = 0.0, num = [0.0, 0.0, 0.0];
    ang.forEach((a, k) => {
      const q = a / SKY_BLUR, wt = pm.exp(-(q * q)) + 1e-12 * (a === least ? 1 : 0);
      den = den + wt;
      num = num.map((s, c) => s + wt * cols[k][c]);
    });
    const o = (j * w + i) * 4;
    for (let c = 0; c < 3; c++) px[o + c] = Math.trunc(Math.min(1, Math.max(0, num[c] / den)) * 255.0);
    px[o + 3] = 255;
  }
  const [rings, segs] = SKY_MESH, out = [];
  for (let r = 0; r < rings; r++) {
    const st = [];
    for (let k = 0; k < segs + 1; k++) for (const rr of [r, r + 1]) {
      const e = Math.PI / 2 - rr * Math.PI / rings, a = k * 2 * Math.PI / segs;
      const v = [pm.cos(e) * pm.sin(a), pm.sin(e), pm.cos(e) * pm.cos(a)];
      st.push([v.map((x) => radius * x), [k / segs, (rr + 0.5 * (rr === 0 ? 1 : 0) - 0.5 * (rr === rings ? 1 : 0)) / rings]]);
    }
    out.push([0, "SKY", st]);
  }
  return [out, { w, h, ch: 4, px }, centre];
}

function borderFixed(img) {
  const { w, h, px } = img;
  let black = true, s = 0;
  for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) { if (px[x * 4 + c]) black = false; s += px[(w + x) * 4 + c]; }
  if (h > 2 && black && s / (w * 3) > 64) { const p = px.slice(); p.copyWithin(0, w * 4, 2 * w * 4); return { ...img, px: p }; }
  return img;
}

// the grid headers in the executable: [gx, gz, ?, ?, cols, rows, count, size]
const header = (exe, at) => { const o = at - EXE; return [0, 1, 2, 3, 4, 5, 6].map((k) => i32(exe, o + 4 * k)).concat([f32(exe, o + 28)]); };

// the ground's triangles in the cells of the ground grid
function cells(allGround, g, what) {
  const [gx, gz, , , cols, rows, , size] = g, members = new Map();
  allGround.forEach(([tri], k) => {
    const xs = tri.map((p) => p[0]), zs = tri.map((p) => p[2]);
    for (let cz = Math.floor(minOf(zs) / size); cz < Math.floor(maxOf(zs) / size) + 1; cz++)
      for (let cx = Math.floor(minOf(xs) / size); cx < Math.floor(maxOf(xs) / size) + 1; cx++) {
        if (!(gx <= cx && cx < gx + cols && gz <= cz && cz < gz + rows)) throw new Error(`${what} leaves the ground grid at cell ${cx},${cz}`);
        const key = cx + "," + cz;
        if (!members.has(key)) members.set(key, [[cx, cz], []]);
        members.get(key)[1].push(k);
      }
  });
  return members;
}

// the collision file: the surfaces and their cells, the model before the ground cells' array, the walls and poles after it (or after
// the wall grid's array when they need more)
function writeFile(orig, g, w, allGround, members, model, walls, poles) {
  const [gx, gz, , , cols, , count, size] = g, ga = GROUND_ARRAY - LOAD, wa = WALL_ARRAY - LOAD, endAt = END - LOAD;
  const need = allGround.length * 76 + [...members.values()].reduce((n, [, m]) => n + 12 + 4 * m.length, 0);
  const modelAt = (0x100 + need + ALIGN - 1) & ~(ALIGN - 1), blob = model(LOAD + modelAt);
  if (modelAt + blob.length > ga) throw new Error("the stage's ground and model do not fit before the ground cells");
  let wallsAt = (ga + 4 * count + 15) & ~15;
  const b = new Uint8Array(Math.max(orig.length, endAt)), v = new DataView(b.buffer);
  b.set(orig);
  b.fill(0, 0, ga + 4 * count);
  for (let i = 0; i < w[6]; i++) v.setUint32(wa + 4 * i, 0, true);
  let at = 0x100;
  const where = [];
  for (const [tri, kind] of allGround) { b.set(kit.surface(tri, kind), at); where.push(LOAD + at); at += 76; }
  for (const [[cx, cz], m] of [...members.values()].sort((p, q) => cmpTuple(p[0], q[0]))) {
    v.setFloat32(at, cx * size, true); v.setFloat32(at + 4, cz * size, true); v.setUint16(at + 8, m.length, true); v.setUint16(at + 10, m.length, true);
    m.forEach((t, k) => v.setUint32(at + 12 + 4 * k, where[t], true));
    v.setUint32(ga + 4 * ((cz - gz) * cols + (cx - gx)), LOAD + at, true);
    at += 12 + 4 * m.length;
  }
  if (at > modelAt) throw new Error("the surfaces run into the model");
  b.set(blob, modelAt);
  b.fill(0, wallsAt, wa);
  let used, fits;
  try { used = kit.putWalls(b, v, w, walls, wa, wallsAt, poles); fits = wallsAt + used <= wa; } catch (e) { if (!(e instanceof RangeError)) throw e; fits = false; }
  if (!fits) {
    for (let i = 0; i < w[6]; i++) v.setUint32(wa + 4 * i, 0, true);
    b.fill(0, wallsAt, wa);
    wallsAt = (wa + 4 * w[6] + 15) & ~15;
    b.fill(0, wallsAt, endAt);
    used = kit.putWalls(b, v, w, walls, wa, wallsAt, poles);
  }
  if (wallsAt + used > endAt) throw new Error("the walls do not fit after the wall grid");
  return b.slice(0, Math.max(wallsAt + used, orig.length));
}

// the offset that puts the extent lo..hi in the grid's middle
function placeOf(g, lo, hi) {
  const [gx, gz, , , cols, rows, , size] = g, centre = [(gx + cols / 2.0) * size, 0.0, (gz + rows / 2.0) * size];
  return centre.map((c, k) => c - (lo[k] + hi[k]) / 2);
}
const extent = (pts, scale) => [[0, 1, 2].map((k) => minOf(pts.map((p) => p[k])) * scale), [0, 1, 2].map((k) => maxOf(pts.map((p) => p[k])) * scale)];
const params = (fares, minTrip, scale, s) => [Math.max(1, Math.min(246, fares)), minTrip, 22.0 * scale, START_CLEAR * scale, s[0], s[2]];
const leastTrip = (minTripM, tris) => {
  const p = tris.flat();
  return Math.min(minTripM * 10.0, 0.3 * Math.max(ptp(p.map((q) => q[0])), ptp(p.map((q) => q[2]))));
};

// ---------------------------------------------------------------- Snake Way (sw_coldc.py): COLDC1.BIN
export async function swColdc(orig, exe, afs, scale = 2.49, fares = 40, minTripM = 250) {
  const g = header(exe, GROUND_HDR), w = header(exe, WALL_HDR), [, , , , cols, rows, , size] = g;
  const parts = bundle(await afs.get(884)), stageModel = new Model(parts[5][2]);
  const [lo, hi] = extent(stageModel.strips().flatMap(([, , pts]) => pts.map(([p]) => p)), scale);
  const offset = placeOf(g, lo, hi);
  offset[1] = 0.0;
  for (const [axis, n] of [[0, cols], [2, rows]]) if (hi[axis] - lo[axis] > (n - 4) * size) throw new Error("Snake Way does not fit the ground grid");
  const stage = strips(stageModel, scale, offset);
  let clouds = strips(new Model(parts[1][2]), scale, offset);
  const skyModel = new Model(parts[3][2]), domePts = [], domeCols = [];
  for (const [, name, ps, vc] of skyModel.strips(true)) if (name.startsWith(SKY_NODES)) ps.forEach(([p], k) => { domePts.push(p); domeCols.push(vc[k].slice(0, 3)); });
  const [dome, domePic, skyCentre] = domeFrom(domePts, domeCols, SKY_RADIUS);
  const skyRaw = skyModel.strips().filter(([, name]) => name.startsWith(SKY_NODES)).flatMap(([, , pts]) => pts.map(([p]) => p));
  const skyScale = SKY_RADIUS / maxOf(skyRaw.map((p) => pm.hypot(p[0] - skyCentre[0], p[2] - skyCentre[2])));
  const stars = strips(skyModel, skyScale, skyCentre.map((c) => -c * skyScale)).filter(([, name]) => !name.startsWith(SKY_NODES));
  const stagePics = textures(parts[6][2]), cloudPics = textures(parts[2][2]), skyPics = textures(parts[4][2]).map(borderFixed);
  let sky = [...stars, ...dome.map(([, name, st]) => [skyPics.length, name, st])];
  skyPics.push(domePic);
  const pictures = [...stagePics, ...cloudPics, ...skyPics].map((p) => [p, modeOf(p)]);
  const shift = (st, k) => st.map(([t, ...rest]) => [t + k, ...rest]);
  clouds = shift(clouds, stagePics.length);
  sky = shift(sky, stagePics.length + cloudPics.length);

  const verts = new Map();
  for (const [tex, name, pts] of stage) if (tex !== SPIKES) { if (!verts.has(name)) verts.set(name, []); verts.get(name).push(...pts.map(([p]) => p)); }
  const onTop = (name, t) => {
    const c = pm.mean(t), near = (verts.get(name) ?? []).filter((v) => pm.hypot(v[0] - c[0], v[2] - c[2]) < TUBE * scale).map((v) => v[1]);
    return !near.length || c[1] > (minOf(near) + maxOf(near)) / 2;
  };
  const groundTris = [], roadTris = [];
  for (const [, name, t, n] of triangles(stage)) {
    if (GROUND_NODES.some((k) => name.includes(k)) && Math.abs(n[1]) >= UP && (!name.includes("MITI") || onTop(name, t))) {
      groundTris.push(t);
      if (name.includes("MITI")) roadTris.push(t);
    }
  }
  const ground = new Ground(groundTris), allGround = groundTris.map((t) => [t, 0]), members = cells(allGround, g, "the road");
  const walls = [...edgeWalls(ground), ...spikeWalls(stage, new Ground(roadTris), scale)];
  const places = apart(reachable(spots(new Ground(roadTris), walls, scale), ground, walls, scale), FARE_GAP);
  const planetAt = pm.mean(stage.filter(([, name]) => name.includes("KAIOUSEI")).flatMap(([, , pts]) => pts.map(([p]) => p)));
  const [s] = startPose(places, ground, planetAt, scale);
  const prm = params(fares, leastTrip(minTripM, groundTris), scale, s);
  const groups = [[KIND_STAGE, stage.filter(([, name]) => !PLANET_NODES.some((k) => name.endsWith(k)))], [KIND_CLOUDS, clouds], [KIND_SKY, sky]];
  return writeFile(orig, g, w, allGround, members, (base) => modelBlob(groups, pictures, base, places, prm, { tile: SW_TILE, drawRange: SW_RANGE }), walls, []);
}

// ---------------------------------------------------------------- Namek (nm_coldc.py): COLDC2.BIN
const SEA_TEX = [0, 1, 26], SEA_TOP = 0, ISLAND_AT = [-200.0, -2100.0], BED_TEX = 4, SEA_Y = -30.0, SHORE = -10.0, BAND = 80.0;
const CLIFF_UP = 0.26, CLIFF_MIN = 8.0, CLIFF_BELOW = 10.0, CLIFF_PROBE = [10.0, 25.0, 50.0, 100.0], POLE_ROUND = 0.8, PROP_AIR = 4.0;
const DEPTH = 50.0, SLOPE = 0.5, BED_UNDER = 3.0, WATER_CELL = 20.0, HOLE_CELL = 40.0, SKY_PIC = 128, WATER = 14, POLE_LOW = 0.25, POLE_MIN = 6.0;
const START_CANDIDATES = 30, FIELD_TEX = 25, FIELD_CLEAR = 150.0, START_NEAR = 700.0, TALL = 3000.0, SEA_ALPHA = 170, FADE = 0.1;
const CLOUD_AT = 0.95, MOON_AT = 0.85;

// the triangles in groups that share vertices (within near): [[index]]
function components(tris, near = 2.0) {
  const par = tris.map((_, i) => i), seen = new Map();
  const root = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  tris.forEach((t, i) => {
    for (const p of t) {
      const k = p.map((c) => round(c / near)).join(",");
      if (seen.has(k)) { const r = root(seen.get(k)); par[root(i)] = r; } else seen.set(k, i);
    }
  });
  const out = new Map();
  tris.forEach((_, i) => { const r = root(i); if (!out.has(r)) out.set(r, []); out.get(r).push(i); });
  return [...out.values()];
}

// the grid points (x0 + i step, z0 + j step) under any of the triangles (in x, z)
function landMask(tris, x0, z0, step, nx, nz) {
  const mask = new Uint8Array(nz * nx);
  for (const [a, b, c] of tris) {
    const xs = [a[0], b[0], c[0]], zs = [a[2], b[2], c[2]];
    const i0 = Math.max(0, Math.ceil((minOf(xs) - x0) / step)), i1 = Math.min(nx - 1, Math.floor((maxOf(xs) - x0) / step));
    const j0 = Math.max(0, Math.ceil((minOf(zs) - z0) / step)), j1 = Math.min(nz - 1, Math.floor((maxOf(zs) - z0) / step));
    if (i1 < i0 || j1 < j0) continue;
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    if (Math.abs(d) < 1e-9) continue;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const gx = x0 + step * i, gz = z0 + step * j;
      const l1 = ((b[2] - c[2]) * (gx - c[0]) + (c[0] - b[0]) * (gz - c[2])) / d, l2 = ((c[2] - a[2]) * (gx - c[0]) + (a[0] - c[0]) * (gz - c[2])) / d;
      if (l1 >= -1e-6 && l2 >= -1e-6 && l1 + l2 <= 1 + 1e-6) mask[j * nx + i] = 1;
    }
  }
  return mask;
}

// each grid point's distance (in steps) to the nearest masked point: a two-pass chamfer (3-4)
function distance(mask, nx, nz) {
  const d = Float64Array.from(mask, (m) => (m ? 0.0 : 1e9));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let v = d[j * nx + i];
    if (i > 0) v = Math.min(v, d[j * nx + i - 1] + 3);
    if (j > 0) {
      v = Math.min(v, d[(j - 1) * nx + i] + 3);
      if (i > 0) v = Math.min(v, d[(j - 1) * nx + i - 1] + 4);
      if (i < nx - 1) v = Math.min(v, d[(j - 1) * nx + i + 1] + 4);
    }
    d[j * nx + i] = v;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) {
    let v = d[j * nx + i];
    if (i < nx - 1) v = Math.min(v, d[j * nx + i + 1] + 3);
    if (j < nz - 1) {
      v = Math.min(v, d[(j + 1) * nx + i] + 3);
      if (i < nx - 1) v = Math.min(v, d[(j + 1) * nx + i + 1] + 4);
      if (i > 0) v = Math.min(v, d[(j + 1) * nx + i - 1] + 4);
    }
    d[j * nx + i] = v;
  }
  return d.map((x) => x / 3.0);
}

// the highest of the ground's faces over x, z, or null
function highest(ground, x, z) {
  let best = null;
  for (const k of ground.bin(x, z)) { const y = atTri(ground.tris[k], x, z, 0.0, 1e9); if (y !== null && (best === null || y > best)) best = y; }
  return best;
}

// the band of water ground round the land: [triangles, the drawn bed's strips]
function waterBand(land, scale, reach, ground) {
  const step = WATER_CELL * scale, pts = land.flat(), pad = (BAND + 2 * WATER_CELL) * scale;
  const x0 = minOf(pts.map((p) => p[0])) - pad, z0 = minOf(pts.map((p) => p[2])) - pad;
  const nx = Math.trunc((maxOf(pts.map((p) => p[0])) + pad - x0) / step) + 1, nz = Math.trunc((maxOf(pts.map((p) => p[2])) + pad - z0) / step) + 1;
  const mask = landMask(land, x0, z0, step, nx, nz), d = distance(mask, nx, nz).map((x) => x * WATER_CELL);
  const shore = SHORE * scale + SEA_Y, h = d.map((x) => shore - Math.min(DEPTH, x * SLOPE) * scale), hv = h.slice();
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!mask[j * nx + i]) continue;
    const y = highest(ground, x0 + step * i, z0 + step * j);
    if (y !== null) { h[j * nx + i] = y; hv[j * nx + i] = Math.min(hv[j * nx + i], y - BED_UNDER * scale); }
  }
  const tris = [], st = [];
  const at = (j, i) => npt([x0 + step * i, h[j * nx + i], z0 + step * j]), atv = (j, i) => npt([x0 + step * i, hv[j * nx + i], z0 + step * j]);
  const uv = (p) => [npRound(p[0] / (40.0 * scale), 4), npRound(p[2] / (40.0 * scale), 4)];
  for (let j = 0; j < nz - 1; j++) {
    let run = [];
    for (let i = 0; i < nx; i++) {
      const c = i < nx - 1 ? [[j, i], [j, i + 1], [j + 1, i + 1], [j + 1, i]] : null;
      if (c && c.every(([a, b]) => d[a * nx + b] <= reach) && !c.every(([a, b]) => mask[a * nx + b])) {
        const v = c.map(([a, b]) => at(a, b));
        tris.push([v[0], v[1], v[2]], [v[0], v[2], v[3]]);
        const wv = c.map(([a, b]) => atv(a, b));
        if (!run.length) run = [wv[0], wv[3]];
        run.push(wv[1], wv[2]);
      } else if (run.length) {
        st.push([BED_TEX, "BED", run.map((p) => [p, uv(p)])]);
        run = [];
      }
    }
  }
  return [tris, st];
}

// a wall at the foot of every steep face, facing away from it
function cliffWalls(steep) {
  const key = (p) => [rnd(p, 0, 1), rnd(p, 1, 1), rnd(p, 2, 1)];
  const ek = (a, b) => [key(a), key(b)].sort(cmpTuple).join("|"), edges = new Map();
  for (const t of steep) for (let i = 0; i < 3; i++) { const k = ek(t[i], t[(i + 1) % 3]); edges.set(k, (edges.get(k) ?? 0) + 1); }
  const out = [];
  for (const t of steep) {
    if (minOf(t.map((p) => p[1])) < SEA_Y) continue;
    const order = [0, 1, 2].sort((a, b) => t[a][1] - t[b][1] || a - b);
    let p = t[order[0]], q = t[order[1]];
    const r = t[order[2]];
    if ((edges.get(ek(p, q)) ?? 0) > 1) continue;
    const dx = q[0] - p[0], dz = q[2] - p[2], ln = pyHypot(dx, dz);
    if (ln < 0.5) continue;
    if ((r[0] - (p[0] + q[0]) / 2) * dz / ln + (r[2] - (p[2] + q[2]) / 2) * -dx / ln > 0) [p, q] = [q, p];
    out.push([p, q]);
  }
  return simplify(out);
}

// an invisible floor in the land's holes
function holes(land, ground, scale) {
  const step = HOLE_CELL * scale, pts = land.flat();
  const x0 = minOf(pts.map((p) => p[0])), z0 = minOf(pts.map((p) => p[2]));
  const nx = Math.trunc((maxOf(pts.map((p) => p[0])) - x0) / step) + 2, nz = Math.trunc((maxOf(pts.map((p) => p[2])) - z0) / step) + 2;
  const mask = landMask(land, x0, z0, step, nx, nz), h = new Float64Array(nz * nx).fill(NaN);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (mask[j * nx + i]) {
    const y = highest(ground, x0 + step * i, z0 + step * j);
    if (y !== null) h[j * nx + i] = y;
  }
  const out = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = [[j, i], [j, i + 1], [j + 1, i + 1], [j + 1, i]];
    if (!c.every(([a, b]) => mask[a * nx + b]) || !c.some(([a, b]) => Number.isNaN(h[a * nx + b]))) continue;
    let y = Infinity, any = false;
    for (let a = Math.max(0, j - 3); a < Math.min(nz, j + 5); a++) for (let b = Math.max(0, i - 3); b < Math.min(nx, i + 5); b++) {
      const v = h[a * nx + b];
      if (!Number.isNaN(v)) { any = true; if (v < y) y = v; }
    }
    if (!any) continue;
    const v = c.map(([a, b]) => npt([x0 + step * b, Number.isNaN(h[a * nx + b]) ? y : h[a * nx + b], z0 + step * a]));
    out.push([v[0], v[1], v[2]], [v[0], v[2], v[3]]);
  }
  return out;
}

// each cliff wall turned to face the lower ground and topped under the cliff's top; seams with no cliff left out
function settleCliffs(walls, ground, step) {
  const out = [];
  for (const [floats, seg] of walls) {
    let [nx, nz, , , , top, bottom, ln] = floats, [x0, z0, x1, z1] = seg;
    const foot = bottom + WALL_DOWN, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, side = [], near = [];
    for (const sgn of [1, -1]) {
      const hs = CLIFF_PROBE.map((k) => highest(ground, mx + sgn * nx * k, mz + sgn * nz * k)).filter((x) => x !== null);
      side.push(hs.length ? maxOf(hs) : null);
      near.push(hs.length ? hs[0] : null);
    }
    let [front, back] = side;
    if (front !== null && back !== null && front > back) {
      [x0, z0, x1, z1] = [x1, z1, x0, z0];
      nx = -nx; nz = -nz;
      [front, back] = [back, front];
      near.reverse();
    }
    if (back === null) top = TALL;
    if (back !== null) {
      if (back - foot < step) continue;
      top = Math.min(top, Math.max(foot + CLIFF_MIN, (near[1] !== null ? near[1] : back) - CLIFF_BELOW));
    }
    out.push([[nx, nz, x0, z0, -(nx * x0 + nz * z0), top, bottom, ln], [x0, z0, x1, z1]]);
  }
  return out;
}

function seaPicture(img) {
  const px = img.px.slice();
  for (let i = 3; i < px.length; i += 4) px[i] = Math.min(255, SEA_ALPHA + Math.floor(img.px[i] / 3));
  return { ...img, px };
}
function faded(img, margin = FADE) {
  const { w, h } = img, px = img.px.slice();
  const ramp = (n) => Array.from({ length: n }, (_, k) => Math.min(1.0, Math.min(k + 0.5, n - k - 0.5) / (margin * n)));
  const rh = ramp(h), rw = ramp(w);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const o = (j * w + i) * 4 + 3; px[o] = Math.trunc(img.px[o] * (rh[j] * rw[i])); }
  return { ...img, px };
}

// the convex outline of points (x, z), counter-clockwise, by the monotone chain
function hull(points) {
  const m = new Map();
  for (const [x, z] of points) { const p = [roundTo(x, 2), roundTo(z, 2)]; m.set(p.join(), p); }
  const pts = [...m.values()].sort(cmpTuple);
  if (pts.length < 3) return pts;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

// the props' collision: a round one a pole, any other walls along its outline: [poles, walls]
function poles(props, scale, ground) {
  const out = [], walls = [];
  for (const group of components(props, 0.1)) {
    const p = group.flatMap((k) => props[k]), ys = p.map((q) => q[1]), lo = minOf(ys), hi = maxOf(ys);
    const low = p.filter((q) => q[1] <= lo + POLE_LOW * (hi - lo)), c = pm.mean(low.map((q) => [q[0], q[2]]));
    const r = maxOf(low.map((q) => pm.hypot(q[0] - c[0], q[2] - c[1]))), under = ground.height(c[0], c[1], lo, 1e9);
    if (hi - lo <= 2.0 * scale || r < 1.0 || (under !== null && lo - under > PROP_AIR * scale)) continue;
    const h = hull(low.map((q) => [q[0], q[2]]));
    const area = h.length >= 3 ? 0.5 * Math.abs(psum(h.map((_, i) => h[i][0] * h.at(i - 1)[1] - h.at(i - 1)[0] * h[i][1]))) : 0.0;
    if (area >= POLE_ROUND * Math.PI * r * r) {
      if (r >= POLE_MIN * scale) out.push([c[0], c[1], r, hi, lo - WALL_DOWN]);
      continue;
    }
    h.forEach((a, i) => {
      const b = h[(i + 1) % h.length], dx = b[0] - a[0], dz = b[1] - a[1], ln = pyHypot(dx, dz);
      if (ln < 0.5) return;
      const nx = dz / ln, nz = -dx / ln;
      walls.push([[nx, nz, a[0], a[1], -(nx * a[0] + nz * a[1]), hi, lo - WALL_DOWN, ln], [a[0], a[1], b[0], b[1]]]);
    });
  }
  return [out, walls];
}

// a sky dome of untextured vertices (a position, a colour) as domeFrom's sphere and picture
function skyOf(amo) {
  const pts = [], cols = [];
  for (let q = 0x40; q + 16 <= amo.length;) {
    const t = u32(amo, q), n = u32(amo, q + 4);
    if (t === 1 && 2 < n && n <= 255 && u32(amo, q + 8) === 0 && u32(amo, q + 12) === 0 && q + 16 + 32 * n <= amo.length) {
      const vs = Array.from({ length: n }, (_, k) => Array.from({ length: 8 }, (_, j) => f32(amo, q + 16 + 32 * k + 4 * j)));
      if (vs.every((v) => v[3] === 1.0 && v[7] === 1.0 && v.every(Number.isFinite))) {
        for (const v of vs) { pts.push(v.slice(0, 3)); cols.push(v.slice(4, 7)); }
        q += 16 + 32 * n;
        continue;
      }
    }
    q += 16;
  }
  if (!pts.length) throw new Error("the sky dome is not found");
  const [dome, picture] = domeFrom(pts, cols, SKY_RADIUS);
  return [dome, picture];
}

// the cloud ring round the sky, moved in to CLOUD_AT of its radius, and its pictures faded and brought down to SKY_PIC
function cloudRing(model, pics) {
  const cp = model.strips().flatMap(([, , pts]) => pts.map(([p]) => p));
  const clouds = strips(model, CLOUD_AT * SKY_RADIUS / maxOf(cp.map((p) => pm.hypot(p[0], p[2]))), [0, 0, 0]);
  return [clouds, pics.map((p) => resize(faded(p), SKY_PIC))];
}

export async function nmColdc(orig, exe, afs, scale = 2.5, fares = 185, minTripM = 250) {
  const g = header(exe, GROUND_HDR), w = header(exe, WALL_HDR), [, , , , cols, rows, , size] = g;
  const parts = bundle(await afs.get(883)), model = new Model(parts[5][2]);
  const raw = strips(model, 1.0, [0, 0, 0]);
  const landRaw = [...triangles(raw)].filter(([tex]) => !SEA_TEX.includes(tex)).map(([, , t]) => t);
  let island = null;
  for (const gr of components(landRaw)) {
    const p = gr.flatMap((k) => landRaw[k]), xs = p.map((q) => q[0]), zs = p.map((q) => q[2]);
    if (minOf(xs) <= ISLAND_AT[0] && ISLAND_AT[0] <= maxOf(xs) && minOf(zs) <= ISLAND_AT[1] && ISLAND_AT[1] <= maxOf(zs) && (island === null || gr.length > island.length)) island = gr;
  }
  if (island === null) throw new Error("no land under ISLAND_AT");
  const islandTris = island.map((k) => landRaw[k]), onIsland = new Ground(islandTris);
  const [lo, hi] = extent(islandTris.flat(), scale), offset = placeOf(g, lo, hi);
  offset[1] = SEA_Y;
  const pad = 2 * (BAND + 2 * WATER_CELL) * scale;
  for (const [axis, n] of [[0, cols], [2, rows]]) if (hi[axis] - lo[axis] + pad > (n - 4) * size) throw new Error("the island does not fit the ground grid");
  const stage = strips(model, scale, offset);
  const overIsland = (ps) => { const c = pm.mean(ps.map(([p]) => p)); return onIsland.height((c[0] - offset[0]) / scale, (c[2] - offset[2]) / scale, 0.0, 1e9) !== null; };
  const islandStrips = [], seaStrips = [];
  for (const s of stage) {
    if (SEA_TEX.includes(s[0])) { if (s[0] === SEA_TOP) seaStrips.push(s); continue; }
    if (overIsland(s[2])) islandStrips.push(s);
  }
  const islandScaled = islandTris.map((t) => t.map((p) => p.map((c, k) => roundTo(c * scale + offset[k], 3))));
  const islandKeys = new Set(islandScaled.flat().map((p) => round(p[0] * 10) + "," + round(p[2] * 10)));
  const nearIsland = (p) => [-1, 0, 1].some((i) => [-1, 0, 1].some((k) => islandKeys.has((round(p[0] * 10) + i) + "," + (round(p[2] * 10) + k))));
  const landUp = [], flat = [], steep = [], props = [], fields = [];
  for (const [tex, , t, n] of triangles(islandStrips)) {
    if (t.every(nearIsland)) {
      if (Math.abs(n[1]) > 0.05) landUp.push(t);
      if (Math.abs(n[1]) >= UP) flat.push(t);
      const ys = t.map((p) => p[1]);
      if (Math.abs(n[1]) < CLIFF_UP && maxOf(ys) - minOf(ys) >= CLIFF_MIN * scale) steep.push(t);
    } else {
      props.push(t);
      if (tex === FIELD_TEX && Math.abs(n[1]) >= UP) fields.push(t);
    }
  }
  const [waterTris, bed] = waterBand(islandScaled, scale, BAND + WATER_CELL, new Ground(landUp));
  landUp.push(...holes(islandScaled, new Ground(landUp), scale));
  const ground = new Ground([...landUp, ...waterTris]);
  const allGround = [...landUp.map((t) => [t, 0]), ...waterTris.map((t) => [t, WATER])], members = cells(allGround, g, "the island");
  const bottom = SEA_Y + (SHORE - Math.min(DEPTH, SLOPE * (BAND - 2 * WATER_CELL))) * scale;
  const deep = (p, q) => p[1] <= bottom && q[1] <= bottom;
  const [inner] = waterBand(islandScaled, scale, BAND, new Ground(landUp));
  const shore = SEA_Y + SHORE * scale + 0.5;
  const innerEdge = (p, q) => {
    if (p[1] > shore || q[1] > shore) return false;
    const mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2, dx = q[0] - p[0], dz = q[2] - p[2], ln = pyHypot(dx, dz) || 1.0;
    const nx = dz / ln * OUTSIDE, nz = -dx / ln * OUTSIDE;
    return [1, -1].every((sgn) => ground.height(mx + sgn * nx, mz + sgn * nz, shore + 500.0, 1000.0) !== null);
  };
  const walls = [...settleCliffs([...edgeWalls(ground, 3.0, (p, q) => !deep(p, q) && !innerEdge(p, q)), ...cliffWalls(steep)], ground, CLIFF_MIN * scale),
    ...edgeWalls(new Ground([...landUp, ...inner]), 0.75 * WATER_CELL * scale, deep).map(([f, seg]) => [[...f.slice(0, 5), TALL, ...f.slice(6)], seg])];
  const [poleList, propWalls] = poles(props, scale, ground);
  walls.push(...propWalls);
  const places = apart(reachable(spots(new Ground(flat), walls, scale), ground, walls, scale), FARE_GAP);
  if (!places.length) throw new Error("no place on the island a cab reaches");
  const village = islandStrips.filter(([tex]) => tex >= 20 && tex <= 24).flatMap(([, , ps]) => ps.map(([p]) => p));
  const toward = village.length ? pm.mean(village) : pm.mean(places);
  const fc = fields.map((t) => [psum(t.map((p) => p[0])) / 3, psum(t.map((p) => p[2])) / 3]);
  const clear = (p) => !fc.length || minOf(fc.map((f) => pm.hypot(f[0] - p[0], f[1] - p[2]))) >= FIELD_CLEAR;
  const starts = places.filter(clear);
  const [s] = startPose(starts.length ? starts : places, ground, toward, scale, { candidates: START_CANDIDATES, near: START_NEAR });
  const prm = params(fares, leastTrip(minTripM, flat), scale, s);

  const stagePics = textures(parts[6][2]);
  for (const k of SEA_TEX.slice(0, 2)) stagePics[k] = seaPicture(stagePics[k]);
  const [dome, domePic] = skyOf(parts[3][2]);
  const [clouds, cloudPics] = cloudRing(new Model(parts[1][2]), textures(parts[2][2]));
  const skyModel = new Model(parts[3][2]);
  const mc = pm.mean(skyModel.strips().filter(([, name]) => name.endsWith("_MOON")).flatMap(([, , ps]) => ps.map(([p]) => p)));
  const moon = strips(skyModel, MOON_AT * SKY_RADIUS / pm.norm(mc), [0, 0, 0]).filter(([, name]) => name.endsWith("_MOON"));
  const moonPics = textures(parts[4][2]).map((p) => resize(p, SKY_PIC));
  const pictures = [...stagePics, domePic, ...cloudPics, ...moonPics].map((p) => [p, modeOf(p)]);
  for (const k of SEA_TEX.slice(0, 2)) pictures[k] = [pictures[k][0], MODE_CLEAR];
  const k = stagePics.length;
  const sky = [...dome.map(([, name, st]) => [k, name, st]), ...clouds.map(([tex, name, st]) => [k + 1 + tex, name, st]),
    ...moon.map(([tex, name, st]) => [k + 1 + cloudPics.length + tex, name, st])];
  const groups = [[KIND_STAGE, [...islandStrips, ...bed]], [KIND_CLOUDS, seaStrips], [KIND_SKY, sky]];
  return writeFile(orig, g, w, allGround, members, (base) => modelBlob(groups, pictures, base, places, prm, { mip: [FIELD_TEX], texMax: 256 }), walls, poleList);
}

// ---------------------------------------------------------------- the GT ruined city (battle_coldc.py gt): SW_RUIN.BIN
const GT = { entry: 70, models: [[0, 1], [1, 1], [2, 0]], middle: [0.0, 0.0],
  ground: ["BBTWNB_GRA", "BBTWNB01_JIMEN", "BBTWNB01_MITI", "BBTWNB01_KABE", "BBTWNB01_TONNERU"], drawn: ["BBTWNB01_SORAMITI"],
  drop: ["BBTWNB_FIRE", "BBTWNB_KEM", "BBTWN_IF_SKY"] };
const EARTH = 882, LIFT = 10.0;
const pick = (name, names) => names.some((n) => name.startsWith(n));

// the bundle's plain models and picture sets, by their magic: [[[offset, end]] of the #AMOs, the same of the #AMTs]
function bundleParts(d) {
  const marks = [];
  for (let o = 0; o < d.length - 4; o += 16) {
    const m = String.fromCharCode(d[o], d[o + 1], d[o + 2], d[o + 3]);
    if (m === "#AMO" || m === "#AMT" || m === "#AMB" || m === "#AMM") marks.push([o, m]);
  }
  const spans = marks.map(([o, m], k) => [o, k + 1 < marks.length ? marks[k + 1][0] : d.length, m]);
  return [spans.filter(([, , m]) => m === "#AMO"), spans.filter(([, , m]) => m === "#AMT")];
}

export async function gtColdc(orig, exe, afs, scale = 2.5, fares = 185, minTripM = 250) {
  const st = GT, g = header(exe, GROUND_HDR), w = header(exe, WALL_HDR), [, , , , cols, rows, , size] = g;
  const d = await afs.get(st.entry), [amos, amts] = bundleParts(d), raw = [], used = new Map(), allPics = [];
  for (const [mi, ti] of st.models) {
    const model = new Model(d.subarray(amos[mi][0], amos[mi][1])), pics = textures(d.subarray(amts[ti][0], amts[ti][1]));
    for (const [tex, name, ps] of strips(model, 1.0, [0, 0, 0])) {
      if (pick(name, st.drop)) continue;
      const key = ti + "," + tex;
      if (!used.has(key)) { used.set(key, allPics.length); allPics.push(pics[tex]); }
      raw.push([used.get(key), name, ps]);
    }
  }
  const groundNames = [...st.ground, "RAMP"];
  const landRaw = [...triangles(raw)].filter(([, name]) => pick(name, groundNames)).map(([, , t]) => t);
  const [lo, hi] = extent(landRaw.flat(), scale), offset = placeOf(g, lo, hi);
  offset[1] = SEA_Y + LIFT * scale - lo[1];
  for (const [axis, n] of [[0, cols], [2, rows]]) if (hi[axis] - lo[axis] > (n - 4) * size) throw new Error("the stage does not fit the ground grid");
  const atScale = (p) => p.map((c, k) => roundTo(c * scale + offset[k], 3));
  const stage = raw.map(([tex, name, ps]) => [tex, name, ps.map(([p, uv]) => [atScale(p), uv])]);
  const landScaled = landRaw.map((t) => t.map(atScale)), onLand = new Ground(landScaled);
  const over = (t) => onLand.height(psum(t.map((p) => p[0])) / 3, psum(t.map((p) => p[2])) / 3, -1e9, 2e9) !== null;
  const landUp = [], flat = [], steep = [], props = [];
  for (const [, name, t, n] of triangles(stage)) {
    if (pick(name, groundNames)) {
      if (Math.abs(n[1]) > 0.05) landUp.push(t);
      if (Math.abs(n[1]) >= UP) flat.push(t);
      const ys = t.map((p) => p[1]);
      if (Math.abs(n[1]) < CLIFF_UP && maxOf(ys) - minOf(ys) >= CLIFF_MIN * scale) steep.push(t);
    } else if (over(t) && !pick(name, st.drawn)) props.push(t);
  }
  landUp.push(...holes(landScaled, new Ground(landUp), scale));
  const ground = new Ground(landUp), allGround = landUp.map((t) => [t, 0]), members = cells(allGround, g, "the stage");
  const walls = settleCliffs([...edgeWalls(ground), ...cliffWalls(steep)], ground, CLIFF_MIN * scale);
  const [poleList, propWalls] = poles(props, scale, ground);
  walls.push(...propWalls);
  const segs = propWalls.map(([, s]) => s);
  const inside = (p) => segs.filter(([x0, z0, x1, z1]) => (z0 > p[2]) !== (z1 > p[2]) && p[0] < x0 + (p[2] - z0) * (x1 - x0) / (z1 - z0)).length % 2 === 1;
  const found = spots(new Ground(flat), walls, scale).filter((p) => !inside(p));
  const places = apart(reachable(found, ground, walls, scale), FARE_GAP);
  if (!places.length) throw new Error("no place on the stage a cab reaches");
  const toward = [st.middle[0] * scale + offset[0], 0.0, st.middle[1] * scale + offset[2]];
  const [s] = startPose(places, ground, toward, scale, { candidates: START_CANDIDATES, near: START_NEAR });
  const prm = params(fares, leastTrip(minTripM, flat), scale, s);
  const earth = bundle(await afs.get(EARTH));
  const [dome, domePic] = skyOf(earth[3][2]);
  const [clouds, cloudPics] = cloudRing(new Model(earth[1][2]), textures(earth[2][2]));
  const pictures = [...allPics, domePic, ...cloudPics].map((p) => [p, modeOf(p)]);
  const k = allPics.length;
  const sky = [...dome.map(([, name, s2]) => [k, name, s2]), ...clouds.map(([tex, name, s2]) => [k + 1 + tex, name, s2])];
  const groups = [[KIND_STAGE, stage], [KIND_SKY, sky]];
  return writeFile(orig, g, w, allGround, members, (base) => modelBlob(groups, pictures, base, places, prm, { texMax: 256 }), walls, poleList);
}
