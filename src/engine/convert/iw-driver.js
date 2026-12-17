// An Infinite World character as one of Crazy Taxi's cabbies (snake-way/tools/iw_driver.py): SW_GOKU.BIN, SW_NAIL.BIN,
// SW_SATN.BIN or SW_TRNK.BIN, one rigid model a bone, the joint band and the textures. No page code.
import { u32, i32, f32, text, bisectRight, cmpTuple, npRound } from "./py.js";
import * as pm from "./plain-math.js";
import { qmat, add, bundle, textures } from "./dbz-iw.js";
import { ctRecord, ctPose, ORDER, CT_PELVIS, STANDING } from "./people.js";
import { reduce } from "./mesh-reduce.js";
import { texModel, bandModel, writeParts, TARGET as G_TARGET } from "./cab-parts.js";
import { quantize } from "./quantize.js";

export const CHARS = {
  goku: { model: 373, file: "SW_GOKU.BIN", big: [4, 9], sleeve: 7, skin: 2, hands: null, swap: {}, drop: [] },
  nail: { model: 575, file: "SW_NAIL.BIN", big: [2, 4], sleeve: null, skin: null, hands: 2, swap: { 6: [573, 4] }, drop: [] },
  trunks: { model: 644, file: "SW_TRNK.BIN", big: [0, 15], sleeve: null, skin: null, hands: null, swap: {}, drop: ["SOWD", "SOWDCASE"] },
  satan: { model: 621, file: "SW_SATN.BIN", big: [8, 0], sleeve: null, skin: null, hands: 4, swap: {}, drop: ["CAMERA", "GAME", "BUST1", "BUST2"],
    dropTex: [14], extra: [[620, "STN_HEAD"]], scale: 0.65,
    bones: { OBI: 15, LOBI1: 15, LOBI2: 15, LOBI3: 15, ROBI1: 15, ROBI2: 15, ROBI3: 15 } },
};
const SCALE = 0.8;
const TARGET = { ...G_TARGET, 1: 560, 8: 375, 4: 230, 7: 230, 9: 125, 12: 125, 3: 170, 6: 170, 10: 165, 13: 165 };
const BAND = 0.5, KNEE_BAND = 1.0, S_IN = 2.2, S_FADE = 2.4, SKIN_OUT = 2.8, SKIN_FADE = 3.0, HID_IN = 1.4, HID_OUT = 2.55;
const HAND_TABLE = 0x0C1337CC, POLDC0_AT = 0x0C390000, EXE = 0x0C010000;
const sub = (a, b) => a.map((x, i) => x - b[i]);
const scale3 = (s, v) => v.map((x) => s * x);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vsum = (vs) => vs.reduce((s, v) => add(s, v), [0, 0, 0]);
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// an Infinite World character: bones at rest, and every vertex (position, uv, texture, bone, normal, ramp) and triangle
class Chara {
  constructor(m) {
    if (text(m, 0, 4) !== "#AMO") throw new Error("not a model (#AMO)");
    this.m = m;
    const n = u32(m, 0x10), tab = u32(m, 0x14), amg = u32(m, 0x30);
    this.stop = u32(m, 0x34) || m.length;
    const names = amg + u32(m, amg + 0x1C);
    this.bones = [];
    for (let k = 0; k < n; k++) {
      const entry = u32(m, tab + 0x20 * k + 4), par = u32(m, tab + 0x20 * k + 16), rec = u32(m, entry + 8);
      this.bones.push({ name: text(m, names + 32 * k, 32), parent: par ? Math.floor((par - tab) / 0x20) : -1,
        q: [0, 4, 8, 12].map((o) => f32(m, rec + o)), t: [16, 20, 24].map((o) => f32(m, rec + o)), flags: u32(m, rec + 48), mesh: u32(m, rec + 52) });
    }
    for (let k = 0; k < n; k++) this.solve(k);
    this.by = new Map(this.bones.map((b) => [b.name, b]));
    this.code = this.bones[0].name.replace(/^X+/, "").split("_")[0];
    this.read(amg);
  }
  solve(k) {
    const b = this.bones[k];
    if (b.R) return;
    let R = qmat(b.q), P = b.t;
    if (b.parent >= 0) {
      this.solve(b.parent);
      const p = this.bones[b.parent];
      [R, P] = [pm.matmul(p.R, R), add(p.P, pm.matvec(p.R, P))];
    }
    b.R = R; b.P = P;
  }
  joint(name) { return (this.by.get(this.code + "_" + name) ?? this.by.get("X" + this.code + "_" + name)).P; }
  quad(a) { return [0, 4, 8, 12].map((o) => f32(this.m, a + o)); }
  chunks(stride, cover) {
    const m = this.m, out = [];
    let q = 0x40;
    const fin = (v) => Number.isFinite(v) && Math.abs(v) < 1e4;
    while (q + 64 <= this.stop) {
      if (cover[q]) { q += 16; continue; }
      const t = u32(m, q), n = u32(m, q + 4);
      if ((t === 0 || t === 1) && 0 < n && n <= 255 && u32(m, q + 8) === 0 && u32(m, q + 12) === 0 && q + 16 + stride * n <= this.stop) {
        let ok = true;
        for (let k = 0; k < n; k++) {
          const a = q + 16 + stride * k, p = this.quad(a), u = this.quad(a + stride - 16);
          if (!(p[3] === 1.0 && u[2] === 1.0 && u[3] === 0.0 && [...p.slice(0, 3), ...u.slice(0, 2)].every(fin))) { ok = false; break; }
        }
        if (ok) { out.push([q, t, n]); cover.fill(1, q, q + 16 + stride * n); q += 16 + stride * n; continue; }
      }
      q += 16;
    }
    return out;
  }
  skin() {
    const m = this.m, amg = u32(m, 0x30), out = new Map();
    const ptrs = this.bones.map((b, k) => [b.mesh, k]).filter(([p]) => p > 0x1000).sort(cmpTuple);
    ptrs.forEach(([a], j) => {
      const end = j + 1 < ptrs.length ? ptrs[j + 1][0] : m.length;
      for (let r = a; r + 32 <= end;) {
        const x = f32(m, r), y = f32(m, r + 4), z = f32(m, r + 8), t = u32(m, r + 12);
        const nx = f32(m, r + 16), ny = f32(m, r + 20), nz = f32(m, r + 24), z0 = u32(m, r + 28);
        if (z0 === 0 && 0x100 < t && t < m.length && t % 16 === 0 && Math.abs(nx * nx + ny * ny + nz * nz - 1) < 0.02 && Math.abs(x) < 1e4) {
          out.set(t + amg, [x, y, z]); r += 32;
        } else r += 16;
      }
    });
    return out;
  }
  read(amg) {
    const m = this.m, cover = new Uint8Array(m.length);
    const c48 = this.chunks(48, cover), c32 = this.chunks(32, cover), heads = [];
    for (let q = 0x40; q < this.stop - 16; q += 16) {
      const w = [0, 4, 8, 12].map((o) => u32(m, q + o));
      if ((w[0] === 0x1B5 && w[1] === 0x29BD) || (w[0] === 0x1B4 && w[1] === 0x1B4 && w[3] === 0xFFFFFFFF)) heads.push([q, w[2], w[0] === 0x1B5 ? w[3] : null]);
    }
    this.ramp = new Map();
    for (const [q] of heads) if (u32(m, q) === 0x1B5) this.ramp.set(u32(m, q + 8), u32(m, q + 12));
    const hk = heads.map(([q]) => q);
    const rigid = this.bones.filter((b) => b.flags >>> 28 === 0 && b.mesh).map((b) => [amg + b.mesh, b.name]).sort(cmpTuple), rk = rigid.map(([a]) => a);
    const fit = new Map();
    for (const [addr, loc] of this.skin()) {
      const P = this.quad(addr).slice(0, 3);
      let best = null;
      for (const b of this.bones) {
        const c = [pm.norm(sub(add(b.P, pm.matvec(b.R, loc)), P)), b.name];
        if (best === null || cmpTuple(c, best) < 0) best = c;
      }
      fit.set(addr, best[1]);
    }
    const skP = [...fit.keys()].map((a) => this.quad(a).slice(0, 3)), skB = [...fit.values()];
    Object.assign(this, { P: [], UV: [], T: [], B: [], N: [], tri: [], RA: [] });
    for (const [stride, src] of [[48, c48], [32, c32]]) {
      for (const [q, t, n] of src) {
        const j = bisectRight(rk, q) - 1, node = j >= 0 ? rigid[j][1] : null;
        const h = heads.at(bisectRight(hk, q) - 1), tex = h[1], ra = h[2], base = this.P.length;
        for (let k = 0; k < n; k++) {
          const a = q + 16 + stride * k, uv = this.quad(a + stride - 16).slice(0, 2);
          let p = this.quad(a).slice(0, 3), nrm = stride === 48 ? this.quad(a + 16).slice(0, 3) : null, bone;
          if (node) {
            const nd = this.by.get(node);
            p = add(nd.P, pm.matvec(nd.R, p)); bone = node;
            if (nrm) nrm = pm.matvec(nd.R, nrm);
          } else if (fit.has(a)) bone = fit.get(a);
          else {
            let bi = 0, bd = Infinity;
            skP.forEach((s, i) => { const d = pm.hypot(s[0] - p[0], s[1] - p[1], s[2] - p[2]); if (d < bd) { bd = d; bi = i; } });
            bone = skB[bi];
          }
          this.P.push(p); this.UV.push(uv); this.T.push(tex); this.RA.push(ra); this.B.push(bone); this.N.push(nrm);
        }
        for (let i = 0; i < n - 2; i += t === 1 ? 1 : 3) {
          let tr = t !== 1 || i % 2 === 0 ? [base + i, base + i + 1, base + i + 2] : [base + i + 1, base + i, base + i + 2];
          if (new Set(tr.map((v) => this.P[v].map((x) => npRound(x, 5)).join())).size !== 3) continue;
          const ns = tr.map((v) => this.N[v]).filter((x) => x !== null);
          if (ns.length && pm.dot(cross(sub(this.P[tr[1]], this.P[tr[0]]), sub(this.P[tr[2]], this.P[tr[0]])), vsum(ns)) < 0) tr = [tr[1], tr[0], tr[2]];
          this.tri.push(tr);
        }
      }
    }
  }
}

