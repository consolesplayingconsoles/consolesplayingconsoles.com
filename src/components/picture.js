// The sizes the build made of each picture (site.js SIZES), given to the design system's pictures (ui.js img).
import * as site from "../site.js";
import { setSizer } from "../ui/ui.js";

const root = new URL("../", import.meta.url).href;
const sizes = site.SIZES ?? {};   // a page still running an older site.js has none: each picture its own file
const at = (path) => root + path.split("/").map(encodeURIComponent).join("/");

setSizer((src) => {
  const url = new URL(src, document.baseURI).href.split(/[?#]/)[0];
  const made = url.startsWith(root) && sizes[decodeURIComponent(url.slice(root.length))];
  return made ? made.map(([path, width]) => `${at(path)} ${width}w`).join(", ") : null;
});
