// Doom's first map in Crazy Taxi's Original mode, made from doom1.wad: COLDC2.BIN with the city's ground and walls replaced by
// the map's, and the map's model and textures in it. The mod's Python build tools (crazy-taxi/doom/tools: doom_wad.py,
// doom_coldc.py, doom_model.py, with tools/course_kit.py) done step for step, so the file is the build's byte for byte.
// No page code.
import { psum, hypot, floordiv, round, min, max, u16, i16, i32, u32, f32s, text, bits, Out } from "./py.js";

// ---------------------------------------------------------------- the map (doom_wad.py)
const SCALE_Y = 0.5, SCALE = 0.6, PLAYER_HEIGHT = 56, PLAYER_STEP = 24, RAMP_RUN = 3.0, DRIVE_STEP = 8, RAMP_MIN = 1.5;
const key = (...xs) => xs.map((x) => (Array.isArray(x) ? x.join(",") : x)).join("|");

function inside(poly, x, y, eps = 1e-9) {     // a convex polygon, any winding
  let sgn = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length];
    const cr = (c[0] - a[0]) * (y - a[1]) - (c[1] - a[1]) * (x - a[0]);
    if (Math.abs(cr) < eps) continue;
    if (sgn === 0) sgn = cr > 0 ? 1 : -1;
    else if ((cr > 0) !== (sgn > 0)) return false;
  }
  return true;
}

class Wad {
  constructor(d) {
    if (text(d, 0, 4) !== "IWAD") throw new Error("not a Doom WAD");
    this.d = d;
    const n = u32(d, 4), off = u32(d, 8);
    this.dir = Array.from({ length: n }, (_, i) => [[u32(d, off + 16 * i), u32(d, off + 16 * i + 4)], text(d, off + 16 * i + 8, 8)]);
  }
  lump(name, after) {
    const start = after ? this.dir.findIndex(([, k]) => k === after) + 1 : 0;
    for (const [[o, s], k] of this.dir.slice(start)) if (k === name) return this.d.subarray(o, o + s);
    throw new Error(`the WAD has no ${name}`);
  }
}

const each = (d, size, f) => Array.from({ length: Math.floor(d.length / size) }, (_, i) => f(size * i));

