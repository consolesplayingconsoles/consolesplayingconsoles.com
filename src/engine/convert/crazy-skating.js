// Crazy Skating's files made from the player's own discs: Jet Set Radio's moves, skates and sounds, Sonic Adventure 2's board
// moves, board and sounds, and Crazy Taxi's fences as rails. The mod's Python build tools (crazy-taxi/crazy-skating/tools:
// jsr_moves.py, jsr_skates.py, ct_rails.py, sa2_moves.py, sa2_board.py, sounds.py) done step for step, so each file is the
// build's byte for byte. No page code.
import { psum, hypot, floordiv, round, min, max, u8, u16, i16, u32, i32, f32, f32s, text, same, bits, Out, join, aligned } from "./py.js";
import { prs } from "./files.js";
import { M, mul, mv, rx, ry, rz, ang, T3, norm, sub, dot, cross, ctRecord, ctPose, moveFile,
  CT_PARENT, ORDER, CT_PELVIS, STANDING, CT_ANKLE, CLEAR } from "./people.js";

const R3 = [0, 1, 2];
const range = (a, b) => Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i);

// ---------------------------------------------------------------- Jet Set Radio's moves (jsr_moves.py)
// Ereki's motions by the names the Jet Set Radio decomp's models.txt gives them: where each one's header is in erekidat.bin
const EREKI = {
  "Stand": 0x64328, "Skate Easy Left": 0x4dd04, "Skate Fast Left": 0x51944, "Coast": 0x5e0e4, "Brake Hard": 0x25130,
  "Jump Start": 0x43ac8, "Jump Up": 0x43f04, "Jump Down": 0x44148, "Land": 0x44974, "Trick Method Back Flip": 0x84d90,
  "Trick Flying Kite": 0x86798, "Slip": 0x2d020, "Fall Forward Hard Facing Back": 0x30a50, "Car Grab": 0x27500,
  "Grind Acid Soul Start": 0x86ec8, "Grind Acid Soul Balance": 0x88d1c, "Grind Acid Soul Jump": 0x8905c,
  "Wall Ride Right": 0x708c8, "Wall Ride Right Hold": 0x7151c, "Wall Ride Right Drop": 0x71aac, "Wall Ride Right Jump": 0x72144,
  "Wall Ride Left": 0x72e44, "Wall Ride Left Hold": 0x73a98, "Wall Ride Left Drop": 0x74028, "Wall Ride Left Jump": 0x746c0,
};
const MOVES = ["Stand", "Skate Easy Left", "Skate Fast Left", "Coast", "Brake Hard", "Jump Start", "Jump Up", "Jump Down", "Land",
  "Trick Method Back Flip", "Trick Flying Kite", "Slip", "Fall Forward Hard Facing Back", "Car Grab"];
const MOVES2 = ["Grind Acid Soul Start", "Grind Acid Soul Balance", "Grind Acid Soul Jump",
  "Wall Ride Right", "Wall Ride Right Hold", "Wall Ride Right Drop", "Wall Ride Right Jump",
  "Wall Ride Left", "Wall Ride Left Hold", "Wall Ride Left Drop", "Wall Ride Left Jump"];

// the file of PLAYER.AFS named `start` + `end`
function playerFile(afs, start, end = "dat.bin") {
  const n = u32(afs, 4);
  const ents = range(0, n).map((i) => [u32(afs, 8 + 8 * i), u32(afs, 12 + 8 * i)]);
  const names = u32(afs, ents[0][0] - 8);
  for (let i = 0; i < n; i++) {
    if (text(afs, names + 48 * i, 32) === start + end) return afs.subarray(ents[i][0], ents[i][0] + ents[i][1]);
  }
  throw new Error(`Jet Set Radio's PLAYER.AFS has no ${start}${end}`);
}

const JSR_TO_CT = [[-1, 0, 0], [0, 1, 0], [0, 0, -1]];
const JSR_NODE = { 15: 1, 8: 9, 1: 11, 14: 2, 13: 3, 12: 4, 11: 5, 10: 6, 9: 7, 7: 13, 6: 14, 5: 15, 4: 17, 3: 18, 2: 19 };
const JSR_ANKLES = [4, 7];
const JSR_LIMB = { 8: [1, 10], 14: [2, 3], 13: [3, 4], 11: [5, 6], 10: [6, 7], 7: [13, 14], 6: [14, 15], 4: [17, 18], 3: [18, 19] };

// a Ninja node tree, child first then sibling: [parent, position, angles, model, flags]
function tree(p, a, base = 0) {
  const nodes = [];
  const walk = (at, parent) => {
    while (at) {
      const o = at - base;
      const i = nodes.length;
      nodes.push([parent, f32s(p, o + 8, 3), [i32(p, o + 0x14), i32(p, o + 0x18), i32(p, o + 0x1c)], u32(p, o + 4), u32(p, o)]);
      walk(u32(p, o + 0x2c), i);
      at = u32(p, o + 0x30);
    }
  };
  walk(a, null);
  return nodes;
}

class Character {
  constructor(p) {
    if (!same(p, 0, "PLAY")) throw new Error("not a Jet Set Radio player file");
    this.p = p;
    const table = u32(p, 8);
    this.nodes = tree(p, u32(p, table + 4));
    this.motions = u32(p, table + 0x64);
  }
  number(offset) {
    for (let m = 0; m < Math.floor((this.p.length - this.motions) / 4); m++) {
      const at = u32(this.p, this.motions + 4 * m);
      if (!(0 < at && at < this.motions)) return null;
      if (at === offset) return m;
    }
    return null;
  }
  frames(m) { return u32(this.p, u32(this.p, this.motions + 4 * m)) >>> 16; }
  pose(m, frame) {
    const p = this.p, recs = u32(p, u32(p, this.motions + 4 * m) + 4), W = [];
    this.nodes.forEach(([parent, pos, turn], i) => {
      const flags = u32(p, recs + 16 * i), atPos = u32(p, recs + 16 * i + 4), atTurn = u32(p, recs + 16 * i + 8);
      if (flags & 1) pos = f32s(p, atPos + 12 * frame, 3);
      if (flags & 0x10) turn = R3.map((k) => i16(p, atTurn + 6 * frame + 2 * k));
      const m0 = (parent !== null ? W[parent] : new M()).T(pos);
      W.push(m0.Rot(rz(ang(turn[2]))).Rot(ry(ang(turn[1]))).Rot(rx(ang(turn[0]))));
    });
    return W.map((w) => new M(mul(mul(JSR_TO_CT, w.R), JSR_TO_CT), mv(JSR_TO_CT, w.t)));
  }
}

