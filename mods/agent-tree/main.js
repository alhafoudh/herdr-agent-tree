// One sidebar tree in place of the Spaces and Agents lists: machine > space > agent.
// An agent takes two lines: its program icon, git branch (or worktree), runtime,
// pin and status; under it the session's title, wrapped over at most two lines.
// Tabs without an agent (shells, other programs) sit in their place among the
// agents as one line: the program icon and title of the pane they show.
// Spaces with at least one pinned agent move to the top of their machine, into
// a coral-bordered box.
// The tree's order drives agent.next / agent.prev (setAgentOrder); spaces() is
// already machine ordered, so space.next / space.prev walk the same way.
// Its own next / prev commands walk every leaf, agent and tab rows alike.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { agents, panes, spaces, machines, terminals, focused, run, theme, shared, setShared, setAgentOrder, openOverlay, exec, hc, layout, window, nextCommand, settings } from "herdr";

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// Leaves the *-attention commands stop at: agents waiting for input or with unread output.
const ATTENTION = (l) => l.a?.status === "blocked" || l.a?.status === "done";
// The brand coral of the box that holds a machine's spaces with a pinned agent,
// and of the pin icons.
const CORAL = "#ff7158";
// The spaces the "agent-tree.<key>" commands open a new tab in (see openIn), from
// "open" in ~/.config/herdr-app/agent-tree.json, read again on every command:
//   { "open": { "dotfiles": { "folder": "~/.dotfiles", "name": "dotfiles", "argv": ["claude"] } } }
// "name" defaults to the key and "argv" to ["claude"]. Keys starting with _ are ignored.
const OPEN_CONFIG = 'echo "$HOME"; cat "$HOME/.config/herdr-app/agent-tree.json" 2>/dev/null';