class DoomMap {
  constructor(wad, name) {
    const L = (k) => wad.lump(k, name);
    let d = L("VERTEXES");
    this.vertex = each(d, 4, (o) => [i16(d, o), i16(d, o + 2)]);
    const ld = L("LINEDEFS");
    this.line = each(ld, 14, (o) => Array.from({ length: 7 }, (_, k) => i16(ld, o + 2 * k)));
    const sd = L("SIDEDEFS");
    this.side = each(sd, 30, (o) => [i16(sd, o), i16(sd, o + 2), text(sd, o + 4, 8), text(sd, o + 12, 8), text(sd, o + 20, 8), u16(sd, o + 28)]);
    const sc = L("SECTORS");
    this.sector = each(sc, 26, (o) => [i16(sc, o), i16(sc, o + 2), text(sc, o + 4, 8), text(sc, o + 12, 8), i16(sc, o + 20), i16(sc, o + 22), i16(sc, o + 24)]);
    const sg = L("SEGS");
    this.seg = each(sg, 12, (o) => Array.from({ length: 6 }, (_, k) => i16(sg, o + 2 * k)));
    const ss = L("SSECTORS");
    this.subsector = each(ss, 4, (o) => [i16(ss, o), i16(ss, o + 2)]);
    const nd = L("NODES");
    this.node = each(nd, 28, (o) => [...Array.from({ length: 12 }, (_, k) => i16(nd, o + 2 * k)), u16(nd, o + 24), u16(nd, o + 26)]);
    const th = L("THINGS");
    this.thing = each(th, 10, (o) => Array.from({ length: 5 }, (_, k) => i16(th, o + 2 * k)));
    // the doors stand open, as Doom opens them
    const near = this.near();
    for (const [, , , special, , rs, ls] of this.line) {
      if (special === 0 || rs < 0 || ls < 0) continue;
      const k = this.side[ls][5], sec = this.sector[k];
      if (sec[1] - sec[0] < PLAYER_HEIGHT && near.get(k)?.size) {
        const top = min([...near.get(k)].map((n) => this.sector[n][1])) - 4;
        if (top - sec[0] >= PLAYER_HEIGHT) this.sector[k] = [sec[0], top, ...sec.slice(2)];
      }
    }
  }
  near() {          // sector -> the sectors across its two-sided lines
    const near = new Map();
    const add = (a, b) => { if (!near.has(a)) near.set(a, new Set()); near.get(a).add(b); };
    for (const [, , , , , rs, ls] of this.line) {
      if (rs >= 0 && ls >= 0) {
        const a = this.side[rs][5], b = this.side[ls][5];
        add(a, b);
        add(b, a);
      }
    }
    return near;
  }
  segSector(k) { return this.side[this.line[this.seg[k][3]][5 + this.seg[k][4]]][5]; }
  floorPieces() {
    if (this._pieces) return this._pieces;
    const xs = this.vertex.map((v) => v[0]), ys = this.vertex.map((v) => v[1]);
    const big = [[min(xs) - 64, min(ys) - 64], [max(xs) + 64, min(ys) - 64], [max(xs) + 64, max(ys) + 64], [min(xs) - 64, max(ys) + 64]];
    const out = [];
    const clip = (poly, px, py, dx, dy, right) => {
      const side = (p) => { const s = (p[0] - px) * dy - (p[1] - py) * dx; return right ? s : -s; };
      const res = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
        if (sa >= 0) res.push(a);
        if ((sa > 0 && sb < 0) || (sa < 0 && sb > 0)) {
          const t = sa / (sa - sb);
          res.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
        }
      }
      return res;
    };
    const walk = (n, poly) => {
      if (n & 0x8000) {
        const [cnt, first] = this.subsector[n & 0x7FFF];
        for (let g = first; g < first + cnt; g++) {
          const v1 = this.vertex[this.seg[g][0]], v2 = this.vertex[this.seg[g][1]];
          poly = clip(poly, v1[0], v1[1], v2[0] - v1[0], v2[1] - v1[1], true);
          if (poly.length < 3) return;
        }
        out.push([this.segSector(first), poly]);
        return;
      }
      const nd = this.node[n], [x, y, dx, dy] = nd;
      walk(nd[12], clip(poly, x, y, dx, dy, true));
      walk(nd[13], clip(poly, x, y, dx, dy, false));
    };
    walk(this.node.length - 1, big);
    return (this._pieces = out);
  }
  rampKeys() {
    if (!this._rampKeys) this._rampKeys = new Set(this.ramps().map((r) => key(r[0], r[1], r[2], r[3])));
    return this._rampKeys;
  }
  riserKind(p, q, lo, hi) {
    if (hi - lo <= DRIVE_STEP && !this.rampKeys().has(key(p, q, lo, hi))) return "step";
    if (hi - lo > PLAYER_STEP) return "solid";
    return this.rampKeys().has(key(p, q, lo, hi)) ? "ramp" : "solid";
  }
  risers() {
    const out = [];
    for (const [v1, v2, , , , rs, ls] of this.line) {
      const a = this.vertex[v1], b = this.vertex[v2];
      for (const [sd, other] of [[rs, ls], [ls, rs]]) {
        if (sd < 0 || other < 0) continue;
        const s = this.side[sd], sec = this.sector[s[5]], o = this.sector[this.side[other][5]];
        if (0 < o[0] - sec[0] && o[0] - sec[0] <= PLAYER_STEP) {
          const [p, q] = sd === rs ? [a, b] : [b, a];
          out.push([p, q, sec[0], o[0], s[5], this.side[other][5]]);
        }
      }
    }
    return out;
  }
  ramps() {
    if (this._ramps) return this._ramps;
    const pieces = new Map();
    for (const [sec, poly] of this.floorPieces()) { if (!pieces.has(sec)) pieces.set(sec, []); pieces.get(sec).push(poly); }
    const near = this.near(), risers = this.risers();
    const upFrom = new Set(), downTo = new Set();
    for (const [, , , , sec, up] of risers) { upFrom.add(sec); downTo.add(up); }
    const best = new Map(), spare = new Map();        // key -> [key parts, [ln, ramp]]
    for (const [p, q, lo, hi, sec, up] of risers) {
      const island = (near.get(up)?.size ?? 0) < 2;
      const stairs = !(island || (!downTo.has(sec) && !upFrom.has(up))) || (hi - lo <= DRIVE_STEP && !island);
      const dx = q[0] - p[0], dy = q[1] - p[1], ln = hypot(dx, dy);
      if (ln < 1e-6) continue;
      const nx = dy / ln, ny = -dx / ln, r = hi - lo;
      let depth = RAMP_RUN * r;
      for (const f of [0.15, 0.5, 0.85]) {
        const mx = p[0] + dx * f, my = p[1] + dy * f;
        let d = 0.0;
        while (d < RAMP_RUN * r && (pieces.get(sec) ?? []).some((poly) => inside(poly, mx + nx * (d + 0.5), my + ny * (d + 0.5)))) d += 1.0;
        if (d < depth) depth = d;
      }
      const into = stairs ? best : spare;
      const parts = hi - lo > DRIVE_STEP || island ? [up, sec] : [up, sec, p, q];
      const k = key(...parts);
      if (depth >= RAMP_MIN * r && ln > (into.has(k) ? into.get(k)[1][0] : 0)) {
        into.set(k, [into.get(k)?.[0] ?? parts, [ln, [p, q, lo, hi, sec, depth, [nx, ny]]]]);
      }
    }
    const root = new Map();
    const find = (a) => {
      if (!root.has(a)) root.set(a, a);
      while (root.get(a) !== a) { root.set(a, root.get(root.get(a))); a = root.get(a); }
      return a;
    };
    const doomEdges = [];
    for (const [, , flags, , , rs, ls] of this.line) {
      if (rs < 0 || ls < 0 || flags & 1) continue;
      const a = this.side[rs][5], b = this.side[ls][5];
      const [fa, ca] = this.sector[a], [fb, cb] = this.sector[b];
      const door = ca - fa < PLAYER_HEIGHT || cb - fb < PLAYER_HEIGHT;
      if (Math.abs(fa - fb) > PLAYER_STEP || !(door || Math.min(ca, cb) - Math.max(fa, fb) >= PLAYER_HEIGHT)) continue;
      doomEdges.push([a, b]);
      if (Math.abs(fa - fb) <= DRIVE_STEP) root.set(find(a), find(b));
    }
    for (const [parts] of best.values()) root.set(find(parts[0]), find(parts[1]));
    for (const [a, b] of doomEdges) {
      if (find(a) === find(b)) continue;
      const k = spare.has(key(a, b)) ? key(a, b) : key(b, a);
      const c = spare.get(k);
      if (c && (near.get(c[0][0])?.size ?? 0) >= 2) {
        best.set(k, c);
        root.set(find(a), find(b));
      }
    }
    this._ramps = [...best.values()].map(([, v]) => v[1]);
    this.rampUpper = new Map();
    for (const [parts, v] of best.values()) this.rampUpper.set(key(v[1][0], v[1][1]), parts[0]);
    return this._ramps;
  }
  upperKind(sec, o, sky = false) {
    if (o[1] - o[0] < PLAYER_HEIGHT) return "door";
    if (o[1] - sec[0] < PLAYER_HEIGHT) return "solid";
    return sky ? "sky" : "upper";
  }
  // every wall face: [x1, y1, x2, y2, bottom, top, texture, sector, kind, xoff, yoff]
  faces() {
    const out = [];
    for (const [v1, v2, flags, , , rs, ls] of this.line) {
      const a = this.vertex[v1], b = this.vertex[v2];
      for (const [sd, other] of [[rs, ls], [ls, rs]]) {
        if (sd < 0) continue;
        const s = this.side[sd], sec = this.sector[s[5]];
        const [p, q] = sd === rs ? [a, b] : [b, a];
        const f = (bottom, top, tex, kind) => out.push([p[0], p[1], q[0], q[1], bottom, top, tex, s[5], kind, s[0], s[1]]);
        if (other < 0) f(sec[0], sec[1], s[4], "solid");
        else {
          const o = this.sector[this.side[other][5]];
          if (o[0] > sec[0]) f(sec[0], o[0], s[3], this.riserKind(p, q, sec[0], o[0]));
          if (o[1] < sec[1]) f(o[1], sec[1], s[2], this.upperKind(sec, o, "F_SKY1" === sec[3].toUpperCase() && sec[3].toUpperCase() === o[3].toUpperCase()));
          if (flags & 1) f(sec[0], sec[1], "-", "solid");
        }
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------- the course kit (tools/course_kit.py)
const LOAD = 0x0CB40000, FIRST_TEX = 1975;
const vertex = (out, x, y, z, nx, ny, nz, u, v) => out.u32(bits(x) | 1).f32(y, z, nx, ny, nz, u).u32(bits(v) | 1);

const cmp = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1; return a.length - b.length; };
const eq = (a, b) => cmp(a, b) === 0;

function stripify(tris) {
  const edge = new Map();
  tris.forEach((t, n) => {
    for (const e of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
      const lo = cmp(e[1], e[0]) < 0 ? e[1] : e[0], hi = cmp(e[1], e[0]) > 0 ? e[1] : e[0];
      const k = key(lo, hi);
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
        const lo = cmp(b, a) < 0 ? b : a, hi = cmp(b, a) > 0 ? b : a;
        const nxt = (edge.get(key(lo, hi)) ?? []).find((m) => !seen.has(m) && !done[m]);
        if (nxt === undefined) break;
        seen.add(nxt);
        st.push(tris[nxt].filter((v) => !eq(v, a) && !eq(v, b))[0]);
      }
      if (best === null || st.length > best[0].length) best = [st, seen];
    }
    for (const m of best[1]) done[m] = true;
    out.push(best[0]);
  }
  return out;
}

function twiddle(x, y, nbits) {
  let i = 0;
  for (let k = 0; k < nbits; k++) i |= (((x >> k) & 1) << (2 * k + 1)) | (((y >> k) & 1) << (2 * k));
  return i;
}

const f32 = (x) => Math.fround(x);
function groundTest(s, x, z) {      // GetCollision2DHeight's tests on the record's own (single precision) corners
  const dx = [s[5] - x, s[8] - x, s[11] - x, s[14] - x], dz = [s[7] - z, s[10] - z, s[13] - z, s[16] - z];
  return dx[0] * dz[1] - dz[0] * dx[1] >= 0 && dx[1] * dz[2] - dz[1] * dx[2] >= 0
    && dz[3] * dx[2] - dx[3] * dz[2] >= 0 && dz[0] * dx[3] - dx[0] * dz[3] >= 0;
}

function surface(tri, kind = 0) {
  const [a, b, c] = tri, u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]);
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (n[1] < 0) n = n.map((t) => -t);
  const length = Math.sqrt(psum(n.map((t) => t * t)));
  n = n.map((t) => t / length);
  const d = -(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]);
  for (const corners of [[a, b, c, c], [a, c, b, b]]) {
    const radius = max(corners.map((p) => hypot(p[0] - a[0], p[2] - a[2]))) + 1.0;
    const floats = [n[0], n[1], n[2], d, radius, ...corners.flat()].map(f32);
    if (groundTest(floats, (a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)) return new Out().f32(...floats).i32(kind, 4).done();
  }
  throw new Error("a triangle of the map fails the game's own ground test");
}