// a record of Crazy Taxi's bones for a posed frame: each bone the matching node's turn, a limb's direction its joints'
function retarget(n, K, node, limb, at = (j) => n[j].t, head = null) {
  const W = { 0: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] };
  const rec = Array.from({ length: 33 }, () => [0.0, 0.0, 0.0]);
  rec[1] = [1.0, 0.0, 0.0];
  rec[2] = [0.0, 1.0, 0.0];
  for (const b of ORDER.slice(1)) {
    let Wb = mul(n[node[b]].R, K[b]);
    if (b in limb) {
      const a = norm(sub(at(limb[b][1]), at(limb[b][0])));
      let y = R3.map((i) => Wb[i][1]);
      y = norm(sub(y, a.map((x) => x * dot(y, a))));
      Wb = T3([a, y, cross(a, y)]);
    }
    if (b === 1 && head) Wb = head(W, Wb);
    const L = mul(T3(W[CT_PARENT[b]]), Wb);
    W[b] = Wb;
    rec[1 + 2 * b] = R3.map((i) => L[i][0]);
    rec[2 + 2 * b] = R3.map((i) => L[i][1]);
  }
  return rec;
}

// the pelvis height: his lower ankle as far off the ground as theirs, and no joint lower than CLEAR
function lifted(rec, low, ankle0) {
  const w = ctPose(rec);
  const a = CT_ANKLE + (low - ankle0) - min([w[9].t[1], w[12].t[1]]);
  const b = CLEAR - min(ORDER.slice(1).map((k) => w[k].t[1]));
  return { w, y: b > a ? b : a };
}

function jsrMoves(play, motdc, names, first) {
  const c = new Character(play);
  const ref = ctPose(ctRecord(motdc, STANDING, 1));
  const stand = c.pose(c.number(EREKI.Stand), 0);
  const scale = CT_PELVIS / stand[1].t[1];
  const K = {};
  for (const [b, n] of Object.entries(JSR_NODE)) K[b] = mul(T3(stand[n].R), ref[b].R);
  const low = (W) => min(JSR_ANKLES.map((a) => W[a].t[1])) * scale;
  const ankle0 = low(stand);
  const clips = names.map((name) => {
    const motion = c.number(EREKI[name]);
    if (motion === null) throw new Error(`no motion of Ereki's is ${name}`);
    return range(0, c.frames(motion)).map((f) => {
      const n = c.pose(motion, f);
      const rec = retarget(n, K, JSR_NODE, JSR_LIMB);
      rec[0][1] = lifted(rec, low(n), ankle0).y;
      return rec;
    });
  });
  void first;
  return moveFile(clips, Out);
}

// ---------------------------------------------------------------- Jet Set Radio's skates (jsr_skates.py)
const SKIN = [0x8000002C, 0x83000000, 0x2009A452, 0x88000000, 0, 0.75];
const GFLAG = 0x50;

function vertices(p, model) {      // chunk 41: {index: [x, y, z, nx, ny, nz]}
  const q = u32(p, model);
  if (p[q] !== 41) throw new Error("not a skate's vertices");
  const first = u16(p, q + 4), count = u16(p, q + 6), out = new Map();
  for (let i = 0; i < count; i++) out.set(first + i, f32s(p, q + 8 + 24 * i, 6));
  return out;
}

function strips(body, textured, width) {   // a strip chunk's body: [[index, u, v], ...] a strip, and whether it winds back
  const v = u16(body, 0), out = [];
  let o = 2;
  for (let s = 0; s < (v & 0x3FFF); s++) {
    const ln = i16(body, o);
    o += 2;
    const idx = [];
    for (let i = 0; i < Math.abs(ln); i++) {
      const [u, w] = textured ? [i16(body, o + 2), i16(body, o + 4)] : [0, 0];
      idx.push([u16(body, o), u / 256.0, w / 256.0]);
      o += width + (i >= 2 ? 2 * (v >> 14) : 0);
    }
    out.push([idx, ln < 0]);
  }
  return out;
}

function skateGroups(p, model) {
  let q = u32(p, model + 4), colour = [1.0, 1.0, 1.0, 1.0];
  const out = [];
  while (p[q] !== 255) {
    const t = p[q];
    if (t < 8) q += 2;
    else if (t < 16) q += 4;
    else if (t < 32) {
      if (t & 1) colour = [p[q + 7] / 255.0, p[q + 6] / 255.0, p[q + 5] / 255.0, p[q + 4] / 255.0];
      q += 4 + 2 * u16(p, q + 2);
    } else if (t === 64 || t === 65) {
      const size = u16(p, q + 2);
      out.push([colour, t === 65, strips(p.subarray(q + 4, q + 4 + 2 * size), t === 65, t === 65 ? 6 : 2).map(([idx]) => idx)]);
      q += 4 + 2 * size;
    } else throw new Error(`chunk type ${t} in a skate`);
  }
  return out;
}

// a model in Crazy Taxi's flat format: the head, then a record and its strips a texture, then four zero bytes
function flatModel(groups, first, skin, rp, pts = groups.flatMap(([, data]) => data.pts)) {
  const lo = R3.map((k) => min(pts.map((q) => q[k]))), hi = R3.map((k) => max(pts.map((q) => q[k])));
  const c = R3.map((k) => (lo[k] + hi[k]) / 2);
  const r = max(pts.map((q) => Math.sqrt(psum(R3.map((k) => (q[k] - c[k]) * (q[k] - c[k])))))) * 1.02;
  const out = new Out().u32(1, 1).f32(...c, r);
  for (const [colour, data, tex] of groups) {
    const [pcw, isp, tsp, tcw, specular, ambient] = skin;
    out.u32(pcw, isp, tsp, tcw).f32(...c, r).i32(tex ?? first, specular).f32(ambient, ...colour, ...rp).u32(data.out.length).bytes(data.out.done());
  }
  return { model: join(out.done(), new Uint8Array(4)), lo, hi };
}

