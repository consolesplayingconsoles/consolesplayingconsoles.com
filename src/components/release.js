// An entry's release: its version, and the count of what visitors do with it.
import { el, link } from "../ui/ui.js";

// Something a visitor did, for the visit counter: `kind/entry`, with the entry's title beside it.
export const counted = (kind, mod, what = "") => window.goatcounter?.count?.({ path: `${kind}/${mod.id}`, title: [mod.title, what].filter(Boolean).join(": "), event: true });

export const versionLink = (mod) => mod.release_url
  ? link({ id: "entry-version", className: "version", href: mod.release_url, textContent: mod.version, title: "Release Notes" })
  : el("span", { id: "entry-version", className: "version", textContent: mod.version });