function putWalls(b, view, w, walls, wa, at0) {
  const [wx, wz, , , wcols, wrows, , size] = w;
  let at = at0;
  const ptr = [];
  for (const [floats] of walls) {
    floats.forEach((x, i) => view.setFloat32(at + 4 * i, x, true));
    ptr.push(LOAD + at);
    at += 32;
  }
  const cells = new Map();
  walls.forEach(([, [ax, az, bx, bz]], k) => {
    for (let cz = Math.floor(Math.min(az, bz) / size) - 1; cz < Math.floor(Math.max(az, bz) / size) + 2; cz++) {
      for (let cx = Math.floor(Math.min(ax, bx) / size) - 1; cx < Math.floor(Math.max(ax, bx) / size) + 2; cx++) {
        if (wx <= cx && cx < wx + wcols && wz <= cz && cz < wz + wrows) {
          const c = key(cx, cz);
          if (!cells.has(c)) cells.set(c, [cx, cz, []]);
          cells.get(c)[2].push(k);
        }
      }
    }
  });
  for (const [cx, cz, ks] of [...cells.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    view.setUint16(at, ks.length, true);
    view.setUint16(at + 2, 0, true);
    ks.forEach((k, n) => view.setUint32(at + 4 + 4 * n, ptr[k], true));
    view.setUint32(wa + 4 * ((cz - wz) * wcols + (cx - wx)), LOAD + at, true);
    at += 4 + 4 * ks.length;
  }
  return at - at0;
}

// ---------------------------------------------------------------- the collision file (doom_coldc.py)
const EXE = 0x0C010000, GROUND_ARRAY = 0x0CDC1EC8, WALL_ARRAY = 0x0CE36B90, GROUND_HDR = 0x0C08F9B0, WALL_HDR = 0x0C08F9D0;
const MODEL_AT = 0x100000, WALLS_AT = 0x2A0000, CAMERA_ROOM = 75.0, START_CLEAR = 200.0;
const S = SCALE, SY = SCALE_Y;
const ct = (x, y) => [S * x, -S * y];
const triArea = (t) => Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[2][0] - t[0][0]) * (t[1][2] - t[0][2])) / 2;

function floorTriangles(pieces, sectors) {
  const out = [];
  for (const [sec, poly] of pieces) {
    const h = SY * sectors[sec][0], pts = poly.map(([px, py]) => [ct(px, py)[0], h, ct(px, py)[1]]);
    for (let k = 1; k < pts.length - 1; k++) {
      const t = [pts[0], pts[k], pts[k + 1]];
      if (triArea(t) > 0.5) out.push(t);
    }
  }
  return out;
}

function rampCorners(p, q, lo, hi, run, nx, ny) {
  const a = ct(p[0], p[1]), b = ct(q[0], q[1]), c2 = ct(q[0] + nx * run, q[1] + ny * run), d2 = ct(p[0] + nx * run, p[1] + ny * run);
  return [[a[0], SY * hi, a[1]], [b[0], SY * hi, b[1]], [c2[0], SY * lo, c2[1]], [d2[0], SY * lo, d2[1]]];
}

function rampTriangles(m) {
  const out = [];
  for (const [p, q, lo, hi, , run, [nx, ny]] of m.ramps()) {
    const [a, b, cc, dd] = rampCorners(p, q, lo, hi, run, nx, ny);
    for (const t of [[a, b, cc], [a, cc, dd]]) if (triArea(t) > 0.5) out.push(t);
  }
  return out;
}