// Space tag colors: a faint wash of the space color with the letter in a
// lightened version of it, so the tag stays recognisable without glaring.
// Anything that is not a plain #rrggbb keeps the old solid fill.
function tagColors(fill) {
  if (!/^#[0-9a-f]{6}$/i.test(fill ?? "")) return { bg: fill, fg: "#ffffff" };
  const hex = (c) => Math.round(c + (255 - c) * 0.3).toString(16).padStart(2, "0");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16));
  return { bg: `${fill}2e`, fg: `#${hex(r)}${hex(g)}${hex(b)}` };
}
// A blend of two #rrggbb[aa] colors, `f` of the way from a to b (halfway by
// default); anything else falls back to `a`.
function mix(a, b, f = 0.5) {
  const re = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
  if (!re.test(a ?? "") || !re.test(b ?? "")) return a;
  const ch = (c, i) => parseInt((c.length === 9 ? c : c + "ff").slice(i, i + 2), 16);
  return "#" + [1, 3, 5, 7].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * f).toString(16).padStart(2, "0")).join("");
}
// The theme's dim text is too faint in the sidebar: it is drawn 40% closer to
// the foreground, and the secondary text it colors is 10% larger.
const DIM_LIFT = 0.4;
// The focused row is a faint accent wash over the sidebar, close to its
// background, with the normal text colors.
function onSelected(t) {
  const selected = mix(t.chrome, t.accent, 0.12);
  return { ...t, selected, hover: mix(t.chrome, t.accent, 0.16) };
}
const DIM_SIZE = 1.1;
const ds = (px) => px * DIM_SIZE;
// Title text at ds(12): px per character, Lato's measured average (5.9) plus a
// little margin, and the room the row takes from the sidebar width (tree padding
// 16, two guide columns 30, card padding 16, line padding 6). Both are logical px,
// before the app's zoom.
const CHAR_PX = 6.1;
const TITLE_INSET = 68;
// Tree guides in the indent: one column per level, `w` wide with its line at `x`,
// so the space column's line drops from the machine icon and the agent column's
// from the space tag; `x` is the center of the line, which straddles it. MID is where
// a row's branch meets it: the middle of its first line.
const GUIDE = [{ w: 14, x: 10.5 }, { w: 16, x: 10 }];
const STROKE = 1.5;
const MID = { space: 14, agent: 15 };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Strip the spinner / sparkle glyphs agents put in front of their titles.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Splits text into at most two lines of about `cols` characters, on word breaks.
// The second line keeps the rest. Both lines truncate with an ellipsis when drawn,
// so a wrong guess about the width can never turn the title into three lines.
function wrap2(text, cols) {
  if (!text) return [];
  if (text.length <= cols) return [text];
  const cut = text.lastIndexOf(" ", cols);
  const at = cut > cols * 0.5 ? cut : cols;
  return [text.slice(0, at).trimEnd(), text.slice(at).trimStart()];
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// Space icons, in place of the letter tag. First match wins:
//  1. ~/.config/herdr-app/space-icons.json, keyed by space name, or by folder when the key starts with "/"
//     or "~" ("*" one level, "**" any depth; a folder key also covers the folders
//     under it), or by a regex after "re:", tried on the name and the folders
//     (home as "~"), e.g. "re:^~/Projects/myapp". Folders are the space's own
//     and the ones its terminals are in now. The value is an .svg, .png or .icns file
//     ("icons/nvim.svg" relative to ~/.config/herdr-app, or "~/..." / "/..."), text ("🚀", "FV"), or
//     an object { "icon": "...", "tint": true } to draw a one-color SVG in the
//     tag's color, { "text": "..." } to force text.
//  2. An icon file in the space's project folder (FOUND, in order), on its own
//     machine: its own folder, or its first terminal's when that is just home.
//  3. macOS's folder icon.
//  4. The first letter of the space's name, where that icon can't be had.
// Files outside ~/.config/herdr-app are copied into CACHE, because image() and svg()
// only load from there. A cache file's name carries its checksum: the app's file
// watcher does not follow the linked mod folder, so a changed icon needs a new path.
const CACHE = "mods/agent-tree/.icons";
const FOUND = [
  ".herdr/icon.svg", ".herdr/icon.png",
  "public/icon.svg", "public/icon.png",
  "public/favicon.svg", "public/apple-touch-icon.png",
  "app/assets/images/icon.svg", "app/assets/images/icon.png",
  "assets/icon.svg", "assets/icon.png",
  "icon.svg", "icon.png", "logo.svg", "logo.png",
];
// Found icons travel as base64 in a command line, so they stay small; mapped
// files are local (an app's .icns runs to a few MB).
const ICON_MAX = 256 * 1024;
const ICON_MAX_LOCAL = 16 * 1024 * 1024;
// How big a space tag draws, in px: icon file, emoji or letters.
const TAG = 20;
const ICON_RECHECK = 60000;
// Finds the first FOUND file in $1 (a folder; "~/..." allowed) and prints its
// extension, then its contents in base64. Prints nothing when there is none.
const FIND_ICON = `d=$1; shift
case $d in ""|"~") exit 0;; "~/"*) d=$HOME/\${d#"~/"};; esac
cd "$d" 2>/dev/null || exit 0
for f in "$@"; do
  [ -f "$f" ] || continue
  [ "$(wc -c < "$f")" -le ${ICON_MAX} ] || continue
  printf '%s\\n' "\${f##*.}"; base64 < "$f" | tr -d '\\n'; exit 0
done`;
// Both write the icon as "$2-<checksum>-<px>.png" (relative to ~/.config/herdr-app),
// drop older "$2-*" copies and print the path. SAVE_ICON takes it as base64 in $1,
// COPY_ICON as a local file in $1 ("~/..." allowed; nothing when missing or too big).
// $3 is its extension, $4 the pixel size to render it at: the app scales a big
// image down to the tag without smoothing, so it comes out jagged unless it is
// already the size it is drawn at. With $4 at 0, or without sips (macOS), the file
// is kept as it is ("$2-<checksum>-0.$3").
const KEEP_ONE = `sum=$(cksum < "$src" | cut -d' ' -f1)
f=$2-$sum-$4.png
if [ "$4" -gt 0 ] && [ ! -f "$f" ] && command -v sips >/dev/null 2>&1; then
  sips -s format png -Z "$4" "$src" --out "$f" >/dev/null 2>&1 || rm -f "$f"
fi
[ -f "$f" ] || { f=$2-$sum-0.$3; [ -f "$f" ] || cp -f "$src" "$f"; }
for o in "$2"-*; do [ "$o" = "$f" ] || rm -f "$o"; done
echo "$f"`;
const SAVE_ICON = `cd "$HOME/.config/herdr-app" && mkdir -p "$(dirname "$2")" || exit 1
src=$2.tmp.$3; printf '%s' "$1" | base64 -d > "$src" || exit 1
${KEEP_ONE}; rm -f "$src"`;
const COPY_ICON = `src=$1; case $src in "~/"*) src=$HOME/\${src#"~/"};; /*) ;; *) src=$HOME/.config/herdr-app/$src;; esac
[ -f "$src" ] && [ "$(wc -c < "$src")" -le ${ICON_MAX_LOCAL} ] || exit 0
cd "$HOME/.config/herdr-app" && mkdir -p "$(dirname "$2")" || exit 1
${KEEP_ONE}`;

// Renders macOS's folder icon as "$1-$2.png" (relative to ~/.config/herdr-app) at
// $2 pixels, drops other sizes and prints the path; nothing off macOS.
const FOLDER_ICON = `src=/System/Library/CoreServices/CoreTypes.bundle/Contents/Resources/GenericFolderIcon.icns
[ -f "$src" ] && command -v sips >/dev/null 2>&1 || exit 0
cd "$HOME/.config/herdr-app" && mkdir -p "$(dirname "$1")" || exit 1
f=$1-$2.png
[ -f "$f" ] || sips -s format png -Z "$2" "$src" --out "$f" >/dev/null 2>&1 || { rm -f "$f"; exit 0; }
for o in "$1"-*; do [ "$o" = "$f" ] || rm -f "$o"; done
echo "$f"`;

// A short stable name for a cache file.
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}
const isFile = (v) => /\.(svg|png|icns)$/i.test(v);
const isFolderKey = (k) => k.startsWith("/") || k.startsWith("~");
// A folder key as a regex: "*" is one level, "**" any depth, and folders under it match too.
function folderRe(key) {
  const body = key.replace(/\/+$/, "").split(/(\*\*|\*)/)
    .map((p) => (p === "**" ? ".*" : p === "*" ? "[^/]*" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))).join("");
  return new RegExp(`^${body}(/.*)?$`);
}

// A pane's own title, or null when it says nothing: it only repeats the program
// (a shell titled "zsh") or is just its address ("t57"). A mod pane by its mod's title.
function paneTitle(p) {
  const title = clean(p.title);
  if (p.mod) return title || p.mod;
  return title && title !== p.program?.name && title !== p.terminal ? title : null;
}