function stripData(list, at) {      // strips as the model draws them; at(i) the vertex [x, y, z, nx, ny, nz]
  const out = new Out(), pts = [];
  for (const idx of list) {
    out.u32(GFLAG, idx.length);
    for (const [i, u, w] of idx) {
      const [x, y, z, nx, ny, nz] = at(i);
      pts.push([x, y, z]);
      out.u32(bits(x) | 1).f32(y, z, nx, ny, nz, u, w);
    }
  }
  return { out, pts };
}

function skate(p, nodes, node) {
  const [, pos, turn, model, ] = nodes[node], own = vertices(p, model);
  let reach = new Map();
  if (!turn.some((x) => x)) {
    for (const [i, v] of vertices(p, nodes[nodes[node][0]][3])) reach.set(i, [v[0] - pos[0], v[1] - pos[1], v[2] - pos[2], ...v.slice(3)]);
  }
  const toCt = (v) => [-v[1], v[2], -v[0], -v[4], v[5], -v[3]];
  const groups = [];
  for (const [colour, textured, list] of skateGroups(p, model)) {
    if (!textured) continue;
    const kept = list.filter((idx) => idx.length >= 3 && idx.every(([i]) => own.has(i) || reach.has(i)));
    if (!kept.length) continue;
    groups.push([colour, stripData(kept, (i) => toCt(own.has(i) ? own.get(i) : reach.get(i)))]);
  }
  return flatModel(groups, 1940, SKIN, [0.0, 1.0, 1.0, 1.0]).model;
}

function playerTexture(x) {
  if (!same(x, 0, "PTEX")) throw new Error("not a player texture file");
  let q = u32(x, u32(x, u32(x, 8) + 4) + 8);
  if (same(x, q, "GBIX")) q += 8 + u32(x, q + 4);
  const pf = x[q + 8], dt = x[q + 9];
  if (!same(x, q, "PVRT") || dt !== 4 || u16(x, q + 12) !== 256 || u16(x, q + 14) !== 256) throw new Error("not the skates' texture");
  const size = 2048 + 1 + [2, 4, 8, 16, 32, 64, 128].reduce((n, s) => n + (s / 2) ** 2, 0);
  return [(128 << 16) | 128, (dt << 8) | pf, x.subarray(q + 16, q + 16 + size)];
}

function jsrSkates(afs) {
  const p = playerFile(afs, "ereki"), nodes = tree(p, u32(p, u32(p, 8) + 4));
  const [w0, w1, pixels] = playerTexture(playerFile(afs, "ereki", "txr.bin"));
  const right = aligned(skate(p, nodes, 4), 32), left = aligned(skate(p, nodes, 7), 32);
  const tableAt = 32 + right.length + left.length;
  return join(aligned(new Out().u32(0x53384B53, 32, 32 + right.length, 1, tableAt, 1940).done(), 32), right, left,
    aligned(new Out().u32(w0, w1, tableAt + 32, 0).done(), 32), aligned(pixels, 32));
}

// ---------------------------------------------------------------- Crazy Taxi's rails (ct_rails.py)
const LOAD = 0x0CB40000, EXE = 0x0C010000;
const CITIES = {
  arcade: ["COLDC1.BIN", "BINC1.AFS", 0x0C08F6E8, 0x0CDF6150, [], [32, 46, 47, 48, 49, 50, 51, 52], []],
  original: ["COLDC2.BIN", "BINC2.AFS", 0x0C08F9D0, 0x0CE36B90, [283, 314], [51, 52, 53, 54, 55], [280]],
};
const FENCES = [90, 91, 92, 93];
const FREE_LONG = 12.0, FREE_SAME = 3.0, FREE_SIDE = 5.5, REACH = 6.0, LOW = 3.0, HIGH = 40.0;
const int = Math.trunc;

