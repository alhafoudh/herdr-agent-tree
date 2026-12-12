# Agent Tree for Herdr.app

A [Herdr.app](https://herdr.dev) mod: one sidebar tree in place of the Spaces and Agents lists, grouped machine > space > agent. Each agent shows its program, git branch (or worktree), runtime, status, session title and running subagents; tabs without an agent sit among them as one line. Every space tag is an icon: the project's own logo when it has one, or one you map by name or folder.

![Agent Tree](preview.png)

## Install

Ask your agent in Herdr.app:

> Add the mod from https://github.com/alhafoudh/herdr-agent-tree

It follows `RECIPE.md`. To do it by hand:

1. Copy `mods/agent-tree/` to `~/.config/herdr-app/mods/`.
2. In your layout, put this block in place of the sidebar's `spaces` and `agents` blocks:

   ```json
   { "id": "agent-tree", "type": "block", "size": { "weight": 1 }, "min": 90, "content": { "mod": "agent-tree" } }
   ```

3. Merge `keys.json` into yours for `alt-down` / `alt-up` to step through the tree, and `alt-shift-down` / `alt-shift-up` to jump only between waiting and unread agents.

## Space icons

A space's tag is the first of:

1. an entry in `~/.config/herdr-app/space-icons.json`, keyed by space name, folder (with `*` / `**`) or `re:<regex>`; the value is an `.svg` / `.png` / `.icns` file, an emoji, a few letters, or `{"icon": "x.svg", "tint": true}` for a one-color SVG in the space color:

   ```json
   {
     "notes": "📝",
     "~/Projects/website": "~/Projects/website/assets/logo.svg",
     "re:^~/Projects/api-": "API"
   }
   ```

2. an icon file in the space's project folder, on the space's own machine: `.herdr/icon.{svg,png}`, `public/icon.{svg,png}`, `public/favicon.svg`, `public/apple-touch-icon.png`, `icon.*`, `logo.*` and a few more;
3. the macOS folder icon;
4. the first letter of the space name.

Icons are rendered with `sips` to the exact pixel size they are drawn at, so they stay sharp at any zoom.

## Quick-open spaces

`agent-tree.<key>` opens a new tab (claude by default) in the space for a folder, as the last tab, and makes the space when there is none. List them in `~/.config/herdr-app/agent-tree.json`:

```json
{ "open": { "notes": { "folder": "~/Notes", "argv": ["claude"] } } }
```

and bind them in `keys.json`, e.g. `"ctrl-a .": "agent-tree.notes"`.

## Requirements

- Herdr.app 0.1.13 or later.
- macOS for `sips` (icon rendering and the folder icon); elsewhere icon files are used as they are.
- `git` on each machine, for branch and worktree labels.

The mod runs `hostname`, `git`, `hc` and `sh` (plus `sips` on macOS), reads the two config files above and icon files in project folders, writes only its icon cache inside its own folder, and never reaches the network. See `RECIPE.md` for everything it shows and does.

## License

MIT. The coffee icon is from [Lucide](https://lucide.dev) (ISC, `mods/agent-tree/LICENSE-Lucide.txt`).