// a model of its own (Mr. Satan's hair) on one of c's bones, in that bone's space
function addModel(c, pics, parts, bone) {
  const amo = parts.find(([t]) => t === 1)[2], pic = textures(parts.find(([t]) => t === 2)[2], true)[0], b = c.by.get(bone);
  const f4 = (a) => [0, 4, 8, 12].map((o) => f32(amo, a + o));
  for (let q = 0x40; q + 64 <= amo.length;) {
    const t = u32(amo, q), n = u32(amo, q + 4);
    if ((t === 0 || t === 1) && 2 < n && n <= 255 && u32(amo, q + 8) === 0 && u32(amo, q + 12) === 0 && q + 16 + 32 * n <= amo.length) {
      const ps = [], us = [];
      for (let k = 0; k < n; k++) { ps.push(f4(q + 16 + 32 * k)); us.push(f4(q + 32 + 32 * k)); }
      if (ps.every((p, k) => p[3] === 1.0 && us[k][2] === 1.0 && us[k][3] === 0.0)) {
        const base = c.P.length;
        ps.forEach((p, k) => {
          c.P.push(add(b.P, pm.matvec(b.R, p.slice(0, 3)))); c.UV.push(us[k].slice(0, 2)); c.T.push(pics.length); c.B.push(bone); c.N.push(null); c.RA.push(null);
        });
        for (let i = 0; i < n - 2; i += t === 1 ? 1 : 3) c.tri.push(t !== 1 || i % 2 === 0 ? [base + i, base + i + 1, base + i + 2] : [base + i + 1, base + i, base + i + 2]);
        q += 16 + 32 * n;
        continue;
      }
    }
    q += 16;
  }
  pics.push(pic);
}

