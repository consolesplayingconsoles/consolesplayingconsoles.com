#!/usr/bin/env python3
"""The site, assembled into dist/ (not committed).

    ./build.py                              every entry's files from its newest release (needs gh)
    ./build.py --local ID PATCH [MANIFEST]  that entry's patch (and manifest) from these files instead (an entry of
                                            several patches: PATCH MANIFEST for each, in its order)
    ./build.py --repo SECTION DIR           that section's source checkout (default: ../<its checkout>)

data/site.json lists the sections. A section with a folder data/<section>/ gets a page: each
data/<section>/<id>/entry.json is one entry, its screenshots copied from the folder it names in
the section's source repo, its patch taken from that repo's releases and never committed.
The news is written here: each data/news/<date>-<name>/post.md is one post, its pictures beside it.
Pages are built from src/components/, themselves built from src/ui/; src/catalogue.js is the page of every
section but the news (src/news.js) and the About page (src/about.js).
"""
import argparse, fnmatch, glob, hashlib, html, json, os, re, shutil, subprocess, sys, tempfile, time
from urllib.parse import quote

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "src")
DIST = os.path.join(ROOT, "dist")


def version(text):
    return tuple(int(n) for n in re.findall(r"\d+", text))


RELEASES = {}
# Discs given as a CHD, for the releases whose manifest does not say: {the patched track's SHA-1: {the data SHA-1 of the
# disc's CHD: the patched one's}}
with open(os.path.join(ROOT, "data", "chd.json"), encoding="utf-8") as f:
    CHD = json.load(f)
# CDIs of a disc a release can take: {the disc's track SHA-1: [where its sectors are in each CDI]}
with open(os.path.join(ROOT, "data", "cdi.json"), encoding="utf-8") as f:
    CDI = json.load(f)


def newest(repo, release):
    """The highest-versioned published release of repo whose tag starts with the entry's prefix.
    Pre-releases count only for an entry that says "prerelease": true."""
    if repo not in RELEASES:
        out = subprocess.check_output(["gh", "release", "list", "--repo", repo, "--limit", "500",
                                       "--json", "tagName,isDraft,isPrerelease,publishedAt"])
        RELEASES[repo] = json.loads(out)
    prefix = release["tag_prefix"]
    found = [r for r in RELEASES[repo] if r["tagName"].startswith(prefix) and not r["isDraft"]
             and (release.get("prerelease") or not r["isPrerelease"])]
    if not found:
        sys.exit("[ERROR] %s: no release tagged %s*" % (repo, prefix))
    return max(found, key=lambda r: version(r["tagName"][len(prefix):]))


def download(repo, tag, patterns, into):
    cmd = ["gh", "release", "download", tag, "--repo", repo, "--dir", into]
    for p in patterns:
        cmd += ["--pattern", p]
    subprocess.check_call(cmd)


def one(folder, pattern, tag):
    found = [f for f in os.listdir(folder) if fnmatch.fnmatch(f, pattern)]
    if len(found) != 1:
        sys.exit("[ERROR] release %s: %d assets match %s, expected 1" % (tag, len(found), pattern))
    return os.path.join(folder, found[0])


def add_downloads(mod, repo, release, tag):
    """An entry the page does not patch: links to the release's own files, none copied."""
    out = subprocess.check_output(["gh", "release", "view", tag, "--repo", repo, "--json", "assets"])
    assets = json.loads(out)["assets"]
    mod["downloads"] = []
    for d in release["downloads"]:
        found = [a for a in assets if fnmatch.fnmatch(a["name"], d["asset"])]
        if len(found) != 1:
            sys.exit("[ERROR] release %s: %d assets match %s, expected 1" % (tag, len(found), d["asset"]))
        mod["downloads"].append(dict({k: v for k, v in d.items() if k != "asset"}, url=found[0]["url"]))


def add_patch(mod, repo, release, tag, local, out):
    """The patch and manifest the page patches with, from the newest release or local files.

    A release that names a manifest asset ships its own. A plain BPS mod has `base` (its one ROM)
    and `rom_name` in mod.json instead, and its manifest is written here."""
    base, rom_name = mod.pop("base", None), mod.pop("rom_name", None)
    with tempfile.TemporaryDirectory() as tmp:
        if local:
            patch, manifest = local[0], (local[1:] or [None])[0]
            mod["version"] = "Local Build"
            shipped = lambda name: os.path.join(os.path.dirname(manifest), name)
        else:
            download(repo, tag, [release[k] for k in ("patch", "manifest") if k in release], tmp)
            patch = one(tmp, release["patch"], tag)
            manifest = one(tmp, release["manifest"], tag) if "manifest" in release else None
            shipped = lambda name: (download(repo, tag, [name], tmp), os.path.join(tmp, name))[1]
        write_patch(mod, patch, manifest, base, rom_name, out, shipped=shipped)


