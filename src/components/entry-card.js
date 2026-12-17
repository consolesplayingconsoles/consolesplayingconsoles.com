// An entry's card, the same in its section's list and in a news post. `from` is the way to the entry's
// section from the page's own folder: nothing in its list, "../mods/" in a post.
import { tag, card, projectCard, badge, meter, icon } from "../ui/ui.js";

export const shortConsole = (name) => name.replace("Sega ", "");
export const consolesOf = (m) => m.consoles ?? [m.console];   // a mod for several consoles lists them all
const month = (date) => new Date(date).toLocaleDateString("en", { month: "short", year: "numeric" });

// what a project has: its console or device, then what it carries
export const marksOf = (m) => [...m.tags.map((t) => badge(t, "alt")), ...m.badges.map((b) => badge(b))];
export const progressOf = (m) => m.progress === undefined ? null : meter(m.progress, `${m.progress}% of Functions`);
// A section that asks for pictures shows each project's first photo.
const pictureOf = (m) => m.images?.[0];

// the console (tiny), the game, then the mod
const gameCard = (m, at, grouped) => card({ ...at(m.card ?? m.images[0]), over: grouped ? null : m.game,
  top: consolesOf(m).map((c) => shortConsole(c).replace(" / Genesis", "")).join("/\u200b"), name: m.title,
  tags: [m.language ? tag(m.language) : null, m.released ? tag(month(m.released)) : null], status: how(m) });
// how a mod is had, as a status badge with an icon (not a call to action: the whole card is the link)
function how(m) {
  const b = badge(m.downloads ? "Download" : "Patch in Browser", m.downloads ? "get" : "");
  b.prepend(icon(m.downloads ? "download" : "upload"));
  return b;
}

const projectCardOf = (m, at, pictures) => projectCard({ ...at(pictures ? pictureOf(m) : undefined), name: m.title, text: m.description,
  progress: progressOf(m), marks: marksOf(m),
  tags: [m.fork_of ? tag(`Fork of ${m.fork_of}`) : m.owner === "consolesplayingconsoles" ? null : tag(`By ${m.owner}`),
    tag(`Updated ${month(m.released)}`)] });

// Entries of different sections side by side, all the same card: a picture, the section, the name and the date.
export const relatedCard = (section, m, { from, id }) => card({ id, href: `${from}${m.id}/`, image: from + (m.card ?? pictureOf(m)),
  top: section.name, name: m.title, tags: [tag(month(m.released))] });

export function entryCard(section, m, { from = "", id = `entry-${m.id}`, grouped = false } = {}) {
  const at = (image) => ({ id, href: `${from}${m.id}/`, image: image && from + image });
  return section.kind === "projects" ? projectCardOf(m, at, section.pictures) : gameCard(m, at, grouped);
}
