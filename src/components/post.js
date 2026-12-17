// A news post. Its pieces (entries.json) are made from its Markdown by build.py; each is drawn here.
import { SECTIONS } from "../site.js";
import { get } from "../here.js";
import { entryCard, relatedCard } from "./entry-card.js";
import { video, tile } from "./video.js";
import { counted } from "./release.js";
import { el, link, copy, overline, day, heading, grid, wideGrid, buttonLink, tiles, gallery, bullets, projectCard, tag } from "../ui/ui.js";

// The frame: the date and title (a link to its own page, unless it is there already), then its pieces.
const frame = ({ id, href, name, date, alone }, ...children) => el("article", { id, className: "post" },
  overline(day(date), { id: `${id}-date` }),
  el(alone ? "h1" : "h2", { id: `${id}-title`, className: "title" }, alone ? name : link({ href, textContent: name })), ...children);

export const feed = (props, ...children) => el("div", { className: "feed", ...props }, ...children);

// The entries of the sections that posts show cards of, by section.
const entries = {};
export const loadCards = async (posts) => Promise.all([...new Set(posts.flatMap((p) => p.blocks).flatMap((b) => b.cards ?? []).filter((c) => c.section).map((c) => c.section))]
  .map(async (id) => { entries[id] = await get(`../${id}/entries.json`); }));

// A post's button, its clicks counted.
const postButton = (p, label, href, id) => buttonLink(label, { id, href, onclick: () => counted("post", p, label) });

const PIECES = {
  text: (b, id) => copy(b.text, { id }),
  heading: (b, id) => heading(b.heading, { id }),
  bullets: (b, id) => bullets(id, b.bullets),
  numbers: (b, id) => bullets(id, b.numbers, "ol"),
  // photos are smoothed and PNG screenshots keep their pixels; a picture on its own takes the whole width
  pictures: (b, id) => gallery({ id, className: `gallery ${b.pictures.length === 1 ? "single" : ""} ${b.pictures.some((p) => /\.png$/i.test(p.src)) ? "" : "smooth"}` },
    b.pictures.map((p) => p.src), b.pictures.map((p) => p.alt), id, b.pictures.length === 1 ? "(max-width: 1079px) 100vw, 1000px" : "(max-width: 699px) 50vw, 500px"),
  video: (b, id) => video({ id, url: b.video, name: b.label }),
  button: (b, id, p) => postButton(p, b.button, b.url, id),
  // cards of one section are its own; of several, one row of equal cards
  // a picture that links to itself: drawn as a figure, opened whole on click
  figure: (b, id) => el("a", { id, href: b.figure, target: "_blank", rel: "noopener" }, el("img", { className: "figure", src: b.figure, alt: b.alt })),
  cards: (b, id) => {
    if (b.cards[0].url) {   // projects on GitHub, with their own description
      return Object.assign(wideGrid(...b.cards.map((c, i) => projectCard({ id: `${id}-${i + 1}`, href: c.url, name: c.label, text: c.text,
        tags: [tag(`By ${c.owner}`)] }))), { id });
    }
    if (new Set(b.cards.map((c) => c.section)).size > 1) {
      return Object.assign(grid(...b.cards.map((c) => relatedCard(SECTIONS.find((s) => s.id === c.section),
        entries[c.section].find((m) => m.id === c.id), { from: `../${c.section}/`, id: `${id}-${c.id}` }))), { id });
    }
    const of = SECTIONS.find((s) => s.id === b.cards[0].section);
    return Object.assign((of.kind === "projects" ? wideGrid : grid)(...b.cards.map((c) =>
      entryCard(of, entries[of.id].find((m) => m.id === c.id), { from: `../${of.id}/`, id: `${id}-${c.id}` }))), { id });
  },
  covers: (b, id) => tiles({ id }, ...b.covers.map((c, i) => tile({ id: `${id}-${i + 1}`, label: c.label, cover: c.cover, href: c.url }))),
};

// A post, from its entry; `alone` on its own page.
export const newsPost = (p, alone) => frame({ id: `post-${p.id}`, href: `${p.id}/`, name: p.title, date: p.released, alone },
  ...p.blocks.map((b, i) => PIECES[Object.keys(b)[0]](b, `post-${p.id}-${i + 1}`, p)),
  p.cta ? postButton(p, p.cta.label, p.cta.url, `post-${p.id}-button`) : null);