def add_patches(mod, repo, release, tag, out, local=None):
    """Several patches, each with its own manifest and its own button (`label`): a language each for one game, or a console
    each (`console`: the page shows a patch box for each). local: [PATCH, MANIFEST] pairs, in the patches' order, from files."""
    mod["patches"] = []
    for n, wanted in enumerate(release["patches"], 1):
        with tempfile.TemporaryDirectory() as tmp:
            names = {"file": "patch-%d.bps" % n, "manifest": "manifest-%d.js" % n}
            if local:
                patch, manifest = local[2 * n - 2], local[2 * n - 1]
                mod["version"] = "Local Build"
                shipped = lambda name, d=os.path.dirname(manifest): os.path.join(d, name)
            else:
                download(repo, tag, [wanted["patch"], wanted["manifest"]], tmp)
                patch, manifest = one(tmp, wanted["patch"], tag), one(tmp, wanted["manifest"], tag)
                shipped = lambda name: (download(repo, tag, [name], tmp), os.path.join(tmp, name))[1]
            write_patch(mod, patch, manifest, None, None, out, names=names, shipped=shipped)
        mod["patches"].append(dict(names, label=wanted["label"], **({"console": wanted["console"]} if "console" in wanted else {})))


def write_patch(mod, patch, manifest, base, rom_name, out, shipped=None, names=None):
    """One patch and its manifest into the entry's folder, checked against each other. The files a recipe takes from
    the release itself (a generated entry's `files`, e.g. a mod's WAD) go beside them: shipped(name) is where one is."""
    with open(patch, "rb") as f:
        sha1 = hashlib.sha1(f.read()).hexdigest()
    if manifest:
        with open(manifest, encoding="utf-8") as f:
            text = f.read()
        facts = json.loads(text[text.index("{"):text.rindex("}") + 1])
        if sha1 != facts["patch"]["sha1"]:
            sys.exit("[ERROR] %s: the patch and the manifest are not from the same build" % os.path.basename(out))
        cdi = CDI.get(facts["sources"][0]["sha1"])
        if cdi and "disc" in facts and "cdi" not in facts["sources"][0]:
            facts["sources"][0]["cdi"] = cdi
            text = "export const MANIFEST = %s;\n" % json.dumps(facts)
        chd = CHD.get(facts["output"].get("sha1"))
        if chd and "chd" not in facts["output"]:
            facts["output"]["chd"] = chd
            text = "export const MANIFEST = %s;\n" % json.dumps(facts)
    else:
        facts = {"sources": [dict(base, game="base")], "patch": {"sha1": sha1},
                 "output": {"name": rom_name.format(version=mod["version"])}}
        text = "export const MANIFEST = %s;\n" % json.dumps(facts)
    for name in sorted({n for g in facts.get("generated", []) for n in g.get("files", [])}):
        if os.path.basename(name) != name or name in ("patch.bps", "manifest.js"):
            sys.exit("[ERROR] %s: a recipe's file must be a plain name: %s" % (os.path.basename(out), name))
        shutil.copy(shipped(name), os.path.join(out, name))
    names = names or {}
    shutil.copy(patch, os.path.join(out, names.get("file", "patch.bps")))
    with open(os.path.join(out, names.get("manifest", "manifest.js")), "w", encoding="utf-8") as f:
        f.write(text)


SECTIONS = []   # the site's sections, for the menu every page has


def header_html(here):
    """The header and menu, in the page from its first paint (components/header.js makes the same, for a page without
    it); links from the section's folder, as every page resolves them. A section the build made no page for is shown off."""
    menu = "".join('<span id="section-%s" class="off" title="Coming Soon" aria-disabled="true">%s</span>' % (s["id"], html.escape(s["name"]))
                   if not s["built"] else '<a id="section-%s" href="../%s/"%s>%s</a>' % (
                       s["id"], s["id"], ' aria-current="page"' if s["id"] == here else "", html.escape(s["name"])) for s in SECTIONS)
    return ('<header id="header" class="top"><div class="top-in"><a id="home-logo" class="brand" href="../"><img src="../cpc-logo.jpeg" alt="">'
            '<b id="home-title">Consoles <em>Playing</em> Consoles</b></a><nav id="menu" class="menu">%s</nav></div></header>' % menu)


# What a page shows while its script loads, in the page from its first paint: the same as the scripts' own skeletons.
def skeleton_html(*parts):
    return '<div class="loading" aria-busy="true" aria-label="Loading">%s</div>' % "".join(parts)


def shape(name, n=1):
    return '<div class="skeleton %s"></div>' % name * n


SKELETONS = {"list": skeleton_html(shape("line"), shape("bar"), '<div class="grid">%s</div>' % shape("card", 8)),
             "projects": skeleton_html(shape("line"), shape("bar"), '<div class="grid wide">%s</div>' % shape("project", 6)),
             "entry": skeleton_html(shape("line"), shape("bar"), '<div class="split"><div class="gallery">%s</div>%s</div>' % (shape("shot", 4), shape("side"))),
             "news": skeleton_html(shape("line"), shape("side", 2)), "about": ""}


def write_page(section):
    """dist/<section>/index.html, from the one page every section shares."""
    out_dir = os.path.join(DIST, section["id"])
    os.makedirs(out_dir)
    with open(os.path.join(SRC, "section.html"), encoding="utf-8") as f:
        page = f.read()
    for key in ("id", "title"):
        page = page.replace("{{%s}}" % key, section[key])
    page = page.replace("{{script}}", {"about": "about.js", "news": "news.js"}.get(section.get("kind"), "catalogue.js"))
    page = page.replace("{{header}}", header_html(section["id"])).replace("{{skeleton}}", SKELETONS[section.get("kind", "list")])
    with open(os.path.join(out_dir, "index.html"), "w", encoding="utf-8") as f:
        f.write(page)
    return out_dir, page


