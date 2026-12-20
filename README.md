# Herdr setup: moving it to another Mac

This bundle has all of my Herdr customization:

1. **The Herdr app config** (`~/.config/herdr-app`): settings, keybindings, themes, layouts and every mod, including my custom ones.
2. **The Agent Status floating window**: a small panel that floats above every app on every desktop and shows each Herdr agent's status as a chibi character or a plain dot. It comes with a desktop/Notification Center widget.
3. **Claude Code and Codex hooks** that feed Herdr and the panel: turn state, live subagent tabs, and auto-resume after a reboot.

Built for Herdr **0.1.21** on an Apple Silicon Mac running macOS 14 or later.

---

## Quick install

1. **Install Herdr** on the new Mac, open it once, then quit it with **Cmd-Q**.
   - Afterwards these should exist: `~/Applications/Herdr.app`, `~/.local/bin/herdr-app` and `~/.local/bin/hc`.
2. Install **Claude Code**. Install **Codex** too if you use it.
3. Make sure the command-line tools are installed (they provide `python3`, `swiftc`, `jq`):
   ```sh
   xcode-select --install
   ```
4. Clone this repo and run the installer. The repo is private, so sign in to GitHub first:
   ```sh
   brew install gh           # if you don't have it
   gh auth login
   gh repo clone Jiashu-Wang-39/herdr-setup ~/herdr-setup
   cd ~/herdr-setup
   bash install.sh
   ```
   To pick up changes later, run `git pull`, quit Herdr, and run `bash install.sh` again.
5. Open Herdr. The Agent Status panel should appear in a corner of the screen.
6. Open a new terminal tab so `~/.zshrc` reloads, and restart any Claude Code or Codex sessions so they pick up the hooks.

The installer is safe to run more than once. Before replacing anything, it backs it up:

| What it changes | Backup |
|---|---|
| `~/.config/herdr-app` | `~/.config/herdr-app-backup-<timestamp>` |
| `~/.claude/settings.json` | `~/.claude/settings.json.bak-herdr-<timestamp>` |
| `~/.codex/hooks.json` | `~/.codex/hooks.json.bak-herdr-<timestamp>` |
| `~/.zshrc` | `~/.zshrc.bak-herdr-<timestamp>` |

When it adds hooks, it keeps your existing hooks and skips any herdr hook that is already there.

---

## What's in the zip

```
herdr-setup/  (this repo)
├── install.sh                     one-shot installer (steps below)
├── README.md                      this file
├── herdr-app-config/              → ~/.config/herdr-app/
│   ├── settings.json              zoom 1.4, font 11, dark, sounds on
│   ├── keys.json                  keybindings (cmd-p picker, cmd-d split, cmd-[ ] agents…)
│   ├── shared.json                active layout = "main-ids", new-menu agent list, space colors
│   ├── installed.json, seen.json  lets Herdr tell stock mods from edited ones
│   ├── themes/                    atom-one-dark, win98
│   ├── layouts/                   main, main-ids (active), board, terminals, win98
│   └── mods/                      every mod; custom ones listed below
├── agent-status/                  → ~/.local/share/agent-status/  (source)
│   ├── main.swift                 the floating panel
│   ├── widget/widget.swift        the WidgetKit widget (+ entitlements)
│   ├── build.sh                   builds /Applications/Agent Status.app
│   ├── chibi/                     the 10 girls × 5 states SVG art
│   ├── chibi-src/gen.js           regenerates the art (node gen.js <outdir>)
│   ├── local.herdr.agent-status.plist   LaunchAgent: open at login
│   └── prebuilt-Agent-Status.app.zip    ready-built app, used if building fails
└── hooks/
    ├── herdr-turn-state/          marks "turn over" so working+done shows correctly
    ├── herdr-subagent-tabs/       opens a live Herdr tab per Claude subagent
    ├── herdr-resume/              resumes Claude sessions after reboot/crash
    ├── claude-settings-hooks.json hook entries merged into ~/.claude/settings.json
    └── codex-hooks.template.json  hook entries merged into ~/.codex/hooks.json
```