function ctRails(col, exe, city, which) {
  const [, , WALL_GRID, WALL_CELLS, own, green, bars] = CITIES[which];
  const cells = i32(exe, WALL_GRID - EXE + 16) * i32(exe, WALL_GRID - EXE + 20);
  const walls = new Map();
  for (let c = 0; c < cells; c++) {
    const p = u32(col, WALL_CELLS - LOAD + 4 * c);
    if (!p) continue;
    const count = u16(col, p - LOAD);
    for (let i = 0; i < count; i++) {
      const q = u32(col, p - LOAD + 4 + 4 * i);
      walls.set(q, f32s(col, q - LOAD, 8));
    }
  }

  // the ground
  const surfaces = new Map();
  const cellOf = (i, j) => i + "," + j;
  for (let o = 0; o + 0x4C <= col.length; o += 0x4C) {
    const [pa, pb, pc, pd] = f32s(col, o, 4), kind = i32(col, o + 0x44);
    const n2 = pa * pa + pb * pb + pc * pc;
    if (!(0.98 < n2 && n2 < 1.02 && 0 <= kind && kind < 64)) break;
    const corners = range(0, 4).map((k) => f32s(col, o + 0x14 + 12 * k, 3));
    if (Math.abs(pb) > 0.3 && kind !== 13) {
      const xs = corners.map((c) => c[0]), zs = corners.map((c) => c[2]);
      for (let i = int(floordiv(min(xs), 40)); i <= int(floordiv(max(xs), 40)); i++) {
        for (let j = int(floordiv(min(zs), 40)); j <= int(floordiv(max(zs), 40)); j++) {
          const k = cellOf(i, j);
          if (!surfaces.has(k)) surfaces.set(k, []);
          surfaces.get(k).push([pa, pb, pc, pd, corners]);
        }
      }
    }
  }
  function ground(x, y, z) {
    let best = null;
    for (const [pa, pb, pc, pd, corners] of surfaces.get(cellOf(int(floordiv(x, 40)), int(floordiv(z, 40)))) ?? []) {
      let sign = 0, inside = true;
      for (let k = 0; k < 4; k++) {
        const c0 = corners[k], c1 = corners[(k + 1) % 4];
        const cr = (c1[0] - c0[0]) * (z - c0[2]) - (c1[2] - c0[2]) * (x - c0[0]);
        if (Math.abs(cr) < 1e-6) continue;
        if (sign === 0) sign = cr > 0 ? 1 : -1;
        else if ((cr > 0) !== (sign > 0)) { inside = false; break; }
      }
      if (inside) {
        const h = -(pa * x + pc * z + pd) / pb;
        if (h <= y + 1.0 && (best === null || h > best)) best = h;
      }
    }
    return best;
  }

  // the fences' edges
  const cell = 40.0, grid = new Map(), loose = [];
  const n = u32(city, 4);
  for (let i = 0; i < n; i++) {
    const o = u32(city, 8 + 8 * i), z = u32(city, 12 + 8 * i), m = city.subarray(o, o + z);
    let p = 24;
    while (p + 0x50 <= m.length && u32(m, p)) {
      const texture = i32(m, p + 0x20), length = u32(m, p + 0x4C);
      let q = p + 0x50;
      const e = q + length;
      while (q < e) {
        const gflag = u32(m, q), count = u32(m, q + 4);
        q += 8;
        if (!gflag) break;
        const vs = [], every = [];
        const total = gflag & 8 && !(gflag & 0x10) ? count * 3 : count;
        for (let k = 0; k < total; k++) {
          if (u32(m, q) & 1) {
            vs.push(f32s(m, q, 3));
            every.push(vs[vs.length - 1]);
            q += 32;
          } else {
            const at = q + 8 + i32(m, q + 4);
            every.push(0 <= at && at <= m.length - 12 ? f32s(m, at, 3) : [1e9, 1e9, 1e9]);
            q += 8;
          }
        }
        if (bars.includes(texture)) {
          for (let k = 0; k < every.length; k++) for (const step of [1, 2]) {
            if (k + step < every.length) {
              const a = every[k], b = every[k + step];
              const run = hypot(b[0] - a[0], b[2] - a[2]);
              if (run >= FREE_LONG && Math.abs(b[1] - a[1]) < run * 0.6 && [...a, ...b].every((t) => Math.abs(t) < 1e6)) loose.push([a, b, run]);
            }
          }
        }
        if (!green.includes(texture)) {
          const fence = FENCES.includes(texture) || own.includes(texture);
          for (let k = 0; k < vs.length; k++) for (const step of [1, 2]) {
            if (k + step < vs.length) {
              const a = vs[k], b = vs[k + step];
              const run = hypot(b[0] - a[0], b[2] - a[2]);
              if (run < 0.5) continue;
              for (let s = 0; s < int(floordiv(run, cell)) + 2; s++) {
                const x = s * cell / run, f = x < 1.0 ? x : 1.0;
                const key = cellOf(int(floordiv(a[0] + (b[0] - a[0]) * f, cell)), int(floordiv(a[2] + (b[2] - a[2]) * f, cell)));
                if (!grid.has(key)) grid.set(key, []);
                grid.get(key).push([a, b, fence]);
              }
            }
          }
        }
      }
      p = e;
    }
  }

  const rails = [];
  for (const address of [...walls.keys()].sort((x, y) => x - y)) {
    const [a, b, ex, ez, , top, bottom, length] = walls.get(address);
    const ux = -b, uz = a;
    const bins = Math.max(1, int(floordiv(length, 4)));
    const near = [], seen = new Set();
    for (let k = 0; k < int(floordiv(length, cell)) + 2; k++) {
      const t = length < k * cell ? length : k * cell;
      const cx = int(floordiv(ex + ux * t, cell)), cz = int(floordiv(ez + uz * t, cell));
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) {
        const key = cellOf(cx + i, cz + j);
        if (seen.has(key)) continue;
        seen.add(key);
        for (const [p, q, fence] of grid.get(key) ?? []) {
          const dp = (p[0] - ex) * a + (p[2] - ez) * b, dq = (q[0] - ex) * a + (q[2] - ez) * b;
          if (Math.abs(dp) > REACH || Math.abs(dq) > REACH) continue;
          const [t0, t1] = [(p[0] - ex) * ux + (p[2] - ez) * uz, (q[0] - ex) * ux + (q[2] - ez) * uz].sort((x, y) => x - y);
          if (t1 < 0 || t0 > length) continue;
          near.push([p, q, dp, dq, t0, t1, fence]);
        }
      }
    }
    let slope = null;
    if (top - bottom > HIGH) {
      const [g0, g1] = [1.0, length - 1.0].map((t) => ground(ex + ux * t + a * 2.0, top, ez + uz * t + b * 2.0));
      if (g0 !== null && g1 !== null && Math.abs(g1 - g0) > 4.0 && Math.abs(g1 - g0) < length * 1.2) slope = [g0, (g1 - g0) / length];
    }
    const tries = [["fence", null], ["low", null]].concat(slope ? [["fence", slope], ["low", slope]] : []);
    for (const [kind, foot] of tries) {
      const hit = new Array(bins).fill(0), tops = new Map(), away = new Map();
      for (const [p, q, dp, dq, t0, t1, fence] of near) {
        const high = q[1] > p[1] ? q[1] : p[1];
        if (kind === "fence" && !(fence && high < bottom + HIGH + length)) continue;
        if (!(bottom + LOW < high)) continue;
        if (foot && kind === "low") {
          const hp = p[1] - foot[0] - foot[1] * ((p[0] - ex) * ux + (p[2] - ez) * uz);
          const hq = q[1] - foot[0] - foot[1] * ((q[0] - ex) * ux + (q[2] - ez) * uz);
          if (!((hq < hp ? hq : hp) > LOW)) continue;
        }
        for (let k = Math.max(0, int(floordiv(t0, 4))); k <= Math.min(bins - 1, int(floordiv(t1, 4))); k++) hit[k] = 1;
        for (const [v, dist] of [[p, dp], [q, dq]]) {
          const t = (v[0] - ex) * ux + (v[2] - ez) * uz;
          if (-1.0 <= t && t <= length + 1.0) {
            const key = round(t);
            if (v[1] > (tops.has(key) ? tops.get(key) : -1e9)) { tops.set(key, v[1]); away.set(key, dist); }
          }
        }
      }
      if (kind === "low") {
        const over = [...tops.keys()].filter((t) => tops.get(t) >= (foot ? foot[0] + foot[1] * t : bottom) + HIGH);
        if (over.length * 4 > tops.size) continue;
        for (const t of over) tops.delete(t);
      }
      if (hit.reduce((x, y) => x + y, 0) * 2 < bins || !tops.size) continue;
      const ts = [...tops.keys()].sort((x, y) => x - y);
      let y0, y1;
      if (ts.length > 1 && ts[ts.length - 1] - ts[0] > 1) {
        const mt = ts.reduce((x, y) => x + y, 0) / ts.length;
        const my = psum(ts.map((t) => tops.get(t))) / ts.length;
        const s = psum(ts.map((t) => (t - mt) * (tops.get(t) - my))) / psum(ts.map((t) => (t - mt) * (t - mt)));
        y0 = my - s * mt;
        y1 = my + s * (length - mt);
      } else y0 = y1 = max([...tops.values()]);
      const [f0, f1] = foot ? [foot[0], foot[0] + foot[1] * length] : [bottom, bottom];
      if (!(f0 + LOW < y0 && y0 < f0 + HIGH + 0.5 && f1 + LOW < y1 && y1 < f1 + HIGH + 0.5)) continue;
      rails.push([address, y0 - bottom, y1 - bottom, psum(ts.map((t) => away.get(t))) / ts.length]);
      break;
    }
  }

  // the free rails, the highest first
  const taken = rails.map((r) => r[0]);
  const free = [];
  for (let [p, q, run] of loose.slice().sort((x, y) => -(x[0][1] + x[1][1]) - -(y[0][1] + y[1][1]))) {
    const ux = (q[0] - p[0]) / run, uz = (q[2] - p[2]) / run;
    let a = uz, b = -ux;
    const off = (v, s) => {
      const sx = s[1][0] - s[0][0], sz = s[1][2] - s[0][2], sl = s[2];
      let t = ((v[0] - s[0][0]) * sx + (v[2] - s[0][2]) * sz) / sl;
      t = 0.0 > t ? 0.0 : t;
      t = sl < t ? sl : t;
      return hypot(v[0] - s[0][0] - sx / sl * t, v[2] - s[0][2] - sz / sl * t);
    };
    if (free.some((s) => off(p, s) < FREE_SAME && off(q, s) < FREE_SAME)) continue;
    const mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2;
    const served = taken.some((ad) => {
      const [wa, wb, wx, wz, , , , wlength] = walls.get(ad);
      const along = (mx - wx) * -wb + (mz - wz) * wa;
      return Math.abs(wa * a + wb * b) > 0.9 && Math.abs((mx - wx) * wa + (mz - wz) * wb) <= REACH && 0 <= along && along <= wlength;
    });
    if (served) continue;
    const g = [p, q].map((v) => ground(v[0], v[1], v[2]));
    if (g.includes(null) || ![p, q].every((v, i) => LOW < v[1] - g[i] && v[1] - g[i] < HIGH + 0.5)) continue;
    const up = q[1] > p[1] ? q[1] : p[1];
    const side = [1, -1].filter((s) => ![0.1, 0.5, 0.9].map((f) =>
      ground(p[0] + ux * run * f + a * s * FREE_SIDE, up, p[2] + uz * run * f + b * s * FREE_SIDE)).includes(null));
    if (!side.length) continue;
    if (side[0] < 0) [p, q, a, b] = [q, p, -a, -b];
    free.push([p, q, run, a, b, min(g)]);
  }

  const base = min(rails.map((r) => r[0]));
  const out = new Out().u32(0x4C494152, rails.length, base, free.length);
  for (const [address, y0, y1, off] of rails) out.u16((address - base) / 4).i16(round(y0 * 16), round(y1 * 16), round(off * 256));
  for (const [p, q, run, a, b, bottom] of free) {
    out.f32(a, b, p[0], p[2], -(a * p[0] + b * p[2]), q[1] > p[1] ? q[1] : p[1], bottom, run);
    out.i16(0, round((p[1] - bottom) * 16), round((q[1] - bottom) * 16), 0);
  }
  return out.done();
}