const BONE_TABLE = { BODY: 15, WAIST: 15, NW: 15, STMC: 8, CHEST: 8, RCHN: 8, LCHN: 8, NECK: 8, RLEGROT: 14, RLEG1: 14, RLEG2: 13, RFOOT1: 12, RFOOT2: 12, NRF: 12,
  LLEGROT: 11, LLEG1: 11, LLEG2: 10, LFOOT1: 9, LFOOT2: 9, NLF: 9, RARMROT: 7, RARM1: 7, RARM2: 6, RHANDROT: 5, LARMROT: 4, LARM1: 4, LARM2: 3, LHANDROT: 2 };
const short = (code, name) => name.replace(/^X+/, "").slice(code.length + 1);
function ctBone(code, name) {
  const n = short(code, name);
  if (n.startsWith("L00_RHAND") || n === "NRA") return 5;
  if (n.startsWith("L00_LHAND") || n === "NLA") return 2;
  return BONE_TABLE[n] ?? 1;
}

function align(a, b) {
  a = a.map((x) => x / pm.norm(a)); b = b.map((x) => x / pm.norm(b));
  const v = cross(a, b), c = pm.dot(a, b);
  if (pm.norm(v) < 1e-9) return I3;
  const K = [[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]], KK = pm.matmul(K, K);
  return I3.map((r, i) => r.map((x, j) => (x + K[i][j]) + KK[i][j] / (1 + c)));
}

