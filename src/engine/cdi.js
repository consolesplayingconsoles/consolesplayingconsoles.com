// A disc as a CDI (DiscJuggler's image), for the copies a release knows: the CD's files are the disc's own, moved. A
// layout from the site's data says where they are: the track's first sector `start`, the disc's sectors in `map` ([first sector, count, the CDI's
// sector], ...), stored `sector` bytes apart from `offset`, each with its data `head` bytes in (Mode 2 Form 1, without the
// error codes, which are made when the disc is burnt). No page code.

import { RAW, DATA, HEAD } from "./disc.js";
import { sha1 } from "./patcher.js";

const bytes = async (b) => new Uint8Array(await b.arrayBuffer());

// The layout a file is, of those a source lists: its size, then a range of its bytes, by SHA-1.
export async function cdiLayout(source, file) {
  for (const layout of source.cdi ?? []) {
    const [from, to] = layout.check.range;
    if (file.size === layout.size && (await sha1(await bytes(file.slice(from, to)))) === layout.check.sha1) return layout;
  }
  return null;
}

// The disc's track where the engine takes a file: a slice gives each sector's 2048 bytes of data in a sector of the
// track's own size (the engine reads only the data), and the CDI made again with runs of it changed.
export class CdiTrack extends Blob {
  constructor(file, layout, source) { super(); this.cdi = file; this.layout = layout; this.start = layout.start; this.length = source.size; }
  get name() { return this.cdi.name; }
  get size() { return this.length; }
  // where a disc sector is in the CDI
  at(sector) {
    const run = this.layout.map.find(([first, count]) => sector >= first && sector < first + count);
    if (!run) throw new Error("this CDI does not hold the sectors the patch needs");
    return this.layout.offset + (run[2] + sector - run[0]) * this.layout.sector;
  }
  slice(from = 0, to = this.size) {
    return { arrayBuffer: async () => {
      const first = this.start + Math.floor(from / RAW), count = Math.ceil(to / RAW) - Math.floor(from / RAW), out = new Uint8Array(count * RAW);
      for (let k = 0; k < count; k++) {
        const at = this.at(first + k) + this.layout.head;
        out.set(await bytes(this.cdi.slice(at, at + DATA)), k * RAW + HEAD);
      }
      return out.buffer.slice(from - Math.floor(from / RAW) * RAW, from - Math.floor(from / RAW) * RAW + (to - from));
    } };
  }
  // runs: [[offset in the track, the bytes of whole sectors], ...]: their data goes into the CDI's sectors
  async withRuns(runs) {
    const { sector: size, head } = this.layout, changed = [];
    for (const [offset, raw] of runs) for (let k = 0; k < raw.length / RAW; k++) {
      const at = this.at(this.start + offset / RAW + k), sector = await bytes(this.cdi.slice(at, at + size));   // it keeps its own subheader
      if (sector.subarray(head + DATA).some((x) => x)) throw new Error("this CDI keeps error codes, which the page does not write");
      sector.set(raw.subarray(k * RAW + HEAD, k * RAW + HEAD + DATA), head);
      changed.push([at, sector]);
    }
    changed.sort((a, b) => a[0] - b[0]);
    const parts = [];
    let from = 0;
    for (const [at, sector] of changed) { parts.push(this.cdi.slice(from, at), sector); from = at + size; }
    parts.push(this.cdi.slice(from));
    return new Blob(parts, { type: "application/octet-stream" });
  }
}