LINK = re.compile(r"\[([^\]]+)\]\(((?:https?:|\.\./)[^)\s]+)\)")


def plain(text):
    """Page text without its link and emphasis marks."""
    return re.sub(r"\*([^*\s][^*]*)\*", r"\1", LINK.sub(r"\1", text).replace("**", ""))


def marked(text):
    """Page text as HTML: its links as anchors, the rest escaped."""
    parts = LINK.split(text)
    return "".join('<a href="%s">%s</a>' % (html.escape(parts[n + 1]), html.escape(parts[n])) if n % 3 == 1 else
                   html.escape(plain(parts[n])) for n in range(0, len(parts)) if n % 3 != 2)


def address(site, section):
    """A section's own address: the site's for the home page, which is the first section."""
    return site["url"] + "/" if section is site["sections"][0] else "%s/%s/" % (site["url"], section["id"])


def about_of(entry):
    """One entry in a sentence: its own description, else the first line of its summary."""
    return plain(entry.get("description") or (entry.get("summary") or "").split("\n")[0])


def item_of(site, section, entry):
    """One entry as structured data, at its own address."""
    item = {"name": entry["title"], "description": about_of(entry), "url": "%s/%s/%s/" % (site["url"], section["id"], entry["id"])}
    if "blocks" in entry:   # a news post
        item.update({"@type": "BlogPosting", "headline": entry["title"], "datePublished": entry["released"],
                     "author": {"@type": "Person", "name": site["author"]["name"]}})
    elif "url" in entry:   # a project: its repository
        item.update({"@type": "SoftwareSourceCode", "codeRepository": entry["url"], "dateModified": entry["released"]})
    else:                # a patch for a game
        item.update({"@type": "CreativeWork", "version": entry["version"], "datePublished": entry["released"],
                     "isBasedOn": {"@type": "VideoGame", "name": entry["game"], "gamePlatform": entry["console"]}})
        if "language" in entry:
            item["inLanguage"] = entry["language"]
    return item


def filled(site, page, title, about, here, data, static, picture=None):
    """The page with what a search engine or an assistant reads without running it: description, sharing
    tags, structured data, and its content as plain HTML (the page script draws over it)."""
    tags = [("name", "description", about), ("property", "og:type", "website"), ("property", "og:site_name", site["name"]),
            ("property", "og:title", title), ("property", "og:description", about), ("property", "og:url", here),
            ("property", "og:image", picture or site["url"] + "/cpc-logo.jpeg"), ("name", "twitter:card", "summary")]
    head = "\n".join(['<meta %s="%s" content="%s">' % (kind, name, html.escape(value)) for kind, name, value in tags] +
                     ['<link rel="canonical" href="%s">' % here,
                      '<script type="application/ld+json">%s</script>' % json.dumps(dict(data, **{"@context": "https://schema.org"}),
                                                                                    ensure_ascii=False).replace("</", "<\\/")])
    return page.replace("{{head}}", head).replace("{{static}}", static)


def described(site, section, page, entries):
    """A section's page: the About words, or the list of its entries or posts, each linked at its own address."""
    here = address(site, section)
    author = {"@type": "Person", "name": site["author"]["name"], "alternateName": site["author"]["also"],
              "jobTitle": site["author"]["job"], "url": site["url"] + "/about/", "sameAs": [s["url"] for s in site["socials"] if "url" in s]}
    if section.get("kind") == "about":
        data = {"@type": "ProfilePage", "name": section["title"], "url": here, "description": section["tagline"], "mainEntity": author}
        static = "".join("<h2>%s</h2>" % html.escape(words[3:]) if words.startswith("## ") else "<p>%s</p>" % marked(words)
                         for words in section["text"] + section["note"])
        return filled(site, page, section["title"], section["tagline"], here, data, static)
    items = [item_of(site, section, entry) for entry in entries]
    if section.get("kind") == "news":
        data = {"@type": "Blog", "name": section["title"], "url": here, "description": section["tagline"], "blogPost": items, "author": author,
                "isPartOf": {"@type": "WebSite", "name": site["name"], "url": site["url"] + "/"}}
    else:
        data = {"@type": "CollectionPage", "name": section["title"], "url": here, "description": section["tagline"],
                "mainEntity": {"@type": "ItemList", "itemListElement": [
                    {"@type": "ListItem", "position": n + 1, "item": item} for n, item in enumerate(items)]}}
    static = "<h1>%s</h1><p>%s</p><ul>%s</ul>" % (html.escape(section["title"]), html.escape(section["tagline"]), "".join(
        '<li><a href="%s/">%s</a>: %s</li>' % (entry["id"], html.escape(entry["title"]), html.escape(about_of(entry))) for entry in entries))
    return filled(site, page, section["title"], section["tagline"], here, data, static)


