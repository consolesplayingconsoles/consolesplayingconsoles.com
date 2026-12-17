// A section's catalogue: the list and one page per entry. The section's wording comes from
// data/site.json; its entries from entries.json.

import { section, home, wanted, get } from "./here.js";
import { entryCard, marksOf, progressOf, shortConsole, consolesOf } from "./components/entry-card.js";
import { patchPanels } from "./components/patch-panel.js";
import { downloadPanel } from "./components/download-panel.js";
import { videos } from "./components/video.js";
import { el, slug, lead, copy, overline, title, heading, chip, chips, toolbar, badges, part, grid, wideGrid, group,
  panel, buttonLink, backLink, skeleton, loading, gallery, fold, table, bullets, note } from "./ui/ui.js";

const view = document.getElementById("view");
const show = { only: null, sort: "latest" }; // the list's filter and order, kept while the page is open
const projects = section.kind === "projects"; // text cards that open the project itself; no pages of its own
const sorts = projects ? { latest: "Latest", az: "A-Z" } : { latest: "Latest", az: "A-Z", game: "By Game" };

const catalogue = get("entries.json");

const byLatest = (a, b) => (b.released ?? "").localeCompare(a.released ?? "") || a.title.localeCompare(b.title);
const byName = (a, b) => a.title.localeCompare(b.title);

const cardOf = (m, grouped) => entryCard(section, m, { grouped });

// A section of projects: its groups (the section's own, in its order, each with an optional line
// about it), each split into its parts when the section has any, each sorted as chosen.
function projectCards(shown, order) {
  const groups = section.group;
  if (!groups) return wideGrid(...shown.sort(order).map((m) => cardOf(m)));
  return wideGrid(...Object.entries(groups.names).map(([key, name]) => {
    const of = shown.filter((m) => m[groups.by] === key);
    const rows = !groups.parts ? of.sort(order).map((m) => cardOf(m)) : Object.entries(groups.parts.names).flatMap(([value, label]) => {
      const inPart = of.filter((m) => m[groups.parts.by] === value).sort(order);
      return inPart.length === 0 ? [] : [part(label, { id: `group-${key}-${slug(value)}` }), ...inPart.map((m) => cardOf(m))];
    });
    return of.length === 0 ? null : group({ id: `group-${key}`, name, count: of.length, about: groups.about?.[key] }, ...rows);
  }));
}

const HERE = Symbol("patched on the page");

// The list: filtered by the section's own field (console, language, status), in the chosen order.
function list(entries) {
  const by = section.filter;
  const of = (m) => (by === "console" ? consolesOf(m) : [m[by]]);   // an entry's values: a mod for two consoles counts under both
  const values = by ? [...new Set(entries.flatMap(of))].sort() : [];
  // Where only some entries are patched on the page, those get a filter of their own beside the field's.
  const here = projects ? [] : entries.filter((m) => !m.downloads);
  const shown = entries.filter((m) => !show.only || (show.only === HERE ? !m.downloads : of(m).includes(show.only)));
  const pick = (change) => () => { Object.assign(show, change); list(entries); };
  let cards;
  if (projects) cards = null;
  else if (show.sort === "game") {
    cards = [...new Set(shown.map((m) => m.game))].sort().map((game) => {
      const of = shown.filter((m) => m.game === game).sort(byLatest);
      return group({ id: `game-${slug(game)}`, name: game, count: of.length }, ...of.map((m) => cardOf(m, true)));
    });
  } else cards = shown.sort(show.sort === "az" ? byName : byLatest).map((m) => cardOf(m));
  view.replaceChildren(
    lead(section.tagline, { id: "tagline" }),
    toolbar(
      !by ? null : chips(null, chip(`All ${entries.length}`, { id: "filter-all", on: !show.only, onclick: pick({ only: null }) }),
        ...values.map((v) => chip(`${shortConsole(v)} ${entries.filter((m) => of(m).includes(v)).length}`,
          { id: `filter-${slug(v)}`, on: show.only === v, onclick: pick({ only: v }) })),
        here.length === 0 || here.length === entries.length ? null
          : chip(`Patch in Browser ${here.length}`, { id: "filter-here", on: show.only === HERE, onclick: pick({ only: HERE }) })),
      chips("Sort", ...Object.entries(sorts).map(([key, name]) =>
        chip(name, { id: `sort-${key}`, tone: "alt", on: show.sort === key, onclick: pick({ sort: key }) })))),
    Object.assign(projects ? projectCards(shown, show.sort === "az" ? byName : byLatest) : grid(...cards), { id: "entries" }));
}

const listSkeleton = () => loading(skeleton("line"), skeleton("bar"), projects
  ? wideGrid(...Array.from({ length: 6 }, () => skeleton("project"))) : grid(...Array.from({ length: 8 }, () => skeleton("card"))));
const pageSkeleton = () => loading(skeleton("line"), skeleton("bar"),
  el("div", { className: "split" }, el("div", { className: "gallery" }, ...Array.from({ length: 4 }, () => skeleton("shot"))), skeleton("side")));

