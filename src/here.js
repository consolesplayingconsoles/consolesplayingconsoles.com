// Where the page is: its section, the section's folder, and the entry its address names.
import { SECTIONS } from "./site.js";
import "./components/picture.js";

export const section = SECTIONS.find((s) => s.id === document.body.dataset.section);

// The section's folder. Every entry has its own address under it (<section>/<id>/), so the files and links
// the page names are resolved from this folder whatever the address is.
export const home = new URL(`${section.id}/`, import.meta.url);
document.head.append(Object.assign(document.querySelector("base") ?? document.createElement("base"), { href: home.href }));

// The entry the address names, or "" on the section's own page.
export const wanted = () => location.href.startsWith(home.href) ? location.pathname.slice(home.pathname.length).split("/")[0] : "";

export const get = async (url, type) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return type === "bytes" ? new Uint8Array(await r.arrayBuffer()) : r.json();
};
