// The files on a game's data track or ISO, read from the player's own file without loading all of it, and the archive
// formats the converters open (PRS, AFS). No page code.
import { u8, u16, u32, text } from "./py.js";

// A track's ISO 9660 volume: `start` is the track's first sector on the disc (45000 for a GDI's data track, 0 for an ISO),
// `raw` its sectors' size (2352 for a GDI track, 2048 for an ISO).
export async function openTrack(file, { start = 45000, raw = 2352 } = {}) {
  const skip = raw === 2352 ? 16 : 0;
  async function read(lba, size) {
    const n = Math.ceil(size / 2048);
    const at = (lba - start) * raw;
    const bytes = new Uint8Array(await file.slice(at, at + n * raw).arrayBuffer());
    if (bytes.length < n * raw) throw new Error(`${file.name ?? "the disc"} ends before sector ${lba + n}`);
    if (raw === 2048) return bytes.subarray(0, size);
    const out = new Uint8Array(n * 2048);
    for (let i = 0; i < n; i++) out.set(bytes.subarray(i * raw + skip, i * raw + skip + 2048), i * 2048);
    return out.subarray(0, size);
  }
  const pvd = await read(start + 16, 2048);
  if (text(pvd, 1, 5) !== "CD001") throw new Error(`${file.name ?? "the disc"} has no ISO 9660 volume`);
  const files = new Map();
  async function walk(lba, size, prefix) {
    const data = await read(lba, size);
    for (let i = 0; i < data.length;) {
      const n = data[i];
      if (!n) { i = (Math.floor(i / 2048) + 1) * 2048; continue; }
      const len = data[i + 32];
      if (!(len === 1 && data[i + 33] < 2)) {
        const path = prefix + "/" + text(data, i + 33, len).split(";")[0];
        if (u8(data, i + 25) & 2) await walk(u32(data, i + 2), u32(data, i + 10), path);
        else files.set(path.toUpperCase(), [u32(data, i + 2), u32(data, i + 10)]);
      }
      i += n;
    }
  }
  await walk(u32(pvd, 156 + 2), u32(pvd, 156 + 10), "");
  return {
    has: (name) => files.has("/" + name.toUpperCase()),
    async file(name) {
      const f = files.get("/" + name.toUpperCase());
      if (!f) throw new Error(`${file.name ?? "the disc"} has no ${name}`);
      return read(...f);
    },
    async part(name, offset, size) {          // size bytes of a file from offset, read alone (an archive's entry)
      const f = files.get("/" + name.toUpperCase());
      if (!f) throw new Error(`${file.name ?? "the disc"} has no ${name}`);
      const first = Math.floor(offset / 2048), skip = offset - first * 2048;
      return (await read(f[0] + first, skip + size)).subarray(skip);
    },
  };
}

// a PRS file unpacked
export function prs(src) {
  let out = new Uint8Array(Math.max(1024, src.length * 8)), n = 0, p = 0, bits = 0, left = 0;
  const put = (x) => {
    if (n === out.length) { const o = new Uint8Array(out.length * 2); o.set(out); out = o; }
    out[n++] = x;
  };
  const bit = () => {
    if (!left) { bits = src[p++]; left = 8; }
    const b = bits & 1;
    bits >>= 1;
    left--;
    return b;
  };
  for (;;) {
    if (bit()) { put(src[p++]); continue; }
    let off, ln;
    if (bit()) {
      const lo = src[p], hi = src[p + 1];
      p += 2;
      if (!lo && !hi) return out.slice(0, n);
      off = ((hi << 8 | lo) >> 3) - 0x2000;
      ln = lo & 7;
      if (!ln) ln = src[p++] + 1;
      else ln += 2;
    } else {
      ln = bit() << 1;
      ln = (ln | bit()) + 2;
      off = src[p++] - 0x100;
    }
    for (let i = 0; i < ln; i++) put(out[n + off]);
  }
}

export { u16 };