function reachableSpots(m, start, step = 20.0, clearance = 14.0, spotClearance = 85.0, climb = 20.0, want = 400) {
  const pieces = m.floorPieces().map(([sec, poly]) => [sec, poly.map(([px, py]) => ct(px, py))]);
  const boxes = pieces.map(([, poly]) => [min(poly.map((p) => p[0])), max(poly.map((p) => p[0])), min(poly.map((p) => p[1])), max(poly.map((p) => p[1]))]);
  const heights = pieces.map(([sec]) => SY * m.sector[sec][0]);
  const xs = m.vertex.map((v) => ct(v[0], v[1])[0]), zs = m.vertex.map((v) => ct(v[0], v[1])[1]);
  const x0 = min(xs), x1 = max(xs), z0 = min(zs), z1 = max(zs);
  const nx = Math.trunc(floordiv(x1 - x0, step)) + 1, nz = Math.trunc(floordiv(z1 - z0, step)) + 1;
  const segs = m.faces().filter((w) => w[8] === "solid").map((w) => [...ct(w[0], w[1]), ...ct(w[2], w[3])]);
  const h = new Float64Array(nx * nz).fill(NaN), dist = new Float64Array(nx * nz).fill(1e18);
  const gx = Array.from({ length: nx }, (_, i) => x0 + i * step), gz = Array.from({ length: nz }, (_, j) => z0 + j * step);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = gx[i], z = gz[j];
    let best = null;
    pieces.forEach(([, poly], n) => {
      const [bx0, bx1, bz0, bz1] = boxes[n];
      if (bx0 <= x && x <= bx1 && bz0 <= z && z <= bz1 && inside(poly, x, z)) best = best === null ? heights[n] : Math.max(best, heights[n]);
    });
    if (best !== null) h[i * nz + j] = best;
  }
  for (const [ax, az, bx, bz] of segs) {
    const dx = bx - ax, dz = bz - az, ln2 = Math.max(dx * dx + dz * dz, 1e-9);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const t = Math.min(Math.max(((gx[i] - ax) * dx + (gz[j] - az) * dz) / ln2, 0.0), 1.0);
      const d = hypot(gx[i] - (ax + t * dx), gz[j] - (az + t * dz));
      if (d < dist[i * nz + j]) dist[i * nz + j] = d;
    }
  }
  const open = (i, j) => !Number.isNaN(h[i * nz + j]) && dist[i * nz + j] >= clearance;
  const si0 = round((start[0] - x0) / step), sj0 = round((start[1] - z0) / step);
  const cand = [];
  for (let i = Math.max(0, si0 - 6); i < Math.min(nx, si0 + 7); i++) for (let j = Math.max(0, sj0 - 6); j < Math.min(nz, sj0 + 7); j++) {
    if (open(i, j)) cand.push([Math.abs(i - si0) + Math.abs(j - sj0), i, j]);
  }
  if (!cand.length) throw new Error("no open floor near Doom's start");
  const [, si, sj] = cand.reduce((a, b) => (cmp(b, a) < 0 ? b : a));
  const seen = new Set([si * nz + sj]), todo = [[si, sj]];
  while (todo.length) {
    const [i, j] = todo.pop();
    for (const [ni, nj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      if (0 <= ni && ni < nx && 0 <= nj && nj < nz && !seen.has(ni * nz + nj) && open(ni, nj) && Math.abs(h[ni * nz + nj] - h[i * nz + j]) <= climb) {
        seen.add(ni * nz + nj);
        todo.push([ni, nj]);
      }
    }
  }
  const cells = [...seen].filter((c) => dist[c] >= spotClearance).sort((a, b) => a - b);
  const stride = Math.max(1, Math.floor(cells.length / want));
  return cells.filter((_, n) => n % stride === 0).map((c) => [gx[Math.floor(c / nz)], h[c], gz[c % nz]]);
}

function wallSurfaces(m) {
  const risers = new Set();
  for (const [v1, v2, , , , rs, ls] of m.line) {
    if (rs < 0 || ls < 0) continue;
    const a = m.vertex[v1], b = m.vertex[v2];
    for (const [sd, other] of [[rs, ls], [ls, rs]]) {
      const sec = m.sector[m.side[sd][5]], o = m.sector[m.side[other][5]];
      const [p, q] = sd === rs ? [a, b] : [b, a];
      if (o[0] > sec[0]) risers.add(key(p[0], p[1], q[0], q[1], sec[0], o[0]));
    }
  }
  const out = [];
  for (const [x1, y1, x2, y2, bottom, top, , , kind] of m.faces()) {
    if (kind !== "solid" || top <= bottom || risers.has(key(x1, y1, x2, y2, bottom, top))) continue;
    const [px, pz] = ct(x1, y1), [qx, qz] = ct(x2, y2), ln = hypot(qx - px, qz - pz);
    if (ln < 1e-6) continue;
    const yb = SY * bottom, yt = SY * top;
    const corners = [[px, yt, pz], [px, yb, pz], [qx, yb, qz], [qx, yt, qz]];
    const radius = max(corners.map((c) => Math.sqrt(psum([0, 1, 2].map((k) => (c[k] - corners[0][k]) * (c[k] - corners[0][k])))))) + 1.0;
    for (const sgn of [1.0, -1.0]) {
      const nx = sgn * (qz - pz) / ln, nz = -sgn * (qx - px) / ln, d = -(nx * px + nz * pz);
      out.push([new Out().f32(nx, 0.0, nz, d, radius, ...corners.flat()).i32(6, 4).done(), [Math.min(px, qx), Math.min(pz, qz), Math.max(px, qx), Math.max(pz, qz)]]);
    }
  }
  return out;
}

function solidWalls(m) {
  const out = [];
  for (const [x1, y1, x2, y2, bottom, top, , , kind] of m.faces()) {
    if (kind !== "solid") continue;
    const dx = x2 - x1, dy = y2 - y1, ln = hypot(dx, dy);
    if (ln < 1e-6) continue;
    const a = dy / ln, b = dx / ln, [px, pz] = ct(x1, y1), [qx, qz] = ct(x2, y2);
    out.push([[a, b, qx, qz, -(a * qx + b * qz), SY * top, SY * bottom - 5.0, ln * S], [px, pz, qx, qz]]);
  }
  return out;
}

function startRoom(m, p1) {
  const a = p1[2] * (Math.PI / 180), dx = Math.cos(a), dy = Math.sin(a), back = CAMERA_ROOM / S;
  const segs = m.faces().filter((w) => w[8] === "solid");
  const side = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const crosses = (p, q, a2, b2) => side(p, q, a2) * side(p, q, b2) < 0 && side(a2, b2, p) * side(a2, b2, q) < 0;
  for (let step = 0; step < 400; step += 4) {
    const x = p1[0] + dx * step, y = p1[1] + dy * step;
    if (!segs.some((s) => crosses([x, y], [x - dx * back, y - dy * back], [s[0], s[1]], [s[2], s[3]]))) return [x, y];
  }
  return [p1[0], p1[1]];
}