// The buttons for an entry's own links: secondary ones, beside the page's main button.
const linkButtons = (links) => links.map((l, i) => buttonLink(l.label, { id: `link-${i + 1}`, className: "cta alt", href: l.url }));

async function page(mod) {
  const side = mod.downloads ? [downloadPanel(mod)] : await patchPanels(mod);
  view.replaceChildren(
    backLink(section.back, { id: "back", href: "./" }),
    overline(`${mod.game} · ${consolesOf(mod).map(shortConsole).join(", ")}`, { id: "entry-game" }),
    title(mod.title, { id: "entry-title" }),
    el("div", { className: "split" },
      el("div", {},
        copy(mod.summary, { id: "entry-summary" }),
        mod.images.length === 0 ? null : gallery({ id: "shots" }, mod.images, `${mod.title} screenshot`),
        ...videos(mod),
        heading("Details"),
        fold(section.features, bullets("features", mod.features)),
        ...mod.tables.map((t) => fold(t.title, table(`table-${slug(t.title)}`, t.head, t.rows),
          t.footnote ? note({ id: `table-${slug(t.title)}-note` }, t.footnote) : null)),
        mod.notes.length === 0 ? null : fold(section.notes, bullets("notes", mod.notes)),
        (mod.credits ?? []).length === 0 ? null : fold(section.credits, bullets("credits", mod.credits))),
      el("div", { className: "stack" }, ...side,
        (mod.links ?? []).length === 0 ? null : panel({ id: "links", name: "Links" }, ...linkButtons(mod.links)))));
  scrollTo(0, 0);
}

// A project's own page: what it is (its longer text, a paragraph per blank line), its progress,
// pictures and videos, and its links beside them: its code first, then the project it was forked from.
function projectPage(m) {
  const text = (m.summary ?? m.description).split("\n\n");
  view.replaceChildren(
    backLink(section.back, { id: "back", href: "./" }),
    ...(m.fork_of ? [overline(`Fork of ${m.fork_of}`, { id: "entry-origin" })]
      : m.owner === "consolesplayingconsoles" ? [] : [overline(`By ${m.owner}`, { id: "entry-origin" })]),
    title(m.title, { id: "entry-title" }),
    el("div", { className: "split" },
      el("div", {}, ...text.map((t, i) => copy(t, { id: i ? `entry-summary-${i + 1}` : "entry-summary" })),
        Object.assign(badges(...marksOf(m)), { id: "entry-badges" }),
        m.status_badge ? el("img", { id: "entry-status", className: "status-badge", src: m.status_badge.src, alt: m.status_badge.alt }) : progressOf(m),
        ...m.figures.map((f, i) => el("a", { id: `figure-${i + 1}`, href: f.src, target: "_blank", rel: "noopener" },
          el("img", { className: "figure", src: f.src, alt: f.alt }))),
        m.images.length === 0 ? null : gallery({ id: "shots", className: "gallery smooth", ...(m.columns ? { style: `--columns: ${m.columns}` } : {}) }, m.images, `${m.title} picture`), ...videos(m),
        ...m.lists.map((l) => fold(l.title, bullets(`list-${slug(l.title)}`, l.items)))),
      panel({ id: "links", name: "Links" },
        buttonLink("View on GitHub", { id: "link-github", href: m.url }, "github"),
        m.fork_of ? buttonLink("Original Project", { id: "link-original", className: "cta alt", href: `https://github.com/${m.fork_of}` }) : null,
        ...linkButtons(m.links))));
  scrollTo(0, 0);
}

const inSection = (id) => new URL(id ? `${id}/` : "", home).href;

async function route() {
  try {
    if (location.hash.startsWith("#/")) history.replaceState(null, "", inSection(location.hash.slice(2)));   // an address in the older form
    const id = wanted();
    view.replaceChildren(id ? pageSkeleton() : listSkeleton());
    const mods = await catalogue;
    const mod = mods.find((m) => m.id === id);
    document.title = mod ? `${mod.title}: ${section.title}` : section.title;
    if (mod) await (projects ? projectPage(mod) : page(mod));
    else list(mods);
  } catch (e) {
    view.replaceChildren(el("p", { id: "load-error", className: "copy", textContent: `This page could not load: ${e.message}` }));
  }
}

// A link to this section or to one of its entries changes the address and the view, without loading a page.
addEventListener("click", (e) => {
  const a = e.target.closest?.("a");
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target === "_blank") return;
  if (!a.href.startsWith(home.href) || !/^([\w-]+\/)?$/.test(a.href.slice(home.href.length))) return;
  e.preventDefault();
  if (a.href === location.href) return route();
  history.pushState(null, "", a.href);
  visit();
});
// The visit counter sees the first page by itself; pages opened without a reload are reported here.
const visit = () => route().then(() => window.goatcounter?.count?.({ path: location.pathname, title: document.title }));
addEventListener("popstate", visit);
addEventListener("hashchange", route);
route();
