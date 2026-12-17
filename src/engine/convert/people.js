// Crazy Taxi's people: rotations and transforms as the Walking Tour tools work them (walking-tour/tools/vt_retarget.py),
// the skeleton humanDraw draws and a record of its motions. No page code.
import { psum, f32s, i32, u32 } from "./py.js";

const R3 = [0, 1, 2];
export const mul = (a, b) => R3.map((i) => R3.map((j) => psum(R3.map((k) => a[i][k] * b[k][j]))));
export const mv = (a, v) => R3.map((i) => psum(R3.map((k) => a[i][k] * v[k])));
export const rx = (t) => { const c = Math.cos(t), s = Math.sin(t); return [[1, 0, 0], [0, c, -s], [0, s, c]]; };
export const ry = (t) => { const c = Math.cos(t), s = Math.sin(t); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; };
export const rz = (t) => { const c = Math.cos(t), s = Math.sin(t); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; };
export const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const ang = (v) => v * 2 * Math.PI / 65536;
export const sub = (a, b) => R3.map((i) => a[i] - b[i]);
export const dot = (a, b) => psum(R3.map((i) => a[i] * b[i]));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const T3 = (r) => R3.map((i) => R3.map((j) => r[j][i]));
export function norm(v) {
  const l = Math.sqrt(psum(v.map((x) => x * x))) || 1;
  return v.map((x) => x / l);
}

// a rigid transform, right-multiplied like nlTranslate/nlRotate
export class M {
  constructor(R = I3, t = [0, 0, 0]) { this.R = R; this.t = t; }
  T(v) { const d = mv(this.R, v); return new M(this.R, R3.map((i) => this.t[i] + d[i])); }
  Rot(r) { return new M(mul(this.R, r), this.t); }
}

export const CT_PARENT = { 0: null, 8: 0, 1: 8, 4: 8, 3: 4, 2: 3, 7: 8, 6: 7, 5: 6, 15: 0, 11: 15, 10: 11, 9: 10, 14: 15, 13: 14, 12: 13 };
const CT_OFS = { 1: [4.4849, 0, 0], 4: [3.6611, 0.056, -1.7876], 3: [2.508, 0, 0], 2: [2.5145, 0, 0],
  7: [3.6611, 0.056, 1.7876], 6: [2.508, 0, 0], 5: [2.5145, 0, 0],
  11: [1.1603, 0.1486, -1.1764], 10: [4.051, 0, 0], 9: [4.2466, 0, 0],
  14: [1.1603, 0.1486, 1.1764], 13: [4.051, 0, 0], 12: [4.2466, 0, 0] };
export const ORDER = [0, 8, 1, 4, 3, 2, 7, 6, 5, 15, 11, 10, 9, 14, 13, 12];
export const CT_PELVIS = 10.58;
export const STANDING = 0x0CAE3244;      // Crazy Taxi's standing motion (MOTDC.BIN), record 1
export const CT_ANKLE = 1.25;            // its ankle height in that pose
export const CLEAR = 1.0;                // no joint closer to the ground than this: about half a limb's thickness

export function ctRecord(motdc, header, i) {
  const data = u32(motdc, header - 0x0C880000 + 8);
  void i32;
  const o = data - 0x0C880000 + 396 * i;
  return Array.from({ length: 33 }, (_, v) => f32s(motdc, o + 12 * v, 3));
}

// world transforms of Crazy Taxi's bones for a record (root translation left out)
export function ctPose(rec) {
  const W = {};
  for (const b of ORDER) {
    const a = rec[1 + 2 * b], c = rec[2 + 2 * b];
    const R = T3([a, c, cross(a, c)]);
    const p = CT_PARENT[b];
    W[b] = p === null ? new M(R) : W[p].T(CT_OFS[b] ?? [0, 0, 0]).Rot(R);
  }
  return W;
}

// a clip file: "MOVE", the clip count, per clip {frame count, offset of its records}, then each clip's records (record 0 a copy
// of record 1), 33 vectors each
export function moveFile(clips, Out) {
  const head = 8 + 8 * clips.length, out = new Out().u32(0x45564F4D, clips.length);
  let at = 0;
  for (const recs of clips) { out.u32(recs.length, head + at); at += (recs.length + 1) * 396; }
  for (const recs of clips) for (const rec of [recs[0], ...recs]) for (const v of rec) out.f32(...v);
  return out.done();
}