def entry_page(site, section, page, entry):
    """An entry's own address, <section>/<id>/: the section's page opened on that entry, resolving its
    files and links under the section's folder, with the entry's words as plain HTML."""
    here = "%s/%s/%s/" % (site["url"], section["id"], entry["id"])
    title = "%s: %s" % (entry["title"], section["title"])
    words = [w for w in (entry.get("summary") or entry.get("description") or "").split("\n\n") if w]
    points = [(None, entry.get("features") or [])] + [(part["title"], part["items"]) for part in entry.get("lists", [])]
    links = ([("View on GitHub", entry["url"])] if "url" in entry else []) + [(link["label"], link["url"]) for link in entry.get("links", []) + ([entry["cta"]] if "cta" in entry else [])]
    static = "<h1>%s</h1>%s%s<p>%s</p>" % (
        html.escape(entry["title"]), blocks_html(entry["blocks"]) if "blocks" in entry else "".join("<p>%s</p>" % marked(w) for w in words),
        "".join("%s<ul>%s</ul>" % ("<h2>%s</h2>" % html.escape(name) if name else "", "".join("<li>%s</li>" % marked(i) for i in items))
                for name, items in points if items),
        " ".join('<a href="%s">%s</a>' % (html.escape(url), html.escape(label)) for label, url in links))
    picture = "%s/%s/%s" % (site["url"], section["id"], entry.get("card") or entry["images"][0]) if entry.get("images") else None
    page = page.replace(SKELETONS["list"], SKELETONS["entry"])   # an entry's own page
    page = page.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="../">') \
               .replace("<title>%s</title>" % section["title"], "<title>%s</title>" % html.escape(title))

    page = filled(site, page, title, about_of(entry), here, item_of(site, section, entry), static, picture)
    os.makedirs(os.path.join(DIST, section["id"], entry["id"]), exist_ok=True)
    with open(os.path.join(DIST, section["id"], entry["id"], "index.html"), "w", encoding="utf-8") as f:
        f.write(page)