export default class AgentTree extends View {
  init(_props, cx) {
    this.width = 260;
    this.scroll = ScrollHandle.new(); // the tree's position: the focused row is brought into view through it
    this.focusAt = -1;
    this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]"));
    this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}");
    this.git = {}; // JSON [machine, cwd] -> { linked } | null
    this.checking = false;
    this.machineList = [];
    this.hovered = null;
    // A space row being dragged, and the one it is over (same machine only).
    this.pressed = null;
    this.over = null;
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    // This machine's own name for its group, in place of "This computer".
    this.hostname = null;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("hostname", ["-s"]);
        if (r.code === 0 && r.stdout.trim()) this.hostname = r.stdout.trim();
      } catch {}
      cx.notify();
    });
    // Runtime labels move by the minute.
    cx.timer.every(30000, (cx) => cx.notify());
    // New agent folders get their worktree check soon; known ones are rechecked now and then.
    cx.timer.every(2000, (cx) => this.refreshGit(cx));
    cx.timer.every(60000, () => { this.git = {}; });
    // An agent's task records (sub-agents, workflows) are only in `hc get`.
    this.records = {}; // address -> [{ title, state }] in the order the agent made them
    cx.timer.every(3000, (cx) => this.refreshRecords(cx));
    // Space icons: the mapping file, and what each space folder holds.
    this.home = null;
    this.iconMap = [];
    this.iconMapRaw = null;
    this.found = {}; // JSON [machine, folder] -> { path } | null
    this.foundAt = {}; // same key -> when it was last looked at
    this.copied = {}; // mapping file path -> cache path | null
    this.spaceList = [];
    this.refreshIconMap(cx);
    cx.timer.every(3000, (cx) => this.refreshIconMap(cx));
    cx.timer.every(2000, (cx) => this.refreshFound(cx));
    // alt-up / alt-down in keys.json ("agent-tree.next" / "agent-tree.prev") walk every
    // leaf of the tree, agents and tabs alike. "agent-tree.next-attention" /
    // "agent-tree.prev-attention" skip to the next agent that is waiting (blocked)
    // or finished and not yet looked at (done).
    this.leaves = [];
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "next") this.step(1, cx);
        else if (c === "prev") this.step(-1, cx);
        else if (c === "next-attention") this.step(1, cx, ATTENTION);
        else if (c === "prev-attention") this.step(-1, cx, ATTENTION);
        else if (c) {
          const target = await this.openTarget(c);
          if (target) await this.openIn(target, cx);
        }
      }
    });
  }

  // The "open" entry of agent-tree.json for command `key`, with "~" expanded, or null.
  async openTarget(key) {
    if (key.startsWith("_")) return null;
    try {
      const r = await exec("sh", ["-c", OPEN_CONFIG]);
      const [home, ...rest] = r.stdout.split("\n");
      const raw = rest.join("\n");
      const e = (raw.trim() ? JSON.parse(raw) : {}).open?.[key];
      if (!e?.folder) return null;
      const h = home.trim();
      const folder = e.folder === "~" ? h : e.folder.startsWith("~/") ? `${h}${e.folder.slice(1)}` : e.folder;
      return { name: e.name ?? key, folder, argv: Array.isArray(e.argv) && e.argv.length ? e.argv : ["claude"] };
    } catch (err) {
      console.log(`agent-tree.json: ${err}`);
      return null;
    }
  }

  // "agent-tree.<key>" (bind it in keys.json): a new tab running argv in this
  // computer's space for that folder, or the space when there is none yet.
  // tab.new puts the tab next to the selected one and returns no id, so the new
  // tab is found once spaces() shows it and moved to the end.
  async openIn({ name, folder, argv }, cx) {
    const s = spaces().find((s) => !s.machine && s.folder === folder);
    if (!s) { run("space.new", { name, folder, argv, machine: "" }); return; }
    const before = new Set(s.tabs.map((t) => t.id));
    run("space.select", { id: s.id });
    run("tab.new", { space: s.id, folder, argv });
    for (let i = 0; i < 40; i++) {
      const tabs = spaces().find((x) => x.id === s.id)?.tabs ?? [];
      const tab = tabs.find((t) => !before.has(t.id));
      if (tab) { run("tab.move", { id: tab.id, index: tabs.length }); return; }
      await cx.sleep(50);
    }
  }

  // Moves to the leaf `d` rows away from the focused one, wrapping around, and
  // unfolds its machine and space when they are folded. With `want`, skips over
  // leaves it rejects and does nothing when no leaf passes.
  step(d, cx, want = () => true) {
    const leaves = this.leaves;
    const n = leaves.length;
    if (!n) return;
    const f = focused();
    let i = f?.pane ? leaves.findIndex((l) => l.a?.pane === f.pane) : -1;
    if (i < 0 && f) i = leaves.findIndex((l) => (l.a ? l.a.tab : l.tab.id) === f.tab);
    if (i < 0) i = d > 0 ? -1 : n;
    let j = -1;
    for (let k = 1; k <= n; k++) {
      const at = (((i + d * k) % n) + n) % n;
      if (want(leaves[at])) { j = at; break; }
    }
    if (j < 0) return;
    const { a, s, tab, m } = leaves[j];
    const keys = [`m:${m ?? "local"}`, `s:${s.id}`].filter((k) => this.folded.has(k));
    if (keys.length) {
      keys.forEach((k) => this.folded.delete(k));
      localStorage.setItem("folded", JSON.stringify([...this.folded]));
      cx.notify();
    }
    if (a) run("pane.focus", { pane: a.pane });
    else { run("space.select", { id: s.id }); run("tab.select", { id: tab.id }); }
  }

  refreshRecords(cx) {
    if (this.fetching || !this.order?.length) return;
    this.fetching = true;
    const addresses = [...this.order];
    cx.spawn(async (cx) => {
      let changed = false;
      for (const addr of addresses) {
        let recs = null;
        try {
          const r = await hc(["get", addr]);
          if (r.code === 0) {
            recs = Object.values(JSON.parse(r.stdout).records ?? {})
              .filter((rec) => rec.title)
              .map((rec) => ({ title: rec.title, state: rec.state }));
          }
        } catch {}
        // Keep what was shown when hc couldn't answer this time.
        if (recs === null) continue;
        if (JSON.stringify(this.records[addr] ?? []) !== JSON.stringify(recs)) { this.records[addr] = recs; changed = true; }
      }
      for (const addr of Object.keys(this.records)) if (!addresses.includes(addr)) { delete this.records[addr]; changed = true; }
      this.fetching = false;
      if (changed) cx.notify();
    });
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machineList = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
      } catch {}
      cx.notify();
    });
  }

  // Reads space-icons.json, and copies the files it names from outside
  // ~/.config/herdr-app into the cache (again now and then, to pick up edits).
  refreshIconMap(cx) {
    if (this.mapping) return;
    this.mapping = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", 'echo "$HOME"; cat "$HOME/.config/herdr-app/space-icons.json" 2>/dev/null']);
        const [home, ...rest] = r.stdout.split("\n");
        this.home = home.trim() || this.home;
        const raw = rest.join("\n");
        // The default tag: macOS's folder icon, rendered again when the zoom changes.
        const px = this.iconPx();
        if (this.folderPx !== px) {
          const f = await exec("sh", ["-c", FOLDER_ICON, "sh", `${CACHE}/folder`, String(px)]);
          this.folderPx = px;
          this.folderIcon = (f.code === 0 && f.stdout.trim()) || null;
          cx.notify();
        }
        const stale = Date.now() - (this.copiedAt ?? 0) > ICON_RECHECK;
        if (raw !== this.iconMapRaw || stale) {
          this.iconMapRaw = raw;
          this.copiedAt = Date.now();
          let data = {};
          try { data = raw.trim() ? JSON.parse(raw) : {}; } catch (e) { console.log(`space-icons.json: ${e}`); }
          this.iconMap = Object.entries(data)
            .filter(([k, v]) => !/^[_$]/.test(k) && v)
            .map(([key, v]) => {
              const value = typeof v === "string" ? (isFile(v) ? { file: v } : { text: v }) : v;
              // Every file goes through the cache, to be rendered at the drawn size.
              const external = Boolean(value.file);
              let regex = null;
              if (key.startsWith("re:")) {
                try { regex = new RegExp(key.slice(3)); } catch (err) { console.log(`space-icons.json: ${key}: ${err}`); return null; }
              }
              return { key, re: isFolderKey(key) ? folderRe(this.norm(key)) : null, regex, value, copy: external ? value.file : null };
            })
            .filter(Boolean);
          for (const e of this.iconMap) {
            if (!e.copy) continue;
            const ext = e.copy.split(".").pop().toLowerCase();
            const px = e.value.tint && ext === "svg" ? 0 : this.iconPx();
            const c = await exec("sh", ["-c", COPY_ICON, "sh", e.copy, `${CACHE}/map-${hash(e.copy)}`, ext, String(px)]);
            this.copied[e.copy] = (c.code === 0 && c.stdout.trim()) || null;
          }
          cx.notify();
        }
      } catch (e) {
        console.log(`space icons: ${e}`);
      }
      this.mapping = false;
    });
  }

  // The size a space tag is drawn at in physical pixels: TAG at the app's zoom,
  // on a 2x (Retina) screen.
  iconPx() {
    return Math.round(TAG * (Number(settings()?.zoom) || 1) * 2);
  }

  // A folder with this machine's home written as "~".
  norm(f) {
    if (!f || !this.home) return f ?? "";
    return f === this.home || f.startsWith(`${this.home}/`) ? `~${f.slice(this.home.length)}` : f;
  }

  // Where a space's terminals are now, in tab order (its focused pane first per tab).
  cwds(s) {
    const tabs = new Set(s.tabs.map((tb) => tb.id));
    const ps = (this.paneList ?? []).filter((p) => tabs.has(p.tab) && p.cwd);
    ps.sort((a, b) => Number(Boolean(b.focused)) - Number(Boolean(a.focused)));
    return [...new Set(ps.map((p) => p.cwd))];
  }

  // The folder a space is about: its own, unless that is just the home folder
  // (a space made from home), then where its first terminal is.
  projectFolder(s) {
    const own = this.norm(s.folder);
    if (own && own !== "~") return s.folder;
    return this.cwds(s).find((c) => this.norm(c) !== "~") ?? "";
  }

  // The mapping entry for a space, or null. Folder keys and regexes also try the
  // folders its terminals are in, so a space made from home still matches its project.
  mapped(s) {
    const folders = [s.folder, ...this.cwds(s)].map((f) => this.norm(f)).filter(Boolean);
    return this.iconMap.find((e) => {
      if (e.regex) return e.regex.test(s.name) || folders.some((f) => e.regex.test(f));
      if (e.re) return folders.some((f) => e.re.test(f));
      return e.key === s.name;
    }) ?? null;
  }

  // What a space's tag shows instead of its letter: { file, tint } or { text }, or null.
  spaceIcon(s) {
    const e = this.mapped(s);
    if (e) {
      if (!e.copy) return e.value;
      const file = this.copied[e.copy];
      return file ? { ...e.value, file } : null;
    }
    const f = this.found[JSON.stringify([s.machine ?? null, this.projectFolder(s)])];
    if (f) return { file: f.path };
    return this.folderIcon ? { file: this.folderIcon } : null;
  }

  // Looks for an icon file in each space's folder, on the space's own machine;
  // spaces the mapping already covers are skipped.
  refreshFound(cx) {
    if (this.finding) return;
    const now = Date.now();
    const due = [...new Set(this.spaceList
      .filter((s) => !this.mapped(s))
      .map((s) => [s.machine ?? null, this.projectFolder(s)])
      .filter(([, f]) => f)
      .map((k) => JSON.stringify(k)))]
      .filter((k) => now - (this.foundAt[k] ?? 0) > ICON_RECHECK);
    if (!due.length) return;
    this.finding = true;
    cx.spawn(async (cx) => {
      let changed = false;
      for (const key of due) {
        this.foundAt[key] = Date.now();
        const [on, folder] = JSON.parse(key);
        let next = null;
        try {
          const r = await exec("sh", ["-c", FIND_ICON, "sh", folder, ...FOUND], { on, timeout: 10000 });
          const nl = r.stdout.indexOf("\n");
          if (r.code === 0 && nl > 0) {
            const ext = r.stdout.slice(0, nl).trim().toLowerCase();
            const w = await exec("sh", ["-c", SAVE_ICON, "sh", r.stdout.slice(nl + 1).trim(), `${CACHE}/found-${hash(key)}`, ext, String(this.iconPx())]);
            if (w.code === 0 && w.stdout.trim()) next = { path: w.stdout.trim() };
          }
        } catch {
          // An unreachable machine keeps what it showed before.
          next = this.found[key] ?? null;
        }
        if (JSON.stringify(this.found[key] ?? null) !== JSON.stringify(next)) { this.found[key] = next; changed = true; }
      }
      this.finding = false;
      if (changed) cx.notify();
    });
  }

  // The space's tag: its icon file or emoji as is, else letters on a wash of the
  // space color. Drawn TAG wide inside a 16px slot it spills evenly past, so the
  // name and the tree guides (centered on the slot) stay put.
  spaceTag(t, s, tag) {
    const k = TAG / 16;
    const face = h_flex().size(TAG).m(-(TAG - 16) / 2).flex_none().items_center().justify_center();
    const slot = (el) => h_flex().size(16).flex_none().items_center().justify_center().child(el);
    const ic = this.spaceIcon(s);
    if (ic?.file) {
      const tinted = ic.tint && /\.svg$/i.test(ic.file);
      return slot((tinted ? svg(ic.file).text_color(tag.fg) : image(ic.file)).w(TAG).h(TAG).m(-(TAG - 16) / 2).flex_none());
    }
    const text = ic?.text ?? [...s.name][0]?.toUpperCase() ?? "?";
    if (!/^[\x20-\x7e]*$/.test(text)) return slot(face.text_size(TAG * 0.8).child(text));
    const size = (text.length <= 1 ? 9.5 : text.length === 2 ? 8 : 7) * k;
    return slot(face.rounded(4 * k).bg(tag.bg).text_size(size).font_bold().text_color(tag.fg).child(text));
  }

  // Whether each agent folder is a linked worktree: its git dir differs from the common one.
  refreshGit(cx) {
    if (this.checking) return;
    const due = [...new Set(this.wanted ?? [])].filter((k) => !(k in this.git));
    if (!due.length) return;
    this.checking = true;
    cx.spawn(async (cx) => {
      for (const key of due) {
        const [on, cwd] = JSON.parse(key);
        try {
          const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { cwd, on });
          if (r.code !== 0) { this.git[key] = null; continue; }
          const [dir, common] = r.stdout.trim().split("\n");
          this.git[key] = { linked: dir !== common };
        } catch {
          this.git[key] = null;
        }
      }
      this.checking = false;
      cx.notify();
    });
  }

  // When each agent's state last changed; done and idle count as one.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = { s, at: now };
      dirty = true;
    }
    if (dirty) localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  toggle(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  // A dot with a ring that grows and fades around it, like sonar (done in
  // green, blocked in red). The
  // ring sits in its own absolute flex box over the dot, so flex centring
  // keeps it centred as it grows (animating left/top cannot go negative).
  sonar(color) {
    const ring = { period: 1800, easing: "ease-out" };
    return div().size(13).flex_none().relative().flex().items_center().justify_center()
      .child(div().absolute().left(0).top(0).size(13).flex().items_center().justify_center()
        .child(div().flex_none().size(7).rounded_full().border_1().border_color(color)
          .loop("width", { from: 7, to: 21, ...ring })
          .loop("height", { from: 7, to: 21, ...ring })
          .loop("opacity", { from: 0.9, to: 0, ...ring })))
      .child(div().size(7).rounded_full().bg(color));
  }

  status(t, s) {
    if (s === "working") return svg(ICON("spinner")).size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (s === "blocked") return this.sonar(t.blocked);
    if (s === "idle") return svg("mods/agent-tree/coffee.svg").size(13).flex_none().text_color(t.idle ?? t.dim);
    if (s === "done") return this.sonar(t.done);
    return div().size(7).mx(3).flex_none();
  }

  machineRow(t, m, list, collapsed) {
    const key = `m:${m ?? "local"}`;
    const info = this.machineList.find((k) => k.name === m);
    const connected = !m || info?.state === "connected";
    const open = !this.folded.has(key);
    return h_flex().id(key).h(26).flex_none().px(collapsed ? 2 : 4).gap(7).items_center().rounded(6)
      .text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.toggle(key, cx))
      .child(svg(ICON(m ? "server" : "monitor")).size(13).flex_none())
      .when(!collapsed, (el) => el
        .child(div().flex_1().truncate().font_medium().child(m ?? this.hostname ?? "This computer"))
        .when(!connected, (el) => el.child(div().flex_none().text_size(ds(11)).child((info?.state ?? "asleep").replace(/_/g, " "))))
        .when(connected && !list.length, (el) => el.child(div().flex_none().text_size(ds(11)).child("no spaces")))
        .when(connected, (el) => el.child(div().id(`${key}-add`).flex_none().px(4).rounded(4).text_size(ds(11))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip("New space here")
          .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); })
          .child("+")))
        .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
        .child(svg(ICON(`chevron-${open ? "down" : "right"}`)).size(11).flex_none()));
  }

  spaceRow(t, s, members, count, collapsed) {
    const key = `s:${s.id}`;
    const open = !this.folded.has(key);
    const color = (shared("space.colors") ?? {})[s.id] ?? "ansi6";
    const tag = tagColors(color.startsWith("#") ? color : (MARK[color] ?? t[color]));
    const top = members.reduce((m, a) => ((RANK[a.status] ?? 0) > (RANK[m] ?? 0) ? a.status : m), null);
    // With one of its agents highlighted, the space name steps back halfway so the agent stands out.
    const nameColor = members.some((a) => a.focused) ? mix(t.foreground, t.muted) : s.active ? t.foreground : t.muted;
    // Drag to reorder, like the shipped Spaces sidebar: within its machine only;
    // the accent line shows where it lands. A plain click still selects (on_click).
    const all = spaces();
    const at = all.findIndex((x) => x.id === s.id);
    const from = this.pressed ? all.findIndex((x) => x.id === this.pressed) : -1;
    const dragging = this.pressed !== null && this.over !== this.pressed;
    return h_flex().id(key).relative().h(28).flex_none().pl(collapsed ? 4 : 2).pr(8).gap(8).items_center().rounded(8)
      .hover((st) => st.bg(t.hover))
      .when(dragging && this.pressed === s.id, (el) => el.opacity(0.5))
      .when(dragging && this.over === s.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(from < at, (line) => line.bottom(0))
          .when(from > at, (line) => line.top(0))))
      .on_mouse_down("left", () => { this.pressed = s.id; this.over = s.id; })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        const source = all.find((x) => x.id === this.pressed);
        const over = source && (source.machine ?? null) === (s.machine ?? null) ? s.id : null;
        if (this.over !== over) { this.over = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const src = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (src !== null && over === s.id && src !== s.id) {
          const index = spaces().findIndex((x) => x.id === s.id);
          if (index !== -1) run("space.move", { id: src, index: index + 1 });
        }
        cx.notify();
      })
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", () => openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: s.id } } }))
      .child(this.spaceTag(t, s, tag))
      .when(!collapsed, (el) => el
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(nameColor).child(s.name))
        .when(!open && count > 0, (el) => el.child(div().text_size(ds(11)).text_color(t.dim).child(String(count))))
        .when(!open && top && top !== "idle", (el) => el.child(this.status(t, top)))
        .child(div().id(`${key}-add`).flex_none().px(4).rounded(4).text_size(ds(12)).text_color(t.dim)
          .hover((st) => st.bg(t.hover).text_color(t.foreground))
          .tooltip("New tab here")
          .on_click((_e, cx) => { cx.stop_propagation(); run("tab.new", { space: s.id }); })
          .child("+"))
        .when(count > 0, (el) => el.child(div().id(`${key}-fold`).p(2).rounded(4)
          .hover((st) => st.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(key, cx); })
          .child(svg(ICON(`chevron-${open ? "down" : "right"}`)).size(11).text_color(t.dim)))));
  }

  agentRow(t, a, pane, machine, now, collapsed, custom) {
    if (a.focused) t = onSelected(t);
    const st = a.status;
    if (collapsed) {
      return h_flex().id(`ag-${a.address}`).h(24).flex_none().justify_center().items_center().rounded(6)
        .when(a.focused, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .child(this.status(t, st));
    }
    const key = JSON.stringify([machine ?? null, pane?.cwd ?? null]);
    const g = pane?.cwd ? this.git[key] : null;
    const branch = pane?.branch;
    const label = branch ?? a.program?.name ?? a.address;
    const glyph = g?.linked ? "git-compare" : branch ? "git-branch" : null;
    const when = this.changed[a.address]?.at;
    const hover = this.hovered === a.address;
    const title = clean(a.title);
    // this.width comes unzoomed, while the text and padding are drawn at the zoom.
    const zoom = Number(settings()?.zoom) || 1;
    const cols = Math.max(12, Math.floor((this.width / zoom - TITLE_INSET) / CHAR_PX));
    const lines = title && title !== a.program?.name ? wrap2(title, cols) : [];
    // The newest three tasks, oldest first; the rest as a count above them.
    const recs = this.records?.[a.address] ?? [];
    const shownRecs = recs.slice(-3);
    const hiddenRecs = recs.length - shownRecs.length;
    const pin = div().id(`pin-${a.address}`).flex_none().p(2).rounded(4).text_color(a.pinned ? CORAL : t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(a.pinned ? "Unpin" : "Pin to the top")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: a.address, pinned: !a.pinned });
        this.hovered = null;
        cx.notify();
      })
      .child(svg(ICON(a.pinned ? "pin-off" : "pin")).size(13));
    return v_flex().id(`ag-${a.address}`).flex_none().px(8).py(5).gap(1).rounded(4)
      .when(a.focused, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => {
        if (on) this.hovered = a.address;
        else if (this.hovered === a.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(h_flex().h(20).gap(7).items_center()
        .child(icon(a.program, 15, t.foreground) ?? div().w(15).flex_none())
        .when(Boolean(custom), (el) => el.child(div().flex_shrink_0().max_w(this.width * 0.45).truncate().text_size(12.5).font_medium()
          .text_color(st === "idle" && !a.focused ? t.muted : t.foreground).child(custom)))
        .when(Boolean(glyph), (el) => el.child(svg(ICON(glyph)).size(12).flex_none().text_color(g?.linked ? t.accent : t.dim)))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5)
          .text_color(custom ? t.dim : st === "idle" && !a.focused ? t.muted : t.foreground).child(label))
        .when(a.pinned && !hover, (el) => el.child(svg(ICON("pin")).size(11).flex_none().text_color(CORAL)))
        .when(hover, (el) => el.child(pin))
        .when(Boolean(when), (el) => el.child(div().flex_none().text_size(ds(11)).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, st)))
      .children(lines.map((line) => div().pl(2).pr(4).text_size(ds(12)).text_color(t.dim).truncate()
        .child(line)))
      .when(recs.length > 0, (el) => el.child(v_flex().mt(2)
        .when(hiddenRecs > 0, (el) => el.child(div().pl(20).h(ds(16)).text_size(ds(11)).text_color(t.dim).child(`+${hiddenRecs} more`)))
        .children(shownRecs.map((rec, i) => this.taskRow(t, rec, `${a.address}-${i}`, i === shownRecs.length - 1)))));
  }

  // A tab without an agent, one line: the program icon of the pane it shows (a
  // terminal glyph for a shell without one), its name when someone named it, and
  // that pane's title.
  tabRow(t, s, tab, p, collapsed, current) {
    if (current) t = onSelected(t);
    const glyph = icon(p?.program, collapsed ? 13 : 15, t.muted)
      ?? svg(ICON(p?.mod ? "layers" : "terminal")).size(collapsed ? 13 : 15).flex_none().text_color(t.muted);
    const custom = tab.named ? tab.name : null;
    const row = h_flex().id(`tab-${tab.id}`).flex_none().rounded(4)
      .when(current, (el) => el.bg(t.selected))
      .cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .on_click(() => { run("space.select", { id: s.id }); run("tab.select", { id: tab.id }); });
    if (collapsed) return row.h(24).justify_center().items_center().child(glyph);
    // Without a name or a title of its own, the program's name ("zsh") stands in.
    const title = (p && paneTitle(p)) ?? (custom ? null : p?.program?.name ?? `Tab ${tab.index}`);
    return row.h(30).px(8).gap(7).items_center()
      .child(glyph)
      .when(Boolean(custom), (el) => el.child(div().flex_shrink_0().max_w(this.width * 0.45).truncate().text_size(12.5).font_medium()
        .text_color(current ? t.foreground : t.muted).child(custom)))
      .child(div().flex_1().min_w(0).truncate().text_size(custom ? ds(12) : 12.5)
        .text_color(custom ? t.dim : current ? t.foreground : t.muted).child(title ?? ""))
      .when(tab.panes > 1, (el) => el.child(div().flex_none().text_size(ds(11)).text_color(t.dim).child(`${tab.panes} panes`)));
  }

  // A row behind its tree guides, one per level: "pipe" carries an ancestor's line
  // past the row, "blank" stands in once that ancestor had its last child, "tee" and
  // "end" branch into the row itself at `mid`. Lines reach 1px up across the gap
  // between rows; a first child's starts right under its parent's icon instead.
  branch(t, row, guides, mid, first) {
    const cells = guides.map((g, i) => {
      const { w, x: c } = GUIDE[i];
      const x = c - STROKE / 2;
      const y = mid - STROKE / 2;
      const top = first && i === guides.length - 1 ? -5 : -1;
      return div().w(w).flex_none().relative()
        .when(g === "pipe" || g === "tee", (el) => el.child(div().absolute().left(x).top(top).bottom(0).w(STROKE).bg(t.input)))
        .when(g === "tee", (el) => el.child(div().absolute().left(x).top(y).w(w - x).h(STROKE).bg(t.input)))
        .when(g === "end", (el) => el.child(div().absolute().left(x).top(top).w(w - x).h(y + STROKE - top)
          .border_l(STROKE).border_b(STROKE).rounded_bl(4).border_color(t.input)));
    });
    return h_flex().items_stretch().children([...cells, row.flex_1().min_w(0)]);
  }

  // The coral box around a machine's spaces that have a pinned agent. The border
  // is an overlay drawn over the rows, so it takes no width or height of its own.
  priorityBox(m, children) {
    return v_flex().id(`prio-${m ?? "local"}`).relative().flex_none().my(2).mr(6).py(2).gap(1)
      .children(children)
      .child(div().absolute().top(0).bottom(0).left(0).right(0).rounded(8).border_1().border_color(CORAL));
  }

  // One of the agent's tasks: a hairline tree line from the title, its state, its title.
  taskRow(t, rec, id, last) {
    const working = rec.state === "working";
    const mark = working
      ? svg(ICON("spinner")).size(10).flex_none().text_color(t.working).spin(900)
      : rec.state === "blocked" || rec.state === "error"
        ? div().size(6).mx(2).flex_none().rounded(3).bg(t.blocked)
        : svg(ICON("check")).size(10).flex_none().text_color(t.dim);
    const h = ds(18);
    return h_flex().id(`task-${id}`).pl(4).h(h).gap(6).items_center()
      .child(div().self_start().w(8).h(last ? h / 2 : h).flex_none().border_l(1.5).border_color(t.input)
        .when(last, (el) => el.border_b(1.5).rounded_bl(4)))
      .child(mark)
      .child(div().flex_1().min_w(0).truncate().text_size(ds(11.5)).text_color(working ? t.muted : t.dim).child(rec.title));
  }

  render() {
    const base = theme();
    const t = { ...base, dim: mix(base.dim, base.foreground, DIM_LIFT) };
    const collapsed = narrow();
    const now = Date.now();
    const sp = spaces();
    const all = agents();
    this.track(all, now);
    const ps = panes();
    const paneOf = new Map(ps.map((p) => [p.pane, p]));
    // A custom title: the terminal's own name (hc), else its tab's name when someone named it.
    const nameOf = new Map(terminals().filter((x) => x.name).map((x) => [x.address, x.name]));
    const tabName = new Map(sp.flatMap((s) => s.tabs.filter((tb) => tb.named).map((tb) => [tb.id, tb.name])));
    const customOf = (a) => nameOf.get(a.address) ?? tabName.get(a.tab) ?? null;
    const where = focused();

    // Agents per space, and per space its rows in tab order: a tab's agents, or
    // for a tab without one a single row for the tab. Pinned agents go first.
    const bySpace = new Map(sp.map((s) => [s.id, []]));
    for (const a of all) bySpace.get(a.space)?.push(a);
    const byTab = new Map();
    for (const a of all) byTab.set(a.tab, [...(byTab.get(a.tab) ?? []), a]);
    const panesOf = new Map();
    for (const p of ps) panesOf.set(p.tab, [...(panesOf.get(p.tab) ?? []), p]);
    const items = new Map(sp.map((s) => {
      const list = s.tabs.flatMap((tab) => {
        const mine = byTab.get(tab.id);
        if (mine?.length) return mine.map((a) => ({ a }));
        // The pane it shows: the focused one, else its first terminal.
        const tp = panesOf.get(tab.id) ?? [];
        const p = tp.find((x) => x.focused) ?? tp.find((x) => x.terminal) ?? tp[0];
        return [{ tab, p }];
      });
      // Agents whose tab isn't listed (yet) still show.
      const tabs = new Set(s.tabs.map((tab) => tab.id));
      for (const a of bySpace.get(s.id) ?? []) if (!tabs.has(a.tab)) list.push({ a });
      list.sort((x, y) => Number(Boolean(y.a?.pinned)) - Number(Boolean(x.a?.pinned)));
      return [s.id, list];
    }));

    // Machines: this one first, then the others by name (spaces() order already is).
    const known = [...new Set([...sp.map((s) => s.machine).filter(Boolean), ...this.machineList.map((m) => m.name), ...machines().map((m) => m.name).filter(Boolean)])].sort();
    const names = [null, ...known];

    const order = [];
    const leaves = [];
    const wanted = [];
    const rows = [];
    // The row showing what has focus, or the folded space or machine hiding it.
    const isFocused = ({ a, tab }) => (a ? a.focused : where?.tab === tab.id);
    let focusAt = -1;
    for (const m of names) {
      const mine = sp.filter((s) => (s.machine ?? null) === m);
      if (m === null && !known.length && !mine.length) continue;
      const machineAt = rows.length;
      rows.push(this.machineRow(t, m, mine, collapsed));
      const mOpen = !this.folded.has(`m:${m ?? "local"}`);
      // Spaces with a pinned agent come first, in a coral box of their own; the
      // box is one row of the tree, so it is what gets scrolled to.
      const prio = mine.filter((s) => (bySpace.get(s.id) ?? []).some((a) => a.pinned));
      const rest = mine.filter((s) => !prio.includes(s));
      for (const group of [prio, rest]) {
        const boxed = group === prio;
        const out = boxed ? [] : rows;
        let boxFocus = false;
        const mark = () => { if (boxed) boxFocus = true; else focusAt = rows.length; };
        group.forEach((s, si) => {
          const members = bySpace.get(s.id) ?? [];
          const list = items.get(s.id) ?? [];
          for (const { a, tab } of list) {
            leaves.push({ a, s, tab, m });
            if (!a) continue;
            order.push(a.address);
            const cwd = paneOf.get(a.pane)?.cwd;
            if (cwd) wanted.push(JSON.stringify([m, cwd]));
          }
          const hasFocus = list.some(isFocused);
          if (!mOpen) { if (hasFocus) focusAt = machineAt; return; }
          const lastSpace = si === group.length - 1;
          const space = this.spaceRow(t, s, members, list.length, collapsed);
          if (hasFocus) mark();
          out.push(collapsed ? space : this.branch(t, space, [lastSpace ? "end" : "tee"], MID.space, si === 0));
          if (this.folded.has(`s:${s.id}`)) return;
          list.forEach(({ a, tab, p }, ai) => {
            const row = a
              ? this.agentRow(t, a, paneOf.get(a.pane), m, now, collapsed, customOf(a))
              : this.tabRow(t, s, tab, p, collapsed, where?.tab === tab.id);
            if (isFocused({ a, tab })) mark();
            const guides = [lastSpace ? "blank" : "pipe", ai === list.length - 1 ? "end" : "tee"];
            out.push(collapsed ? row : this.branch(t, row, guides, MID.agent, ai === 0));
          });
        });
        if (boxed && out.length) {
          if (boxFocus) focusAt = rows.length;
          rows.push(this.priorityBox(m, out));
        }
      }
    }
    // Navigation follows the tree, folded parts included.
    setAgentOrder(order);
    this.order = order;
    this.leaves = leaves;
    this.wanted = wanted;
    this.spaceList = sp;
    this.paneList = ps;
    // Bring the focused row into view when focus, or its place in the tree,
    // changes; a row already in view stays put, and scrolling away is left alone.
    const target = where?.pane ?? where?.tab ?? null;
    this.focusAt = focusAt;
    if (target !== this.revealed || focusAt !== this.revealedAt) {
      this.revealed = target;
      this.revealedAt = focusAt;
      if (focusAt >= 0) this.scroll.scroll_to_item(focusAt);
    }

    return v_flex().id("root").size_full().min_h(0).bg(t.chrome).text_size(13)
      // A drag released off any space row cancels.
      .on_mouse_up("left", (_e, cx) => {
        if (this.pressed === null) return;
        this.pressed = null;
        this.over = null;
        cx.notify();
      })
      .on_size_change((size, cx) => {
        if (Math.abs((size?.width ?? 0) - this.width) < 1) return;
        this.width = size.width;
        cx.notify();
      })
      .child(v_flex().id("tree").flex_1().min_h(0).px(collapsed ? 0 : 8).pt(6).pb(14).gap(1)
        .overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // The window resizing, or a block above growing, can push the focused row out.
        .on_size_change((_size, cx) => { if (this.focusAt >= 0) { this.scroll.scroll_to_item(this.focusAt); cx.notify(); } })
        .children(rows))
      .when(collapsed, (el) => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("collapse").text_size(13).text_color(t.dim).hover((s) => s.text_color(t.foreground))
          .on_click(toggleSidebar).child("»"))));
  }
}
