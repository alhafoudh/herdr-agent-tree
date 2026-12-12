# Agent Tree

One sidebar tree in place of the Spaces and Agents lists: machine > space > agent. Each agent takes two lines, its program icon, git branch (or worktree), runtime and status, then its session title; its running subagents and tasks hang under it. Tabs without an agent sit among the agents as one line. Every space tag is an icon: the project's own logo when it has one, or one you map by name or folder.

![Agent Tree](preview.png)

Before installing, know that the mod:

- runs programs: `hostname -s`, `git rev-parse` in each agent's folder (on the agent's machine, through `exec`), `hc get <terminal>` and `hc machine ls --json`, `sh` for the icon helpers, and on macOS `sips`;
- reads files outside its folder: `~/.config/herdr-app/space-icons.json` and `~/.config/herdr-app/agent-tree.json`, the icon files `space-icons.json` names, and the icon candidates below in each space's project folder, on that space's machine;
- writes only to `mods/agent-tree/.icons/` inside the app folder;
- never reaches the network.

## What you see

A column on the theme's `chrome` background, 8px side padding, 6px top and 14px bottom padding, 1px between rows, scrolling with an always-visible scrollbar. Body text 13px; secondary text uses the theme's `dim` moved 40% toward `foreground` and is drawn 10% larger than the size given here (11px becomes 12.1px).