// ---------------------------------------------------------------- Sonic Adventure 2's board moves (sa2_moves.py)
const STAGE = "SONIC2/STG13.PRS", STAGE_AT = 0x8C500000, NODES = 62;
const SA2_TO_CT = [[0, 0, -1], [0, 1, 0], [1, 0, 0]];
const SA2_NODE = { 15: 4, 8: 34, 1: 44, 14: 7, 13: 9, 12: 14, 11: 17, 10: 19, 9: 24, 7: 56, 6: 58, 5: 60, 4: 37, 3: 39, 2: 41 };
const SA2_ANKLES = [13, 23];
const ARMS = [7, 6, 4, 3], LEGS = [14, 13, 11, 10];
const SA2_LIMB = { 8: [4, 34], 14: [7, 9], 13: [9, 13], 11: [17, 19], 10: [19, 23], 7: [56, [57, 58]], 6: [[57, 58], 60], 4: [37, [38, 39]], 3: [[38, 39], 41] };
const BOARD_MOVES = { lean_neg: 121, lean_pos: 122, brake_pos: 126, jump: 127, fall: 129, trick_a: 133, trick_b: 134 };
const BOARD = ["lean_neg", "lean_pos", "brake_pos", "jump", "fall", "trick_a", "trick_b"];
const NECK = 50 * Math.PI / 180;
const LOOPS = ["fall"], AIR = ["jump", "jump_fall", "fall", "trick_a", "trick_b", "trick_c"], EVERY = 2;
const NOISE = 1e-9;     // nearer zero than this is written as zero: rounding left over, not the same in every maths library

function entries(d, sizes) {      // a list of {index, ...} ended by index -1: index -> the rest, the first of each
  const out = new Map(), size = sizes.reduce((n, s) => n + Math.abs(s), 0);
  const read = (o, s) => (s === -2 ? i16(d, o) : s === -4 ? i32(d, o) : u32(d, o));
  for (let o = 0; read(o, sizes[0]) !== -1; o += size) {
    const e = [];
    let at = o;
    for (const s of sizes) { e.push(read(at, s)); at += Math.abs(s); }
    if (!out.has(e[0])) out.set(e[0], e.slice(1));
  }
  return out;
}

class Motion {
  constructor(d, at, base) {
    const tracks = u32(d, at - base);
    this.frames = u32(d, at - base + 4);
    const kind = u16(d, at - base + 8), per = u16(d, at - base + 10);
    if (kind !== 3 || (per & 15) !== 2) throw new Error("a board motion of another kind");
    this.tracks = range(0, NODES).map((i) => {
      const o = tracks - base + 16 * i, pos = u32(d, o), turn = u32(d, o + 4), npos = u32(d, o + 8), nturn = u32(d, o + 12);
      return [pos ? range(0, npos).map((k) => [u32(d, pos - base + 16 * k), ...f32s(d, pos - base + 16 * k + 4, 3)]) : null,
        turn ? range(0, nturn).map((k) => [u32(d, turn - base + 16 * k), ...R3.map((j) => i32(d, turn - base + 16 * k + 4 + 4 * j))]) : null];
    });
  }
  static at(keys, frame) {
    let last = keys[0];
    for (const k of keys) {
      if (k[0] > frame) {
        if (k === last) break;
        const t = (frame - last[0]) / (k[0] - last[0]);
        return R3.map((j) => last[1 + j] + (k[1 + j] - last[1 + j]) * t);
      }
      last = k;
    }
    return last.slice(1);
  }
}