def write_guides(site, listed):
    """What crawlers ask for by name: the pages there are, leave to read them, and the whole site as plain text."""
    pages = []
    for section, entries in listed:
        pages += [address(site, section)] + ["%s/%s/%s/" % (site["url"], section["id"], entry["id"]) for entry in entries]
    with open(os.path.join(DIST, "sitemap.xml"), "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n%s</urlset>\n'
                % "".join("  <url><loc>%s</loc></url>\n" % page for page in pages))
    with open(os.path.join(DIST, "robots.txt"), "w", encoding="utf-8") as f:
        f.write("User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n" % site["url"])
    lines = ["# %s" % site["name"], ""]
    for section, entries in sorted(listed, key=lambda one: one[0].get("kind") != "about"):   # who and what first
        if section.get("kind") == "about":
            lines += ["> %s" % section["tagline"], ""] + [line for words in section["text"] + section["note"] for line in (LINK.sub(r"\1", words).replace("*", ""), "")]
            continue
        lines += ["## %s" % section["name"], "", section["tagline"], ""]
        for entry in entries:
            where = "%s/%s/%s/" % (site["url"], section["id"], entry["id"])
            lines.append("- [%s](%s): %s%s" % (entry["title"], where, about_of(entry), " Source: %s" % entry["url"] if "url" in entry else ""))
        lines.append("")
    with open(os.path.join(DIST, "llms.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


def write_entries(out_dir, entries):
    with open(os.path.join(out_dir, "entries.json"), "w", encoding="utf-8") as f:
        json.dump(entries, f, ensure_ascii=False, indent=1)


def build_projects(section):
    """A section of projects: each entry is a GitHub repository, its facts read from GitHub.
    The description is the entry's own, else the first sentence of the repository's; the progress
    is the functions figure of the repository's badges/progress.svg, when it has one."""
    out_dir, page = write_page(section)
    entries = []
    for meta in sorted(glob.glob(os.path.join(ROOT, "data", section["id"], "*", "entry.json"))):
        with open(meta, encoding="utf-8") as f:
            entry = json.load(f)
        repo = entry.pop("repo")
        info = json.loads(subprocess.check_output(["gh", "repo", "view", repo, "--json",
                                                   "description,pushedAt,visibility,url,defaultBranchRef,parent"]))
        if info["visibility"] != "PUBLIC":
            sys.exit("[ERROR] %s is not public" % repo)
        about = (info["description"] or "").strip()
        if "description" not in entry:   # the card's line is the first sentence; the page's text is all of it
            entry["description"] = re.split(r"(?<=\.)\s", about)[0]
            if about != entry["description"]:
                entry.setdefault("summary", about)
        branch = entry.pop("branch", info["defaultBranchRef"]["name"])
        # a project that is one folder of a repository links to that folder
        entry["url"] = info["url"] + ("/tree/%s/%s" % (branch, quote(entry.pop("path"))) if "path" in entry else "")
        if entry["role"] == "fork":   # listed only while it carries commits its original does not
            parent = info["parent"]
            if not parent:
                sys.exit("[ERROR] %s is not a fork" % repo)
            original = "%s/%s" % (parent["owner"]["login"], parent["name"])
            base = json.loads(subprocess.check_output(["gh", "repo", "view", original, "--json", "defaultBranchRef"]))["defaultBranchRef"]["name"]
            ahead = json.loads(subprocess.check_output(["gh", "api", "repos/%s/compare/%s:%s...%s" % (
                repo, parent["owner"]["login"], base, branch), "-q", "{ahead: .ahead_by}"]))["ahead"]
            if ahead == 0:
                sys.exit("[ERROR] %s has nothing its original %s lacks" % (repo, original))
            entry["fork_of"] = original
        entry.setdefault("links", [])
        entry.setdefault("lists", [])
        # figures: drawings kept in the project's own repository, copied at build time so they stay current
        name = os.path.basename(os.path.dirname(meta))
        for n, figure in enumerate(entry.setdefault("figures", []), 1):
            got = subprocess.run(["gh", "api", "repos/%s/contents/%s" % (repo, figure["path"]), "-H", "Accept: application/vnd.github.raw"],
                                 capture_output=True)
            if got.returncode != 0:
                sys.exit("%s: no %s in %s" % (name, figure["path"], repo))
            os.makedirs(os.path.join(out_dir, name), exist_ok=True)
            figure["src"] = "%s/figure-%d%s" % (name, n, os.path.splitext(figure["path"])[1])
            with open(os.path.join(out_dir, figure["src"]), "wb") as f:
                f.write(got.stdout)
        entry.setdefault("reels", [])
        # pictures and video covers sit beside entry.json; a cover is named cover_*
        entry_id = os.path.basename(os.path.dirname(meta))
        entry["images"] = []
        for name in sorted(os.listdir(os.path.dirname(meta))):
            if not name.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".webp")):
                continue
            os.makedirs(os.path.join(out_dir, entry_id), exist_ok=True)
            shutil.copy(os.path.join(os.path.dirname(meta), name), os.path.join(out_dir, entry_id))
            if not name.startswith("cover_"):
                entry["images"].append("%s/%s" % (entry_id, quote(name)))
        # shots: pictures kept in the project's own repository, copied at build time
        for shot in entry.pop("shots", []):
            got = subprocess.run(["gh", "api", "repos/%s/contents/%s" % (repo, shot), "-H", "Accept: application/vnd.github.raw"],
                                 capture_output=True)
            if got.returncode != 0:
                sys.exit("%s: no %s in %s" % (entry_id, shot, repo))
            os.makedirs(os.path.join(out_dir, entry_id), exist_ok=True)
            with open(os.path.join(out_dir, entry_id, os.path.basename(shot)), "wb") as f:
                f.write(got.stdout)
            entry["images"].append("%s/%s" % (entry_id, quote(os.path.basename(shot))))
        for reel in entry["reels"]:
            if "cover" in reel:
                reel["cover"] = "%s/%s" % (entry_id, quote(reel["cover"]))
        entry.setdefault("tags", [])
        entry["owner"] = repo.split("/")[0]
        entry["released"] = info["pushedAt"][:10]
        badge = subprocess.run(["gh", "api", "repos/%s/contents/badges/progress.svg" % repo, "-H", "Accept: application/vnd.github.raw"],
                               capture_output=True, text=True)
        found = re.search(r'aria-label="[^"]*?([\d.]+)% of functions', badge.stdout) if badge.returncode == 0 else None
        if found:
            entry["progress"] = float(found.group(1))
        # the badge has a NATIVE column when the project carries a native port; other badges are the entry's own
        native = badge.returncode == 0 and ">NATIVE<" in badge.stdout
        entry["badges"] = (["Native Port"] if native else []) + entry.get("badges", [])
        if badge.returncode == 0:   # the repository's own status badge, shown on the project's page
            name = os.path.basename(os.path.dirname(meta))
            os.makedirs(os.path.join(out_dir, name), exist_ok=True)
            with open(os.path.join(out_dir, name, "status.svg"), "w", encoding="utf-8") as f:
                f.write(badge.stdout)
            entry["status_badge"] = {"src": "%s/status.svg" % name,
                                     "alt": (re.search(r'aria-label="([^"]*)"', badge.stdout) or [None, "Status"])[1]}
        entries.append(dict(entry, id=os.path.basename(os.path.dirname(meta))))
    write_entries(out_dir, entries)
    return page, len(entries)


PICTURE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)\)")
COVER = re.compile(r"\[!\[([^\]]*)\]\(([^)\s]+)\)\]\(([^)\s]+)\)")
VIDEO = re.compile(r"https://(www\.instagram\.com/(reel|p)/|(www\.)?youtube\.com/(shorts/|watch\?v=)|youtu\.be/)[\w-]+")
CARD = re.compile(r"\[([^\]]+)\]\(\.\./(?!news/)([\w-]+)/([\w-]+)/\)")   # another section's entry
REPO = re.compile(r"\[([^\]]+)\]\((https://github\.com/([\w.-]+)/([\w.-]+))/?\)")   # a project on GitHub
BUTTON = re.compile(r"\*\*\[([^\]]+)\]\(([^)\s]+)\)\*\*")   # a link in bold, alone on its line
BULLET, NUMBER = re.compile(r"[-*] +(.+)"), re.compile(r"\d+\. +(.+)")


