// Videos on YouTube and Instagram: their players, their covers, and an entry's own set of them.
import { el, icon, link, heading, button, tiles, embed, embeds } from "../ui/ui.js";

// A YouTube link's video id (watch, shorts or youtu.be), or null for any other link.
export const youtubeId = (url) => url.match(/(?:youtube\.com\/(?:shorts\/|watch\?v=)|youtu\.be\/)([\w-]{11})/)?.[1] ?? null;

// Instagram's player for a reel or post link, or null for any other link.
export const instagramPlayer = (url) => url.match(/^(https:\/\/www\.instagram\.com\/(?:reel|p)\/[\w-]+)/)?.[1].concat("/embed/") ?? null;

// The player for a YouTube or Instagram link, in the page.
export const video = ({ id, url, name }) => youtubeId(url)
  ? embed({ id, src: `https://www.youtube-nocookie.com/embed/${youtubeId(url)}`, name, wide: !url.includes("/shorts/") })
  : Object.assign(embed({ id, src: instagramPlayer(url), name }), { className: "embed instagram" });

// A video from another site: its cover, a play button and a label. With a `player` address a click
// plays it over the page, so nothing of that site loads before the visitor asks; the link stays for
// opening it there.
export function tile({ id, label, cover, href, player }) {
  const node = link({ id, className: "tile", href }, el("i", { className: "tile-play" }, icon("play")), el("b", { textContent: label }));
  if (cover) node.style.backgroundImage = `url("${cover}")`;
  if (player) node.addEventListener("click", (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    play({ id: `${id}-player`, src: player, name: label, href });
  });
  return node;
}

// A player over the page, closed with its button, Escape or a click outside it.
function play({ id, src, name, href }) {
  const box = el("dialog", { id, className: "player" },
    el("div", { className: "player-bar" }, link({ id: `${id}-source`, href, textContent: "Open on Instagram" }), button("Close", { id: `${id}-close`, onclick: () => box.close() })),
    embed({ id: `${id}-frame`, src, name }));
  box.addEventListener("click", (e) => { if (e.target === box) box.close(); });
  box.addEventListener("close", () => box.remove());
  document.body.append(box);
  box.showModal();
}

// YouTube videos play in the page, in their own section; Instagram's are covers that open there,
// or that play over the page when the entry marks the reel `embed` (one with no licensed music, which Instagram lets play outside it).
export function videos(mod) {
  const youtube = mod.reels.filter((r) => youtubeId(r.url));
  const instagram = mod.reels.filter((r) => !youtubeId(r.url));
  const shorts = youtube.every((r) => r.url.includes("/shorts/"));
  return [
    ...(youtube.length === 0 ? [] : [heading(shorts ? "YouTube Shorts" : "YouTube"), embeds({ id: "videos" }, ...youtube.map((r, i) =>
      video({ id: `video-${i + 1}`, url: r.url, name: `${mod.title}: ${r.label}` })))]),
    ...(instagram.length === 0 ? [] : [heading("Instagram Reels"), tiles({ id: "reels" }, ...instagram.map((r, i) =>
      tile({ id: `reel-${i + 1}`, label: r.label, cover: r.cover, href: r.url, player: r.embed ? instagramPlayer(r.url) : null })))]),
  ];
}