class Sonic {
  constructor(models) {
    this.nodes = tree(models, entries(models, [-4, 4]).get(0)[0]);
    if (this.nodes.length !== NODES) throw new Error("not Sonic's body");
  }
  pose(motion, frame) {
    const W = [];
    this.nodes.forEach(([parent, pos, turn, , flags], i) => {
      const [kp, kt] = motion.tracks[i];
      if (kp) pos = Motion.at(kp, frame);
      if (kt) turn = Motion.at(kt, frame);
      const m = (parent !== null ? W[parent] : new M()).T(pos);
      W.push(flags & 0x20 ? m.Rot(ry(ang(turn[1]))).Rot(rx(ang(turn[0]))).Rot(rz(ang(turn[2])))
        : m.Rot(rz(ang(turn[2]))).Rot(ry(ang(turn[1]))).Rot(rx(ang(turn[0]))));
    });
    return W.map((w) => new M(mul(mul(SA2_TO_CT, w.R), T3(SA2_TO_CT)), mv(SA2_TO_CT, w.t)));
  }
}

function capped(R, most) {
  const angle = Math.acos(Math.max(-1.0, Math.min(1.0, (R[0][0] + R[1][1] + R[2][2] - 1.0) / 2.0)));
  if (angle <= most) return R;
  const [x, y, z] = norm([R[2][1] - R[1][2], R[0][2] - R[2][0], R[1][0] - R[0][1]]);
  const c = Math.cos(most), s = Math.sin(most), t = 1.0 - c;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
}

function sa2Moves(sonicmdl, plcommtn, stage, motdc) {
  const c = new Sonic(sonicmdl);
  let table = null;
  for (let o = 0; o < stage.length - 16; o += 4) {
    if (i16(stage, o) === 174 && i16(stage, o + 2) === NODES && i16(stage, o + 8) === 175 && i16(stage, o + 10) === NODES) {
      table = entries(stage.subarray(o), [-2, -2, 4]);
      break;
    }
  }
  if (!table) throw new Error("no list of motions in Sonic Adventure 2's City Escape");
  const ref = ctPose(ctRecord(motdc, STANDING, 1));
  const stand = c.pose(new Motion(plcommtn, entries(plcommtn, [-2, -2, 4]).get(0)[1], 0), 0);
  const scale = CT_PELVIS / stand[4].t[1];
  const K = {};
  for (const [b, n] of Object.entries(SA2_NODE)) K[b] = mul(T3(stand[n].R), ref[b].R);
  for (const b of ARMS) K[b] = SA2_TO_CT.map((row) => row.slice());
  for (const b of LEGS) K[b] = SA2_TO_CT.map((row) => [row[0], -row[1], -row[2]]);
  const neck = mul(T3(ref[8].R), ref[1].R);
  const low = (W) => min(SA2_ANKLES.map((a) => W[a].t[1])) * scale;
  const ankle0 = low(stand);
  const clips = BOARD.map((name) => {
    const motion = new Motion(stage, table.get(BOARD_MOVES[name])[1], STAGE_AT);
    const recs = [];
    let held;
    for (let f = 0; f < motion.frames; f += EVERY) {
      const n = c.pose(motion, f);
      const at = (j) => (typeof j === "number" ? n[j].t : R3.map((i) => (n[j[0]].t[i] + n[j[1]].t[i]) / 2));
      const head = (W, Wb) => { const rest = mul(W[8], neck); return mul(rest, capped(mul(T3(rest), Wb), NECK)); };
      const rec = retarget(n, K, SA2_NODE, SA2_LIMB, at, head);
      const { w, y } = lifted(rec, low(n), ankle0);
      rec[0][1] = y;
      if (AIR.includes(name)) {
        if (!recs.length) held = CT_ANKLE - min([w[9].t[1], w[12].t[1]]);
        rec[0][1] = held;
      }
      recs.push(rec);
    }
    if (LOOPS.includes(name)) recs.push(recs[0]);
    return recs.map((rec) => rec.map((v) => v.map((x) => (Math.abs(x) < NOISE ? 0.0 : x))));
  });
  return moveFile(clips, Out);
}

// ---------------------------------------------------------------- Sonic Adventure 2's board (sa2_board.py)
const BOARD_SKIN = [0x8000002C, 0x83000000, 0x20082452, 0x88000000, 0, 0.75];
const NAMES = ["ce64_ita001", "ce64_ita002", "ce64_ita003"], SOLID = [0, 1];

function findBoard(p) {
  for (let x = 0x724; x < p.length - 104; x += 4) {
    if (u32(p, x + 4) === STAGE_AT + x - 24 && u32(p, x + 96) === STAGE_AT + x) {
      const a = u32(p, x - 0x724) - STAGE_AT;
      if (0 <= a && a < p.length && same(p, a, NAMES[0])) return x;
    }
  }
  throw new Error("no board in Sonic Adventure 2's City Escape");
}

function boardModel(p, x) {
  const vl = u32(p, x - 24) - STAGE_AT, pl = u32(p, x - 20) - STAGE_AT;
  if (p[vl] !== 35) throw new Error("the board's vertices are of another kind");
  const first = u16(p, vl + 4), count = u16(p, vl + 6), vs = new Map();
  for (let i = 0; i < count; i++) vs.set(first + i, f32s(p, vl + 8 + 16 * i, 3));
  let q = pl, tex = 0;
  const out = [];
  while (p[q] !== 255) {
    const t = p[q];
    if (t < 8) q += 2;
    else if (t < 16) { tex = u16(p, q + 2) & 0x1FFF; q += 4; }
    else if (t < 32) q += 4 + 2 * u16(p, q + 2);
    else if (t === 65) {
      const size = u16(p, q + 2);
      out.push([tex, strips(p.subarray(q + 4, q + 4 + 2 * size), true, 6)]);
      q += 4 + 2 * size;
    } else throw new Error(`chunk type ${t} in the board`);
  }
  return [vs, out];
}

