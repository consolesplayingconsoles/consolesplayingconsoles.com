// Runs generate.js off the page: { recipes, files, base } in (base: the entry's folder, where the release's own files are);
// { at } before each file, then { made } or { error } out.
import { generate } from "./generate.js";

const shippedFrom = (base) => async (name) => {
  const r = await fetch(new URL(name, base));
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

self.onmessage = async ({ data: { recipes, files, base } }) => {
  try {
    const made = (await generate(recipes, files, (at) => self.postMessage({ at }), shippedFrom(base))).map((b) => b.slice());
    self.postMessage({ made }, made.map((b) => b.buffer));
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