// ---------------------------------------------------------------- the model (doom_model.py)
const TILE = 1024.0, TEX_SIZE = 64, WALL_SIZE = 128, DOOR_GAP = PLAYER_HEIGHT;
const SKY = "SKY1", SKY_R = 3500.0, SKY_BELOW = -300.0, SKY_ABOVE = 1100.0, SKY_SIDES = 16, SKY_SKIRT = -3500.0, SKY_REPEAT = 8.0;
// cos and sin of the sky's 17 angles, and the light levels' brightness, as the build's maths library gives them
const SKY_COS = [1.0, 0.9238795325112867, 0.7071067811865476, 0.38268343236508984, 6.123233995736766e-17, -0.3826834323650897, -0.7071067811865475, -0.9238795325112867, -1.0, -0.9238795325112868, -0.7071067811865477, -0.38268343236509034, -1.8369701987210297e-16, 0.38268343236509, 0.7071067811865474, 0.9238795325112865, 1.0];
const SKY_SIN = [0.0, 0.3826834323650898, 0.7071067811865475, 0.9238795325112867, 1.0, 0.9238795325112867, 0.7071067811865476, 0.38268343236508984, 1.2246467991473532e-16, -0.38268343236508967, -0.7071067811865474, -0.9238795325112865, -1.0, -0.9238795325112866, -0.7071067811865477, -0.3826834323650904, -2.4492935982947064e-16];
const LUM = [0.45317850390631065, 0.5147416242336553, 0.5640646883949099, 0.6076369988265229, 0.6475744777433463, 0.684912166126832, 0.7202554001738432, 0.7539973380783009, 0.7864117820110352, 0.8176991924590782, 0.848011973754109, 0.8774694619916893, 0.9061673420813295, 0.934183845132572, 0.9615839839917126, 0.9884225403843545];

class Pictures {
  constructor(wad) {
    this.wad = wad;
    const pal = wad.lump("PLAYPAL");
    this.pal = Array.from({ length: 256 }, (_, i) => [pal[3 * i], pal[3 * i + 1], pal[3 * i + 2]]);
    const pn = wad.lump("PNAMES");
    this.pnames = Array.from({ length: i32(pn, 0) }, (_, i) => text(pn, 4 + 8 * i, 8).toUpperCase());
    this.defs = new Map();
    for (const lump of ["TEXTURE1", "TEXTURE2"]) {
      let t;
      try { t = wad.lump(lump); } catch { continue; }
      for (let i = 0; i < i32(t, 0); i++) {
        const o = i32(t, 4 + 4 * i);
        const patches = Array.from({ length: i16(t, o + 20) }, (_, k) => Array.from({ length: 5 }, (_, j) => i16(t, o + 22 + 10 * k + 2 * j)));
        this.defs.set(text(t, o, 8).toUpperCase(), [i16(t, o + 12), i16(t, o + 14), patches]);
      }
    }
    this.dir = new Map(wad.dir.map(([os, k]) => [k, os]));
    const names = wad.dir.map(([, k]) => k), a = names.indexOf("F_START"), b = names.indexOf("F_END");
    this.flats = new Map();
    for (const [[o, s], k] of wad.dir.slice(a + 1, b)) if (s === 4096) this.flats.set(k, wad.d.subarray(o, o + s));
  }
  patch(name) {
    const [o, s] = this.dir.get(name), d = this.wad.d.subarray(o, o + s);
    const w = i16(d, 0), h = i16(d, 2), px = Array.from({ length: w }, () => new Array(h).fill(null));
    for (let x = 0; x < w; x++) {
      let p = i32(d, 8 + 4 * x);
      while (d[p] !== 0xFF) {
        const top = d[p], ln = d[p + 1];
        for (let k = 0; k < ln; k++) if (top + k < h) px[x][top + k] = d[p + 3 + k];
        p += ln + 4;
      }
    }
    return [w, h, px];
  }
  wall(name) {        // [width, height, rgb rows]
    const [w, h, patches] = this.defs.get(name.toUpperCase());
    const img = new Uint8Array(w * h * 3);
    for (const [ox, oy, pi] of patches) {
      const [pw, ph, pp] = this.patch(this.pnames[pi]);
      for (let x = 0; x < pw; x++) for (let y = 0; y < ph; y++) {
        const v = pp[x][y];
        if (v !== null && 0 <= ox + x && ox + x < w && 0 <= oy + y && oy + y < h) img.set(this.pal[v], ((oy + y) * w + ox + x) * 3);
      }
    }
    return [w, h, img];
  }
  flat(name) {
    const d = this.flats.get(name.toUpperCase()), img = new Uint8Array(64 * 64 * 3);
    for (let i = 0; i < 4096; i++) img.set(this.pal[d[i]], 3 * i);
    return [64, 64, img];
  }
}