def blocks_of(text, picture, fail):
    """A post's Markdown as the pieces its page is drawn from, in order: text, heading, list, pictures,
    video, covers, figures, cards. `picture` turns a picture's file name into its address. Pictures on lines that follow each
    other stand together, and so do covers (a picture that links to a video). What is not supported stops the build."""
    blocks = []

    def add(kind, value, joined):   # one more of what the last line was, or a new piece
        if joined and blocks and kind in blocks[-1]:
            blocks[-1][kind] += value
        else:
            blocks.append({kind: value})

    for chunk in re.split(r"\n\s*\n", text.strip()):
        lines = [line.strip() for line in chunk.split("\n")]
        if all(CARD.fullmatch(line) for line in lines):   # nothing but links to entries: their cards
            cards = [dict(zip(("label", "section", "id"), CARD.fullmatch(line).groups())) for line in lines]
            blocks.append({"cards": cards})
            continue
        if all(REPO.fullmatch(line) for line in lines):   # nothing but links to GitHub projects: their cards
            cards = []
            for line in lines:
                label, url, owner, repo = REPO.fullmatch(line).groups()
                got = subprocess.run(["gh", "api", "repos/%s/%s" % (owner, repo), "-q", ".description"], capture_output=True, text=True)
                if got.returncode:
                    fail("no GitHub project at %s" % url)
                cards.append({"label": label, "url": url, "owner": owner, "text": got.stdout.strip()})
            blocks.append({"cards": cards})
            continue
        for n, line in enumerate(lines):
            joined = n > 0
            if line.startswith("## "):
                add("heading", line[3:].strip(), False)
            elif COVER.fullmatch(line):
                label, file, url = COVER.fullmatch(line).groups()
                if url == file:   # a picture that links to itself: a figure, opened whole on click
                    blocks.append({"figure": picture(file), "alt": label})
                    continue
                if not VIDEO.match(url):
                    fail("a picture can link only to itself or to an Instagram or YouTube video: %s" % url)
                add("covers", [{"label": label, "cover": picture(file), "url": url}], joined)
            elif BUTTON.fullmatch(line):
                label, url = BUTTON.fullmatch(line).groups()
                blocks.append({"button": label, "url": url})
            elif PICTURE.fullmatch(line):
                label, file = PICTURE.fullmatch(line).groups()
                if VIDEO.match(file):
                    blocks.append({"video": file, "label": label})
                elif re.match(r"https?:", file):
                    fail("not an Instagram or YouTube video: %s" % file)
                else:
                    add("pictures", [{"src": picture(file), "alt": label}], joined)
            elif BULLET.fullmatch(line):
                add("bullets", [BULLET.fullmatch(line)[1]], joined)
            elif NUMBER.fullmatch(line):
                add("numbers", [NUMBER.fullmatch(line)[1]], joined)
            elif re.match(r"#|>|```|\||<|!\[|---", line):
                fail("not supported in a post: %s" % line)
            elif joined and any(kind in blocks[-1] for kind in ("bullets", "numbers")):   # an item's next line
                next(iter(blocks[-1].values()))[-1] += " " + line
            else:
                add("text", (" " if joined and "text" in blocks[-1] else "") + line, joined)
    return blocks


def card_url(card):
    return card["url"] if "url" in card else "../%s/%s/" % (card["section"], card["id"])


def blocks_html(blocks):
    """A post's pieces as plain HTML."""
    out = []
    for block in blocks:
        kind, value = next(iter(block.items()))
        if kind == "heading":
            out.append("<h2>%s</h2>" % html.escape(value))
        elif kind == "text":
            out.append("<p>%s</p>" % marked(value))
        elif kind in ("bullets", "numbers"):
            out.append("<{0}>{1}</{0}>".format("ul" if kind == "bullets" else "ol", "".join("<li>%s</li>" % marked(i) for i in value)))
        elif kind == "button":
            out.append('<p><a href="%s">%s</a></p>' % (html.escape(block["url"]), html.escape(value)))
        elif kind == "cards":
            out.append("<ul>%s</ul>" % "".join('<li><a href="%s">%s</a></li>' % (card_url(c), html.escape(c["label"])) for c in value))
        elif kind == "figure":
            out.append('<img src="%s" alt="%s">' % (html.escape(value), html.escape(block["alt"])))
        elif kind == "pictures":
            out += ['<img src="%s" alt="%s">' % (html.escape(p["src"]), html.escape(p["alt"])) for p in value]
        else:
            out += ['<p><a href="%s">%s</a></p>' % (html.escape(v["url"]), html.escape(v["label"]))
                    for v in (value if kind == "covers" else [{"url": value, "label": block["label"]}])]
    return "".join(out)


def build_news(section):
    """The news: each data/news/<date>-<name>/post.md is a post at /news/<name>/. Its first lines, between two
    `---`, give its title and its button (`button`, the words, and `link`, where it goes); the rest is Markdown."""
    out_dir, page = write_page(section)
    entries = []
    for path in sorted(glob.glob(os.path.join(ROOT, "data", section["id"], "*", "post.md")), reverse=True):
        folder = os.path.dirname(path)
        name = os.path.basename(folder)

        def fail(why):
            sys.exit("[ERROR] %s/post.md: %s" % (name, why))

        named = re.fullmatch(r"(\d{4}-\d\d-\d\d)-([a-z0-9-]+)", name)
        if not named:
            fail("its folder is not named <year>-<month>-<day>-<name>")
        date, post_id = named.groups()
        if any(e["id"] == post_id for e in entries):
            fail("another post is named %s" % post_id)
        with open(path, encoding="utf-8") as f:
            parts = re.fullmatch(r"---\n(.*?)\n---\n(.*)", f.read(), re.S)
        if not parts:
            fail("it does not start with its title between two --- lines")
        facts = {key.strip(): value.strip().strip('"') for key, value in (line.split(":", 1) for line in parts[1].split("\n") if ":" in line)}
        if not facts.get("title") or set(facts) - {"title", "button", "link"} or ("button" in facts) != ("link" in facts):
            fail("it needs a title, and may have a button with its link")

        def picture(file):
            if not os.path.isfile(os.path.join(folder, file)):
                fail("no picture %s beside it" % file)
            os.makedirs(os.path.join(out_dir, post_id), exist_ok=True)
            shutil.copy(os.path.join(folder, file), os.path.join(out_dir, post_id))
            return "%s/%s" % (post_id, quote(file))

        blocks = blocks_of(parts[2], picture, fail)
        entry = {"id": post_id, "title": facts["title"], "released": date, "blocks": blocks,
                 "description": next((b["text"] for b in blocks if "text" in b), facts["title"]),
                 "images": [p["src"] for b in blocks for p in b.get("pictures", [])]}
        if "button" in facts:
            entry["cta"] = {"label": facts["button"], "url": facts["link"]}
        entries.append(entry)
    write_entries(out_dir, entries)
    return page, len(entries)