// the cabbie's 4 driving grips, both hands: {16 + 2k: left, 17 + 2k: right: [vertices, triangles]}
function cabHands(exe, pol, ch) {
  const table = u32(exe, HAND_TABLE + 4 * ch - EXE), out = new Map();
  const f3 = (a) => [f32(pol, a), f32(pol, a + 4), f32(pol, a + 8)];
  for (let k = 0; k < 8; k++) {
    let p = u32(exe, table + 4 * k - EXE) - POLDC0_AT + 24;
    const verts = [], index = new Map(), tris = [];
    while (u32(pol, p)) {
      let q = p + 0x50;
      const e = p + 0x50 + u32(pol, p + 0x4C);
      while (q < e) {
        const g = u32(pol, q), cnt = u32(pol, q + 4);
        q += 8;
        const strip = [];
        for (let s = 0; s < (g & 0x10 ? cnt : 3 * cnt); s++) {
          let src;
          if (u32(pol, q) >>> 24 === 0x5F) { src = q + 8 + i32(pol, q + 4); q += 8; } else { src = q; q += 32; }
          const pos = f3(src), key = pos.join();
          if (!index.has(key)) { index.set(key, verts.length); verts.push([pos, f3(src + 12)]); }
          strip.push(index.get(key));
        }
        for (let j = 0; j < (g & 0x10 ? strip.length - 2 : strip.length); j += g & 0x10 ? 1 : 3) {
          let t = strip.slice(j, j + 3);
          if (new Set(t).size < 3) continue;
          const [a, b, cc] = t.map((i) => verts[i][0]);
          if (pm.dot(cross(sub(b, a), sub(cc, a)), vsum(t.map((i) => verts[i][1]))) < 0) t = [t[1], t[0], t[2]];
          tris.push(t);
        }
      }
      p = e;
    }
    out.set(16 + k, [verts.map(([v]) => v), tris]);
  }
  return out;
}

const mostCommon = (xs) => {
  const n = new Map();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  let best = null;
  for (const [x, c] of n) if (best === null || c > best[1]) best = [x, c];
  return best[0];
};