function buildFaces(m, pics) {
  const faces = [];
  for (const [sec, poly] of m.floorPieces()) {
    const sector = m.sector[sec], light = sector[4], pts = poly.map(([px, py]) => ct(px, py));
    for (const ceil of [false, true]) {
      const flat = ceil ? sector[3] : sector[2];
      if (ceil && flat.toUpperCase() === "F_SKY1") continue;
      if (ceil && sector[1] - sector[0] < DOOR_GAP) continue;
      if (!pics.flats.has(flat.toUpperCase())) continue;
      const h = SY * (ceil ? sector[1] : sector[0]), ny = ceil ? -1.0 : 1.0;
      const vs = pts.map(([x, z]) => [x, h, z, 0.0, ny, 0.0, x / (S * 64.0), -z / (S * 64.0)]);
      faces.push(["F:" + flat.toUpperCase(), light, Array.from({ length: vs.length - 2 }, (_, k) => [vs[0], vs[k + 1], vs[k + 2]])]);
    }
  }
  for (const [p, q, lo, hi, , run, [nx, ny]] of m.ramps()) {
    const sector = m.sector[m.rampUpper.get(key(p, q))];
    if (!pics.flats.has(sector[2].toUpperCase())) continue;
    const P = rampCorners(p, q, lo, hi, run, nx, ny);
    const e1 = [0, 1, 2].map((k) => P[1][k] - P[0][k]), e2 = [0, 1, 2].map((k) => P[3][k] - P[0][k]);
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const ln = Math.sqrt(psum(n.map((t) => t * t))) || 1.0;
    n = n.map((t) => t / ln);
    if (n[1] < 0) n = n.map((t) => -t);
    const vs = P.map(([x, y, z]) => [x, y, z, n[0], n[1], n[2], x / (S * 64.0), -z / (S * 64.0)]);
    faces.push(["F:" + sector[2].toUpperCase(), sector[4], [[vs[0], vs[1], vs[2]], [vs[0], vs[2], vs[3]]]]);
  }
  const own = new Map();
  for (const f of m.faces()) if (!["-", ""].includes(f[6]) && pics.defs.has(f[6].toUpperCase()) && !own.has(f[7])) own.set(f[7], f[6]);
  for (let [x1, y1, x2, y2, bottom, top, tex, sec, kind, xoff, yoff] of m.faces()) {
    if (kind === "sky" && ["-", ""].includes(tex) && own.has(sec)) [kind, tex] = ["upper", own.get(sec)];
    if (kind === "door" || kind === "sky") continue;
    if (["-", ""].includes(tex) || !pics.defs.has(tex.toUpperCase()) || top <= bottom) continue;
    const [tw, th] = pics.defs.get(tex.toUpperCase()), ln = hypot(x2 - x1, y2 - y1);
    if (ln < 1e-6) continue;
    const light = m.sector[sec][4], nx = (y2 - y1) / ln, nz = (x2 - x1) / ln;
    const [px, pz] = ct(x1, y1), [qx, qz] = ct(x2, y2);
    const u0 = xoff / tw, u1 = (xoff + ln) / tw, v0 = yoff / th, v1 = (yoff + (top - bottom)) / th;
    const yb = SY * bottom, yt = SY * top;
    const a = [px, yt, pz, nx, 0.0, nz, u0, v0], b = [qx, yt, qz, nx, 0.0, nz, u1, v0];
    const c = [qx, yb, qz, nx, 0.0, nz, u1, v1], d = [px, yb, pz, nx, 0.0, nz, u0, v1];
    faces.push(["W:" + tex.toUpperCase(), light, [[a, b, c], [a, c, d]]]);
  }
  return faces;
}

// a model's head: the centre and radius of its points
function bounds(pts) {
  const lo = [0, 1, 2].map((k) => min(pts.map((p) => p[k]))), hi = [0, 1, 2].map((k) => max(pts.map((p) => p[k])));
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  const r = max(pts.map((p) => Math.sqrt(psum([0, 1, 2].map((k) => (p[k] - c[k]) * (p[k] - c[k])))))) * 1.02;
  return [c, r];
}

function skyModel(slot) {
  const body = new Out(), pts = [];
  body.u32(0x50, 2 * (SKY_SIDES + 1));
  for (let i = 0; i <= SKY_SIDES; i++) {
    const x = SKY_R * SKY_COS[i], z = SKY_R * SKY_SIN[i], u = SKY_REPEAT * i / SKY_SIDES;
    for (const [y, v] of [[SKY_BELOW, 0.999], [SKY_ABOVE, 0.001]]) { vertex(body, x, y, z, 0.0, 1.0, 0.0, u, v); pts.push([x, y, z]); }
  }
  body.u32(0x50, 2 * (SKY_SIDES + 1));
  for (let i = 0; i <= SKY_SIDES; i++) {
    const x = SKY_R * SKY_COS[i], z = SKY_R * SKY_SIN[i], u = SKY_REPEAT * i / SKY_SIDES;
    for (const y of [SKY_SKIRT, SKY_BELOW]) { vertex(body, x, y, z, 0.0, 1.0, 0.0, u, 0.999); pts.push([x, y, z]); }
  }
  body.u32(0x50, 2 * (SKY_SIDES + 1));
  for (let i = 0; i <= SKY_SIDES; i++) {
    for (const [x, z] of [[SKY_R * SKY_COS[i], SKY_R * SKY_SIN[i]], [0.0, 0.0]]) {
      vertex(body, x, SKY_ABOVE, z, 0.0, 1.0, 0.0, SKY_REPEAT * i / SKY_SIDES, 0.001);
      pts.push([x, SKY_ABOVE, z]);
    }
  }
  const [c, r] = bounds(pts), b = body.done();
  return new Out().u32(1, 1).f32(...c, r)
    .u32(0x800000AC, 0x83000000, 0x2008245B, 0x4C000000).f32(...c, r).i32(FIRST_TEX + slot, -1)
    .f32(1.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0).u32(b.length).bytes(b).u32(0).done();
}

// Pillow's LANCZOS resize of an 8-bit RGB picture (ImagingResample: horizontal pass, then vertical, fixed-point coefficients)
const PRECISION_BITS = 32 - 8 - 2;
const sinc = (x) => (x === 0.0 ? 1.0 : Math.sin(x * Math.PI) / (x * Math.PI));
const lanczos = (x) => (-3.0 <= x && x < 3.0 ? sinc(x) * sinc(x / 3) : 0.0);
function coeffs(inSize, outSize) {
  const scale = inSize / outSize, filterscale = scale < 1.0 ? 1.0 : scale, support = 3.0 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1, bounds2 = [], kk = [];
  for (let xx = 0; xx < outSize; xx++) {
    const center = 0 + (xx + 0.5) * scale, ss = 1.0 / filterscale;
    let ww = 0.0;
    const xmin = Math.max(0, Math.trunc(center - support + 0.5));
    const xmax = Math.min(inSize, Math.trunc(center + support + 0.5)) - xmin;
    const k = new Array(ksize).fill(0);
    for (let x = 0; x < xmax; x++) { const w = lanczos((x + xmin - center + 0.5) * ss); k[x] = w; ww += w; }
    for (let x = 0; x < xmax; x++) if (ww !== 0.0) k[x] /= ww;
    kk.push(k.map((v) => (v < 0 ? Math.trunc(-0.5 + v * (1 << PRECISION_BITS)) : Math.trunc(0.5 + v * (1 << PRECISION_BITS)))));
    bounds2.push([xmin, xmax]);
  }
  return [bounds2, kk];
}
const clip8 = (ss) => Math.min(255, Math.max(0, ss >> PRECISION_BITS));
function resize(w, h, img, size) {
  if (w === size && h === size) return img;
  let cur = img, cw = w;
  const [bv, kv] = coeffs(h, size);
  const first = bv[0][0], last = bv[size - 1][0] + bv[size - 1][1];
  let rows = h, offset = 0;
  if (w !== size) {
    const [bh, kh] = coeffs(w, size);
    rows = last - first;
    const out = new Uint8Array(size * rows * 3);
    for (let yy = 0; yy < rows; yy++) for (let xx = 0; xx < size; xx++) {
      const [xmin, xmax] = bh[xx], k = kh[xx];
      for (let c = 0; c < 3; c++) {
        let ss = 1 << (PRECISION_BITS - 1);
        for (let x = 0; x < xmax; x++) ss += img[((yy + first) * w + x + xmin) * 3 + c] * k[x];
        out[(yy * size + xx) * 3 + c] = clip8(ss);
      }
    }
    cur = out; cw = size; offset = first;
  }
  if (h === size) return cur;
  const out = new Uint8Array(size * size * 3);
  for (let yy = 0; yy < size; yy++) for (let xx = 0; xx < size; xx++) {
    const ymin = bv[yy][0] - offset, ymax = bv[yy][1], k = kv[yy];
    for (let c = 0; c < 3; c++) {
      let ss = 1 << (PRECISION_BITS - 1);
      for (let y = 0; y < ymax; y++) ss += cur[((y + ymin) * cw + xx) * 3 + c] * k[y];
      out[(yy * size + xx) * 3 + c] = clip8(ss);
    }
  }
  return out;
}