def check_links(section, entries):
    """Every link a post has to another page of the site leads to one."""
    for entry in entries:
        urls = [entry["cta"]["url"]] if "cta" in entry else []
        urls += [b["url"] for b in entry["blocks"] if "button" in b]
        urls += [m[2] for m in LINK.finditer(json.dumps(entry["blocks"]))]
        urls += [card_url(card) for b in entry["blocks"] for card in b.get("cards", [])]
        for url in urls:
            if not re.match(r"https?:", url) and not os.path.isfile(os.path.join(DIST, section["id"], re.split(r"[?#]", url)[0], "index.html")):
                sys.exit("[ERROR] news post %s: no page at %s" % (entry["id"], url))


def build_section(section, repo_dir, local):
    """dist/<section>/: its page, its entries.json and each entry's files."""
    out_dir, page = write_page(section)
    entries = []
    for meta in sorted(glob.glob(os.path.join(ROOT, "data", section["id"], "*", "entry.json"))):
        entry_id = os.path.basename(os.path.dirname(meta))
        with open(meta, encoding="utf-8") as f:
            mod = json.load(f)
        out = os.path.join(out_dir, entry_id)
        os.makedirs(out)
        release = mod.pop("release")
        # an entry built from local files (--local) needs no release yet
        last = ({"tagName": release["tag_prefix"] + "local", "publishedAt": time.strftime("%Y-%m-%d")} if entry_id in local
                else newest(section["repo"], release))
        tag = last["tagName"]
        mod["version"] = "v" + tag[len(release["tag_prefix"]):]
        if isinstance(mod.get("console"), list):   # several consoles: `console` stays the first, for pages still running an older script
            mod["consoles"], mod["console"] = mod["console"], mod["console"][0]
        mod["released"] = last["publishedAt"][:10]
        mod["release_url"] = "https://github.com/%s/releases/tag/%s" % (section["repo"], quote(tag))
        if "downloads" in release:
            add_downloads(mod, section["repo"], release, tag)
        elif "patches" in release:
            add_patches(mod, section["repo"], release, tag, out, local.get(entry_id))
        else:
            add_patch(mod, section["repo"], release, tag, local.get(entry_id), out)
        skip = mod.pop("skip_screenshots", [])
        shots = [s for s in glob.glob(os.path.join(glob.escape(os.path.join(repo_dir, mod.pop("screenshots"))), "*.png"))
                 if os.path.basename(s) not in skip]
        # title screens first (title.png, name_title.png, then a language's name_title_jp.png), then the rest
        shots.sort(key=lambda s: ("title" not in os.path.basename(s), version(os.path.basename(s)), s))
        mod["images"] = []
        for shot in shots:
            shutil.copy(shot, out)
            mod["images"].append("%s/%s" % (entry_id, quote(os.path.basename(shot))))
        if "card" in mod:   # the picture its card and its link preview show, when not the first (the title screen)
            if mod["card"] not in [os.path.basename(s) for s in shots]:
                sys.exit("[ERROR] %s: no picture %s for its card" % (entry_id, mod["card"]))
            mod["card"] = "%s/%s" % (entry_id, quote(mod["card"]))
        for reel in mod["reels"]:   # a video's cover picture sits beside entry.json
            if "cover" in reel:
                shutil.copy(os.path.join(os.path.dirname(meta), reel["cover"]), out)
                reel["cover"] = "%s/%s" % (entry_id, quote(reel["cover"]))
        entries.append(dict(mod, id=entry_id))
    write_entries(out_dir, entries)
    return page, len(entries)


WIDTHS = (320, 480, 640, 960, 1280, 1920)   # never under 320: a 320-wide console screen keeps every pixel


