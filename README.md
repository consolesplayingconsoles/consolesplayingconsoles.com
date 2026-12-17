# consolesplayingconsoles.com

The site: the News feed as the home page, then Mods, Translations, Decomps, Tools, Firmware and About Me. Mods and
translations are patched in the visitor's browser or downloaded; every project and every post has its own page, and the
socials are on every page.

    ./build.py                                 # into dist/
    python3 -m http.server 8877 -d dist

## Where it comes from

Everything is sourced at build time (`gh` must be signed in):

- **Mods and translations** come from [game-mods](https://github.com/consolesplayingconsoles/game-mods) and
  [game-translations](https://github.com/consolesplayingconsoles/game-translations): their releases and their
  screenshots (checkouts next to this folder, or `--repo SECTION DIR`). `--local ID patch.bps [manifest.js]` builds an
  entry from a patch on disk.
- **Decomps, tools and firmware** are projects: each one's facts (description, licence, last update, fork parent) are
  read from its GitHub repository.
- **News** is written here, one Markdown file per post.
- **About Me** is words only, written in `data/site.json`.

## Layout

- `data/site.json` lists the sections in menu order; the first one is the home page. A section's settings (its filter,
  groups, labels, `pictures` for cards with a photo) live there.
- `data/<section>/<id>/entry.json` is one entry. Pictures beside it go on its page; a file named `cover_*` is a video cover.
- `src/ui/` is the design system: building blocks that know nothing of this site (a button, a card, a grid).
- `src/components/` is what the site makes from them: the header and footer, an entry's card, a news post, the videos, the
  patch and download panels.
- `src/engine/` is the patcher: `patcher.js` the patches, `disc.js` a Dreamcast disc's track, `chd/` a disc given as a CHD (it comes
  back as one), `convert/` the files a mod makes from other games.
- `data/chd.json` holds the checksums of the patched CHDs, for releases whose manifest does not have them.
- `src/*.js` are the pages, put together from both: `catalogue.js` the lists and entry pages, `news.js` the feed and its
  posts, `about.js` the About page, `chrome.js` the header and footer on all of them. `here.js` says which page it is.

## For search engines and assistants

The build writes what can be read without running the page: every section and every entry has its own address
(`/tools/`, `/tools/pluto/`) with a description, sharing tags, structured data and its words as plain HTML; plus
`sitemap.xml`, `robots.txt` and `llms.txt`, the whole site as one text index. The site's address, the author and the
socials are in `data/site.json`; the email address is kept there in two pieces and only joined when its button is used.

## A news post

A folder `data/news/<year>-<month>-<day>-<name>/` with `post.md` and its pictures. The date orders the feed and the name is
the address, `/news/<name>/`.

    ---
    title: Six Crazy Taxi Mods
    button: All Mods
    link: ../mods/
    ---

    Words with **bold**, *italic* and [links](https://example.com).

`button` and `link` are optional, and go together. A link to another page of the site is written `../tools/pluto/`, in the
button and in the words.

| On a line of its own | What it makes |
|---|---|
| `## Words` | A headline |
| `- Words` or `1. Words` | A list |
| `![What it shows](photo.jpg)` | A picture; on lines that follow each other, side by side |
| `![Name](https://www.youtube.com/…)` | The video, playing in the post (YouTube, Shorts, or an Instagram reel with original audio) |
| `[Name](../mods/walking-tour/)` | That entry's card, as in its section's list; on lines that follow each other, side by side |
| `[![Name](cover.jpg)](https://www.instagram.com/…)` | A cover that opens the video where it lives |

## A project entry

Only `title`, `repo` and `role` are needed. The rest is optional:

| Field | What it adds |
|---|---|
| `summary` | The longer text on the page, paragraphs split by a blank line (the card shows `description`, or the repository's own) |
| `tags` | Labels on the card |
| `links` | Extra buttons under "View on GitHub": `{label, url}`, a web address or another entry (`../tools/pluto/`) |
| `lists` | Folding bullet lists: `{title, items}` |
| `reels` | Videos: `{label, url, cover}`, Instagram or YouTube. `embed: true` on an Instagram reel with original audio makes it play on the page |
| `figures` | Diagrams fetched from the repository: `{path, alt}` |
| `shots` | Photos fetched from the repository, by path |
| `columns` | How many pictures across on a wide screen |

A repository with `badges/progress.svg` gets its status badge on the page.