// numpy's sum of 16 doubles (pairwise: eight running sums, then paired)
const sum16 = (a) => {
  const r = [a[0] + a[8], a[1] + a[9], a[2] + a[10], a[3] + a[11], a[4] + a[12], a[5] + a[13], a[6] + a[14], a[7] + a[15]];
  return ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
};
const rint = (x) => round(x);

function vqImage(w, h, img, size) {
  const a = resize(w, h, img, size), half = size / 2;
  const blocks = [];
  for (let by = 0; by < half; by++) for (let bx = 0; bx < half; bx++) {
    const b = [];
    for (const [dy, dx] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const o = ((2 * by + dy) * size + 2 * bx + dx) * 3;
      b.push(15, a[o] >> 4, a[o + 1] >> 4, a[o + 2] >> 4);
    }
    blocks.push(b);
  }
  const index = new Map();
  for (const b of blocks) if (!index.has(b.join())) index.set(b.join(), b);
  const uniq = [...index.values()].sort(cmp);
  const at = new Map(uniq.map((b, i) => [b.join(), i]));
  const inverse = blocks.map((b) => at.get(b.join()));
  const counts = new Array(uniq.length).fill(0);
  for (const i of inverse) counts[i]++;
  let book;
  if (uniq.length <= 256) book = uniq.map((b) => b.slice());
  else {
    const order = counts.map((c, i) => [c, i]).sort((p, q) => q[0] - p[0] || p[1] - q[1]).map(([, i]) => i);
    const cents = Array.from({ length: 256 }, (_, k) => uniq[order[Math.floor((k * order.length) / 256)]].slice());
    const d = new Float64Array(16);
    for (let it = 0; it < 8; it++) {
      const best = uniq.map((u) => {
        let bk = 0, bd = Infinity;
        for (let k = 0; k < 256; k++) {
          const c = cents[k];
          for (let t = 0; t < 16; t++) { const x = u[t] - c[t]; d[t] = x * x; }
          const s = sum16(d);
          if (s < bd) { bd = s; bk = k; }
        }
        return bk;
      });
      for (let k = 0; k < 256; k++) {
        let wsum = 0;
        const acc = new Array(16).fill(0);
        uniq.forEach((u, i) => { if (best[i] === k) { wsum += counts[i]; for (let t = 0; t < 16; t++) acc[t] += u[t] * counts[i]; } });
        if (wsum) cents[k] = acc.map((x) => x / wsum);
      }
    }
    book = cents.map((c) => c.map((x) => Math.min(15, Math.max(0, rint(x)))));
  }
  book = book.map((c) => c.map((x) => Math.min(15, Math.max(0, rint(x)))));
  const out = new Uint8Array(256 * 8 + half * half), view = new DataView(out.buffer);
  book.forEach((b, k) => { for (let t = 0; t < 4; t++) view.setUint16(k * 8 + 2 * t, (b[4 * t] << 12) | (b[4 * t + 1] << 8) | (b[4 * t + 2] << 4) | b[4 * t + 3], true); });
  const nearest = uniq.map((u) => {
    let bk = 0, bd = Infinity;
    book.forEach((c, k) => { let s = 0; for (let t = 0; t < 16; t++) s += (u[t] - c[t]) ** 2; if (s < bd) { bd = s; bk = k; } });
    return bk;
  });
  const nbits = Math.log2(half);
  for (let n = 0; n < half * half; n++) out[2048 + twiddle(n % half, Math.floor(n / half), nbits)] = nearest[inverse[n]];
  return out;
}

