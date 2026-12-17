// A Dreamcast disc's data track (a GDI's track of 2352-byte Mode 1 sectors), patched without loading it:
// only the sectors a patch reads are read, and the result is the player's own file with the changed sectors
// put in its place. Sectors are numbered as on the disc; `start` is the track's first. No page code.

export const RAW = 2352, DATA = 2048, HEAD = 16;

// ---- Mode 1 error codes: EDC over the header and data, P and Q parity over the sector (ECMA-130) ----
const edcTable = new Uint32Array(256), mul2 = new Uint8Array(256), div3 = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  let e = i;
  for (let k = 0; k < 8; k++) e = e & 1 ? (e >>> 1) ^ 0xd8018001 : e >>> 1;
  edcTable[i] = e >>> 0;
  const d = (i << 1) ^ (i & 0x80 ? 0x11d : 0);
  mul2[i] = d;
  div3[i ^ d] = i;
}

function parity(sector, majors, minors, majorStep, minorStep, at) {
  const size = majors * minors;
  for (let major = 0; major < majors; major++) {
    let i = (major >> 1) * majorStep + (major & 1), a = 0, b = 0;
    for (let minor = 0; minor < minors; minor++) {
      const x = sector[12 + i];
      i += minorStep;
      if (i >= size) i -= size;
      a = mul2[a ^ x];
      b ^= x;
    }
    a = div3[mul2[a] ^ b];
    sector[at + major] = a;
    sector[at + major + majors] = a ^ b;
  }
}

// Fills in a Mode 1 sector's codes after its 2048 bytes of data changed.
export function seal(sector) {
  let edc = 0;
  for (let i = 0; i < HEAD + DATA; i++) edc = (edc >>> 8) ^ edcTable[(edc ^ sector[i]) & 0xff];
  new DataView(sector.buffer, sector.byteOffset).setUint32(HEAD + DATA, edc >>> 0, true);
  sector.fill(0, HEAD + DATA + 4, HEAD + DATA + 12);
  parity(sector, 86, 24, 2, 86, 0x81c);
  parity(sector, 52, 43, 86, 88, 0x8c8);
}

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const rawRun = (file, start, [sector, count]) => bytesOf(file.slice((sector - start) * RAW, (sector - start + count) * RAW));

// The data of runs of sectors ([sector, count], ...), joined in order.
export async function readRuns(file, start, runs) {
  const out = new Uint8Array(runs.reduce((n, [, count]) => n + count, 0) * DATA);
  let at = 0;
  for (const run of runs) {
    const raw = await rawRun(file, start, run);
    if (raw.length !== run[1] * RAW) throw new Error(`${file.name ?? "the disc"} ends before sector ${run[0] + run[1]}`);
    for (let s = 0; s < raw.length; s += RAW, at += DATA) out.set(raw.subarray(s + HEAD, s + HEAD + DATA), at);
  }
  return out;
}

// The whole track with `data` (joined in the order of `runs`, which go up and do not overlap) written into those
// sectors: a Blob of the untouched parts of the player's file and the new sectors, so nothing else is in memory.
// A track of a CHD gives the whole CHD (`known`: its checksums, from the release).
export async function writeRuns(file, start, runs, data, known) {
  const fresh = [];
  let from = 0, at = 0;
  for (const run of runs) {
    const offset = (run[0] - start) * RAW;
    if (offset < from) throw new Error("the patch's sectors are out of order");
    const raw = await rawRun(file, start, run);   // each sector keeps its own header
    for (let s = 0; s < raw.length; s += RAW, at += DATA) {
      const sector = raw.subarray(s, s + RAW);
      sector.set(data.subarray(at, at + DATA), HEAD);
      seal(sector);
    }
    fresh.push([offset, raw]);
    from = offset + raw.length;
  }
  if (at !== data.length) throw new Error("the patch does not fill its sectors");
  if (file.withRuns) return file.withRuns(fresh, known);
  const parts = [];
  from = 0;
  for (const [offset, raw] of fresh) { parts.push(file.slice(from, offset), raw); from = offset + raw.length; }
  parts.push(file.slice(from));
  return new Blob(parts, { type: "application/octet-stream" });
}