def sized_pictures():
    """Every picture in dist/, also in the widths under its own (WIDTHS), so a page loads no more pixels than it shows.
    A screenshot (PNG) stays lossless: its copies are lossless WebP, and so is one at its own width when that is smaller.
    A photo (JPEG, WebP) was compressed when it was saved: its smaller copies are WebP at quality 95, the original kept as
    the largest. Video covers are left out (a tile shows them as a background, at their size). Returns site.js's SIZES:
    each picture's path from the site's root, to [path, width] from the smallest."""
    try:
        from PIL import Image
    except ImportError:
        sys.exit("[ERROR] the pictures' sizes need Pillow: pip install pillow")
    sizes = {}
    for folder, _, files in os.walk(DIST):
        for name in sorted(files):
            stem, ext = os.path.splitext(name)
            if ext.lower() not in (".png", ".jpg", ".jpeg", ".webp") or name.startswith("cover_") or ".w" in stem:
                continue
            path = os.path.join(folder, name)
            rel = os.path.relpath(path, DIST).replace(os.sep, "/")
            with Image.open(path) as im:
                width, height = im.size
                lossless = ext.lower() == ".png"
                im = im.convert("RGBA" if lossless and im.mode in ("RGBA", "LA", "P") else "RGB")
                made, own = [], os.path.getsize(path)

                def save(img, w):
                    out = os.path.join(folder, "%s.w%d.webp" % (stem, w))
                    img.save(out, "WEBP", **({"lossless": True} if lossless else {"quality": 95}))
                    if os.path.getsize(out) >= own:   # no smaller than the original: not worth a copy
                        os.remove(out)
                        return
                    made.append([os.path.relpath(out, DIST).replace(os.sep, "/"), w])

                for w in WIDTHS:
                    if w < width:
                        save(im.resize((w, round(height * w / width)), Image.LANCZOS), w)
                if lossless:
                    save(im, width)
            if made:
                sizes[rel] = made + ([] if made[-1][1] == width else [[rel, width]])
    return sizes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--local", nargs="+", action="append", default=[], metavar="ID PATCH [MANIFEST]")
    ap.add_argument("--repo", nargs=2, action="append", default=[], metavar=("SECTION", "DIR"))
    args = ap.parse_args()
    local = {v[0]: v[1:] for v in args.local}
    repos = dict(args.repo)
    with open(os.path.join(ROOT, "data", "site.json"), encoding="utf-8") as f:
        site = json.load(f)
    sections = site["sections"]
    for section in sections:   # a section without a line of its own has the site's
        section.setdefault("tagline", site["tagline"])

    shutil.rmtree(DIST, ignore_errors=True)
    shutil.copytree(SRC, DIST, ignore=shutil.ignore_patterns("section.html"))
    home = None
    listed = []
    for section in sections:   # every page's menu shows which sections have a page
        section["built"] = section.get("kind") == "about" or os.path.isdir(os.path.join(ROOT, "data", section["id"]))
    SECTIONS[:] = sections
    for section in sections:
        if not section["built"]:
            continue
        if section.get("kind") == "about":   # a page of words: its text is the section's own, in site.json
            page, count = write_page(section)[1], len(section["text"]) + len(section["note"])
        elif section.get("kind") == "news":
            page, count = build_news(section)
        elif section.get("kind") == "projects":
            page, count = build_projects(section)
        else:
            repo_dir = os.path.abspath(repos.get(section["id"], os.path.join(ROOT, "..", section["checkout"])))
            if not os.path.isdir(repo_dir):
                sys.exit("[ERROR] no %s checkout at %s (--repo %s DIR)" % (section["repo"], repo_dir, section["id"]))
            page, count = build_section(section, repo_dir, local)
        print("%s: %d" % (section["id"], count))
        entries = []
        if section.get("kind") != "about":
            with open(os.path.join(DIST, section["id"], "entries.json"), encoding="utf-8") as f:
                entries = json.load(f)
        listed.append((section, entries))
        for entry in entries:
            entry_page(site, section, page, entry)
        page = described(site, section, page, entries)
        with open(os.path.join(DIST, section["id"], "index.html"), "w", encoding="utf-8") as f:
            f.write(page)
        if home is None:   # the home page is the first section's page, resolving its files and links under its folder
            home = page.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<base href="%s/">' % section["id"]) \
                       .replace("<title>%s</title>" % section["title"], "<title>%s</title>" % site["name"])
    with open(os.path.join(DIST, "index.html"), "w", encoding="utf-8") as f:
        f.write(home)
    with open(os.path.join(DIST, "site.js"), "w", encoding="utf-8") as f:
        f.write("export const SECTIONS = %s;\n" % json.dumps(sections, ensure_ascii=False, indent=1))
        f.write("export const SOCIALS = %s;\n" % json.dumps(site["socials"], ensure_ascii=False, indent=1))
        sizes = sized_pictures()
        f.write("export const SIZES = %s;\n" % json.dumps(sizes, ensure_ascii=False, separators=(",", ":")))
    logo = '<img src="../cpc-logo.jpeg" alt="">'   # the header's logo, in its sizes too
    if "cpc-logo.jpeg" in sizes:
        sized = '<img srcset="%s" sizes="72px" src="../cpc-logo.jpeg" alt="">' % ", ".join("../%s %dw" % (quote(p), w) for p, w in sizes["cpc-logo.jpeg"])
        for folder, _, files in os.walk(DIST):
            if "index.html" in files:
                with open(os.path.join(folder, "index.html"), encoding="utf-8") as f:
                    page = f.read()
                with open(os.path.join(folder, "index.html"), "w", encoding="utf-8") as f:
                    f.write(page.replace(logo, sized))
    for section, entries in listed:
        if section.get("kind") == "news":
            check_links(section, entries)
    write_guides(site, listed)
    print("site in %s" % DIST)


if __name__ == "__main__":
    main()