function buildModel(m, pics, base, spots) {
  const faces = buildFaces(m, pics);
  const keys = [...new Set(faces.map(([k]) => k))].sort();
  const skySlot = keys.length;
  keys.push("S:" + SKY);
  const index = new Map(keys.map((k, i) => [k, i]));
  const sky = skyModel(skySlot);
  const tiles = new Map();
  for (const [k, light, tris] of faces) {
    for (const t of tris) {
      const cx = psum(t.map((v) => v[0])) / 3.0, cz = psum(t.map((v) => v[2])) / 3.0;
      const lvl = Math.min(15, Math.max(0, Math.floor(light / 16)));
      const tk = key(Math.floor(cx / TILE), Math.floor(cz / TILE));
      if (!tiles.has(tk)) tiles.set(tk, [[Math.floor(cx / TILE), Math.floor(cz / TILE)], new Map()]);
      const recs = tiles.get(tk)[1], rk = key(k, lvl);
      if (!recs.has(rk)) recs.set(rk, [k, lvl, []]);
      recs.get(rk)[2].push(t);
    }
  }
  const models = [];
  for (const [, recs] of [...tiles.values()].sort((p, q) => cmp(p[0], q[0]))) {
    const parts = [], ptsAll = [];
    const sorted = [...recs.values()].sort((p, q) => (p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : p[1] - q[1]));
    for (const [k, lvl, tris] of sorted) {
      const body = new Out(), pts = [];
      for (const st of stripify(tris)) {
        body.u32(0x50, st.length);
        for (const v of st) { vertex(body, ...v); pts.push(v.slice(0, 3)); }
      }
      const [c, r] = bounds(pts), lum = LUM[lvl], b = body.done();
      parts.push(new Out().u32(0x800000AC, 0x83000000, 0x2008245B, 0x4C000000).f32(...c, r).i32(FIRST_TEX + index.get(k), -1)
        .f32(1.0, 1.0, lum, lum, lum, 0.0, 0.0, 0.0, 0.0).u32(b.length).bytes(b).done());
      ptsAll.push(...pts);
    }
    const [c, r] = bounds(ptsAll), model = new Out().u32(1, 1).f32(...c, r);
    for (const p of parts) model.bytes(p);
    models.push([model.u32(0).done(), c[0], c[2], recs.size]);
  }
  const nmap = models.length;
  models.push([sky, 0.0, 0.0, 1]);
  const al = (n) => (n + 31) & ~31;
  const tilesAt = 64;
  let at = al(tilesAt + 16 * models.length);
  const offs = models.map(([model]) => { const o = at; at = al(at + model.length); return o; });
  const tableAt = at, spotsAt = al(tableAt + 16 * keys.length), texAt = al(spotsAt + 12 * spots.length);
  const out = new Out().zeros(texAt), v = () => out.v;
  spots.forEach(([sx, sy, sz], n) => [sx, sy, sz].forEach((x, i) => v().setFloat32(spotsAt + 12 * n + 4 * i, x, true)));
  models.forEach(([model, cx, cz, n], i) => {
    out.b.set(model, offs[i]);
    v().setUint32(tilesAt + 16 * i, offs[i], true);
    v().setFloat32(tilesAt + 16 * i + 4, cx, true);
    v().setFloat32(tilesAt + 16 * i + 8, cz, true);
    v().setUint32(tilesAt + 16 * i + 12, n, true);
  });
  keys.forEach((k, i) => {
    const [kind, name] = [k.slice(0, 1), k.slice(2)];
    const [w, h, img] = kind === "F" ? pics.flat(name) : pics.wall(name);
    const size = kind === "F" ? TEX_SIZE : WALL_SIZE;
    const data = vqImage(w, h, img, size);
    [(size << 16) | size, (3 << 8) | 2, base + out.length, 0].forEach((x, j) => v().setUint32(tableAt + 16 * i + 4 * j, x >>> 0, true));
    out.bytes(data).zeros(al(out.length) - out.length);
  });
  "TUXR".split("").forEach((ch, i) => { out.b[i] = ch.charCodeAt(0); });
  [keys.length, tilesAt, tableAt, FIRST_TEX, models.length, spotsAt, spots.length, nmap].forEach((x, j) => v().setUint32(4 + 4 * j, x, true));
  return out.done();
}

// ---------------------------------------------------------------- COLDC2.BIN
// coldc2: the original COLDC2.BIN, exe: the original 1ST_READ.BIN, wad: doom1.wad's bytes
export function doomColdc(coldc2, exe, wad, mapName = "E1M1") {
  const b = coldc2.slice(), view = new DataView(b.buffer);
  const hdr = (at) => [...[0, 1, 2, 3, 4, 5, 6].map((k) => i32(exe, at - EXE + 4 * k)), f32s(exe, at - EXE + 28, 1)[0]];
  const g = hdr(GROUND_HDR), w = hdr(WALL_HDR);
  const [gx, gz, , , cols, rows, count, size] = g;
  const ga = GROUND_ARRAY - LOAD, wa = WALL_ARRAY - LOAD;
  const W = new Wad(wad), m = new DoomMap(W, mapName);
  const tris = [...floorTriangles(m.floorPieces(), m.sector), ...rampTriangles(m)];
  const members = new Map(), walled = new Map();
  const put = (map, cx, cz, t) => { const k = key(cx, cz); if (!map.has(k)) map.set(k, [cx, cz, []]); map.get(k)[2].push(t); };
  tris.forEach((tri, t) => {
    const xs = tri.map((p) => p[0]), zs = tri.map((p) => p[2]);
    for (let cz = Math.floor(min(zs) / size); cz <= Math.floor(max(zs) / size); cz++) {
      for (let cx = Math.floor(min(xs) / size); cx <= Math.floor(max(xs) / size); cx++) {
        if (!(gx <= cx && cx < gx + cols && gz <= cz && cz < gz + rows)) throw new Error("the map leaves the ground grid");
        put(members, cx, cz, t);
      }
    }
  });
  const wsurf = wallSurfaces(m);
  wsurf.forEach(([, [x0, z0, x1, z1]], t) => {
    for (let cz = Math.max(gz, Math.floor(z0 / size)); cz <= Math.min(gz + rows - 1, Math.floor(z1 / size)); cz++) {
      for (let cx = Math.max(gx, Math.floor(x0 / size)); cx <= Math.min(gx + cols - 1, Math.floor(x1 / size)); cx++) put(walled, cx, cz, t);
    }
  });
  const cells = new Map([...members.values(), ...walled.values()].map(([cx, cz]) => [key(cx, cz), [cx, cz]]));
  b.fill(0, 0, ga + 4 * count);
  for (let i = 0; i < w[6]; i++) view.setUint32(wa + 4 * i, 0, true);
  let at = 0x100;
  const where = tris.map((tri) => { b.set(surface(tri), at); at += 76; return LOAD + at - 76; });
  const wwhere = wsurf.map(([rec]) => { b.set(rec, at); at += 76; return LOAD + at - 76; });
  for (const [cx, cz] of [...cells.values()].sort(cmp)) {
    const v = (members.get(key(cx, cz))?.[2] ?? []).map((t) => where[t]), wv = (walled.get(key(cx, cz))?.[2] ?? []).map((t) => wwhere[t]);
    view.setFloat32(at, cx * size, true);
    view.setFloat32(at + 4, cz * size, true);
    view.setUint16(at + 8, v.length + wv.length, true);
    view.setUint16(at + 10, v.length, true);
    [...v, ...wv].forEach((p, k) => view.setUint32(at + 12 + 4 * k, p, true));
    view.setUint32(ga + 4 * ((cz - gz) * cols + (cx - gx)), LOAD + at, true);
    at += 12 + 4 * (v.length + wv.length);
  }
  if (at > MODEL_AT) throw new Error("the map's surfaces run into its model");
  const p1 = m.thing.find((t) => t[3] === 1), st = ct(...startRoom(m, p1));
  const spots = reachableSpots(m, st).filter((q) => (q[0] - st[0]) ** 2 + (q[2] - st[1]) ** 2 > START_CLEAR ** 2);
  const blob = buildModel(m, new Pictures(W), LOAD + MODEL_AT, spots);
  if (MODEL_AT + blob.length > WALLS_AT) throw new Error("the map's model runs into its walls");
  b.set(blob, MODEL_AT);
  putWalls(b, view, w, solidWalls(m), wa, WALLS_AT);
  return b;
}

export const _ = { u16, floordiv };