// the driver file for who (a CHARS key): afs, Infinite World's archive; ct, Crazy Taxi's {exe, pol, motdc}
export async function iwDriver(afs, ct, which) {
  const who = CHARS[which], SLEEVE = who.sleeve, SKIN = who.skin;
  const c = new Chara(await afs.get(who.model));
  const drop = new Set(who.drop.flatMap((n) => [c.code + "_" + n, "X" + c.code + "_" + n])), dropTex = who.dropTex ?? [];
  c.tri = c.tri.filter((t) => !t.some((i) => drop.has(c.B[i])) && !dropTex.includes(c.T[t[0]]));
  const pics = textures(await afs.get(who.model + 1), true);
  for (const [entry, bone] of who.extra ?? []) addModel(c, pics, bundle(await afs.get(entry)), bone);
  const split = new Map();
  c.T.forEach((tx, i) => {
    const ra = c.RA[i];
    if (ra !== null && c.ramp.get(tx) !== ra) {
      const k = tx + "," + ra;
      if (!split.has(k)) { split.set(k, pics.length); pics.push(pics[tx]); c.ramp.set(pics.length - 1, ra); }
      c.T[i] = split.get(k);
    }
  });
  const J = (n) => c.joint(n), flip = (v) => [-v[0], v[1], -v[2]];
  const shoulder = new Set(["R", "L"].flatMap((s) => ["ARMROT", "CHN", "ARM1"].map((k) => c.code + "_" + s + k)));
  const axis = J("RARM1");
  for (let i = 0; i < c.P.length; i++) {
    if (SLEEVE !== null && (c.T[i] === SLEEVE || c.T[i] === SKIN) && shoulder.has(c.B[i])) {
      const x = Math.abs(c.P[i][0]);
      let k = 1.0 - 0.15 * Math.min(1.0, Math.max(0.0, (S_FADE - x) / (S_FADE - S_IN)));
      if (c.T[i] === SKIN) k = Math.min(k, 1.0 - 0.05 * Math.min(1.0, Math.max(0.0, (SKIN_FADE - x) / (SKIN_FADE - SKIN_OUT))));
      c.P[i] = [c.P[i][0], axis[1] + k * (c.P[i][1] - axis[1]), axis[2] + k * (c.P[i][2] - axis[2])];
    }
  }
  const hid = (i) => c.T[i] === SLEEVE && shoulder.has(c.B[i]) && HID_IN < Math.abs(c.P[i][0]) && Math.abs(c.P[i][0]) < HID_OUT;
  c.tri = c.tri.filter((t) => !t.every(hid));
  const zarm = new Map(c.bones.filter((b) => b.name.includes("ZARM")).map((b) => [b.name,
    Math.abs(b.P[0]) < Math.abs(J("LARM2")[0]) ? 4 : Math.abs(b.P[0]) < Math.abs(J("LHANDROT")[0]) ? 3 : 2]));
  const own = who.bones ?? {};
  const partOf = c.B.map((b) => zarm.get(b) || own[short(c.code, b)] || ctBone(c.code, b));

  const ref = ctPose(ctRecord(ct.motdc, STANDING, 1));
  const org = (b) => [ref[b].t[0], ref[b].t[1] + CT_PELVIS, ref[b].t[2]];
  const seg = { 7: ["RARM1", "RARM2", 6], 6: ["RARM2", "RHANDROT", 5], 5: ["RHANDROT", null, 6], 4: ["LARM1", "LARM2", 3], 3: ["LARM2", "LHANDROT", 2],
    2: ["LHANDROT", null, 3], 14: ["RLEG1", "RLEG2", 13], 13: ["RLEG2", "RFOOT1", 12], 12: ["RFOOT1", null, 13], 11: ["LLEG1", "LLEG2", 10],
    10: ["LLEG2", "LFOOT1", 9], 9: ["LFOOT1", null, 10] };
  const XF = new Map(), AT = new Map();
  const hipIw = add(J("RLEG1"), J("LLEG1")).map((x) => x / 2), hipCt = add(org(14), org(11)).map((x) => x / 2);
  const sT = (org(1)[1] - hipCt[1]) / (J("NECK")[1] - hipIw[1]);
  for (const b of [15, 8, 1]) { XF.set(b, [hipIw, I3, sT]); AT.set(b, hipCt); }
  const segs = Object.entries(seg).map(([b, s]) => [Number(b), ...s]);
  for (const [b, j0, j1, ch] of segs) if (j1) {
    const dIw = flip(sub(J(j1), J(j0))), dCt = sub(org(ch), org(b));
    XF.set(b, [J(j0), align(dIw, dCt), pm.norm(dCt) / pm.norm(dIw)]);
  }
  for (const [b, j0, j1, ch] of segs) if (!j1) XF.set(b, [J(j0), b === 5 || b === 2 ? XF.get(ch)[1] : I3, XF.get(ch)[2]]);
  const place = (i, b) => {
    const [j0, A, s] = XF.get(b);
    return add(AT.get(b) ?? org(b), pm.matvec(A, scale3(s, flip(sub(c.P[i], j0)))));
  };
  const shX = Math.abs(J("RARM1")[0]), elX = Math.abs(J("RARM2")[0]), armY = J("RARM1")[1], knY = J("RLEG2")[1];
  const ramp = (x, at) => Math.min(1.0, Math.max(0.0, (x - (at - BAND)) / (2 * BAND)));
  const world = (i, b) => {
    const x = Math.abs(c.P[i][0]), y = c.P[i][1];
    if ([8, 7, 6, 4, 3].includes(b) && (b !== 8 || y > armY - 1.5)) {
      const [up, fore] = c.P[i][0] < 0 ? [7, 6] : [4, 3], a = ramp(x, shX), e = ramp(x, elX);
      const w = [[8, 1 - a], [up, a * (1 - e)], [fore, a * e]];
      return w.filter(([, wk]) => wk > 0).reduce((s, [k, wk]) => add(s, scale3(wk, place(i, k))), [0, 0, 0]);
    }
    if ([14, 13, 11, 10].includes(b)) {
      const [th, sh] = c.P[i][0] < 0 ? [14, 13] : [11, 10], e = Math.min(1.0, Math.max(0.0, (knY - y + KNEE_BAND) / (2 * KNEE_BAND)));
      return 0 < e && e < 1 ? add(scale3(1 - e, place(i, th)), scale3(e, place(i, sh))) : place(i, e >= 1 ? sh : th);
    }
    return place(i, b);
  };

  // the textures with the ramp's lit band taken out where their alpha is 0, as 16 colours each
  const used = [...new Set(c.tri.map((t) => c.T[t[0]]))].sort((a, b) => a - b), num = new Map(used.map((t, k) => [t, k]));
  const texs = [], baked = new Map();
  for (const tx of used) {
    let src = pics[tx], rmap = c.ramp, rpics = pics;
    if (who.swap[tx]) {
      const [m2, t2] = who.swap[tx], other = new Chara(await afs.get(m2));
      rpics = textures(await afs.get(m2 + 1), true);
      src = rpics[t2];
      rmap = other.ramp.has(t2) ? new Map([[tx, other.ramp.get(t2)]]) : new Map();
    }
    const { w, h } = src, a = Float64Array.from(src.px);
    if (rmap.has(tx)) {
      const r = rpics[rmap.get(tx)], row = Array.from({ length: r.w }, (_, x) => [0, 1, 2].map((k) => r.px[(10 * r.w + x) * 4 + k]));
      let bi = 0;
      row.forEach((p, i) => { if (p[0] + p[1] + p[2] < row[bi][0] + row[bi][1] + row[bi][2]) bi = i; });
      const rc = row[bi];
      for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) a[4 * i + k] = Math.min(255, Math.max(0, a[4 * i + k] - rc[k] * (1 - a[4 * i + 3] / 255)));
    }
    baked.set(tx, { w, h, a });
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) rgb[3 * i + k] = Math.trunc(a[4 * i + k]);
    const { palette, index } = quantize(rgb, w, h, 16);
    const pal = Array.from({ length: 16 }, (_, i) => [...palette.slice(3 * i, 3 * i + 3), 128]);
    texs.push([null, num.get(tx), w, h, pal, index]);
  }
  const face = who.big.filter((t) => num.has(t)).map((t) => num.get(t));

  // a triangle to the part most of its vertices are in; across a joint, to the band
  const parts = new Map(), band = [];
  for (const t of c.tri) {
    const here = new Set([mostCommon(t.map((i) => partOf[i])), ...t.map((i) => partOf[i])]);
    if (here.size > 1) { band.push(t); continue; }
    for (const b of [...here].sort((x, y) => x - y)) { if (!parts.has(b)) parts.set(b, []); parts.get(b).push(t); }
  }
  const wkey = (p) => p.map((x) => npRound(x, 3)).join();
  let wnrm = new Map();
  if (band.length) {
    for (const t of [...[...parts.values()].flat(), ...band]) {
      const P = t.map((i) => world(i, partOf[i])), n = cross(sub(P[1], P[0]), sub(P[2], P[0]));
      for (const p of P) wnrm.set(wkey(p), add(wnrm.get(wkey(p)) ?? [0, 0, 0], n));
    }
    wnrm = new Map([...wnrm].map(([k, v]) => [k, v.map((x) => x / (pm.norm(v) || 1.0))]));
  }
  const models = new Map();
  for (const b of ORDER) {
    if (b === 0 || !parts.has(b)) continue;
    const o = org(b), R = ref[b].R, verts = [], uvs = [], tags = [], remap = new Map(), faces = [];
    for (const t of parts.get(b)) {
      faces.push(t.map((i) => {
        if (!remap.has(i)) {
          remap.set(i, verts.length);
          verts.push(pm.tmatvec(R, sub(world(i, b), o)));
          uvs.push([c.UV[i][0], c.UV[i][1] - 1.0]);
          tags.push(num.get(c.T[i]));
        }
        return remap.get(i);
      }));
    }
    const [rv, ru, rt, rg] = reduce(verts, uvs, faces, Math.max(8, Math.trunc(TARGET[b] * (who.scale ?? SCALE))), tags);
    const nl = wnrm.size ? rv.map((v) => pm.tmatvec(R, wnrm.get(wkey(add(o, pm.matvec(R, v)))) ?? pm.matvec(R, [0.0, 1.0, 0.0]))) : null;
    models.set(b, texModel(rv, ru, rt, rg, nl));
  }
  if (band.length) {
    const bv = [], bu = [], bt = [], bb = [], bre = new Map(), bf = [];
    for (const t of band) bf.push(t.map((i) => {
      if (!bre.has(i)) { bre.set(i, bv.length); bv.push(world(i, partOf[i])); bu.push([c.UV[i][0], c.UV[i][1] - 1.0]); bt.push(num.get(c.T[i])); bb.push(partOf[i]); }
      return bre.get(i);
    }));
    const frames = new Map([...new Set(bb)].map((b) => [b, [org(b), ref[b].R]]));
    models.set(24, bandModel(bv, bu, bf, bt, bb, frames, bv.map((v) => wnrm.get(wkey(v)) ?? [0.0, 1.0, 0.0])));
  }
  if (who.hands !== null) {
    const tx = mostCommon(parts.get(2).map((t) => c.T[t[0]])), { w, h, a } = baked.get(tx);
    const uvs = parts.get(2).filter((t) => c.T[t[0]] === tx).flatMap((t) => t.map((i) => c.UV[i]));
    const mod = (x, n) => ((x % n) + n) % n;
    const cols = uvs.map(([u, v]) => { const o = (mod(Math.trunc(v * h), h) * w + mod(Math.trunc(u * w), w)) * 4; return [a[o], a[o + 1], a[o + 2]]; });
    const med = [0, 1, 2].map((k) => {
      const s = cols.map((p) => p[k]).sort((x, y) => x - y), n = s.length;
      return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
    });
    let bi = 0, bd = Infinity;
    cols.forEach((p, i) => { const d = (p[0] - med[0]) ** 2 + (p[1] - med[1]) ** 2 + (p[2] - med[2]) ** 2; if (d < bd) { bd = d; bi = i; } });
    const uv = uvs[bi];
    for (const [b, [hv, ht]] of cabHands(ct.exe, ct.pol, who.hands)) models.set(b, texModel(hv, hv.map(() => [uv[0], uv[1] - 1.0]), ht, hv.map(() => num.get(tx))));
  }
  return writeParts(models, texs, face);
}