1. **Machine row**, 26px, radius 6, in `dim`, `font_medium`: a 13px `monitor` icon (this computer) or `server` icon (others), the name (this computer's `hostname -s`, else "This computer"). On the right: the machine's state ("asleep", "connecting"...) when not connected, "no spaces" when it has none, a `+` ("New space here"), a 6px dot (`ansi2` when connected, else `dim`) and an 11px chevron. This computer comes first, then the others by name.
2. **Space row**, 28px, radius 8, 8px gap: the tag, the name (`foreground` when active, `muted` otherwise, halfway between the two while one of its agents is focused), then when folded the count of rows and the most urgent status, a `+` ("New tab here") and an 11px fold chevron.
   - **The tag** sits in a 16px slot, drawn 20px and spilling evenly past it. An icon file or emoji is drawn as is. Letters (the first letter of the name, or mapped text) sit on a radius-4 square: the space color at alpha `0x2e`, the letter in the space color lightened 30%, bold, 9.5px for one letter, 8px for two, 7px for more. The space color comes from `shared("space.colors")[space.id]`, default `ansi6`; the `ansi*` names map to `#22a99a` (6), `#e3814f` (3), `#5b8def` (4), `#8b7cf6` (5), `#3fae6a` (2), `#d9649a` (1).
3. **Agent row**, two or more lines, 8px / 5px padding, radius 4:
   - line 1, 20px, 7px gaps: the program icon (15px), the terminal's or tab's custom name in `font_medium` 12.5px when it has one, a 12px `git-branch` icon (`git-compare` in `accent` for a linked worktree), the branch (else the program name) in 12.5px, a pin when pinned, how long it has been in its current status ("<1m", "6m", "2h", "3d") in 11px `dim`, and the status;
   - under it the session title, without leading spinner or sparkle glyphs, wrapped on words into at most two lines (each truncated with an ellipsis) at 12px `dim`; left out when it only repeats the program name;
   - under that, up to the newest three task records from `hc get` (subagents, workflows), each 18px: a 1.5px `input` colored tree hook, a 10px spinner in `working` (running), a 6px `blocked` dot (blocked or error) or a 10px check in `dim` (finished), and the title at 11.5px. "+N more" above them when there are more.
   - The focused agent's row has a faint accent wash: `chrome` mixed 12% toward `accent` (16% on hover). An idle agent that isn't focused has its text in `muted`.
4. **Tab row**, 30px, one line, for a tab without an agent: the program icon of the pane it shows (focused pane, else its first terminal), or a 15px `terminal` / `layers` glyph in `muted`; the tab's name when someone named it; the pane's own title, else the program name ("zsh"); "N panes" when split.
5. **Tree guides**: 1.5px lines in the theme's `input` color run from each machine icon down to its spaces and from each space tag down to its rows, branching into each row at the middle of its first line; the last child's branch is a rounded (4px) corner.

Pinned agents come first in their space; otherwise rows follow tab order.

**Collapsed** (sidebar narrower than 160px): only the machine icons, space tags, and for agents and tabs their status or program glyph in 24px rows, plus a `»` button at the bottom that widens the sidebar again.

## How it behaves

Statuses on the right of an agent's first line:

- **working**: the 12px shipped `spinner` icon in `working`, spinning every 900ms;
- **blocked**: the same sonar dot as done (below), in `blocked`;
- **done**: a 7px `done` dot with a sonar ring that grows from 7 to 21px and fades out, every 1800ms;
- **idle**: a 13px coffee cup in `idle` (or `dim`).

A folded space shows the most urgent status of its agents (blocked > done > working; idle is not shown). The runtime counter restarts when the status changes, done and idle counting as one; it is kept in `localStorage`.

- Clicking an agent runs `pane.focus`; a tab row runs `space.select` and `tab.select`; a space row `space.select`; a machine row or a chevron folds and unfolds (kept in `localStorage`).
- Hovering an agent shows a 13px pin button in place of the pin mark ("Pin to the top" / "Unpin", `terminal.pin`).
- `+` on a machine runs `space.new` there; `+` on a space runs `tab.new` in it.
- Right-click a space opens the shipped `menu` popup for it (200 × 260).
- Drag a space row onto another space of the same machine to move it there (`space.move`); the dragged row goes to half opacity and a 2px `accent` line shows where it lands. Release anywhere else to cancel.
- The tree's agent order is pushed with `setAgentOrder`, so the built-in `agent.next` / `agent.prev` walk it, folded parts included.
- Commands (bind them in `keys.json`, see the one next to this recipe):
  - `agent-tree.next` / `agent-tree.prev` step through every row, agents and tabs alike, wrapping around and unfolding what they land in;
  - `agent-tree.next-attention` / `agent-tree.prev-attention` do the same but stop only at agents that are blocked or done (waiting or unread), and do nothing when there is none;
  - `agent-tree.<key>` opens a new tab in a known folder, see Quick-open.
- The sidebar width is followed live; the title wrap is worked out from it.

### Space icons

A space's tag, first match wins:

1. An entry in `~/.config/herdr-app/space-icons.json` (re-read every 3s; keys starting with `_` are ignored):

   ```json
   {
     "notes": "📝",
     "~/Projects/website": "~/Projects/website/assets/logo.svg",
     "~/Projects/clients/*": { "icon": "icons/briefcase.svg", "tint": true },
     "re:^~/Projects/api-": "API",
     "~/Projects/ios-app": "/Applications/Xcode.app/Contents/Resources/Xcode.icns"
   }
   ```

   - Keys: a space name; a folder starting with `/` or `~` (`*` one level, `**` any depth, folders under it match too); or `re:<regex>`, tried on the name and on the folders. Folders are the space's own and the ones its terminals are in now, with home written as `~`.
   - Values: an `.svg`, `.png` or `.icns` file (relative to `~/.config/herdr-app`, or `~/...` or `/...`), text (an emoji or a few letters), `{ "icon": "x.svg", "tint": true }` for a one-color SVG drawn in the space's tag color, or `{ "text": "..." }`.
2. The first of these in the space's project folder (its own folder, or its first terminal's when the space's is just home), looked for on the space's machine and again every minute: `.herdr/icon.svg`, `.herdr/icon.png`, `public/icon.svg`, `public/icon.png`, `public/favicon.svg`, `public/apple-touch-icon.png`, `app/assets/images/icon.svg`, `app/assets/images/icon.png`, `assets/icon.svg`, `assets/icon.png`, `icon.svg`, `icon.png`, `logo.svg`, `logo.png`. At most 256 KB.
3. macOS's folder icon (`GenericFolderIcon.icns` from `CoreTypes.bundle`).
4. The first letter of the space name.

### Quick-open

`agent-tree.<key>` opens a new tab running `argv` in the space on this computer whose folder is `folder`, moves it to the end of the tabs, and makes the space when there is none. The keys come from `~/.config/herdr-app/agent-tree.json`, read on every command:

```json
{ "open": { "notes": { "folder": "~/Notes", "name": "notes", "argv": ["claude"] } } }
```

`name` defaults to the key, `argv` to `["claude"]`. Bind it as `"ctrl-a .": "agent-tree.notes"`.

## Built from

- One mod, `mods/agent-tree/` (`mod.json`: `{ "place": "none", "title": "Tree" }`), with `main.js`, `coffee.svg` (Lucide's coffee) and `LICENSE-Lucide.txt`. Every other icon is the shipped `mods/workspace-chrome/<name>.svg`: `monitor`, `server`, `chevron-down`, `chevron-right`, `git-branch`, `git-compare`, `pin`, `pin-off`, `spinner`, `check`, `terminal`, `layers`.
- It goes in place of the `spaces` and `agents` blocks of a layout's sidebar:

  ```json
  { "id": "agent-tree", "type": "block", "size": { "weight": 1 }, "min": 90, "content": { "mod": "agent-tree" } }
  ```

- `herdr` functions: `agents`, `panes`, `spaces`, `machines`, `terminals`, `focused`, `theme`, `settings` (zoom), `layout`, `window`, `shared` / `setShared` (`space.colors`, `sidebar.width`, `sidebar.collapsed`), `setAgentOrder`, `openOverlay`, `nextCommand`, `exec`, `hc`, `run`.
- Commands it runs: `pane.focus`, `space.select`, `space.new`, `space.move`, `tab.select`, `tab.new`, `tab.move`, `terminal.pin`, `layout.resize`.
- Timers: machines every 15s, task records every 3s, worktree checks every 2s for new folders (all again every minute), the icon map every 3s, project folder icons every 2s for folders not looked at in the last minute, a redraw every 30s for the runtimes.
- Icon files: `image()` and `svg()` load only from inside `~/.config/herdr-app`, so every icon is copied to `mods/agent-tree/.icons/`. A found icon travels back from its machine as base64 through `exec`; a mapped one is copied locally (up to 16 MB, so app `.icns` files work). Each is rendered by `sips -s format png -Z <px>` to the exact pixel size it is drawn at: 20px × the app zoom × 2. The file name carries the source's `cksum`, and older copies of the same icon are deleted.

## Watch out

- Herdr draws a big image shrunk without smoothing, so an icon that is not rendered at its drawn size comes out jagged. Without `sips` (off macOS) files are used as they are.
- The app's file watcher does not see a changed icon at the same path; the checksum in the cache name is what makes an edited icon show.
- A space made from home has `~` as its folder; its icon and folder matches use where its terminals are instead.
- An unreachable machine keeps the icon it had; a found icon must be 256 KB or smaller, since it travels in a command line.
- The two-line title wrap estimates width from 6.1px per character at 12px (tuned for Lato); both lines are truncated with an ellipsis, so a wrong estimate never makes a third line.
- `hc get` is run once per agent every 3s; with many agents that is many calls.
- The collapsed sidebar is 76px on macOS (room for the traffic lights), 44px elsewhere.
- Dragging a space only reorders it within its own machine.

## Done when

- The sidebar shows this computer, its spaces with icon tags, and under each space its agents and plain tabs in tab order, joined by tree lines.
- A space in a Rails project with `public/icon.svg` shows that icon; a space mapped in `space-icons.json` shows the mapped icon, emoji or letters; a plain folder shows the macOS folder icon.
- An agent's row shows its branch, runtime and status; a blocked agent shows a red sonar dot, a finished one a green sonar dot, an idle one the coffee cup.
- A Claude Code agent running subagents lists them under its title with spinners, and checks once they finish.
- `alt-down` / `alt-up` step through the rows and unfold a folded space they land in.
- `alt-shift-down` / `alt-shift-up` jump only between blocked and done agents, skipping working and idle ones and plain tabs.
- When focus moves to an agent or tab, the tree scrolls its row into view; a row already in view stays put. Inside a folded space or machine, that header is brought into view instead.
- Dragging a space onto another space moves it there.
- With `agent-tree.json` holding `notes`, `agent-tree.notes` opens a new last tab with claude in that space, or makes the space.
- `herdr-app check ~/.config/herdr-app/mods/agent-tree` passes and `herdr-app status` shows no errors.