function boardBuild(vs, groups) {
  const pos = new Map([...vs].map(([i, v]) => [i, [v[2], v[1], -v[0]]]));
  const nrm = new Map([...vs.keys()].map((i) => [i, [0.0, 0.0, 0.0]]));
  for (const [, list] of groups) {
    for (const [idx, back] of list) {
      for (let k = 0; k < idx.length - 2; k++) {
        const [a, b, c] = [0, 1, 2].map((j) => pos.get(idx[k + j][0]));
        const e = R3.map((j) => b[j] - a[j]), f = R3.map((j) => c[j] - a[j]);
        const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
        const s = ((k & 1) ^ (back ? 1 : 0)) ? -1.0 : 1.0;
        for (const i of [idx[k][0], idx[k + 1][0], idx[k + 2][0]]) for (const j of R3) nrm.get(i)[j] += s * n[j];
      }
    }
  }
  const mid = R3.map((k) => psum([...pos.values()].map((v) => v[k])) / pos.size);
  if (psum([...nrm].map(([i, n]) => psum(R3.map((k) => n[k] * (pos.get(i)[k] - mid[k]))))) < 0) {
    for (const [i, n] of nrm) nrm.set(i, n.map((t) => -t));
  }
  for (const n of nrm.values()) {
    const ln = Math.sqrt(psum(n.map((t) => t * t))) || 1.0;
    for (const j of R3) n[j] = n[j] / ln;
  }
  const solid = groups.filter(([tex]) => SOLID.includes(tex))
    .map(([tex, list]) => [[1.0, 1.0, 1.0, 1.0], stripData(list.map(([idx]) => idx), (i) => [...pos.get(i), ...nrm.get(i)]), 1941 + SOLID.indexOf(tex)]);
  return flatModel(solid, 0, BOARD_SKIN, [0.0, 1.0, 1.0, 1.0], [...pos.values()]);   // the bounds: every point, drawn or not
}

function boardTextures(t) {
  if (!same(t, 0, "PVMH")) throw new Error("the board's textures are not a PVM");
  const count = u16(t, 10), names = range(0, count).map((i) => text(t, 14 + 34 * i, 28));
  const at = [];
  for (let q = 0; at.length < count;) {
    q = t.indexOf(0x50, q);
    if (q < 0) throw new Error("fewer textures than names");
    if (!same(t, q, "PVRT")) { q++; continue; }
    at.push(q);
    q += 8 + u32(t, q + 4);
  }
  return SOLID.map((k) => {
    const q = at[names.indexOf(NAMES[k])], pf = t[q + 8], dt = t[q + 9], w = u16(t, q + 12), h = u16(t, q + 14);
    if (dt !== 4 || w !== h || w > 128) throw new Error(`${NAMES[k]} is not a small mipmapped VQ texture`);
    const size = 2048 + 1 + [2, 4, 8, 16, 32, 64, 128].filter((s) => s <= w).reduce((n, s) => n + (s / 2) ** 2, 0);
    return [(h << 16) | w, (dt << 8) | pf, t.subarray(q + 16, q + 16 + size)];
  });
}

function sa2Board(stage, objtex) {
  const body = aligned(boardBuild(...boardModel(stage, findBoard(stage))).model, 32);
  const tex = boardTextures(objtex);
  const tableAt = 32 + body.length;
  const dataAt = tableAt + aligned(new Uint8Array(16 * tex.length), 32).length;
  const table = new Out(), blobs = [];
  let blob = 0;
  for (const [w0, w1, pixels] of tex) {
    table.u32(w0, w1, dataAt + blob, 0);
    const a = aligned(pixels, 32);
    blobs.push(a);
    blob += a.length;
  }
  return join(aligned(new Out().u32(0x44524F42, 32, 0, tex.length, tableAt, 1941).done(), 32), body, aligned(table.done(), 32), ...blobs);
}

// ---------------------------------------------------------------- the sounds (sounds.py)
const PORT = 6, BANK = 24, PACK = 0x18, LEVEL = 68, NOTE = 48, TAIL = 32;
const SOUNDS = [
  ["GRIND", "jsr", 0, true], ["GRIND_START", "jsr", 9, false], ["STRIDE", "jsr", 10, false], ["BRAKE", "jsr", 12, false],
  ["WALL_START", "jsr", 18, false], ["BOARD_ROLL", "sa2", [5, 8], true], ["BOARD_LAND", "sa2", [5, 0], false],
];
void PORT;

function afsNamed(afs, name) {
  const n = u32(afs, 4);
  const table = u32(afs, 8 + 8 * n) || u32(afs, u32(afs, 8) - 8);
  for (let i = 0; i < n; i++) {
    if (text(afs, table + 0x30 * i, 32).toLowerCase() === name) return afs.subarray(u32(afs, 8 + 8 * i), u32(afs, 8 + 8 * i) + u32(afs, 12 + 8 * i));
  }
  throw new Error(`no ${name} in Jet Set Radio's sounds`);
}

function taken(bank, word, low, start, end, semitones, held) {
  if (((word >> 7) & 3) < 2) throw new Error("a sound that is not 4-bit ADPCM");
  const at = ((word & 0x7F) << 16) | low;
  let data = bank.slice(at, at + Math.floor((end + 2) / 2));
  if (!held) {
    data = join(data, new Uint8Array(TAIL));
    end = data.length * 2 - 2;
    start = end - 28;
  } else if (!((word >> 9) & 1)) throw new Error("a held sound whose sample does not loop");
  return [data, start, Math.min(end, data.length * 2 - 2), semitones];
}

function jsrShot(bank, k) {
  if (!same(bank, 0, "SOSB") || k >= u32(bank, 0x0C)) throw new Error(`no shot ${k} in Jet Set Radio's bank`);
  const o = u32(bank, 0x10 + 4 * k), pitch = u16(bank, o + 0x10);
  const octave = ((pitch >> 11) & 15) - (pitch & 0x4000 ? 16 : 0);
  if (pitch & 0x3FF) throw new Error(`shot ${k}: a pitch that is not a whole octave`);
  return [u16(bank, o + 4), u16(bank, o + 6), u16(bank, o + 8), u16(bank, o + 10), 12 * octave];
}