### My custom mods

These are clones or new mods, so Herdr's updates won't overwrite them:

| Mod | What it is |
|---|---|
| `agents-tabs` | A clone of `agents`, used as the tab strip |
| `pane-ids` | A clone of `pane` (the pane header), used by the `main-ids` layout |
| `workspace-chrome-back` | A clone of `workspace-chrome` |
| `board` | A custom board view, with the `board` layout |

All the other mods are Herdr's stock mods.

The active layout is **main-ids**, set in `shared.json`.

---

## What `install.sh` does, step by step

You can also do these steps by hand:

1. **Herdr config.** It copies `herdr-app-config/*` into `~/.config/herdr-app/`.
2. **Hooks.**
   - Copies `hooks/herdr-*` into `~/.claude/hooks/`. If `~/.codex` exists, it also copies them into `~/.codex/hooks/`.
   - Merges `claude-settings-hooks.json` into `~/.claude/settings.json`.
   - Merges `codex-hooks.template.json` into `~/.codex/hooks.json`, with `__HOME__` replaced by your home folder.

   | Event | Hook |
   |---|---|
   | `UserPromptSubmit`, `SessionStart`, `PreToolUse` | `herdr-turn-state/hook.sh start` |
   | `Stop` | `herdr-turn-state/hook.sh end` |
   | `SubagentStart`, `SubagentStop` | `herdr-subagent-tabs/hook.py` |
   | `SessionStart` / `SessionEnd` | `herdr-resume/hook.sh start` / `end` |
3. **zshrc.** It appends these lines:
   ```sh
   # herdr: auto-resume Claude Code sessions after reboot
   [[ -r ~/.claude/hooks/herdr-resume/resume.zsh ]] && source ~/.claude/hooks/herdr-resume/resume.zsh
   ```
4. **Agent Status app.**
   - Copies the source to `~/.local/share/agent-status/` and runs `build.sh`, which uses `swiftc` and signs the app locally (ad hoc).
   - If the build fails, it unzips the prebuilt app into `/Applications` and clears the quarantine flag.
   - It registers the widget with `pluginkit`.
5. **Login item.** It installs `~/Library/LaunchAgents/local.herdr.agent-status.plist` and loads it with `launchctl`.

---

## Using the Agent Status panel

- **Click a row** to jump to that agent in Herdr.
- **Right-click the header** to collapse the panel, switch looks, or quit.
- **The sparkle button** switches between the anime look and plain dots.
- The panel hides itself while Herdr is the frontmost app.
- **To add the widget:** right-click the desktop → **Edit Widgets** → search "Agent Status".

## Troubleshooting

- **The panel doesn't appear.** Run `open -a "Agent Status"`. If macOS blocks it, run:
  ```sh
  xattr -dr com.apple.quarantine "/Applications/Agent Status.app"
  ```
- **The widget is missing from the gallery.** Run:
  ```sh
  pluginkit -a "/Applications/Agent Status.app/Contents/PlugIns/AgentStatusWidget.appex"
  ```
  Then log out and back in.
- **Mods or layout look stock.** Herdr was probably running during the install. Quit Herdr and run `install.sh` again.
- **Skip auto-resume once:** start the shell with `HERDR_NO_RESUME=1`.
- **Rebuild the panel after editing `main.swift`:**
  ```sh
  sh ~/.local/share/agent-status/build.sh
  ```
- **Intel Mac:** the widget's build target is hard-coded to `arm64` in `build.sh`. Change `-target arm64-apple-macos14.0` to `x86_64-apple-macos14.0`.

## Not included (machine-specific on purpose)

These are left out because they belong to this machine: the window position, open tabs and spaces (`view.json`, `window.json`), mod runtime data (`data/`), telemetry, the socket, hook state folders, and the panel's saved position and character picks.

Herdr itself isn't included either. Install it separately.
