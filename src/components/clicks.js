// Counts the links that leave the site, and the socials, from one place: what is clicked anywhere on the page.
// The buttons with a count of their own (a download, a post's button) are left to it.
import { counted } from "./release.js";

const OWN = '[id^="download-"], .post > .cta';

function clicked(e) {
  if (e.type === "auxclick" && e.button !== 1) return;   // the middle button opens a tab too
  const node = e.target.closest?.("a[href], #socials button");
  if (!node || node.matches(OWN)) return;
  if (node.closest("#socials")) return counted("social", { id: node.id.replace("social-", ""), title: node.title });
  if (!/^https?:$/.test(node.protocol) || node.origin === location.origin) return;
  counted("link", { id: node.host.replace(/^www\./, "") + node.pathname.replace(/\/$/, ""), title: node.textContent.trim() || node.title || node.host });
}

export const countClicks = () => ["click", "auxclick"].forEach((type) => document.addEventListener(type, clicked));