function sa2Split(mlt, bankNo, program) {
  if (!same(mlt, 0, "SMLT")) throw new Error("not a Sonic Adventure 2 sound file");
  for (let i = 0; i < u32(mlt, 8); i++) {
    const o = 0x20 + 0x20 * i;
    if (same(mlt, o, "SMPB") && u32(mlt, o + 4) === bankNo && u32(mlt, o + 0x14) !== 0xFFFFFFFF) {
      const bank = mlt.subarray(u32(mlt, o + 0x10), u32(mlt, o + 0x10) + u32(mlt, o + 0x14));
      if (program >= u32(bank, 0x14)) break;
      const layers = u32(bank, u32(bank, 0x10) + 4 * program);
      for (let layer = 0; layer < 4; layer++) {
        const at = layers ? u32(bank, layers + 4 * layer) : 0;
        if (at && u32(bank, at)) {
          const s = u32(bank, at + 4);
          return [bank, u16(bank, s), u16(bank, s + 2), u16(bank, s + 4), u16(bank, s + 6), NOTE - bank[s + 38]];
        }
      }
    }
  }
  throw new Error(`no program ${program} in bank ${bankNo}`);
}

function template(pack, split) {
  const prog = u32(pack, 0x30) + 0x10;
  if (!same(pack, 0, "DTPK") || split > pack[prog]) throw new Error("not Crazy Taxi's sound pack");
  return pack.subarray(prog + 0x40 + 0x40 * split, prog + 0x80 + 0x40 * split);
}

function sounds(snd5, snd6, snd7, sndSe, ceSounds) {
  const once = template(snd7, 5), held = template(snd6, 3);
  if (!same(snd5, 0, "DTPK") || u32(snd5, 0x2C) !== 0x1D4 || once[1] !== 0x80 || held[1] !== 0) throw new Error("not Crazy Taxi's sound packs");
  const shots = afsNamed(sndSe, "chara_se.osb");
  const got = SOUNDS.map(([, game, where, hold]) => (game === "jsr" ? taken(shots, ...jsrShot(shots, where), hold)
    : taken(...sa2Split(ceSounds, where[0], where[1]), hold)));
  const units = [];
  SOUNDS.forEach(([, , , hold], k) => {
    units.push([0xC0, 0xDF, k, LEVEL, 0x80, 0xFF]);
    if (hold) units.push([0xC0, 0xDF, k, 0, 0x80, 0xFF]);
  });
  const n = SOUNDS.length, firstAt = 8 + 4 + 4 * units.length;
  const banks = new Out().u32(0).u16(8).u8(BANK, 0xA9).u32(units.length - 1);
  units.forEach((_, i) => banks.u32(firstAt + 6 * i));
  units.forEach((u) => banks.u8(...u));
  banks.align(4);
  const head = new Uint8Array(0x40);
  head[0] = n - 1; head[3] = 0x7F; head[0x19] = 2; head[0x1A] = 2;
  const programs = new Out().u32(2, 0, 0x10, 0).bytes(head);
  got.forEach(([, , , semis], k) => {
    const s = (SOUNDS[k][3] ? held : once).slice();
    s[0] = k; s[2] = k; s[0xA] = semis & 0xFF; s[0xB] = 0;
    programs.bytes(s);
  });
  const out = new Out().bytes(snd5.subarray(0, 0x1D4));
  const set = (o, x) => out.v.setUint32(o, x >>> 0, true);
  set(0x04, PACK);
  set(0x2C, out.length);
  out.bytes(banks.done());
  set(0x30, out.length);
  out.bytes(programs.done());
  set(0x34, 0);
  set(0x38, 0);
  set(0x3C, out.length);
  const table = out.length;
  out.u32(n - 1).zeros(16 * n);
  got.forEach(([data, start, end], k) => {
    out.align(4);
    const e = table + 4 + 16 * k;
    set(e, (3 << 24) | out.length);
    out.v.setUint16(e + 4, start, true);
    out.v.setUint16(e + 6, end, true);
    set(e + 8, 0);
    set(e + 12, data.length);
    out.bytes(data);
  });
  out.align(4);
  set(0x08, out.length);
  return out.done();
}

// ---------------------------------------------------------------- the mod's one new file
// MOVES.BIN on the disc: the moves, the skates, the second clips, the two cities' rails, the board's moves, the board and the
// sounds, each from a sector's start. ct, jsr and sa2: the three discs' volumes (files.js openTrack).
export async function crazySkating({ ct, jsr, sa2 }) {
  const motdc = await ct.file("MOTDC.BIN"), exe = await ct.file("1ST_READ.BIN");
  const afs = await jsr.file("JETRADIO/PLAYER.AFS"), play = playerFile(afs, "ereki");
  const stage = prs(await sa2.file(STAGE));
  const parts = [
    jsrMoves(play, motdc, MOVES, 0),
    jsrSkates(afs),
    jsrMoves(play, motdc, MOVES2, MOVES.length),
    ctRails(await ct.file("COLDC1.BIN"), exe, await ct.file("BINC1.AFS"), "arcade"),
    ctRails(await ct.file("COLDC2.BIN"), exe, await ct.file("BINC2.AFS"), "original"),
    sa2Moves(prs(await sa2.file("SONIC2/SONICMDL.PRS")), prs(await sa2.file("SONIC2/PLCOMMTN.PRS")), stage, motdc),
    sa2Board(stage, prs(await sa2.file("SONIC2/OBJTEX_STG13.PRS"))),
    sounds(await ct.file("SNDDC5.BIN"), await ct.file("SNDDC6.BIN"), await ct.file("SNDDC7.BIN"),
      await jsr.file("JETRADIO/SND_SE.AFS"), prs(await sa2.file("SONIC2/SE_AC_CE.PRS"))),
  ];
  return { parts, file: join(...parts.flatMap((p, i) => (i < parts.length - 1 ? [aligned(p, 2048)] : [p]))) };
}

export const _ = { u8, f32, i32, dot };
// the parts the NAOMI cart's bundle shares (crazy-skating-naomi.js)
export const shared = { playerFile, jsrMoves, MOVES, MOVES2, jsrSkates, ctRails, sa2Moves, sa2Board, STAGE, SOUNDS, LEVEL, BANK, PACK,
  afsNamed, taken, jsrShot, sa2Split };
